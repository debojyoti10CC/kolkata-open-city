// The Kolkata Metro: trains that keep to a timetable, and you as a passenger.
//
// Main export: Metro, made once by game.js. It calls update() every frame, and light() after the sky is set.
// The lines come from outer.json (M.metro), rails.js makes the shapes, this file does everything that happens.
//
// Trains are not moved step by step. Where train k of a line is at time t follows from t alone (see where()).
// So jumping ahead in time is easy: that is how a train always comes soon, and how you skip to the next station.
//
// Under the ground the camera only sees layer 1: tunnels, trains and people. The city above stays on layer 0.
//
// Short names: l line, k number of a train on it, s, a, h as in rails.js, st a station { n, bn, s, x, z },
//   leg one stretch between two stations. G is the Game, p the Player.
// p.metro is null, or where you are:
//   { l, st, s, a }        on the platform of st
//   { l, k, q, w, out }    in train k: q metres from its middle along the line, w across; out: seen from outside
import * as THREE from 'three';
import { M } from './geo.js';
import { U } from './env.js';
import { ready, onOuter } from './outer.js';
import {
  at,
  off,
  level,
  H,
  piece,
  piers,
  entrances,
  coach,
  cab,
  leaf,
  mats,
  shine,
  DOORS,
  HW,
} from './rails.js';
const cl = THREE.MathUtils.clamp,
  ease = THREE.MathUtils.smoothstep,
  // m/s and m/s²: top speed and how hard trains brake and speed up
  VMAX = 20,
  ACC = 1,
  // seconds at a station, and at the end of a line
  STOP = 20,
  TURN = 45,
  // seconds between trains, at least
  GAP = 170,
  FARE = 20,
  // length of a piece of line that is built in one go, and how far away you can see it
  PIECE = 200,
  SEE = 750,
  // the most coaches drawn at once
  MOST = 56;
/** Seconds to go d metres from standstill to standstill. */
const secs = d => (d > (VMAX * VMAX) / ACC ? d / VMAX + VMAX / ACC : 2 * Math.sqrt(d / ACC));
/** [metres done, speed] after u seconds of a stretch of d metres. */
function run(d, u) {
  const T = secs(d),
    v = Math.min(VMAX, Math.sqrt(d * ACC)),
    ta = v / ACC;
  if (u < ta) return [(ACC * u * u) / 2, ACC * u];
  if (u > T - ta) return [d - (ACC * (T - u) ** 2) / 2, ACC * (T - u)];
  return [(v * ta) / 2 + v * (u - ta), v];
}
/** Works out the round trip of a line: l.legs, l.C seconds for all of it, l.N trains, l.gap seconds between them. */
function plan(l) {
  const n = l.st.length;
  let t = 0;
  l.legs = [];
  const add = (a, b, dir) => {
    const wait = a == (dir > 0 ? 0 : n - 1) ? TURN : STOP,
      d = Math.abs(l.st[b].s - l.st[a].s);
    l.legs.push({ a, b, dir, t, wait, d });
    t += wait + secs(d);
  };
  for (let i = 0; i < n - 1; i++) add(i, i + 1, 1);
  for (let i = n - 1; i > 0; i--) add(i, i - 1, -1);
  l.C = t;
  l.N = Math.max(2, Math.floor(t / GAP));
  l.gap = t / l.N;
}
/**
 * Where train k of line l is at time t: { leg, s, v speed, door 0..1, left seconds until it departs,
 * to seconds until it reaches the next station }.
 */
function where(l, k, t) {
  const p = (((t + k * l.gap) % l.C) + l.C) % l.C;
  let a = 0,
    b = l.legs.length - 1;
  while (a < b) {
    const m = (a + b + 1) >> 1;
    l.legs[m].t <= p ? (a = m) : (b = m - 1);
  }
  const leg = l.legs[a],
    u = p - leg.t,
    s = l.st[leg.a].s,
    to = leg.wait + secs(leg.d) - u;
  if (u < leg.wait)
    return {
      leg,
      s,
      v: 0,
      to,
      left: leg.wait - u,
      door: cl(Math.min(u - 0.8, leg.wait - 1.6 - u) / 1.2, 0, 1),
    };
  const [d, v] = run(leg.d, u - leg.wait);
  return { leg, s: s + d * leg.dir, v, to, left: 0, door: 0 };
}
/**
 * How far left of the line a coach at s runs. At the end of the line a train goes back from the platform it came
 * to, and crosses to the other track a little further on.
 */
function lane(l, leg, s) {
  const o = off(l, s) * leg.dir;
  if (leg.a != (leg.dir > 0 ? 0 : l.st.length - 1)) return o;
  const d = (s - l.st[leg.a].s) * leg.dir;
  return o * (ease(d, H(l) + 10, H(l) + 130) * 2 - 1);
}
const X = new THREE.Vector3(),
  Y = new THREE.Vector3(),
  Z = new THREE.Vector3(),
  O = new THREE.Vector3(),
  mat = new THREE.Matrix4(),
  A = {},
  B = {};
/** All metro lines. See the top of this file. */
export class Metro {
  /** G is the Game. Nothing happens until the outer city has loaded. */
  constructor(G) {
    this.G = G;
    this.t = 1000;
    this.on = false;
    // the pieces of line: { l, i, x, z, deep, g its group or null }
    this.pieces = [];
    this.crowd = [];
    this.under = false;
    onOuter(() => this.start());
  }
  /** Sets up lines, entrances and coaches. */
  start() {
    const { G } = this;
    this.lines = M.metro.filter(l => l.open);
    for (const l of M.metro) {
      l.pads = l.st.map(s => s.s);
      // the last station of a line can reach a little into the stretch that will follow it
      const end = (l.y.length - 1) * 10,
        q = M.metro.find(o => o.id == l.of && o != l);
      if (q)
        for (const s of [0, end]) {
          const e = { ...at(l, s) };
          for (const z of [0, (q.y.length - 1) * 10]) {
            const o = { ...at(q, z) },
              near = z ? q.st.at(-1) : q.st[0];
            if (Math.hypot(o.x - e.x, o.z - e.z) < 40)
              l.pads.push(s ? s + Math.abs(z - near.s) : -Math.abs(z - near.s));
          }
        }
      for (let i = 0; i * PIECE < end; i++) {
        const o = { ...at(l, Math.min(end, i * PIECE + PIECE / 2)) };
        let hi = -99;
        for (let s = i * PIECE; s <= Math.min(end, i * PIECE + PIECE); s += 10)
          hi = Math.max(hi, level(l, s));
        this.pieces.push({ l, i, x: o.x, z: o.z, deep: hi < -8, g: null });
      }
      this.solid(l);
    }
    this.lines.forEach(plan);
    const g = entrances(this.lines);
    G.scene.add(g);
    // ---- the walls of the entrances
    this.doors = [];
    for (const l of this.lines)
      for (const [x, z, deg, i] of l.ent) {
        const r = (deg * Math.PI) / 180,
          c = Math.cos(r),
          s = Math.sin(r),
          p = (u, v) => [x + c * u + s * v, z - s * u + c * v];
        M.wall(...p(-3.2, -1.4), ...p(3.2, -1.4));
        M.wall(...p(-3.2, 1.4), ...p(3.2, 1.4));
        M.wall(...p(-3.2, -1.4), ...p(-3.2, 1.4));
        M.wall(...p(1.6, -1.4), ...p(1.6, 1.4));
        const o = p(4.6, 0);
        this.doors.push({ l, st: l.st[i], x: o[0], z: o[1], r: Math.atan2(c, -s) });
      }
    // ---- trains: one instanced mesh for each kind of part
    const t = mats(),
      inst = (list, n) =>
        list.map(([m, g]) => {
          const I = new THREE.InstancedMesh(g, m == 'stripe' ? t.metal : t[m], n);
          I.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          I.frustumCulled = false;
          I.castShadow = m != 'glass';
          I.receiveShadow = true;
          I.count = 0;
          I.layers.enable(1);
          if (m == 'stripe') {
            I.tint = true;
            I.setColorAt(0, new THREE.Color());
          }
          if (m == 'glass') I.renderOrder = 3;
          G.scene.add(I);
          return I;
        });
    this.coach = inst(coach(), MOST);
    this.cab = inst(cab(), MOST);
    this.leaf = inst(leaf(), MOST * 16);
    for (const l of this.lines) l.tint = new THREE.Color(l.col);
    // ---- people and lamps are seen on both layers
    G.ppl.m.forEach(m => m.layers.enable(1));
    G.scene.traverse(o => o.isLight && o.layers.enable(1));
    this.on = true;
  }
  /** Makes piers and ramps solid for cars and walkers. */
  solid(l) {
    for (const [x, z, r] of piers(l)) {
      M.wall(x - r, z, x + r, z);
      M.wall(x, z - r, x, z + r);
    }
    for (let s = 0; s < (l.y.length - 1) * 10; s += 10) {
      const y = level(l, s + 5);
      if (y > 4.6 || y < -5 || (!l.open && y < 4.6)) continue;
      const w = z => off(l, z) + 2.6;
      for (const k of [-1, 1]) {
        const a = { ...at(l, s, k * w(s)) },
          b = at(l, s + 10, k * w(s + 10));
        M.wall(a.x, a.z, b.x, b.z);
      }
    }
  }
  // ------ every frame
  /** Moves trains, and you if you are down here. mx, my: right and forward, -1..1. */
  update(dt, mx, my, fast) {
    if (!this.on) return;
    if (!this.hold) this.t += dt;
    const p = this.G.p,
      m = p.metro;
    if (m) m.st ? this.stand(dt, mx, my, fast) : this.ride(dt, mx, my);
    this.view();
    this.build();
    this.trains();
    this.folk(dt);
  }
  /** Chooses the layer that the camera sees. */
  view() {
    const { G } = this,
      m = G.p.metro;
    this.under = !!m && !m.out && level(m.l, m.st ? m.s : this.now.s + m.q) < 1;
    G.cam.layers.set(this.under ? 1 : 0);
    // the edge between dark and light is where the line comes out of the ground: show both there
    if (this.under && level(m.l, m.st ? m.s : this.now.s + m.q) > -7) G.cam.layers.enable(0);
  }
  /** Builds the pieces of line near the camera, one for each frame, and removes those far behind. */
  build(all = false) {
    const c = this.G.cam.position,
      m = this.G.p.metro,
      x = all && m ? this.G.p.x : c.x,
      z = all && m ? this.G.p.z : c.z,
      list = [];
    for (const q of this.pieces) {
      const d = Math.hypot(q.x - x, q.z - z),
        // tunnels only exist while you are in them
        want = q.deep ? m && m.l == q.l && d < 420 : d < SEE;
      if (want && !q.g) list.push([d, q]);
      else if (q.g && (d > SEE * 1.3 || (q.deep && (!m || m.l != q.l || d > 700)))) {
        this.G.scene.remove(q.g);
        q.g.children.forEach(e => e.geometry.dispose());
        q.g = null;
      }
    }
    if (!list.length) return;
    list.sort((a, b) => a[0] - b[0]);
    for (const [, q] of all ? list : list.slice(0, 1)) {
      q.g = piece(q.l, q.i * PIECE, Math.min((q.l.y.length - 1) * 10, (q.i + 1) * PIECE));
      q.g.updateMatrixWorld(true);
      this.G.scene.add(q.g);
    }
  }
  /** Puts coaches and doors where the timetable says. */
  trains() {
    const c = this.G.cam.position,
      m = this.G.p.metro;
    let n = 0,
      nc = 0,
      nl = 0;
    const put = (list, i, col) => {
      for (const I of list) {
        I.setMatrixAt(i, mat);
        if (I.tint) I.setColorAt(i, col);
      }
    };
    for (const l of this.lines)
      for (let k = 0; k < l.N; k++) {
        const w = where(l, k, this.t),
          o = at(l, w.s),
          mine = m && !m.st && m.l == l && m.k == k;
        if (Math.hypot(o.x - c.x, o.z - c.z) > 800 || (o.r < 0 && (!m || m.l != l))) continue;
        for (let i = 0; i < l.cars && n < MOST; i++) {
          const s = w.s + (i - (l.cars - 1) / 2) * 20,
            la = lane(l, w.leg, s);
          at(l, s - 6.8, lane(l, w.leg, s - 6.8), 0, A);
          at(l, s + 6.8, lane(l, w.leg, s + 6.8), 0, B);
          X.set(B.x - A.x, B.y - A.y, B.z - A.z).normalize();
          Z.set(-X.z, 0, X.x).normalize();
          Y.crossVectors(Z, X);
          O.set((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
          mat.makeBasis(X, Y, Z).setPosition(O);
          put(this.coach, n++, l.tint);
          // ---- doors: the side of the platform is the side of the middle of the line
          for (const side of [-1, 1]) {
            const open = side == -Math.sign(la) ? w.door * 0.62 : 0,
              z = -side * (HW - 0.05);
            for (const d of DOORS)
              for (const j of [-1, 1]) {
                const u = d + j * (0.325 + open);
                mat.setPosition(O.x + X.x * u + Z.x * z, O.y + X.y * u, O.z + X.z * u + Z.z * z);
                put(this.leaf, nl++, l.tint);
              }
          }
          if (i == 0 || i == l.cars - 1) {
            if (i == 0) {
              X.negate();
              Z.negate();
            }
            mat.makeBasis(X, Y, Z).setPosition(O);
            put(this.cab, nc++, l.tint);
          }
        }
        if (mine) this.now = w;
      }
    for (const [list, k] of [
      [this.coach, n],
      [this.cab, nc],
      [this.leaf, nl],
    ])
      for (const I of list) {
        I.count = k;
        I.instanceMatrix.needsUpdate = true;
        if (I.instanceColor) I.instanceColor.needsUpdate = true;
      }
  }
  /** Height of the platform you stand on, or null. */
  floor() {
    const m = this.G.p.metro;
    return m?.st && !m.out ? at(m.l, m.s).y + 1.1 : null;
  }
  /** Light and haze under the ground. Call after env.set(). */
  light(env) {
    const n = U.night.value;
    shine.value = this.under ? 1 + n * 0.4 : 1 + n * 2.5;
    if (!this.under) return;
    env.sun.intensity = 0;
    env.hemi.color.set('#fff3df');
    env.hemi.groundColor.set('#8f8678');
    env.hemi.intensity = 1.7 + n * 1.2;
    this.G.scene.fog.color.set('#0b0b0c');
    this.G.scene.fog.density = 0.004;
  }
  // ------ you
  /** Walking on a platform. */
  stand(dt, mx, my, fast) {
    const p = this.G.p,
      m = p.metro,
      k = Math.hypot(mx, my);
    let tv = 0;
    if (k > 0.1) {
      const d = p.yaw + Math.atan2(-mx, my) - p.r;
      p.r += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * 11);
      tv = (fast ? 6 : 2.1) * Math.min(1, k);
    }
    p.v += (tv - p.v) * Math.min(1, dt * 9);
    const o = at(m.l, m.s),
      vx = Math.sin(p.r) * p.v * dt,
      vz = Math.cos(p.r) * p.v * dt,
      e = H(m.l) - 15.5;
    m.s = cl(m.s + vx * o.tx + vz * o.tz, m.st.s - e, m.st.s + e);
    m.a = cl(m.a + vx * o.tz - vz * o.tx, -4.1, 4.1);
    // ---- step around the pillars, which stand 12 m apart
    const u = m.s - m.st.s + H(m.l) - 26,
      n = Math.round(u / 12),
      d = u - n * 12,
      r = Math.hypot(d, m.a);
    if (r < 0.85 && n >= 0 && n * 12 <= H(m.l) * 2 - 51) {
      m.s += (d / (r || 1)) * (0.85 - r);
      m.a += (r ? m.a / r : 1) * (0.85 - r);
    }
    const b = p.b;
    b.ph += p.v * dt * (p.v > 3 ? 2.9 : 4.4);
    b.amp += ((p.v > 0.15 ? Math.min(1.5, 0.6 + p.v * 0.17) : 0) - b.amp) * Math.min(1, dt * 9);
    this.place();
  }
  /** Sitting in a train: it moves, and you may walk about in it. */
  ride(dt, mx, my) {
    const p = this.G.p,
      m = p.metro,
      was = this.now,
      w = (this.now = where(m.l, m.k, this.t)),
      o = at(m.l, w.s + m.q),
      t = Math.atan2(o.tx, o.tz);
    // the view turns with the train
    if (m.t !== undefined) p.yaw += Math.atan2(Math.sin(t - m.t), Math.cos(t - m.t));
    m.t = t;
    if (!m.out && Math.hypot(mx, my) > 0.1) {
      const d = p.yaw + Math.atan2(-mx, my),
        vx = Math.sin(d) * 1.6 * dt,
        vz = Math.cos(d) * 1.6 * dt;
      m.q = cl(m.q + vx * o.tx + vz * o.tz, -m.l.cars * 10 + 1, m.l.cars * 10 - 1);
      m.w = cl(m.w + vx * o.tz - vz * o.tx, -0.75, 0.75);
      // the way through between two coaches is narrow
      if (Math.abs(((m.q + 200) % 20) - (m.l.cars % 2 ? 10 : 0)) < 0.6) m.w = cl(m.w, -0.3, 0.3);
    }
    if (was && was.leg != w.leg) {
      const q = m.l.st[w.leg.a];
      this.G.snd.chime?.();
      this.G.toast(
        q.n,
        w.leg.a == 0 || w.leg.a == m.l.st.length - 1 ? 'End of the line. This train goes back' : m.l.n,
      );
      if (m.nap) m.nap = false;
    }
    // ---- wheels over the joints of the rails
    this.clack = (this.clack || 0) + w.v * dt;
    if (this.clack > 13) {
      this.clack = 0;
      this.G.snd.clack?.(w.v);
    }
    if (m.out && level(m.l, w.s) < 5) m.out = false;
    this.place();
  }
  /** Gives the player the position that goes with p.metro. */
  place() {
    const p = this.G.p,
      m = p.metro,
      s = m.st ? m.s : this.now.s + m.q,
      a = m.st ? m.a : lane(m.l, this.now.leg, s) + m.w,
      o = at(m.l, s, a, 1.1);
    p.x = o.x;
    p.z = o.z;
    p.y = o.y;
    if (!m.st) {
      p.r = Math.atan2(o.tx * this.now.leg.dir, o.tz * this.now.leg.dir);
      p.v = 0;
    }
    Object.assign(p.b, { x: p.x, y: p.y, z: p.z, r: p.r, vis: !!m.st });
  }
  /** Place of the lamp i lamps along the platform, or the coach, from you. */
  lamp(i) {
    const m = this.G.p.metro;
    if (m.st) return at(m.l, m.s + i * 9, i % 2 ? 2 : -2, 5.2);
    const s = this.now.s + m.q + i * 5;
    return at(m.l, s, lane(m.l, this.now.leg, s), 2.9);
  }
  /** How far the camera may go from tx, tz towards dx, dz on a platform, at most d metres. */
  room(tx, tz, dx, dz, d) {
    const m = this.G.p.metro,
      o = at(m.l, m.s),
      side = (x, z) => (x - o.x) * o.tz - (z - o.z) * o.tx;
    let r = 0.3;
    // the line bends too little within a few metres to matter
    while (r < d && Math.abs(side(tx + dx * r, tz + dz * r)) < 4.2) r += 0.1;
    return r + 0.45;
  }
  /** The camera in a train, or beside it. Returns false if Player.camera should do it. lx, ly: turning, in radians. */
  camera(cam, lx, ly) {
    const p = this.G.p,
      m = p.metro;
    if (!m || m.st) return false;
    p.yaw -= lx;
    p.cp = cl(p.cp + ly, -0.9, 1.1);
    const pitch = p.cp - 0.16,
      cx = Math.sin(p.yaw) * Math.cos(pitch),
      cz = Math.cos(p.yaw) * Math.cos(pitch);
    if (m.out) {
      const o = at(m.l, this.now.s, lane(m.l, this.now.leg, this.now.s), 2),
        d = 34,
        e = Math.max(0.1, pitch + 0.25);
      X.set(o.x, o.y, o.z);
      cam.position.set(
        o.x - Math.sin(p.yaw) * Math.cos(e) * d,
        o.y + Math.sin(e) * d,
        o.z - Math.cos(p.yaw) * Math.cos(e) * d,
      );
      cam.lookAt(X);
    } else {
      const j = Math.min(1, this.now.v / 20) * 0.006;
      cam.position.set(p.x, p.y + 1.58 + Math.sin(this.t * 17) * j, p.z);
      cam.lookAt(p.x + cx, cam.position.y - Math.sin(pitch), p.z + cz);
    }
    const f = m.out ? 58 : 66;
    if (cam.fov != f) {
      cam.fov = f;
      cam.updateProjectionMatrix();
    }
    p.fov = 58;
    p.cam.set(1e6, 0, 0);
    return true;
  }
  /** The entrance within 3 m of you, if you are on foot in the street. */
  door() {
    const p = this.G.p;
    if (!this.on || p.car || p.tram || p.metro) return null;
    return this.doors.find(d => Math.hypot(d.x - p.x, d.z - p.z) < 3) || null;
  }
  /** The first train that you can board from where you stand now, as its number, or -1. */
  boards() {
    const m = this.G.p.metro;
    let best = -1,
      bd = 9;
    for (let k = 0; k < m.l.N; k++) {
      const w = where(m.l, k, this.t);
      if (m.l.st[w.leg.a] != m.st || w.door < 0.9) continue;
      // two trains can stand here: take the one on your side
      const d = Math.abs(lane(m.l, w.leg, m.s) - m.a);
      if (d < bd) {
        bd = d;
        best = k;
      }
    }
    return best;
  }
  /** Seconds until the next train in direction dir can be boarded at your station, and where it goes. */
  next(dir) {
    const m = this.G.p.metro,
      i = m.l.st.indexOf(m.st);
    let t = 1e9;
    for (const leg of m.l.legs)
      if (leg.a == i && leg.dir == dir)
        for (let k = 0; k < m.l.N; k++) {
          const p = (((this.t + k * m.l.gap) % m.l.C) + m.l.C) % m.l.C;
          t = Math.min(t, (leg.t - p + m.l.C) % m.l.C);
        }
    return t < 1e9 ? [t, (dir > 0 ? m.l.st.at(-1) : m.l.st[0]).n] : null;
  }
  /** Another open line that stops here too: { l, st } or undefined. */
  change() {
    const m = this.G.p.metro;
    for (const l of this.lines)
      if (l != m.l)
        for (const st of l.st) if (Math.hypot(st.x - m.st.x, st.z - m.st.z) < 450) return { l, st };
  }
  /** Moves the clock on so that a train comes to your station in s seconds. */
  soon(s) {
    const a = [1, -1].map(d => this.next(d)?.[0] ?? 1e9);
    this.t += Math.max(0, Math.min(...a) - s);
  }
  /** Puts you on the platform of station st of line l. end: 1 or -1, the stairs you come from. */
  arrive(l, st, end = 1) {
    const p = this.G.p,
      o = at(l, st.s);
    p.metro = { l, st, s: st.s + end * (H(l) - 24), a: 1.4 };
    p.yaw = p.r = Math.atan2(-o.tx * end, -o.tz * end);
    p.v = 0;
    p.cp = 0.16;
    this.soon(9);
    this.settle();
  }
  /** After a jump: puts everything in place at once. */
  settle() {
    this.place();
    this.G.p.cam.set(1e6, 0, 0);
    this.build(true);
    this.people(true);
  }
  /** Waits for the city around you, if you can see it from the line. */
  async streets() {
    const p = this.G.p;
    if (!(p.y > 0)) return;
    // trains wait too, or you could miss yours
    this.hold = true;
    await ready(p.x, p.z);
    this.hold = false;
  }
  /** Goes dark, runs f, and comes back. Until then busy keeps the player from starting anything else. */
  async dark(f) {
    this.busy = true;
    try {
      await this.G.fade(f);
    } finally {
      this.busy = false;
    }
  }
  /** Down the stairs of the entrance d. */
  async enter(d) {
    const { G } = this;
    if (this.busy) return;
    await this.dark(async () => {
      // on the platform, start at the end that is nearer to this entrance
      const o = at(d.l, d.st.s),
        e = (d.x - o.x) * o.tx + (d.z - o.z) * o.tz > 0 ? 1 : -1;
      this.arrive(d.l, d.st, e);
      if (G.money >= FARE) G.pay(-FARE, 'Metro ticket');
      await this.streets();
    });
    const c = this.change();
    G.card(
      d.l.n,
      d.st.n,
      d.st.bn,
      c ? `Change here for the ${c.l.n}` : 'Trains keep left, on both sides of the platform',
    );
  }
  /** Up to the street. */
  async leave() {
    const { G } = this,
      m = G.p.metro;
    if (this.busy || !m) return;
    // from a train: out at the station it stands in or comes to next
    const w = this.now,
      st = m.st || m.l.st[w.left ? w.leg.a : w.leg.b];
    await this.dark(async () => {
      const o = at(m.l, m.st ? m.s : st.s),
        all = this.doors.filter(d => d.l == m.l && d.st == st),
        d = all.sort((a, b) => Math.hypot(a.x - o.x, a.z - o.z) - Math.hypot(b.x - o.x, b.z - o.z))[0];
      this.quit();
      Object.assign(G.p, { x: d.x, z: d.z, r: d.r, yaw: d.r, v: 0 });
      Object.assign(G.p.b, { x: d.x, z: d.z, r: d.r });
      await ready(d.x, d.z);
    });
  }
  /** Ends the visit to the metro without moving you. */
  quit() {
    const p = this.G.p;
    if (!p.metro) return;
    p.metro = null;
    p.y = 0;
    p.b.y = 0;
    p.b.vis = true;
    p.cam.set(1e6, 0, 0);
    p.cp = 0.16;
    this.under = false;
    this.G.cam.layers.set(0);
    this.people();
  }
  /** The F key: into the train, or out of it. */
  keyF() {
    const { G } = this,
      p = G.p,
      m = p.metro;
    if (this.busy) return;
    if (m.st) {
      const k = this.boards();
      if (k < 0) {
        G.toast('No train just now', 'Wait until the doors open');
        return;
      }
      this.now = where(m.l, k, this.t);
      const L = m.l.cars * 10 - 3;
      let q = cl(m.s - this.now.s, -L, L);
      // through the nearest door
      const c = (Math.floor(q / 20 + m.l.cars / 2) - m.l.cars / 2 + 0.5) * 20;
      q = c + DOORS.reduce((a, b) => (Math.abs(b - (q - c)) < Math.abs(a - (q - c)) ? b : a));
      p.metro = { l: m.l, k, q, w: 0, out: false };
      p.v = 0;
      const o = at(m.l, m.s),
        d = this.now.leg.dir;
      // look forward and a little out of the window
      p.yaw = Math.atan2(o.tx * d, o.tz * d) + 0.7;
      p.cp = 0.16;
      this.place();
      this.people();
      const e = d > 0 ? m.l.st.at(-1) : m.l.st[0];
      G.toast(`${m.l.n} to ${e.n}`, `Next: ${m.l.st[this.now.leg.b].n}`);
    } else {
      const w = this.now;
      if (w.door < 0.5) {
        G.toast('The doors are closed', `Next: ${m.l.st[w.leg.b].n}`);
        return;
      }
      const s = w.s + m.q,
        side = Math.sign(lane(m.l, w.leg, s)),
        e = H(m.l) - 16;
      p.metro = { l: m.l, st: m.l.st[w.leg.a], s: cl(s, w.s - e, w.s + e), a: side * 3.6 };
      const o = at(m.l, s);
      p.yaw = p.r = Math.atan2(-o.tz * side, o.tx * side);
      p.cp = 0.16;
      this.place();
      p.cam.set(1e6, 0, 0);
    }
  }
  /** The space bar: change lines on a platform, or close your eyes until the next station. */
  async space() {
    const { G } = this,
      m = G.p.metro;
    if (this.busy) return;
    if (m.st) {
      const c = this.change();
      if (!c) return;
      await this.dark(() => {
        this.arrive(c.l, c.st);
        return this.streets();
      });
      G.card(c.l.n, c.st.n, c.st.bn, 'The same ticket is good here');
      return;
    }
    // no use if we are nearly there
    if (this.now.to < 14) return;
    await this.dark(() => {
      this.t += Math.max(0, where(m.l, m.k, this.t).to - 8);
      this.now = where(m.l, m.k, this.t);
      m.t = undefined;
      this.settle();
      return this.streets();
    });
  }
  /** The C key: look at the train from outside, where there is an outside. */
  keyC() {
    const m = this.G.p.metro;
    if (m.st) return;
    if (!m.out && level(m.l, this.now.s) < 5) this.G.toast('Nothing to see', 'We are under the ground');
    else m.out = !m.out;
  }
  /** Name for the line of text beside the small map. */
  label() {
    const m = this.G.p.metro;
    if (m.st) return m.st.n;
    const w = this.now;
    return w.left ? m.l.st[w.leg.a].n : 'Next: ' + m.l.st[w.leg.b].n;
  }
  /** Key hints. K(key, text) makes one. */
  hints(K) {
    const p = this.G.p,
      m = p.metro;
    if (this.busy) return '';
    if (!m) {
      const d = this.door();
      return d ? K('E', this.G.free() ? `Metro: ${d.st.n}, ₹${FARE}` : 'Metro: finish this job first') : '';
    }
    if (m.st) {
      let h = '';
      const k = this.boards();
      if (k >= 0) {
        const w = where(m.l, k, this.t);
        h += K('F', `Get in, to ${(w.leg.dir > 0 ? m.l.st.at(-1) : m.l.st[0]).n}`);
      } else {
        // the track beside you: trains up the line stop on the left
        const n = this.next(m.a > 0 ? 1 : -1) || this.next(m.a > 0 ? -1 : 1);
        h += `<span>${n[1]} in ${Math.max(1, Math.round(n[0]))} s</span>`;
      }
      const c = this.change();
      if (c) h += K('Space', 'Change to the ' + c.l.n);
      return h + K('E', 'Way out');
    }
    const w = this.now;
    if (w.door > 0.5) return K('F', 'Get off at ' + m.l.st[w.leg.a].n) + K('C', 'View');
    return (w.to > 14 ? K('Space', 'Skip to the next station') : '') + K('C', 'View');
  }
  /** Words on the four touch buttons: F, E, H or C, Space. */
  pad() {
    const m = this.G.p.metro;
    if (!m) return ['Get in, out', !this.busy && this.door() ? 'Go in' : 'Talk', 'Horn', 'Brake'];
    if (m.st) return ['Get in', 'Way out', 'View', this.change() ? 'Change' : '–'];
    return ['Get off', '–', 'View', 'Skip'];
  }
  // ------ other passengers
  /**
   * Fills the platform near you, and your coach. Each one has on: 'p' a platform or 't' your train,
   * u, v where (s, a on a platform; q, w in a train), and go: a place to walk to [u, v, what then].
   */
  people(fresh = false) {
    const G = this.G,
      m = G.p.metro,
      N = Math.round(G.Q.people / 8) + 4;
    const drop = f => {
      this.crowd = this.crowd.filter(c => {
        if (!f(c)) return true;
        G.ppl.remove(c);
        return false;
      });
    };
    if (!m || fresh) drop(() => true);
    if (!m) {
      this.home = null;
      return;
    }
    const s = m.st ? m.s : this.now.s,
      st = m.l.st.find(q => Math.abs(q.s - s) < 330) || null,
      add = (on, u, v) => {
        const c = G.ppl.rand();
        Object.assign(c, { on, u, v, r: Math.random() * 6, metro: true });
        this.crowd.push(c);
        return c;
      };
    if (this.home != st) {
      drop(c => c.on == 'p');
      this.home = st;
      if (st)
        for (let i = 0; i < N; i++) {
          // near you, so that they can be seen
          const c = add(
            'p',
            st.s + (Math.random() - 0.5) * (H(m.l) * 2 - 50),
            (Math.random() < 0.5 ? -1 : 1) * (1.6 + Math.random() * 1.7),
          );
          if (m.st && i < N * 0.6)
            c.u = cl(m.s + (Math.random() - 0.5) * 50, st.s - H(m.l) + 20, st.s + H(m.l) - 20);
        }
    }
    if (m.st) drop(c => c.on == 't');
    else if (!this.crowd.some(c => c.on == 't'))
      for (let i = 0; i < N; i++) {
        const c = add('t', 0, 0);
        this.seat(c, m);
      }
  }
  /** Finds a place to stand in the train for c, not right in front of your eyes. */
  seat(c, m) {
    let u, v;
    do {
      u = m.q + (Math.random() - 0.5) * 34;
      v = (Math.random() < 0.5 ? -1 : 1) * (0.55 + Math.random() * 0.3);
    } while (Math.abs(u - m.q) < 1.3 || Math.abs(u) > m.l.cars * 10 - 1.5);
    c.u = u;
    c.v = v;
    c.face = v > 0 ? 1 : -1;
  }
  /** Moves the other passengers. */
  folk(dt) {
    const m = this.G.p.metro;
    if (!m) {
      if (this.crowd.length) this.people();
      return;
    }
    this.pt = (this.pt || 0) - dt;
    if (this.pt < 0) {
      this.pt = 0.5;
      this.people();
      this.swap();
    }
    const w = m.st ? null : this.now,
      gone = [];
    for (const c of this.crowd) {
      let moving = 0;
      if (c.go) {
        const du = c.go[0] - c.u,
          dv = c.go[1] - c.v,
          d = Math.hypot(du, dv),
          st = 1.35 * dt;
        if (d < st) {
          [c.u, c.v] = c.go;
          c.go[2](c);
          if (c.out) gone.push(c);
        } else {
          c.u += (du / d) * st;
          c.v += (dv / d) * st;
          c.dir = [du / d, dv / d];
          moving = 1;
        }
      }
      const s = c.on == 't' ? (w ? w.s : 0) + c.u : c.u,
        a = c.on == 't' && w ? lane(m.l, w.leg, s) + c.v : c.v,
        o = at(m.l, s, a, 1.1);
      c.x = o.x;
      c.y = o.y;
      c.z = o.z;
      // which way they face: where they walk, or across to the window or track
      const [f, g] = moving ? c.dir : [0.25 * Math.sin(c.seed), c.face || (c.v > 0 ? 1 : -1)],
        r = Math.atan2(o.tx * f + o.tz * g, o.tz * f - o.tx * g),
        d = r - c.r;
      c.r += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * 7);
      c.ph += moving * dt * 5.9;
      c.amp += ((moving ? 0.85 : 0) - c.amp) * Math.min(1, dt * 9);
    }
    for (const c of gone) {
      this.G.ppl.remove(c);
      this.crowd.splice(this.crowd.indexOf(c), 1);
    }
  }
  /** While doors are open near you, some get in and some get out. */
  swap() {
    const m = this.G.p.metro,
      st = m.st || (this.now.door > 0.9 && m.l.st[this.now.leg.a]);
    if (!st) return;
    const L = m.l.cars * 10 - 3;
    for (let k = 0; k < m.l.N; k++) {
      const w = where(m.l, k, this.t);
      if (m.l.st[w.leg.a] != st || w.door < 0.9) continue;
      const id = k + ':' + w.leg.a + ':' + w.leg.dir,
        mine = !m.st && m.k == k,
        side = Math.sign(lane(m.l, w.leg, w.s)),
        gate = u => {
          const c = (Math.floor(cl(u, -L, L) / 20 + m.l.cars / 2) - m.l.cars / 2 + 0.5) * 20;
          return c + DOORS.reduce((a, b) => (Math.abs(b - (u - c)) < Math.abs(a - (u - c)) ? b : a));
        };
      // ---- too late to start walking, or done already for this stop
      if (w.left < 9 || this.did == id) continue;
      this.did = id;
      for (const c of this.crowd) {
        if (c.go || Math.random() < 0.35) continue;
        if (c.on == 'p' && Math.sign(c.v) == side) {
          const u = w.s + gate(c.u - w.s);
          if (Math.abs(u - c.u) > 7) continue;
          c.go = [
            u,
            side * 3.9,
            () => {
              c.go = [
                u,
                side * 5.4,
                () => {
                  c.go = null;
                  if (!mine || this.G.p.metro !== m) c.out = true;
                  else {
                    c.on = 't';
                    c.u = u - this.now.s;
                    c.v = -side * 0.6;
                    c.face = -side;
                  }
                },
              ];
            },
          ];
        } else if (c.on == 't' && mine && Math.random() < 0.5) {
          const u = gate(c.u);
          c.go = [
            u,
            -side * 0.9,
            () => {
              c.on = 'p';
              c.u = this.now.s + u;
              c.v = side * 5;
              const e = st.s + (H(m.l) - 17) * (c.u > st.s ? 1 : -1);
              c.go = [
                c.u,
                side * 3,
                () => {
                  c.go = [e, side * 2.4, () => (c.out = true)];
                },
              ];
            },
          ];
        }
      }
    }
  }
}
