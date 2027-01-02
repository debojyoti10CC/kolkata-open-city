// Fine detail that is only worth drawing close by: window frames, shutters, grilles, door steps, pipes, roof
// clutter, things on the footpath, railway sleepers. city.js asks for one square at a time and throws it away
// again when you leave.
//
// Main export: fine(list, box, o) -> one geometry with everything in a square, or null.
//
// How it works: a Tpl is a small model made once. Stamps remembers where copies of it go and writes them all
// into one geometry, so that a whole square is a single draw call.
//
// Templates for walls use x from 0 to 1 across one bay, y in metres above the floor and z in metres out of the
// wall. px() takes the pixels of the 512 by 512 tiles in textures.js instead, so that a modelled shutter sits
// exactly on the painted one. All other templates are in metres and stand on y = 0.
//
// Short names: u = direction along a wall, n = out of it, bw = width of a bay, H = height of a floor.
import * as THREE from 'three';
import { M, hash, nearRoad, onRoad, overDeck, inside } from './geo.js';
import { S, surfA } from './surface.js';
const H = 3.3,
  // a colour that knows what it is made of: a, the fourth number of the vertex colour
  C = (h, s) => Object.assign(new THREE.Color(h), { a: surfA(s) });
// ---- colours
const cream = C('#e6dfcd', S.plaster),
  stone = C('#b9b4a7', S.stone),
  conc = C('#98958c', S.concrete),
  iron = C('#232a28', S.paint),
  green = C('#2f6a50', S.paint),
  teal = C('#3d7f6b', S.paint),
  brick = C('#93503a', S.brick),
  steel = C('#8d989c', S.metal),
  tin = C('#75848a', S.metal),
  wood = C('#573823', S.wood),
  dark = C('#17181a', S.rubber),
  white = C('#dcdcd6', S.paint),
  red = C('#a81f1c', S.paint),
  blue = C('#2c5f94', S.paint),
  gold = C('#c99a3a', S.metal),
  clay = C('#a9583a', S.plaster),
  leafC = C('#3f6b34', S.grass),
  sack = C('#b59a6c', S.cloth),
  tube = C('#6f7f86', S.paint);
/** A small model that Stamps copies. sx: metres that x = 1 stands for, needed for slanted normals. */
export class Tpl {
  constructor(sx = 1) {
    this.sx = sx;
    this.P = [];
    this.N = [];
    this.C = [];
    this.I = [];
    // J: triangles of the tiniest parts, which disappear first. small: true while such parts are being added
    this.J = [];
    this.small = false;
  }
  /** Four corners: a, b in one row and c, d in the row above, seen from the front. */
  quad(a, b, c, d, col) {
    const s = this.sx,
      ex = (b[0] - a[0]) * s,
      ey = b[1] - a[1],
      ez = b[2] - a[2],
      fx = (c[0] - a[0]) * s,
      fy = c[1] - a[1],
      fz = c[2] - a[2];
    let nx = ey * fz - ez * fy,
      ny = ez * fx - ex * fz,
      nz = ex * fy - ey * fx;
    const l = Math.hypot(nx, ny, nz) || 1;
    ((nx /= l), (ny /= l), (nz /= l));
    const k = this.P.length / 3;
    for (const p of [a, b, c, d]) {
      this.P.push(p[0], p[1], p[2]);
      this.N.push(nx, ny, nz);
      this.C.push(col.r, col.g, col.b, col.a ?? 1);
    }
    (this.small ? this.J : this.I).push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
    return this;
  }
  /** Box between two corners. f: faces to make, of front, back, top, under, left, right. */
  box(x0, x1, y0, y1, z0, z1, col, f = 'ftulr') {
    const q = (...p) => this.quad(...p, col);
    if (f.includes('f')) q([x0, y0, z1], [x1, y0, z1], [x0, y1, z1], [x1, y1, z1]);
    if (f.includes('b')) q([x1, y0, z0], [x0, y0, z0], [x1, y1, z0], [x0, y1, z0]);
    if (f.includes('t')) q([x0, y1, z1], [x1, y1, z1], [x0, y1, z0], [x1, y1, z0]);
    if (f.includes('u')) q([x0, y0, z0], [x1, y0, z0], [x0, y0, z1], [x1, y0, z1]);
    if (f.includes('l')) q([x0, y0, z0], [x0, y0, z1], [x0, y1, z0], [x0, y1, z1]);
    if (f.includes('r')) q([x1, y0, z1], [x1, y0, z0], [x1, y1, z1], [x1, y1, z0]);
    return this;
  }
  /** Box over a rectangle of a wall tile, in its pixels. */
  px(x, y, w, h, z0, z1, col, f) {
    return this.box(x / 512, (x + w) / 512, (1 - (y + h) / 512) * H, (1 - y / 512) * H, z0, z1, col, f);
  }
  /** Moulding t pixels wide round an arched opening; same numbers as arch() in textures.js. */
  arch(x, y, w, h, k, t, z, col, n = 10) {
    const at = (a, o) => [
      (x + w / 2 - Math.cos(a) * (w / 2 + o)) / 512,
      (1 - (y + w * k - Math.sin(a) * (w * k + o)) / 512) * H,
    ];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI,
        b = ((i + 1) / n) * Math.PI,
        [p, q, r, s] = [at(a, 0), at(b, 0), at(a, t), at(b, t)];
      this.quad([...p, z], [...q, z], [...r, z], [...s, z], col);
      this.small = true;
      this.quad([...p, 0], [...q, 0], [...p, z], [...q, z], col);
      this.small = false;
      this.quad([...r, z], [...s, z], [...r, 0], [...s, 0], col);
    }
    const top = y + w * k;
    this.px(x - t, top, t, y + h - top, 0, z, col, 'flr');
    return this.px(x + w, top, t, y + h - top, 0, z, col, 'flr');
  }
  /** Louvred shutter over a rectangle of a tile. */
  louvre(x, y, w, h, z, col) {
    for (const o of [0, w - 7]) this.px(x + o, y, 7, h, 0, z + 0.03, col, 'flr');
    for (const o of [0, h - 8]) this.px(x, y + o, w, 8, 0, z + 0.03, col, 'ftu');
    const n = Math.max(3, Math.round(h / 30)),
      a = (x + 7) / 512,
      b = (x + w - 7) / 512,
      Y = v => (1 - v / 512) * H;
    this.small = true;
    for (let i = 0; i < n; i++) {
      const t = y + 8 + ((h - 16) * i) / n,
        u = t + (h - 16) / n;
      this.quad([a, Y(u), z + 0.024], [b, Y(u), z + 0.024], [a, Y(t), z - 0.012], [b, Y(t), z - 0.012], col);
    }
    this.small = false;
    return this;
  }
  /** Iron bars in front of a window. n upright, m across. */
  bars(x, y, w, h, n, m, z, col = iron) {
    this.small = true;
    for (let i = 0; i <= n; i++) this.px(x + (w * i) / n - 2, y, 4, h, z, z + 0.022, col, 'flr');
    for (let i = 0; i <= m; i++) this.px(x, y + (h * i) / m - 2, w, 4, z + 0.004, z + 0.026, col, 'ftu');
    this.small = false;
    return this;
  }
  /** Adds a three.js geometry in one colour. */
  geo(g, col) {
    const k = this.P.length / 3,
      p = g.attributes.position,
      n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      this.P.push(p.getX(i), p.getY(i), p.getZ(i));
      this.N.push(n.getX(i), n.getY(i), n.getZ(i));
      this.C.push(col.r, col.g, col.b, col.a ?? 1);
    }
    if (g.index) for (const i of g.index.array) this.I.push(k + i);
    else for (let i = 0; i < p.count; i++) this.I.push(k + i);
    return this;
  }
  /** Round rod from a to b, r thick. */
  rod(a, b, r, col, n = 6) {
    const p = new THREE.Vector3(...a),
      q = new THREE.Vector3(...b),
      g = new THREE.CylinderGeometry(r, r, p.distanceTo(q), n);
    g.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize()),
    );
    return this.geo(g.translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2), col);
  }
  /** Upright cylinder standing at y, r0 thick below and r1 above. */
  cyl(x, y, z, r0, r1, h, col, n = 10) {
    return this.geo(new THREE.CylinderGeometry(r1, r0, h, n).translate(x, y + h / 2, z), col);
  }
  /** Ball, stretched by sx, sy, sz. */
  ball(x, y, z, r, col, sx = 1, sy = 1, sz = 1, n = 8) {
    return this.geo(
      new THREE.SphereGeometry(r, n, Math.max(4, (n * 0.7) | 0)).scale(sx, sy, sz).translate(x, y, z),
      col,
    );
  }
}
/** Turns one model straight into a geometry, for things that are not stamped. */
Tpl.prototype.make = function () {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 4));
  g.setIndex(this.I);
  return g;
};
/** Collects copies of templates and writes them into one geometry. */
class Stamps {
  constructor() {
    this.a = [];
    this.nv = this.ni = this.nj = 0;
  }
  /** Puts t at x, y, z with its x axis along ux, uz. sx, sy, sz: scale. tint: colour to multiply with. */
  add(t, x, y, z, ux = 1, uz = 0, sx = 1, sy = 1, sz = 1, tint = null) {
    this.a.push([t, x, y, z, ux, uz, sx, sy, sz, tint]);
    this.nv += t.P.length / 3;
    this.ni += t.I.length;
    this.nj += t.J.length;
  }
  geo() {
    if (!this.nv) return null;
    const P = new Float32Array(this.nv * 3),
      N = new Int8Array(this.nv * 4),
      K = new Uint16Array(this.nv * 4),
      I = new Uint32Array(this.ni + this.nj);
    let v = 0,
      w = 0,
      e = this.ni;
    for (const [t, x, y, z, ux, uz, sx, sy, sz, c] of this.a) {
      const n = t.P.length / 3,
        r = 65535 * (c ? c.r : 1),
        g = 65535 * (c ? c.g : 1),
        b = 65535 * (c ? c.b : 1);
      for (let i = 0; i < t.I.length; i++) I[w++] = t.I[i] + v;
      for (let i = 0; i < t.J.length; i++) I[e++] = t.J[i] + v;
      for (let i = 0; i < n; i++, v++) {
        const j = i * 3,
          X = t.P[j] * sx,
          Z = t.P[j + 2] * sz;
        P[v * 3] = x + ux * X - uz * Z;
        P[v * 3 + 1] = y + t.P[j + 1] * sy;
        P[v * 3 + 2] = z + uz * X + ux * Z;
        N[v * 4] = 127 * (ux * t.N[j] - uz * t.N[j + 2]);
        N[v * 4 + 1] = 127 * t.N[j + 1];
        N[v * 4 + 2] = 127 * (uz * t.N[j] + ux * t.N[j + 2]);
        K[v * 4] = Math.min(65535, t.C[i * 4] * r);
        K[v * 4 + 1] = Math.min(65535, t.C[i * 4 + 1] * g);
        K[v * 4 + 2] = Math.min(65535, t.C[i * 4 + 2] * b);
        K[v * 4 + 3] = 65535 * t.C[i * 4 + 3];
      }
    }
    const o = new THREE.BufferGeometry();
    o.setAttribute('position', new THREE.BufferAttribute(P, 3));
    o.setAttribute('normal', new THREE.BufferAttribute(N, 4, true));
    o.setAttribute('color', new THREE.BufferAttribute(K, 4, true));
    o.setIndex(new THREE.BufferAttribute(I, 1));
    o.computeBoundingSphere();
    // the first so many corners are what you still see from further off
    o.big = this.ni;
    return o;
  }
}
// ---- one bay of an upper floor, by building style. The numbers follow the tiles F in textures.js
const wall = () => new Tpl(3.2);
const makeBays = () => [
  // 0 colonial: pilasters, arched window, green shutters
  wall()
    .px(0, 0, 512, 12, 0, 0.17, cream)
    .px(0, 12, 512, 22, 0, 0.1, cream, 'fu')
    .px(0, 34, 26, 478, 0, 0.07, cream, 'flr')
    .px(486, 34, 26, 478, 0, 0.07, cream, 'flr')
    .arch(146, 104, 220, 330, 0.42, 20, 0.09, cream)
    .px(242, 78, 28, 40, 0, 0.14, cream)
    .louvre(92, 196, 54, 238, 0.05, green)
    .louvre(366, 196, 54, 238, 0.05, green)
    .louvre(150, 300, 104, 134, 0.025, green)
    .louvre(258, 300, 104, 134, 0.025, green)
    .px(104, 434, 304, 18, 0, 0.22, cream)
    .px(126, 452, 22, 26, 0, 0.14, cream)
    .px(364, 452, 22, 26, 0, 0.14, cream),
  // 1 long verandah: columns, shutters behind an iron railing
  (() => {
    const t = wall()
      .px(0, 0, 512, 16, 0, 0.24, cream)
      .px(0, 16, 512, 28, 0, 0.15, cream, 'fu')
      .px(0, 486, 512, 26, 0, 0.26, cream);
    for (const x of [40, 438])
      t.px(x, 60, 34, 426, 0, 0.17, cream, 'flr')
        .px(x - 7, 60, 48, 18, 0, 0.22, cream)
        .px(x - 5, 462, 44, 24, 0, 0.21, cream);
    for (const x of [90, 212, 334]) t.louvre(x, 110, 88, 364, 0.03, teal);
    for (let i = 0; i < 14; i++) t.px(76 + i * 27.4, 364, 5, 122, 0.19, 0.215, iron, 'flr');
    return t.px(74, 356, 364, 9, 0.17, 0.23, iron).px(74, 420, 364, 5, 0.18, 0.22, iron, 'ftu');
  })(),
  // 2 plain concrete: sunshade, grille, drain pipe
  wall()
    .px(96, 118, 320, 14, 0, 0.5, conc)
    .px(108, 146, 12, 226, 0, 0.09, cream, 'flr')
    .px(392, 146, 12, 226, 0, 0.09, cream, 'flr')
    .px(251, 156, 12, 208, 0, 0.05, cream, 'flr')
    .bars(122, 156, 268, 208, 8, 4, 0.05)
    .px(104, 370, 304, 14, 0, 0.17, conc)
    .px(441, 0, 14, 512, 0.03, 0.12, tube, 'flr')
    .px(436, 90, 24, 9, 0, 0.14, tube)
    .px(436, 350, 24, 9, 0, 0.14, tube),
  // 3 ribbon windows
  (() => {
    const t = wall()
      .px(0, 0, 512, 30, 0, 0.1, stone, 'ftu')
      .px(0, 122, 512, 12, 0, 0.26, stone, 'ftu')
      .px(0, 342, 512, 12, 0, 0.14, stone, 'ftu');
    for (let i = 0; i < 4; i++)
      t.px(i * 126 - 1, 134, 10, 208, 0, 0.07, steel, 'flr').px(
        8 + i * 126,
        236,
        118,
        5,
        0,
        0.04,
        steel,
        'ftu',
      );
    return t;
  })(),
  // 4 curtain wall: fins and rails between the panes
  wall()
    .px(-3, 0, 7, 512, 0, 0.1, steel, 'flr')
    .px(168, 0, 6, 512, 0, 0.06, steel, 'flr')
    .px(338, 0, 6, 512, 0, 0.06, steel, 'flr')
    .px(0, 0, 512, 9, 0, 0.08, steel, 'ftu')
    .px(0, 253, 512, 6, 0, 0.05, steel, 'ftu'),
  // 5 bare brick: concrete band, lintel, grille
  wall()
    .px(0, 0, 512, 42, 0, 0.05, conc, 'ftu')
    .px(130, 122, 252, 20, 0, 0.1, conc)
    .px(150, 140, 10, 230, 0, 0.06, steel, 'flr')
    .px(352, 140, 10, 230, 0, 0.06, steel, 'flr')
    .bars(156, 146, 200, 218, 6, 5, 0.04)
    .px(140, 368, 232, 14, 0, 0.14, conc),
  // 6 red brick with stone trim, as at Writers'
  wall()
    .px(0, 0, 512, 18, 0, 0.22, cream)
    .px(0, 18, 512, 28, 0, 0.13, cream, 'fu')
    .px(0, 46, 44, 466, 0, 0.1, cream, 'flr')
    .px(468, 46, 44, 466, 0, 0.1, cream, 'flr')
    .arch(146, 122, 220, 324, 0.5, 26, 0.13, cream)
    .px(240, 88, 32, 44, 0, 0.19, cream)
    .louvre(152, 250, 102, 196, 0.03, green)
    .louvre(258, 250, 102, 196, 0.03, green)
    .px(108, 446, 296, 20, 0, 0.24, cream)
    .px(130, 466, 24, 24, 0, 0.15, cream)
    .px(358, 466, 24, 24, 0, 0.15, cream),
  // 7 tin and plaster: ribs, a small window under a tin flap
  (() => {
    const t = wall().px(0, 0, 512, 20, 0, 0.08, conc, 'ftu');
    for (let i = 0; i < 8; i++) t.px(i * 64 + 22, 20, 9, 492, 0, 0.03, tin, 'flr');
    t.px(170, 150, 10, 150, 0, 0.07, wood, 'flr').px(310, 150, 10, 150, 0, 0.07, wood, 'flr');
    t.quad([160 / 512, 2.2, 0.42], [330 / 512, 2.2, 0.42], [160 / 512, 2.42, 0], [330 / 512, 2.42, 0], tin);
    return t.bars(182, 162, 126, 126, 5, 1, 0.03).px(162, 298, 166, 12, 0, 0.12, wood);
  })(),
];
// ---- one bay of the ground floor, by tile number
const makeGround = () => ({
  // shops: pillars, the box of the rolling shutter, its rails, a step
  shop: wall()
    .px(0, 0, 512, 28, 0, 0.13, cream, 'ftu')
    .px(-10, 28, 30, 484, 0, 0.11, conc, 'flr')
    .px(492, 28, 30, 484, 0, 0.11, conc, 'flr')
    .px(22, 100, 468, 26, 0, 0.13, tin)
    .px(22, 126, 9, 372, 0, 0.07, steel, 'flr')
    .px(481, 126, 9, 372, 0, 0.07, steel, 'flr')
    .px(6, 496, 500, 16, 0, 0.34, stone, 'ftlr'),
  // old arched door with panels, studs and a step
  11: wall()
    .px(0, 0, 512, 40, 0, 0.14, cream, 'ftu')
    .arch(126, 100, 260, 412, 0.45, 30, 0.12, cream)
    .px(240, 64, 32, 46, 0, 0.18, cream)
    .px(150, 240, 96, 8, 0, 0.05, wood)
    .px(150, 356, 96, 8, 0, 0.05, wood)
    .px(150, 480, 96, 8, 0, 0.05, wood)
    .px(266, 240, 96, 8, 0, 0.05, wood)
    .px(266, 356, 96, 8, 0, 0.05, wood)
    .px(266, 480, 96, 8, 0, 0.05, wood)
    .px(246, 240, 20, 250, 0, 0.06, wood, 'flr')
    .px(236, 356, 8, 22, 0.05, 0.1, gold)
    .px(268, 356, 8, 22, 0.05, 0.1, gold)
    .px(88, 488, 336, 24, 0, 0.42, stone, 'ftlr')
    .px(104, 470, 304, 18, 0, 0.2, stone, 'ftlr'),
  // plain door and a barred window, a sunshade over both, a meter box
  12: wall()
    .px(44, 96, 432, 11, 0, 0.42, conc)
    .px(56, 118, 14, 394, 0, 0.08, wood, 'flr')
    .px(220, 118, 14, 394, 0, 0.08, wood, 'flr')
    .px(70, 118, 150, 12, 0, 0.08, wood, 'fu')
    .px(140, 130, 6, 382, 0, 0.03, wood, 'flr')
    .px(204, 320, 8, 24, 0.02, 0.08, gold)
    .px(284, 164, 10, 182, 0, 0.09, cream, 'flr')
    .px(456, 164, 10, 182, 0, 0.09, cream, 'flr')
    .bars(294, 174, 162, 162, 7, 4, 0.04)
    .px(280, 340, 190, 12, 0, 0.16, conc)
    .px(0, 470, 56, 42, 0, 0.05, brick, 'ftr')
    .px(234, 470, 278, 42, 0, 0.05, brick, 'ftl')
    .px(48, 498, 194, 14, 0, 0.36, stone, 'ftlr')
    .px(246, 210, 26, 40, 0, 0.11, tin),
  // glass lobby: canopy and frames
  13: wall()
    .px(0, 20, 512, 30, 0, 0.7, steel)
    .px(-4, 58, 9, 454, 0, 0.09, steel, 'flr')
    .px(251, 58, 9, 454, 0, 0.09, steel, 'flr')
    .px(0, 486, 512, 26, 0, 0.12, stone, 'ft')
    .px(232, 260, 7, 90, 0.05, 0.1, white)
    .px(272, 260, 7, 90, 0.05, 0.1, white),
});
// ---- single things
const makeThings = () => {
  const o = {},
    T = n => (o[n] = new Tpl());
  const box = (t, x, y, z, w, h, d, c) =>
    t.box(x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2, c, 'fbtulr');
  T('cube').box(-0.5, 0.5, 0, 1, -0.5, 0.5, white, 'fbtulr');
  // ---- on walls: the front of an air conditioner, brackets below a balcony, a plant pot, a pipe, a cable
  T('fan');
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * 6.283,
      b = ((i + 1) / 12) * 6.283,
      p = (t, r, z) => [Math.cos(t) * r, Math.sin(t) * r, z];
    o.fan.quad(p(b, 0.21, 0), p(a, 0.21, 0), p(b, 0.235, 0.03), p(a, 0.235, 0.03), steel);
    o.fan.quad(p(b, 0.19, 0.03), p(a, 0.19, 0.03), p(b, 0.235, 0.03), p(a, 0.235, 0.03), steel);
  }
  for (let i = -3; i <= 3; i++)
    o.fan.box(-0.2, 0.2, i * 0.055 - 0.004, i * 0.055 + 0.004, 0.01, 0.026, iron, 'ftu');
  o.fan.box(-0.36, -0.32, -0.36, -0.28, -0.46, 0, iron).box(0.32, 0.36, -0.36, -0.28, -0.46, 0, iron);
  o.fan.rod([0.38, -0.2, -0.3], [0.38, -1.5, -0.42], 0.018, white, 5);
  // the air conditioner that is painted on the walls of style 3, in the same place
  o.unit = new Tpl(3.2)
    .px(300, 250, 130, 96, 0.02, 0.4, white)
    .px(306, 346, 8, 14, 0, 0.36, iron)
    .px(416, 346, 8, 14, 0, 0.36, iron);
  for (let i = 0; i < 6; i++) o.unit.px(308, 262 + i * 13, 80, 5, 0.4, 0.415, tin, 'ftu');
  T('bracket')
    .box(-0.06, 0.06, -0.2, -0.05, 0, 0.75, cream)
    .box(-0.06, 0.06, -0.42, -0.2, 0, 0.4, cream)
    .box(-0.06, 0.06, -0.6, -0.42, 0, 0.18, cream);
  const pot = T('pot').cyl(0, 0, 0, 0.09, 0.14, 0.2, clay, 8).cyl(0, 0.2, 0, 0.155, 0.155, 0.035, clay, 8);
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4,
      r = 0.16 + (i % 3) * 0.05,
      y = 0.42 + (i % 4) * 0.07;
    for (const w of [0, 1])
      pot.quad(
        [Math.cos(a + w) * 0.02, 0.22, Math.sin(a + w) * 0.02],
        [Math.cos(a) * r * 0.6 + 0.05, y - 0.08, Math.sin(a) * r * 0.6],
        [Math.cos(a) * r * 0.6 - 0.05, y - 0.04, Math.sin(a) * r * 0.6],
        [Math.cos(a) * r, y, Math.sin(a) * r],
        leafC,
      );
  }
  // a pipe one floor high, with its clamps
  T('pipe')
    .rod([0, 0, 0.1], [0, H, 0.1], 0.05, tube, 7)
    .box(-0.075, 0.075, 0.5, 0.56, 0, 0.16, tube)
    .box(-0.075, 0.075, 2.2, 2.26, 0, 0.16, tube);
  T('cable')
    .box(-0.5, 0.5, 0, 0.025, 0.02, 0.05, dark)
    .box(-0.5, 0.5, 0.05, 0.068, 0.02, 0.045, dark)
    .box(-0.5, 0.5, -0.045, -0.028, 0.02, 0.045, dark);
  T('meter')
    .box(-0.16, 0.16, 0, 0.42, 0, 0.13, tin)
    .box(-0.1, 0.1, 0.2, 0.34, 0.13, 0.137, white, 'f')
    .box(-0.02, 0.02, 0.42, 1.3, 0.02, 0.05, dark);
  // ---- on roofs
  const dish = T('dish').rod([0, 0, 0], [0, 0.7, 0], 0.03, steel);
  dish.geo(
    new THREE.SphereGeometry(0.55, 14, 5, 0, 6.283, 0, 0.72).rotateX(-2.1).translate(0, 1.15, -0.32),
    white,
  );
  dish.rod([0, 0.65, 0.05], [0, 1.08, 0.5], 0.015, iron, 4);
  const ant = T('aerial')
    .rod([0, 0, 0], [0, 2.7, 0], 0.022, steel, 5)
    .rod([-0.7, 2.5, 0], [0.7, 2.5, 0], 0.014, steel, 4);
  for (let i = 0; i < 7; i++)
    ant.rod(
      [-0.6 + i * 0.2, 2.5, -0.34 + i * 0.025],
      [-0.6 + i * 0.2, 2.5, 0.34 - i * 0.025],
      0.009,
      steel,
      4,
    );
  const line = T('line')
    .rod([-1.8, 0, 0], [-1.8, 1.8, 0], 0.03, wood, 5)
    .rod([1.8, 0, 0], [1.8, 1.8, 0], 0.03, wood, 5);
  line.rod([-1.8, 1.72, 0], [1.8, 1.72, 0], 0.008, white, 3);
  [red, white, blue, gold, cream].forEach((c, i) =>
    line.box(-1.5 + i * 0.62, -1.02 + i * 0.62, 0.9 + (i % 2) * 0.25, 1.73, -0.012, 0.012, c, 'fbu'),
  );
  // rings, lid and feed pipe of a water tank
  const tank = T('tank');
  for (const y of [0.55, 0.85, 1.15, 1.45])
    tank.geo(new THREE.TorusGeometry(0.655, 0.03, 5, 18).rotateX(1.571).translate(0, y, 0), dark);
  tank
    .cyl(0, 1.86, 0, 0.2, 0.17, 0.07, dark)
    .rod([0.72, 0, 0], [0.72, 1.6, 0], 0.03, tube, 5)
    .rod([0.72, 1.6, 0], [0.5, 1.6, 0], 0.03, tube, 5);
  // ---- on the footpath and in the street
  const pb = T('postbox').cyl(0, 0, 0, 0.27, 0.27, 0.12, dark, 16).cyl(0, 0.12, 0, 0.23, 0.23, 1.2, red, 16);
  pb.cyl(0, 1.32, 0, 0.28, 0.28, 0.06, red, 16).ball(0, 1.38, 0, 0.25, red, 1, 0.45, 1, 14);
  pb.box(-0.12, 0.12, 1.12, 1.16, 0.2, 0.245, dark)
    .box(-0.09, 0.09, 0.8, 0.98, 0.2, 0.24, white)
    .box(-0.13, 0.13, 0.35, 0.72, 0.18, 0.236, red);
  const fb = T('feeder');
  box(fb, 0, 0, 0, 1, 0.12, 0.46, conc);
  box(fb, 0, 0.12, 0, 0.92, 1.05, 0.38, tin);
  box(fb, 0, 1.17, 0, 1, 0.05, 0.46, tin);
  fb.box(-0.01, 0.01, 0.16, 1.13, 0.19, 0.2, dark, 'f')
    .box(0.05, 0.09, 0.62, 0.74, 0.19, 0.22, dark)
    .box(-0.32, -0.14, 0.7, 0.88, 0.19, 0.197, gold, 'f');
  for (let i = 0; i < 4; i++)
    for (const s of [-0.24, 0.24])
      fb.box(s - 0.13, s + 0.13, 0.26 + i * 0.05, 0.28 + i * 0.05, 0.19, 0.205, dark, 'ftu');
  const bin = T('bin')
    .cyl(0, 0.12, 0, 0.19, 0.24, 0.6, green, 12)
    .geo(new THREE.TorusGeometry(0.24, 0.022, 5, 14).rotateX(1.571).translate(0, 0.72, 0), green);
  bin
    .rod([-0.3, 0, 0], [-0.3, 0.8, 0], 0.025, iron)
    .rod([0.3, 0, 0], [0.3, 0.8, 0], 0.025, iron)
    .rod([-0.3, 0.5, 0], [0.3, 0.5, 0], 0.018, iron);
  // a hand pump for water, common on Kolkata footpaths
  const hp = T('pump');
  box(hp, 0, 0, 0.15, 0.9, 0.07, 1, conc);
  hp.cyl(0, 0.07, 0, 0.08, 0.075, 0.62, green)
    .cyl(0, 0.69, 0, 0.12, 0.12, 0.26, green)
    .cyl(0, 0.95, 0, 0.14, 0.14, 0.04, green);
  hp.rod([0, 0.78, 0.08], [0, 0.72, 0.34], 0.032, green)
    .rod([0, 0.72, 0.34], [0, 0.62, 0.37], 0.03, green)
    .rod([0, 1.04, 0.06], [0, 0.72, -0.72], 0.022, iron);
  box(hp, 0, 0.95, 0, 0.05, 0.14, 0.09, green);
  hp.geo(new THREE.CylinderGeometry(0.17, 0.12, 0.26, 12, 1, true).translate(0.02, 0.2, 0.4), blue);
  const be = T('bench');
  for (const s of [-0.7, 0.7]) {
    box(be, s, 0, 0, 0.09, 0.42, 0.42, conc);
    box(be, s, 0.42, -0.2, 0.07, 0.42, 0.06, iron);
  }
  for (let i = 0; i < 4; i++) box(be, 0, 0.42, -0.15 + i * 0.11, 1.7, 0.035, 0.085, wood);
  for (let i = 0; i < 3; i++) box(be, 0, 0.55 + i * 0.12, -0.16, 1.7, 0.08, 0.03, wood);
  // ---- a bicycle on its stand
  const by = T('cycle');
  for (const x of [-0.52, 0.52]) {
    by.geo(new THREE.TorusGeometry(0.33, 0.02, 5, 22).translate(x, 0.35, 0), dark);
    by.geo(new THREE.TorusGeometry(0.075, 0.012, 4, 10).translate(x < 0 ? x : 0, 0.35, 0.05), steel);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 6;
      by.rod(
        [x - Math.cos(a) * 0.32, 0.35 - Math.sin(a) * 0.32, 0],
        [x + Math.cos(a) * 0.32, 0.35 + Math.sin(a) * 0.32, 0],
        0.004,
        steel,
        3,
      );
    }
  }
  for (const [a, b] of [
    [
      [-0.52, 0.35],
      [-0.18, 0.82],
    ],
    [
      [-0.52, 0.35],
      [0, 0.35],
    ],
    [
      [0, 0.35],
      [-0.2, 0.9],
    ],
    [
      [0, 0.35],
      [0.37, 0.75],
    ],
    [
      [-0.17, 0.82],
      [0.35, 0.86],
    ],
    [
      [0.52, 0.35],
      [0.33, 0.98],
    ],
  ])
    by.rod([...a, 0], [...b, 0], 0.017, iron, 5);
  by.rod([0.34, 1, -0.27], [0.34, 1, 0.27], 0.014, steel, 5).ball(-0.21, 0.94, 0, 0.09, dark, 1.4, 0.45, 0.8);
  by.rod([0, 0.35, 0.05], [0.1, 0.2, 0.09], 0.012, steel, 4).rod(
    [0, 0.35, -0.05],
    [-0.1, 0.5, -0.09],
    0.012,
    steel,
    4,
  );
  box(by, -0.52, 0.72, 0, 0.36, 0.02, 0.16, steel);
  // ---- a barrow of fruit
  const cart = T('cart');
  box(cart, 0, 0.72, 0, 1.7, 0.07, 0.95, wood);
  for (const s of [-1, 1]) {
    box(cart, 0, 0.79, s * 0.46, 1.7, 0.1, 0.04, blue);
    box(cart, s * 0.84, 0.79, 0, 0.04, 0.1, 0.95, blue);
    for (const x of [-0.5, 0.5]) {
      cart.geo(new THREE.TorusGeometry(0.29, 0.03, 5, 18).translate(x, 0.32, s * 0.42), dark);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 4;
        cart.rod(
          [x - Math.cos(a) * 0.28, 0.32 - Math.sin(a) * 0.28, s * 0.42],
          [x + Math.cos(a) * 0.28, 0.32 + Math.sin(a) * 0.28, s * 0.42],
          0.008,
          steel,
          3,
        );
      }
      box(cart, x, 0.35, s * 0.36, 0.05, 0.38, 0.05, wood);
    }
    for (const x of [-0.8, 0.8]) cart.rod([x, 0.8, s * 0.44], [x, 2.05, s * 0.44], 0.02, wood, 5);
  }
  cart.quad([-0.95, 2, 0.62], [0.95, 2, 0.62], [-0.95, 2.22, 0], [0.95, 2.22, 0], red);
  cart.quad([0.95, 2, -0.62], [-0.95, 2, -0.62], [0.95, 2.22, 0], [-0.95, 2.22, 0], red);
  [C('#d9791f', S.skin), C('#c92f22', S.skin), C('#d8c13a', S.skin), C('#5f8f35', S.skin)].forEach((c, k) => {
    for (let i = 0; i < 6; i++)
      for (let j = 0; j < 3; j++)
        cart.ball(
          -0.66 + k * 0.42 + (i % 3) * 0.12,
          0.84 + (i > 2 ? 0.045 : 0),
          -0.3 + j * 0.24 + (i > 2 ? 0.1 : 0),
          0.066,
          c,
          1,
          1,
          1,
          5,
        );
  });
  // ---- goods in front of a shop: sacks, crates, stools, tins
  const go = T('sacks');
  for (const [x, z] of [
    [-0.42, 0.3],
    [0.05, 0.32],
    [0.5, 0.29],
  ]) {
    go.ball(x, 0.27, z, 0.25, sack, 0.9, 1.12, 0.85, 9);
    go.geo(new THREE.TorusGeometry(0.17, 0.035, 5, 10).rotateX(1.571).translate(x, 0.5, z), sack);
    go.ball(x, 0.49, z, 0.16, x < 0 ? cream : x < 0.3 ? gold : clay, 1, 0.45, 1, 8);
  }
  const cr = T('crates');
  for (const [x, y, z, r] of [
    [-0.35, 0, 0.27, 0],
    [0.25, 0, 0.26, 0],
    [-0.3, 0.32, 0.25, 0.1],
  ]) {
    for (let i = 0; i < 3; i++) box(cr, x + r, y + 0.02 + i * 0.1, z, 0.5, 0.075, 0.36, i & 1 ? wood : sack);
    box(cr, x + r, y, z, 0.42, 0.3, 0.3, dark);
  }
  const st = T('stool');
  for (const x of [-0.35, 0.35]) {
    box(st, x, 0.42, 0.45, 0.34, 0.035, 0.26, wood);
    for (const a of [-0.13, 0.13])
      for (const b of [-0.09, 0.09])
        st.rod([x + a, 0, 0.45 + b], [x + a * 0.9, 0.42, 0.45 + b], 0.015, wood, 4);
  }
  // ---- a street dog, asleep
  const dg = C('#a9793f', S.hair);
  T('dog')
    .ball(0, 0.13, 0, 0.15, dg, 1.9, 0.85, 1.05, 10)
    .ball(0.3, 0.12, 0.1, 0.09, dg, 1.15, 0.9, 0.9)
    .ball(0.4, 0.09, 0.14, 0.05, dg, 1.3, 0.8, 0.8)
    .ball(0.455, 0.095, 0.16, 0.017, dark)
    .rod([0.24, 0.17, 0.05], [0.25, 0.23, 0.03], 0.02, dg, 4)
    .rod([0.3, 0.17, 0.15], [0.31, 0.23, 0.16], 0.02, dg, 4)
    .rod([-0.26, 0.1, 0.05], [-0.16, 0.04, 0.24], 0.022, dg, 5)
    .rod([-0.16, 0.04, 0.24], [0.02, 0.03, 0.26], 0.016, dg, 5)
    .rod([0.12, 0.05, 0.12], [0.3, 0.03, 0.24], 0.025, dg, 5);
  // ---- an iron cage round a young tree; a kerb-side post
  const cg = T('guard');
  for (let i = 0; i < 10; i++) {
    const a = i * 0.6283;
    cg.rod(
      [Math.cos(a) * 0.52, 0, Math.sin(a) * 0.52],
      [Math.cos(a) * 0.52, 1.25, Math.sin(a) * 0.52],
      0.014,
      iron,
      4,
    );
  }
  for (const y of [0.18, 0.7, 1.22])
    cg.geo(new THREE.TorusGeometry(0.52, 0.018, 4, 20).rotateX(1.571).translate(0, y, 0), iron);
  T('post')
    .cyl(0, 0, 0, 0.09, 0.075, 0.8, white, 10)
    .cyl(0, 0.52, 0, 0.086, 0.084, 0.14, red, 10)
    .ball(0, 0.82, 0, 0.09, iron);
  // ---- lids and gratings, flush with the street
  const mh = T('manhole')
    .cyl(0, 0, 0, 0.36, 0.36, 0.012, conc, 18)
    .cyl(0, 0.004, 0, 0.3, 0.3, 0.014, iron, 18);
  for (let i = -2; i <= 2; i++)
    for (let j = -2; j <= 2; j++)
      if (i * i + j * j < 7)
        mh.box(i * 0.1 - 0.03, i * 0.1 + 0.03, 0.018, 0.025, j * 0.1 - 0.03, j * 0.1 + 0.03, steel);
  const gr = T('grate').box(-0.36, 0.36, 0, 0.012, -0.2, 0.2, dark);
  for (let i = 0; i < 8; i++) gr.box(-0.33 + i * 0.088, -0.28 + i * 0.088, 0.01, 0.028, -0.18, 0.18, steel);
  // ---- 0.75 m of railway: a sleeper, two rails with their foot, four clips
  const sl = T('sleeper');
  box(sl, 0, 0, 0, 0.24, 0.09, 2.6, conc);
  for (const s of [-0.838, 0.838]) {
    box(sl, 0, 0.09, s, 0.75, 0.03, 0.14, steel);
    box(sl, 0, 0.12, s, 0.75, 0.09, 0.03, steel);
    box(sl, 0, 0.2, s, 0.75, 0.035, 0.07, white);
    for (const c of [-0.1, 0.1]) box(sl, 0, 0.09, s + c, 0.09, 0.05, 0.06, iron);
  }
  // from further off only the larger things are left
  const big = 'cube bracket pipe tank line dish cart feeder postbox bench unit sleeper'.split(' ');
  for (const k in o) if (!big.includes(k)) ((o[k].J = [...o[k].I, ...o[k].J]), (o[k].I = []));
  return o;
};
let W, F, T;
const near = [];
/** Metres from x, z to the segment s. */
const segd = (x, z, s) => {
  const dx = s.bx - s.ax,
    dz = s.bz - s.az,
    t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - s.ax - dx * t, z - s.az - dz * t);
};
/** Is there room for something r metres wide at x, z beside road rd? */
const room = (x, z, r, rd) =>
  !onRoad(x, z, rd, r) &&
  !overDeck(x, z, r) &&
  !M.wg.near(x, z, r + 0.5, near).some(s => segd(x, z, s) < r) &&
  !M.bg.near(x, z, r).some(b => inside(x, z, b.p));
/** Frames, pipes and roof clutter of one building. o: see fine(). */
function building(S, b, o) {
  const p = b.p,
    n = p.length / 2,
    s = o.orient(p),
    // every house has its own shade
    tint = new THREE.Color().setScalar(0.8 + hash(b.i, 77) * 0.2);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    let ax = p[i * 2],
      az = p[i * 2 + 1],
      bx = p[j * 2],
      bz = p[j * 2 + 1];
    if (s > 0) [ax, bx, az, bz] = [bx, ax, bz, az];
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 1.9) continue;
    const ux = (bx - ax) / l,
      uz = (bz - az) / l,
      nx = -uz,
      nz = ux,
      mx = (ax + bx) / 2,
      mz = (az + bz) / 2;
    // the coping on the parapet
    if (b.f > 1) S.add(T.cube, mx, b.h - 0.02, mz, ux, uz, l + 0.16, 0.09, 0.34, stone);
    if (!b.st || l < 3) continue;
    const r = nearRoad(mx + nx * 3, mz + nz * 3, 4, 22);
    if (!r || r.d > r.r.w / 2 + 9) continue;
    const face = (r.x - mx) * nx + (r.z - mz) * nz;
    if (face < 0) continue;
    const bays = Math.max(1, Math.round(l / 3.2)),
      bw = l / bays,
      free = face - r.r.w / 2,
      g = o.gtile(b, i),
      at = (k, out) => [ax + ux * k * bw + nx * out, az + uz * k * bw + nz * out];
    for (let k = 0; k < bays; k++) {
      const [x, z] = at(k, 0),
        q = g < 11 ? F.shop : F[g];
      if (q) S.add(q, x, 0, z, ux, uz, bw, 1, 1, tint);
      // the walls are a little less than a whole number of floors high
      for (let f = 1; f < b.f && f < 9 && f * H + H < b.h + 0.2; f++) {
        S.add(W[b.s], x, f * H, z, ux, uz, bw, 1, 1, tint);
        if (b.s == 3 && hash(b.i + f * 5, k + i * 9) < 0.45) S.add(T.unit, x, f * H, z, ux, uz, bw);
        const kind = o.bay(b, i, k, f);
        if (kind == 1) {
          for (const e of [0.12, 0.88]) {
            const [X, Z] = at(k + e, 0);
            S.add(T.bracket, X, f * H, Z, ux, uz, 1, 1, 1, tint);
          }
          for (const e of [0.2, 0.5, 0.78])
            if (hash(b.i + k * 7, f + e * 10) < 0.3) {
              const [X, Z] = at(k + e, 0.72);
              S.add(T.pot, X, f * H + 0.09, Z);
            }
        } else if (kind == 2) {
          const [X, Z] = at(k + 0.5, 0.5);
          S.add(T.fan, X + ux * 0.9, f * H + 0.77, Z + uz * 0.9, ux, uz);
        }
      }
      // ---- what stands in front
      const h = hash(b.i * 3 + k, i + 71);
      if (g < 11 && free > 1.6 && h < 0.42) {
        const [X, Z] = at(k + 0.25 + h, 0.32);
        S.add(h < 0.16 ? T.sacks : h < 0.3 ? T.crates : T.stool, X, 0, Z, ux, uz);
      } else if (g > 10 && g < 13 && h < 0.2 && free > 1) {
        const [X, Z] = at(k + 0.94, 0.3);
        S.add(T.pot, X, 0, Z, ux, uz, 1.5, 1.5, 1.5);
      }
    }
    // ---- a rain pipe down one corner, cables under the first floor, meters
    if (b.s != 4 && b.s != 2) {
      const [X, Z] = at(0, 0);
      for (let f = 0; f * H < b.h - 1.2; f++)
        S.add(T.pipe, X + ux * 0.16, f * H, Z + uz * 0.16, ux, uz, 1, Math.min(1, (b.h - 1 - f * H) / H));
    }
    if (b.s != 4 && b.f > 1) S.add(T.cable, mx, 3.42, mz, ux, uz, l - 0.3);
    if (b.s != 4 && hash(b.i, i + 5) < 0.6) S.add(T.meter, bx - ux * 0.35, 1.5, bz - uz * 0.35, ux, uz);
  }
  // ---- roof. The tanks stand where detail() in city.js puts them
  if (b.r < 4 || b.f < 2) return;
  const y = b.h - 0.9,
    qx = b.c[0] + (hash(b.i, 1) - 0.5) * b.r * 0.5,
    qz = b.c[1] + (hash(b.i, 2) - 0.5) * b.r * 0.5;
  if (inside(qx, qz, p))
    for (let k = 0; k < 1 + ((hash(b.i, 6) * 2) | 0); k++)
      if (inside(qx - 1.4 * k, qz + 2.4, p)) S.add(T.tank, qx - 1.4 * k, y, qz + 2.4);
  const kinds = [T.dish, T.aerial, T.line, T.pot];
  for (let k = 0; k < 5; k++) {
    if (hash(b.i, k + 90) > 0.55) continue;
    const a = hash(b.i, k + 50) * 6.283,
      d = b.r * (0.25 + 0.4 * hash(b.i, k + 60)),
      x = b.c[0] + Math.cos(a) * d,
      z = b.c[1] + Math.sin(a) * d;
    if (inside(x, z, p) && inside(x + 1.8, z, p) && inside(x - 1.8, z, p)) S.add(kinds[k % 4], x, y, z);
  }
}
/** Lids, gratings and street furniture along the roads that cross the square. */
function street(S, [x0, z0, x1, z1]) {
  const mine = (x, z) => x >= x0 && x < x1 && z >= z0 && z < z1,
    rad = Math.hypot(x1 - x0, z1 - z0) / 2,
    // a copy, because the tests below use the same grid
    segs = [...M.rg.near((x0 + x1) / 2, (z0 + z1) / 2, rad, [])];
  for (const s of segs) {
    const r = s.r;
    if (r.c > 3 || r.b || r.e) continue;
    const l = Math.hypot(s.bx - s.ax, s.bz - s.az),
      dx = (s.bx - s.ax) / l,
      dz = (s.bz - s.az) / l;
    if (l < 6) continue;
    for (let t = 3 + hash(s.ax, s.az) * 5; t < l - 2; t += 7.5) {
      const h = hash(s.ax + t, s.az),
        cx = s.ax + dx * t,
        cz = s.az + dz * t;
      if (h < 0.16 && mine(cx, cz) && !onRoad(cx, cz, r, 0.5) && !overDeck(cx, cz, 0.5)) {
        const o = (h * 6 - 0.5) * r.w * 0.5;
        S.add(T.manhole, cx - dz * o, 0.004, cz + dx * o, dx, dz);
      }
      for (const o of [-1, 1]) {
        const k = hash(s.ax + t * o, s.az + 7),
          // d: metres from the middle of the road
          put = (m, d, w, turn = 1) => {
            const x = cx - dz * o * d,
              z = cz + dx * o * d;
            // its front, +z, looks at the road
            if (mine(x, z) && room(x, z, w, r)) S.add(m, x, 0, z, dx * -o * turn, dz * -o * turn);
          };
        if (hash(t, s.bx + o) < 0.22) {
          const d = r.w / 2 - 0.32,
            x = cx - dz * o * d,
            z = cz + dx * o * d;
          if (mine(x, z) && !onRoad(x, z, r, 0.4) && !overDeck(x, z, 0.4))
            S.add(T.grate, x, 0.004, z, dx, dz);
        }
        const e = r.w / 2 + 0.55,
          back = r.w / 2 + (r.c <= 1 ? 2.75 : 1.65);
        if (k < 0.05) put(T.feeder, back, 0.6);
        else if (k < 0.075) put(T.postbox, e, 0.35);
        else if (k < 0.12) put(T.bin, e, 0.35);
        else if (k < 0.15) put(T.pump, back, 0.6);
        else if (k < 0.2) put(T.bench, back, 0.9);
        else if (k < 0.3) put(T.cycle, e, 0.4);
        else if (k < 0.34 && r.c <= 1) put(T.cart, back, 1);
        else if (k < 0.37) put(T.dog, back, 0.4);
        else if (k < 0.45 && r.c <= 1) put(T.post, e, 0.2);
      }
    }
  }
}
/** Sleepers and raised rails, except where a street crosses. */
function railway(S, [x0, z0, x1, z1]) {
  for (const w of [M, ...(M.tiles || [])])
    for (const t of w.rail || [])
      for (let i = 2; i < t.length; i += 2) {
        const [ax, az, bx, bz] = [t[i - 2], t[i - 1], t[i], t[i + 1]];
        if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(az, bz) < z0 || Math.min(az, bz) > z1)
          continue;
        const l = Math.hypot(bx - ax, bz - az),
          n = Math.max(1, Math.round(l / 0.75)),
          dx = (bx - ax) / l,
          dz = (bz - az) / l;
        for (let k = 0; k < n; k++) {
          const x = ax + ((bx - ax) * (k + 0.5)) / n,
            z = az + ((bz - az) * (k + 0.5)) / n;
          if (x < x0 || x >= x1 || z < z0 || z >= z1 || onRoad(x, z, null, 0.6)) continue;
          S.add(T.sleeper, x, 0, z, dx, dz, l / n / 0.75);
        }
      }
}
/**
 * Everything fine in one square.
 * @param {object[]} list its buildings
 * @param {number[]} box x0, z0, x1, z1
 * @param {object} o what city.js knows: orient(outline), gtile(b, i) the ground floor tile of a wall,
 * bay(b, i, k, f) 1 for a balcony, 2 for an air conditioner
 * @returns {THREE.BufferGeometry | null} big: length of the part of its index that is worth drawing from further off
 */
export function fine(list, box, o) {
  W ||= makeBays();
  F ||= makeGround();
  T ||= makeThings();
  const S = new Stamps();
  for (const b of list) if (!b.dead) building(S, b, o);
  street(S, box);
  railway(S, box);
  return S.geo();
}
