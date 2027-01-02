// The shapes of the metro: viaducts, tunnels, stations, street entrances and coaches.
//
// Main exports: at (a point on a line), off, level, H, piece (builds 200 m of a line), entrances, coach, cab, leaf.
// metro.js decides what is needed when, runs the trains and lets you ride. This file only makes geometry.
//
// Everything is measured along a line of M.metro, in three numbers:
//   s  metres from the start of the line      a  metres to the left of its middle, seen along the line
//   h  metres above the top of the rails
// Trains keep left: those that go up the line run at a = +off(l, s), those that come back at -off(l, s).
// Coaches and entrances use the same numbers around their own middle, with s along x (Shape without a line).
import * as THREE from 'three';
import { M, nearRoad, onRoad, overDeck, segDist, inWater, hash } from './geo.js';
import { patch } from './city.js';
import { stone } from './landmarks.js';
import { cv, tex } from './textures.js';
import { S as SF, surf, uvMaps } from './surface.js';
import { mirrored } from './mirror.js';
/** Metres from the middle of a station to where its hall ends. */
export const H = l => l.cars * 10 + 10;
const cl = THREE.MathUtils.clamp,
  ease = THREE.MathUtils.smoothstep,
  P = {};
/** The point at s, a, h on line l: { x, y, z, tx, tz direction of the line, r height of the rails }. Reuses o. */
export function at(l, s, a = 0, h = 0, o = P) {
  const n = l.y.length - 1,
    i = cl(Math.floor(s / 10), 0, n - 1),
    // f below 0 or above 1 goes straight on past the ends
    f = s / 10 - i,
    g = cl(f, 0, 1),
    p = l.xz;
  if (!l.t) tangents(l);
  let tx = l.t[i * 2] * (1 - g) + l.t[i * 2 + 2] * g,
    tz = l.t[i * 2 + 1] * (1 - g) + l.t[i * 2 + 3] * g;
  const k = Math.hypot(tx, tz) || 1;
  tx /= k;
  tz /= k;
  o.r = l.y[i] + (l.y[i + 1] - l.y[i]) * g;
  o.x = p[i * 2] + (p[i * 2 + 2] - p[i * 2]) * f + tz * a;
  o.z = p[i * 2 + 1] + (p[i * 2 + 3] - p[i * 2 + 1]) * f - tx * a;
  o.y = o.r + h;
  o.tx = tx;
  o.tz = tz;
  return o;
}
/** The direction of the line at each of its points. */
function tangents(l) {
  const n = l.y.length,
    p = l.xz;
  l.t = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1),
      b = Math.min(n - 1, i + 1),
      dx = p[b * 2] - p[a * 2],
      dz = p[b * 2 + 1] - p[a * 2 + 1],
      k = Math.hypot(dx, dz) || 1;
    l.t[i * 2] = dx / k;
    l.t[i * 2 + 1] = dz / k;
  }
}
/** Height of the rails above the street at s. Below 1 m the line runs in a closed box. */
export const level = (l, s) => at(l, s).r;
/** Metres from the middle of the line to each track. They part at stations to make room for the platform. */
export function off(l, s) {
  let w = 0;
  for (const p of l.pads) w = Math.max(w, 1 - ease(Math.abs(s - p), H(l) + 6, H(l) + 66));
  return 2.2 + 3.8 * w;
}
/** The station whose hall s lies in, or undefined. */
const hall = (l, s) => l.st.find(q => Math.abs(s - q.s) <= H(l));
// ---- materials
/** How strongly things shine by themselves: more at night, see light() in metro.js. */
export const shine = { value: 1 };
/** Standard material that takes colour and its own light (attribute glow) from the corners of the shape. */
const lit = o =>
  patch(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, ...o }),
    s => {
      s.uniforms.shine = shine;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float glow;varying float vGlow;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow=glow;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vGlow;uniform float shine;')
        .replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=diffuseColor.rgb*vGlow*shine;',
        );
    },
    'metro-lit',
  );
/** The same with picture t laid on, and the relief and gloss that go with it. o: see uvMaps(). */
const pic = (t, o) => lit({ map: t, ...uvMaps(t.image, o) });
/** The names of all stations on one picture. cell(name) gives the corner of its field. */
const CW = 512,
  CH = 102,
  cells = new Map();
function nameplates() {
  const [c, g] = cv(2048, 2048),
    all = [...new Map(M.metro.flatMap(l => l.st.map(s => [s.n, s]))).values()];
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const text = (t, f, x, y) => {
    g.font = f;
    g.fillText(t, x, y, CW - 40);
  };
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 2048, 2048);
  [{ n: 'Way out', bn: 'বাহির' }, { n: 'M', bn: '' }, ...all].forEach((s, i) => {
    const x = (i % 4) * CW,
      y = Math.floor(i / 4) * CH;
    cells.set(s.n, [x, y]);
    if (i < 2) {
      g.fillStyle = i ? '#1749b5' : '#0b7a43';
      g.fillRect(x, y, CW, CH);
      g.fillStyle = '#fff';
      if (i) text('M', '700 104px "Baloo Da 2"', x + CW / 2, y + CH / 2 + 8);
      else text(s.bn + '  ' + s.n, '700 50px "Baloo Da 2"', x + CW / 2, y + CH / 2 + 4);
      return;
    }
    g.fillStyle = '#fbfaf5';
    g.fillRect(x, y, CW, CH);
    g.fillStyle = '#17305f';
    text(s.bn || s.n, '700 46px "Baloo Da 2"', x + CW / 2, y + 32);
    text(s.n, '600 32px "Hind Siliguri"', x + CW / 2, y + 76);
  });
  return tex(c, { clamp: true });
}
/** Wall tiles for underground stations, 4 m wide and 4 m high, with a painted band as on a festival floor. */
function wallTex() {
  const [c, g] = cv(512);
  g.fillStyle = '#f3efe4';
  g.fillRect(0, 0, 512, 512);
  g.strokeStyle = 'rgba(90,80,60,.28)';
  g.lineWidth = 2;
  for (let i = 0; i <= 8; i++) {
    g.strokeRect(-9, i * 64, 600, 64);
    for (let k = 0; k < 4; k++) g.strokeRect(k * 128 + (i % 2) * 64, i * 64, 128, 64);
  }
  g.fillStyle = '#8d8d8d';
  g.fillRect(0, 262, 512, 116);
  g.strokeStyle = g.fillStyle = '#fffdf4';
  g.lineWidth = 5;
  for (let k = 0; k < 4; k++) {
    const x = 64 + k * 128;
    for (let p = 0; p < 8; p++) {
      g.beginPath();
      g.ellipse(
        x + Math.cos((p * Math.PI) / 4) * 24,
        320 + Math.sin((p * Math.PI) / 4) * 24,
        15,
        6,
        (p * Math.PI) / 4,
        0,
        7,
      );
      g.fill();
    }
    g.beginPath();
    g.arc(x, 320, 47, 0, 7);
    g.stroke();
    g.beginPath();
    g.arc(x + 64, 320, 8, 0, 7);
    g.fill();
  }
  g.fillRect(0, 268, 512, 5);
  g.fillRect(0, 367, 512, 5);
  return tex(c);
}
/** Platform floor, 2 m by 2 m: four slabs of speckled stone. */
function floorTex() {
  const [c, g] = cv(256);
  g.fillStyle = '#cfcac0';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = ['#a9a297', '#e6e1d6', '#8e877c'][i % 3];
    g.fillRect(hash(i, 1) * 256, hash(i, 2) * 256, 2, 2);
  }
  g.strokeStyle = '#8b8579';
  g.lineWidth = 2;
  for (const x of [0, 128]) for (const y of [0, 128]) g.strokeRect(x, y, 128, 128);
  return tex(c);
}
/** Tunnel lining, 3 m by 3 m: concrete rings with cables. */
function tunTex() {
  const [c, g] = cv(256);
  g.fillStyle = '#a8a49a';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 700; i++) {
    g.fillStyle = `rgba(${i % 2 ? '40,38,34' : '225,220,205'},.09)`;
    g.fillRect(hash(i, 3) * 256, hash(i, 4) * 256, 4 + hash(i, 5) * 20, 30 * hash(i, 6));
  }
  g.fillStyle = '#4d4a44';
  for (const x of [0, 128]) g.fillRect(x, 0, 5, 256);
  g.fillStyle = '#2b2b2d';
  for (const y of [70, 80, 92]) g.fillRect(0, y, 256, 4);
  return tex(c);
}
let MT;
/** All materials of the metro. Made on first use. */
export const mats = () =>
  (MT ||= {
    con: stone(0xbdb8ac, { g: 0.6, s: SF.concrete }),
    lit: surf(lit({}), SF.coat, { own: 1 }),
    two: surf(lit({ side: THREE.DoubleSide, roughness: 0.5 }), SF.coat, { own: 1 }),
    metal: surf(lit({ roughness: 0.32, metalness: 0.55 }), SF.metal, { own: 1, a: 0.7 }),
    wall: pic(wallTex(), { r: [0.75, 0.16] }),
    floor: mirrored(surf(pic(floorTex(), { n: 0.5, r: [0.6, 0.3] }), SF.terrazzo, { n: 0.6 }), {
      f0: 0.12,
      bend: 0.03,
    }),
    tun: surf(pic(tunTex(), { r: [0.8, 0.95] }), SF.concrete),
    sign: pic(nameplates(), { clamp: 1, n: 0.3, r: [0.3, 0.5] }),
    glass: lit({
      transparent: true,
      opacity: 0.2,
      roughness: 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  });
const colours = new Map(),
  rgb = c => colours.get(c) || colours.set(c, new THREE.Color(c)).get(c);
/** Collects boxes and boards that follow a line, sorted by material. */
class Shape {
  /** l: a line, or nothing for things that are built around 0, 0. */
  constructor(l) {
    this.l = l;
    this.m = new Map();
  }
  /** World position [x, y, z] of s, a, h. */
  p(s, a, h) {
    if (!this.l) return [s, h, -a];
    const q = at(this.l, s, a, h);
    return [q.x, q.y, q.z];
  }
  /** Direction [x, y, z] of ds along the line, da to the left and dh up, at s. */
  d(s, ds, da, dh) {
    if (!this.l) return [ds, dh, -da];
    const q = at(this.l, s);
    return [q.tx * ds + q.tz * da, dh, q.tz * ds - q.tx * da];
  }
  /** Four corners in order round the edge, n: which way it faces, uv: eight numbers, g: how much it glows. */
  quad(m, A, B, C, D, n, col, g = 0, uv = [0, 0, 1, 0, 1, 1, 0, 1]) {
    const o = this.m.get(m) || this.m.set(m, { pos: [], nor: [], color: [], glow: [], uv: [], i: [] }).get(m),
      k = o.pos.length / 3,
      c = rgb(col),
      u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]],
      v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]],
      t =
        (u[1] * v[2] - u[2] * v[1]) * n[0] +
        (u[2] * v[0] - u[0] * v[2]) * n[1] +
        (u[0] * v[1] - u[1] * v[0]) * n[2];
    for (const q of [A, B, C, D]) {
      o.pos.push(...q);
      o.nor.push(...n);
      o.color.push(c.r, c.g, c.b);
      o.glow.push(g);
    }
    o.uv.push(...uv);
    // the corners must run anticlockwise as seen from the front
    t > 0 ? o.i.push(k, k + 1, k + 2, k, k + 2, k + 3) : o.i.push(k, k + 2, k + 1, k, k + 3, k + 2);
  }
  /**
   * A box from s0 to s1, a0 to a1 and h0 to h1. a0, a1 and h0 may be functions of s.
   * o: { g glow, gi glow of the sides that face the middle, inv true for a room seen from inside,
   *      ci colour of those sides, no letters of faces to leave out: t top, b bottom, l left, r right, e ends, u metres that the picture covers }
   */
  box(m, s0, s1, a0, a1, h0, h1, col, o = {}) {
    const f = v => (typeof v == 'function' ? v : () => v),
      [A0, A1, H0, H1] = [a0, a1, h0, h1].map(f),
      n = this.l ? Math.max(1, Math.ceil((s1 - s0) / 10 - 0.01)) : 1,
      no = o.no || '',
      I = o.inv ? -1 : 1,
      g = o.g || 0,
      gi = o.gi ?? g,
      ci = o.ci || col,
      U = o.u || 2;
    for (let i = 0; i < n; i++) {
      const s = s0 + ((s1 - s0) * i) / n,
        e = s0 + ((s1 - s0) * (i + 1)) / n,
        c = [s, e].map(q => [
          this.p(q, A0(q), H0(q)),
          this.p(q, A1(q), H0(q)),
          this.p(q, A1(q), H1(q)),
          this.p(q, A0(q), H1(q)),
        ]),
        [a, b] = c,
        u0 = s / U,
        u1 = e / U,
        wide = [A0(s) / U, A1(s) / U],
        tall = [H0(s) / U, H1(s) / U],
        side = (k, j, w, nn, gg, cc = col) =>
          this.quad(m, a[k], b[k], b[j], a[j], nn, cc, gg, [u0, w[0], u1, w[0], u1, w[1], u0, w[1]]),
        mid = (A0(s) + A1(s)) / 2;
      if (!no.includes('t')) side(3, 2, wide, [0, I, 0], g);
      if (!no.includes('b')) side(0, 1, wide, [0, -I, 0], o.gb ?? g);
      if (!no.includes('l')) side(1, 2, tall, this.d(s, 0, I, 0), ...(mid < 0 ? [gi, ci] : [g]));
      if (!no.includes('r')) side(0, 3, tall, this.d(s, 0, -I, 0), ...(mid > 0 ? [gi, ci] : [g]));
      if (!no.includes('e'))
        for (const [k, q, z] of [
          [i == 0, a, -I],
          [i == n - 1, b, I],
        ])
          if (k)
            this.quad(m, ...q, this.d(z < 0 ? s : e, z, 0, 0), col, g, [
              wide[0],
              tall[0],
              wide[1],
              tall[0],
              wide[1],
              tall[1],
              wide[0],
              tall[1],
            ]);
    }
  }
  /** A board with the station name n: w by hh metres, its middle at s, a, h, facing [ds, da]. */
  board(n, s, a, h, w, hh, [ds, da], g = 0) {
    const c = cells.get(n) || cells.get('M'),
      N = this.d(s, ds, da, 0),
      p = this.p(s, a, h),
      // to the right as seen by the reader
      r = [(N[2] * w) / 2, 0, (-N[0] * w) / 2],
      k = [c[0] / 2048, 1 - (c[1] + CH) / 2048, (c[0] + CW) / 2048, 1 - c[1] / 2048],
      q = (x, y) => [p[0] + r[0] * x, p[1] + (y * hh) / 2, p[2] + r[2] * x];
    this.quad('sign', q(-1, -1), q(1, -1), q(1, 1), q(-1, 1), N, '#ffffff', g, [
      k[0],
      k[1],
      k[2],
      k[1],
      k[2],
      k[3],
      k[0],
      k[3],
    ]);
  }
  /** An upright beam in the world from ax, az to bx, bz, w wide, y0 to y1 high. */
  beam(m, ax, az, bx, bz, w, y0, y1, col) {
    const l = Math.hypot(bx - ax, bz - az) || 1,
      dx = (bx - ax) / l,
      dz = (bz - az) / l,
      nx = (dz * w) / 2,
      nz = (-dx * w) / 2,
      c = (k, y) =>
        [
          [ax + nx, y, az + nz],
          [bx + nx, y, bz + nz],
          [bx - nx, y, bz - nz],
          [ax - nx, y, az - nz],
        ][k];
    this.quad(m, c(0, y0), c(1, y0), c(1, y1), c(0, y1), [nx, 0, nz], col);
    this.quad(m, c(3, y0), c(2, y0), c(2, y1), c(3, y1), [-nx, 0, -nz], col);
    this.quad(m, c(1, y0), c(2, y0), c(2, y1), c(1, y1), [dx, 0, dz], col);
    this.quad(m, c(0, y0), c(3, y0), c(3, y1), c(0, y1), [-dx, 0, -dz], col);
    this.quad(m, c(0, y0), c(1, y0), c(2, y0), c(3, y0), [0, -1, 0], col);
    this.quad(m, c(0, y1), c(1, y1), c(2, y1), c(3, y1), [0, 1, 0], col);
  }
  /** A round pillar in the world. */
  pillar(m, x, z, r, y0, y1, col) {
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6,
        b = a + Math.PI / 6,
        [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
      this.quad(
        m,
        [x + ca * r, y0, z + sa * r],
        [x + cb * r, y0, z + sb * r],
        [x + cb * r, y1, z + sb * r],
        [x + ca * r, y1, z + sa * r],
        [Math.cos(a + 0.26), 0, Math.sin(a + 0.26)],
        col,
      );
    }
  }
  /** The finished shapes as [name of the material, geometry]. */
  geos() {
    return [...this.m].map(([m, o]) => {
      const g = new THREE.BufferGeometry(),
        set = (n, a, k) => g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(a), k));
      set('position', o.pos, 3);
      // the sides of a curve lean a little, so make every normal one metre long again
      set('normal', o.nor, 3);
      g.normalizeNormals();
      set('color', o.color, 3);
      set('glow', o.glow, 1);
      set('uv', o.uv, 2);
      g.setIndex(o.i);
      return [m, g];
    });
  }
}
// tints for the painted bands of underground stations
const TINT = ['#f3e3c4', '#d9e6ee', '#f0d3c6', '#d8e8cf', '#efdcea', '#f4ecb9'];
/**
 * Builds the piece of line l from s0 to s1, at most 200 m. Returns a group.
 * Layer 0 is the open air, layer 1 is what you see while you are under the ground (see metro.js).
 */
export function piece(l, s0, s1) {
  const S = new Shape(l),
    W = s => off(l, s) + 2.3,
    neg = f => s => -f(s);
  let deep = true,
    low = false;
  for (let s = s0; s < s1; s += 10) {
    const e = Math.min(s1, s + 10),
      m = (s + e) / 2,
      y = level(l, m),
      q = hall(l, m),
      i = Math.round(s / 10);
    if (y > -8) deep = false;
    if (y < 6) low = true;
    const open = y >= 1;
    // where a line is not finished, nothing has been dug yet
    if (!l.open && y < 4.6) continue;
    // ---- the two tracks: a slab, two rails and the covered power rail
    for (const k of [-1, 1]) {
      const T = d => z => off(l, z) * k + d,
        dim = open ? '#8f8b82' : '#5d5a54';
      S.box('lit', s, e, T(-1.25), T(1.25), -0.36, -0.2, dim, { no: 'be' });
      for (const r of [-0.838, 0.838])
        S.box('metal', s, e, T(r - 0.04), T(r + 0.04), -0.2, 0, '#8b8076', { no: 'be' });
      S.box('lit', s, e, T(k * 1.62 - 0.1), T(k * 1.62 + 0.1), -0.2, 0.12, '#c9a63a', { no: 'be' });
    }
    if (open) {
      viaduct(S, l, s, e, m, y, i, W, neg);
    } else {
      // ---- a closed box: tunnel, or the hall of a station
      const f = q ? 0.42 : 0.1,
        o = at(l, m),
        // blue light where the river flows overhead, as in the real tunnel
        wet = !q && y < -9 && inWater(o.x, o.z),
        col = q ? TINT[Math.floor(hash(q.s, 4) * 6)] : wet ? '#3d6fd0' : '#4c4a47';
      S.box(q ? 'wall' : 'tun', s, e, neg(W), W, -0.36, 5, col, {
        inv: true,
        no: 'tbe',
        u: q ? 4 : 3,
        g: f,
      });
      S.box('lit', s, e, neg(W), W, -0.36, 5, q ? '#d9d6cd' : '#34322f', {
        inv: true,
        no: 'lre',
        g: f * 0.8,
      });
      if (!q) {
        // a row of pillars between the tracks, and a lamp on each wall every 20 m, blue below the river
        if (off(l, m) < 3.4) S.box('tun', s + 1, s + 1.5, -0.2, 0.2, -0.36, 5, '#6b6862', { no: 'tb', u: 3 });
        if (i % 2 == 0) {
          for (const k of [-1, 1])
            S.box(
              'lit',
              m - 0.7,
              m + 0.7,
              z => k * (W(z) - 0.06),
              z => k * W(z),
              2.5,
              2.75,
              wet ? '#2f7dff' : '#ffe9bd',
              { g: wet ? 9 : 5 },
            );
          if (wet) S.box('lit', s, e + 10, z => W(z) - 0.05, W, 2.15, 2.3, '#1f6dff', { g: 5, no: 'e' });
        }
      }
      // ---- where the box comes out of the ground: walls and roof on the outside
      if (y > -5.2) {
        const out = -y - 0.4;
        for (const k of [-1, 1]) {
          const a = z => k * W(z),
            b = z => k * (W(z) + 0.45);
          S.box('con', s, e, k > 0 ? a : b, k > 0 ? b : a, Math.min(out, 5), 5.5, '#fff', {
            no: k > 0 ? 'r' : 'l',
          });
        }
        S.box(
          'con',
          s,
          e,
          z => -W(z) - 0.6,
          z => W(z) + 0.6,
          5.05,
          5.6,
          '#fff',
          { no: 'b' },
        );
      }
    }
  }
  for (const q of l.st) {
    if (q.s + H(l) < s0 || q.s - H(l) > s1) continue;
    station(S, l, q, Math.max(s0, q.s - H(l)), Math.min(s1, q.s + H(l)), W, neg);
  }
  const G = new THREE.Group(),
    t = mats();
  for (const [m, g] of S.geos()) {
    const e = new THREE.Mesh(g, t[m]);
    e.castShadow = !deep && m != 'glass' && m != 'sign';
    e.receiveShadow = !deep;
    if (deep) e.layers.set(1);
    else if (low) e.layers.enable(1);
    G.add(e);
  }
  return G;
}
/** Deck, side walls and piers of 10 m of viaduct. y: height of the rails. i: number of the piece. */
function viaduct(S, l, s, e, m, y, i, W, neg) {
  S.box('con', s, e, neg(W), W, -1.05, -0.36, '#fff', { no: 'e' });
  for (const k of [-1, 1]) {
    const a = z => k * W(z),
      b = z => k * (W(z) - 0.22);
    S.box('con', s, e, k > 0 ? b : a, k > 0 ? a : b, -0.36, 0.95, '#fff', { no: 'be' });
    // a band in the colour of the line
    S.box(
      'lit',
      s,
      e,
      z => k * W(z) + (k > 0 ? 0 : -0.03),
      z => k * W(z) + (k > 0 ? 0.03 : 0),
      0.45,
      0.75,
      l.open ? l.col : '#a9a397',
      { no: 'e' },
    );
  }
  if (y < 4.6) {
    // too low to pass below: solid down to the ground
    S.box('con', s, e, neg(W), W, -y - 0.4, -1.05, '#fff', { no: 'tb' });
    return;
  }
  const g = z => Math.min(off(l, z) + 0.7, 4.6);
  S.box('con', s, e, neg(g), g, -2.4, -1.05, '#fff', { no: 'te' });
  if (i % 3) return;
  // ---- a pier every 30 m, or a frame across the road below
  const top = y - 2.4,
    f = feet(l, m);
  if (f.length == 1) {
    S.pillar('con', ...f[0], 0, top - 1.2, '#fff');
    S.box(
      'con',
      m - 1,
      m + 1,
      z => -g(z) * 0.9,
      z => g(z) * 0.9,
      -3.7,
      -2.4,
      '#fff',
    );
  } else if (f.length) {
    for (const q of f) S.pillar('con', ...q, 0, top - 1, '#fff');
    S.beam('con', f[0][0], f[0][1], f[1][0], f[1][1], 1.7, top - 1.3, top, '#fff');
  }
}
/**
 * The feet of the pier at s, each [x, z, radius]: one, or two beside a road or the ramp of a flyover, or none if
 * there is no room.
 */
function feet(l, s) {
  const { x, z } = at(l, s),
    free = (q, m) => !onRoad(q[0], q[1], null, m) && !overDeck(q[0], q[1], m),
    // two legs, one on each side of a road w wide that passes px, pz in the direction hx, hz
    pair = (px, pz, hx, hz, w) => {
      const o = w / 2 + 1.3,
        legs = [-1, 1].map(k => [px + hz * o * k, pz - hx * o * k, 0.75]);
      return legs.every(q => free(q, 0.8)) && legs;
    };
  if (free([x, z], 1.2)) return [[x, z, 0.95]];
  if (onRoad(x, z, null, 1.2)) {
    const r = nearRoad(x, z, 5, 16);
    return pair(r.x, r.z, r.hx, r.hz, r.r.w) || [];
  }
  // ---- only a flyover is in the way: stand astride the nearest piece of it
  let d = null,
    bd = 1e9;
  for (const e of M.fg.near(x, z, 3, [])) {
    const q = segDist(x, z, e.ax, e.az, e.bx, e.bz) - e.r.w / 2;
    if (q < bd) [bd, d] = [q, e];
  }
  const hx = (d.bx - d.ax) / d.l,
    hz = (d.bz - d.az) / d.l,
    t = (x - d.ax) * hx + (z - d.az) * hz;
  return pair(d.ax + hx * t, d.az + hz * t, hx, hz, d.r.w) || [];
}
/** The feet of all piers of line l, as in feet(). */
export function piers(l) {
  const out = [];
  for (let s = 5; s < (l.y.length - 1) * 10; s += 30) if (level(l, s) >= 4.6) out.push(...feet(l, s));
  return out;
}
/** Platform, pillars, signs, stairs and roof of station q, as far as they lie between s0 and s1. */
function station(S, l, q, s0, s1, W, neg) {
  const h = H(l),
    under = level(l, q.s) < 1,
    g = under ? 0.4 : l.open ? 0.12 : 0,
    // x is one place in the station. The piece next to this one builds what lies beyond
    mine = x => x >= s0 && x < s1,
    p0 = Math.max(s0, q.s - h + 3),
    p1 = Math.min(s1, q.s + h - 3);
  // ---- the platform between the tracks, with a yellow strip to feel with your feet
  if (p1 > p0) {
    S.box('floor', p0, p1, -4.35, 4.35, -0.36, 1.1, '#ffffff', { no: 'be', g });
    for (const k of [-1, 1]) {
      const strip = (a, b, c) =>
        S.box('lit', p0, p1, Math.min(k * a, k * b), Math.max(k * a, k * b), 1.1, 1.112, c, {
          no: 'be',
          g: g * 1.2,
        });
      strip(3.45, 3.8, '#e9b413');
      strip(4.2, 4.35, '#ffffff');
    }
  }
  const top = under ? 5 : 5.9;
  for (let x = q.s - h + 26; x <= q.s + h - 25; x += 12) {
    if (!mine(x)) continue;
    const w = under ? 0.42 : 0.24;
    S.box(under ? 'wall' : 'metal', x - w, x + w, -w, w, 1.1, top, under ? '#ffffff' : '#c6cacb', {
      no: 'tb',
      g: g * 0.8,
      u: 4,
    });
    // names on both sides of a pillar, and a bench round its foot
    for (const k of [-1, 1]) S.board(q.n, x + k * (w + 0.02), 0, 3.35, 2.5, 0.5, [k, 0], under ? 0.12 : 0.05);
    if (Math.round((x - q.s + h - 26) / 12) % 2 == 0) {
      S.box('lit', x - 1.5, x + 1.5, -0.75, 0.75, 1.48, 1.56, '#7a4b2a', { g });
      // legs, gaps between the boards, armrests
      for (const e of [-1.35, 1.35])
        for (const k of [-1, 1]) {
          S.box('metal', x + e - 0.03, x + e + 0.03, k * 0.62 - 0.03, k * 0.62 + 0.03, 1.1, 1.48, '#6d7376', {
            no: 'tb',
            g,
          });
          S.box('metal', x + e - 0.02, x + e + 0.02, k * 0.62 - 0.13, k * 0.62 + 0.13, 1.76, 1.8, '#9ba1a4', {
            g,
          });
          S.box(
            'metal',
            x + e - 0.02,
            x + e + 0.02,
            k * 0.74 - 0.02,
            k * 0.74 + 0.02,
            1.56,
            1.76,
            '#9ba1a4',
            { no: 'tb', g },
          );
        }
      for (const a of [-0.6, -0.45, 0.45, 0.6])
        S.box('lit', x - 1.5, x + 1.5, a - 0.008, a + 0.008, 1.56, 1.563, '#2b190e', { no: 'b', g });
    } else {
      // two bins, a fire extinguisher and a box with a hose at the pillar
      for (const k of [-1, 1]) {
        S.box(
          'lit',
          x + k * 0.95 - 0.2,
          x + k * 0.95 + 0.2,
          -0.2,
          0.2,
          1.1,
          1.85,
          k > 0 ? '#1f6b3b' : '#23548f',
          { g },
        );
        S.box('lit', x + k * 0.95 - 0.22, x + k * 0.95 + 0.22, -0.22, 0.22, 1.85, 1.92, '#22282b', { g });
        S.box('lit', x + k * 0.95 - 0.13, x + k * 0.95 + 0.13, -0.225, 0.225, 1.72, 1.79, '#0e1112', { g });
      }
      S.box('lit', x - 0.08, x + 0.08, w, w + 0.17, 1.6, 2.1, '#b81f1a', { g });
      S.box('lit', x - 0.03, x + 0.03, w + 0.05, w + 0.12, 2.1, 2.2, '#15181a', { g });
      S.box('lit', x - 0.3, x + 0.3, -w - 0.14, -w, 1.5, 2.3, '#b81f1a', { g });
      S.box('lit', x - 0.22, x + 0.22, -w - 0.15, -w - 0.14, 1.6, 2.2, '#e9ecee', { g });
    }
    // skirting and head of the pillar, frames of the lights with the rods that hold them, a clock, a loudspeaker
    S.box('lit', x - w - 0.04, x + w + 0.04, -w - 0.04, w + 0.04, 1.1, 1.28, '#4a4f52', { no: 'b', g });
    S.box('lit', x - w - 0.08, x + w + 0.08, -w - 0.08, w + 0.08, top - 0.5, top - 0.38, '#d9dcdd', { g });
    for (const k of [-1, 1]) {
      for (const e of [-0.13, 0.13])
        S.box(
          'metal',
          x - 5.05,
          x + 5.05,
          k * 2.4 + e - 0.02,
          k * 2.4 + e + 0.02,
          top - 0.22,
          top - 0.08,
          '#8b9194',
          { g },
        );
      for (const e of [-4, 0, 4])
        S.box(
          'metal',
          x + e - 0.015,
          x + e + 0.015,
          k * 2.4 - 0.015,
          k * 2.4 + 0.015,
          top - 0.1,
          top + (under ? 0.1 : 0.35),
          '#8b9194',
          { no: 'tb', g },
        );
      S.box('lit', x + 3.4, x + 3.6, k * 1.4 - 0.16, k * 1.4 + 0.16, top - 0.42, top - 0.12, '#d2d6d7', {
        g,
      });
      S.box(
        'metal',
        x + 3.49,
        x + 3.51,
        k * 1.4 - 0.01,
        k * 1.4 + 0.01,
        top - 0.12,
        top + (under ? 0.1 : 0.4),
        '#8b9194',
        { no: 'tb', g },
      );
    }
    for (const k of [-1, 1])
      S.box('lit', x - 5, x + 5, k * 2.4 - 0.09, k * 2.4 + 0.09, top - 0.2, top - 0.1, '#fff6e2', {
        g: under ? 5 : 0.1,
      });
  }
  // ---- names on the walls behind the tracks
  for (let x = q.s - h + 20; x <= q.s + h - 19; x += 24)
    if (mine(x))
      for (const k of [-1, 1]) {
        const a = k * (W(x) - 0.04);
        S.board(q.n, x, a, under ? 3.55 : 2, 5, 1, [0, -k], under ? 0.14 : 0.05);
        // its frame
        const y = under ? 3.55 : 2,
          fr = (x0, x1, h0, h1) => S.box('metal', x0, x1, a - 0.05, a + 0.05, h0, h1, '#c3c7c9', { g });
        fr(x - 2.58, x + 2.58, y + 0.5, y + 0.58);
        fr(x - 2.58, x + 2.58, y - 0.58, y - 0.5);
        fr(x - 2.58, x - 2.5, y - 0.5, y + 0.5);
        fr(x + 2.5, x + 2.58, y - 0.5, y + 0.5);
      }
  // ---- the way out at both ends
  for (const k of [-1, 1]) {
    const x = q.s + k * (h - 10);
    if (!mine(x)) continue;
    if (under)
      // steps up into the light
      for (let n = 0; n < 12; n++) {
        const u = x + k * (n * 0.5 - 4);
        S.box('lit', u - 0.25, u + 0.25, -1.7, 1.7, 1.1, 1.3 + n * 0.32, n % 2 ? '#b9b4a8' : '#a39e92', {
          g: 0.35 + n * 0.05,
        });
      }
    else {
      S.box('lit', x - 4, x + 4, -1.8, 1.8, 1.1, 4.2, '#d8d4ca', { g });
      S.box('lit', x - k * 4.02 - 0.02, x - k * 4.02 + 0.02, -1.1, 1.1, 1.1, 3.4, '#14161a');
    }
    for (const a of [-1.85, 1.85]) {
      S.box('metal', x - 4.2, x + 3, a - 0.03, a + 0.03, 2, 2.08, '#d5d8d9', { g });
      S.box('metal', x - 4.2, x + 3, a - 0.02, a + 0.02, 1.55, 1.6, '#d5d8d9', { g });
      for (let i = 0; i <= 6; i++)
        S.box(
          'metal',
          x - 4.2 + i * 1.2 - 0.025,
          x - 4.2 + i * 1.2 + 0.025,
          a - 0.025,
          a + 0.025,
          1.1,
          2,
          '#d5d8d9',
          { no: 'tb', g },
        );
    }
    S.box('lit', x - k * 4.4 - 0.05, x - k * 4.4 + 0.05, -1.3, 1.3, 3.75, 4.35, '#0b5a33');
    S.board('Way out', x - k * 4.48, 0, 4.05, 2.5, 0.5, [-k, 0], 1.6);
  }
  if (under) return;
  // ---- a curved roof over tracks and platform, open at the sides
  const R = z => W(z) + 1.2,
    hue = l.open ? '#e8ebec' : '#b4b0a6';
  if (p1 > p0)
    for (let i = 0; i < 8; i++) {
      const u = -1 + i / 4,
        v = u + 0.25,
        y = t => 7.7 - 2 * t * t,
        n = Math.max(1, Math.ceil((p1 - p0) / 10));
      for (let j = 0; j < n; j++) {
        const a = p0 + ((p1 - p0) * j) / n,
          b = p0 + ((p1 - p0) * (j + 1)) / n,
          N = S.d(a, 0, (u + v) * 0.25, 1);
        S.quad(
          'two',
          S.p(a, u * R(a), y(u)),
          S.p(b, u * R(b), y(u)),
          S.p(b, v * R(b), y(v)),
          S.p(a, v * R(a), y(v)),
          N,
          // see-through panels would cost too much, so two pale strips let the roof look lighter
          i == 2 || i == 5 ? '#f7f3da' : i == 0 || i == 7 ? (l.open ? l.col : hue) : hue,
          l.open && (i == 2 || i == 5) ? 0.5 : 0.06,
        );
      }
    }
  for (let x = q.s - h + 26; x <= q.s + h - 25; x += 12)
    if (mine(x)) {
      // struts from the pillars, and posts at the sides
      S.box('metal', x - 0.12, x + 0.12, -R(x) + 0.3, R(x) - 0.3, 5.55, 5.75, '#aeb3b5');
      for (const k of [-1, 1])
        S.box('metal', x - 0.12, x + 0.12, k * W(x) - 0.14, k * W(x) + 0.14, 0.9, 5.8 + 0.1, '#aeb3b5', {
          no: 'tb',
        });
    }
  // ---- the ticket hall hangs below the tracks
  const c0 = Math.max(s0, q.s - 32),
    c1 = Math.min(s1, q.s + 32);
  if (c1 <= c0) return;
  const w = z => W(z) - 0.8;
  S.box('con', c0, c1, neg(w), w, -5.3, -2.4, '#fff', { no: 't' });
  for (const k of [-1, 1]) {
    const a = z => k * w(z);
    S.box(
      'lit',
      c0 + 0.5,
      c1 - 0.5,
      z => a(z) - 0.03,
      z => a(z) + 0.03,
      -4.3,
      -3,
      '#33424d',
      {
        g: l.open ? 0.5 : 0,
      },
    );
    for (let x = q.s - 28; x <= q.s + 28; x += 4)
      if (x > c0 && x < c1)
        S.box(
          'lit',
          x - 0.08,
          x + 0.08,
          z => a(z) - 0.06,
          z => a(z) + 0.06,
          -4.3,
          -3,
          '#d8d4ca',
        );
    if (mine(q.s)) S.board(q.n, q.s, k * (w(q.s) + 0.12), -3.65, 11, 1.9, [0, k], l.open ? 0.12 : 0.02);
  }
}
/**
 * The street entrances of all lines that are open, as one group. Each is a stair with a glass roof, 6.4 m long,
 * open at the front, and a blue sign with an M.
 */
export function entrances(lines) {
  const S = new Shape(),
    G = new THREE.Group(),
    all = lines.flatMap(l => l.ent.map(e => [l, e]));
  for (const k of [-1, 1]) {
    S.box('lit', -3.2, 3.2, k * 1.32 - 0.1, k * 1.32 + 0.1, 0, 1, '#b8b1a4');
    S.box('glass', -3.1, 3.1, k * 1.32 - 0.01, k * 1.32 + 0.01, 1, 2.6, '#9fc4cf');
    for (const x of [-3.1, 0, 3.1])
      S.box('metal', x - 0.06, x + 0.06, k * 1.32 - 0.06, k * 1.32 + 0.06, 1, 2.7, '#c9cdce');
  }
  S.box('lit', -3.2, -3, -1.4, 1.4, 0, 2.6, '#b8b1a4');
  // the steps get darker as they go down. Seen from above they look deep enough
  for (let i = 0; i < 12; i++) {
    const v = Math.round(150 * Math.pow(0.74, i));
    S.box(
      'lit',
      2.7 - i * 0.48,
      3.18 - i * 0.48,
      -1.22,
      1.22,
      0.02,
      0.03 + 0.012 * (12 - i),
      `rgb(${v},${v},${v})`,
      {
        no: 'b',
      },
    );
  }
  S.box('lit', -3.4, 3.5, -1.6, 1.6, 2.7, 2.86, '#1749b5');
  S.box('lit', -2.8, 3, -0.08, 0.08, 2.62, 2.7, '#fff2d0', { g: 2.5 });
  // the post with the M
  S.box('metal', 3.5, 3.6, 1.55, 1.65, 0, 3.4, '#8f9698');
  S.box('lit', 3.2, 3.9, 1.5, 1.7, 3.4, 4.1, '#1749b5', { g: 0.4 });
  const o = new THREE.Object3D(),
    t = mats();
  for (const [m, g] of S.geos()) {
    const I = new THREE.InstancedMesh(g, t[m], all.length);
    all.forEach(([, e], i) => {
      o.position.set(e[0], 0, e[1]);
      o.rotation.y = (e[2] * Math.PI) / 180;
      o.updateMatrix();
      I.setMatrixAt(i, o.matrix);
    });
    I.castShadow = m == 'lit';
    I.receiveShadow = true;
    I.frustumCulled = false;
    G.add(I);
  }
  // ---- boards differ, so they are not copies of each other
  const B = new Shape();
  for (const [l, e] of all) {
    const a = (e[2] * Math.PI) / 180,
      c = Math.cos(a),
      s = Math.sin(a),
      put = (n, u, v, y, w, h, du, dv) => {
        const N = [c * du + s * dv, 0, -s * du + c * dv],
          p = [e[0] + c * u + s * v, y, e[1] - s * u + c * v],
          k = cells.get(n);
        // the M is a square in the middle of its field
        const cut = n == 'M' ? 0.4 : 0,
          x0 = (k[0] + CW * cut) / 2048,
          x1 = (k[0] + CW * (1 - cut)) / 2048,
          y0 = 1 - (k[1] + CH) / 2048,
          y1 = 1 - k[1] / 2048,
          q = (x, z) => [p[0] + (N[2] * w * x) / 2, y + (h * z) / 2, p[2] - (N[0] * w * x) / 2];
        B.quad('sign', q(-1, -1), q(1, -1), q(1, 1), q(-1, 1), N, '#ffffff', 0.12, [
          x0,
          y0,
          x1,
          y0,
          x1,
          y1,
          x0,
          y1,
        ]);
      };
    const n = l.st[e[3]].n;
    put(n, 3.52, 0, 3.12, 2.9, 0.56, 1, 0);
    for (const k of [-1, 1]) {
      put(n, 0, k * 1.62, 3.12, 2.9, 0.56, 0, k);
      put('M', 3.55, -1.6 + k * 0.11, 3.75, 0.62, 0.62, 0, k);
    }
    put('M', 3.92, -1.6, 3.75, 0.2, 0.6, 1, 0);
  }
  for (const [m, g] of B.geos()) {
    const e = new THREE.Mesh(g, t[m]);
    e.frustumCulled = false;
    G.add(e);
  }
  return G;
}
/** Where doors are along a coach, metres from its middle. */
export const DOORS = [-7.2, -2.4, 2.4, 7.2];
/** Half the width of a coach. */
export const HW = 1.45;
/**
 * A coach 20 m long, its inside included. Returns [material, geometry] pairs; the material 'stripe' is painted
 * in the colour of the line. The doors are separate, see leaf().
 */
export function coach() {
  const S = new Shape(),
    body = '#e9ecee',
    // stretches of wall between the doors
    seg = [
      [-9.75, -7.85],
      [-6.55, -3.05],
      [-1.75, 1.75],
      [3.05, 6.55],
      [7.85, 9.75],
    ];
  // ---- floor, underframe, roof
  S.box('lit', -9.75, 9.75, -HW, HW, 0.95, 1.1, '#5c6a78', { g: 0.16 });
  S.box('lit', -9.6, 9.6, -1.3, 1.3, 0.55, 0.95, '#26282b');
  for (const x of [-6.8, 6.8]) {
    S.box('lit', x - 1.5, x + 1.5, -1.05, 1.05, 0.25, 0.6, '#1b1c1e');
    for (const u of [-1.05, 1.05])
      for (const k of [-1, 1])
        S.box('metal', x + u - 0.42, x + u + 0.42, k * 0.84 - 0.06, k * 0.84 + 0.06, 0.02, 0.82, '#4a4643');
  }
  for (const [a, b, h, i] of [
    [HW, 1.15, 3.45, 3.74],
    [1.15, 0, 3.74, 3.86],
  ])
    for (const k of [-1, 1])
      S.quad(
        'lit',
        S.p(-9.75, k * a, h),
        S.p(9.75, k * a, h),
        S.p(9.75, k * b, i),
        S.p(-9.75, k * b, i),
        S.d(0, 0, k * (i - h), a - b),
        '#d5d9da',
      );
  for (const x of [-4.8, 4.8]) S.box('lit', x - 1.6, x + 1.6, -0.8, 0.8, 3.7, 4.02, '#b9bec0', { no: 'b' });
  S.box('lit', -9.75, 9.75, -HW, HW, 3.3, 3.32, '#8e918f', { no: 'tlre', gb: 0.5 });
  for (const k of [-1, 1])
    S.box('lit', -9.4, 9.4, k * 0.55 - 0.09, k * 0.55 + 0.09, 3.26, 3.3, '#fff8e8', { no: 'te', g: 3.2 });
  for (const k of [-1, 1]) {
    // w(from, to, low, high): a piece of side wall
    const w = (x0, x1, h0, h1, c = body) =>
      S.box('lit', x0, x1, k > 0 ? HW - 0.08 : -HW, k > 0 ? HW : -HW + 0.08, h0, h1, c, {
        gi: 0.42,
        ci: '#7f8589',
      });
    w(-9.75, 9.75, 3.1, 3.45);
    for (const [a, b] of seg) {
      w(a, b, 0.75, 1.95);
      w(a, b, 2.9, 3.1);
      w(a, a + 0.22, 1.95, 2.9);
      w(b - 0.22, b, 1.95, 2.9);
      if (b - a > 3) w((a + b) / 2 - 0.09, (a + b) / 2 + 0.09, 1.95, 2.9);
      S.box(
        'glass',
        a + 0.2,
        b - 0.2,
        k * (HW - 0.05) - 0.005,
        k * (HW - 0.05) + 0.005,
        1.95,
        2.9,
        '#1d2b33',
      );
      S.box('stripe', a, b, k * HW - 0.012, k * HW + 0.012, 1.45, 1.75, '#ffffff', { no: k > 0 ? 'r' : 'l' });
      // ---- a long seat, with a rail and straps above it
      if (b - a > 3) {
        S.box('lit', a + 0.1, b - 0.1, k * 1.12 - 0.24, k * 1.12 + 0.24, 1.42, 1.54, '#2b62a8', { g: 0.3 });
        S.box('lit', a + 0.1, b - 0.1, k * 1.33 - 0.04, k * 1.33 + 0.04, 1.54, 1.98, '#2b62a8', { g: 0.3 });
        S.box('metal', a, b, k * 0.72 - 0.018, k * 0.72 + 0.018, 2.93, 2.966, '#d9dcdd', { g: 0.3 });
        for (let x = a + 0.4; x < b - 0.2; x += 0.55)
          S.box('lit', x - 0.02, x + 0.02, k * 0.72 - 0.05, k * 0.72 + 0.05, 2.8, 2.93, '#e8b90c', {
            g: 0.3,
          });
      }
    }
    for (const x of DOORS) {
      S.box('lit', x - 0.65, x + 0.65, k * 1.38 - 0.06, k * 1.38 + 0.06, 1.1, 1.108, '#d8a913', {
        no: 'b',
        g: 0.3,
      });
      for (const u of [-0.85, 0.85])
        S.box('metal', x + u - 0.02, x + u + 0.02, k * 0.9 - 0.02, k * 0.9 + 0.02, 1.1, 3.3, '#d9dcdd', {
          g: 0.3,
        });
    }
  }
  // ---- fittings. in: boxes on the seats, by the windows and at the poles; out: frames, gear below, ribs on the roof
  for (const k of [-1, 1]) {
    const out = (x0, x1, h0, h1, c, d = 0.03, m = 'lit') =>
      S.box(m, x0, x1, k > 0 ? HW : -HW - d, k > 0 ? HW + d : -HW, h0, h1, c, { no: k > 0 ? 'r' : 'l' });
    for (const [a, b] of seg) {
      // rubber round the windows, a gutter over them
      for (const h of [1.93, 2.87]) out(a + 0.18, b - 0.18, h, h + 0.05, '#1c1e20');
      for (const x of [a + 0.17, b - 0.22]) out(x, x + 0.05, 1.93, 2.92, '#1c1e20');
      if (b - a < 3) continue;
      // armrests, the gaps between the seats, legs, a notice over the window
      for (let i = 0; i <= 6; i++) {
        const x = a + 0.12 + ((b - a - 0.24) * i) / 6,
          e = i % 6 == 0;
        S.box(
          'metal',
          x - 0.015,
          x + 0.015,
          k * 1.12 - 0.23,
          k * 1.12 + 0.23,
          1.54,
          e ? 1.86 : 1.552,
          e ? '#c9cdcf' : '#173c68',
          {
            no: 'b',
            g: 0.3,
          },
        );
        if (i % 2 == 0)
          S.box('metal', x - 0.03, x + 0.03, k * 1.2 - 0.03, k * 1.2 + 0.03, 1.1, 1.42, '#8d9396', {
            no: 'tb',
            g: 0.2,
          });
      }
      for (const u of [0.27, 0.73]) {
        const x = a + (b - a) * u;
        S.box(
          'lit',
          x - 0.42,
          x + 0.42,
          k * (HW - 0.1) - 0.012,
          k * (HW - 0.1) + 0.012,
          2.98,
          3.24,
          u < 0.5 ? '#e7dcb6' : '#b9d3de',
          { g: 0.4 },
        );
      }
      // the triangles that people hold, below the straps
      for (let x = a + 0.4; x < b - 0.2; x += 0.55)
        S.box('metal', x - 0.055, x + 0.055, k * 0.72 - 0.012, k * 0.72 + 0.012, 2.72, 2.745, '#f1f1ee', {
          g: 0.3,
        });
      for (const x of [a + 0.05, b - 0.05])
        S.box('metal', x - 0.015, x + 0.015, k * 0.72 - 0.015, k * 0.72 + 0.015, 2.95, 3.3, '#d9dcdd', {
          no: 'tb',
          g: 0.3,
        });
    }
    for (const x of DOORS) {
      // rail and sill of the sliding doors, a lamp that warns when they close
      out(x - 1.25, x + 1.25, 3.02, 3.1, '#8b9194', 0.05, 'metal');
      out(x - 0.65, x + 0.65, 0.98, 1.08, '#9aa0a3', 0.07, 'metal');
      out(x - 0.05, x + 0.05, 3.13, 3.2, '#e8a01c', 0.05);
      for (const u of [-0.85, 0.85])
        for (const h of [1.1, 3.25])
          S.box('metal', x + u - 0.05, x + u + 0.05, k * 0.9 - 0.05, k * 0.9 + 0.05, h, h + 0.05, '#aeb3b5', {
            g: 0.3,
          });
    }
    // springs and axle boxes, boxes with switches and brakes, a pipe along the frame
    for (const x of [-6.8, 6.8])
      for (const u of [-1.05, 1.05]) {
        S.box('lit', x + u - 0.16, x + u + 0.16, k * 1.1 - 0.05, k * 1.1 + 0.05, 0.3, 0.56, '#33363a');
        for (const e of [-0.27, 0.27])
          S.box(
            'metal',
            x + u + e - 0.05,
            x + u + e + 0.05,
            k * 1.1 - 0.05,
            k * 1.1 + 0.05,
            0.5,
            0.78,
            '#7b5a20',
            { no: 'tb' },
          );
      }
    for (const [x, w, h] of [
      [-3.6, 0.7, 0.32],
      [-1.8, 0.5, 0.4],
      [0.2, 1, 0.28],
      [2.6, 0.6, 0.36],
    ])
      S.box('lit', x - w, x + w, k * 1.18 - 0.16, k * 1.18 + 0.16, h, 0.8, '#3b4045', { no: 't' });
    S.box('metal', -9.5, 9.5, k * 1.34 - 0.025, k * 1.34 + 0.025, 0.84, 0.89, '#7d8387', { no: 'e' });
  }
  for (let x = -9; x <= 9; x += 1.5)
    if (Math.abs(Math.abs(x) - 4.8) > 1.6)
      S.box('lit', x - 0.03, x + 0.03, -1.1, 1.1, 3.8, 3.885, '#b9bec0', { no: 'b' });
  for (const x of [-4.8, 4.8])
    for (let i = -4; i <= 4; i++)
      S.box('lit', x + i * 0.3 - 0.06, x + i * 0.3 + 0.06, -0.6, 0.6, 4.02, 4.04, '#4b5054', { no: 'b' });
  for (let x = -8.4; x <= 8.4; x += 2.4)
    S.box('lit', x - 0.35, x + 0.35, -0.2, 0.2, 3.27, 3.3, '#5c6164', { no: 't', g: 0.2 });
  S.box('stripe', -9.75, 9.75, HW, HW + 0.012, 3.14, 3.3, '#ffffff', { no: 'r' });
  S.box('stripe', -9.75, 9.75, -HW - 0.012, -HW, 3.14, 3.3, '#ffffff', { no: 'l' });
  // ---- the ends, with a way through to the next coach
  for (const k of [-1, 1]) {
    const x0 = k > 0 ? 9.67 : -9.75,
      x1 = x0 + 0.08;
    for (const j of [-1, 1])
      S.box('lit', x0, x1, j > 0 ? 0.62 : -HW, j > 0 ? HW : -0.62, 1.1, 3.45, '#7f8589', { g: 0.35 });
    S.box('lit', x0, x1, -0.62, 0.62, 3.05, 3.45, '#7f8589', { g: 0.35 });
    const y0 = k > 0 ? 9.75 : -10.02;
    S.box('lit', y0, y0 + 0.27, -0.7, 0.7, 1.04, 3.12, '#3a3d42', { inv: true, no: 'e', g: 0.3 });
    S.box('lit', y0, y0 + 0.27, -0.74, 0.74, 1, 3.16, '#2a2c30', { no: 'e' });
  }
  return S.geos();
}
/** The front of a train, which goes on the outer end of the first and last coach. It points along +x. */
export function cab() {
  const S = new Shape();
  // the driver's door closes the way through
  S.box('lit', 9.6, 9.66, -HW + 0.1, HW - 0.1, 1.1, 3.3, '#cdd2d4', { g: 0.3 });
  const q = (y0, y1, x0, x1, m, c, g) => {
    const w = HW - 0.02;
    S.quad(
      m,
      S.p(x0, -w, y0),
      S.p(x0, w, y0),
      S.p(x1, w, y1),
      S.p(x1, -w, y1),
      S.d(0, y1 - y0, 0, x0 - x1),
      c,
      g,
    );
    for (const k of [-1, 1])
      S.quad(
        m,
        S.p(9.75, k * w, y0),
        S.p(x0, k * w, y0),
        S.p(x1, k * w, y1),
        S.p(9.75, k * w, y1),
        [0, 0, -k],
        c,
        g,
      );
  };
  q(0.6, 1.9, 10.35, 10.45, 'lit', '#e9ecee');
  q(1.9, 3.05, 10.45, 10.12, 'lit', '#10161b');
  q(3.05, 3.8, 10.12, 9.85, 'lit', '#e9ecee');
  S.quad(
    'stripe',
    S.p(10.42, -1.43, 1.35),
    S.p(10.42, 1.43, 1.35),
    S.p(10.47, 1.43, 1.8),
    S.p(10.47, -1.43, 1.8),
    [1, 0, 0],
    '#ffffff',
  );
  for (const k of [-1, 1])
    S.box('lit', 10.4, 10.48, k * 1.05 - 0.17, k * 1.05 + 0.17, 0.98, 1.16, '#fff3d6', { g: 7 });
  S.box('lit', 10.1, 10.14, -0.8, 0.8, 3.12, 3.36, '#ffa52e', { g: 2 });
  return S.geos();
}
/** Half a door, 0.65 m wide, around its own middle. */
export function leaf() {
  const S = new Shape();
  S.box('lit', -0.325, 0.325, -0.03, 0.03, 1.1, 1.9, '#dfe3e5', { g: 0.18 });
  S.box('lit', -0.325, 0.325, -0.03, 0.03, 2.85, 3.1, '#dfe3e5', { g: 0.18 });
  for (const k of [-0.27, 0.27])
    S.box('lit', k - 0.055, k + 0.055, -0.03, 0.03, 1.9, 2.85, '#dfe3e5', { g: 0.18 });
  S.box('glass', -0.22, 0.22, -0.005, 0.005, 1.9, 2.85, '#1d2b33', { no: 'tbre' });
  return S.geos();
}
