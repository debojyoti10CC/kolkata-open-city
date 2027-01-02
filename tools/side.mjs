// node tools/side.mjs : takes a fare from hail to payment, then rides a tram and hops off
import { launch, serve, openGame } from './browser.mjs';
const stop = await serve();
const b = await launch({ defaultViewport: { width: 320, height: 180 } });
const p = await openGame(b);
const r = await p.evaluate(async () => {
  const g = K.g,
    o = {};
  K.start('m');
  g.auto = 0.1;
  const tick = async (n, f) => {
    for (let i = 0; i < n; i++) {
      g.update(1 / 30);
      if (f?.()) return i;
      if (i % 8 == 0) await 0;
    }
    return -1;
  };
  const { Pilot } = await import('/src/game.js');
  g.warp(154, 1285);
  await tick(60);
  g.talkP?.();
  await tick(30 * 60, () => {
    g.talkP?.();
    return g.hail;
  });
  o.hail = !!g.hail;
  if (!g.hail) return o;
  {
    const h = g.hail,
      q = K.geo.nearRoad(h.x, h.z, 3);
    g.p.car.x = q.x;
    g.p.car.z = q.z;
    const d = Math.hypot(h.x - q.x, h.z - q.z);
    if (d > 5) {
      g.p.car.x = h.x + ((q.x - h.x) * 4) / d;
      g.p.car.z = h.z + ((q.z - h.z) * 4) / d;
    }
    g.p.car.vf = 0;
  }
  o.took = await tick(300, () => g.fare && g.goal && g.route?.length);
  o.fare = g.fare && { T: Math.round(g.fare.T) };
  o.text = document.querySelector('#objt').textContent;
  const m0 = g.money;
  o.crow = g.goal && Math.round(Math.hypot(g.goal.x - g.p.car.x, g.goal.z - g.p.car.z));
  let pl = null;
  g.drive = c => {
    if (!g.goal || !g.route?.length) return [0, 0, false];
    if (!pl) {
      pl = new Pilot(g.route, 17, { lat: 6 });
      pl.off = 1.2;
    }
    if (pl.i < pl.p.length - 2 || Math.hypot(g.goal.x - c.x, g.goal.z - c.z) > g.goal.r * 0.7) {
      const r = pl.step(c, g.tr.a);
      if (pl.beep) {
        pl.beep = 0;
        g.beep();
      }
      return r;
    }
    return [c.vf > 0.5 ? -1 : 0, 0, false];
  };
  const T0 = g.t;
  await tick(30 * 400, () => !g.fare);
  o.fareSec = Math.round(g.t - T0);
  o.earned = g.money - m0;
  g.drive = null;
  const t = g.tr.trams[0],
    c = t.cars[0];
  g.p.leave();
  g.p.x = c.x + 2;
  g.p.z = c.z + 2;
  g.useCar();
  o.onTram = !!g.p.tram;
  // metres along the track, not from the start: at the end of the line a tram turns round and comes back
  let a = [c.x, c.z],
    run = 0;
  await tick(30 * 40, () => {
    run += Math.hypot(c.x - a[0], c.z - a[1]);
    a = [c.x, c.z];
  });
  o.tramMoved = Math.round(run);
  o.riding = g.p.tram === t;
  g.camera(1 / 30);
  o.camera = Math.round(Math.hypot(K.cam.position.x - c.x, K.cam.position.z - c.z));
  if (g.p.tram) g.useCar();
  o.off = !g.p.tram && g.p.b.vis;
  return o;
});
const checks = {
  'someone hails the taxi': r.hail,
  'the fare gets in': r.took >= 0,
  'the fare pays': r.earned > 0,
  'boards a tram': r.onTram,
  'the tram moves': r.tramMoved > 20,
  'the rider stays on it': r.riding,
  'the camera follows': r.camera < 40,
  'hops off': r.off,
  'no errors on the page': !p.errors.length,
};
for (const [name, ok] of Object.entries(checks)) console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`);
console.log(JSON.stringify(r));
await b.close();
await stop();
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
