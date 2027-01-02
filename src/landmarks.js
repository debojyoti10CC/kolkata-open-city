// The places people came for. All modelled here from boxes, lathes and arches.
//
// Exports: buildLandmarks() makes them all once, landLights() runs their lamps every frame,
// Kit is the building set for models, stone() makes a weathered material, durga() makes the goddess,
// L holds positions, groups and materials that other files use.
//
// A model is built round its own middle and Kit.build() puts it into the world. Lengths are metres, angles radians.
// In the world x runs east and z south; fromLL() turns latitude and longitude into x, z.
// The buildings in historic.js use the same Kit.
//
// Short names: K, t, p, c, Q = kits, m = the main material of a model, ry or vr = heading, V = make a vector,
// M = the map, BR = Howrah Bridge on the map (a, b ends, c middle, d direction, len length),
// U = shared shader values, n = night from 0 to 1. In loops a, b, s run over -1 and 1 for the two sides.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { M, BR, fromLL, inWater, inside, nearRoad, deckAt, floors, segDist, FOOT as FILL } from './geo.js';
import { U } from './env.js';
import { patch, bits } from './city.js';
import { cv, tex } from './textures.js';
import { S as SF, surf, uvMaps } from './surface.js';
import { mirrored } from './mirror.js';
import { solid } from './glow.js';
import { buildHistoric, historicLights, setNight, raise, pane, into } from './historic.js';
/**
 * Shared landmark objects. howrah, victoria, durga, gates: 3D objects. minar, princep, setu, station: [x, z].
 * pandal: { x, z, ry heading, front and in: [x, z] outside and inside the gate, road: nearRoad() result }.
 * bulb, flood, glowIn, cloth, hwin: materials that landLights() makes brighter at night.
 */
export const L = { pools: [] };
const V = (x, y, z) => new THREE.Vector3(x, y, z);
/**
 * Stone, plaster or painted steel with dirt, optional blocks and optional floodlighting.
 * @param {number} col colour
 * @param {object} o r: roughness, m: metalness, d: draw both sides, g: brightness of dirty patches (1 = clean),
 * c: height of a course of blocks in metres, j: brightness of the joints between blocks,
 * up: 'r,g,b' colour of the floodlights as shader text, h: how high up the floodlight reaches, roughly
 */
export function stone(col, o = {}) {
  const m = new THREE.MeshStandardMaterial({
    color: col,
    roughness: o.r ?? 0.75,
    metalness: o.m || 0,
    side: o.d ? THREE.DoubleSide : THREE.FrontSide,
  });
  m.color.multiplyScalar(0.6);
  // floodlit walls are lit from outside, though they are drawn with light of their own
  if (o.up) m.defines.GLOW_NOT = '';
  patch(
    m,
    s => {
      s.uniforms.noise = U.noise;
      s.uniforms.night = U.night;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 wp;')
        .replace(
          '#include <begin_vertex>',
          `
            #include <begin_vertex>
            #ifdef USE_INSTANCING
            wp=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;
            #else
            wp=(modelMatrix*vec4(position,1.)).xyz;
            #endif
          `,
        );
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec3 wp;uniform sampler2D noise;uniform float night;',
        )
        .replace(
          '#include <map_fragment>',
          `
            {
              vec4 a=texture2D(noise,vec2(wp.x+wp.z,wp.y)/21.),b=texture2D(noise,vec2((wp.x-wp.z)*.8,wp.y*.22)/6.);
              float g=smoothstep(.45,.85,a.r*.5+b.g*.55);
              diffuseColor.rgb*=mix(1.,${(o.g ?? 0.55).toFixed(2)},g);
              diffuseColor.rgb*=.88+.24*a.b;
              ${o.c ? `float cy=${o.c.toFixed(2)};vec2 q=vec2(wp.x+wp.z,wp.y)/vec2(cy*2.2,cy);q.x+=step(1.,mod(q.y,2.))*.5;vec2 f=fract(q);diffuseColor.rgb*=mix(${(o.j ?? 0.72).toFixed(2)},1.,smoothstep(0.,.05,min(min(f.x,1.-f.x)*2.2,min(f.y,1.-f.y))));` : ''}
            }
          `,
        )
        .replace(
          '#include <emissivemap_fragment>',
          o.up
            ? `
              totalEmissiveRadiance+=diffuseColor.rgb*vec3(${o.up})*night*(.35+.65*smoothstep(-1.,.2,-normal.y))*smoothstep(${(o.h || 60).toFixed(1)},0.,wp.y*.7);
            `
            : '',
        );
    },
    'st' + JSON.stringify([o.g, o.c, o.up, o.h, o.j]),
  );
  // o.s: the surface. Without it iron is painted, blocks are cut stone and the rest is plastered
  return surf(m, o.s ?? (o.m > 0.2 ? SF.paint : o.c ? SF.stone : SF.plaster));
}
/** Collects shapes by material, then builds one mesh per material. All methods but build() can be chained. */
export class Kit {
  constructor() {
    // material -> list of geometries
    this.g = new Map();
  }
  /** Adds geometry g in material m. */
  add(m, g) {
    (this.g.get(m) || this.g.set(m, []).get(m)).push(g.index ? g.toNonIndexed() : g);
    return this;
  }
  /** Box w (x) by h (y) by d (z). x, z is the middle, y the underside. ry turns it on the spot. */
  box(m, x, y, z, w, h, d, ry = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (ry) g.rotateY(ry);
    return this.add(m, g.translate(x, y + h / 2, z));
  }
  /** Upright cylinder or cone. y: underside, r0: radius at the bottom, r1: at the top, h: height, n: sides. */
  cyl(m, x, y, z, r0, r1, h, n = 20) {
    return this.add(m, new THREE.CylinderGeometry(r1, r0, h, n).translate(x, y + h / 2, z));
  }
  /** Dome of radius r and height h standing at y. o.b makes it bulge. */
  dome(m, x, y, z, r, h, o = {}) {
    const p = [],
      n = 18;
    for (let i = 0; i <= n; i++) {
      const t = ((i / n) * Math.PI) / 2;
      p.push(
        new THREE.Vector2(
          Math.max(0.001, Math.cos(t) * r * (1 + (o.b || 0) * Math.sin(t * 2))),
          Math.sin(t) * h,
        ),
      );
    }
    return this.add(m, new THREE.LatheGeometry(p, 28).translate(x, y, z));
  }
  /** Beam from point a to point b, w wide and h thick. */
  bar(m, a, b, w, h = w) {
    const l = a.distanceTo(b),
      g = new THREE.BoxGeometry(w, h, l);
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), b.clone().sub(a).normalize());
    g.applyQuaternion(q);
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    return this.add(m, g);
  }
  /** Solid arched slab, w wide, h high, d thick. k: rise of the arch as a part of its width. */
  arch(m, x, y, z, w, h, d, ry, k = 0.5) {
    const s = new THREE.Shape(),
      r = w / 2;
    s.moveTo(-r, 0);
    s.lineTo(-r, h - r * k * 2);
    s.absellipse(0, h - r * k * 2, r, r * k * 2, Math.PI, 0, true);
    s.lineTo(r, 0);
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 10 });
    g.translate(0, 0, -d / 2);
    g.rotateY(ry);
    return this.add(m, g.translate(x, y, z));
  }
  /** Wall W by H with an arched opening w by h in the middle, d thick. */
  wallArch(m, x, y, z, W, H, w, h, d, ry, k = 0.5) {
    const s = new THREE.Shape();
    s.moveTo(-W / 2, 0);
    s.lineTo(-W / 2, H);
    s.lineTo(W / 2, H);
    s.lineTo(W / 2, 0);
    s.lineTo(w / 2, 0);
    s.lineTo(w / 2, h - w * k);
    s.absellipse(0, h - w * k, w / 2, w * k, 0, Math.PI, false);
    s.lineTo(-w / 2, 0);
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 10 });
    g.translate(0, 0, -d / 2);
    g.rotateY(ry);
    return this.add(m, g.translate(x, y, z));
  }
  /** Makes the meshes and puts them at x, y, z, turned by ry. Returns the group. */
  build(scene, x = 0, y = 0, z = 0, ry = 0, far = 0) {
    const G = new THREE.Group();
    for (const [m, a] of this.g) {
      // merging needs the same attributes everywhere, so drop the extra ones
      const g = mergeGeometries(
        a.map(q => {
          for (const k of Object.keys(q.attributes))
            if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k);
          return q;
        }),
      );
      const me = new THREE.Mesh(g, m);
      me.castShadow = me.receiveShadow = true;
      G.add(me);
    }
    G.position.set(x, y, z);
    G.rotation.y = ry;
    scene.add(G);
    G.updateMatrixWorld(true);
    return G;
  }
}
// every block() so far
L.blocks = [];
/** Collision walls around a rectangle w by d at x, z, turned by ry. */
const block = (x, z, w, d, ry) => {
  L.blocks.push([x, z, w, d, ry]);
  const c = Math.cos(ry),
    s = Math.sin(ry),
    p = [
      [-w / 2, -d / 2],
      [w / 2, -d / 2],
      [w / 2, d / 2],
      [-w / 2, d / 2],
    ].map(([a, b]) => [x + a * c + b * s, z - a * s + b * c]);
  p.forEach((q, i) => {
    const r = p[(i + 1) % 4];
    M.wall(q[0], q[1], r[0], r[1]);
  });
};
// ---- materials used by several landmarks
const dark = surf(new THREE.MeshStandardMaterial({ color: 0x14181a, roughness: 0.35 }), SF.paint, { a: 0.5 }),
  gold = surf(
    new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 0.85, roughness: 0.3 }),
    SF.metal,
    { own: 1, a: 0.6 },
  ),
  // eslint-disable-next-line no-unused-vars -- making a material uses up an id, which can change drawing order
  warm = new THREE.MeshStandardMaterial({ color: 0x2a2018, emissive: 0xffa94d, emissiveIntensity: 0 });
const steelWarm = () => stone(0xb4bdc2, { r: 0.55, m: 0.35, g: 0.62, up: '1.5,.55,1.35', h: 140 });
/** Howrah Bridge, from the river's east bank to the west. u: metres along it from the middle, z: across it. */
function howrah(scene) {
  // Y: height where the steelwork starts, half: middle to main tower, W: middle to each truss
  const K = new Kit(),
    s = steelWarm(),
    Y = 9,
    half = BR.len / 2 - 18,
    W = 12.4;
  // height of the upper edge of the truss at u; the outer 99 m on each side are the anchor arms
  const top = u => {
    const a = Math.abs(u);
    if (a <= half) {
      const t = a / half;
      return (
        Y + (t < 0.36 ? 18 + 1.6 * (1 - (t / 0.36) ** 2) : 18 + (82 - 18) * Math.pow((t - 0.36) / 0.64, 1.55))
      );
    }
    const t = (a - half) / 99;
    return Y + 82 - (82 - 8) * Math.pow(t, 0.8);
  };
  // height of its lower edge
  const bot = u => {
    const a = Math.abs(u);
    if (a <= half) {
      const t = a / half;
      return Y - 2 + 3 * Math.sin(Math.min(1, t) * Math.PI) * 0.4;
    }
    return Y - 2 - ((a - half) / 99) * 3;
  };
  // places of the uprights
  const N = [];
  const step = half / 19;
  for (let i = -19; i <= 19; i++) N.push(i * step);
  for (let k = 1; k <= 8; k++) {
    N.push(half + (k * 99) / 8);
    N.unshift(-half - (k * 99) / 8);
  }
  // ---- the two trusses
  for (const z of [-W, W]) {
    for (let i = 0; i < N.length; i++) {
      const u = N[i],
        t = top(u),
        b = bot(u),
        // the uprights at the main towers are much thicker
        tw = Math.abs(Math.abs(u) - half) < 1;
      K.bar(s, V(u, b, z), V(u, t, z), tw ? 3 : 1.1, tw ? 2.4 : 1);
      if (!i) continue;
      const p = N[i - 1],
        pt = top(p),
        pb = bot(p);
      K.bar(s, V(p, pt, z), V(u, t, z), 1.7, 2);
      K.bar(s, V(p, pb, z), V(u, b, z), 1.5, 1.7);
      const out = Math.abs(u) > Math.abs(p),
        mid = (a, b2) => (a + b2) / 2;
      // tall panels are braced in a K shape, low ones with one diagonal
      if (Math.max(t - b, pt - pb) > 30) {
        const hi = out ? [u, t, b] : [p, pt, pb],
          lo = out ? [p, pt, pb] : [u, t, b];
        const my = mid(hi[1], hi[2]);
        K.bar(s, V(lo[0], lo[1], z), V(hi[0], my, z), 0.9);
        K.bar(s, V(lo[0], lo[2], z), V(hi[0], my, z), 0.9);
        K.bar(s, V(lo[0], mid(lo[1], lo[2]), z), V(hi[0], my, z), 0.6);
      } else out ? K.bar(s, V(p, pt, z), V(u, b, z), 0.9) : K.bar(s, V(p, pb, z), V(u, t, z), 0.9);
    }
  }
  // ---- beams between the trusses, crosses in the towers, hangers down to the deck
  for (let i = 0; i < N.length; i++) {
    const u = N[i],
      t = top(u);
    K.bar(s, V(u, t, -W), V(u, t, W), 0.9);
    if (i) {
      K.bar(s, V(N[i - 1], top(N[i - 1]), -W), V(u, t, W), 0.5);
      K.bar(s, V(N[i - 1], top(N[i - 1]), W), V(u, t, -W), 0.5);
    }
    const cl = Math.max(Y + 1, 7.6);
    if (Math.abs(Math.abs(u) - half) < 1)
      for (let y = cl + 4; y < t - 8; y += 15) {
        K.bar(s, V(u, y, -W), V(u, y + 13, W), 1);
        K.bar(s, V(u, y, W), V(u, y + 13, -W), 1);
        K.bar(s, V(u, y + 14, -W), V(u, y + 14, W), 1.3);
      }
    else K.bar(s, V(u, cl, -W), V(u, cl, W), 0.7, 1);
    for (const z of [-W, W]) if (Math.abs(u) <= half) K.bar(s, V(u, 0, z), V(u, bot(u), z), 0.35);
  }
  // ---- railings, deck, piers
  const rail = stone(0x7d8a90, { r: 0.6, m: 0.3 });
  for (const z of [-11.8, 11.8]) {
    K.bar(rail, V(-BR.len / 2 - 14, 1.15, z), V(BR.len / 2 + 14, 1.15, z), 0.1);
    K.bar(rail, V(-BR.len / 2 - 14, 0.6, z), V(BR.len / 2 + 14, 0.6, z), 0.07);
    for (let u = -BR.len / 2 - 14; u < BR.len / 2 + 14; u += 2.4) K.box(rail, u, 0, z, 0.09, 1.2, 0.09);
  }
  K.box(s, 0, -2.2, 0, BR.len + 20, 2, 24.6);
  const con = stone(0x9b9486, { c: 1.2 });
  for (const u of [-half, half])
    for (const z of [-W, W]) {
      K.box(con, u, -7, z, 11, 7.2, 8);
    }
  // ---- close by: riveted plates, lacing between the flanges of the uprights, pickets of the railing
  const f = small(BR.c[0], BR.c[1], Math.atan2(-BR.d[1], BR.d[0])),
    paint = stone(0x9ea8ad, { r: 0.6, m: 0.3 });
  for (const u of N) {
    const b = Math.max(bot(u), 0),
      tw = Math.abs(Math.abs(u) - half) < 1,
      w = tw ? 3 : 1.1,
      // half the depth of the upright
      d = tw ? 1.2 : 0.5;
    for (const z of [-W, W])
      for (const e of [-1, 1]) {
        const o = z + e * 0.9;
        f(s, u, bot(u) - 0.4, o, 3.4, 2.7, 0.08);
        for (let i = 0; i < 6; i++)
          for (const k of [0, 1])
            f(paint, u - 1.5 + i * 0.6, bot(u) - 0.2 + k * 2.1, o + e * 0.06, 0.13, 0.13, 0.06);
        for (const k of [-1, 1]) f(paint, u + k * 0.35, bot(u) + 0.75, o + e * 0.06, 0.13, 0.13, 0.06);
        const top1 = Math.min(top(u) - 1, 26);
        for (let y = b + 3; y < top1; y += 1.5) {
          f(paint, u, y, z + e * (d + 0.03), w + 0.12, 0.22, 0.07);
          const g = Math.atan2(1.4, w);
          f(
            paint,
            u,
            y + 0.82,
            z + e * (d + 0.03),
            Math.hypot(1.4, w),
            0.11,
            0.05,
            0,
            ((y / 1.5) | 0) & 1 ? g : -g,
          );
          for (const k of [-1, 1]) f(paint, u + k * w * 0.42, y + 0.06, z + e * (d + 0.08), 0.1, 0.1, 0.05);
        }
        // shoes of the hangers on the deck, with bolts
        if (Math.abs(u) <= half) f(s, u, 0, z + e * 0.3, 0.8, 0.5, 0.12);
      }
    // stiffeners along the edge of the deck
    for (const z of [-12.35, 12.35]) f(paint, u, -2.1, z, 0.5, 1.8, 0.12);
  }
  for (const z of [-11.8, 11.8])
    for (let u = -BR.len / 2 - 14; u < BR.len / 2 + 14; u += 0.4) f(rail, u, 0.12, z, 0.035, 1.02, 0.035);
  // ---- lights along the chord
  const bl = [];
  for (let i = 1; i < N.length; i++)
    for (let k = 0; k < 5; k++) {
      const t = k / 5,
        u = N[i - 1] + (N[i] - N[i - 1]) * t;
      for (const z of [-W - 0.9, W + 0.9])
        bl.push([u, top(N[i - 1]) + (top(N[i]) - top(N[i - 1])) * t + 1.1, z]);
    }
  const g = K.build(scene, BR.c[0], 0, BR.c[1], Math.atan2(-BR.d[1], BR.d[0]));
  const im = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.42), L.bulb, bl.length);
  const m4 = new THREE.Matrix4();
  bl.forEach((p, i) => {
    im.setMatrixAt(i, m4.makeTranslation(...p));
    im.setColorAt(i, new THREE.Color().setHSL(0.78 + 0.16 * Math.sin(p[0] * 0.02), 0.95, 0.6));
  });
  im.frustumCulled = false;
  g.add(im);
  L.howrah = g;
}
/** Victoria Memorial with its garden. */
function victoria(scene) {
  // at(a, b): from metres in the building's own axes to world [x, z]
  const x = -868.5,
    z = 2175.5,
    vr = -0.178,
    vc = Math.cos(vr),
    vs = Math.sin(vr),
    at = (a, b) => [x + a * vc + b * vs, z - a * vs + b * vc],
    K = new Kit(),
    // m: white marble, base: steps, br: bronze, wl: walls, sh: shaded recesses
    m = stone(0xf8f5ee, { r: 0.45, g: 0.88, c: 0.62, j: 0.95, up: '.95,.74,.46', h: 75 }),
    base = stone(0xe2dccf, { c: 0.7, g: 0.75, j: 0.85 }),
    br = surf(
      new THREE.MeshStandardMaterial({ color: 0x4d5f55, metalness: 0.55, roughness: 0.45 }),
      SF.metal,
      { size: 1.4 },
    ),
    y = 1.4,
    PI = Math.PI,
    wl = stone(0xeeeae2, { r: 0.5, g: 0.84, c: 0.62, j: 0.92, up: '1.05,.8,.48', h: 75 }),
    sh = stone(0xb3a893, { g: 0.8, c: 0.62, j: 0.8, up: '1.3,.8,.4', h: 60 });
  // ---- platform and steps
  K.box(base, 0, 0, 0, 114, 1.4, 84);
  K.box(base, 0, 0, 0, 117, 0.7, 87);
  for (const b of [-1, 1])
    for (let i = 0; i < 5; i++) K.box(base, 0, 0, b * (42.2 + i * 0.5), 22, 1.4 - i * 0.28, 0.6);
  // ---- galleries, on the surveyed outline
  const plan = [
    [-44.8, -27],
    [44.8, -27],
    [44.8, -10.5],
    [15.5, -10.5],
    [15.5, 9.6],
    [44.8, 9.6],
    [44.8, 32.6],
    [-44.8, 32.6],
    [-44.8, 9.6],
    [-15.2, 9.6],
    [-15.2, -9],
    [-44.8, -9],
  ].map(p => at(...p));
  const W = {
    wall: wl,
    trim: m,
    roof: m,
    y: 2.2,
    bay: 5.1,
    rail: 1,
    pil: [2.2, 0.95],
    mul: 1,
    floors: [
      { h: 6.4, o: 3, w: 1.75, k: 0, s: 1.6 },
      { h: 7.2, o: 3.7, w: 1.85, k: 0, s: 1.7, ped: 1 },
    ],
  };
  const G = new Kit();
  raise(G, ringOf(plan), W);
  G.build(scene);
  // ---- four corner towers
  for (const a of [-1, 1])
    for (const b of [-31.4, 30.4]) {
      const t = new Kit(),
        w = 10;
      t.box(wl, 0, 0, 0, w, 24.6, w);
      t.box(m, 0, 0, 0, w + 1, 2.2, w + 1);
      for (const h of [8.4, 15.6, 17.2]) t.box(m, 0, h, 0, w + 0.7, 0.5, w + 0.7);
      t.box(m, 0, 24.2, 0, w + 1.6, 0.9, w + 1.6);
      for (const c of [-1, 1])
        for (const d of [-1, 1]) {
          t.box(m, c * 4.35, 2.2, d * 4.35, 1.7, 22, 1.7);
          t.cyl(m, c * 4.4, 25.1, d * 4.4, 0.85, 0.85, 1.7, 8);
          t.dome(m, c * 4.4, 26.8, d * 4.4, 0.85, 1.1);
          t.cyl(m, c * 4.4, 27.8, d * 4.4, 0.14, 0.05, 0.9, 6);
        }
      for (let q = 0; q < 4; q++) {
        const r = (q * PI) / 2,
          p = new Kit();
        win(p, m, 0, 4, w / 2, 1.8, 3.1, 0);
        win(p, m, 0, 10.4, w / 2, 1.9, 3.9, 0, 1);
        p.add(m, new THREE.TorusGeometry(1.25, 0.24, 8, 24).translate(0, 20.6, w / 2 + 0.05));
        p.add(dark, new THREE.CircleGeometry(1.1, 24).translate(0, 20.6, w / 2 + 0.06));
        for (const u of [-2.3, 2.3]) p.box(m, u, 17.7, w / 2 + 0.1, 0.55, 5.6, 0.4);
        p.box(m, 0, 23, w / 2 + 0.15, 6, 0.45, 0.7);
        into(t, p, 0, 0, 0, r);
      }
      t.cyl(m, 0, 25.1, 0, 4, 3.9, 1.6, 8);
      for (let i = 0; i < 8; i++) {
        const u = ((i + 0.5) * PI) / 4;
        t.box(m, Math.sin(u) * 3.25, 26.7, Math.cos(u) * 3.25, 1, 5.2, 0.95, u);
        t.cyl(m, Math.sin(u) * 3.75, 26.7, Math.cos(u) * 3.75, 0.24, 0.2, 4.6, 8);
        const v = (i * PI) / 4;
        t.wallArch(m, Math.sin(v) * 3.05, 26.7, Math.cos(v) * 3.05, 2.4, 5.2, 1.5, 4.3, 0.5, v);
      }
      t.cyl(m, 0, 31.9, 0, 4.1, 4.3, 0.7, 8);
      t.cyl(m, 0, 32.6, 0, 3.5, 3.3, 0.7, 24);
      t.dome(m, 0, 33.3, 0, 3.25, 3.5, { b: 0.06 });
      for (let i = 0; i < 8; i++) {
        const u = (i * PI) / 4;
        for (let k = 0; k < 5; k++) {
          const P = e =>
            V(Math.cos(u) * Math.cos(e) * 3.4, 33.3 + Math.sin(e) * 3.55, Math.sin(u) * Math.cos(e) * 3.4);
          t.bar(m, P(k * 0.28), P(k * 0.28 + 0.28), 0.2);
        }
      }
      t.cyl(m, 0, 36.7, 0, 0.62, 0.5, 1, 10);
      t.dome(m, 0, 37.7, 0, 0.55, 0.6);
      t.cyl(m, 0, 38.2, 0, 0.12, 0.03, 1.8, 6);
      into(K, t, a * 47.3, y - 1.4, b, 0);
    }
  // ---- the great arched portals, north and south
  for (const [b, r] of [
    [-1, PI],
    [1, 0],
  ]) {
    const p = new Kit(),
      z0 = b < 0 ? 27.6 : 33.2;
    p.wallArch(m, 0, 1.4, z0 + 6.6, 14.6, 22.4, 8.8, 15, 13.2, 0);
    p.box(sh, 0, 1.4, z0 - 0.5, 9.2, 16, 1);
    for (const a of [-1, 1]) {
      p.box(sh, a * 4.36, 1.4, z0 + 5.6, 0.1, 10.6, 11);
      p.box(sh, a * 9.9, 2.7, z0 + 10.02, 3.6, 6, 0.08);
      p.box(sh, a * 9.9, 9.6, z0 + 10.02, 3.6, 7.4, 0.08);
    }
    for (const a of [-1, 1]) {
      p.box(wl, a * 9.9, 0, z0 + 5, 5.6, 19.4, 10);
      p.box(m, a * 9.9, 19.4, z0 + 5, 6.2, 0.8, 10.6);
      p.box(m, a * 9.9, 1.4, z0 + 10.2, 5.8, 1.2, 0.7);
      p.box(m, a * 9.9, 9, z0 + 10.1, 5.7, 0.5, 0.6);
      for (const u of [-2.1, 2.1]) {
        p.cyl(m, a * 9.9 + u, 2.6, z0 + 10.4, 0.42, 0.36, 6.2, 12);
        p.cyl(m, a * 9.9 + u, 9.6, z0 + 10.4, 0.42, 0.36, 7.4, 12);
        p.box(m, a * 9.9 + u, 17, z0 + 10.4, 1.1, 0.5, 1);
      }
      p.box(m, a * 9.9, 17.5, z0 + 10.3, 5.9, 0.6, 1.2);
      win(p, m, a * 9.9, 3.8, z0 + 10, 1.9, 3.6, 0, 1);
      win(p, m, a * 9.9, 11, z0 + 10, 1.9, 4.4, 0.5, 1);
      // arch: pilasters, statues and corner blocks
      p.box(m, a * 5.9, 1.4, z0 + 13.3, 2.2, 15.4, 0.6);
      p.box(m, a * 5.9, 9.6, z0 + 13.4, 2.4, 0.7, 0.9);
      stat(p, m, a * 6.1, 24.8, z0 + 11.4, 1.15);
      stat(p, m, a * 11.6, 20.2, z0 + 8.6, 0.8);
      into(p, tomb(m), a * 9.8, 20.2, z0 + 4.5, 0);
    }
    // ribs and coffers of the vault
    for (const d of [2.4, 5.4, 8.4, 11.4])
      for (let i = 0; i < 12; i++) {
        const u = (i / 12) * PI,
          v = ((i + 1) / 12) * PI,
          P = e => V(Math.cos(e) * 4.32, 12 + Math.sin(e) * 4.32, z0 + d);
        p.bar(sh, P(u), P(v), 0.5, 0.22);
      }
    for (let i = 1; i < 8; i++) {
      const u = (i / 8) * PI;
      p.box(m, Math.cos(u) * 4.3, 12 + Math.sin(u) * 4.3 - 0.1, z0 + 6.6, 0.22, 0.22, 12.6);
    }
    // stones round the arch
    for (let i = 0; i < 14; i++) {
      const u = (i / 14) * PI,
        v = ((i + 1) / 14) * PI,
        P = e => V(Math.cos(e) * 4.75, 12 + Math.sin(e) * 4.75, z0 + 13.35);
      p.bar(m, P(u), P(v), 0.5, 0.8);
    }
    p.box(m, 0, 16.3, z0 + 13.6, 1.3, 1.9, 0.9);
    // doors and windows at the back of the porch
    for (const u of [-2.9, 0, 2.9]) {
      p.add(m, arc(u ? 2 : 2.5, u ? 5 : 6.2).translate(u, 1.4, z0 + 0.04));
      p.add(dark, arc(u ? 1.6 : 2, u ? 4.7 : 5.8).translate(u, 1.4, z0 + 0.08));
      p.add(m, arc(2, 4.4).translate(u, 9.6, z0 + 0.04));
      p.add(dark, arc(1.5, 4).translate(u, 9.7, z0 + 0.08));
    }
    for (const u of [-4, -1.45, 1.45, 4]) {
      p.cyl(m, u, 1.4, z0 + 0.7, 0.36, 0.3, 6.6, 10);
      p.cyl(m, u, 9.3, z0 + 0.7, 0.28, 0.24, 4, 10);
    }
    p.box(m, 0, 8.1, z0 + 0.7, 8.8, 0.7, 1.4);
    p.box(m, 0, 9.6, z0 + 1.2, 8.8, 0.18, 0.25);
    p.box(m, 0, 18.6, z0 + 6.6, 15.4, 0.7, 14);
    p.box(m, 0, 23.2, z0 + 6.6, 15.8, 0.9, 14.4);
    p.box(m, 0, 24.1, z0 + 9.4, 9, 1.8, 7);
    p.add(
      m,
      new THREE.CylinderGeometry(6.6, 6.6, 6.6, 24, 1, false, -0.75, 1.5)
        .rotateX(-PI / 2)
        .translate(0, 21, z0 + 9.6),
    );
    stat(p, m, 0, 27.4, z0 + 11, 1.25);
    for (const a of [-1, 1]) stat(p, m, a * 1.9, 26.6, z0 + 11.2, 0.85);
    for (let i = -5; i <= 5; i++) p.box(m, i * 1.2, 19.9, z0 + 13.3, 0.75, 2.4, 0.25);
    into(K, p, 0, 0, 0, r);
  }
  // ---- curved colonnades in the bays to the east and west
  for (const a of [-1, 1]) {
    const c = new Kit(),
      R = 20.5,
      h = 17.4,
      cx = 33.9,
      A = Math.asin(h / R),
      n = 17;
    // ring segment between radius r0 and r1, from height h0 to h1
    const wedge = (r0, r1, h0, h1, mt = m) => {
      const s = new THREE.Shape();
      s.absarc(0, 0, r1, -A, A, false);
      s.absarc(0, 0, r0, A, -A, true);
      c.add(
        mt,
        new THREE.ExtrudeGeometry(s, { depth: h1 - h0, bevelEnabled: false, curveSegments: 24 })
          .rotateX(-PI / 2)
          .translate(cx, h0, -0.2),
      );
    };
    wedge(R - 4, R + 1, 1.4, 2.2, base);
    wedge(R - 5, R + 0.6, 10, 11.7);
    c.box(sh, 45.52, 2.2, -0.3, 0.08, 8.4, 20);
    wedge(R - 5, R + 1.1, 11.7, 12.2);
    wedge(R - 0.2, R + 0.2, 13.1, 13.4);
    for (let i = 0; i < n; i++) {
      const t = -A * 0.96 + (i / (n - 1)) * A * 1.92,
        // eslint-disable-next-line no-unused-vars -- not used, safe to remove
        X = cx + Math.cos(t);
      c.cyl(m, cx + Math.cos(t) * R, 2.2, Math.sin(t) * R - 0.2, 0.55, 0.46, 7.8, 14);
      c.cyl(m, cx + Math.cos(t) * (R - 2.6), 2.2, Math.sin(t) * (R - 2.6) - 0.2, 0.5, 0.42, 7.8, 10);
      c.box(m, cx + Math.cos(t) * R, 9.5, Math.sin(t) * R - 0.2, 1.3, 0.5, 1.3, -t);
      for (let k = 0; k < 3; k++) {
        const q = t + k * A * 0.04;
        c.box(m, cx + Math.cos(q) * R, 12.2, Math.sin(q) * R - 0.2, 0.22, 0.95, 0.22, -q);
      }
    }
    c.box(m, 30, 0, -0.3, 31, 10.6, 20.4);
    for (let i = -2; i <= 2; i++) {
      const q = new Kit();
      q.add(m, arc(2.6, i ? 5 : 6.4).translate(0, 0, 0.03));
      q.add(dark, arc(2, i ? 4.6 : 6).translate(0, 0, 0.08));
      into(c, q, 45.6, 2.2, i * 3.6 - 0.3, PI / 2);
    }
    into(K, c, 0, 0, 0, a < 0 ? PI : 0);
  }
  // ---- drum, ringed with columns, and four small cupolas about it
  K.box(m, 0, y + 14, 0.5, 30, 5, 27);
  K.box(m, 0, y + 19, 0.5, 28, 0.6, 25.6);
  K.cyl(m, 0, y + 17, 0, 13.2, 13.2, 5, 40);
  K.cyl(m, 0, y + 22, 0, 13.6, 13.6, 0.7, 40);
  K.cyl(m, 0, y + 22.7, 0, 12.6, 12.4, 1.3, 40);
  K.cyl(m, 0, y + 24, 0, 9.6, 9.6, 9, 40);
  for (let i = 0; i < 16; i++) {
    const t = (i / 16) * 2 * PI;
    for (const e of [-0.075, 0.075])
      K.cyl(m, Math.cos(t + e) * 11.5, y + 24, Math.sin(t + e) * 11.5, 0.46, 0.39, 8.2, 12);
    K.box(m, Math.cos(t) * 11.1, y + 32.1, Math.sin(t) * 11.1, 2, 0.9, 2.6, -t);
    const v = t + PI / 16;
    for (const [q, w, h, o] of [
      [m, 2.4, 6.4, 9.64],
      [dark, 1.8, 5.9, 9.72],
    ])
      K.add(
        q,
        arc(w, h)
          .rotateY(PI / 2 - v)
          .translate(Math.cos(v) * o, y + 24.9, Math.sin(v) * o),
      );
  }
  K.cyl(m, 0, y + 33, 0, 12.5, 12.8, 1.2, 40);
  K.cyl(m, 0, y + 34.2, 0, 11.4, 11.2, 1.7, 40);
  K.cyl(m, 0, y + 35.9, 0, 10.9, 10.7, 1, 40);
  // ---- main dome with its ribs
  K.dome(m, 0, y + 36.9, 0, 10.4, 11.1);
  for (let i = 0; i < 24; i++) {
    const t = (i / 24) * 2 * PI;
    for (let k = 0; k < 7; k++) {
      const q = (k / 7) * 1.33,
        q2 = ((k + 1) / 7) * 1.33,
        P = e =>
          V(
            Math.cos(t) * Math.cos(e) * 10.45,
            y + 36.9 + Math.sin(e) * 11.15,
            Math.sin(t) * Math.cos(e) * 10.45,
          );
      K.bar(m, P(q), P(q2), 0.3, 0.2);
    }
  }
  // ---- the four cupolas
  for (const a of [-1, 1])
    for (const b of [-1, 1]) {
      const X = a * 14.6,
        Z = b * 14.6;
      K.box(m, X, y + 14, Z, 6.4, 5.4, 6.4);
      K.cyl(m, X, y + 19.4, Z, 3, 3, 1, 8);
      K.cyl(m, X, y + 20.4, Z, 1.5, 1.5, 3.8, 8);
      for (let i = 0; i < 8; i++) {
        const q = ((i + 0.5) * PI) / 4;
        K.cyl(m, X + Math.cos(q) * 2.35, y + 20.4, Z + Math.sin(q) * 2.35, 0.3, 0.26, 3.8, 8);
      }
      K.cyl(m, X, y + 24.2, Z, 2.9, 3, 0.6, 16);
      K.dome(m, X, y + 24.8, Z, 2.6, 2.9, { b: 0.05 });
      K.cyl(m, X, y + 27.6, Z, 0.35, 0.12, 1.5, 8);
    }
  // ---- lantern on top, with the bronze winged figure
  K.cyl(m, 0, y + 47.6, 0, 2.8, 2.6, 1, 16);
  for (let i = 0; i < 8; i++) {
    const t = (i / 8) * 6.283;
    K.cyl(m, Math.cos(t) * 2, y + 48.6, Math.sin(t) * 2, 0.25, 0.22, 3.4, 8);
  }
  K.cyl(m, 0, y + 52, 0, 2.7, 2.5, 0.6, 16);
  K.dome(m, 0, y + 52.6, 0, 2.3, 2.4);
  K.dome(br, 0, y + 54.8, 0, 0.8, 0.8);
  K.cyl(br, 0, y + 55.4, 0, 0.7, 0.25, 2.6, 8);
  K.dome(br, 0, y + 58, 0, 0.3, 0.55);
  for (const a of [-1, 1]) K.bar(br, V(0, y + 57, 0), V(a * 1.9, y + 58.6, 0.2), 0.7, 0.12);
  K.bar(br, V(0, y + 57.6, 0), V(0.9, y + 59.2, -0.9), 0.14);
  const g = K.build(scene, x, 0, z, vr);
  block(x, z, 115, 85, vr);
  // ---- a low balustrade round the platform, open at the steps, with an urn every so often
  const f = small(x, z, vr);
  for (const b of [-1, 1]) {
    const side = (len, put) => {
      const n = Math.round(len / 0.55);
      for (let i = 0; i <= n; i++) {
        const u = -len / 2 + (i * len) / n;
        if (i % 10) put(u, 1.55, 0.17, 0.62, 0.17);
        else {
          put(u, 1.4, 0.6, 1.1, 0.6);
          put(u, 2.5, 0.75, 0.12, 0.75);
          put(u, 2.62, 0.26, 0.2, 0.26);
          put(u, 2.82, 0.52, 0.34, 0.52);
          put(u, 3.16, 0.64, 0.08, 0.64);
        }
        for (const [y, w] of [
          [1.4, 0.32],
          [2.17, 0.36],
        ])
          put(u, y, len / n + 0.02, 0.15, w, 1);
      }
    };
    // long sides, in two parts, then a short side
    for (const a of [-1, 1])
      side(43, (u, y, w, h, d) => {
        // the corner towers and the pools stand clear of it
        f(m, a * 34.6 + u, y, b * 41.4, w, h, d);
      });
    side(82, (u, y, w, h, d, along) =>
      along ? f(m, b * 56.4, y, u, w, h, d, PI / 2) : f(m, b * 56.4, y, u, d, h, w),
    );
  }
  block(...at(0, 42.4), 26, 3.4, vr);
  block(...at(0, 43.8), 15, 5.6, vr);
  // ---- the Queen's statue
  const q0 = at(0, -74),
    Q = new Kit();
  Q.box(m, 0, 0, 0, 7, 0.5, 7);
  Q.box(m, 0, 0.5, 0, 4.6, 3.4, 4.6);
  Q.box(m, 0, 3.9, 0, 5.2, 0.5, 5.2);
  Q.box(br, 0, 4.4, -0.4, 2.4, 1.5, 2.2);
  Q.box(br, 0, 5.9, -1.3, 1.7, 1.9, 0.35);
  Q.add(br, new THREE.CylinderGeometry(0.85, 0.85, 0.35, 16).rotateX(PI / 2).translate(0, 7.8, -1.3));
  Q.cyl(br, 0, 5.4, 0.1, 1.3, 0.65, 2.3, 12);
  Q.add(br, new THREE.SphereGeometry(0.42, 12, 10).translate(0, 8.1, 0.05));
  Q.cyl(br, 0, 8.4, 0.05, 0.26, 0.32, 0.3, 8);
  Q.build(scene, q0[0], 0, q0[1], vr + PI);
  block(q0[0], q0[1], 7, 7, vr);
  // ---- pools with hedges
  const pool = mirrored(new THREE.MeshStandardMaterial({ color: 0x4f6f70, roughness: 0.1 }), {
      f0: 0.08,
      ripple: 1,
    }),
    lf = stone(0x4d7a34, { g: 0.6, s: SF.grass });
  for (const [a, b, w, d] of [
    [-38, -84, 44, 40],
    [38, -84, 44, 40],
    [-38, 78, 40, 30],
    [38, 78, 40, 30],
  ]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(w, 0.16, d), pool),
      e = new Kit(),
      q = at(a, b);
    p.position.set(q[0], 0.03, q[1]);
    p.rotation.y = vr;
    p.receiveShadow = true;
    scene.add(p);
    L.pools.push(p);
    L.poolY = 0.11;
    for (const s of [-1, 1]) {
      e.box(base, 0, 0, (s * d) / 2, w + 1.6, 0.5, 0.8);
      e.box(base, (s * w) / 2, 0, 0, 0.8, 0.5, d);
      const h = -Math.sign(a) * (w / 2 + 3.2);
      if (s > 0) e.box(lf, h, 0, 0, 1.3, 0.95, d + 4);
    }
    e.build(scene, q[0], 0, q[1], vr);
    block(q[0], q[1], w + 1.6, d + 1.6, vr);
  }
  // ---- paths
  const pa = stone(0xc08d70, { g: 0.85, s: SF.paving });
  const pth = (a, b, w, d) => {
    const p = new THREE.Mesh(new THREE.BoxGeometry(w, 0.06, d), pa),
      q = at(a, b);
    p.position.set(q[0], 0.02, q[1]);
    p.rotation.y = vr;
    p.receiveShadow = true;
    scene.add(p);
  };
  pth(0, -84, 16, 78);
  pth(0, 74, 16, 56);
  pth(0, -50, 120, 9);
  pth(0, 50, 120, 9);
  L.victoria = g;
}
/** The outline p, a list of [x, z], in the order that raise() needs. May reverse p itself. */
const ringOf = p => {
  let A = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) A += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  return A < 0 ? p.reverse() : p;
};
/** Flat round-topped shape w by h. */
const arc = (w, h) => pane(w, h, 0.5);
/** Window with frame, bars and sill on a wall that faces +z. x: middle, y: sill, r: rise of the arch, ped: ledge above. */
const win = (k, m, x, y, z, w, h, r, ped) => {
  k.add(m, pane(w + 0.7, h + 0.4, r).translate(x, y - 0.05, z + 0.04));
  k.add(dark, pane(w, h, r).translate(x, y, z + 0.09));
  k.box(m, x, y, z + 0.12, 0.12, h - (r ? 0.3 : 0), 0.08);
  for (const f of [0.34, 0.68]) k.box(m, x, y + h * f, z + 0.12, w, 0.1, 0.08);
  k.box(m, x, y - 0.25, z + 0.16, w + 0.9, 0.25, 0.42);
  if (ped) k.box(m, x, y + h + 0.4, z + 0.2, w + 1.3, 0.32, 0.6);
};
/** Simple standing statue. s: size. */
const stat = (k, m, x, y, z, s) => {
  k.cyl(m, x, y, z, 0.72 * s, 0.38 * s, 1.9 * s, 8);
  k.cyl(m, x, y + 1.8 * s, z, 0.46 * s, 0.34 * s, 0.85 * s, 8);
  k.add(m, new THREE.SphereGeometry(0.29 * s, 8, 6).translate(x, y + 2.95 * s, z));
};
// small boxes that are only drawn close by: material -> list, as bits() in city.js wants them
const tiny = new Map();
/**
 * For fine detail on something that stands at x, z and is turned by ry, like Kit.build().
 * Returns add(m, x, y, z, w, h, d, turn, tilt): a box in the object's own axes, y its underside.
 * tilt lifts its +x end, in radians.
 */
export const small =
  (x = 0, z = 0, ry = 0) =>
  (m, a, y, b, w, h, d, turn = 0, tilt = 0) => {
    const c = Math.cos(ry),
      s = Math.sin(ry);
    (tiny.get(m) || tiny.set(m, []).get(m)).push([
      x + c * a + s * b,
      z - s * a + c * b,
      y,
      w,
      h,
      d,
      ry + turn,
      tilt,
    ]);
  };
/** Makes meshes of all small boxes collected so far. */
const flush = (scene, far = 150) => {
  for (const [m, l] of tiny) bits(scene, m, l, far);
  tiny.clear();
};
/** Square block with a short drum on it, for the roofs of the portals. */
const tomb = m => {
  const k = new Kit();
  k.box(m, 0, 0, 0, 3.4, 1.1, 3.4);
  k.cyl(m, 0, 1.1, 0, 1.2, 0.9, 1.4, 8);
  return k;
};
/** Shaheed Minar, the tall white column on the Maidan. */
function minar(scene) {
  const [x, z] = fromLL(22.5628, 88.3492),
    K = new Kit(),
    m = stone(0xf4f1e8, { g: 0.66, up: '.9,.7,.45', h: 60 }),
    t = stone(0xdcd7c8, { g: 0.7 });
  // ---- base
  K.box(t, 0, 0, 0, 13, 0.6, 13);
  K.box(t, 0, 0.6, 0, 11.4, 0.6, 11.4);
  K.add(
    m,
    new THREE.CylinderGeometry(3.45 * 1.414, 4.6 * 1.414, 7.6, 4, 1).rotateY(Math.PI / 4).translate(0, 5, 0),
  );
  K.box(m, 0, 8.8, 0, 7.8, 0.5, 7.8);
  K.box(m, 0, 9.3, 0, 8.8, 0.8, 8.8);
  for (let i = 0; i < 4; i++)
    for (let k = -4; k <= 4; k++) {
      const a = i * 1.5708,
        u = k * 0.95;
      K.box(
        m,
        Math.cos(a) * u + Math.sin(a) * 4.1,
        10.1,
        -Math.sin(a) * u + Math.cos(a) * 4.1,
        0.5,
        0.7,
        0.5,
      );
    }
  K.box(m, 0, 10.1, 0, 6.4, 1.2, 6.4);
  for (let i = 0; i < 4; i++) {
    const g = new THREE.TorusGeometry(1.15, 0.17, 6, 24)
      .rotateX(-0.15)
      .translate(0, 5.4, 4.12)
      .rotateY(i * 1.5708);
    K.add(t, g);
  }
  // ---- fluted shaft, two balconies, dome
  K.cyl(m, 0, 11.3, 0, 2.9, 2.7, 0.8, 28);
  K.cyl(m, 0, 12.1, 0, 2.5, 1.85, 24.4, 28);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * 6.2832;
    K.bar(
      m,
      V(Math.cos(a) * 2.5, 12.2, Math.sin(a) * 2.5),
      V(Math.cos(a) * 1.86, 36, Math.sin(a) * 1.86),
      0.3,
    );
  }
  K.cyl(m, 0, 36.5, 0, 1.9, 2.9, 1.2, 24);
  K.cyl(m, 0, 37.7, 0, 3, 3, 0.3, 24);
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * 6.2832;
    K.box(m, Math.cos(a) * 2.85, 38, Math.sin(a) * 2.85, 0.12, 0.9, 0.12);
  }
  K.cyl(m, 0, 38.9, 0, 2.95, 2.95, 0.12, 24);
  K.cyl(m, 0, 38, 0, 1.65, 1.55, 4.4, 20);
  for (let i = 0; i < 8; i++)
    K.arch(
      dark,
      Math.cos(i * 0.785) * 1.6,
      38.6,
      Math.sin(i * 0.785) * 1.6,
      0.7,
      2.6,
      0.12,
      -i * 0.785 + 1.571,
    );
  K.cyl(m, 0, 42.4, 0, 1.6, 2.4, 0.9, 20);
  K.cyl(m, 0, 43.3, 0, 2.4, 2.4, 0.25, 20);
  K.cyl(m, 0, 43.5, 0, 1.2, 1.1, 2, 16);
  K.dome(m, 0, 45.5, 0, 1.35, 2, { b: 0.1 });
  K.cyl(gold, 0, 47.4, 0, 0.1, 0.03, 1.4, 8);
  K.build(scene, x, 0, z);
  block(x, z, 11, 11, 0);
  // ---- close by: teeth of the cornices, steps, panels and a door with studs
  const f = small(x, z);
  for (let q = 0; q < 4; q++) {
    const a = q * 1.5708,
      F = small(x, z, a);
    for (let i = -9; i <= 9; i++) F(m, i * 0.4, 9.06, 4.02, 0.2, 0.24, 0.22);
    for (let i = -5; i <= 5; i++) F(t, i * 0.55, 11.05, 3.25, 0.26, 0.2, 0.2);
    for (let i = 0; i < 4; i++) F(t, 0, 0, 7.6 - i * 0.35, 4.4 - i * 0.3, 0.15 + i * 0.15, 0.4);
    for (const k of [-1, 1]) F(t, k * 3.4, 1.2, 4.75, 0.5, 0.45, 0.5);
  }
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * 6.2832;
    f(m, Math.cos(a) * 2.8, 11.35, Math.sin(a) * 2.8, 0.18, 0.7, 0.18, -a);
  }
  L.minar = [x, z];
}
/** Eden Gardens, the cricket stadium. */
function eden(scene) {
  const [x, z] = fromLL(22.5646, 88.3433),
    K = new Kit(),
    c = stone(0xcfcabf, { g: 0.6, r: 0.8, s: SF.concrete }),
    st = surf(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }),
      SF.paint,
      { a: 0.5 },
    ),
    ir = surf(new THREE.MeshStandardMaterial({ color: 0x2d3b40, roughness: 0.6, metalness: 0.4 }), SF.paint),
    F = small(x, z);
  // ---- two tiers of seats in blocks of colour. r0, h0: lower edge, r1, h1: upper edge
  const P = [],
    N = [],
    C = [];
  const n = 72,
    cl = ['#2b62a8', '#e9b93a', '#c8443a', '#2b62a8'].map(q => new THREE.Color(q));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.283,
      b = ((i + 1) / n) * 6.283;
    for (let t = 0; t < 2; t++) {
      const r0 = t ? 92 : 76,
        r1 = t ? 112 : 93,
        h0 = t ? 14 : 2,
        h1 = t ? 27 : 12;
      const q = [
        [a, r0, h0],
        [b, r0, h0],
        [a, r1, h1],
        [a, r1, h1],
        [b, r0, h0],
        [b, r1, h1],
      ];
      const k = cl[(Math.floor(i / 6) + t) % 4];
      for (const [w, r, h] of q) {
        P.push(Math.cos(w) * r, h, Math.sin(w) * r * 1.04);
        N.push(-Math.cos(w) * 0.5, 0.8, -Math.sin(w) * 0.5);
        C.push(k.r, k.g, k.b);
      }
    }
    // ---- pillars, roof beams and outer walls
    const am = (a + b) / 2,
      rx = Math.cos(am),
      rz = Math.sin(am) * 1.04;
    K.box(c, rx * 113, 0, rz * 113, 1.4, 28, 1.4, -am);
    K.bar(c, V(rx * 113, 28, rz * 113), V(rx * 88, 31, rz * 88), 0.7, 0.5);
    const w = (113 * 6.283) / n;
    K.box(c, rx * 113, 12, rz * 113, 0.6, 1.4, w + 0.4, -am);
    K.box(c, rx * 113, 25, rz * 113, 0.6, 2.4, w + 0.4, -am);
    if (i % 2) K.box(c, rx * 112, 0, rz * 112, 0.5, 12, w, -am);
    // rows of seats
    for (let q = 0; q < 2; q++)
      for (let k = 0; k < 6; k++) {
        const e = (k + 0.5) / 6,
          R = q ? 92 + e * 20 : 76 + e * 17,
          y = q ? 14 + e * 13 : 2 + e * 10;
        K.box(c, rx * R, y - 0.1, rz * R, 0.35, 0.5, (R * 6.283) / n - 0.9, -am);
      }
    // outside, close by: fins between the pillars, ledges with their brackets, bars and a gate below
    for (let k = -3; k <= 3; k++) {
      const v = am + (k / 7) * (6.283 / n),
        X = Math.cos(v) * 113.4,
        Z = Math.sin(v) * 113.4 * 1.04;
      F(c, X, 13.4, Z, 0.5, 11.6, 0.16, -am);
      F(c, X, 11.6, Z, 0.5, 0.4, 0.3, -am);
      F(ir, X, 0, Z, 0.09, i % 2 ? 0.9 : 5.2, 0.09, -am);
    }
    for (const y of i % 2 ? [0.85] : [0.4, 2.6, 5.1])
      F(ir, rx * 113.4, y, rz * 113.4, 0.07, 0.1, w - 1.2, -am);
    for (const y of [17, 21]) F(c, rx * 113.5, y, rz * 113.5, 0.7, 0.22, w - 1.2, -am);
    F(ir, Math.cos(a) * 113.9, 0, Math.sin(a) * 113.9 * 1.04, 0.16, 25, 0.16, -am);
    M.wall(Math.cos(a) * 114 + x, Math.sin(a) * 118 + z, Math.cos(b) * 114 + x, Math.sin(b) * 118 + z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  const me = new THREE.Mesh(g, st);
  me.receiveShadow = true;
  // ---- roof
  const rf = new THREE.Mesh(
    new THREE.RingGeometry(88, 115, 72, 1).rotateX(-Math.PI / 2).scale(1, 1, 1.04),
    surf(
      new THREE.MeshStandardMaterial({ color: 0x9aa1a3, roughness: 0.5, side: THREE.DoubleSide }),
      SF.metal,
      { size: 3 },
    ),
  );
  rf.position.y = 30.5;
  rf.castShadow = true;
  // ---- floodlight masts
  for (const t of [0.6, 2.2, 3.75, 5.3]) {
    const X = Math.cos(t) * 124,
      Z = Math.sin(t) * 128;
    for (const o of [-1.6, 1.6]) K.bar(c, V(X + o, 0, Z + o), V(X, 58, Z), 0.7);
    K.box(c, X, 56, Z, 14, 9, 1, -t + 1.571);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(13, 8), L.flood);
    p.position.set(X - Math.cos(t) * 0.7, 60.5, Z - Math.sin(t) * 0.7);
    p.lookAt(0, 0, 0);
    g.fl = 1;
    L.eden = L.eden || new THREE.Group();
    L.eden.add(p);
  }
  const G = K.build(scene, x, 0, z);
  G.add(me, rf);
  G.add(L.eden);
}
/** Princep Ghat, the white colonnade by the river. */
function princep(scene) {
  const [x, z] = fromLL(22.5565, 88.3312),
    K = new Kit(),
    m = stone(0xf5f3ec, { g: 0.78, up: '.95,.8,.6', h: 30 }),
    w = stone(0x7a4a32, { g: 0.8 }),
    ry = 1.05;
  K.box(m, 0, 0, 0, 46, 0.9, 15);
  // ---- columns, two rows on each long side, and the walls at the ends
  for (const b of [-1, 1]) {
    for (let i = 0; i < 9; i++)
      for (const o of [6, 3.4]) {
        const X = -14.4 + i * 3.6;
        K.cyl(m, X, 0.9, b * o, 0.62, 0.5, 8, 18);
        K.cyl(m, X, 8.9, b * o, 0.55, 0.8, 0.45, 16);
        K.box(m, X, 9.3, b * o, 1.7, 0.35, 1.7);
      }
    for (const s of [-1, 1]) {
      K.box(m, s * 19.4, 0.9, b * 6.2, 7, 10.6, 0.9);
      K.arch(dark, s * 19.4, 0.9, b * 6.68, 3.3, 7.2, 0.1, 0);
      for (const u of [-2.6, 2.6]) K.box(m, s * 19.4 + u, 0.9, b * 6.7, 0.8, 8.6, 0.3);
      K.box(m, s * 19.4, 8.2, b * 6.75, 5, 0.35, 0.4);
    }
  }
  // ---- end blocks
  for (const s of [-1, 1]) {
    K.box(m, s * 22.5, 0.9, 0, 0.9, 10.6, 13.2);
    K.arch(dark, s * 22.98, 0.9, 0, 3.6, 7.6, 0.1, 1.5708);
    for (const u of [-3.9, 3.9]) {
      K.arch(dark, s * 22.98, 1.2, u, 1.7, 5, 0.1, 1.5708);
    }
    K.box(m, s * 19.4, 11.5, 0, 7.8, 1.3, 14.2);
    K.box(m, s * 19.4, 12.8, 0, 7, 1.5, 13);
    for (const b of [-1, 1]) K.box(m, s * 22.4, 14.3, b * 5.8, 1.3, 0.9, 1.3);
  }
  // ---- ceiling and roof
  K.box(w, 0, 9.7, 0, 32, 0.3, 13);
  K.box(m, 0, 10, 0, 32, 1.6, 13.4);
  K.box(m, 0, 11.6, 0, 32.4, 0.5, 14);
  K.box(m, 0, 12.1, 0, 31.6, 0.8, 13);
  for (let i = 0; i < 9; i++) for (const b of [-1, 1]) K.box(m, -14.4 + i * 3.6, 12.9, b * 6, 0.9, 0.5, 0.9);
  K.build(scene, x, 0, z, ry);
  for (const s of [-1, 1]) block(x + Math.cos(ry) * 19.4 * s, z - Math.sin(ry) * 19.4 * s, 7, 13.4, ry);
  // ---- close by: flutes and bases of the columns, teeth under the roof, steps
  const f = small(x, z, ry);
  for (const b of [-1, 1]) {
    for (let i = 0; i < 9; i++)
      for (const o of [6, 3.4]) {
        const X = -14.4 + i * 3.6;
        f(m, X, 0.9, b * o, 1.5, 0.22, 1.5);
        f(m, X, 1.12, b * o, 1.34, 0.12, 1.34, 0.785);
        for (let k = 0; k < 12; k++) {
          const a = k * 0.5236;
          f(m, X + Math.cos(a) * 0.555, 1.3, b * o + Math.sin(a) * 0.555, 0.09, 7.5, 0.09, -a);
        }
        f(m, X, 8.55, b * o, 1.2, 0.12, 1.2, 0.785);
      }
    for (let i = 0; i <= 64; i++) f(m, -16 + i * 0.5, 11.35, b * 6.8, 0.26, 0.25, 0.24);
    for (let i = 0; i <= 14; i++)
      for (const s of [-1, 1]) f(m, s * 19.4 - 3.5 + i * 0.5, 11.25, b * 7, 0.26, 0.25, 0.24);
    for (let i = 0; i < 3; i++) f(m, 0, 0, b * (7.7 + i * 0.4), 30, 0.68 - i * 0.22, 0.42);
    // shoulders and corner stones of the arched ends
    for (const s of [-1, 1])
      for (let i = 0; i < 9; i++)
        for (const e of [-1, 1])
          f(m, s * 19.4 + e * 1.95, 0.95 + i * 0.72, b * 6.72, i & 1 ? 0.5 : 0.72, 0.6, 0.14);
  }
  L.princep = [x, z];
}
/** Vidyasagar Setu, the cable-stayed bridge down the river. For the view only: nobody can drive on it. */
function setu(scene) {
  const K = new Kit(),
    m = stone(0xd6d2c6, { g: 0.7, up: '.5,.7,1.2', h: 130 }),
    cb = stone(0xe8d9a0, { r: 0.4, up: '1.1,.8,.4', h: 200, s: SF.paint });
  // len: metres between the pylons. D: height of the deck
  const len = 457,
    ry = 0.22;
  const D = 31;
  // ---- pylons and cables
  for (const u of [-len / 2, len / 2]) {
    for (const z of [-15, 15]) {
      K.bar(m, V(u, -6, z * 1.15), V(u, 122, z * 0.8), 4.2, 5);
    }
    K.box(m, u, D - 4, 0, 4, 3, 32);
    K.box(m, u, 86, 0, 3.4, 4, 26);
    K.box(m, u, 114, 0, 3.4, 4, 25);
    for (const s of [-1, 1])
      for (let i = 1; i <= 13; i++)
        for (const z of [-14.5, 14.5])
          K.bar(cb, V(u, 118 - i * 2.6, z * 0.83), V(u + s * i * (len / 2 / 13.4), D + 1, z), 0.24);
  }
  // ---- deck and the piers under the approaches
  K.box(m, 0, D - 2, 0, len + 366, 2.2, 31);
  for (const z of [-15.2, 15.2]) K.box(m, 0, D, z, len + 366, 1.1, 0.4);
  for (let k = 1; k < 4; k++) for (const s of [-1, 1]) K.box(m, s * (len / 2 + k * 55), -6, 0, 3, D + 4, 22);
  const [x, z] = [-2560, 800];
  K.build(scene, x, 0, z, ry);
  L.setu = [x, z];
}
/** Notes where Howrah station is. Models nothing. */
function towers() {
  const p = fromLL(22.5838, 88.3427);
  L.station = [p[0] + 16, p[1]];
}
// ---- the pandal and the goddess
/** The Durga idol: the goddess, four figures beside her, the lion and the demon. Returns a group, about 6.5 m tall. */
export function durga() {
  const K = new Kit(),
    skin = surf(new THREE.MeshStandardMaterial({ color: 0xf0b24a, roughness: 0.45 }), SF.skin, {
      own: 1,
      size: 0.5,
    }),
    red = surf(new THREE.MeshStandardMaterial({ color: 0xb3122c, roughness: 0.6 }), SF.cloth, {
      own: 1,
      size: 0.4,
    }),
    blk = surf(new THREE.MeshStandardMaterial({ color: 0x0d0a0c, roughness: 0.6 }), SF.hair, {
      own: 1,
      size: 0.5,
    }),
    wh = surf(new THREE.MeshStandardMaterial({ color: 0xf6f0e2, roughness: 0.7 }), SF.cloth, {
      own: 1,
      size: 0.4,
    }),
    grn = surf(new THREE.MeshStandardMaterial({ color: 0x3f7a44, roughness: 0.6 }), SF.skin, {
      own: 1,
      size: 0.5,
    }),
    ln = surf(new THREE.MeshStandardMaterial({ color: 0xe8d8b0, roughness: 0.7 }), SF.skin, {
      own: 1,
      size: 0.5,
    });
  // ---- chalchitra, the painted arch behind
  const [c, g] = cv(1024, 768);
  g.fillStyle = '#7d0f22';
  g.fillRect(0, 0, 1024, 768);
  for (let r = 0; r < 9; r++)
    for (let i = 0; i < 46; i++) {
      const a = (Math.PI * i) / 45,
        R = 490 - r * 50;
      g.fillStyle = ['#f4c542', '#f7efe0', '#1e6f6a', '#e2571e'][(i + r) % 4];
      g.beginPath();
      g.arc(512 - Math.cos(a) * R, 760 - Math.sin(a) * R * 1.45, r % 2 ? 7 : 14, 0, 7);
      g.fill();
    }
  const ct = tex(c, { clamp: 1 });
  const s = new THREE.Shape();
  s.moveTo(-4.6, 0);
  s.lineTo(-4.6, 2.2);
  s.absellipse(0, 2.2, 4.6, 4.3, Math.PI, 0, true);
  s.lineTo(4.6, 0);
  const cg = new THREE.ShapeGeometry(s, 32),
    uv = cg.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 9.2 + 0.5, uv.getY(i) / 6.5);
  const back = new THREE.Mesh(
    cg,
    new THREE.MeshStandardMaterial({
      map: ct,
      ...uvMaps(c, { clamp: 1, n: 0.4, r: [0.75, 0.45] }),
      side: 2,
      emissive: 0xffffff,
      emissiveMap: ct,
      emissiveIntensity: 0.18,
    }),
  );
  back.position.z = -0.9;
  for (let i = 0; i <= 40; i++) {
    const a = (Math.PI * i) / 40;
    K.add(
      wh,
      new THREE.SphereGeometry(0.17, 8, 6).translate(-Math.cos(a) * 4.6, 2.2 + Math.sin(a) * 4.3, -0.85),
    );
  }
  /** One figure at x, y, z. k: size, sari: material of the clothes, arms: how many, face: skin material. */
  const fig = (x, y, z, k, sari, arms, face = skin) => {
    const T = (m, g) => K.add(m, g.scale(k, k, k).translate(x, y, z));
    T(sari, new THREE.CylinderGeometry(0.24, 0.52, 1.5, 18).translate(0, 0.75, 0));
    T(gold, new THREE.TorusGeometry(0.27, 0.045, 6, 18).rotateX(1.571).translate(0, 1.45, 0));
    T(sari, new THREE.CylinderGeometry(0.3, 0.22, 0.6, 16).translate(0, 1.75, 0));
    T(face, new THREE.CylinderGeometry(0.09, 0.11, 0.2, 10).translate(0, 2.12, 0));
    T(gold, new THREE.TorusGeometry(0.2, 0.05, 6, 18).rotateX(1.3).translate(0, 2, 0.06));
    T(face, new THREE.SphereGeometry(0.23, 18, 14).scale(0.92, 1.12, 0.95).translate(0, 2.38, 0));
    T(blk, new THREE.SphereGeometry(0.27, 14, 10).scale(1.12, 1.15, 0.9).translate(0, 2.42, -0.1));
    for (const s2 of [-1, 1]) {
      T(blk, new THREE.CylinderGeometry(0.13, 0.05, 1.1, 8).translate(s2 * 0.27, 1.9, -0.12));
      T(wh, new THREE.SphereGeometry(0.06, 8, 6).scale(1.5, 0.7, 0.5).translate(s2 * 0.09, 2.41, 0.2));
      T(blk, new THREE.SphereGeometry(0.03, 6, 5).translate(s2 * 0.09, 2.41, 0.235));
    }
    T(red, new THREE.SphereGeometry(0.028, 6, 5).scale(0.7, 1.8, 0.6).translate(0, 2.52, 0.22));
    T(red, new THREE.SphereGeometry(0.035, 6, 5).scale(1.4, 0.6, 0.6).translate(0, 2.27, 0.215));
    T(gold, new THREE.ConeGeometry(0.3, 0.75, 10).translate(0, 2.92, -0.02));
    T(gold, new THREE.TorusGeometry(0.27, 0.05, 6, 16).rotateX(1.571).translate(0, 2.6, 0));
    for (let i = 0; i < 7; i++) {
      const a = (i - 3) * 0.32;
      T(
        gold,
        new THREE.SphereGeometry(0.05, 6, 5).translate(Math.sin(a) * 0.42, 2.7 + Math.cos(a) * 0.42, -0.05),
      );
    }
    // folds of the sari with a border, a longer necklace, earrings, brows, nose, jewels on the crown
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * 6.283;
      T(
        sari,
        new THREE.CylinderGeometry(0.018, 0.04, 1.46, 5).rotateX(-0.19).translate(0, 0.75, 0.375).rotateY(a),
      );
    }
    for (const [r, y] of [
      [0.515, 0.07],
      [0.5, 0.16],
      [0.31, 1.98],
    ])
      T(gold, new THREE.TorusGeometry(r, 0.016, 5, 28).rotateX(1.571).translate(0, y, 0));
    for (let i = 0; i <= 14; i++) {
      const a = (i / 14) * Math.PI;
      T(
        gold,
        new THREE.SphereGeometry(0.024, 6, 5).translate(Math.cos(a) * 0.19, 1.98 - Math.sin(a) * 0.32, 0.27),
      );
    }
    T(red, new THREE.OctahedronGeometry(0.05).translate(0, 1.63, 0.29));
    for (const s2 of [-1, 1]) {
      T(gold, new THREE.TorusGeometry(0.05, 0.014, 5, 12).translate(s2 * 0.225, 2.28, 0.02));
      T(gold, new THREE.ConeGeometry(0.03, 0.08, 6).translate(s2 * 0.225, 2.19, 0.02));
      T(
        blk,
        new THREE.TorusGeometry(0.075, 0.009, 4, 10, 1.7).rotateZ(0.72).translate(s2 * 0.09, 2.405, 0.215),
      );
    }
    T(face, new THREE.ConeGeometry(0.028, 0.11, 6).rotateX(-0.25).translate(0, 2.36, 0.228));
    T(gold, new THREE.TorusGeometry(0.03, 0.006, 4, 12).translate(0.035, 2.325, 0.235));
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * 6.283;
      T(
        i & 1 ? red : grn,
        new THREE.OctahedronGeometry(0.035).translate(Math.sin(a) * 0.3, 2.66, Math.cos(a) * 0.3 - 0.02),
      );
      T(
        gold,
        new THREE.ConeGeometry(0.035, 0.16, 5).translate(Math.sin(a) * 0.27, 2.75, Math.cos(a) * 0.27 - 0.02),
      );
    }
    T(gold, new THREE.SphereGeometry(0.05, 8, 6).translate(0, 3.33, -0.02));
    // arms, left and right in turn. With more than two they fan out and hold things.
    for (let i = 0; i < arms; i++) {
      const s2 = i % 2 ? 1 : -1,
        j = i >> 1,
        a = arms > 2 ? 1.35 - j * 0.52 : -0.5,
        L1 = 0.55,
        e = V(s2 * (0.28 + Math.cos(a) * L1), 1.95 + Math.sin(a) * L1, 0.1),
        h = V(e.x + s2 * Math.cos(a + 0.45) * 0.5, e.y + Math.sin(a + 0.45) * 0.5, 0.3);
      // upper or lower arm from p to q, r thick
      const b = (p, q, r) => {
        const l = p.distanceTo(q),
          g2 = new THREE.CylinderGeometry(r * 0.8, r, l, 8)
            .applyQuaternion(
              new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), q.clone().sub(p).normalize()),
            )
            .translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
        return g2;
      };
      T(face, b(V(s2 * 0.27, 1.95, 0), e, 0.07));
      T(face, b(e, h, 0.06));
      T(gold, new THREE.SphereGeometry(0.085, 8, 6).translate(e.x, e.y, e.z));
      T(face, new THREE.SphereGeometry(0.075, 8, 6).translate(h.x, h.y, h.z));
      // bangles
      for (const q of [0.62, 0.72])
        T(
          q > 0.7 ? red : wh,
          new THREE.TorusGeometry(0.062, 0.012, 5, 12)
            .lookAt(h.clone().sub(e))
            .translate(e.x + (h.x - e.x) * q, e.y + (h.y - e.y) * q, e.z + (h.z - e.z) * q),
        );
      if (arms > 2) {
        const o = V(s2 * 0.25, 0.7, 0.1).normalize();
        T(
          gold,
          j % 2
            ? b(h, h.clone().addScaledVector(o, 0.8), 0.02)
            : new THREE.TorusGeometry(0.16, 0.025, 6, 16).translate(h.x, h.y + 0.2, h.z),
        );
      }
    }
    // the spear
    if (arms > 2) T(gold, b2(V(-0.3, 3.3, 0.4), V(1.0, 0.35, 1.05), 0.028));
  };
  // thin rod from p to q
  const b2 = (p, q, r) =>
    new THREE.CylinderGeometry(r, r, p.distanceTo(q), 6)
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), q.clone().sub(p).normalize()))
      .translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
  // ---- the platform and the five figures
  K.box(red, 0, 0, 0, 9.6, 0.7, 2.6);
  K.box(gold, 0, 0.6, 1.32, 9.6, 0.12, 0.06);
  K.box(gold, 0, 0.06, 1.32, 9.6, 0.12, 0.06);
  fig(0, 1.45, 0, 1.25, red, 10);
  fig(
    -2,
    0.7,
    0.1,
    0.92,
    surf(new THREE.MeshStandardMaterial({ color: 0xd8447a, roughness: 0.6 }), SF.cloth, {
      own: 1,
      size: 0.4,
    }),
    2,
  );
  fig(2, 0.7, 0.1, 0.92, wh, 2);
  fig(
    3.6,
    0.7,
    0.2,
    0.8,
    surf(new THREE.MeshStandardMaterial({ color: 0x2f6fb5, roughness: 0.6 }), SF.cloth, {
      own: 1,
      size: 0.4,
    }),
    2,
  );
  fig(
    -3.6,
    0.7,
    0.2,
    0.78,
    surf(new THREE.MeshStandardMaterial({ color: 0xe0a030, roughness: 0.6 }), SF.cloth, {
      own: 1,
      size: 0.4,
    }),
    2,
    surf(new THREE.MeshStandardMaterial({ color: 0xe8a39a, roughness: 0.5 }), SF.skin, { own: 1, size: 0.5 }),
  );
  // ---- Ganesh's trunk and ears, the lion, the buffalo demon
  const pk = surf(new THREE.MeshStandardMaterial({ color: 0xe8a39a, roughness: 0.5 }), SF.skin, {
    own: 1,
    size: 0.5,
  });
  for (let i = 0; i < 7; i++)
    K.add(
      pk,
      new THREE.SphereGeometry(0.12 - i * 0.011, 8, 6).translate(
        -3.6 + i * i * 0.008,
        2.5 - i * 0.13,
        0.42 + Math.sin(i * 0.5) * 0.1,
      ),
    );
  for (const s2 of [-1, 1])
    K.add(
      pk,
      new THREE.SphereGeometry(0.24, 10, 8).scale(1, 1.1, 0.25).translate(-3.6 + s2 * 0.34, 2.62, 0.15),
    );
  K.add(ln, new THREE.SphereGeometry(0.42, 14, 10).scale(1.7, 0.95, 0.9).translate(-0.75, 1.25, 0.75));
  K.add(ln, new THREE.SphereGeometry(0.32, 12, 10).translate(-1.45, 1.62, 0.95));
  K.add(
    surf(new THREE.MeshStandardMaterial({ color: 0xa8622a, roughness: 0.9 }), SF.hair, { own: 1, size: 0.6 }),
    new THREE.SphereGeometry(0.42, 12, 10).scale(0.7, 1.1, 1).translate(-1.3, 1.62, 0.88),
  );
  for (const a of [-1.2, -0.35])
    K.add(ln, new THREE.CylinderGeometry(0.1, 0.12, 0.6, 8).translate(a, 0.98, 0.95));
  K.add(grn, new THREE.SphereGeometry(0.34, 12, 10).scale(1.3, 0.9, 0.8).translate(1.05, 1.15, 1));
  K.add(grn, new THREE.SphereGeometry(0.19, 12, 10).translate(1.3, 1.62, 1.05));
  K.add(blk, new THREE.SphereGeometry(0.2, 10, 8).translate(1.33, 1.7, 0.98));
  K.add(grn, b2(V(1.2, 1.4, 1.1), V(1.75, 1.9, 1.2), 0.07));
  K.add(blk, new THREE.SphereGeometry(0.36, 10, 8).scale(1.5, 0.7, 0.8).translate(1.7, 0.98, 0.8));
  // the lion's mane, ears, muzzle, paws and tail; the demon's horns; a row of lotus petals on the platform
  const mn = surf(new THREE.MeshStandardMaterial({ color: 0x8f4f20, roughness: 0.9 }), SF.hair, {
    own: 1,
    size: 0.6,
  });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * 6.283;
    K.add(
      mn,
      new THREE.ConeGeometry(0.09, 0.3, 5)
        .rotateZ(-a)
        .translate(-1.45 + Math.sin(a) * 0.36, 1.62 + Math.cos(a) * 0.36, 0.95),
    );
  }
  K.add(ln, new THREE.SphereGeometry(0.15, 10, 8).scale(1.1, 0.8, 1).translate(-1.5, 1.53, 1.24));
  K.add(blk, new THREE.SphereGeometry(0.045, 8, 6).translate(-1.51, 1.6, 1.38));
  for (const s2 of [-1, 1]) {
    K.add(blk, new THREE.SphereGeometry(0.035, 8, 6).translate(-1.47 + s2 * 0.12, 1.72, 1.23));
    K.add(ln, new THREE.SphereGeometry(0.08, 8, 6).translate(-1.45 + s2 * 0.22, 1.9, 1));
    K.add(
      blk,
      new THREE.TorusGeometry(0.22, 0.035, 6, 12, 2).rotateY(1.2).translate(2.05, 1.18, 0.8 + s2 * 0.2),
    );
  }
  for (const a of [-1.2, -0.35])
    K.add(ln, new THREE.SphereGeometry(0.13, 8, 6).scale(1, 0.6, 1.3).translate(a, 0.75, 1.02));
  K.add(ln, b2(V(-0.1, 1.3, 0.7), V(0.25, 1.75, 0.55), 0.035));
  K.add(mn, new THREE.SphereGeometry(0.09, 8, 6).translate(0.27, 1.8, 0.54));
  for (let i = 0; i < 32; i++)
    K.add(
      i & 1 ? gold : wh,
      new THREE.SphereGeometry(0.13, 8, 6).scale(0.9, 1.5, 0.35).translate(-4.65 + i * 0.3, 0.36, 1.31),
    );
  const G = new THREE.Group();
  K.build(G);
  G.add(back);
  G.traverse(o => (o.castShadow = true));
  return G;
}
/** The festival pandal at College Square: a temple of cloth and bamboo with the idol inside, and lights in the street. */
function pandal(scene) {
  const [tx, tz] = fromLL(22.5745, 88.3648);
  // ---- look for open ground beside a road, in growing circles round the wished place
  let best = null;
  for (let r = 0; r < 160 && !best; r += 5)
    for (let a = 0; a < 6.28; a += 0.25) {
      const x = tx + Math.cos(a) * r,
        z = tz + Math.sin(a) * r;
      const q = nearRoad(x, z, 4);
      if (!q || q.d < q.r.w / 2 + 15 || q.d > q.r.w / 2 + 24) continue;
      const fx = (q.x - x) / q.d,
        fz = (q.z - z) / q.d;
      let ok = 1;
      // all of the floor must be free of water and buildings
      for (let u = -12; u <= 12 && ok; u += 4)
        for (let v = -10; v <= 12 && ok; v += 4) {
          const X = x + fz * u + fx * v,
            Z = z - fx * u + fz * v;
          if (inWater(X, Z) || M.bg.near(X, Z, 2).some(b => inside(X, Z, b.p))) ok = 0;
        }
      if (ok) {
        best = { x, z, fx, fz, road: q };
        break;
      }
    }
  if (!best) {
    console.warn('no pandal spot');
    best = { x: tx, z: tz, fx: 0, fz: 1, road: nearRoad(tx, tz, 4) };
  }
  const { x, z, fx, fz } = best,
    ry = Math.atan2(fx, fz);
  // ---- the printed cloth
  const K = new Kit();
  const [c, g] = cv(512);
  g.fillStyle = '#c23a1e';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 8; j++) {
      const X = i * 64 + 32,
        Y = j * 64 + 32;
      g.fillStyle = (i + j) % 2 ? '#f3c14b' : '#f6ead0';
      g.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = k * 0.785;
        g.ellipse(X + Math.cos(a) * 12, Y + Math.sin(a) * 12, 11, 5, a, 0, 7);
      }
      g.fill();
      g.fillStyle = '#7d1220';
      g.beginPath();
      g.arc(X, Y, 6, 0, 7);
      g.fill();
    }
  g.fillStyle = '#7d1220';
  g.fillRect(0, 0, 512, 8);
  const t = tex(c);
  t.repeat.set(0.25, 0.25);
  const cl = new THREE.MeshStandardMaterial({
    map: t,
    ...uvMaps(c, { n: 0.3, r: [0.95, 0.8], repeat: [0.25, 0.25] }),
    side: 2,
    emissive: 0xffffff,
    emissiveMap: t,
    emissiveIntensity: 0,
  });
  L.cloth = cl;
  const iv = stone(0xf1e2bd, { g: 0.85, up: '1.1,.62,.26', h: 40 }),
    tr = stone(0xb8492c, { g: 0.8, up: '1.1,.5,.2', h: 40 });
  // ---- terracotta temple front, five spires
  K.box(iv, 0, 0, 0, 22, 1, 20);
  for (const s of [-1, 1]) {
    K.box(cl, s * 9.6, 1, 0, 1, 9, 18);
    K.box(tr, s * 7.4, 1, 9, 5.4, 9.6, 1.4);
    for (const o of [-9.6, -5.2]) K.cyl(iv, s * -o, 1, 10, 0.55, 0.48, 9, 14);
  }
  K.box(cl, 0, 1, -9, 20, 9, 1);
  K.box(tr, 0, 8.6, 9, 9.6, 2, 1.4);
  K.wallArch(iv, 0, 1, 9.9, 9.8, 8.4, 6.6, 6.6, 0.5, 0, 0.4);
  for (let i = 0; i < 3; i++) K.box(i % 2 ? tr : iv, 0, 10 + i * 0.7, 0, 23 - i * 1.4, 0.7, 21 - i * 1.4);
  // one spire at a, b standing at height y. k: size
  const sp = (a, b, y, k) => {
    K.box(tr, a, y, b, 4.4 * k, 4 * k, 4.4 * k);
    for (let q = 0; q < 4; q++)
      K.arch(
        L.glowIn,
        a + Math.sin(q * 1.571) * 2.21 * k,
        y + 0.4 * k,
        b + Math.cos(q * 1.571) * 2.21 * k,
        2 * k,
        3 * k,
        0.1,
        q * 1.571,
      );
    K.box(iv, a, y + 4 * k, b, 5 * k, 0.4 * k, 5 * k);
    const p = [];
    for (let i = 0; i <= 12; i++) {
      const u = i / 12;
      p.push(
        new THREE.Vector2(
          Math.max(0.02, 2.5 * k * Math.pow(1 - u, 0.55) * (1 - 0.12 * u)),
          y + 4.4 * k + u * 6 * k,
        ),
      );
    }
    K.add(iv, new THREE.LatheGeometry(p, 16).translate(a, 0, b));
    K.cyl(gold, a, y + 10.2 * k, b, 0.16 * k, 0.02, 2.2 * k, 8);
  };
  sp(0, 0, 12, 1.5);
  for (const a of [-1, 1]) for (const b of [-1, 1]) sp(a * 8, b * 7, 12, 0.72);
  // ---- steps up to the floor between two low walls, and a rope in front of the goddess
  const RUN = 2.1,
    SW = 3.6;
  for (let i = 1; i < 6; i++) {
    const b = 10 + (5.5 - i) * 0.35;
    K.box(iv, 0, 0, b, SW * 2, i / 6 - 0.03, 0.35);
    K.box(tr, 0, i / 6 - 0.03, b + 0.015, SW * 2, 0.03, 0.38);
  }
  for (const s of [-1, 1]) {
    K.box(iv, s * (SW + 0.2), 0, 10 + RUN / 2, 0.4, 1.1, RUN);
    K.box(tr, s * (SW + 0.2), 1.1, 10 + RUN / 2, 0.5, 0.08, RUN + 0.1);
  }
  for (let i = 0; i < 10; i++) {
    const a = -8.55 + i * 1.9;
    K.cyl(gold, a, 1, -3.6, 0.16, 0.14, 0.05, 14);
    K.cyl(gold, a, 1.05, -3.6, 0.03, 0.03, 0.85, 10);
    K.add(gold, new THREE.SphereGeometry(0.055, 12, 8).translate(a, 1.93, -3.6));
    if (i < 9) {
      const p = [0, 0.25, 0.5, 0.75, 1].map(
        u => new THREE.Vector3(a + u * 1.9, 1.84 - Math.sin(u * Math.PI) * 0.2, -3.6),
      );
      K.add(tr, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p), 12, 0.022, 6));
    }
  }
  // ---- marigolds: strings along the front and round the entrance
  const mg = [
      surf(new THREE.MeshStandardMaterial({ color: 0xe88a12, roughness: 0.8 }), SF.grass, { size: 0.5 }),
      surf(new THREE.MeshStandardMaterial({ color: 0xf2c230, roughness: 0.8 }), SF.grass, { size: 0.5 }),
    ],
    bead = (a, y, b, i) => K.add(mg[i & 1], new THREE.IcosahedronGeometry(0.1, 0).translate(a, y, b));
  for (let s = 0; s < 8; s++)
    for (let i = 0; i < 16; i++) {
      const u = i / 15;
      bead(-11 + (s + u) * 2.75, 9.9 - Math.sin(u * Math.PI) * 0.8, 10.75, i);
    }
  for (let s = 0; s < 11; s++)
    for (let i = 0; i < 9; i++) bead(-3 + s * 0.6, 7.1 - i * 0.17 * (s & 1 ? 1 : 0.6), 10.25, i);
  const G = K.build(scene, x, 0, z, ry);
  // ---- close by: bamboo with its lashings, mouldings and terracotta tiles of the front
  const f = small(x, z, ry),
    bam = surf(new THREE.MeshStandardMaterial({ color: 0xb08c4a, roughness: 0.7 }), SF.wood, { a: 0.6 }),
    rope = surf(new THREE.MeshStandardMaterial({ color: 0x5b3b22, roughness: 0.95 }), SF.cloth, {
      size: 0.2,
    });
  for (const s of [-1, 1]) {
    for (let i = 0; i <= 9; i++) {
      const b = -9 + i * 2;
      f(bam, s * 10.75, 0, b, 0.11, 10, 0.11, 0.6);
      for (const y of [2, 4.6, 7.2, 9.4]) f(rope, s * 10.75, y - 0.06, b, 0.17, 0.2, 0.17);
      if (i < 9) f(bam, s * 10.86, 3.3, b + 1, 3.28, 0.09, 0.09, Math.PI / 2, i & 1 ? 0.915 : -0.915);
    }
    for (const y of [2, 4.6, 7.2, 9.4]) f(bam, s * 10.84, y, 0, 18.6, 0.1, 0.1, Math.PI / 2);
    // rows of tiles beside the entrance
    for (let i = 0; i < 6; i++)
      for (let k = 0; k < 11; k++) {
        f((i + k) & 1 ? tr : iv, s * 7.4 - 1.75 + i * 0.7, 1.5 + k * 0.78, 9.74, 0.56, 0.62, 0.1);
        f(gold, s * 7.4 - 1.75 + i * 0.7, 1.72 + k * 0.78, 9.8, 0.2, 0.2, 0.06, 0, 0.785);
      }
    for (const o of [9.6, 5.2]) {
      f(iv, s * o, 1, 10, 1.4, 0.35, 1.4);
      for (const y of [3.2, 5.6, 8]) f(tr, s * o, y, 10, 1.05, 0.18, 1.05, 0.785);
      f(iv, s * o, 9.6, 10, 1.4, 0.4, 1.4);
    }
  }
  for (let i = 0; i < 46; i++) f(i & 1 ? tr : gold, -11.2 + i * 0.5, 9.72, 10.52, 0.3, 0.3, 0.2);
  // ---- the idol, collision walls, lamp inside
  const d = durga();
  d.position.set(0, 1, -6);
  G.add(d);
  L.durga = d;
  // from the pandal's own axes to world [x, z]
  const W = (lx, lz) => [
    x + Math.cos(ry) * lx + Math.sin(ry) * lz,
    z - Math.sin(ry) * lx + Math.cos(ry) * lz,
  ];
  const wl = (a, b, c2, d2) => {
    const p = W(a, b),
      q = W(c2, d2);
    return M.wall(p[0], p[1], q[0], q[1]);
  };
  floors.push({ x, z, ry, w: 11, d: 10, h: 1, sw: SW, run: RUN });
  wl(-11, -10, -11, 10);
  wl(11, -10, 11, 10);
  wl(-11, -10, 11, -10);
  for (const s of [-1, 1]) {
    // the front, the side of the gate, the cloth inside, and the low wall beside the steps
    wl(s * 11, 10, s * 3.3, 10);
    wl(s * 3.3, 10, s * 3.3, 8.3);
    wl(s * 3.3, 8.3, s * 9.1, 8.3);
    wl(s * 9.1, 8.3, s * 9.1, -8.5);
    wl(s * (SW + 0.2), 10, s * (SW + 0.2), 10 + RUN).hi = 1.2;
  }
  wl(-9.1, -3.6, 9.1, -3.6).hi = 1.2;
  // no cars up the steps
  Object.assign(wl(-SW, 10 + RUN, SW, 10 + RUN), { car: 1, hi: 0.5 });
  const pl = new THREE.PointLight(0xffb060, 0, 26, 1.6);
  pl.position.set(0, 6.5, 2);
  G.add(pl);
  L.pandalLight = pl;
  L.pandal = { x, z, ry, front: W(0, 17), in: W(0, 2), road: best.road };
  // ---- bulbs: arches over the street, then outlines of the temple. dots: [x, y, z, hue]
  const dots = [];
  const q = best.road,
    H = [q.hx, q.hz];
  for (let k = -9; k <= 9; k++) {
    if (!k) continue;
    const cx = q.x + H[0] * k * 17,
      cz = q.z + H[1] * k * 17,
      r = nearRoad(cx, cz, 4);
    if (!r || r.d > 6) continue;
    const w = r.r.w / 2 + 0.9,
      nx = -r.hz,
      nz = r.hx;
    for (let i = 0; i <= 56; i++) {
      const a = (i / 56) * Math.PI,
        s = Math.cos(a) * w,
        y = 5 + Math.sin(a) * 3.4;
      for (let j = 0; j < 3; j++)
        dots.push([
          r.x + nx * s * (1 + j * 0.05),
          y + j * 0.42,
          r.z + nz * s * (1 + j * 0.05),
          (i * 0.03 + j * 0.33 + k * 0.21) % 1,
        ]);
    }
    for (let j = 0; j < 20; j++)
      for (const s of [-1, 1])
        dots.push([r.x + nx * w * s, j * 0.26, r.z + nz * w * s, (j * 0.05 + k * 0.2) % 1]);
  }
  const c1 = Math.cos(ry),
    s1 = Math.sin(ry);
  // the same in the pandal's own axes
  const loc = (a, y, b, h) => dots.push([x + c1 * a + s1 * b, y, z - s1 * a + c1 * b, h]);
  for (let i = 0; i < 120; i++) {
    const u = (i / 119) * 23 - 11.5;
    loc(u, 12.2, 10.8, 0.11);
    loc(u, 10.1, 11, 0.98);
    loc(u, 11.2, 11, i % 2 ? 0.33 : 0.6);
  }
  for (let i = 0; i < 44; i++) {
    for (const s of [-1, 1]) {
      loc(s * 10.4, 1 + i * 0.21, 10.3, 0.12);
      loc(s * 4.95, 1 + i * 0.2, 10.3, 0.9);
    }
  }
  for (const [a, b, y, k] of [
    [0, 0, 12, 1.5],
    [-8, 7, 12, 0.72],
    [8, 7, 12, 0.72],
    [-8, -7, 12, 0.72],
    [8, -7, 12, 0.72],
  ])
    for (let i = 0; i < 90; i++) {
      const u = i / 90,
        r = 2.6 * k * Math.pow(1 - u, 0.55),
        t2 = i * 0.9;
      loc(a + Math.cos(t2) * r, y + 4.4 * k + u * 6 * k, b + Math.sin(t2) * r, (0.1 + u * 0.5) % 1);
    }
  const bm = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.075), L.bulb, dots.length),
    m4 = new THREE.Matrix4(),
    col = new THREE.Color();
  dots.forEach((p, i) => {
    bm.setMatrixAt(i, m4.makeTranslation(p[0], p[1], p[2]));
    bm.setColorAt(i, col.setHSL(p[3], 0.95, 0.55));
  });
  bm.frustumCulled = false;
  scene.add(bm);
  L.gates = bm;
}
/**
 * Flyovers, from the decks that geo.js worked out (M.decks): a thin deck with tarmac, crash barriers and a
 * centre line, a solid foot under the low part of each ramp, and pillars under the rest. A deck is straight
 * between its points, and the top of the tarmac is exactly the height that deckY() gives, so cars sit on it.
 * Also adds the walls: the barriers stop what is on the deck, the foot and the pillars what is in the street.
 */
export function flyovers(scene, decks = M.decks) {
  if (!decks?.length) return;
  const con = stone(0xb3aea3, { g: 0.6, s: SF.concrete }),
    tar = mirrored(stone(0x5a5a60, { g: 0.82, r: 0.95, s: SF.asphalt }), { wet: 1 }),
    white = stone(0xe6e2d6, { g: 0.85, s: SF.concrete }),
    K = new Kit(),
    // flat faces by material: nine numbers for each triangle
    tri = new Map(),
    n = V(0, 0, 0),
    e = V(0, 0, 0);
  /** A flat face with the corners a, b, c2, d in order round it. It faces the way `to` points. */
  const face = (m, a, b, c2, d, to) => {
    n.subVectors(b, a).cross(e.subVectors(d, a));
    if (n.lengthSq() < 1e-9) n.subVectors(c2, b).cross(e.subVectors(d, b));
    const q = n.dot(to) < 0 ? [a, d, c2, b] : [a, b, c2, d],
      t = tri.get(m) || tri.set(m, []).get(m);
    for (const i of [0, 1, 2, 0, 2, 3]) t.push(q[i].x, q[i].y, q[i].z);
  };
  const up = V(0, 1, 0),
    down = V(0, -1, 0);
  // ---- which decks end at each corner, to make them meet without a gap. v points away from the corner
  const ends = new Map();
  for (const D of decks) {
    const p = D.p;
    for (const [q, o] of [
      [p[0], p[1]],
      [p.at(-1), p.at(-2)],
    ]) {
      const l = Math.hypot(o.x - q.x, o.z - q.z) || 1;
      (ends.get(q.id) || ends.set(q.id, []).get(q.id)).push({ D, v: [(o.x - q.x) / l, (o.z - q.z) / l] });
    }
  }
  for (const D of decks) {
    const p = D.p,
      r = D.r,
      hw = r.w / 2,
      // inner side of the barrier, in metres from the middle
      hi = hw - 0.3;
    // ---- the cut across the deck at each point: dx, dz the way it runs there, k widens it in a bend
    const cut = p.map((q, i) => {
      const dir = (a, b) => {
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        return [(b.x - a.x) / l, (b.z - a.z) / l];
      };
      let a = i ? dir(p[i - 1], q) : null,
        b = i < p.length - 1 ? dir(q, p[i + 1]) : null;
      // at an end, carry on into the one other deck that meets it here
      const E = ends.get(q.id);
      if ((!a || !b) && E.length == 2) {
        const o = E.find(x => x.D !== D);
        if (o && !a && -o.v[0] * b[0] - o.v[1] * b[1] > 0.3) a = [-o.v[0], -o.v[1]];
        if (o && !b && o.v[0] * a[0] + o.v[1] * a[1] > 0.3) b = o.v;
      }
      a ||= b;
      b ||= a;
      const l = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1,
        dx = (a[0] + b[0]) / l,
        dz = (a[1] + b[1]) / l;
      return { dx, dz, k: 1 / Math.max(0.6, dx * a[0] + dz * a[1]), bot: q.y < FILL ? -0.3 : q.y - 0.9 };
    });
    /** The point u metres left of the middle of the deck at its point i, at the height y. */
    const P = (i, u, y) => V(p[i].x + cut[i].dz * u * cut[i].k, y, p[i].z - cut[i].dx * u * cut[i].k);
    /** Does another deck, at about this height, cover the place u metres left of the middle between points i - 1 and i? */
    const shared = (i, u) => {
      const a = P(i - 1, u, 0),
        b = P(i, u, 0),
        y = (p[i - 1].y + p[i].y) / 2;
      for (const t of [0.5, 0.15, 0.85]) {
        const x = a.x + (b.x - a.x) * t,
          z = a.z + (b.z - a.z) * t;
        for (const s of M.fg.near(x, z, 1, []))
          if (
            s.r !== r &&
            Math.abs((s.ya + s.yb) / 2 - y) < 1.5 &&
            segDist(x, z, s.ax, s.az, s.bx, s.bz) < s.r.w / 2 - 0.45
          )
            return true;
      }
      return false;
    };
    // a steel handrail on the barrier, joints across the deck, bearings on the pillars
    const F = small(),
      rl = (L.railM ||= surf(
        new THREE.MeshStandardMaterial({ color: 0x7c878c, roughness: 0.45, metalness: 0.6 }),
        SF.metal,
        { a: 0.7 },
      )),
      jt = (L.jointM ||= surf(
        new THREE.MeshStandardMaterial({ color: 0x2a2c2e, roughness: 0.6, metalness: 0.4 }),
        SF.paint,
      ));
    // pier: metres since the last pillar. run: metres from the start of the deck
    let pier = 1e9,
      run = 0;
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1],
        b = p[i],
        ca = cut[i - 1],
        cb = cut[i],
        l = Math.hypot(b.x - a.x, b.z - a.z);
      if (l < 0.05) continue;
      // the first metres of a ramp are a kerb high: no barrier there, so that the street can join
      const low = Math.max(a.y, b.y) < 0.3;
      // ---- tarmac, the underside, and a dash of the centre line
      face(tar, P(i - 1, hw, a.y), P(i - 1, -hw, a.y), P(i, -hw, b.y), P(i, hw, b.y), up);
      if (ca.bot > -0.3 || cb.bot > -0.3)
        face(con, P(i - 1, hw, ca.bot), P(i - 1, -hw, ca.bot), P(i, -hw, cb.bot), P(i, hw, cb.bot), down);
      // the centre line: 5 m of paint in every 12 m, however long the pieces are
      if (r.w > 7 || !r.o) {
        const at = (t, u) =>
          P(i - 1, u, a.y + (b.y - a.y) * t + 0.015).lerp(P(i, u, b.y + (a.y - b.y) * (1 - t) + 0.015), t);
        for (let k = Math.floor(run / 12); k * 12 < run + l; k++) {
          const t0 = (Math.max(run, k * 12 + 1.5) - run) / l,
            t1 = (Math.min(run + l, k * 12 + 6.5) - run) / l;
          if (t1 - t0 > 0.02) face(white, at(t0, 0.07), at(t0, -0.07), at(t1, -0.07), at(t1, 0.07), up);
        }
      }
      run += l;
      for (const t of [-1, 1]) {
        // side: the way out from the middle of the deck on this side
        const side = V(cb.dz * t, 0, -cb.dx * t),
          bar = !low && !shared(i, t * hi),
          top = bar ? 0.85 : 0;
        // ---- the outside, in one piece from the foot or the underside to the top of the barrier
        face(
          con,
          P(i - 1, t * hw, ca.bot),
          P(i - 1, t * hw, a.y + top),
          P(i, t * hw, b.y + top),
          P(i, t * hw, cb.bot),
          side,
        );
        if (!bar) continue;
        {
          const um = t * (hw + hi) * 0.5,
            A = P(i - 1, um, a.y + top),
            B = P(i, um, b.y + top),
            d = Math.hypot(B.x - A.x, B.z - A.z),
            yaw = Math.atan2(A.z - B.z, B.x - A.x),
            n = Math.max(1, Math.round(d / 2.2));
          for (const h of [0.22, 0.42])
            F(
              rl,
              (A.x + B.x) / 2,
              (A.y + B.y) / 2 + h,
              (A.z + B.z) / 2,
              d + 0.05,
              0.06,
              0.06,
              yaw,
              Math.atan2(B.y - A.y, d),
            );
          for (let k = 0; k < n; k++) {
            const q = A.clone().lerp(B, (k + 0.5) / n);
            F(rl, q.x, q.y - 0.02, q.z, 0.07, 0.48, 0.07, yaw);
            F(rl, q.x, q.y - 0.02, q.z, 0.2, 0.04, 0.2, yaw);
          }
        }
        face(
          con,
          P(i - 1, t * hi, a.y),
          P(i - 1, t * hi, a.y + top),
          P(i, t * hi, b.y + top),
          P(i, t * hi, b.y),
          side.clone().negate(),
        );
        face(
          con,
          P(i - 1, t * hi, a.y + top),
          P(i - 1, t * hw, a.y + top),
          P(i, t * hw, b.y + top),
          P(i, t * hi, b.y + top),
          up,
        );
        // the barrier is solid for what is on the deck, and the foot of a ramp for everything
        const A = P(i - 1, t * hi, 0),
          B = P(i, t * hi, 0),
          w = M.wall(A.x, A.z, B.x, B.z);
        // it does not reach up to another deck that crosses above this one
        w.hi = Math.max(a.y, b.y) + 2.2;
        if (Math.min(a.y, b.y) >= FILL) w.lo = Math.min(a.y, b.y) - 1.3;
      }
      // ---- where the foot ends, nothing in the street may drive in under the ramp
      if (a.y < FILL != b.y < FILL) {
        const j = a.y < FILL ? i : i - 1,
          A = P(j, hw, 0),
          B = P(j, -hw, 0);
        M.wall(A.x, A.z, B.x, B.z).hi = p[j].y - 1.2;
      }
      // ---- pillars every 24 m or so: one under the middle, or a frame if a street runs below
      pier += l;
      if (pier < 24 || b.y < FILL + 0.4 || i == p.length - 1) continue;
      const q = nearRoad(b.x, b.z, 2, 12),
        on = q && q.d < q.r.w / 2 + 1.4,
        o = on ? q.r.w / 2 + 1 : 0,
        legs = on
          ? [
              [q.x + q.hz * o, q.z - q.hx * o],
              [q.x - q.hz * o, q.z + q.hx * o],
            ]
          : [[b.x, b.z]];
      // not in a street, and not through a lower deck
      if (
        legs.some(([x, z]) => {
          const s = nearRoad(x, z, 2, 12);
          return (on && s && s.d < s.r.w / 2 + 0.3) || deckAt(x, z, b.y - 2, 0);
        })
      )
        continue;
      pier = 0;
      const y = b.y - 0.9,
        yaw = Math.atan2(-cb.dz, cb.dx);
      F(jt, b.x, b.y - 0.015, b.z, 0.32, 0.03, r.w - 0.7, yaw);
      for (const u of [-0.3, -0.1, 0.1, 0.3]) {
        const q = P(i, u * r.w, 0);
        F(jt, q.x, y - 0.14, q.z, 0.7, 0.14, 0.5, yaw);
      }
      if (on) K.bar(con, V(legs[0][0], y - 0.55, legs[0][1]), V(legs[1][0], y - 0.55, legs[1][1]), 1.2, 1.1);
      else K.box(con, b.x, y - 1, b.z, 1.5, 1, r.w * 0.72, Math.atan2(-cb.dz, cb.dx));
      for (const [x, z] of legs) {
        const rad = on ? 0.55 : 0.8,
          h = on ? 0.45 : 0.7;
        K.cyl(con, x, -0.3, z, rad, rad, y - 0.5, 12);
        // collars, and a drain pipe with its clamps
        for (const h2 of [0.0, y - 1.35]) F(con, x, h2, z, rad * 2.15, 0.28, rad * 2.15, yaw);
        F(rl, x + rad * 0.95, 0.1, z, 0.13, y - 1, 0.13);
        for (let h2 = 0.8; h2 < y - 1; h2 += 1.6) F(jt, x + rad * 0.95, h2, z, 0.2, 0.07, 0.2);
        M.wall(x - h, z, x + h, z).hi = y;
        M.wall(x, z - h, x, z + h).hi = y;
      }
    }
    // ---- an end in the air that nothing else carries on from: close it
    for (const i of [0, p.length - 1])
      if (p[i].y > 0.5 && ends.get(p[i].id).length == 1) {
        const j = i ? i - 1 : 1;
        face(
          con,
          P(i, hw, cut[i].bot),
          P(i, hw, p[i].y),
          P(i, -hw, p[i].y),
          P(i, -hw, cut[i].bot),
          V(p[i].x - p[j].x, 0, p[i].z - p[j].z),
        );
      }
  }
  for (const [m, t] of tri) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(t, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((t.length / 3) * 2), 2));
    g.computeVertexNormals();
    K.add(m, g);
  }
  K.build(scene);
  flush(scene, 110);
}
/** Makes all landmarks. Call once, after loadMap() and before buildCity(). */
export function buildLandmarks(scene) {
  L.bulb = solid(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  L.flood = solid(new THREE.MeshBasicMaterial({ color: 0x8899a0, side: 2 }));
  L.glowIn = new THREE.MeshStandardMaterial({ color: 0x3a2412, emissive: 0xff9a3a, emissiveIntensity: 0 });
  howrah(scene);
  minar(scene);
  buildHistoric(scene);
  victoria(scene);
  setNight(() => U.night.value);
  eden(scene);
  princep(scene);
  setu(scene);
  towers(scene);
  pandal(scene);
  flush(scene);
  flyovers(scene);
}
/** Lamps and floodlights follow U.night. Call every frame. */
export function landLights(puja) {
  const n = U.night.value,
    // eslint-disable-next-line no-unused-vars -- not used, safe to remove
    t = U.time.value;
  L.bulb.color.setScalar(0.28 + n * 6);
  L.gates.material.color.setScalar(0.35 + n * 4);
  L.glowIn.emissiveIntensity = 0.4 + n * 3;
  L.cloth.emissiveIntensity = n * 0.3;
  L.pandalLight.intensity = 14 + n * 110;
  L.flood.color.setScalar(0.5 + n * 7);
  historicLights();
}
