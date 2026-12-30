// Small modelled parts of the vehicles that are only drawn close by: window frames, wipers, handles, grilles,
// ladders, mudflaps.
//
// Main export: trim(kind, d) -> one geometry with vertex colours, or null. d is the definition from vehicles.js.
//
// The bodies are curved, so parts are placed by shooting a ray at the body: side(), front() and top() give the
// point on the paint. All sizes in metres, x forward, y up, z to the right.
import * as THREE from 'three';
import { Tpl } from './fine.js';
import { S, surfA } from './surface.js';
const C = (h, s) => Object.assign(new THREE.Color(h), { a: surfA(s) }),
  chrome = C('#c4c8ca', S.metal),
  steel = C('#7d8488', S.metal),
  black = C('#101012', S.rubber),
  rubber = C('#1c1c1f', S.rubber),
  amber = C('#e07a12', S.coat),
  white = C('#e9e6da', S.coat),
  yellow = C('#eab61c', S.coat),
  red = C('#b3261c', S.coat),
  brass = C('#b98a2f', S.metal),
  green = C('#4f8a2c', S.coat),
  wood = C('#4f3019', S.wood);
/** Helpers that draw on the body g. t: the Tpl to add to. */
function tools(g, t) {
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })),
    ray = new THREE.Raycaster(),
    o = new THREE.Vector3(),
    v = new THREE.Vector3(),
    // first place that a ray from a towards b meets
    hit = (a, b) => {
      ray.set(o.set(...a), v.set(...b));
      return ray.intersectObject(m)[0]?.point;
    },
    // each returns [x, y, z], out metres off the paint, or null past the edge of the body
    side =
      (s, out = 0.006) =>
      (x, y) => {
        const p = hit([x, y, s * 9], [0, 0, -s]);
        return p && p.z * s > 0.05 ? [x, y, p.z + s * out] : null;
      },
    front =
      (s, out = 0.006) =>
      (z, y) => {
        const p = hit([s * 9, y, z], [-s, 0, 0]);
        return p && p.x * s > 0.05 ? [p.x + s * out, y, z] : null;
      },
    top =
      (out = 0.006) =>
      (x, z) => {
        const p = hit([x, 9, z], [0, -1, 0]);
        return p && [x, p.y + out, z];
      };
  /** Thin rod along a row of 2D points, laid on the paint by f. It is cut up so that it follows the curve. */
  const line = (f, pts, r, col, step = 0.16) => {
    let a = f(...pts[0]);
    for (let i = 1; i < pts.length; i++) {
      const [p, q] = [pts[i - 1], pts[i]],
        n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step));
      for (let k = 1; k <= n; k++) {
        const b = f(p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n);
        if (a && b) t.rod(a, b, r, col, 4);
        a = b;
      }
    }
  };
  const rect = (f, a0, a1, b0, b1, r, col, step) =>
    line(
      f,
      [
        [a0, b0],
        [a1, b0],
        [a1, b1],
        [a0, b1],
        [a0, b0],
      ],
      r,
      col,
      step,
    );
  /** Raised lip over a wheel. */
  const lip = (f, x, y, r, col) =>
    line(
      f,
      Array.from({ length: 11 }, (_, i) => [
        x - Math.cos((i / 10) * Math.PI) * r,
        y + Math.sin((i / 10) * Math.PI) * r,
      ]),
      0.014,
      col,
      1,
    );
  /** Box round a point: w along x, h up, d along z. */
  const box = (p, w, h, d, col) =>
    p &&
    t.box(p[0] - w / 2, p[0] + w / 2, p[1] - h / 2, p[1] + h / 2, p[2] - d / 2, p[2] + d / 2, col, 'fbtulr');
  return { side, front, top, line, rect, lip, box };
}
/** Mudflaps behind the rear wheels, axles and an exhaust pipe. */
function under(t, k, d, len) {
  const [f, r, rad, tr, w] = d.wheels;
  for (const s of [-1, 1]) k.box([r - rad - 0.1, rad * 0.95, s * tr], 0.015, rad * 1.1, w * 1.25, rubber);
  t.rod([r, rad, -tr], [r, rad, tr], 0.045, black).ball(r, rad, 0, 0.12, black);
  if (!d.trike) t.rod([f, rad, -tr], [f, rad, tr], 0.035, black);
  t.rod([r + 0.5, rad * 0.75, 0.3], [-len / 2 - 0.05, rad * 0.75, 0.3], 0.028, steel, 8);
  t.cyl(r - 0.35, rad * 0.6, 0.3, 0.07, 0.07, 0.1, steel);
}
/** Trim that both cars share. o: win, doors, han, by as in carArt(), and gt, ws: height of grille and windscreen. */
function car(t, k, d, o) {
  for (const s of [-1, 1]) {
    const f = k.side(s, 0.004);
    for (const w of o.win) k.line(f, [...w, w[0]], 0.011, chrome, 0.12);
    // gaps round the doors, handles with their key hole, a strip along the side
    for (const x of o.doors)
      k.line(
        k.side(s, -0.001),
        [
          [x, 0.36],
          [x, 1],
        ],
        0.005,
        black,
      );
    for (const x of o.han) {
      const p = k.side(s, 0.03)(x + 0.07, 0.87);
      k.box(p, 0.15, 0.022, 0.016, chrome);
      if (p) {
        k.box([p[0] - 0.06, p[1], p[2] - s * 0.018], 0.02, 0.02, 0.04, chrome);
        k.box([p[0] + 0.06, p[1], p[2] - s * 0.018], 0.02, 0.02, 0.04, chrome);
      }
    }
    k.line(
      f,
      [
        [d.wheels[1] + 0.43, 0.42],
        [d.wheels[0] - 0.43, 0.42],
      ],
      0.012,
      chrome,
    );
    for (const x of [d.wheels[0], d.wheels[1]]) k.lip(k.side(s, 0.002), x, d.wheels[2], 0.41, chrome);
    // rain gutter over the doors
    k.line(
      k.side(s, 0.008),
      [
        [-1.15, o.ws + 0.03],
        [0.2, o.ws + 0.06],
      ],
      0.009,
      chrome,
    );
    // indicators front and back
    const a = k.front(1, 0.012)(s * o.iz, o.iy),
      b = k.front(-1, 0.012)(s * o.iz, o.iy + 0.06);
    if (a) t.ball(...a, 0.034, amber, 0.5, 1, 1.3);
    if (b) t.ball(...b, 0.034, amber, 0.5, 1, 1.3);
    // wiper: arm and blade
    const w = k.front(1, 0.022),
      p = w(s * 0.28 - 0.2, o.wb + 0.03),
      q = w(s * 0.28 + 0.06, o.wb + 0.22);
    if (p && q) t.rod(p, q, 0.007, black, 4);
    k.line(
      k.front(1, 0.014),
      [
        [s * 0.28 - 0.1, o.wb + 0.07],
        [s * 0.28 + 0.12, o.wb + 0.3],
      ],
      0.008,
      rubber,
    );
  }
  // frames of the windscreen and the rear window
  for (const s of [-1, 1]) k.rect(k.front(s, 0.004), -o.ww, o.ww, o.wb, o.ws, 0.012, chrome, 0.1);
  // grille: frame and bars
  const g = k.front(1, 0.012);
  k.rect(g, -0.36, 0.36, o.gt - 0.24, o.gt, 0.013, chrome, 0.12);
  for (let i = 1; i < 6; i++)
    k.line(
      g,
      [
        [-0.35, o.gt - i * 0.04],
        [0.35, o.gt - i * 0.04],
      ],
      0.007,
      chrome,
      0.12,
    );
  // bonnet and boot: gaps, a rib down the middle, a badge, the handle of the boot
  const u = k.top(0.002);
  for (const s of [-1, 1])
    k.line(
      u,
      [
        [o.bon[0], s * 0.56],
        [o.bon[1], s * 0.42],
      ],
      0.005,
      black,
    );
  k.line(
    k.top(0.004),
    [
      [o.bon[0], 0],
      [o.bon[1], 0],
    ],
    0.012,
    chrome,
  );
  const bh = k.front(-1, 0.02)(0, 0.78);
  k.box(bh, 0.03, 0.03, 0.22, chrome);
  // aerial and fuel cap
  const an = k.top(0)(o.bon[0] - 0.02, 0.62) || [o.bon[0], 0.95, 0.6];
  t.rod(an, [an[0] - 0.22, an[1] + 0.75, an[2]], 0.005, steel, 4);
  const cap = k.side(-1, 0.008)(-1.62, 0.86);
  if (cap) t.geo(new THREE.CylinderGeometry(0.06, 0.06, 0.016, 14).rotateX(1.571).translate(...cap), chrome);
  // frames of the number plates
  k.rect(k.front(1, 0.01), -0.26, 0.26, 0.355, 0.465, 0.008, black, 0.13);
  k.rect(k.front(-1, 0.01), -0.26, 0.26, 0.575, 0.685, 0.008, black, 0.13);
  under(t, k, d, d.L);
}
const KIND = {
  taxi(t, k, d) {
    car(t, k, d, {
      win: [
        [
          [-1.08, 1.07],
          [-0.92, 1.44],
          [-0.28, 1.5],
          [-0.28, 1.07],
        ],
        [
          [-0.2, 1.07],
          [-0.2, 1.5],
          [0.34, 1.44],
          [0.68, 1.07],
        ],
      ],
      doors: [-1, -0.24, 0.72],
      han: [-0.45, 0.42],
      gt: 0.76,
      ws: 1.44,
      wb: 1.12,
      ww: 0.53,
      iz: 0.6,
      iy: 0.55,
      bon: [1.02, 1.95],
    });
    // frame of the roof sign and its feet
    for (const z of [-0.27, 0.27]) k.box([-0.1, 1.71, z], 0.22, 0.18, 0.02, black);
    for (const z of [-0.2, 0.2]) k.box([-0.1, 1.63, z], 0.16, 0.03, 0.05, black);
    // roof rack
    const f = k.top(0.07);
    for (const x of [-0.95, -0.7, -0.45, 0.15, 0.35])
      k.line(
        f,
        [
          [x, -0.5],
          [x, 0.5],
        ],
        0.011,
        steel,
        0.25,
      );
    for (const s of [-1, 1]) {
      k.line(
        f,
        [
          [-1, s * 0.5],
          [0.4, s * 0.5],
        ],
        0.014,
        steel,
        0.2,
      );
      for (const x of [-0.95, -0.45, 0.35]) {
        const p = f(x, s * 0.5);
        if (p) t.rod(p, [p[0], p[1] - 0.09, p[2]], 0.012, steel, 4);
      }
    }
  },
  car(t, k, d) {
    car(t, k, d, {
      win: [
        [
          [-1.45, 1],
          [-1.35, 1.32],
          [-0.62, 1.4],
          [-0.62, 1],
        ],
        [
          [-0.52, 1],
          [-0.52, 1.4],
          [0.12, 1.37],
          [0.72, 1],
        ],
      ],
      doors: [-1.3, -0.56, 0.74],
      han: [-0.85, 0],
      gt: 0.6,
      ws: 1.34,
      wb: 1.02,
      ww: 0.52,
      iz: 0.5,
      iy: 0.46,
      bon: [1.12, 1.7],
    });
    // mirrors and bumpers
    for (const s of [-1, 1]) {
      t.ball(0.66, 1.03, s * 0.88, 0.085, black, 0.6, 0.8, 1).rod(
        [0.68, 0.98, s * 0.74],
        [0.66, 1.01, s * 0.86],
        0.02,
        black,
      );
      k.line(
        k.front(s, 0.03),
        [
          [-0.6, 0.4],
          [0.6, 0.4],
        ],
        0.05,
        rubber,
        0.1,
      );
    }
  },
  auto(t, k, d) {
    for (const s of [-1, 1]) {
      const f = k.side(s, 0.012);
      // frame of the open side, a rail to hold, the edge of the hood with its press studs
      k.rect(f, -0.72, 0.4, 0.64, 1.42, 0.016, black);
      t.rod([-0.16, 0.66, s * 0.66], [-0.16, 1.44, s * 0.62], 0.014, chrome);
      for (let i = 0; i < 9; i++) {
        const p = k.side(s, 0.006)(-1.15 + i * 0.19, 1.47);
        if (p) t.ball(...p, 0.013, chrome, 1, 1, 0.6, 6);
      }
      for (let i = 0; i < 4; i++)
        k.line(
          k.side(s, 0.002),
          [
            [-1 + i * 0.32, 1.46],
            [-1 + i * 0.32, 1.66],
          ],
          0.007,
          black,
        );
      // mirror on a stalk
      t.rod([0.72, 1.12, s * 0.42], [0.8, 1.3, s * 0.68], 0.01, chrome, 5);
      t.geo(
        new THREE.CylinderGeometry(0.075, 0.075, 0.02, 12).rotateZ(1.571).translate(0.8, 1.33, s * 0.7),
        black,
      );
      const a = k.front(1, 0.012)(s * 0.24, 0.8);
      if (a) t.ball(...a, 0.035, amber, 0.6, 1, 1);
      k.line(
        k.side(s, 0.01),
        [
          [-1.2, 0.4],
          [0.5, 0.4],
        ],
        0.018,
        chrome,
      );
    }
    // windscreen frame, one wiper, ring round the headlamp, mudguard, bumper, luggage rail on the roof
    k.rect(k.front(1, 0.006), -0.34, 0.34, 1.1, 1.48, 0.014, black, 0.1);
    k.line(
      k.front(1, 0.02),
      [
        [-0.1, 1.13],
        [0.08, 1.4],
      ],
      0.008,
      rubber,
    );
    t.geo(new THREE.TorusGeometry(0.12, 0.016, 6, 18).rotateY(1.571).translate(1.25, 0.85, 0), chrome);
    t.geo(
      new THREE.CylinderGeometry(0.29, 0.29, 0.17, 14, 1, true, 0.2, 2.6)
        .rotateX(1.571)
        .translate(1, 0.22, 0),
      black,
    );
    t.rod([1.32, 0.42, -0.22], [1.32, 0.42, 0.22], 0.022, chrome);
    for (const z of [-0.09, 0.09]) t.rod([1.1, 0.5, z], [1.32, 0.42, z], 0.014, chrome, 5);
    k.rect(k.top(0.05), -0.95, 0.15, -0.42, 0.42, 0.012, steel, 0.2);
    k.rect(k.front(-1, 0.012), -0.46, 0.46, 1.16, 1.46, 0.014, black, 0.15);
    k.rect(k.front(-1, 0.012), -0.18, 0.18, 0.49, 0.64, 0.008, black, 0.1);
    under(t, k, d, d.L);
  },
  bus(t, k, d) {
    for (const s of [-1, 1]) {
      const f = k.side(s, 0.012);
      // a frame round every window and two bars across it
      for (let i = 0; i < 8; i++) {
        const x = -4.1 + i * 0.86;
        k.rect(f, x, x + 0.74, 1.52, 2.38, 0.017, steel, 0.5);
        for (const y of [1.68, 1.84])
          k.line(
            f,
            [
              [x, y],
              [x + 0.74, y],
            ],
            0.011,
            steel,
            0.5,
          );
        k.line(
          f,
          [
            [x + 0.37, 1.95],
            [x + 0.37, 2.38],
          ],
          0.01,
          steel,
          0.5,
        );
      }
      // door: frame, folding leaves, rails, steps
      k.rect(k.side(s, 0.02), 2.95, 3.7, 0.52, 2.4, 0.025, chrome, 0.6);
      k.line(
        f,
        [
          [3.32, 0.52],
          [3.32, 2.4],
        ],
        0.018,
        steel,
        0.6,
      );
      for (const x of [2.88, 3.78]) t.rod([x, 0.95, s * 1.25], [x, 2.05, s * 1.25], 0.018, brass);
      k.box([3.32, 0.42, s * 1.14], 0.72, 0.05, 0.26, steel);
      // rub rails, rows of rivets, wheel lips, a hatch
      for (const y of [0.72, 1.28])
        k.line(
          f,
          [
            [-4.3, y],
            [2.9, y],
          ],
          0.018,
          y < 1 ? steel : white,
          0.8,
        );
      for (let i = 0; i < 34; i++) {
        const p = k.side(s, 0.004)(-4.2 + i * 0.21, 2.46);
        if (p) t.ball(...p, 0.013, white, 1, 1, 0.5, 5);
      }
      for (const x of [-2.7, 2.6]) k.lip(f, x, 0.48, 0.64, black);
      k.rect(k.side(s, 0.004), -1.4, -0.5, 0.48, 0.68, 0.009, black, 0.5);
      // mirror on its arms, indicators
      t.rod([4.3, 2.2, s * 1.08], [4.62, 2.25, s * 1.36], 0.014, black).rod(
        [4.3, 1.75, s * 1.1],
        [4.62, 1.9, s * 1.36],
        0.014,
        black,
      );
      k.box([4.62, 2.06, s * 1.38], 0.05, 0.42, 0.2, black);
      for (const e of [-1, 1]) {
        const p = k.front(e, 0.014)(s * 0.92, e > 0 ? 1.16 : 1.3);
        if (p) t.ball(...p, 0.055, amber, 0.5, 1, 1);
      }
      // wiper
      k.line(
        k.front(1, 0.03),
        [
          [s * 0.45 - 0.3, 1.44],
          [s * 0.45 + 0.1, 2],
        ],
        0.012,
        rubber,
      );
      // rails along the roof
      t.rod([-3.9, 3.08, s * 0.85], [2.4, 3.08, s * 0.85], 0.02, steel);
      for (let i = 0; i < 6; i++)
        t.rod([-3.9 + i * 1.26, 2.9, s * 0.85], [-3.9 + i * 1.26, 3.08, s * 0.85], 0.016, steel, 4);
    }
    for (let i = 0; i < 9; i++)
      t.rod([-3.9 + i * 0.7875, 3.06, -0.85], [-3.9 + i * 0.7875, 3.06, 0.85], 0.014, steel, 4);
    // ribs of the roof, two air hatches
    for (let i = 0; i < 9; i++)
      k.line(
        k.top(0.004),
        [
          [-4 + i, -0.95],
          [-4 + i, 0.95],
        ],
        0.012,
        steel,
        0.4,
      );
    for (const x of [-2, 1]) k.box([x, 2.99, 0], 0.7, 0.07, 0.6, white);
    // ladder at the back
    for (const z of [0.55, 0.85]) t.rod([-4.62, 0.7, z], [-4.55, 3.05, z], 0.018, steel);
    for (let i = 0; i < 7; i++)
      t.rod(
        [-4.61 + i * 0.01, 0.85 + i * 0.33, 0.55],
        [-4.61 + i * 0.01, 0.85 + i * 0.33, 0.85],
        0.014,
        steel,
        4,
      );
    // grille, middle post of the windscreen, frames
    const g = k.front(1, 0.012);
    k.rect(g, -0.5, 0.5, 0.75, 1.05, 0.02, chrome, 0.3);
    for (let i = 1; i < 5; i++)
      k.line(
        g,
        [
          [-0.5, 0.75 + i * 0.06],
          [0.5, 0.75 + i * 0.06],
        ],
        0.01,
        chrome,
        0.3,
      );
    k.rect(g, -0.94, 0.94, 1.38, 2.4, 0.02, black, 0.2);
    k.line(
      g,
      [
        [0, 1.38],
        [0, 2.4],
      ],
      0.024,
      black,
    );
    k.rect(k.front(-1, 0.012), -0.72, 0.72, 1.62, 2.3, 0.02, black, 0.25);
    for (const z of [-0.8, 0, 0.8]) t.ball(4.585, 0.5, z, 0.025, steel);
    under(t, k, d, d.L);
  },
  tram(t, k) {
    for (const s of [-1, 1]) {
      const f = k.side(s, 0.012);
      for (let i = 0; i < 8; i++) {
        const x = -3.2 + i * 0.8;
        k.rect(f, x, x + 0.68, 1.48, 2.5, 0.018, wood, 0.5);
        k.line(
          f,
          [
            [x, 2.12],
            [x + 0.68, 2.12],
          ],
          0.013,
          wood,
          0.5,
        );
        for (const y of [1.6, 1.72])
          k.line(
            k.side(s, 0.02),
            [
              [x, y],
              [x + 0.68, y],
            ],
            0.009,
            steel,
            0.5,
          );
      }
      // doors: posts, brass rails, two steps
      for (const x of [-3.95, 3.3]) {
        k.rect(f, x, x + 0.62, 0.5, 2.55, 0.024, white, 0.6);
        for (const e of [-0.05, 0.67]) t.rod([x + e, 1, s * 1.09], [x + e, 2.2, s * 1.06], 0.017, brass);
        k.box([x + 0.31, 0.4, s * 1.1], 0.6, 0.04, 0.26, steel);
        k.box([x + 0.31, 0.22, s * 1.16], 0.56, 0.03, 0.22, steel);
      }
      for (const y of [1.33, 2.62])
        k.line(
          f,
          [
            [-4, y],
            [4, y],
          ],
          0.02,
          yellow,
          0.8,
        );
      for (let i = 0; i < 38; i++) {
        const p = k.side(s, 0.004)(-3.2 + i * 0.172, 1.24);
        if (p) t.ball(...p, 0.012, white, 1, 1, 0.5, 5);
      }
      // running gear: axle boxes and leaf springs
      for (const x of [-1.6, 1.6]) {
        k.box([x, 0.36, s * 0.82], 0.2, 0.2, 0.12, steel);
        for (let i = 0; i < 4; i++) k.box([x, 0.5 + i * 0.025, s * 0.82], 0.85 - i * 0.18, 0.02, 0.08, black);
      }
    }
    for (const e of [-1, 1]) {
      const f = k.front(e, 0.014);
      // frames, wiper, lamp ring, bumper, coupling, the guard that hangs in front of the wheels
      k.rect(f, -0.58, 0.58, 1.48, 2.42, 0.022, black, 0.2);
      k.line(
        f,
        [
          [0, 1.48],
          [0, 2.42],
        ],
        0.018,
        black,
      );
      k.rect(f, -0.5, 0.5, 2.55, 2.84, 0.016, brass, 0.2);
      k.line(
        k.front(e, 0.03),
        [
          [-0.42, 1.54],
          [-0.2, 2.1],
        ],
        0.011,
        rubber,
      );
      t.geo(new THREE.TorusGeometry(0.19, 0.022, 6, 20).rotateY(1.571).translate(e * 4.31, 1, 0), brass);
      k.box([e * 4.34, 0.62, 0], 0.09, 0.16, 1.3, black);
      k.box([e * 4.45, 0.45, 0], 0.4, 0.1, 0.12, steel);
      for (let i = 0; i < 9; i++)
        t.rod([e * 4.2, 0.45, -0.6 + i * 0.15], [e * 4.42, 0.14, -0.6 + i * 0.15], 0.012, steel, 4);
      t.rod([e * 4.42, 0.14, -0.62], [e * 4.42, 0.14, 0.62], 0.016, steel);
    }
    // roof: ribs, walkway, vents, the base of the trolley pole
    for (let i = 0; i < 9; i++)
      k.line(
        k.top(0.004),
        [
          [-3.8 + i * 0.95, -0.85],
          [-3.8 + i * 0.95, 0.85],
        ],
        0.014,
        white,
        0.4,
      );
    for (const z of [-0.12, 0, 0.12]) k.box([0.4, 3.05, z], 5.6, 0.03, 0.09, wood);
    for (const x of [-3, 0.6, 2.4]) for (const s of [-1, 1]) t.cyl(x, 2.96, s * 0.55, 0.1, 0.13, 0.12, steel);
    t.cyl(-2.7, 2.98, 0, 0.26, 0.2, 0.16, black, 14).cyl(-2.7, 3.1, 0, 0.08, 0.08, 0.14, steel);
  },
  truck(t, k, d) {
    for (const s of [-1, 1]) {
      const f = k.side(s, 0.012);
      k.rect(f, 1.32, 2.27, 1.32, 2, 0.018, chrome, 0.3);
      k.line(
        f,
        [
          [1.2, 0.6],
          [1.2, 2.05],
        ],
        0.007,
        black,
      );
      k.box(k.side(s, 0.03)(1.36, 1.22), 0.16, 0.03, 0.03, chrome);
      k.lip(f, d.wheels[0], d.wheels[2], 0.46, black);
      t.rod([2.4, 1.9, s * 0.9], [2.62, 1.92, s * 1.14], 0.013, black).rod(
        [2.5, 1.45, s * 0.9],
        [2.62, 1.6, s * 1.14],
        0.013,
        black,
      );
      k.box([2.62, 1.76, s * 1.16], 0.04, 0.36, 0.17, black);
      // bolts and hooks on the bed, and a rope from hook to hook
      for (let i = 0; i < 5; i++) {
        for (const y of [1.02, 1.22, 1.42]) t.ball(-2.7 + i * 0.88, y, s * 1.045, 0.018, steel, 1, 1, 0.6, 5);
        k.box([-2.7 + i * 0.88, 0.86, s * 1.02], 0.05, 0.1, 0.05, steel);
        if (i) t.rod([-3.58 + i * 0.88, 0.88, s * 1.06], [-2.7 + i * 0.88, 1.5, s * 1.06], 0.012, yellow, 4);
      }
      // side guard, box under the bed, steps
      for (const y of [0.42, 0.58]) t.rod([-1.1, y, s * 0.92], [0.9, y, s * 0.92], 0.018, white);
      for (const x of [-1, -0.1, 0.8]) t.rod([x, 0.4, s * 0.92], [x, 0.8, s * 0.92], 0.016, steel);
      k.box([1.75, 0.36, s * 0.93], 0.4, 0.04, 0.14, steel);
      const p = k.front(1, 0.014)(s * 0.72, 1.06);
      if (p) t.ball(...p, 0.05, amber, 0.5, 1, 1);
      k.line(
        k.front(1, 0.03),
        [
          [s * 0.4 - 0.25, 1.5],
          [s * 0.4 + 0.1, 1.9],
        ],
        0.011,
        rubber,
      );
    }
    t.geo(new THREE.CylinderGeometry(0.2, 0.2, 0.7, 14).rotateZ(1.571).translate(0.4, 0.5, 0.72), steel);
    t.geo(new THREE.TorusGeometry(0.26, 0.09, 8, 18).rotateX(1.571).translate(-2.2, 0.48, 0), rubber);
    // frame round the lettering, windscreen, bumper
    const g = k.front(1, 0.014);
    k.rect(g, -0.45, 0.45, 0.72, 1.12, 0.02, chrome, 0.2);
    k.rect(g, -0.74, 0.74, 1.42, 1.99, 0.018, black, 0.15);
    k.line(
      g,
      [
        [0, 1.42],
        [0, 1.99],
      ],
      0.02,
      black,
    );
    k.box([2.86, 0.48, 0], 0.09, 0.17, 1.86, white);
    for (let i = 0; i < 6; i++) k.box([2.907, 0.48, -0.75 + i * 0.3], 0.01, 0.17, 0.12, red);
    // the painted board over the cab, with a row of points
    k.box([2, 2.32, 0], 0.06, 0.26, 1.7, yellow);
    for (let i = 0; i < 9; i++)
      t.geo(new THREE.ConeGeometry(0.07, 0.16, 4).translate(2, 2.52, -0.76 + i * 0.19), i & 1 ? red : green);
    for (let i = 0; i < 5; i++) t.ball(2.04, 2.32, -0.6 + i * 0.3, 0.05, i & 1 ? white : red, 0.4, 1, 1);
    // a lemon and green chillies on a string, against bad luck
    t.rod([2.93, 0.46, 0.2], [2.93, 0.16, 0.2], 0.004, black, 3).ball(
      2.93,
      0.37,
      0.2,
      0.032,
      yellow,
      1,
      1.2,
      1,
    );
    for (let i = 0; i < 4; i++)
      t.rod([2.93, 0.31 - i * 0.03, 0.17], [2.93, 0.3 - i * 0.03, 0.24], 0.008, green, 4);
    under(t, k, d, d.L);
  },
  rick(t, k) {
    // hubs, axle, springs, foot board, mudguards, bell, the bar between the shafts, ribs and fringe of the hood
    t.rod([-0.2, 0.64, -0.6], [-0.2, 0.64, 0.6], 0.028, black);
    for (const s of [-1, 1]) {
      t.geo(
        new THREE.CylinderGeometry(0.07, 0.07, 0.12, 12).rotateX(1.571).translate(-0.2, 0.64, s * 0.53),
        brass,
      );
      t.geo(new THREE.TorusGeometry(0.62, 0.014, 5, 30).translate(-0.2, 0.64, s * 0.55), black);
      t.geo(
        new THREE.TorusGeometry(0.69, 0.012, 4, 14, 1.9).rotateZ(0.62).translate(-0.2, 0.64, s * 0.52),
        steel,
      );
      for (let i = 0; i < 3; i++)
        k.box([-0.2, 0.72 + i * 0.025, s * 0.32], 0.6 - i * 0.14, 0.018, 0.06, black);
      t.rod([-0.55, 1.18, s * 0.42], [0.15, 1.18, s * 0.42], 0.022, brass).rod(
        [0.15, 1.18, s * 0.42],
        [0.18, 0.9, s * 0.42],
        0.018,
        brass,
      );
    }
    k.box([0.45, 0.62, 0], 0.4, 0.035, 0.6, wood);
    t.rod([0.2, 0.86, -0.25], [0.35, 0.62, -0.25], 0.016, black).rod(
      [0.2, 0.86, 0.25],
      [0.35, 0.62, 0.25],
      0.016,
      black,
    );
    t.rod([1.95, 0.98, -0.37], [1.95, 0.98, 0.37], 0.026, wood).ball(1.95, 0.92, 0.3, 0.045, brass);
    for (const z of [-0.45, -0.15, 0.15, 0.45])
      t.geo(new THREE.TorusGeometry(0.625, 0.014, 4, 16, 2.2).rotateZ(1.05).translate(-0.15, 1.4, z), brass);
    for (let i = 0; i < 9; i++)
      t.rod([-0.22 + 0.3, 0.92, -0.32 + i * 0.08], [0.08, 0.84, -0.32 + i * 0.08], 0.01, yellow, 4);
  },
};
KIND.rival = KIND.car;
const made = {};
/** The trim of a kind, made once. d.parts[0] holds the painted body. */
export function trim(kind, d) {
  if (kind in made) return made[kind];
  if (!KIND[kind]) return (made[kind] = null);
  const t = new Tpl();
  KIND[kind](t, tools(d.parts[0][0], t), d);
  return (made[kind] = t.make());
}
