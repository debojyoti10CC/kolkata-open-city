// Cars, buses, autos and trams that keep left and mostly behave.
// Main export: Traffic. These vehicles slide along the street graph of geo.js, which is much cheaper than
// the full driving model in player.js.
//
// A vehicle a has: kind; x, z in metres; h heading in radians (0 is east); v 3D model; d its figures;
//   E the street edge it is on, s metres along it, next the edge after that
//   y height of the road under it, more than 0 on a flyover, and tilt, its slope there in radians
//   sp speed and want the speed it likes, m/s; off 0..1 picks its lane
//   stuck, ghost, way, knock  timers in seconds: waiting, driving through others, making room, knocked
//   kx, kz, kr  a knock from your car, sideways in m/s and turning in radians per second
// Elsewhere: f metres in front, l metres to the side, obs things to stop for.
import * as THREE from 'three';
import { M, nearRoad } from './geo.js';
import { makeVehicle, def, spin } from './vehicles.js';
// what can appear. A kind that is listed more often is seen more often
const KINDS = [
  'taxi',
  'taxi',
  'taxi',
  'taxi',
  'car',
  'car',
  'car',
  'car',
  'auto',
  'auto',
  'bus',
  'bus',
  'rick',
  'truck',
];
// the street corners. A function, because the map loads after this file
const N = () => M.nodes;
/** All the vehicles that drive themselves. */
export class Traffic {
  /** n is how many vehicles to keep around you. */
  constructor(scene, n) {
    this.s = scene;
    this.n = n;
    this.a = [];
    this.i = 0;
    // pool: models waiting to be used again. jam: 1 is normal traffic, less is emptier
    this.trams = [];
    this.walkers = [];
    this.pool = {};
    this.jam = 1;
  }
  /** A model of kind k, used before if there is one. */
  get(k) {
    const p = this.pool[k];
    if (p?.length) return p.pop();
    return makeVehicle(k, this.i++);
  }
  /** Takes vehicle a off the street and keeps its model for later. */
  drop(a) {
    this.s.remove(a.v);
    (this.pool[a.kind] || (this.pool[a.kind] = [])).push(a.v);
    this.a.splice(this.a.indexOf(a), 1);
  }
  /**
   * Adds a vehicle on a street r0 to r1 metres from x, z. Returns it, or nothing after 10 failed tries.
   */
  spawn(x, z, r0, r1) {
    for (let t = 0; t < 10; t++) {
      const an = Math.random() * 6.283,
        d = r0 + Math.random() * (r1 - r0),
        q = nearRoad(x + Math.cos(an) * d, z + Math.sin(an) * d, 3, 50);
      if (!q) continue;
      const dd = Math.hypot(q.x - x, q.z - z);
      if (dd < r0 * 0.85 || dd > r1 * 1.15) continue;
      let kind = KINDS[(Math.random() * KINDS.length) | 0];
      // buses and trucks need a big road, and only rickshaws fit the narrow ones
      if (
        ((kind == 'bus' || kind == 'truck') && (q.r.c > 1 || q.r.w < 7.5)) ||
        (q.r.w < 5.8 && kind != 'rick')
      )
        continue;
      if (kind == 'rick' && q.r.c < 2) kind = 'taxi';
      // go one way or the other, as far as one-way streets allow
      let E = M.adj[q.s.a].find(e => e.b == q.s.b && e.r == q.r),
        s = q.t * q.s.l;
      if (!E || Math.random() < 0.5) {
        const F = M.adj[q.s.b].find(e => e.b == q.s.a && e.r == q.r);
        if (F) {
          E = F;
          s = q.s.l - s;
        }
      }
      if (!E || E.blk) continue;
      const a = {
        kind,
        E,
        s,
        sp: 0,
        want:
          (kind == 'rick' ? 1.6 : kind == 'bus' ? 8 : 9.5) *
          (0.8 + Math.random() * 0.4) *
          [1.25, 1.1, 1, 0.8][q.r.c],
        stuck: 0,
        off: Math.random(),
      };
      const [px, pz, h] = this.at(a);
      if (this.a.some(b => Math.hypot(b.x - px, b.z - pz) < 9)) continue;
      // nor on top of somebody who crosses the road
      if (this.walkers.some(p => Math.hypot(p.x - px, p.z - pz) < def(kind).L / 2 + 1)) continue;
      a.x = px;
      a.z = pz;
      a.y = a.tilt = 0;
      a.h = h;
      a.d = def(kind);
      a.v = this.get(kind);
      a.rad = a.d.W * 0.6;
      a.sp = a.want * 0.7;
      this.s.add(a.v);
      this.a.push(a);
      this.pose(a);
      return a;
    }
  }
  /** How many metres left of the middle vehicle a drives on edge E. */
  lane(a, E) {
    const w = E.r.w,
      o = E.r.o;
    if (a.kind == 'rick' && !E.r.b) return w / 2 - 0.65;
    if (E.r.b) return 2.3 + (a.off > 0.5 ? 3.6 : 0);
    if (o) {
      return w > 7 ? (a.off > 0.5 ? 1 : -1) * w * 0.22 : 0;
    }
    return w > 10 ? (a.off > 0.5 ? w * 0.14 : w * 0.34) : w * 0.24;
  }
  /** Where vehicle a should be, or will be after "ahead" more metres. Returns [x, z, heading, height, slope]. */
  at(a, ahead = 0) {
    let E = a.E,
      s = a.s + ahead;
    if (s > E.l && a.next) {
      s -= E.l;
      E = a.next;
      s = Math.min(s, E.l);
    }
    const n = N(),
      ax = n[E.a * 2],
      az = n[E.a * 2 + 1],
      dx = (n[E.b * 2] - ax) / E.l,
      dz = (n[E.b * 2 + 1] - az) / E.l,
      o = this.lane(a, E),
      // only a flyover has a height
      ya = E.r.e ? M.ny[E.a] : 0,
      yb = E.r.e ? M.ny[E.b] : 0;
    return [
      ax + dx * s + dz * o,
      az + dz * s - dx * o,
      Math.atan2(-dz, dx),
      ya + ((yb - ya) * Math.max(0, s)) / E.l,
      Math.atan2(yb - ya, E.l),
    ];
  }
  /**
   * Chooses the next street at the corner: mostly straight on and along bigger roads, with some luck.
   * Turns back if there is no other way.
   */
  pick(a) {
    const L = M.adj[a.E.b].filter(
      e =>
        e.b != a.E.a &&
        !e.blk &&
        e.r.c <= 3 &&
        (e.r.w >= 5.8 || a.kind == 'rick') &&
        !(e.r.e && a.kind == 'rick') &&
        !(a.d.L > 5 && (e.r.c > 1 || e.r.w < 7)),
    );
    if (!L.length) return M.adj[a.E.b].find(e => e.b == a.E.a) || null;
    const n = N(),
      h = e => Math.atan2(n[e.b * 2 + 1] - n[e.a * 2 + 1], n[e.b * 2] - n[e.a * 2]),
      h0 = h(a.E);
    let best = null,
      bs = -9;
    for (const e of L) {
      let d = Math.abs(Math.atan2(Math.sin(h(e) - h0), Math.cos(h(e) - h0)));
      const s = -d * 1.0 - (e.r.c - a.E.r.c) * 0.35 + Math.random() * 1.7;
      if (s > bs) {
        bs = s;
        best = e;
      }
    }
    return best;
  }
  /** You used the horn in car c: whoever is just in front makes room for five seconds. */
  horn(c) {
    const fx = Math.cos(c.h),
      fz = -Math.sin(c.h);
    for (const a of this.a) {
      const dx = a.x - c.x,
        dz = a.z - c.z,
        f = dx * fx + dz * fz;
      if (f > 0 && f < 16 && Math.abs(dx * fz - dz * fx) < 3 && Math.abs(a.y - (c.y || 0)) < 2.5) a.way = 5;
    }
  }
  /** Moves the 3D model. */
  pose(a) {
    a.v.position.set(a.x, a.y, a.z);
    a.v.rotation.y = a.h;
    a.v.rotation.z = a.tilt;
  }
  /**
   * Moves all the traffic by dt seconds. x, z is where you are. obs is a list of things to stop for,
   * each with x, z, L and W in metres. walkers are the people in the street, who are given way too.
   */
  update(dt, x, z, obs, walkers = []) {
    this.walkers = walkers;
    // ---- keep the streets filled. New ones appear out of sight, except at the start
    const cap = Math.round(this.n * this.jam);
    let b = 2;
    while (this.a.length < cap && b--) this.spawn(x, z, this.a.length < cap * 0.5 ? 25 : 110, 230);
    for (let i = this.a.length - 1; i >= 0; i--) {
      const a = this.a[i];
      if (Math.hypot(a.x - x, a.z - z) > 270 || a.dead) {
        this.drop(a);
        continue;
      }
      const fx = Math.cos(a.h),
        fz = -Math.sin(a.h);
      // ---- how fast it may go. lim is lowered by each reason to slow down
      let lim = a.want;
      a.next = a.next || this.pick(a);
      if (a.next) {
        // slow down before a sharp corner
        const n = N(),
          q = a.next,
          h = Math.atan2(-(n[q.b * 2 + 1] - n[q.a * 2 + 1]), n[q.b * 2] - n[q.a * 2]);
        const d = Math.abs(Math.atan2(Math.sin(h - a.h), Math.cos(h - a.h)));
        if (d > 0.5 && a.E.l - a.s < 12) lim = Math.min(lim, 3.6);
      }
      let blk = null;
      // chk(o): is o in the way? Then keep a gap
      const chk = (o, L = o.L || 4, W = o.W || 1.7) => {
        // what is on a flyover does not stop what is under it
        if (Math.abs((o.y || 0) - a.y) > 2.5) return;
        const dx = o.x - a.x,
          dz = o.z - a.z,
          f = dx * fx + dz * fz;
        if (f <= 0 || f > 16) return;
        const l = Math.abs(dx * fz - dz * fx);
        const gap = f - a.d.L / 2 - L / 2;
        if (l < (a.d.W + W) / 2 + 0.25 && gap < 9) {
          const v = Math.max(0, (gap - 1.6) * 1.1);
          if (v < lim) {
            lim = v;
            blk = o;
          }
        }
      };
      if (!(a.ghost > 0)) {
        for (const o of this.a) if (o !== a && (o.kind != 'rick' || a.kind == 'rick')) chk(o);
      }
      if (a.way > 0) {
        a.way -= dt;
        a.ghost = 1;
      }
      for (const o of obs) chk(o);
      for (const t of this.trams) for (const c of t.cars) chk(c);
      for (const w of walkers) chk(w, 0.5, 0.5);
      // somebody who stands in the way of a waiting vehicle walks on
      if (blk?.idle && a.sp < 0.4) blk.idle = false;
      // ---- stuck: after a while drive through other traffic, but only sound the horn at you
      a.ghost = Math.max(0, (a.ghost || 0) - dt);
      if (a.sp < 0.4 && blk) {
        a.stuck += dt;
        if (a.stuck > 5 && !obs.includes(blk)) {
          a.ghost = 2.5;
          a.stuck = 0;
        }
        if (obs.includes(blk) && a.stuck > 2.5) {
          a.stuck = -5;
          this.honk?.(a);
        }
      } else if (a.way > 0) {
        a.stuck = 0;
      } else a.stuck = Math.min(a.stuck, 0) + (a.stuck < 0 ? dt : 0);
      if (a.knock > 0) {
        a.knock -= dt;
        lim = 0;
      }
      // ---- move along the street
      a.sp += THREE.MathUtils.clamp(lim - a.sp, -14 * dt, 3.4 * dt);
      a.s += a.sp * dt;
      if (a.s >= a.E.l) {
        a.s -= a.E.l;
        if (!a.next) {
          a.dead = 1;
          continue;
        }
        a.E = a.next;
        a.next = null;
      }
      // ---- knocked by your car: slide, and calm down
      if (a.kx || a.kz || a.kr) {
        a.x += a.kx * dt;
        a.z += a.kz * dt;
        a.h += (a.kr || 0) * dt;
        const e = Math.exp(-dt * 3.2);
        a.kx *= e;
        a.kz *= e;
        a.kr = (a.kr || 0) * e;
        if (Math.abs(a.kx) + Math.abs(a.kz) < 0.05) a.kx = a.kz = a.kr = 0;
      }
      // ---- glide towards the lane. When making room, w metres further left
      const [tx, tz, h, y, tilt] = this.at(a);
      a.y = y;
      a.tilt += (tilt - a.tilt) * Math.min(1, dt * 6);
      const k = Math.min(1, dt * (a.way > 0 ? 1.2 : 3.2)),
        w = a.way > 0 ? Math.min(1.3, a.E.r.w * 0.15) : 0;
      a.x += (tx - Math.sin(h) * w - a.x) * k;
      a.z += (tz - Math.cos(h) * w - a.z) * k;
      // ---- turn towards a point a little ahead
      let mv = h;
      const T = this.at(a, 3.5 + a.d.L * 0.4);
      const ax = T[0] - a.x,
        az = T[1] - a.z;
      if (ax * ax + az * az > 1) mv = Math.atan2(-az, ax);
      let d = Math.atan2(Math.sin(mv - a.h), Math.cos(mv - a.h));
      const tr = THREE.MathUtils.clamp(d, -1, 1) * Math.min(1, dt * (1 + a.sp * 0.45)) * Math.min(1, a.sp);
      a.h += tr;
      spin(a.v, a.sp * dt, THREE.MathUtils.clamp(d * 1.2, -0.5, 0.5));
      this.pose(a);
    }
    for (const t of this.trams) this.tram(t, dt, obs);
  }
  // ---- trams run on the real rails
  /**
   * Puts n trams of two cars each on the longest tracks.
   * A track is { p points, s metres from the start at each point, l length }.
   * A tram t is { cars, w track, s metres along it, dir 1 or -1, sp speed, stop seconds left at a stop,
   * trail where the front has been, hold seconds blocked, go seconds of pushing on, next metres to a stop }.
   */
  initTrams(n) {
    this.tw = M.tram
      .map(t => {
        const p = [];
        for (let i = 0; i < t.length; i += 2) p.push([t[i], t[i + 1]]);
        let l = 0;
        const s = [0];
        for (let i = 1; i < p.length; i++)
          s.push((l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])));
        return { p, s, l };
      })
      .filter(t => t.l > 25);
    const big = [...this.tw].sort((a, b) => b.l - a.l);
    for (let i = 0; i < Math.min(n, big.length); i++) {
      const cars = [0, 1].map(() => {
        const v = makeVehicle('tram');
        this.s.add(v);
        return { v, x: 0, z: 0, h: 0, L: 8.8, W: 2.2, rad: 1.3, tram: 1 };
      });
      const t = { cars, trail: [], w: big[i], s: big[i].l * 0.4, dir: 1, sp: 5, stop: 0 };
      this.trams.push(t);
      // run it for a moment, so that the second car lines up behind the first
      for (let k = 0; k < 60; k++) this.tram(t, 0.05, []);
    }
  }
  /** Moves the tram t by dt seconds. obs is the same list as in update. */
  tram(t, dt, obs) {
    const h = t.cars[0],
      fx = Math.cos(h.h),
      fz = -Math.sin(h.h);
    let lim = 6.5;
    for (const o of obs.concat(this.a)) {
      if (o.y > 2.5) continue;
      const dx = o.x - h.x,
        dz = o.z - h.z,
        f = dx * fx + dz * fz,
        l = Math.abs(dx * fz - dz * fx);
      if (f > 0 && f < 13 && l < 2) lim = Math.min(lim, Math.max(0, f - 7.5));
    }
    // blocked for five seconds by traffic, not by you: push on slowly
    t.hold = lim < 0.5 ? (t.hold || 0) + dt : 0;
    if (
      t.hold > 5 &&
      !obs.some(o => {
        const dx = o.x - h.x,
          dz = o.z - h.z,
          f = dx * fx + dz * fz;
        return f > 0 && f < 11 && Math.abs(dx * fz - dz * fx) < 2.2;
      })
    )
      t.go = 5;
    if (t.go > 0) {
      t.go -= dt;
      lim = 4;
    }
    // a stop of six seconds every 260 metres
    t.next = (t.next ?? 60) - t.sp * dt;
    if (t.next < 0) {
      t.stop = 6;
      t.next = 260;
    }
    if (t.stop > 0) {
      t.stop -= dt;
      lim = 0;
    }
    t.sp += THREE.MathUtils.clamp(lim - t.sp, -4 * dt, 1.1 * dt);
    t.s += t.sp * dt * t.dir;
    // ---- end of the track: go on to one that starts here and leads on, or turn back
    if (t.s < 0 || t.s > t.w.l) {
      const e = t.s < 0 ? t.w.p[0] : t.w.p.at(-1);
      let best = null,
        bd = 4;
      for (const w of this.tw)
        if (w !== t.w)
          for (const k of [0, 1]) {
            const q = k ? w.p.at(-1) : w.p[0],
              d = Math.hypot(q[0] - e[0], q[1] - e[1]);
            if (d < bd) {
              const m = k ? w.p.at(-2) : w.p[1],
                hx = m[0] - q[0],
                hz = m[1] - q[1],
                l = Math.hypot(hx, hz) || 1;
              if ((hx * fx + hz * fz) / l < 0.2) continue;
              bd = d;
              best = [w, k];
            }
          }
      if (best) {
        t.w = best[0];
        t.dir = best[1] ? -1 : 1;
        t.s = best[1] ? t.w.l : 0;
      } else {
        t.dir *= -1;
        t.s = Math.max(0, Math.min(t.w.l, t.s));
        t.trail.length = 0;
      }
    }
    // ---- where the front is now
    const w = t.w;
    let i = 1;
    while (i < w.s.length - 1 && w.s[i] < t.s) i++;
    const u = (t.s - w.s[i - 1]) / (w.s[i] - w.s[i - 1] || 1),
      x = w.p[i - 1][0] + (w.p[i][0] - w.p[i - 1][0]) * u,
      z = w.p[i - 1][1] + (w.p[i][1] - w.p[i - 1][1]) * u,
      T = t.trail,
      L = T[0];
    if (!L || Math.hypot(L[0] - x, L[1] - z) > 0.4) {
      T.unshift([x, z]);
      if (T.length > 120) T.pop();
    }
    const hx = (w.p[i][0] - w.p[i - 1][0]) * t.dir,
      hz = (w.p[i][1] - w.p[i - 1][1]) * t.dir,
      hl = Math.hypot(hx, hz) || 1;
    // back(d): the point d metres behind the front, along the way it came
    const back = d => {
      let px = x,
        pz = z,
        a = 0;
      for (const q of T) {
        const l = Math.hypot(q[0] - px, q[1] - pz);
        if (a + l >= d) {
          const k = (d - a) / (l || 1);
          return [px + (q[0] - px) * k, pz + (q[1] - pz) * k];
        }
        a += l;
        px = q[0];
        pz = q[1];
      }
      const r = d - a;
      const lx = T.length > 1 ? T.at(-1)[0] - T.at(-2)[0] : -hx / hl,
        lz = T.length > 1 ? T.at(-1)[1] - T.at(-2)[1] : -hz / hl,
        ll = Math.hypot(lx, lz) || 1;
      return [px + (lx / ll) * r, pz + (lz / ll) * r];
    };
    // ---- each car sits between its front and rear wheels, 6 m apart. The cars are 9.1 m apart
    t.cars.forEach((c, k) => {
      const a = back(k * 9.1 + 0.01),
        b = back(k * 9.1 + 6);
      c.x = (a[0] + b[0]) / 2;
      c.z = (a[1] + b[1]) / 2;
      const dx = a[0] - b[0],
        dz = a[1] - b[1];
      if (dx * dx + dz * dz > 0.5) c.h = Math.atan2(-dz, dx);
      c.v.position.set(c.x, Math.sin(t.s * 1.7) * 0.012, c.z);
      c.v.rotation.y = c.h;
      c.v.rotation.x = Math.sin(t.s * 0.9) * 0.006;
    });
  }
}
