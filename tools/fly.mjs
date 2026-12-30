// node tools/fly.mjs : the flyovers are real roads. Nothing stands on a deck, the taxi climbs one and comes
// down again, the street under it stays open, routes go over, and traffic uses them.
//
// Part of npm test. In the page: C = the taxi, M = the map, D = a deck { r road, p points with x, z, y },
// y = the height of the road under the car, 0 in the street. See "Heights" at the top of src/geo.js.
import { launch, serve, openGame } from './browser.mjs';
const stop = await serve();
const b = await launch({ defaultViewport: { width: 320, height: 180 } });
const p = await openGame(b);
const r = await p.evaluate(async () => {
  const { Pilot } = await import('/src/game.js');
  const g = K.g,
    G = K.geo,
    M = G.M,
    o = {};
  K.start('m');
  const C = g.taxi;
  g.p.enter(C);
  g.tr.jam = 0;
  for (const a of [...g.tr.a]) g.tr.drop(a);
  // two(x, z, r): is x, z also on a flyover other than r? Where two meet at an angle on a slope, their decks
  // differ by a hand's width, and the map cannot say better
  const two = (x, z, r) =>
    M.fg
      .near(x, z, 0.5, [])
      .some(s => s.r !== r && G.segDist(x, z, s.ax, s.az, s.bx, s.bz) < s.r.w / 2 + 0.1);
  // the outer city and the pillars of the metro come a little later, and they must keep off the decks as well
  for (let i = 0; i < 300 && !(M.decks2 && g.metro.on); i++) await new Promise(r => setTimeout(r, 100));
  o.outer = M.decks2?.length || 0;
  o.metro = g.metro.on;
  // atEnd(x, z): is x, z at the end of the city? Its walls follow the edges of squares of 40 m, see tools/build-outer.mjs
  const atEnd = (x, z) =>
    M.wg
      .near(x, z, 1, [])
      .some(
        w =>
          [w.ax, w.az, w.bx, w.bz].every(v => Math.abs(v / 40 - Math.round(v / 40)) < 1e-4) &&
          G.segDist(x, z, w.ax, w.az, w.bx, w.bz) < 1,
      );
  // ---- slide a car-sized circle along the lanes and the middle of every deck: only the edge of the map may stop it
  let km = 0;
  o.blocked = [];
  for (const D of [...M.decks, ...(M.decks2 || [])]) {
    const q = D.p;
    for (let i = 1; i < q.length; i++) {
      const a = q[i - 1],
        b = q[i],
        l = Math.hypot(b.x - a.x, b.z - a.z);
      if (l < 0.05) continue;
      km += l / 1000;
      for (let s = 0; s < l; s += 2)
        for (const side of [-0.22, 0, 0.22]) {
          const x = a.x + ((b.x - a.x) * s) / l + ((b.z - a.z) / l) * D.r.w * side,
            z = a.z + ((b.z - a.z) * s) / l - ((b.x - a.x) / l) * D.r.w * side,
            y = a.y + ((b.y - a.y) * s) / l,
            c = { x, z };
          if (x < M.zone[0] + 3 || x > M.zone[2] - 3 || atEnd(x, z)) continue;
          if (G.collide(c, 0.9, y) && Math.hypot(c.x - x, c.z - z) > 0.25)
            o.blocked.push([D.r.n, Math.round(x), Math.round(z), +y.toFixed(1)].join(' '));
          else if (Math.abs(G.deckY(x, z, y) - y) > 0.25 && !two(x, z, D.r))
            o.blocked.push(['no deck', D.r.n, Math.round(x), Math.round(z)].join(' '));
        }
    }
  }
  o.blocked = [...new Set(o.blocked)].slice(0, 12);
  // ---- the biggest change of slope from one piece of a deck to the next: a car feels more than a degree as a step
  o.kink = 0;
  for (const D of M.decks)
    for (let i = 2; i < D.p.length; i++) {
      const [a, b, c] = [D.p[i - 2], D.p[i - 1], D.p[i]],
        sl = (p, q) => (q.y - p.y) / (Math.hypot(q.x - p.x, q.z - p.z) || 1);
      o.kink = Math.max(o.kink, Math.abs(sl(b, c) - sl(a, b)));
    }
  o.kink = +o.kink.toFixed(4);
  // ---- and what a car really gets: roll a point along a lane of each deck, half a metre at a time, taking the
  // height from deckY as a car does. The biggest jump must be no more than the slope allows
  o.jump = 0;
  for (const D of M.decks) {
    let y = D.p[0].y,
      was = false;
    for (let i = 1; i < D.p.length; i++) {
      const a = D.p[i - 1],
        b = D.p[i],
        l = Math.hypot(b.x - a.x, b.z - a.z);
      for (let s = 0; s < l; s += 0.5) {
        const x = a.x + ((b.x - a.x) * s) / l + ((b.z - a.z) / l) * 1.2,
          z = a.z + ((b.z - a.z) * s) / l - ((b.x - a.x) / l) * 1.2,
          h = G.deckY(x, z, y);
        const t = two(x, z, D.r);
        if ((s || i > 1) && !t && !was) o.jump = Math.max(o.jump, Math.abs(h - y));
        was = t;
        y = h;
      }
    }
  }
  o.jump = +o.jump.toFixed(3);
  o.km = +km.toFixed(1);
  // ---- drive over the Park Street flyover and back: up to the deck, level on it, down at the far end
  const drive = (x0, z0, x1, z1, max = 3000) => {
    g.warp(x0, z0);
    const way = G.route(C.x, C.z, x1, z1),
      pl = new Pilot(way, 17);
    let top = 0,
      tilt = 0,
      hit = 0,
      t = 0,
      rough = 0,
      last = 0,
      [px, pz, py] = [C.x, C.z, C.y];
    g.drive = c => pl.step(c, []);
    for (; t < max && Math.hypot(C.x - x1, C.z - z1) > 12; t++) {
      g.update(1 / 30);
      top = Math.max(top, C.y);
      tilt = Math.max(tilt, Math.abs(C.tilt));
      hit = Math.max(hit, C.hit);
      // how unevenly the car rises: the change, from one frame to the next, of its climb per metre driven
      const d = Math.hypot(C.x - px, C.z - pz),
        rise = d > 0.2 ? (C.y - py) / d : last;
      if (t > 1) rough = Math.max(rough, Math.abs(rise - last));
      last = rise;
      [px, pz, py] = [C.x, C.z, C.y];
    }
    g.drive = null;
    return {
      top: +top.toFixed(2),
      end: +C.y.toFixed(2),
      tilt: +tilt.toFixed(3),
      hit: +hit.toFixed(1),
      rough: +rough.toFixed(4),
      s: Math.round(t / 30),
      left: Math.round(Math.hypot(C.x - x1, C.z - z1)),
      over: +Math.max(...way.map(q => q[2] || 0)).toFixed(1),
    };
  };
  o.north = drive(-178, 1470, -45, 520);
  o.south = drive(-40, 520, -176, 1480);
  // ---- on the deck: the route starts up there, the walls of the street below do not count, the barrier does
  {
    const D = M.decks.find(D => /Park Street/.test(D.r.n)),
      q = D.p[D.p.length >> 1],
      n = D.p[(D.p.length >> 1) + 1],
      h = Math.atan2(-(n.z - q.z), n.x - q.x);
    Object.assign(C, { x: q.x, z: q.z, y: q.y, h, vf: 0, vl: 0, yr: 0 });
    g.p.sy = undefined;
    for (let i = 0; i < 30; i++) g.update(1 / 30);
    o.parkedOnDeck = +C.y.toFixed(2);
    o.routeFromDeck = +(G.route(C.x, C.z, -45, 520, false, C.y)[1]?.[2] || 0).toFixed(1);
    // turn hard into the barrier: the car must stay up
    g.drive = () => [1, 1, false];
    let low = 9;
    for (let i = 0; i < 240; i++) {
      g.update(1 / 30);
      low = Math.min(low, C.y);
    }
    g.drive = null;
    o.barrierHolds = +low.toFixed(2);
    // get out, walk, get in again
    C.vf = C.vl = 0;
    g.p.leave();
    for (let i = 0; i < 20; i++) g.update(1 / 30);
    o.onFoot = +g.p.y.toFixed(2);
    o.canGetIn = !!g.nearCar();
    g.p.enter(C);
  }
  // ---- in the street under the high part of a deck: the car stays down and nothing stops it
  {
    let best = null;
    for (const D of M.decks)
      for (const q of D.p) {
        if (q.y < 7 || q.x < M.b[0] + 50 || q.x > M.b[2] - 50) continue;
        const s = G.nearRoad(q.x, q.z, 3, 6);
        if (
          s &&
          s.d < 2 &&
          Math.abs(s.hx * (D.p[1].x - D.p[0].x) + s.hz * (D.p[1].z - D.p[0].z)) < 40 &&
          !best
        )
          best = s;
      }
    if (best) {
      const x0 = best.x - best.hx * 25,
        z0 = best.z - best.hz * 25;
      Object.assign(C, { x: x0, z: z0, y: 0, h: Math.atan2(-best.hz, best.hx), vf: 10, vl: 0, yr: 0 });
      let top = 0;
      g.drive = () => [0.4, 0, false];
      for (let i = 0; i < 150; i++) {
        g.update(1 / 30);
        top = Math.max(top, C.y);
      }
      g.drive = null;
      o.under = { top, went: Math.round(Math.hypot(C.x - x0, C.z - z0)) };
    }
  }
  // ---- traffic: fill the streets round the flyover and wait for vehicles on the deck
  // (traffic lives within 270 m of you, so wait where a ramp begins)
  g.warp(-150, 1380);
  g.tr.jam = 1;
  let up = 0,
    inRamp = 0,
    walkers = 0;
  for (let i = 0; i < 30 * 240 && (up < 2 || i < 30 * 60); i++) {
    g.update(1 / 30);
    up = Math.max(up, g.tr.a.filter(a => a.y > 3).length);
    // nobody on foot may stand in the solid part of a ramp
    inRamp = Math.max(inRamp, g.crowd.w.filter(w => G.inFoot(w.x, w.z, 0)).length);
    walkers = Math.max(walkers, g.crowd.w.length);
  }
  o.trafficOnDeck = up;
  o.walkers = walkers;
  o.walkersInRamp = inRamp;
  return o;
});
const checks = {
  'the outer city and the metro are there': r.outer > 0 && r.metro,
  'nothing stands on a deck': !r.blocked.length,
  'the taxi climbs the flyover going north': r.north.top > 7.3 && r.north.left <= 12,
  'and comes down at the far end': r.north.end == 0,
  'the same going south': r.south.top > 7.3 && r.south.end == 0 && r.south.left <= 12,
  'the route goes over the flyover': r.north.over > 7 && r.south.over > 7,
  'no knocks on the way': r.north.hit < 1 && r.south.hit < 1,
  'a ramp has no steps': r.kink < 0.015,
  'the road under a moving car rises evenly': r.jump < 0.09,
  'the taxi rises evenly on the ramps': r.north.rough < 0.006 && r.south.rough < 0.006,
  'the car leans with the ramp': r.north.tilt > 0.05 && r.north.tilt < 0.2,
  'a car parked on the deck stays there': r.parkedOnDeck > 7.3,
  'a route from the deck starts on the deck': r.routeFromDeck > 7,
  'the barrier keeps the car up': r.barrierHolds > 7.3,
  'you can get out and in on the deck': r.onFoot > 7.3 && r.canGetIn,
  'the street under the deck is open': !!r.under && r.under.top == 0 && r.under.went > 40,
  'traffic drives on the flyover': r.trafficOnDeck >= 1,
  'nobody walks through a ramp': r.walkers > 5 && r.walkersInRamp == 0,
  'no errors on the page': !p.errors.length,
};
for (const [name, ok] of Object.entries(checks)) console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`);
console.log(JSON.stringify(r));
await b.close();
await stop();
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
