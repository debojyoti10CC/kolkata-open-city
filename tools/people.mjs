// node tools/people.mjs : traffic and trams do not drive through people, and still get along.
// node tools/people.mjs 7 : the same with other dice
//
// Part of npm test. For each busy place it runs the game for a while and counts the walkers that get inside the
// body of a moving vehicle. mean = average speed of the traffic in m/s, still = share of it that stands.
// Then your taxi comes at one walker after the other, and each has to step clear in time.
import { launch, serve, openGame } from './browser.mjs';
const stop = await serve();
const b = await launch({ defaultViewport: { width: 320, height: 180 } });
const p = await openGame(b, undefined, { seed: +process.argv[2] || 1 });
const r = await p.evaluate(() => {
  const g = K.g,
    o = { runs: [], fast: 0 };
  K.start('m');
  // inside(w, c): how deep walker w is in the body of c, in metres, or 0
  const inside = (w, c) => {
    const f = [Math.cos(c.h), -Math.sin(c.h)],
      dx = w.x - c.x,
      dz = w.z - c.z,
      along = c.L / 2 - Math.abs(dx * f[0] + dz * f[1]),
      across = c.W / 2 - Math.abs(dx * f[1] - dz * f[0]);
    return Math.max(0, Math.min(along, across));
  };
  for (const [name, x, z] of [
    ['Park Street', -10, 1120],
    ['Esplanade', -150, 100],
    ['Dalhousie', -600, -700],
    ['Howrah Bridge', -215, -2100],
  ]) {
    g.warp(x, z);
    const hit = {},
      now = new Set();
    let n = 0,
      sum = 0,
      still = 0,
      walkers = 0;
    for (let i = 0; i < 30 * 100; i++) {
      const was = new Map(g.crowd.w.map(w => [w, [w.x, w.z]]));
      g.update(1 / 30);
      // the first seconds fill the streets
      if (i < 150) continue;
      const all = [
        ...g.tr.a.map(a => ({
          id: a,
          kind: a.kind,
          x: a.x,
          z: a.z,
          y: a.y,
          h: a.h,
          L: a.d.L,
          W: a.d.W,
          v: a.sp,
        })),
        ...g.tr.trams.flatMap(t =>
          t.cars.map(c => ({ id: c, kind: 'tram', x: c.x, z: c.z, y: 0, h: c.h, L: c.L, W: c.W, v: t.sp })),
        ),
      ];
      walkers = Math.max(walkers, g.crowd.w.length);
      for (const c of all) {
        if (c.kind != 'tram') {
          n++;
          sum += c.v;
          if (c.v < 0.4) still++;
        }
        for (const w of g.crowd.w) {
          if (Math.abs(w.x - c.x) + Math.abs(w.z - c.z) > 14 || c.y > 2) continue;
          let m = now.has(w) && w.hitBy;
          const d = inside(w, c);
          if (Math.abs(c.v) > 0.8 && d > 0.25) {
            if (m !== c.id) {
              hit[c.kind] = (hit[c.kind] || 0) + 1;
              w.hitBy = c.id;
              now.add(w);
            }
          } else if (m === c.id && !d) now.delete(w);
        }
      }
      for (const w of g.crowd.w) {
        const q = was.get(w);
        if (q) o.fast = Math.max(o.fast, Math.hypot(w.x - q[0], w.z - q[1]) * 30);
      }
    }
    o.runs.push({
      name,
      hit,
      hits: Object.values(hit).reduce((a, b) => a + b, 0),
      mean: +(sum / n).toFixed(2),
      still: +(still / n).toFixed(3),
      walkers,
      cars: g.tr.a.length,
    });
  }
  o.fast = +o.fast.toFixed(1);
  // ---- your taxi, at 12 and at 25 m/s, straight at a walker from 20 metres away
  const T = g.taxi || g.cars[0];
  o.taxi = { tries: 0, hits: 0 };
  for (const v of [12, 25])
    for (const w of g.crowd.w.slice(0, 20)) {
      const h = o.taxi.tries++ * 0.7,
        c = { x: w.x - Math.cos(h) * 20, z: w.z + Math.sin(h) * 20, h, v, L: T.L, W: T.W };
      let deep = 0;
      for (let t = 0; t < 40 / v; t += 1 / 30) {
        c.x += (Math.cos(h) * v) / 30;
        c.z -= (Math.sin(h) * v) / 30;
        g.crowd.update(1 / 30, g.me().x, g.me().z, [c]);
        if (g.crowd.w.includes(w)) deep = Math.max(deep, inside(w, c));
      }
      if (deep > 0.25) o.taxi.hits++;
    }
  return o;
});
await b.close();
await stop();
let bad = p.errors.length;
const say = (ok, text) => {
  if (!ok) bad++;
  console.log((ok ? 'ok    ' : 'FAIL  ') + text);
};
for (const q of r.runs)
  say(
    !q.hits && q.mean > 4 && q.still < 0.45 && q.walkers > 20,
    `${q.name}: ${q.hits} people driven through ${q.hits ? JSON.stringify(q.hit) : ''}(${q.walkers} people, ` +
      `${q.cars} vehicles, ${q.mean} m/s on average, ${Math.round(q.still * 100)}% standing)`,
  );
say(r.fast < 12, `the fastest walker moved at ${r.fast} m/s`);
say(!r.taxi.hits, `your taxi: ${r.taxi.hits} of ${r.taxi.tries} people did not get out of the way`);
if (p.errors.length) console.log('errors', p.errors);
process.exit(bad ? 1 : 0);
