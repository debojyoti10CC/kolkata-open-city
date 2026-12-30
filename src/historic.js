// The old city's great buildings, raised from their real footprints. Heights and fronts follow photographs.
//
// Exports: buildHistoric() makes them all, historicLights() lights their windows, setNight() tells it where
// to read the night value. raise() turns an outline into a building; pane() and into() are small helpers.
//
// The outlines come from M.hist, made by tools/build-data.mjs. Lengths are metres, angles radians.
// This file and landmarks.js import each other, so nothing from landmarks.js may be used before
// buildHistoric() runs.
//
// Short names: K = kit of the whole building, s, b, q, g = kits of a part, m = material, p = outline as [x, z] points,
// E = the walls from edges(), e = one wall, r = result of raise(), h = r.H = height of the walls,
// k = rise of an arch as a part of its width (0 flat, 0.5 round, above 0.6 pointed), PI = Math.PI.
// A wall e has: a, b ends, l length, t unit direction along it, n unit direction out of it, m middle, ry heading.
import * as THREE from 'three';
import { M, nearRoad } from './geo.js';
import { Kit, stone, L, small } from './landmarks.js';
import { S as SF, surf } from './surface.js';
const V = (x, y, z) => new THREE.Vector3(x, y, z),
  PI = Math.PI;
/** Flat shape w by h, standing on y = 0 and centred on x = 0. k: see the top of the file. */
const flat = (w, h, k) => {
  const s = new THREE.Shape(),
    r = w / 2,
    q = r * k * 2;
  s.moveTo(-r, 0);
  s.lineTo(-r, h - q);
  if (!k) s.lineTo(r, h);
  else if (k > 0.6) {
    s.quadraticCurveTo(-r * 0.92, h - q * 0.35, 0, h);
    s.quadraticCurveTo(r * 0.92, h - q * 0.35, r, h - q);
  } else s.absellipse(0, h - q, r, q, PI, 0, true);
  s.lineTo(r, 0);
  return new THREE.ShapeGeometry(s, k ? 5 : 1);
};
const cache = new Map();
/** The same shape, kept and copied, because thousands of windows use the same few sizes. */
export const pane = (w, h, k) => {
  const id = w.toFixed(2) + h.toFixed(2) + k;
  if (!cache.has(id)) cache.set(id, flat(w, h, k));
  return cache.get(id).clone();
};
/** Puts a finished kit s into another, K, at a place and heading; local +z faces out. */
export const into = (K, s, x, y, z, ry) => {
  const m = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
  for (const [k, a] of s.g) for (const g of a) K.add(k, g.applyMatrix4(m));
};
/** Pyramid or cone with its base at y. n: sides. */
const cone = (K, m, x, y, z, r, h, n = 4, ry = PI / 4) =>
  K.add(m, new THREE.ConeGeometry(r, h, n).rotateY(ry).translate(x, y + h / 2, z));
/** Gable: a triangle w wide and h high, d deep, facing z. */
const prism = (K, m, x, y, z, w, h, d) => {
  const s = new THREE.Shape([
    new THREE.Vector2(-w / 2, 0),
    new THREE.Vector2(w / 2, 0),
    new THREE.Vector2(0, h),
  ]);
  K.add(m, new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).translate(x, y, z - d / 2));
};
/** Flat list x, z, x, z.. to points, all listed the same way round so that edges() finds the outside. */
const ring = a => {
  const p = [];
  for (let i = 0; i < a.length; i += 2) p.push([a[i], a[i + 1]]);
  let A = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) A += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  if (A < 0) p.reverse();
  return p;
};
/** The walls of an outline. */
const edges = p =>
  p.map((a, i) => {
    const b = p[(i + 1) % p.length],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6,
      t = [(b[0] - a[0]) / l, (b[1] - a[1]) / l],
      n = [t[1], -t[0]];
    return { a, b, l, t, n, ry: Math.atan2(n[0], n[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
  });
/** The wall that faces direction x, z best. Long walls count for more. */
const front = (E, x, z) =>
  E.reduce((q, e) => ((e.n[0] * x + e.n[1] * z) * e.l > (q.n[0] * x + q.n[1] * z) * q.l ? e : q));
/** The outline as a solid block from height y, h tall. */
const solid = (K, m, p, y, h) => {
  const s = new THREE.Shape(p.map(q => new THREE.Vector2(q[0], -q[1])));
  K.add(
    m,
    new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false }).rotateX(-PI / 2).translate(0, y, 0),
  );
};
/**
 * The workhorse: storeys of openings, pilasters, string courses, cornice and parapet on every wall.
 * It also adds the collision walls.
 * @param {Kit} K where to put it
 * @param {number[][]} p outline
 * @param {object} o
 *   wall, trim, trim2, roof: materials. y: height of the plinth. bay: width of a bay.
 *   floors: from the ground up, each { h: height, o, w: height and width of the openings, k: arch,
 *     s: sill above the floor, n: openings per bay, ped: ledge above, mul: window bars, shut: shutter material }.
 *   rail: 1 for a balustrade, otherwise par: height of the parapet. cren: battlements.
 *   pil: [start height, width] for pilasters, with 'col' as a third value for round columns.
 *   pin: [height, every so many bays] for pinnacles. mul: window bars on all floors.
 * @returns {{E: object[], H: number}} the walls and their height
 */
export function raise(K, p, o) {
  const E = edges(p),
    H = o.floors.reduce((a, f) => a + f.h, o.y || 0),
    F = small();
  solid(K, o.wall, p, 0, H);
  solid(K, o.roof || (L.hroof ||= stone(0xa39a8c, { g: 0.6, s: SF.concrete })), p, H, 0.75);
  for (const e of E) {
    // at: point s metres along the wall and `out` metres in front of it. band: moulding along the whole wall
    const at = (s, out) => [e.a[0] + e.t[0] * s + e.n[0] * out, e.a[1] + e.t[1] * s + e.n[1] * out],
      band = (y, h, d, m) => {
        const [x, z] = at(e.l / 2, d / 2 - 0.02);
        K.box(m, x, y, z, e.l + d * 1.4, h, d, e.ry);
      };
    M.wall(e.a[0], e.a[1], e.b[0], e.b[1]);
    // ---- close by: teeth under the cornice, stones up the corners
    const tooth = (s, y, out, w, h, d, m = o.trim) => {
      const [x, z] = at(s, out);
      F(m, x, y, z, w, h, d, e.ry);
    };
    for (let s = 0.3; s < e.l; s += 0.55) tooth(s, H - 0.24, 0.62, 0.27, 0.24, 0.3);
    if (!o.pil && e.l > 6)
      for (let y = o.y || 0, i = 0; y < H - 1.3; y += 0.62, i++)
        for (const s of [0.45, e.l - 0.45]) tooth(s, y, 0.06, i & 1 ? 0.62 : 0.92, 0.54, 0.14);
    if (o.y) band(0, o.y, 0.3, o.trim);
    band(H, 0.7, 0.95, o.trim);
    band(H - 0.7, 0.7, 0.5, o.trim);
    if (o.rail) {
      band(H + 0.7, 0.25, 0.4, o.trim);
      band(H + 1.6, 0.22, 0.42, o.trim);
      for (let s = 0.6; s < e.l; s += 1.3) {
        const [x, z] = at(s, 0.18);
        K.box(o.trim, x, H + 0.9, z, 0.24, 0.75, 0.24, e.ry);
      }
    } else band(H + 0.7, o.par ?? 1.1, 0.4, o.trim2 || o.wall);
    // very short walls stay plain
    if (e.l < 2.6) continue;
    const n = Math.max(1, Math.round(e.l / o.bay)),
      B = e.l / n;
    let y = o.y || 0;
    // ---- windows, floor by floor
    for (const f of o.floors) {
      if (y > (o.y || 0)) band(y - 0.2, 0.42, 0.38, o.trim);
      const m = f.n || 1,
        w = Math.min(f.w, (B / m) * 0.8);
      for (let i = 0; i < n * m; i++) {
        const s = ((i + 0.5) * B) / m,
          put = (g, m2, out) => {
            const [x, z] = at(s, out);
            K.add(m2, g.rotateY(e.ry).translate(x, y + f.s, z));
          };
        put(pane(w + 0.62, f.o + 0.34, f.k), o.trim, 0.04);
        put(pane(w, f.o, f.k), f.shut || L.hwin, 0.09);
        if (f.s > 0.6) {
          const [x, z] = at(s, 0.16);
          K.box(o.trim, x, y + f.s - 0.22, z, w + 0.8, 0.22, 0.34, e.ry);
        }
        // ---- close by: brackets, mouldings at the sides, a keystone, thin bars before the glass
        const top = y + f.s + f.o,
          // where the arch begins
          str = f.o - w * (f.k || 0);
        for (const k of [-1, 1]) {
          if (f.s > 0.6) tooth(s + k * w * 0.42, y + f.s - 0.5, 0.17, 0.18, 0.3, 0.26);
          tooth(s + k * (w / 2 + 0.2), y + f.s, 0.12, 0.15, str, 0.16);
          tooth(s + k * (w / 2 + 0.2), y + f.s + str, 0.13, 0.32, 0.16, 0.24);
          if (f.ped) tooth(s + k * (w / 2 + 0.3), top - 0.12, 0.17, 0.2, 0.44, 0.34);
        }
        tooth(s, top - 0.12, 0.13, 0.34, f.ped ? 0.42 : 0.56, 0.24);
        if (!f.mul && !o.mul) {
          tooth(s, y + f.s, 0.12, 0.07, f.o - 0.1, 0.06);
          for (const k of [0.33, 0.66]) tooth(s, y + f.s + str * k, 0.12, w, 0.06, 0.06);
        }
        if (f.mul || o.mul)
          // eslint-disable-next-line no-unused-vars -- not used, safe to remove
          for (const [u, v, W, H] of [
            [0, 0, 0.12, f.o],
            [0, f.o * 0.34, w, 0.1],
            [0, f.o * 0.68, w, 0.1],
          ]) {
            const [x, z] = at(s, 0.12);
            K.box(o.trim, x, y + f.s + v, z, W, H, 0.08, e.ry);
          }
        if (f.ped) {
          const [x, z] = at(s, 0.16);
          K.box(o.trim, x, y + f.s + f.o + 0.3, z, w + 1.1, 0.26, 0.42, e.ry);
        }
      }
      y += f.h;
    }
    // ---- pilasters or columns
    if (o.pil)
      for (let i = 0; i <= n; i++) {
        const s = Math.min(e.l - 0.3, Math.max(0.3, i * B)),
          y0 = o.pil[0],
          [x, z] = at(s, 0.18);
        if (o.pil[2] == 'col') {
          K.cyl(o.trim, x, y0, z, 0.42, 0.36, H - y0 - 1.2, 10);
          K.box(o.trim, x, H - 1.4, z, 1.05, 0.7, 0.7, e.ry);
        } else {
          K.box(o.trim2 || o.trim, x, y0, z, o.pil[1], H - y0 - 0.6, 0.36, e.ry);
          K.box(o.trim, x, H - 1.3, z, o.pil[1] + 0.3, 0.6, 0.5, e.ry);
        }
        // foot and neck
        const pw = o.pil[2] == 'col' ? 0.95 : o.pil[1];
        tooth(s, y0, 0.2, pw + 0.28, 0.3, 0.6);
        tooth(s, y0 + 0.3, 0.2, pw + 0.14, 0.14, 0.5);
        tooth(s, H - 1.62, 0.2, pw + 0.12, 0.13, 0.46);
      }
    // ---- pinnacles, battlements
    if (o.pin)
      for (let i = 0; i <= n; i += o.pin[1] || 1) {
        const [x, z] = at(Math.min(e.l - 0.3, Math.max(0.3, i * B)), 0.1);
        K.box(o.trim, x, H + 0.5, z, 0.62, o.pin[0], 0.62, e.ry);
        cone(K, o.trim, x, H + 0.5 + o.pin[0], z, 0.55, o.pin[0] * 0.9);
      }
    if (o.cren)
      for (let s = 0.6; s < e.l; s += 1.7) {
        const [x, z] = at(s, 0.05);
        K.box(o.trim2 || o.wall, x, H + 0.6 + (o.par ?? 1.1), z, 0.95, 0.75, 0.4, e.ry);
      }
  }
  return { E, H };
}
/**
 * Steps, columns, entablature and pediment. Returns a kit whose back is at z = 0 and which faces +z.
 * o.w: width. o.d: depth. o.h: height to the top of the columns. o.n: columns in a row. o.rows: rows (1).
 * o.r: column radius. o.base: height of the floor. o.ped: height of the pediment, 0 for none.
 * o.m, o.step, o.tym: materials of the whole, the steps and the field in the pediment.
 */
function portico(o) {
  const s = new Kit(),
    { w, d, h, n, m } = o,
    b = o.base || 1.2;
  s.box(m, 0, 0, d / 2, w, b, d);
  for (let i = 0; i < Math.ceil(b / 0.3); i++)
    s.box(o.step || m, 0, 0, d + 0.2 + i * 0.42, w - 0.6, b - i * 0.3, 0.44);
  for (let r = 0; r < (o.rows || 1); r++)
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + 1.1 + (i * (w - 2.2)) / (n - 1),
        z = d - 1 - r * 2.6;
      s.cyl(m, x, b, z, o.r || 0.72, (o.r || 0.72) * 0.84, h - b - 0.6, 16);
      s.box(m, x, h - 0.75, z, (o.r || 0.72) * 2.7, 0.75, (o.r || 0.72) * 2.7);
      s.box(m, x, b, z, (o.r || 0.72) * 2.5, 0.35, (o.r || 0.72) * 2.5);
    }
  s.box(m, 0, h, d / 2, w, 2, d);
  s.box(m, 0, h + 2, d / 2, w + 1, 0.5, d + 0.6);
  if (o.ped) {
    prism(s, m, 0, h + 2.5, d / 2, w + 1, o.ped, d + 0.5);
    prism(s, o.tym || m, 0, h + 3, d + 0.32, w - 3.4, o.ped * 0.66, 0.1);
  } else s.box(m, 0, h + 2.5, d / 2, w, 1.3, d);
  return s;
}
/** Puts kit s on wall e. t: place along it, 0..1. out: metres in front of it. y: height. */
const place = (K, s, e, t = 0.5, out = 0, y = 0) =>
  into(K, s, e.a[0] + e.t[0] * e.l * t + e.n[0] * out, y, e.a[1] + e.t[1] * e.l * t + e.n[1] * out, e.ry);
/** Collision walls round something w wide and d deep in front of wall e, at t (0..1) along it. */
const guard = (e, t, w, d) => {
  const c = e.l * t,
    P = (s, o) => [e.a[0] + e.t[0] * s + e.n[0] * o, e.a[1] + e.t[1] * s + e.n[1] * o],
    a = P(c - w / 2, 0),
    b = P(c - w / 2, d),
    q = P(c + w / 2, d),
    r = P(c + w / 2, 0);
  M.wall(...a, ...b);
  M.wall(...b, ...q);
  M.wall(...q, ...r);
};
/** Clock of radius r that faces +z. */
const clock = (s, m, x, y, z, r) => {
  s.add(m, new THREE.CylinderGeometry(r, r, 0.16, 24).rotateX(PI / 2).translate(x, y, z));
  s.add(L.hdark, new THREE.TorusGeometry(r, 0.12, 6, 24).translate(x, y, z + 0.08));
  s.box(L.hdark, x, y, z + 0.12, 0.12, r * 0.8, 0.04);
  s.box(L.hdark, x + r * 0.25, y - 0.06, z + 0.12, r * 0.55, 0.12, 0.04);
};
/** Simple standing statue. k: size. */
const statue = (s, m, x, y, z, k = 1) => {
  s.cyl(m, x, y, z, 0.62 * k, 0.36 * k, 1.9 * k, 8);
  s.cyl(m, x, y + 1.8 * k, z, 0.42 * k, 0.3 * k, 0.8 * k, 8);
  s.add(m, new THREE.SphereGeometry(0.27 * k, 8, 6).translate(x, y + 2.9 * k, z));
};
/** Calls f(kit, q) for the four sides of a tower. f draws the side that faces +z. */
const four = (s, f) => {
  for (let q = 0; q < 4; q++) {
    const t = new Kit();
    f(t, q);
    into(s, t, 0, 0, 0, (q * PI) / 2);
  }
};
/** Builds every building in jobs that has an outline on the map. Call once, after loadMap(). */
export function buildHistoric(scene) {
  const H = M.hist;
  if (!H) return;
  // windows, all in one material, so that they light up together
  L.hwin = new THREE.MeshStandardMaterial({
    color: 0x1c2220,
    roughness: 0.25,
    metalness: 0.2,
    emissive: 0xffb35c,
    emissiveIntensity: 0,
  });
  L.hdark = new THREE.MeshStandardMaterial({ color: 0x14181a, roughness: 0.4 });
  const shut = surf(new THREE.MeshStandardMaterial({ color: 0x1f5a49, roughness: 0.7 }), SF.wood),
    red = stone(0xc4533f, { g: 0.72, c: 0.36, up: '.5,.25,.18', h: 40, s: SF.brick }),
    cream = stone(0xf0e4c4, { g: 0.75, up: '.8,.62,.4', h: 45 }),
    white = stone(0xf6f2e8, { g: 0.76, up: '.85,.72,.55', h: 50 }),
    yellow = stone(0xf0d692, { g: 0.78, up: '.8,.6,.35', h: 40 }),
    brick = stone(0xc25a42, { g: 0.7, c: 0.36, up: '.5,.25,.18', h: 40, s: SF.brick }),
    slate = stone(0x7a332b, { g: 0.8, s: SF.brick }),
    grey = stone(0xb9bcb8, { g: 0.7 }),
    // eslint-disable-next-line no-unused-vars -- making a material uses up an id, which can change drawing order
    glass = new THREE.MeshStandardMaterial({ color: 0x2a3b45, roughness: 0.15, metalness: 0.5 }),
    green = stone(0x2f7a58, { g: 0.7, s: SF.paint }),
    gold = surf(
      new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 0.85, roughness: 0.3 }),
      SF.metal,
      { a: 0.6 },
    ),
    bronze = surf(
      new THREE.MeshStandardMaterial({ color: 0x26352f, metalness: 0.7, roughness: 0.4 }),
      SF.metal,
      { size: 1.4 },
    );
  // F: one storey for raise(): height, opening height, opening width, arch, sill, extras
  const F = (h, o, w, k, s = 1, x = {}) => ({ h, o, w, k, s, ...x }),
    done = (K, o) => K.build(scene);
  const get = k => H[k] && ring(H[k]);
  // One function per building. The key is the name of its outline, see HIST in tools/build-data.mjs.
  const jobs = {
    // ---- Writers' Building
    writers(p) {
      const K = new Kit(),
        r = raise(K, p, {
          wall: red,
          trim: cream,
          y: 1,
          bay: 4.3,
          rail: 1,
          pil: [6.4, 0.7],
          floors: [
            F(5.4, 4, 2.5, 0.5, 0.3),
            F(5.8, 4.2, 2.2, 0.5, 0.8, { ped: 1 }),
            F(5.2, 3.4, 2.1, 0.25, 0.9),
          ],
        }),
        e = front(r.E, 0, 1),
        h = r.H;
      // projecting bays with columns: [place along the front, width, the big one]
      for (const [t, w, big] of [
        [0.05, 15, 0],
        [0.28, 15, 0],
        [0.5, 24, 1],
        [0.72, 15, 0],
        [0.95, 15, 0],
      ]) {
        const s = new Kit(),
          n = big ? 5 : 3;
        s.box(red, 0, 0, 1.2, w, h + 1.5, 2.6);
        s.box(cream, 0, h + 1.5, 1.3, w + 1, 0.8, 3.2);
        prism(s, cream, 0, h + 2.3, 1.3, w + 1, big ? 6 : 4, 3);
        prism(s, red, 0, h + 2.8, 2.85, w - 3, big ? 4 : 2.5, 0.12);
        for (let i = 0; i < n; i++) {
          const x = (i - (n - 1) / 2) * (w / n);
          for (const [y, o] of [
            [1, 4.3],
            [7, 4.6],
            [12.6, 3.4],
          ]) {
            s.add(cream, pane(2.7, o + 0.4, 0.5).translate(x, y, 2.54));
            s.add(L.hwin, pane(2.1, o, 0.5).translate(x, y, 2.6));
          }
        }
        for (let i = 0; i <= n; i++) {
          const x = (i - n / 2) * (w / n) * 0.97;
          s.cyl(cream, x, 6.4, 2.9, 0.5, 0.42, h - 6.2, 12);
          s.box(cream, x, h - 0.2, 2.9, 1.3, 0.8, 1.3);
          s.box(red, x, 0, 2.9, 1.2, 6.4, 1.2);
        }
        statue(s, cream, 0, h + (big ? 8.2 : 6.1), 1.4, big ? 1.7 : 1);
        if (big) for (const a of [-1, 1]) statue(s, cream, a * w * 0.44, h + 2.6, 1.6, 1.1);
        place(K, s, e, t, 0);
        guard(e, t, w, 3.3);
      }
      done(K);
    },
    // ---- Calcutta High Court
    highcourt(p) {
      const K = new Kit(),
        r = raise(K, p, {
          wall: red,
          trim: cream,
          y: 0.8,
          bay: 5.2,
          pin: [2.4, 2],
          trim2: cream,
          par: 1.3,
          cren: 1,
          floors: [F(7, 5.6, 3.4, 0.8, 0.2), F(6.6, 4.9, 2.9, 0.8, 0.8), F(4.8, 2.9, 1, 0.8, 1, { n: 3 })],
        }),
        e = front(r.E, 0.35, 1),
        h = r.H,
        s = new Kit();
      // ---- the tower in the middle
      s.box(red, 0, 0, 2, 12, h + 12, 12);
      for (const y of [7.6, 14.4, h + 0.6, h + 11.4]) s.box(cream, 0, y, 2, 12.6, 0.6, 12.6);
      s.add(cream, pane(6.4, 6.8, 0.8).translate(0, 0.2, 8.06));
      s.add(L.hdark, pane(5, 6, 0.8).translate(0, 0.2, 8.12));
      for (const y of [9, h + 2.4]) {
        s.add(cream, pane(4.4, 5, 0.8).translate(0, y, 8.06));
        s.add(L.hwin, pane(3.2, 4.3, 0.8).translate(0, y, 8.12));
      }
      const b = new Kit();
      b.box(cream, 0, h + 12, 0, 11.4, 9, 11.4);
      four(b, t => {
        t.add(red, pane(6.8, 7.6, 0.8).translate(0, h + 12.6, 5.76));
        t.add(cream, new THREE.TorusGeometry(1.7, 0.3, 6, 20).translate(0, h + 16, 5.85));
        t.add(L.hdark, new THREE.CircleGeometry(1.5, 20).translate(0, h + 16, 5.82));
        const g = new THREE.Shape([
          new THREE.Vector2(-5.7, 0),
          new THREE.Vector2(5.7, 0),
          new THREE.Vector2(0, 8),
        ]);
        t.add(
          cream,
          new THREE.ExtrudeGeometry(g, { depth: 0.7, bevelEnabled: false }).translate(0, h + 21, 5),
        );
      });
      for (const a of [-1, 1])
        for (const c of [-1, 1]) {
          b.cyl(cream, a * 5.9, h + 8, c * 5.9, 1.15, 1.05, 16, 8);
          cone(b, cream, a * 5.9, h + 24, c * 5.9, 1.3, 6.5, 8);
        }
      cone(b, slate, 0, h + 21, 0, 7.4, 15);
      b.cyl(gold, 0, h + 36, 0, 0.12, 0.05, 3, 6);
      into(s, b, 0, 0, 2, 0);
      place(K, s, e, 0.5, 0);
      guard(e, 0.5, 12, 8);
      // ---- small roofs near the ends of the long walls
      for (const q of r.E)
        if (q.l > 28)
          for (const t of [0.06, 0.94]) {
            const c = new Kit();
            c.box(red, 0, h, -3.4, 9, 2.6, 7);
            c.box(cream, 0, h + 2.6, -3.4, 9.6, 0.5, 7.6);
            cone(c, slate, 0, h + 3.1, -3.4, 6.4, 5);
            place(K, c, q, t);
          }
      done(K);
    },
    // ---- Raj Bhavan
    rajbhavan(p) {
      const K = new Kit(),
        r = raise(K, p, {
          wall: yellow,
          trim: cream,
          y: 1.6,
          bay: 4.6,
          rail: 1,
          pil: [6, 0.6],
          floors: [
            F(4.4, 2.8, 1.9, 0.5, 0.8),
            F(6.4, 4, 1.8, 0, 1, { ped: 1, shut }),
            F(4, 2, 1.7, 0, 1, { shut }),
          ],
        });
      // the entrance is on the north side; c is the point on the map that dome and portico line up with
      const N = r.E.filter(e => e.n[1] < -0.75 && e.m[0] > -396 && e.m[0] < -336).sort(
          (a, b) => a.m[1] - b.m[1],
        ),
        e = N.find(q => q.l > 5) || N[0] || front(r.E, 0, -1);
      const c = [-365, -296],
        ry = e.ry,
        d = (e.m[0] - c[0]) * e.n[0] + (e.m[1] - c[1]) * e.n[1];
      const s = portico({
        w: 21,
        d: 7,
        h: 15.4,
        n: 6,
        m: white,
        ped: 4.6,
        base: 4.4,
        r: 0.85,
        tym: cream,
        step: white,
      });
      into(K, s, c[0] + e.n[0] * d, 0, c[1] + e.n[1] * d, ry);
      K.cyl(white, c[0], r.H, c[1], 8.5, 8.5, 3.4, 28);
      K.dome(grey, c[0], r.H + 3.4, c[1], 8.2, 7);
      statue(K, bronze, c[0], r.H + 10.2, c[1], 1.2);
      const w = {
        a: [c[0] + e.n[0] * d - e.t[0] * 10.5, c[1] + e.n[1] * d - e.t[1] * 10.5],
        t: e.t,
        n: e.n,
        l: 21,
      };
      guard(w, 0.5, 21, 13);
      done(K);
    },
    // ---- Town Hall, a portico on both sides
    townhall(p) {
      const K = new Kit(),
        r = raise(K, p, {
          wall: white,
          trim: cream,
          y: 1.8,
          bay: 4.8,
          rail: 1,
          pil: [1.8, 0.8],
          floors: [F(6.4, 4, 2, 0, 1, { shut }), F(6.6, 4.2, 2, 0, 1.1, { ped: 1, shut })],
        });
      for (const [x, z, w] of [
        [0.3, 1, 22],
        [-0.3, -1, 14],
      ]) {
        const e = front(r.E, x, z),
          W = Math.min(w, e.l);
        place(
          K,
          portico({ w: W, d: 5.6, h: 13.6, n: W > 18 ? 8 : 6, m: white, ped: 4, base: 1.8, r: 0.78 }),
          e,
          0.5,
        );
        guard(e, 0.5, W, 7);
      }
      done(K);
    },
    // ---- Indian Museum
    museum(p) {
      const K = new Kit(),
        r = raise(K, p, {
          wall: white,
          trim: cream,
          y: 1,
          bay: 4.4,
          rail: 1,
          pil: [7, 0.7, 'col'],
          floors: [F(6, 4.6, 2.9, 0.5, 0.2), F(7.6, 4.6, 2, 0, 1.2, { ped: 1, shut })],
        }),
        e = front(r.E, -1, 0);
      place(K, portico({ w: 22, d: 4.4, h: 13.6, n: 6, m: white, base: 1, r: 0.7, ped: 0 }), e, 0.5, -1);
      guard(e, 0.5, 22, 3.8);
      for (const t of [0.04, 0.96]) {
        const s = new Kit();
        s.box(white, 0, 0, 0.6, 9, r.H + 2.4, 2);
        s.box(cream, 0, r.H + 2.4, 0.6, 9.8, 0.6, 2.8);
        s.add(cream, pane(4, 5.4, 0.5).translate(0, 8, 1.63));
        s.add(shut, pane(3.2, 4.8, 0.5).translate(0, 8, 1.68));
        place(K, s, e, t);
      }
      done(K);
    },
    // ---- Oberoi Grand hotel, with an arcade over the footpath
    oberoi(p) {
      const K = new Kit(),
        r = raise(K, p, {
          wall: white,
          trim: cream,
          y: 0.4,
          bay: 4.6,
          rail: 1,
          pil: [6, 0.5],
          floors: [
            F(5.6, 4.4, 3.2, 0.5, 0.1),
            F(4.6, 3.2, 1.8, 0.5, 0.9),
            F(4.6, 3.2, 1.8, 0, 0.9, { ped: 1 }),
            F(4.2, 2.7, 1.7, 0, 0.9),
          ],
        }),
        e = front(r.E, -1, 0.1);
      const n = Math.floor(e.l / 4.6);
      for (let i = 0; i <= n; i++) {
        const s = (i * e.l) / n,
          x = e.a[0] + e.t[0] * s + e.n[0] * 2.9,
          z = e.a[1] + e.t[1] * s + e.n[1] * 2.9;
        K.cyl(white, x, 0, z, 0.38, 0.34, 5, 12);
        K.box(cream, x, 5, z, 0.95, 0.4, 0.95, e.ry);
        M.wall(x - 0.35, z, x + 0.35, z);
        M.wall(x, z - 0.35, x, z + 0.35);
      }
      const s = new Kit();
      s.box(white, 0, 5.4, 1.6, e.l, 0.7, 3.4);
      s.box(cream, 0, 6.9, 3.1, e.l, 0.2, 0.25);
      for (let x = -e.l / 2; x < e.l / 2; x += 1.1) s.box(cream, x, 6.1, 3.1, 0.12, 0.85, 0.12);
      prism(s, cream, 0, r.H + 1.4, 0.2, 20, 4, 1.2);
      place(K, s, e, 0.5);
      done(K);
    },
    // ---- Howrah station
    station(p) {
      const K = new Kit(),
        r = raise(K, p, {
          wall: brick,
          trim: cream,
          y: 0.8,
          bay: 4.7,
          par: 1.4,
          floors: [
            F(5.6, 4.2, 2.8, 0.5, 0.2),
            F(5, 3.3, 1.5, 0.5, 0.9, { n: 2 }),
            F(4.8, 3, 1.4, 0.5, 0.9, { n: 2 }),
          ],
        }),
        e = r.E.reduce((a, b) => (a.l > b.l ? a : b)),
        h = r.H;
      // one tower at t along the front. k: size, c: with a clock
      const tw = (t, k, c) => {
        const s = new Kit(),
          w = 9 * k,
          T = h + 9 * k;
        s.box(brick, 0, 0, -1.5, w, T, w);
        for (const y of [6.2, 11.2, h, T - 3.6]) s.box(cream, 0, y, -1.5, w + 0.5, 0.5, w + 0.5);
        const b = new Kit();
        four(b, q => {
          for (const x of [-1, 0, 1]) {
            q.add(cream, pane(1.7, 3, 0.5).translate(x * w * 0.29, T - 7.4, w / 2 + 0.04));
            q.add(L.hwin, pane(1.2, 2.6, 0.5).translate(x * w * 0.29, T - 7.3, w / 2 + 0.09));
          }
          for (const y of [1, 7.2, 12.2]) {
            q.add(cream, pane(3.4, 4, 0.5).translate(0, y, w / 2 + 0.04));
            q.add(L.hwin, pane(2.7, 3.5, 0.5).translate(0, y, w / 2 + 0.09));
          }
          if (c) clock(q, cream, 0, T - 1.2, w / 2 + 0.12, 1.7);
        });
        into(s, b, 0, 0, -1.5, 0);
        s.box(cream, 0, T + (c ? 1.2 : 0), -1.5, w + 1.4, 0.6, w + 1.4);
        if (c) s.box(brick, 0, T, -1.5, w, 1.2, w);
        cone(s, slate, 0, T + 0.6 + (c ? 1.2 : 0), -1.5, w * 0.86, 4.6 * k);
        s.cyl(cream, 0, T + 5 + (c ? 1.2 : 0), -1.5, 0.16, 0.05, 2, 6);
        place(K, s, e, t, 0);
        guard(e, t, w, w / 2 - 1.5);
      };
      for (const t of [0.04, 0.12, 0.27, 0.35, 0.455, 0.545, 0.65, 0.73, 0.88, 0.96])
        tw(t, t > 0.4 && t < 0.6 ? 1.18 : 1, t > 0.4 && t < 0.5);
      done(K);
    },
    // ---- New Market
    newmarket(p) {
      const K = new Kit(),
        r = raise(K, p, {
          wall: brick,
          trim: cream,
          y: 0.6,
          bay: 6,
          par: 1,
          cren: 1,
          floors: [F(8, 5.6, 4, 0.5, 0.2)],
        }),
        h = r.H;
      // ---- gables along the long walls
      for (const e of r.E)
        if (e.l > 24)
          for (let s = 9; s < e.l - 6; s += 15) {
            const g = new Kit();
            g.box(brick, 0, 0, 0.2, 9, h, 1);
            prism(g, brick, 0, h, 0.2, 9.6, 4.6, 1);
            prism(g, cream, 0, h + 4, 0.2, 4, 1.7, 1.3);
            g.add(cream, pane(5, 3, 0.5).translate(0, h - 0.6, 0.74));
            g.add(L.hwin, pane(4.1, 2.5, 0.5).translate(0, h - 0.4, 0.79));
            place(K, g, e, s / e.l);
          }
      // ---- the clock tower
      const e = front(r.E, -0.3, -1),
        s = new Kit();
      s.box(brick, 0, 0, 0, 8.4, 25, 8.4);
      for (const y of [8, 16, 24.6]) s.box(cream, 0, y, 0, 9, 0.6, 9);
      four(s, q => {
        for (const x of [-2, 0, 2]) {
          q.add(cream, pane(1.6, 4.6, 0.5).translate(x, 10, 4.24));
          q.add(shut, pane(1.1, 4.1, 0.5).translate(x, 10, 4.29));
        }
        clock(q, cream, 0, 20.6, 4.3, 2.1);
        const g = new THREE.Shape([
          new THREE.Vector2(-4.2, 0),
          new THREE.Vector2(4.2, 0),
          new THREE.Vector2(0, 5),
        ]);
        q.add(
          brick,
          new THREE.ExtrudeGeometry(g, { depth: 0.7, bevelEnabled: false }).translate(0, 25.2, 3.5),
        );
        q.add(cream, pane(5.6, 6.4, 0.5).translate(0, 0.3, 4.24));
        q.add(L.hdark, pane(4.6, 5.8, 0.5).translate(0, 0.3, 4.29));
      });
      for (const a of [-1, 1])
        for (const b of [-1, 1]) {
          s.box(cream, a * 4.1, 25, b * 4.1, 1, 3, 1);
          cone(s, cream, a * 4.1, 28, b * 4.1, 0.8, 1.8);
        }
      cone(s, green, 0, 25.2, 0, 5.4, 9);
      s.box(green, 0, 32, 0, 2, 2.4, 2);
      cone(s, green, 0, 34.4, 0, 1.7, 2.6);
      s.cyl(gold, 0, 37, 0, 0.1, 0.03, 4, 6);
      guard(e, 0.08, 8.4, 2.3);
      place(K, s, e, 0.08, -2);
      done(K);
    },
    // ---- St Paul's Cathedral. Not from an outline: placed by hand at x, z.
    paul() {
      const K = new Kit(),
        x = -451,
        z = 2254,
        ry = -0.175,
        s = new Kit();
      s.box(white, 0, 0, 0, 76, 15, 20);
      s.box(white, 0, 0, 0, 14, 16, 30);
      // ---- nave and transept
      const body = (w, d) => {
        for (const b of [-1, 1]) {
          s.box(white, 0, 15, b * (d / 2 - 0.2), w, 1.4, 0.5);
          for (let u = -w / 2 + 0.5; u < w / 2; u += 1.7)
            s.box(white, u, 16.4, b * (d / 2 - 0.2), 0.9, 0.8, 0.5);
        }
      };
      body(76, 20);
      // ---- buttresses and windows between them
      for (const b of [-1, 1])
        for (let i = 0; i <= 11; i++) {
          const u = -37.4 + i * 6.8;
          if (Math.abs(u) < 7.5) continue;
          s.box(white, u, 0, b * 10.7, 1.3, 13, 1.6);
          s.box(white, u, 13, b * 10.4, 1.1, 5.4, 1.1);
          cone(s, white, u, 18.4, b * 10.4, 0.95, 3.4);
          if (i < 11 && Math.abs(u + 3.4) > 8) {
            const q = new Kit();
            q.add(cream, pane(3, 10.2, 0.8).translate(0, 2.4, 0.05));
            q.add(L.hwin, pane(2.3, 9.6, 0.8).translate(0, 2.5, 0.1));
            q.box(white, 0, 2.5, 0.12, 0.2, 8.8, 0.12);
            into(s, q, u + 3.4, 0, b * 10, b > 0 ? 0 : PI);
          }
        }
      s.box(grey, 0, 15, 0, 75, 0.5, 19);
      // ---- fronts of the transept
      for (const b of [-1, 1]) {
        const q = new Kit();
        prism(q, white, 0, 16, 0, 14.6, 6.4, 1.2);
        q.add(cream, new THREE.CircleGeometry(2.5, 28).translate(0, 14.6, 0.62));
        q.add(L.hwin, new THREE.CircleGeometry(2.05, 28).translate(0, 14.6, 0.66));
        for (let i = 0; i < 8; i++) {
          const a = (i * PI) / 4;
          q.bar(white, V(0, 14.6, 0.7), V(Math.cos(a) * 2.1, 14.6 + Math.sin(a) * 2.1, 0.7), 0.16);
        }
        for (const u of [-4, 0, 4]) {
          q.add(cream, pane(u ? 2.4 : 3.4, u ? 7.4 : 9.6, 0.8).translate(u, 1, 0.65));
          q.add(L.hwin, pane(u ? 1.8 : 2.7, u ? 7 : 9.1, 0.8).translate(u, 1, 0.7));
        }
        for (const u of [-7, 7]) {
          q.box(white, u, 0, 0, 1.6, 19, 1.8);
          cone(q, white, u, 19, 0, 1.2, 4.4);
        }
        into(s, q, 0, 0, b * 15, b > 0 ? 0 : PI);
      }
      // ---- the two ends
      for (const a of [-1, 1]) {
        const q = new Kit();
        prism(q, white, 0, 15.6, 0, 20, 6.6, 1);
        q.add(cream, pane(7, 12, 0.8).translate(0, 1.4, 0.55));
        q.add(L.hwin, pane(6, 11.4, 0.8).translate(0, 1.5, 0.6));
        for (const u of [-1.4, 0, 1.4]) q.box(white, u, 1.5, 0.65, 0.2, 9.4, 0.1);
        for (const u of [-9.6, 9.6]) {
          q.box(white, u, 0, 0, 2, 20, 2);
          cone(q, white, u, 20, 0, 1.5, 5);
        }
        into(s, q, a * 38, 0, 0, (a * PI) / 2);
      }
      // ---- tower
      const t = new Kit();
      t.box(white, 0, 15, 0, 11, 27, 11);
      for (const y of [22, 33, 41.6]) t.box(cream, 0, y, 0, 11.7, 0.5, 11.7);
      four(t, q => {
        for (const u of [-2.3, 2.3]) {
          q.add(cream, pane(2.9, 9.4, 0.8).translate(u, 23, 5.54));
          q.add(L.hwin, pane(2.2, 8.8, 0.8).translate(u, 23, 5.6));
        }
        clock(q, cream, 0, 37.4, 5.6, 2);
        for (let u = -5; u <= 5; u += 1.65) q.box(white, u, 42.1, 5.4, 0.9, 1.9, 0.5);
      });
      for (const a of [-1, 1])
        for (const b of [-1, 1]) {
          t.box(white, a * 5.4, 15, b * 5.4, 2.1, 30, 2.1);
          cone(t, white, a * 5.4, 45, b * 5.4, 1.7, 11);
          for (const [c, d] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ])
            cone(t, white, a * 5.4 + c * 0.9, 45, b * 5.4 + d * 0.9, 0.4, 3);
        }
      into(s, t, 0, 0, 0, 0);
      into(K, s, x, 0, z, ry);
      // ---- collision walls. W takes points in the cathedral's own axes
      const C = Math.cos(ry),
        S = Math.sin(ry),
        W = (a, b, c, d) =>
          M.wall(x + a * C + b * S, z - a * S + b * C, x + c * C + d * S, z - c * S + d * C);
      W(-39, -11, -8, -11);
      W(8, -11, 39, -11);
      W(-39, 11, -8, 11);
      W(8, 11, 39, 11);
      W(-39, -11, -39, 11);
      W(39, -11, 39, 11);
      for (const b of [-1, 1]) {
        W(-8, b * 16, 8, b * 16);
        W(-8, b * 11, -8, b * 16);
        W(8, b * 11, 8, b * 16);
      }
      done(K);
    },
    // ---- Nakhoda Mosque
    nakhoda(p) {
      const deep = stone(0xb8443a, { g: 0.72, up: '.5,.3,.25', h: 45 }),
        iv = stone(0xf2ead2, { g: 0.8, up: '.7,.75,.6', h: 70, s: SF.stone }),
        dom = stone(0xe6ebe4, { g: 0.8, r: 0.35, up: '.5,.8,.7', h: 70 }),
        tip = stone(0x4f8f83, { r: 0.4, g: 0.8, s: SF.paint });
      const K = new Kit(),
        r = raise(K, p, {
          wall: deep,
          trim: iv,
          trim2: deep,
          y: 0.8,
          bay: 3.9,
          par: 1.3,
          cren: 1,
          pil: [0.8, 0.7],
          floors: [F(5.4, 4, 2.4, 0.8, 0.3), F(5.2, 3.7, 2.2, 0.8, 0.8), F(5.2, 3.7, 2.2, 0.8, 0.8)],
        }),
        h = r.H,
        // the main gate goes on the long wall that is nearest to a street
        E = r.E.filter(e => e.l > 16).sort((a, b) => {
          const d = e => {
            const q = nearRoad(e.m[0] + e.n[0] * 3, e.m[1] + e.n[1] * 3, 3);
            return q ? q.d : 99;
          };
          return d(a) - d(b);
        }),
        e = E[0];
      // onion dome of radius R, with its gold tip
      const dome = (k, m, x, y, z, R) => {
        const q = [];
        for (let i = 0; i <= 16; i++) {
          const t = (i / 16) * PI;
          q.push(
            new THREE.Vector2(
              Math.max(0.01, R * Math.sin(t * 0.86 + 0.35) * (t > 2.2 ? 1 - (t - 2.2) * 0.35 : 1)),
              y + (1 - Math.cos(t)) * R * 0.68,
            ),
          );
        }
        q[16].x = 0.01;
        k.add(m, new THREE.LatheGeometry(q, 24).translate(x, 0, z));
        k.cyl(gold, x, y + R * 1.33, z, 0.12 * R ** 0.5, 0.02, R * 0.75, 8);
      };
      // minaret T metres tall, w thick, with balconies and a small dome
      const min = (k, x, z, T, w) => {
        k.cyl(iv, x, 0, z, w, w * 0.8, T, 14);
        for (const f of [0.45, 0.68, 0.88]) {
          k.cyl(iv, x, T * f, z, w * 0.9, w * 1.6, w * 0.7, 14);
          k.cyl(iv, x, T * f + w * 0.7, z, w * 1.6, w * 1.6, w * 0.45, 14);
        }
        for (let i = 0; i < 8; i++) {
          const a = (i * PI) / 4;
          k.cyl(iv, x + Math.cos(a) * w * 0.8, T, z + Math.sin(a) * w * 0.8, w * 0.13, w * 0.12, w * 1.7, 6);
        }
        k.cyl(iv, x, T + w * 1.7, z, w * 1.15, w * 1.15, w * 0.3, 14);
        dome(k, tip, x, T + w * 2, z, w);
      };
      // ---- the gate
      const s = new Kit();
      s.box(deep, 0, 0, 0.4, 12, h + 6, 4.4);
      s.box(iv, 0, h + 6, 0.4, 12.8, 0.8, 5);
      s.add(iv, pane(9.6, h + 3.2, 0.8).translate(0, 0.4, 2.64));
      s.add(deep, pane(8.4, h + 2.4, 0.8).translate(0, 0.4, 2.7));
      s.add(iv, pane(6.8, h + 0.4, 0.8).translate(0, 0.4, 2.76));
      s.add(L.hdark, pane(5.9, h - 0.4, 0.8).translate(0, 0.4, 2.82));
      for (const a of [-1, 1]) {
        min(s, a * 6.4, 2, h + 10, 0.95);
        s.add(gold, new THREE.CircleGeometry(0.6, 16).translate(a * 3, h + 3.6, 2.72));
      }
      place(K, s, e, 0.5, -2);
      guard(e, 0.5, 13, 1);
      // ---- domes and minarets on the roof. c: middle of the outline
      const c = [p.reduce((a, q) => a + q[0], 0) / p.length, p.reduce((a, q) => a + q[1], 0) / p.length];
      for (const [u, R] of [
        [0, 6],
        [-12, 4.2],
        [12, 4.2],
      ]) {
        const x = c[0] + e.t[0] * u - e.n[0] * 2,
          z = c[1] + e.t[1] * u - e.n[1] * 2;
        K.cyl(iv, x, h, z, R * 1.02, R * 1.02, 2.8, 20);
        dome(K, dom, x, h + 2.8, z, R);
      }
      for (const u of [-1, 1])
        min(K, c[0] + e.t[0] * u * 17 - e.n[0] * 7, c[1] + e.t[1] * u * 17 - e.n[1] * 7, 43, 1.75);
      for (const q of p) min(K, q[0] + (c[0] - q[0]) * 0.03, q[1] + (c[1] - q[1]) * 0.03, h + 6, 0.7);
      done(K);
    },
    // ---- Birla Planetarium. Not from an outline: placed by hand at x, z.
    planet() {
      const K = new Kit(),
        x = -379,
        z = 2113;
      K.cyl(white, x, 0, z, 25.4, 25.4, 0.8, 48);
      K.cyl(cream, x, 0.8, z, 23, 23, 7.2, 48);
      for (let i = 0; i < 48; i++) {
        const a = (i / 48) * 2 * PI;
        K.cyl(white, x + Math.cos(a) * 23.6, 0.8, z + Math.sin(a) * 23.6, 0.32, 0.32, 6.8, 8);
        if (i % 2)
          K.add(
            L.hdark,
            pane(1.9, 4.6, 0.5)
              .rotateY(PI / 2 - a)
              .translate(x + Math.cos(a) * 23.08, 1.2, z + Math.sin(a) * 23.08),
          );
      }
      K.cyl(white, x, 7.6, z, 24.8, 24.8, 1.3, 48);
      K.cyl(cream, x, 8.9, z, 17.6, 17.6, 2.2, 48);
      K.cyl(white, x, 11.1, z, 18.2, 18.2, 0.5, 48);
      K.dome(white, x, 11.6, z, 16.6, 14.6);
      K.box(white, x, 25.6, z, 5, 2.4, 5);
      K.box(cream, x, 28, z, 5.8, 0.5, 5.8);
      for (let i = 0; i < 3; i++) K.cyl(white, x, 29 + i * 1.1, z, 2 - i * 0.5, 2 - i * 0.5, 0.35, 20);
      K.cyl(cream, x, 28.4, z, 0.25, 0.1, 5.6, 8);
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * 2 * PI,
          b = ((i + 1) / 24) * 2 * PI;
        M.wall(x + Math.cos(a) * 25, z + Math.sin(a) * 25, x + Math.cos(b) * 25, z + Math.sin(b) * 25);
      }
      done(K);
    },
    // ---- General Post Office
    gpo(p) {
      const K = new Kit(),
        s = new Kit(),
        r = raise(K, p, {
          wall: white,
          trim: cream,
          trim2: white,
          y: 1.3,
          bay: 4.4,
          rail: 1,
          pil: [1.3, 0.7, 'col'],
          floors: [F(7.4, 5.2, 2.1, 0.5, 0.6, { shut }), F(7, 4, 1.8, 0, 1.2, { ped: 1, shut })],
        });
      // roof, drawn in towards the middle
      solid(
        K,
        slate,
        p.map(q => [q[0] + (-362 - q[0]) * 0.09, q[1] + (-925 - q[1]) * 0.09]),
        r.H,
        2.2,
      );
      // ---- the round corner with its dome, built round 0, 0
      const cx = 0,
        cz = 0,
        R = 12.4;
      s.cyl(white, cx, 0, cz, R + 0.6, R + 0.6, 1.3, 40);
      s.cyl(cream, cx, 1.3, cz, 8.6, 8.6, 14.4, 36);
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * 2 * PI;
        s.cyl(white, cx + Math.cos(a) * 11, 1.3, cz + Math.sin(a) * 11, 0.9, 0.74, 13.4, 16);
        s.cyl(white, cx + Math.cos(a) * 11, 14.6, cz + Math.sin(a) * 11, 0.8, 1.2, 0.9, 12);
        const b = a + PI / 18;
        s.add(
          L.hwin,
          pane(2, 6, 0.5)
            .rotateY(PI / 2 - b)
            .translate(cx + Math.cos(b) * 8.66, 2, cz + Math.sin(b) * 8.66),
        );
        s.add(
          shut,
          pane(1.7, 4, 0)
            .rotateY(PI / 2 - b)
            .translate(cx + Math.cos(b) * 8.66, 9.6, cz + Math.sin(b) * 8.66),
        );
      }
      s.cyl(white, cx, 15.5, cz, R, R, 1.9, 40);
      s.cyl(cream, cx, 17.4, cz, R + 0.7, R + 0.7, 0.6, 40);
      s.cyl(white, cx, 18, cz, R - 0.3, R - 0.3, 1.5, 40);
      s.cyl(white, cx, 19.5, cz, 9.8, 9.4, 2.2, 36);
      s.cyl(white, cx, 21.7, cz, 8.7, 8.7, 8.4, 36);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * 2 * PI,
          b = a + PI / 16;
        s.cyl(white, cx + Math.cos(b) * 8.9, 21.7, cz + Math.sin(b) * 8.9, 0.42, 0.38, 8.2, 10);
        if (i % 4 == 2) continue;
        s.add(
          cream,
          pane(2.3, 5.8, 0.5)
            .rotateY(PI / 2 - a)
            .translate(cx + Math.cos(a) * 8.76, 22.8, cz + Math.sin(a) * 8.76),
        );
        s.add(
          L.hwin,
          pane(1.7, 5.2, 0.5)
            .rotateY(PI / 2 - a)
            .translate(cx + Math.cos(a) * 8.82, 23, cz + Math.sin(a) * 8.82),
        );
      }
      // ---- clocks on the drum
      for (let i = 0; i < 4; i++) {
        const q = new Kit(),
          a = ((i + 0.5) * PI) / 2;
        clock(q, cream, 0, 26, 8.9, 1.5);
        into(s, q, cx, 0, cz, PI / 2 - a);
      }
      s.cyl(cream, cx, 30, cz, 10, 10, 1, 36);
      s.cyl(white, cx, 31, cz, 9.2, 9, 1.6, 36);
      // ---- dome with ribs
      s.dome(white, cx, 32.6, cz, 9, 11.6);
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * 2 * PI;
        for (let k = 0; k < 7; k++) {
          const u = (k / 7) * 1.4,
            v = ((k + 1) / 7) * 1.4,
            P = t =>
              V(
                cx + Math.cos(a) * Math.cos(t) * 9.08,
                32.6 + Math.sin(t) * 11.7,
                cz + Math.sin(a) * Math.cos(t) * 9.08,
              );
          s.bar(white, P(u), P(v), 0.36, 0.26);
        }
      }
      s.cyl(white, cx, 44, cz, 1.5, 1.3, 2.2, 12);
      s.dome(white, cx, 46.2, cz, 1.4, 1.6);
      s.cyl(gold, cx, 47.7, cz, 0.12, 0.03, 4.6, 6);
      // ---- where the round corner stands
      const X = -339,
        Z = -898;
      into(K, s, X, 0, Z, 0.66);
      for (let i = 0; i < 16; i++) {
        const a = (i / 8) * PI,
          b = ((i + 1) / 8) * PI;
        M.wall(X + Math.cos(a) * 13, Z + Math.sin(a) * 13, X + Math.cos(b) * 13, Z + Math.sin(b) * 13);
      }
      done(K);
    },
    // ---- St Andrew's Church
    andrew(p) {
      church(p, -0.35, 1, 2.4);
    },
    // ---- St John's Church
    john(p) {
      church(p, -1, -0.3);
    },
    // ---- Royal Insurance Building
    royal(p) {
      const K = new Kit(),
        r = raise(K, p, {
          wall: red,
          trim: cream,
          y: 1,
          bay: 4.4,
          rail: 1,
          pil: [6.4, 0.6],
          floors: [
            F(5.6, 4.2, 2.6, 0.5, 0.3),
            F(4.8, 3.3, 1.9, 0.5, 0.8),
            F(4.8, 3.3, 1.9, 0, 0.8, { ped: 1 }),
            F(4.2, 2.6, 1.7, 0.5, 0.8),
          ],
        }),
        h = r.H;
      for (const e of r.E)
        if (e.l > 30) {
          const s = new Kit();
          s.cyl(cream, 0, h, -3, 3.6, 3.6, 4.4, 12);
          s.dome(green, 0, h + 4.4, -3, 3.7, 4.6);
          s.cyl(gold, 0, h + 9, -3, 0.1, 0.03, 3, 6);
          place(K, s, e, 0.07);
        }
      done(K);
    },
    // ---- Esplanade Mansions, with a round tower at one corner
    mansions(p) {
      const K = new Kit(),
        r = raise(K, p, {
          wall: white,
          trim: cream,
          y: 0.8,
          bay: 5,
          rail: 1,
          pil: [5.6, 0.45],
          floors: [
            F(5.4, 4, 3, 0.5, 0.2),
            F(4.4, 3, 2.2, 0.25, 0.8, { shut }),
            F(4.4, 3, 2.2, 0.5, 0.8, { shut }),
            F(4.2, 2.8, 2, 0.25, 0.8, { shut }),
          ],
        });
      const q = p.reduce((a, b) => (b[1] - b[0] * 0.4 > a[1] - a[0] * 0.4 ? b : a));
      K.cyl(white, q[0], 0, q[1], 4, 4, r.H + 4, 18);
      for (let i = 0; i < 12; i++) {
        const a = (i * PI) / 6,
          b = a + PI / 6;
        M.wall(
          q[0] + Math.cos(a) * 4,
          q[1] + Math.sin(a) * 4,
          q[0] + Math.cos(b) * 4,
          q[1] + Math.sin(b) * 4,
        );
      }
      K.cyl(cream, q[0], r.H + 4, q[1], 4.6, 4.6, 0.6, 18);
      K.dome(green, q[0], r.H + 4.6, q[1], 4, 4.6);
      done(K);
    },
    // ---- Presidency University
    presidency(p) {
      const K = new Kit(),
        r = raise(K, p, {
          wall: yellow,
          trim: white,
          y: 1,
          bay: 4.6,
          rail: 1,
          pil: [1, 0.6],
          floors: [F(6, 4.2, 2.2, 0.5, 0.8, { shut }), F(6, 4.1, 2, 0, 0.9, { ped: 1, shut })],
        }),
        e = front(r.E, 1, 0.4);
      place(K, portico({ w: Math.min(20, e.l), d: 5, h: 12.4, n: 6, m: white, ped: 3.8, r: 0.75 }), e, 0.5);
      guard(e, 0.5, Math.min(20, e.l), 6);
      const s = new Kit();
      clock(s, cream, 0, 15.8, 5.7, 1.1);
      place(K, s, e, 0.5);
      done(K);
    },
    // ---- Reserve Bank of India
    rbi(p) {
      tower(p, 17, 3.7, cream, grey);
    },
    // ---- Tata Centre
    tata(p) {
      tower(p, 18, 4.1, white, grey);
    },
  };
  /** Church with a portico and a steeple. x, z: direction that the front faces. d: depth of the portico. */
  function church(p, x, z, d = 4.6) {
    const K = new Kit(),
      r = raise(K, p, {
        wall: white,
        trim: cream,
        y: 0.9,
        bay: 5,
        rail: 1,
        pil: [0.9, 0.8],
        floors: [F(10.4, 7, 2.4, 0.5, 1.6, { shut })],
      }),
      e = front(r.E, x, z),
      h = r.H,
      w = Math.min(17, e.l);
    place(K, portico({ w, d, h: 10.6, n: 6, m: white, ped: 3.6, r: 0.7 }), e, 0.5);
    guard(e, 0.5, w, d + 1.2);
    const s = new Kit(),
      Z = -5;
    s.box(white, 0, h, Z, 8, 8, 8);
    s.box(cream, 0, h + 8, Z, 9, 0.6, 9);
    const b = new Kit();
    four(b, q => {
      q.add(shut, pane(2.4, 5, 0.5).translate(0, h + 1.6, 4.06));
      clock(q, cream, 0, h + 10.4, 3.3, 1.2);
    });
    into(s, b, 0, 0, Z, 0);
    s.box(white, 0, h + 8.6, Z, 6.4, 4, 6.4);
    for (let i = 0; i < 8; i++) {
      const a = (i * PI) / 4;
      s.cyl(white, Math.cos(a) * 2.5, h + 12.6, Z + Math.sin(a) * 2.5, 0.34, 0.3, 5, 8);
    }
    s.cyl(white, 0, h + 17.6, Z, 3.1, 3.1, 0.6, 8);
    cone(s, white, 0, h + 18.2, Z, 2.9, 14, 8, 0);
    s.cyl(gold, 0, h + 32, Z, 0.12, 0.04, 2.4, 6);
    place(K, s, e, 0.5);
    K.build(scene);
  }
  /** Plain modern tower. n: storeys, fh: height of one, wall and band: materials. */
  function tower(p, n, fh, wall, band) {
    const K = new Kit(),
      E = edges(p),
      h = n * fh + 5;
    solid(K, wall, p, 0, h);
    solid(
      K,
      band,
      p.map(q => {
        const c = p.reduce((a, b) => [a[0] + b[0] / p.length, a[1] + b[1] / p.length], [0, 0]);
        return [c[0] + (q[0] - c[0]) * 0.5, c[1] + (q[1] - c[1]) * 0.5];
      }),
      h,
      4.5,
    );
    for (const e of E) {
      M.wall(e.a[0], e.a[1], e.b[0], e.b[1]);
      if (e.l < 3) continue;
      for (let i = 0; i < n; i++) {
        const s = new Kit(),
          y = 5 + i * fh;
        s.add(L.hwin, new THREE.PlaneGeometry(e.l - 1.2, fh * 0.5).translate(0, y + fh * 0.46, 0.06));
        s.box(band, 0, y + fh * 0.78, 0.35, e.l, 0.16, 0.8);
        place(K, s, e);
      }
      const c = Math.max(1, Math.round(e.l / 3.6)),
        s = new Kit();
      for (let i = 0; i <= c; i++) s.box(wall, -e.l / 2 + (i * e.l) / c, 4.4, 0.25, 0.45, h - 4.4, 0.6);
      s.add(L.hdark, new THREE.PlaneGeometry(e.l - 1, 3.6).translate(0, 2, 0.05));
      place(K, s, e);
    }
    done(K);
  }
  // one broken building must not stop the rest
  for (const k of Object.keys(jobs)) {
    const p = get(k);
    if (!p && !['paul', 'planet'].includes(k)) {
      console.warn('no footprint', k);
      continue;
    }
    try {
      jobs[k](p);
    } catch (e) {
      console.error('historic', k, e.message);
    }
  }
}
/** Lights the windows at night. Call every frame. */
export function historicLights() {
  if (L.hwin) L.hwin.emissiveIntensity = U_night() * 1.1;
}
// a function that gives night as 0..1
let U_night = () => 0;
/** f() must return night as 0..1. */
export const setNight = f => (U_night = f);
