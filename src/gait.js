// How people move: a skeleton per person, worked out every frame. Weight goes from one foot to the other, arms swing
// against the legs, and hair, sari and bag follow late, on springs.
//
// Exports: B (names of the bones), BONES (how many), move(p, dt, t, out, o) writes the bones of person p.
//
// Angles are in radians. About x: plus bends forward what is above the joint, and swings back what hangs below it.
// About y: plus turns to the person's left. About z: plus lifts the left side. The person's right is x below 0.
/** Bones. R and L: right and left. th thigh, sh shin, ft foot, up lo ha arm, veil the loose end of the sari,
 *  sk hm upper and lower part of cloth that hangs over the legs. */
export const B = {
  hips: 0,
  chest: 1,
  head: 2,
  thR: 3,
  thL: 4,
  shR: 5,
  shL: 6,
  ftR: 7,
  ftL: 8,
  upR: 9,
  upL: 10,
  loR: 11,
  loL: 12,
  haR: 13,
  haL: 14,
  hair1: 15,
  hair2: 16,
  veil1: 17,
  veil2: 18,
  skR: 19,
  skL: 20,
  hmR: 21,
  hmL: 22,
  bag: 23,
};
export const BONES = 24;
// for each bone: the bone it hangs on, and the joint it turns about, in metres on the standing figure
const HANG = [
    [-1, 0, 0.95, 0],
    [B.hips, 0, 1.08, -0.01],
    [B.chest, 0, 1.46, -0.005],
    [B.hips, -0.09, 0.92, 0],
    [B.hips, 0.09, 0.92, 0],
    [B.thR, -0.09, 0.5, 0],
    [B.thL, 0.09, 0.5, 0],
    [B.shR, -0.09, 0.08, 0],
    [B.shL, 0.09, 0.08, 0],
    [B.chest, -0.178, 1.345, 0],
    [B.chest, 0.178, 1.345, 0],
    [B.upR, -0.21, 1.1, 0],
    [B.upL, 0.21, 1.1, 0],
    [B.loR, -0.21, 0.84, 0],
    [B.loL, 0.21, 0.84, 0],
    [B.head, 0, 1.52, -0.08],
    [B.hair1, 0, 1.28, -0.13],
    [B.chest, 0.12, 1.36, -0.1],
    [B.veil1, 0.1, 0.98, -0.17],
    [B.hips, -0.09, 0.94, 0],
    [B.hips, 0.09, 0.94, 0],
    [B.skR, -0.09, 0.5, 0],
    [B.skL, 0.09, 0.5, 0],
    [B.chest, -0.135, 1.4, 0],
  ],
  { sin, cos, abs, min, max, exp, PI, tanh, hypot } = Math,
  TAU = PI * 2,
  cl = (v, a, b) => (v < a ? a : v > b ? b : v),
  sm = (a, b, v) => {
    const t = cl((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  },
  mix = (a, b, t) => a + (b - a) * t;
/** A bump round the stride: 1 at the point m (0..1 is one stride), s wide. */
const bump = (f, m, s) => {
  let d = f - m;
  d -= Math.round(d);
  return exp(-(d * d) / (s * s));
};
/** One spring: x moves to t. w: how stiff, d: 1 stops dead, less swings on. */
class Spring {
  x = 0;
  v = 0;
  to(t, w, d, dt) {
    for (let n = max(1, Math.ceil(dt / 0.017)), h = dt / n; n--;) {
      this.v += ((t - this.x) * w * w - this.v * 2 * d * w) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}
const SPR = [
  'lean',
  'roll',
  'hx',
  'hz',
  'hx2',
  'hz2',
  'vx',
  'vz',
  'vx2',
  'vz2',
  'bx',
  'bz',
  'skx',
  'look',
  'nod',
];
// the bones being worked out: 12 numbers each, three rows of a matrix
const M = new Float64Array(BONES * 12);
/** Turns bone b by x, y, z about its joint, and moves it by tx, ty, tz. Whatever it hangs on must be done already. */
function turn(b, x, y = 0, z = 0, tx = 0, ty = 0, tz = 0) {
  const [par, px, py, pz] = HANG[b],
    a = cos(x),
    s = sin(x),
    c = cos(y),
    d = sin(y),
    e = cos(z),
    f = sin(z),
    // first about z, then x, then y
    r0 = c * e + d * s * f,
    r1 = -c * f + d * s * e,
    r2 = d * a,
    r3 = a * f,
    r4 = a * e,
    r5 = -s,
    r6 = -d * e + c * s * f,
    r7 = d * f + c * s * e,
    r8 = c * a,
    X = px + tx - (r0 * px + r1 * py + r2 * pz),
    Y = py + ty - (r3 * px + r4 * py + r5 * pz),
    Z = pz + tz - (r6 * px + r7 * py + r8 * pz),
    o = b * 12;
  if (par < 0) {
    M[o] = r0;
    M[o + 1] = r1;
    M[o + 2] = r2;
    M[o + 3] = X;
    M[o + 4] = r3;
    M[o + 5] = r4;
    M[o + 6] = r5;
    M[o + 7] = Y;
    M[o + 8] = r6;
    M[o + 9] = r7;
    M[o + 10] = r8;
    M[o + 11] = Z;
    return;
  }
  const q = par * 12;
  for (let i = 0; i < 12; i += 4) {
    const A = M[q + i],
      C = M[q + i + 1],
      D = M[q + i + 2];
    M[o + i] = A * r0 + C * r3 + D * r6;
    M[o + i + 1] = A * r1 + C * r4 + D * r7;
    M[o + i + 2] = A * r2 + C * r5 + D * r8;
    M[o + i + 3] = A * X + C * Y + D * Z + M[q + i + 3];
  }
}
/** What one leg does at the point f (0..1) of its stride; it lands at 0. A: swing, r: 0 walking, 1 running. */
function step(f, A, g, r, W) {
  const a = f * TAU,
    // nearly straight back while it carries, so that the foot does not slide
    h = (cos(a) + 0.11 * cos(3 * a)) / 1.11,
    // the knee gives a little under the weight, then folds to clear the ground
    kw = 0.06 + 0.26 * bump(f, 0.13, 0.09) + (W ? 0.86 : 1.0) * bump(f, 0.73, 0.135),
    kr = 0.25 + 0.3 * bump(f, 0.18, 0.12) + 1.45 * bump(f, 0.68, 0.16);
  return {
    hip: h * A + (0.07 + 0.16 * r + 0.1 * bump(f, 0.8, 0.14)) * g,
    knee: mix(kw, kr, r) * g,
    // foot against the ground: toes up on landing, heel up when it pushes off
    foot:
      (-0.27 * (1 - r * 0.6) * bump(f, 0.0, 0.07) +
        (0.62 + 0.35 * r) * bump(f, 0.61, 0.1) -
        0.1 * bump(f, 0.87, 0.08)) *
      g,
  };
}
/** How far below the hip the lowest point of the foot is. */
const reach = l =>
  0.42 * cos(l.hip) +
  0.42 * cos(l.hip - l.knee) +
  0.08 * cos(l.foot) +
  max(0.13 * sin(l.foot), -0.055 * sin(l.foot));
/**
 * Moves person p on by dt seconds and writes the bones to out, from the number o on. t: seconds since the start.
 * Uses p.x, z, r to see how they really move; p.ph, amp and mode say what they want. p.dance: arms up. Keeps its springs in p.mv.
 */
export function move(p, dt, t, out, o) {
  let m = p.mv;
  const W = p.k == 2;
  if (!m) {
    m = p.mv = { x: p.x, z: p.z, r: p.r, ph: p.ph, vf: 0, vs: 0, af: 0, as: 0, w: 0, st: 0.227 };
    for (const k of SPR) m[k] = new Spring();
  }
  const g = min(1, p.amp / 0.5),
    run = sm(1.02, 1.36, p.amp),
    sd = p.seed || 0;
  // ---- how fast they really go, forward and to the left, and how that changes
  if (dt > 0) {
    let dx = p.x - m.x,
      dz = p.z - m.z,
      dr = p.r - m.r;
    dr = Math.atan2(sin(dr), cos(dr));
    const d = hypot(dx, dz),
      top = p.amp > 1 ? 7 : p.amp > 0.1 ? 3 : 0,
      dph = p.ph - m.ph;
    // carried along by a train, or put somewhere else: that is not walking
    if (d > top * dt * 1.6 + 0.02) dx = dz = 0;
    else if (dph > 0.01) m.st += (cl(d / dph, 0.1, 0.36) - m.st) * min(1, dt * 5);
    const s = sin(p.r),
      c = cos(p.r),
      k = min(1, dt * 12),
      vf = (dx * s + dz * c) / dt,
      vs = (dx * c - dz * s) / dt,
      f0 = m.vf,
      s0 = m.vs;
    m.vf += (vf - m.vf) * k;
    m.vs += (vs - m.vs) * k;
    m.af += (cl((m.vf - f0) / dt, -9, 9) - m.af) * k;
    m.as += (cl((m.vs - s0) / dt, -9, 9) - m.as) * k;
    m.w += (cl(dr / dt, -6, 6) - m.w) * min(1, dt * 9);
    m.x = p.x;
    m.z = p.z;
    m.r = p.r;
    m.ph = p.ph;
  }
  const sit = p.mode > 1.5,
    v = m.vf,
    f = (((p.ph / TAU) % 1) + 1) % 1,
    th = f * TAU,
    // the swing of the leg that fits the length of the step. Dancing on the spot: from amp
    still = abs(v) < 0.25,
    A = sit
      ? 0
      : (still ? p.amp * 0.42 : Math.asin(min(0.75, (PI * m.st * mix(1, 0.62, run)) / 1.68))) *
        g *
        (W ? 0.9 : 1),
    R = step(f, A, g, run, W),
    L = step((f + 0.5) % 1, A, g, run, W),
    breath = sin(t * 1.7 + sd),
    // standing: the weight rests on one leg, and now and then changes over
    q = (1 - g) * tanh(3 * sin(t * 0.23 + sd * 2.1)),
    dance = p.dance && !p.drum ? g : 0;
  // ---- springs of the trunk: lean into a start, sit back in a stop, bank in a turn
  const lean = m.lean.to(cl(m.af * 0.022, -0.16, 0.16) + 0.022 * v + 0.1 * run, 9, 0.5, dt),
    roll = m.roll.to(cl(-m.w * v * 0.028, -0.2, 0.2), 8, 0.6, dt),
    look = m.look.to(
      cl(m.w * 0.22, -0.6, 0.6) + (1 - g) * 0.32 * tanh(2.5 * sin(t * 0.41 + sd * 3)),
      5,
      0.8,
      dt,
    );
  if (sit) {
    turn(B.hips, 0.05, 0, 0, 0, -0.43, 0);
    turn(B.chest, 0.05 + 0.012 * breath, 0, 0);
    turn(B.head, -0.06, look, 0, 0, -0.024, 0);
    for (const s of [0, 1]) {
      turn(B.thR + s, -1.5, 0, s ? 0.06 : -0.06);
      turn(B.shR + s, 1.42);
      turn(B.ftR + s, 0.05);
      turn(B.skR + s, -1.42);
      turn(B.hmR + s, 1.36);
      turn(B.upR + s, -0.52, 0, s ? 0.1 : -0.1);
      turn(B.loR + s, -0.92, s ? -0.25 : 0.25);
      turn(B.haR + s, 0.15);
    }
  } else {
    // ---- hips: over the foot that carries, low on the free side, turning with the leg that goes forward
    const side = sin(th - 0.25) * g,
      sx = -side * (W ? 0.026 : 0.022) * (1 - run * 0.6) + q * 0.034,
      hz = -side * (W ? 0.085 : 0.055) + q * 0.06,
      hy = cos(th) * (W ? 0.11 : 0.085) * g;
    let y;
    // standing, the free leg bends a little and steps out
    const fr = max(0, q),
      fl = max(0, -q);
    R.hip += 0.13 * fr;
    R.knee += 0.27 * fr + 0.03 * (1 - g);
    L.hip += 0.13 * fl;
    L.knee += 0.27 * fl + 0.03 * (1 - g);
    {
      // the body rides exactly as high as the legs hold it, so the feet stay on the ground
      const a = reach(R),
        b = reach(L),
        e = 0.02;
      y = (a + b + Math.sqrt((a - b) ** 2 + e * e)) / 2 - 0.92 - e * 0.35;
      y += run * 0.045 * (0.5 - 0.5 * cos(2 * th - 0.9)) + dance * 0.02 * abs(sin(th));
    }
    turn(B.hips, lean * 0.35 + run * 0.05, hy, hz + roll * 0.5, sx, y, 0);
    // ---- the chest turns against the hips and stays more upright than they do
    const cy = -cos(th - 0.15) * (W ? 0.15 : 0.17) * (1 + 0.5 * run) * g - hy,
      cz = -hz * 0.95 + side * 0.03 + roll * 0.5,
      cx = lean * 0.65 + 0.012 * breath + 0.018 * cos(2 * th - 0.6) * g;
    turn(B.chest, cx, cy, cz, 0, 0.0015 * breath, 0);
    // ---- the head looks where they go: it undoes most of what the chest does
    const nod = m.nod.to(
      -m.af * 0.012 + 0.03 * cos(2 * th - 1.2) * g + dance * 0.07 * sin(2 * th),
      13,
      0.4,
      dt,
    );
    turn(
      B.head,
      -(cx + lean * 0.35) * 0.75 + nod + 0.02 * sin(t * 0.6 + sd),
      -(cy + hy) * 0.85 + look,
      -(cz + hz) * 0.8 - roll * 0.4 - look * 0.12,
      0,
      -0.024,
      0,
    );
    // ---- legs. They undo the tilt of the hips and step closer to the middle than the hips are wide
    const nar = (W ? 0.055 : 0.04) * g,
      off = -hz - roll * 0.5 - sx / 0.84;
    for (const s of [0, 1]) {
      const l = s ? L : R,
        e = s ? 1 : -1,
        tilt = lean * 0.35 + run * 0.05,
        out = off - e * nar + e * (s ? fl : fr) * 0.05;
      turn(B.thR + s, -l.hip - tilt, -hy + e * 0.07, out);
      turn(B.shR + s, l.knee);
      turn(B.ftR + s, l.foot + l.hip - l.knee, 0, -out * 0.8);
      // the skirt follows its leg, softer and later
      const k = m.skx.to(cl(-m.af * 0.01 + 0.015 * v, -0.1, 0.16), 7, 0.3, dt * 0.5);
      turn(B.skR + s, -l.hip * (W ? 0.86 : 0.95) - tilt + k * 0.6, -hy * 0.6, (out + e * nar * 0.6) * 0.8);
      turn(B.hmR + s, l.knee * (W ? 0.5 : 0.8) + k + 0.05 * sin(th * 2 + e) * g, 0, 0);
    }
    // ---- arms: each goes forward with the opposite leg, and the hand comes last
    const sw = (0.12 + A * (W ? 0.72 : 0.85)) * g * mix(1, 1.15, run),
      wide = (W ? 0.13 : 0.1) + 0.05 * run;
    for (const s of [0, 1]) {
      const e = s ? 1 : -1,
        a = cos(th - 0.3 + (s ? 0 : PI)),
        b = cos(th - 0.75 + (s ? 0 : PI)),
        c = cos(th - 1.25 + (s ? 0 : PI));
      let x = -(a * sw + 0.05 * g) + 0.03 * sin(t * 1.1 + sd + s) * (1 - g) - lean * 0.6,
        el = mix(0.17 + (0.2 + 0.26 * b) * g, 1.45 + 0.3 * b, run),
        z = e * (wide + 0.02 * abs(a) * g),
        wr = -0.1 - 0.2 * c * g,
        iy = 0;
      if (p.drum) {
        // the sticks of a dhaki, left and right in turn
        const h = max(0, sin(t * 8.8 + s * PI));
        x = -0.55 - 0.16 * h;
        el = 1.05 + 0.4 * h;
        iy = -e * 0.5;
        wr = -0.35 * h;
      } else if (p.mode > 0.5 && s) {
        // talking or waving with the left hand
        x = -1.05 - 0.28 * sin(t * 2.6 + sd);
        el = 1.25 + 0.32 * sin(t * 2.1 + sd + 0.7);
        wr = 0.25 * sin(t * 2.6 + sd - 0.9);
        iy = 0.25 * sin(t * 1.3 + sd);
      } else if (dance) {
        // arms of a dancer: raised, and round
        x = mix(x, -1.0 - 0.5 * a, dance * 0.75);
        el = mix(el, 1.35 + 0.35 * b, dance * 0.75);
        z += e * 0.16 * dance;
        wr = 0.35 * c * dance;
      }
      // shoulders ride up and down with the step
      turn(B.upR + s, x, 0, z - cz * 0.6, 0, -0.006 * e * side + 0.002 * breath, 0);
      turn(B.loR + s, -el, iy, -e * 0.05);
      turn(B.haR + s, wr, 0, -e * 0.06);
    }
  }
  // ---- what hangs: hair, the loose end of the sari, a bag. Pushed by every change of speed and by the wind
  {
    const wind = 0.5 + 0.5 * sin(t * 0.9 + p.x * 0.05) * sin(t * 0.37 + p.z * 0.04),
      flut = sin(t * 3.1 + sd * 2) * wind,
      jolt = sin(2 * th - 0.9) * g * (sit ? 0 : 1),
      back = cl(m.af * 0.05, -0.3, 0.4) + 0.0075 * v * abs(v) + 0.03 * run,
      out = cl(-m.as * 0.035 + m.w * 0.13, -0.5, 0.5);
    // the back is in the way: hair can only swing away from it
    const hx = m.hx.to(back * 0.7 + 0.05 * jolt + 0.012 * flut, 8.5, 0.22, dt),
      hz = m.hz.to(out * 0.8 + 0.06 * side2(th, g) + 0.02 * flut, 7, 0.2, dt),
      hx2 = m.hx2.to(hx * 0.8 + 0.035 * jolt, 7, 0.2, dt),
      hz2 = m.hz2.to(hz * 1.2 + 0.03 * flut, 6, 0.2, dt),
      free = x => (x > 0 ? x : x * 0.12);
    turn(B.hair1, free(hx), look * -0.35, hz + look * 0.05);
    turn(B.hair2, free(hx2), 0, hz2);
    const vx = m.vx.to(back * 0.9 + 0.035 * jolt + 0.03 * wind, 6.5, 0.24, dt),
      vz = m.vz.to(out + 0.03 * flut, 6, 0.25, dt),
      vx2 = m.vx2.to(vx * 0.7 + 0.05 * flut, 5.5, 0.2, dt),
      vz2 = m.vz2.to(vz * 1.3, 5, 0.2, dt);
    turn(B.veil1, free(vx) - (sit ? 0.05 : 0), 0, vz);
    turn(B.veil2, free(vx2), 0, vz2);
    turn(
      B.bag,
      m.bx.to(back * 0.8 + 0.07 * jolt, 6, 0.18, dt) - lean,
      0,
      min(0.02, m.bz.to(out * 0.6 - 0.03 * abs(jolt), 7, 0.25, dt)),
    );
  }
  for (let i = 0; i < BONES * 12; i++) out[o + i] = M[i];
}
/** Which side the weight is on, for what swings from it. */
function side2(th, g) {
  return sin(th - 0.6) * g;
}
