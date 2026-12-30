// The shapes of people: head, hair, hands, clothes, all sculpted in code at load. gait.js moves them, people.js
// draws them.
//
// Exports: body(kind, q) makes one figure, 1.75 m tall with its feet at 0, facing +z. Its right side is x below 0.
//
// Every corner carries, besides its place and normal:
//   zb = zone, bone a, bone b, share of bone b. Two bones per corner keep knees, elbows and waists round
//   zo = option, openness, thinness. option: 0 everybody has it, others only some, see OPT. openness: 1 in the
//     open, less in creases where little light comes. thinness: how much light shines through, as in an ear
// Zones pick colour and material: 0 skin, 1 top, 2 bottom, 3 hair, 4 white, 5 dark, 6 red, 7 darker skin, 8 gold,
//   9 spectacles, 10 cloth bag
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { B } from './gait.js';
/** Parts that only some people have. people.js decides who. */
export const OPT = { specs: 1, bag: 2, open: 3, plait: 4, tache: 5, beard: 6, shades: 7, chain: 8, scarf: 9 };
const { min, max, abs, sin, cos, PI, exp, hypot, pow, sign, floor, round } = Math,
  sat = v => max(0, min(1, v)),
  sm = (a, b, v) => {
    const t = sat((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  },
  /** A bell: 1 at x = m, falling off over s. */
  bell = (x, m, s) => exp(-(((x - m) / s) ** 2)),
  mix = (a, b, t) => a + (b - a) * t;
// detail: 2 close by, 1 across the street, 0 far away
let Q = 2;
/** Smooth curve through the numbers in rows a, at row t (0 .. a.length - 1), for column c. */
const cat = (a, t, c) => {
  const n = a.length - 1,
    i = min(n - 1, floor(t)),
    f = t - i,
    v = k => a[max(0, min(n, k))][c] ?? 0,
    [p, q, r, s] = [v(i - 1), v(i), v(i + 1), v(i + 2)];
  return q + 0.5 * f * (r - p + f * (2 * p - 5 * q + 4 * r - s + f * (3 * (q - r) + s - p)));
};
/** A mesh from rows of points: P(i, j) gives [x, y, z] for column i of n and row j of m. wrap: closed all round. */
const grid = (n, m, P, wrap = true) => {
  const p = [],
    I = [];
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) p.push(...P(i, j));
  for (let j = 1; j < m; j++)
    for (let i = 0; i < n - (wrap ? 0 : 1); i++) {
      const a = (j - 1) * n + i,
        b = (j - 1) * n + ((i + 1) % n),
        c = j * n + i,
        d = j * n + ((i + 1) % n);
      I.push(a, c, b, b, c, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
};
/**
 * A smooth body through ovals, bottom to top. Each oval is [height, half width, half depth, z and x of its centre].
 * N: sides, M: steps between two ovals, both for full detail. o.e: 2 an ellipse, more is boxier.
 * o.f(a, y): a factor on the radius, for folds. a = PI / 2 is the front.
 */
const loft = (st, N = 16, M = 3, o = {}) => {
  N = max(5, round(N * [0.36, 0.62, 1][Q]));
  M = max(1, round(M * [0.3, 0.6, 1][Q]));
  if (!Q && st.length > 5) st = st.filter((_, i) => i % 2 == 0 || i == st.length - 1);
  const e = 2 / (o.e || 2);
  return grid(N, (st.length - 1) * M + 1, (i, j) => {
    const t = j / M,
      a = (i / N) * 2 * PI,
      c = cos(a),
      s = sin(a),
      y = cat(st, t, 0),
      f = o.f && Q ? o.f(a, y) : 1;
    return [
      cat(st, t, 4) + sign(c) * pow(abs(c), e) * max(0.0005, cat(st, t, 1)) * f,
      y,
      cat(st, t, 3) + sign(s) * pow(abs(s), e) * max(0.0005, cat(st, t, 2)) * f,
    ];
  });
};
/** A ball of radius r at x, y, z, stretched by sx, sy, sz. */
const ball = (r, x, y, z, sx = 1, sy = 1, sz = 1, n = 12) => {
  n = max(6, round(n * [0.5, 0.7, 1][Q]));
  return new THREE.SphereGeometry(r, n, max(4, (n * 0.75) | 0)).scale(sx, sy, sz).translate(x, y, z);
};
/** A ring of radius r and thickness t, lying flat unless rx says otherwise. */
const hoop = (r, t, x, y, z, rx = PI / 2, sx = 1, sz = 1, n = 18) =>
  new THREE.TorusGeometry(r, t, 5, n).rotateX(rx).scale(sx, 1, sz).translate(x, y, z);
const box = (x, y, z, w, h, d, ry = 0, rz = 0) =>
  new THREE.BoxGeometry(w, h, d).rotateZ(rz).rotateY(ry).translate(x, y, z);
/** Where the front of a body made of the ovals st is, at height y and x metres from the middle. */
const front = (st, y, x = 0, e = 2) => {
  let i = 0;
  while (i < st.length - 2 && st[i + 1][0] < y) i++;
  const f = sat((y - st[i][0]) / (st[i + 1][0] - st[i][0])),
    v = c => mix(st[i][c] ?? 0, st[i + 1][c] ?? 0, f);
  return v(3) + v(2) * pow(max(0, 1 - pow(abs(x) / v(1), e)), 1 / e);
};
// ---- which bones hold what. Each function gets a place and returns [bone a, bone b, share of b]
const side = (s, r, l) => (s < 0 ? r : l),
  on = b => () => [b, b, 0],
  torso = (x, y) =>
    y > 1.36 ? [B.chest, B.head, sm(1.4, 1.5, y) * 0.8] : [B.hips, B.chest, sm(0.98, 1.2, y)],
  leg = s => {
    const T = side(s, B.thR, B.thL),
      S = side(s, B.shR, B.shL),
      F = side(s, B.ftR, B.ftL);
    return (x, y) =>
      y > 0.72
        ? [B.hips, T, 1 - sm(0.84, 0.98, y)]
        : y > 0.25
          ? [T, S, 1 - sm(0.43, 0.57, y)]
          : [S, F, 1 - sm(0.085, 0.125, y)];
  },
  arm = s => {
    const U = side(s, B.upR, B.upL),
      L = side(s, B.loR, B.loL),
      H = side(s, B.haR, B.haL);
    return (x, y) =>
      y > 1.22
        ? [B.chest, U, sm(0.135, 0.185, abs(x) + (1.36 - y) * 0.35)]
        : y > 0.95
          ? [U, L, 1 - sm(1.05, 1.15, y)]
          : [L, H, 1 - sm(0.815, 0.86, y)];
  },
  // cloth that hangs over both legs: half way between them in the middle
  drape = (x, y) =>
    y > 0.94
      ? [B.hips, B.chest, sm(0.98, 1.2, y)]
      : y > 0.5
        ? [B.skR, B.skL, sm(-0.11, 0.11, x)]
        : [B.hmR, B.hmL, sm(-0.13, 0.13, x)],
  mane = (x, y) =>
    y > 1.4 ? [B.head, B.hair1, 1 - sm(1.44, 1.56, y)] : [B.hair1, B.hair2, 1 - sm(1.2, 1.36, y)];
// ------------------------------------------------------------------------------------------------ the head
/** Where the skin of the face is, in the direction a (0 is ahead, plus is left) and e (up). W: a woman. */
function skull(a, e, W) {
  const se = sin(e),
    ca = cos(a),
    sa = sin(a),
    f = ca > 0,
    // rounder than a ball: the sides stay full
    r = pow(1 - pow(abs(se), 2.35), 1 / 2.35),
    low = max(0, -se),
    y = 1.62 + se * (se > 0 ? 0.121 : W ? 0.107 : 0.115);
  let x = sa * r * (W ? 0.0765 : 0.0785) * (1 - (W ? 0.2 : 0.13) * low ** 2.4),
    z = ca * r * (f ? 0.087 : 0.099 * (1 - 0.34 * low)) + 0.024 * low ** 1.5;
  // soft cheeks
  x += sign(x) * bell(y, 1.572, 0.03) * (W ? 0.0062 : 0.003) * abs(sa);
  if (f) {
    const X = abs(x),
      k = sm(0.12, 0.6, ca),
      t = sat((1.634 - y) / 0.05);
    let d = 0;
    // nose: a ridge that grows to a round tip, with a wing on each side
    d += (y > 1.584 ? 0.0175 * t ** 1.25 : 0.0168 * bell(y, 1.584, 0.0085)) * bell(x, 0, 0.0082 + 0.0042 * t);
    d += 0.004 * bell(y, 1.636, 0.016) * bell(x, 0, 0.009);
    d += 0.0062 * bell(X, 0.0118, 0.0056) * bell(y, 1.5825, 0.0068);
    // sockets, brow, cheekbones
    d -= 0.0062 * bell(X, 0.031, 0.017) * bell(y, 1.627, 0.012);
    d += (W ? 0.0018 : 0.0036) * bell(X, 0.03, 0.022) * bell(y, 1.648, 0.009);
    d += (W ? 0.0072 : 0.0048) * bell(X, 0.039, 0.021) * bell(y, 1.582, 0.02);
    // lips, the dent above and below them, chin
    d += (W ? 0.0062 : 0.0048) * bell(x, 0, 0.0175) * bell(y, 1.5542, 0.0048);
    d += (W ? 0.0075 : 0.006) * bell(x, 0, 0.015) * bell(y, 1.5435, 0.0056);
    d -= 0.0032 * bell(x, 0, 0.02) * bell(y, 1.5492, 0.0019);
    d -= 0.0016 * bell(x, 0, 0.0034) * bell(y, 1.566, 0.006);
    d -= 0.0022 * bell(X, 0.026, 0.006) * bell(y, 1.5495, 0.007);
    d -= 0.0032 * bell(x, 0, 0.015) * bell(y, 1.5335, 0.005);
    d += 0.0055 * bell(x, 0, 0.0165) * bell(y, 1.5185, 0.0115);
    z += d * k;
  }
  return [x, y, z];
}
/** n steps from lo to hi, closer together where w is large. */
const steps = (n, lo, hi, w) => {
  const K = 400,
    c = [0];
  for (let i = 1; i <= K; i++) c.push(c[i - 1] + w(mix(lo, hi, (i - 0.5) / K)));
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = (c[K] * i) / n,
      j = max(
        1,
        c.findIndex(v => v >= t - 1e-9),
      );
    return mix(lo, hi, (j - 1 + (t - c[j - 1]) / (c[j] - c[j - 1])) / K);
  });
};
/** The hairline: height below which there is no hair, by the angle from straight ahead. */
const LINE = {
  m: [
    [0, 1.697],
    [0.35, 1.701],
    [0.68, 1.698],
    [0.9, 1.676],
    [1.06, 1.652],
    [1.2, 1.612],
    [1.42, 1.606],
    [1.55, 1.64],
    [1.8, 1.632],
    [2.1, 1.575],
    [PI, 1.545],
  ],
  w: [
    [0, 1.703],
    [0.45, 1.692],
    [0.85, 1.664],
    [1.15, 1.63],
    [1.45, 1.6],
    [1.8, 1.565],
    [2.2, 1.535],
    [PI, 1.525],
  ],
};
/** Head, neck, ears, eyes and hair. A(shape, zone, bones, more) adds a part. */
function head(A, W) {
  const n = [14, 30, 54][Q],
    m = [9, 24, 46][Q],
    H = on(B.head),
    az = steps(n, -PI, PI, a => 1 + 2.4 * bell(a, 0, 0.6)),
    el = steps(m, -PI / 2, PI / 2, e => 1 + 2.6 * bell(e, -0.3, 0.42)),
    // rows run from the chin up; columns so that the outside faces out
    P = (i, j, f) => f(az[n - i], el[j]);
  A(
    grid(n, m + 1, (i, j) => P(i, j, (a, e) => skull(a, e, W))),
    0,
    H,
    {
      ao: (x, y, z) => 1 - 0.45 * sm(1.545, 1.505, y) * sm(0.075, 0.02, z),
      thin: (x, y, z) => 0.8 * sm(0.098, 0.112, z),
    },
  );
  const w = W ? 0.041 : 0.051;
  A(
    loft(
      [
        [1.375, w + 0.075, w + 0.03, -0.01],
        [1.402, w + 0.024, w + 0.014, -0.01],
        [1.432, w + 0.009, w + 0.006, -0.009],
        [1.47, w, w, -0.004],
        [1.52, w + 0.002, w + 0.004, 0],
        [1.56, w + 0.004, w + 0.004, 0],
      ],
      20,
      2,
    ),
    0,
    torso,
    { ao: (x, y) => 1 - 0.5 * sm(1.45, 1.53, y) },
  );
  // ---- ears and eyes. The lids and the iris are painted on the eyeball by the shader
  for (const s of [-1, 1]) {
    if (Q) A(ball(0.025, s * 0.0765, 1.607, -0.008, 0.34, 1.2, 0.78, 12), 0, H, { thin: () => 1 });
    if (Q > 1) {
      A(
        hoop(0.0195, 0.0034, 0, 0, 0, 0, 0.78, 1, 16)
          .scale(1, 1.25, 1)
          .rotateY(PI / 2 - s * 0.25)
          .translate(s * 0.084, 1.609, -0.01),
        0,
        H,
        { thin: () => 1 },
      );
    }
    if (Q) {
      const z = skull(0.36, 0.055, W)[2];
      A(ball(0.02, s * 0.031, 1.6275, z - 0.0152, 1.02, 0.72, 1, 26), 0, H);
    }
  }
  // ---- hair: a cap that dives under the skin at the hairline
  const L = LINE[W ? 'w' : 'm'],
    line = b => {
      const a = abs(b);
      let i = 0;
      while (i < L.length - 2 && L[i + 1][0] < a) i++;
      return (
        mix(L[i][1], L[i + 1][1], sm(L[i][0], L[i + 1][0], a)) +
        // short hair ends in uneven points
        (W || !Q
          ? 0
          : (0.0026 * sin(b * 27) + 0.002 * sin(b * 47 + 1)) * sm(1.25, 0.9, a) - 0.004 * bell(b, 0.35, 0.3))
      );
    },
    hn = [12, 28, 76][Q],
    hm = [6, 14, 34][Q],
    e0 = -0.95;
  A(
    grid(hn, hm + 1, (i, j) => {
      const a = PI - (i / hn) * 2 * PI,
        e = mix(e0, PI / 2, j / hm),
        p = skull(a, e, W),
        k = (p[1] - line(a)) / 0.012,
        top = sm(1.68, 1.735, p[1]);
      let t = W
        ? 0.0125 + 0.004 * top - 0.0075 * bell(p[0], 0, 0.0055) * sm(-0.06, 0.02, p[2])
        : 0.0085 +
          0.0125 * top +
          0.0125 * bell(a, 0.3, 0.7) * sm(1.692, 1.722, p[1]) -
          0.0035 * bell(p[0], -0.038, 0.005) * top;
      // locks
      if (Q)
        t +=
          (W ? 0.0006 * sin(a * 26) : 0.0021 * sin(a * 13 + e * 9) + 0.0014 * sin(a * 23 - e * 6)) *
          sm(0, 3, k);
      t = k > 0 ? t * (1 - exp(-k * (W ? 1.4 : 0.75))) : max(-1, k) * 0.007;
      // outwards from the middle of the head
      const d = hypot(p[0], p[1] - 1.63, p[2]) || 1;
      return [p[0] * (1 + t / d), p[1] + ((p[1] - 1.63) * t) / d, p[2] * (1 + t / d)];
    }),
    3,
    H,
  );
  if (W) {
    // ---- long hair, open: down the back, and a lock over the right shoulder
    const wave = (a, y) => 1 + (0.05 * sin(a * 9 + y * 7) + 0.03 * sin(a * 17 - y * 11)) * sm(1.62, 1.3, y);
    A(
      loft(
        [
          [1.0, 0.012, 0.006, -0.15],
          [1.05, 0.052, 0.013, -0.15],
          [1.16, 0.084, 0.02, -0.146],
          [1.3, 0.1, 0.026, -0.136],
          [1.41, 0.099, 0.034, -0.112],
          [1.51, 0.091, 0.044, -0.08],
          [1.6, 0.089, 0.06, -0.052],
          [1.67, 0.07, 0.056, -0.038],
        ],
        44,
        4,
        { f: wave },
      ),
      3,
      mane,
      { opt: OPT.open },
    );
    for (const s of Q ? [-1, 1] : [])
      A(
        loft(
          s < 0
            ? [
                [1.14, 0.004, 0.004, 0.132, -0.078],
                [1.2, 0.017, 0.01, 0.146, -0.082],
                [1.3, 0.024, 0.013, 0.132, -0.09],
                [1.39, 0.023, 0.015, 0.082, -0.09],
                [1.47, 0.018, 0.022, 0.03, -0.084],
                [1.57, 0.014, 0.03, 0.006, -0.079],
                [1.66, 0.012, 0.028, 0.0, -0.07],
              ]
            : [
                [1.34, 0.01, 0.012, -0.085, 0.098],
                [1.42, 0.02, 0.022, -0.055, 0.09],
                [1.5, 0.018, 0.028, -0.022, 0.084],
                [1.58, 0.014, 0.032, -0.004, 0.08],
                [1.66, 0.012, 0.028, 0.0, 0.07],
              ],
          14,
          4,
          { f: wave },
        ),
        3,
        mane,
        { opt: OPT.open },
      );
    // ---- or a plait, with jasmine at the top and a ribbon at the end
    for (let k = 0; k < 3; k++) {
      const st = [],
        n = [6, 22, 46][Q];
      for (let i = 0; i <= n; i++) {
        const t = 1 - i / n,
          // three strands, each going from side to side and over the others
          a = t * 46 + (k * 2 * PI) / 3,
          r = mix(0.0172, 0.0095, t);
        st.push([
          1.555 - t * 0.57,
          r,
          r * 0.86,
          -0.1 - 0.05 * sm(0, 0.3, t) + r * 0.62 * sin(2 * a),
          r * 1.05 * sin(a),
        ]);
      }
      A(loft(st, 9, Q ? 2 : 1), 3, mane, { opt: OPT.plait });
    }
    A(ball(0.018, 0, 0.965, -0.15, 0.9, 1.9, 0.7, 10), 3, mane, { opt: OPT.plait });
    if (Q) {
      A(hoop(0.015, 0.005, 0, 0.995, -0.15, PI / 2, 1, 1, 12), 6, mane, { opt: OPT.plait });
      for (let i = 0; i < (Q > 1 ? 13 : 7); i++) {
        const a = PI * (1.05 + (0.9 * i) / (Q > 1 ? 12 : 6));
        A(
          ball(0.0095, cos(a) * 0.052, 1.585 + sin(a) * 0.03, -0.118 - 0.012 * abs(sin(a)), 1, 1, 1, 7),
          4,
          H,
          {
            opt: OPT.plait,
          },
        );
      }
    }
  } else if (Q) {
    // ---- moustache and beard: shells just off the skin
    // a wide moustache: thin under the nose, full on both sides, its ends a little lower and tapering out
    A(
      grid(
        31,
        7,
        (i, j) => {
          const u = 1 - i / 15,
            w = abs(u),
            v = j / 3 - 1,
            full = pow(max(0, 1 - w ** 2.6), 0.7) * (1 - 0.45 * bell(u, 0, 0.12)),
            y = 1.5645 - 0.0115 * w ** 1.9 + v * 0.0052 * full,
            e = Math.asin((y - 1.62) / 0.115),
            p = skull(u * 0.56, e, false),
            t = 0.0062 * full * (1 - v * v) - 0.0012;
          return [p[0], y, p[2] + t];
        },
        false,
      ),
      3,
      H,
      { opt: OPT.tache },
    );
    A(
      grid(
        30,
        9,
        (i, j) => {
          const a = mix(1.35, -1.35, i / 29),
            v = j / 8,
            e = mix(-1.25, mix(-0.74, -0.18, sm(0.3, 1.2, abs(a))), v),
            p = skull(a, e, false),
            t = 0.0085 * sm(0, 0.12, i / 29) * sm(1, 0.88, i / 29) * sm(1, 0.7, v) - 0.0015;
          return [p[0] * (1 + t * 7), p[1] - t * 0.7, p[2] + t * cos(a)];
        },
        false,
      ),
      3,
      H,
      { opt: OPT.beard },
    );
  }
  // ---- sunglasses, then spectacles
  if (!W)
    for (const s of [-1, 1]) {
      A(ball(0.024, s * 0.032, 1.625, 0.0885, 1, 0.8, 0.62, 14), 9, H, { opt: OPT.shades });
      A(box(s * 0.0715, 1.632, 0.05, 0.003, 0.006, 0.112, s * -0.3), 9, H, { opt: OPT.shades });
      if (s > 0) A(box(0, 1.633, 0.1, 0.018, 0.005, 0.004), 9, H, { opt: OPT.shades });
    }
  if (Q)
    for (const s of [-1, 1]) {
      A(hoop(0.0225, 0.0019, s * 0.032, 1.624, 0.106, 0, 1.1, 1, 22), 9, H, { opt: OPT.specs });
      A(box(s * 0.0715, 1.63, 0.05, 0.0025, 0.004, 0.112, s * -0.3), 9, H, { opt: OPT.specs });
      if (s > 0) A(box(0, 1.628, 0.107, 0.017, 0.0028, 0.003), 9, H, { opt: OPT.specs });
    }
}
// ------------------------------------------------------------------------------------------------ hands, feet
/** A hand: palm, four fingers a little curled, thumb. X: how far out the arm hangs, s: side, k: size. */
function hand(A, s, X, k) {
  const h = arm(s),
    thin = { thin: (x, y) => 0.7 * sm(0.78, 0.72, y) };
  A(
    loft(
      [
        [0.742, 0.011, 0.034, 0.008, X - s * 0.004],
        [0.765, 0.0145, 0.039, 0.008, X],
        [0.8, 0.0165, 0.035, 0.006, X],
        [0.83, 0.0185 * k, 0.025, 0.002, X],
        [0.86, 0.023 * k, 0.027 * k, 0, X],
      ],
      14,
      2,
      { e: 2.3 },
    ),
    0,
    h,
    thin,
  );
  if (!Q) return;
  for (let i = 0; i < 4; i++) {
    const z = 0.0345 - i * 0.0182,
      l = [0.064, 0.074, 0.069, 0.054][i] * k,
      r = [0.0082, 0.0085, 0.0082, 0.0072][i];
    A(
      loft(
        [
          [0.752 - l, 0.002, 0.002, z + 0.004, X - s * 0.026],
          [0.755 - l, r * 0.8, r * 0.75, z + 0.004, X - s * 0.0245],
          [0.754 - l * 0.55, r * 0.95, r * 0.92, z + 0.002, X - s * 0.012],
          [0.758, r * 1.08, r * 1.08, z, X - s * 0.003],
        ],
        8,
        2,
      ),
      0,
      h,
      thin,
    );
  }
  A(
    loft(
      [
        [0.727, 0.002, 0.002, 0.066, X - s * 0.018],
        [0.731, 0.0078, 0.0076, 0.065, X - s * 0.017],
        [0.755, 0.0092, 0.0095, 0.056, X - s * 0.01],
        [0.785, 0.0115, 0.0125, 0.036, X - s * 0.002],
        [0.81, 0.012, 0.014, 0.018, X],
      ],
      8,
      2,
    ),
    0,
    h,
    thin,
  );
}
/** A foot in sandals, or a shoe. */
function foot(A, s, x, shoe, k = 1) {
  const f = leg(s);
  if (shoe)
    A(
      loft(
        [
          [0.012, 0.04, 0.118, 0.042, x],
          [0.034, 0.045, 0.122, 0.042, x],
          [0.056, 0.042, 0.108, 0.034, x],
          [0.082, 0.036, 0.07, 0.01, x],
          [0.112, 0.036, 0.046, -0.002, x],
        ],
        18,
        2,
        { e: 2.4 },
      ),
      5,
      f,
    );
  else {
    A(
      loft(
        [
          [0.014, 0.034 * k, 0.104 * k, 0.038, x],
          [0.032, 0.037 * k, 0.106 * k, 0.038, x],
          [0.05, 0.034 * k, 0.082 * k, 0.022, x],
          [0.075, 0.031 * k, 0.052 * k, 0.004, x],
          [0.12, 0.031 * k, 0.036 * k, 0, x],
          [0.26, 0.04 * k, 0.046 * k, -0.006, x],
        ],
        14,
        2,
        { e: 2.3 },
      ),
      0,
      f,
    );
    // straps
    if (Q > 1)
      for (const [y, z, r] of [
        [0.05, 0.075, 0.039],
        [0.066, 0.03, 0.037],
      ])
        A(hoop(r * k, 0.0055, x, y, z, 1.25, 1, 0.75, 14), 5, f);
  }
  if (Q)
    A(
      loft(
        [
          [0, 0.044 * k, 0.12 * k, 0.041, x],
          [0.016, 0.044 * k, 0.12 * k, 0.041, x],
          [0.0165, 0.002, 0.004, 0.041, x],
        ],
        18,
        1,
        { e: 2.5 },
      ),
      shoe ? 4 : 5,
      f,
    );
}
// ------------------------------------------------------------------------------------------------ clothes
/** Creases round the waist and under the arms, so that a shirt does not look like a pipe. */
const crease = (a, y) =>
  1 +
  0.013 * sin(a * 5 + y * 31) * bell(y, 1.06, 0.13) +
  0.012 * sin(a * 3 - y * 44) * bell(y, 0.92, 0.1) +
  0.008 * sin(a * 11 + y * 9) * sm(1.05, 0.86, y);
const SLEEVE = (a, y) => 1 + 0.03 * sin(a * 3 + y * 60) * bell(y, 1.12, 0.06) + 0.02 * sin(a * 2 - y * 45);
/** Shirt and trousers (kur false), or kurta and dhoti. */
function man(A, kur) {
  const E = 2.5,
    T = kur
      ? [
          [0.6, 0.215, 0.168],
          [0.75, 0.205, 0.158],
          [0.92, 0.186, 0.142],
          [1.08, 0.172, 0.126],
          [1.22, 0.181, 0.13, 0.004],
          [1.31, 0.178, 0.12, 0.002],
          [1.37, 0.146, 0.094, -0.004],
          [1.41, 0.084, 0.07, -0.006],
          [1.43, 0.06, 0.06, -0.006],
        ]
      : [
          [0.845, 0.184, 0.142],
          [0.92, 0.182, 0.14],
          [1.06, 0.166, 0.124, 0.003],
          [1.2, 0.18, 0.13, 0.006],
          [1.3, 0.178, 0.121, 0.003],
          [1.37, 0.146, 0.094, -0.004],
          [1.41, 0.084, 0.07, -0.006],
          [1.43, 0.062, 0.061, -0.006],
        ];
  const fold = (a, y) => crease(a, y) + (kur ? 0.045 * sin(a * 8) * sm(0.95, 0.62, y) : 0);
  A(loft(T, 44, 4, { e: E, f: fold }), 1, kur ? (x, y) => (y > 0.94 ? torso(x, y) : drape(x, y)) : torso, {
    ao: (x, y) => 1 - 0.3 * bell(abs(x), 0.17, 0.03) * sm(1.3, 1.2, y) * sm(0.95, 1.1, y),
  });
  const Z = (y, x = 0) => front(T, y, x, E);
  for (const s of [-1, 1]) {
    const x = s * 0.09,
      X = s * 0.206,
      l = leg(s),
      a = arm(s);
    // ---- legs
    if (kur)
      A(
        loft(
          [
            [0.13, 0.05, 0.056, -0.002, x],
            [0.3, 0.064, 0.072, -0.004, x],
            [0.5, 0.074, 0.082, 0, x],
            [0.72, 0.09, 0.1, 0, x],
            [0.94, 0.086, 0.115, 0, x],
          ],
          26,
          4,
          { f: (a, y) => 1 + 0.05 * sin(a * 7 + y * 6) + 0.03 * sin(a * 3 + y * 25) },
        ),
        2,
        l,
      );
    else
      A(
        loft(
          [
            [0.055, 0.057, 0.074, 0.0, x],
            [0.12, 0.057, 0.072, -0.002, x],
            [0.3, 0.062, 0.074, -0.006, x],
            [0.5, 0.069, 0.079, 0.002, x],
            [0.72, 0.084, 0.098, 0, x],
            [0.88, 0.09, 0.116, -0.002, x],
            [0.96, 0.082, 0.112, 0, x],
          ],
          26,
          4,
          {
            f: (a, y) =>
              1 +
              // the crease down the front, breaks at the knee and above the shoe
              0.05 * bell(a, PI / 2, 0.16) * sm(0.8, 0.6, y) +
              0.03 * sin(y * 95 + a * 2) * bell(y, 0.5, 0.07) +
              0.045 * sin(y * 110 + a) * bell(y, 0.13, 0.05),
          },
        ),
        2,
        l,
        { ao: (x, y) => 1 - 0.4 * sm(0.78, 0.88, y) },
      );
    foot(A, s, x, !kur);
    // ---- arms. A shirt has short sleeves, a kurta long ones
    A(
      loft(
        kur
          ? [
              [0.845, 0.032, 0.034, 0, X],
              [0.95, 0.036, 0.039, 0, X],
              [1.09, 0.044, 0.047, -0.002, X],
              [1.2, 0.048, 0.053, 0, s * 0.2],
              [1.29, 0.047, 0.056, 0, s * 0.184],
              [1.338, 0.036, 0.048, -0.002, s * 0.162],
              [1.37, 0.018, 0.03, -0.004, s * 0.146],
              [1.376, 0.001, 0.002, -0.004, s * 0.14],
            ]
          : [
              [1.11, 0.053, 0.058, 0, X],
              [1.2, 0.05, 0.055, 0, s * 0.2],
              [1.29, 0.047, 0.056, 0, s * 0.184],
              [1.338, 0.036, 0.048, -0.002, s * 0.162],
              [1.37, 0.018, 0.03, -0.004, s * 0.146],
              [1.376, 0.001, 0.002, -0.004, s * 0.14],
            ],
        20,
        4,
        { f: SLEEVE },
      ),
      1,
      a,
    );
    if (!kur)
      A(
        loft(
          [
            [0.845, 0.024, 0.028, 0, X],
            [0.9, 0.028, 0.032, 0, X],
            [1.0, 0.037, 0.04, 0.002, X],
            [1.07, 0.038, 0.041, 0, X],
            [1.17, 0.041, 0.045, 0, s * 0.203],
          ],
          16,
          3,
        ),
        0,
        a,
        { ao: (x, y) => 1 - 0.4 * sm(1.08, 1.12, y) },
      );
    hand(A, s, X, 1.04);
    if (Q > 1) {
      A(hoop(kur ? 0.033 : 0.054, 0.0035, X, kur ? 0.85 : 1.115, 0, PI / 2, 1, 1.07, 20), 1, a);
      if (s > 0 && !kur) {
        A(hoop(0.027, 0.0045, X, 0.875, 0, PI / 2, 1, 1.12, 18).translate(0, 0, 0), 5, a);
        A(
          new THREE.CylinderGeometry(0.016, 0.016, 0.008, 16).rotateZ(PI / 2).translate(X + 0.029, 0.875, 0),
          8,
          a,
        );
      }
    }
    // the two flaps of the collar
    if (Q && !kur) {
      const g = box(0, 0, 0, 0.062, 0.034, 0.006, 0, s * -0.42);
      A(
        g
          .rotateX(-0.5)
          .rotateY(s * 0.42)
          .translate(s * 0.036, 1.402, 0.064),
        1,
        torso,
      );
    }
  }
  {
    // ---- a cotton scarf round the neck, both ends down the front. Rows as for the pallu: inner edge, outer edge
    const at = (y, a, c) => [a, y, Z(y, a) + 0.019, c, y, Z(y, c) + 0.019],
      h = [at(0.93, 0.062, 0.142), at(1.1, 0.06, 0.14), at(1.27, 0.058, 0.138)],
      up = [
        [0.058, 1.4, 0.088, 0.136, 1.378, 0.07],
        [0.07, 1.452, -0.005, 0.138, 1.405, -0.015],
        [0.045, 1.46, -0.074, 0.09, 1.408, -0.1],
      ],
      half = [...h, ...up],
      R = [
        ...half,
        [0, 1.46, -0.09, 0, 1.4, -0.122],
        ...[...half].reverse().map(([a, c, d, e, f, g]) => [-a, c, d, -e, f, g]),
      ],
      n = [3, 6, 11][Q],
      m = [13, 25, 49][Q];
    A(
      grid(
        n,
        m,
        (i, j) => {
          const t = (j / (m - 1)) * (R.length - 1),
            u = i / (n - 1),
            f = 0.004 * sin(u * 17 + t * 0.8);
          return [0, 1, 2].map(
            k => mix(cat(R, t, k), cat(R, t, k + 3), u) + (k == 2 && abs(t - 6) > 2.5 ? f : k == 1 ? f : 0),
          );
        },
        false,
      ),
      6,
      torso,
      { opt: OPT.scarf },
    );
  }
  if (!Q) return;
  if (!kur) {
    const c = [];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * 2 * PI,
        x = cos(a) * 0.084,
        y = 1.375 + sin(a) * 0.062;
      c.push(new THREE.Vector3(x, y, sin(a) < 0.1 ? Z(y, x) + 0.005 : 0.07 - 0.13 * sin(a)));
    }
    A(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(c, true), 72, 0.0034, 5, true), 8, torso, {
      opt: OPT.chain,
    });
  }
  // ---- collar, the strip with the buttons, a pocket with a pen
  A(
    loft(
      [
        [1.4, 0.066, 0.066, -0.006],
        [1.425, 0.063, 0.063, -0.007],
        [1.446, 0.06, 0.06, -0.012],
        [1.447, 0.054, 0.054, -0.012],
        [1.42, 0.054, 0.054, -0.007],
      ],
      26,
      1,
    ),
    1,
    torso,
  );
  if (Q < 2) return;
  const ys = kur ? [1.385, 1.33, 1.27, 1.2] : [1.375, 1.29, 1.2, 1.1, 1.0, 0.9, 0.85];
  ys.forEach((y, i) => {
    if (i) {
      const Y = ys[i - 1],
        z = Z(y),
        k = Z(Y),
        g = new THREE.BoxGeometry(0.028, hypot(Y - y, k - z) + 0.003, 0.004);
      A(g.rotateX(Math.atan2(k - z, Y - y)).translate(0, (y + Y) / 2, (z + k) / 2 + 0.001), 1, torso);
    }
    if (i < 6)
      A(
        new THREE.CylinderGeometry(0.0052, 0.0052, 0.004, 10).rotateX(PI / 2).translate(0, y, Z(y) + 0.004),
        kur ? 8 : 4,
        torso,
      );
  });
  if (!kur) {
    const z = Z(1.225, 0.088);
    A(box(0.088, 1.222, z - 0.001, 0.076, 0.084, 0.005, 0.34), 1, torso);
    A(box(0.088, 1.262, z + 0.001, 0.079, 0.013, 0.006, 0.34), 1, torso);
    A(box(0.11, 1.27, z - 0.006, 0.006, 0.045, 0.006, 0.34), 5, torso);
  }
}
/** Blouse and sari. */
function woman(A) {
  const T = [
      [0.94, 0.166, 0.13, -0.004],
      [1.03, 0.131, 0.1, 0],
      [1.1, 0.123, 0.095, 0.003],
      [1.17, 0.134, 0.108, 0.01],
      [1.235, 0.147, 0.126, 0.018],
      [1.3, 0.152, 0.112, 0.01],
      [1.36, 0.13, 0.084, -0.002],
      [1.4, 0.078, 0.062, -0.006],
      [1.425, 0.054, 0.052, -0.007],
    ],
    // the same with room for a layer of cloth
    fat = (st, d) => st.map(([y, a, b, ...r]) => [y, a + d, b + d, ...r]);
  A(loft(T.slice(0, 5), 26, 3, { e: 2.2 }), 0, torso);
  A(
    loft([[1.135, 0.129, 0.103, 0.006], ...fat(T.slice(3, 7), 0.004), [1.378, 0.108, 0.075, -0.004]], 36, 4, {
      e: 2.2,
    }),
    1,
    torso,
  );
  // skin above the neckline
  A(loft(T.slice(5), 26, 3, { e: 2.2 }), 0, torso);
  // ---- skirt: soft folds all round, deep pleats at the front
  const pleat = (a, y) => {
      const d = abs(Math.atan2(sin(a - PI / 2), cos(a - PI / 2))),
        p = 1 - sm(0.42, 0.62, d);
      return (
        1 +
        sm(1.03, 0.7, y) *
          (p * 0.045 * sin((a - PI / 2) * 34) + (1 - p) * 0.03 * sin(a * 11 + sin(y * 5) * 0.6)) +
        0.012 * sin(a * 2 - y * 17) * sm(0.95, 0.7, y)
      );
    },
    K = [
      [0.035, 0.205, 0.198, 0.0],
      [0.12, 0.2, 0.188, 0.0],
      [0.34, 0.188, 0.168, 0.0],
      [0.58, 0.186, 0.156, -0.002],
      [0.78, 0.187, 0.152, -0.004],
      [0.92, 0.174, 0.138, -0.004],
      [1.0, 0.147, 0.115, -0.001],
      [1.035, 0.136, 0.106, 0],
    ];
  A(loft(K, 120, 4, { f: pleat, e: 2.1 }), 2, drape, {
    ao: (x, y, z) => 1 - 0.25 * sm(0.14, 0.03, y) * (z < 0 ? 1 : 0.6),
  });
  // ---- pallu: up across the chest, over the left shoulder, and loose down the back
  // each row: [x, y, z] of the lower edge, then of the upper edge
  const R = [
      [-0.175, 0.95, -0.02, -0.15, 1.05, 0.0],
      [-0.13, 0.96, 0.12, -0.118, 1.1, 0.085],
      [-0.03, 1.0, 0.15, -0.06, 1.21, 0.15],
      [0.07, 1.1, 0.14, -0.012, 1.3, 0.14],
      [0.14, 1.22, 0.11, 0.028, 1.365, 0.095],
      [0.176, 1.33, 0.055, 0.052, 1.415, 0.045],
      [0.183, 1.36, -0.02, 0.062, 1.428, -0.03],
      [0.18, 1.31, -0.09, 0.05, 1.37, -0.1],
      [0.178, 1.16, -0.135, 0.03, 1.2, -0.15],
      [0.172, 0.94, -0.165, 0.022, 0.96, -0.19],
      [0.166, 0.7, -0.19, 0.018, 0.7, -0.215],
      [0.162, 0.48, -0.205, 0.016, 0.47, -0.23],
    ],
    n = [5, 9, 19][Q],
    m = [12, 24, 52][Q],
    // pushes a place out of the body, d metres clear of it
    clear = (x, y, z, d) => {
      const y0 = max(0.94, min(1.42, y));
      let i = 0;
      while (i < T.length - 2 && T[i + 1][0] < y0) i++;
      const f = (y0 - T[i][0]) / (T[i + 1][0] - T[i][0]),
        v = c => mix(T[i][c], T[i + 1][c], f),
        a = v(1) + d,
        b = v(2) + d,
        k = hypot(x / a, (z - v(3)) / b);
      return k < 1 && y < 1.4 ? [x / k, y, v(3) + (z - v(3)) / k] : [x, y, z];
    };
  A(
    grid(
      n,
      m,
      (i, j) => {
        const t = (j / (m - 1)) * (R.length - 1),
          u = 1 - i / (n - 1),
          c = k => mix(cat(R, t, k), cat(R, t, k + 3), u),
          // gathered folds along the length
          f = 0.0055 * sin(u * 25 + t * 0.4) * sm(0, 1.5, t) + 0.018 * sin(u * 15 + t * 0.7) * sm(6.5, 9, t),
          p = clear(c(0), c(1), c(2), 0.02 + f);
        return t > 7 ? [p[0], p[1], p[2] - f] : p;
      },
      false,
    ),
    2,
    (x, y, z) =>
      z < -0.05
        ? y > 1.22
          ? [B.chest, B.veil1, 1 - sm(1.22, 1.36, y)]
          : [B.veil1, B.veil2, 1 - sm(0.86, 1.08, y)]
        : [B.hips, B.chest, sm(0.98, 1.2, y)],
    // here the last number is the place across the cloth, for its borders
    { thin: (x, y, z, i) => 0.002 + 0.996 * ((i % n) / (n - 1)) },
  );
  // ---- arms, bangles, feet
  for (const s of [-1, 1]) {
    const X = s * 0.198,
      a = arm(s);
    A(
      loft(
        [
          [1.125, 0.041, 0.045, 0, X],
          [1.2, 0.041, 0.046, 0, s * 0.191],
          [1.29, 0.041, 0.049, 0.002, s * 0.174],
          [1.335, 0.035, 0.044, 0, s * 0.152],
          [1.362, 0.015, 0.026, -0.002, s * 0.13],
          [1.367, 0.001, 0.002, -0.002, s * 0.126],
        ],
        18,
        4,
        { f: (q, y) => 1 + 0.012 * sin(q * 3 + y * 40) },
      ),
      1,
      a,
    );
    A(
      loft(
        [
          [0.845, 0.02, 0.023, 0, X],
          [0.9, 0.0235, 0.027, 0, X],
          [1.0, 0.031, 0.034, 0.002, X],
          [1.07, 0.032, 0.035, 0, X],
          [1.18, 0.037, 0.041, 0, s * 0.195],
        ],
        16,
        3,
      ),
      0,
      a,
      { ao: (x, y) => 1 - 0.4 * sm(1.09, 1.13, y) },
    );
    hand(A, s, X, 0.9);
    foot(A, s, s * 0.08, false, 0.88);
    if (Q) {
      // conch, coral and gold: what a married Bengali woman wears
      for (const [y, z] of [
        [0.862, 4],
        [0.874, 6],
        [0.888, 8],
      ])
        A(hoop(0.028, 0.0038, X, y, 0, PI / 2, 1, 1.1, 18), z, a);
      if (Q > 1) A(hoop(0.0415, 0.0028, X, 1.126, 0, PI / 2, 1, 1.08, 20), 8, a);
      A(ball(0.006, s * 0.082, 1.578, -0.004, 1, 1, 1, 8), 8, on(B.head));
      if (Q > 1) {
        A(hoop(0.0085, 0.0018, s * 0.083, 1.565, -0.004, 0.0, 1, 1, 14).scale(1, 1, 1), 8, on(B.head));
        A(ball(0.0055, s * 0.083, 1.551, -0.004, 1, 1.5, 1, 8), 8, on(B.head));
      }
    }
  }
  if (Q > 1) {
    A(ball(0.0024, 0.0135, 1.5835, 0.1015, 1, 1, 1, 7), 8, on(B.head));
    // a chain with a pendant, lying on the skin
    for (let i = 0; i <= 26; i++) {
      const t = (i / 26) * 2 - 1,
        x = sin(t * 1.5) * 0.06,
        y = 1.352 + 0.062 * t * t;
      A(ball(0.0026, x, y, front(T, y, x, 2.2) + 0.003, 1, 1, 1, 6), 8, torso);
    }
    A(ball(0.0085, 0, 1.342, front(T, 1.342) + 0.004, 1, 1.25, 0.5, 10), 8, torso);
  }
}
/** A cloth bag that hangs from the right shoulder. */
function bag(A) {
  const o = { opt: OPT.bag },
    H = on(B.bag);
  A(
    loft(
      [
        [0.73, 0.012, 0.095, -0.03, -0.262],
        [0.745, 0.026, 0.115, -0.03, -0.262],
        [0.85, 0.034, 0.12, -0.03, -0.262],
        [0.97, 0.014, 0.112, -0.03, -0.258],
        [0.985, 0.006, 0.11, -0.03, -0.256],
      ],
      18,
      2,
      { e: 3.2 },
    ),
    10,
    H,
    o,
  );
  for (const z of [-0.1, 0.05]) {
    const c = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.257, 0.97, z),
      new THREE.Vector3(-0.246, 1.15, z * 0.9),
      new THREE.Vector3(-0.2, 1.34, z * 0.55),
      new THREE.Vector3(-0.135, 1.408, 0),
    ]);
    A(new THREE.TubeGeometry(c, Q > 1 ? 14 : 5, 0.0075, 5), 10, H, o);
  }
}
/**
 * One figure, as one shape. kind: 0 shirt and trousers, 1 kurta and dhoti, 2 blouse and sari.
 * q: detail, 2 for close by, 1 for across the street, 0 for far away.
 */
export function body(kind, q) {
  Q = q;
  const out = [];
  const A = (g, zone, bones, o = {}) => {
    const p = g.attributes.position,
      n = p.count,
      zb = new Float32Array(n * 4),
      zo = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i),
        [a, b, w] = bones(x, y, z);
      zb.set([zone, a, b, w], i * 4);
      zo.set([o.opt || 0, o.ao ? o.ao(x, y, z) : 1, o.thin ? o.thin(x, y, z, i) : 0], i * 3);
    }
    g.deleteAttribute('uv');
    g.setAttribute('zb', new THREE.BufferAttribute(zb, 4));
    g.setAttribute('zo', new THREE.BufferAttribute(zo, 3));
    out.push(g);
  };
  head(A, kind == 2);
  if (kind == 2) woman(A);
  else man(A, kind == 1);
  if (Q) bag(A);
  return mergeGeometries(out);
}
