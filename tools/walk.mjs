// node tools/walk.mjs : real keys and real touches. Does right go right? Then how the car behaves.
import { launch, serve, openGame } from './browser.mjs';
const stop = await serve();
const b = await launch({ args: ['--window-size=960,600'] });
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name} ${detail}`);
};
for (const touch of [0, 1]) {
  const p = await b.newPage();
  await p.setViewport({
    width: touch ? 844 : 960,
    height: touch ? 390 : 600,
    hasTouch: !!touch,
    isMobile: !!touch,
  });
  await openGame(p.browser(), 'q=low', { page: p });
  await p.evaluate(() => {
    const g = K.g;
    (g.start || K.start).call(g.start ? g : K);
  });
  await new Promise(r => setTimeout(r, 600));
  const put = () =>
    p.evaluate(() => {
      const g = K.g;
      g.talkP?.();
      g.p.car && g.p.leave();
      const s = K.geo.fromLL(22.556, 88.3465);
      g.p.x = s[0];
      g.p.z = s[1];
      g.p.yaw = 0.7;
      g.p.r = 0.7;
      g.p.v = 0;
    });
  // screen-space: project the walker's movement on the camera's right-hand vector
  const probe = async (name, right, forward, on, off) => {
    await put();
    await new Promise(r => setTimeout(r, 250));
    // let the camera settle behind the player: count drawn frames, which can be slow without a graphics chip
    await p.evaluate(async () => {
      for (let i = 0; i < 10; i++) await new Promise(requestAnimationFrame);
    });
    const a = await p.evaluate(() => {
      const e = K.cam.matrixWorld.elements;
      return [K.g.p.x, K.g.p.z, e[0], e[2], -e[8], -e[10]];
    });
    await on();
    // a slow machine draws few frames, so wait for real movement rather than for a fixed time. Note the place at
    // that very moment: the view swings round behind the walker, so a key held for longer walks in a circle
    const far = await p
      .waitForFunction(
        (x, z) => Math.hypot(K.g.p.x - x, K.g.p.z - z) > 0.4 && [K.g.p.x, K.g.p.z],
        { timeout: 15000 },
        a[0],
        a[1],
      )
      .then(h => h.jsonValue())
      .catch(() => null);
    await off();
    const c = far || (await p.evaluate(() => [K.g.p.x, K.g.p.z]));
    const dx = c[0] - a[0],
      dz = c[1] - a[1];
    const R = dx * a[2] + dz * a[3],
      F = dx * a[4] + dz * a[5];
    check(
      (touch ? 'touch ' : 'key ') + name,
      right ? R * right > 0.2 && Math.abs(F) < Math.abs(R) : F * forward > 0.2 && Math.abs(R) < Math.abs(F),
      `right ${R.toFixed(2)} forward ${F.toFixed(2)}`,
    );
  };
  if (!touch)
    for (const [n, k, r, f] of [
      ['D', 'KeyD', 1, 0],
      ['A', 'KeyA', -1, 0],
      ['W', 'KeyW', 0, 1],
      ['S', 'KeyS', 0, -1],
      ['right arrow', 'ArrowRight', 1, 0],
      ['left arrow', 'ArrowLeft', -1, 0],
    ])
      await probe(
        n,
        r,
        f,
        () => p.keyboard.down(k),
        () => p.keyboard.up(k),
      );
  else {
    const s = await p.evaluate(() => {
      const e = document.querySelector('#stick,.stick,#joy');
      if (!e) return null;
      const r = e.getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2, r.width];
    });
    check('the touch stick is there', !!s);
    if (s)
      for (const [n, x, y] of [
        ['right', 1, 0],
        ['left', -1, 0],
        ['up', 0, -1],
      ])
        await probe(
          n,
          x,
          -y,
          async () => {
            await p.touchscreen.touchStart(s[0], s[1]);
            await p.touchscreen.touchMove(s[0] + x * s[2] * 0.4, s[1] + y * s[2] * 0.4);
          },
          () => p.touchscreen.touchEnd(),
        );
  }
  if (!touch) {
    const c = await p.evaluate(() => {
      const g = K.g,
        C = g.taxi || g.cars[0],
        r = K.geo.nearRoad(-100, 900, 1);
      const reset = v => {
        C.x = r.x;
        C.z = r.z;
        C.h = Math.atan2(-r.hz, r.hx);
        C.vf = v;
        C.vl = C.yr = C.st = 0;
        C.roll = C.pitch = 0;
      };
      const o = {};
      g.paused = true;
      reset(0);
      let t = 0;
      while (C.vf < 16.7 && t < 20) {
        C.step(1 / 60, 1, 0, 0);
        t += 1 / 60;
      }
      o.to60 = +t.toFixed(1);
      while (t < 40) {
        C.step(1 / 60, 1, 0, 0);
        t += 1 / 60;
        if (t > 25) break;
      }
      o.top = +(C.vf * 3.6).toFixed(0);
      reset(16.7);
      let d = 0;
      while (C.vf > 0.3 && d < 200) {
        const x = C.x,
          z = C.z;
        C.step(1 / 60, -1, 0, 0);
        d += Math.hypot(C.x - x, C.z - z);
        if (C.vf <= 0.5) break;
      }
      o.brake60 = +d.toFixed(1);
      reset(16.7);
      let ml = 0,
        mr = 0;
      for (let i = 0; i < 60; i++) {
        C.step(1 / 60, 0.3, 1, 0);
        ml = Math.max(ml, Math.abs(C.yr * C.vf));
        mr = Math.max(mr, Math.abs(C.roll));
      }
      o.latG = +(ml / 9.81).toFixed(2);
      o.roll = +(mr * 57.3).toFixed(1);
      o.steerRight = C.yr < 0;
      const k = [...K.geo.M.brk.values()][20][0];
      C.x = k.x - k.dx * 8;
      C.z = k.z - k.dz * 8;
      C.h = Math.atan2(-k.dz, k.dx);
      C.vf = 11;
      C.vl = C.yr = C.st = 0;
      let hy = 0;
      const v0 = C.vf;
      for (let i = 0; i < 90; i++) {
        C.step(1 / 60, 0.2, 0, 0);
        hy = Math.max(hy, C.hy);
      }
      o.breaker = { lift: +hy.toFixed(3), v0, v1: +C.vf.toFixed(1) };
      o.nan = !isFinite(C.x + C.hy + C.roll);
      g.paused = false;
      return o;
    });
    check('0 to 60 km/h in 2 to 5 seconds', c.to60 > 2 && c.to60 < 5, c.to60 + ' s');
    check('top speed is sensible', c.top > 90 && c.top < 140, c.top + ' km/h');
    check('brakes from 60 km/h within 40 m', c.brake60 < 40, c.brake60 + ' m');
    check('steering right turns right', c.steerRight);
    check('a speed breaker lifts the car', c.breaker.lift > 0.02, JSON.stringify(c.breaker));
    check('the numbers stay finite', !c.nan);
    // ---- up the steps of the pandal, as far as the rope before the goddess, and out again. Then a car tries it
    const f = await p.evaluate(() => {
      const g = K.g,
        P = K.L.pandal,
        o = {};
      g.paused = true;
      // how far x, z is in front of the middle of the pandal
      const v = q => +((q.x - P.x) * Math.sin(P.ry) + (q.z - P.z) * Math.cos(P.ry)).toFixed(2);
      const go = (r, n) => {
        let jump = 0;
        g.p.yaw = g.p.r = r;
        for (let i = 0; i < n; i++) {
          const y = g.p.y;
          g.p.walk(1 / 60, 0, 1, false);
          jump = Math.max(jump, Math.abs(g.p.y - y));
        }
        return { v: v(g.p), y: +g.p.y.toFixed(2), jump: +jump.toFixed(3) };
      };
      g.p.leave();
      [g.p.x, g.p.z] = P.front;
      g.p.y = 0;
      o.in = go(P.ry + Math.PI, 900);
      o.out = go(P.ry, 600);
      const C = g.taxi;
      [C.x, C.z] = P.front;
      C.y = C.vl = C.yr = C.st = 0;
      C.h = P.ry + Math.PI / 2;
      C.vf = 6;
      for (let i = 0; i < 180; i++) C.step(1 / 60, 0.4, 0, 0);
      o.car = { v: v(C), y: +C.y.toFixed(2) };
      g.paused = false;
      return o;
    });
    check('you walk up on to the floor of the pandal', f.in.y == 1 && f.in.jump < 0.1, JSON.stringify(f.in));
    check('the rope keeps you from the goddess', f.in.v > -3.6 && f.in.v < -3, f.in.v);
    check(
      'and down the steps again',
      f.out.y == 0 && f.out.v > 13 && f.out.jump < 0.1,
      JSON.stringify(f.out),
    );
    check('a car stays outside', f.car.v > 12 && f.car.v < 18 && f.car.y == 0, JSON.stringify(f.car));
  }
  check('no errors on the page', !p.errors.length);
  await p.close();
}
await b.close();
await stop();
process.exit(failed ? 1 : 0);
