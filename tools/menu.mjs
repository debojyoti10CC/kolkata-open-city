// node tools/menu.mjs : the title page, the Esc key, and travelling from the map without getting stuck in the dark
//
// Part of npm test. Uses real keys and taps, and the real frame loop, which can be slow without a graphics chip.
import { launch, serve, openGame } from './browser.mjs';
const stop = await serve();
const b = await launch();
let failed = 0;
const check = (name, ok) => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`);
};
const p = await b.newPage();
await p.setViewport({ width: 640, height: 400, hasTouch: true });
// ---- the browser's question box: count it and give the answer we want
let asked = 0,
  answer = false;
p.on('dialog', d => {
  asked++;
  return answer ? d.accept() : d.dismiss();
});
const open = () => openGame(b, 'q=low', { page: p });
const now = () =>
  p.evaluate(() => ({
    on: K.g.running,
    paused: !!K.g.paused,
    map: !!K.g.mapOpen,
    save: JSON.stringify(localStorage),
  }));
const until = f => p.waitForFunction(f, { timeout: 60000 });
const esc = () => p.keyboard.press('Escape');
await open();
await p.tap('[data-who]');
await until('K.g.running');
check('a first game starts without a question', asked == 0);
// ---- Esc
await esc();
check('Esc opens the menu', (await now()).paused);
await esc();
check('Esc closes it', !(await now()).paused);
await esc();
await p.focus('#hour');
await esc();
check('Esc closes it from the time slider too', !(await now()).paused);
await p.evaluate(() => {
  document.activeElement.blur();
  K.g.talkP?.();
});
await p.keyboard.press('m');
const m = await now();
await esc();
const n = await now();
check('Esc closes the map and does not pause', m.map && !n.map && !n.paused);
// ---- gentler steering: a tap turns the car less, a held key still turns it fully, and the choice is kept
const steer = () =>
  p.evaluate(() => {
    const g = K.g,
      C = g.taxi,
      q = K.geo.nearRoad(-100, 900, 1),
      // drive one second with the key held for so many of the 60 frames: how far it turned, and the wheel's furthest point
      turn = held => {
        C.x = q.x;
        C.z = q.z;
        C.h = Math.atan2(-q.hz, q.hx);
        C.vf = 8;
        C.vl = C.yr = C.st = g.sx = 0;
        const h = C.h;
        let full = 0;
        for (let i = 0; i < 60; i++) {
          full = Math.max(full, g.ease(1 / 60, i < held ? 1 : 0));
          C.step(1 / 60, 0, g.sx, 0);
        }
        return [Math.abs(C.h - h), full];
      };
    g.paused = true;
    g.p.enter(C);
    const o = { tap: turn(9), hold: turn(60), text: document.querySelector('#steerbtn').textContent };
    g.p.leave();
    g.paused = false;
    return o;
  });
const plain = await steer();
await esc();
await p.evaluate(() => document.querySelector('#steerbtn').click());
await esc();
const soft = await steer();
check('a tap steers less with gentler steering', soft.tap[0] < plain.tap[0] * 0.5 && soft.tap[0] > 0);
check('a held key still steers fully', soft.hold[1] == 1);
check('the button says so', /off$/.test(plain.text) && /on$/.test(soft.text));
// ---- the map and the metro. fade() runs on game time, so wait for its end instead of counting seconds
await until('K.geo.M.tiles&&K.g.metro.doors?.length');
const r = await p.evaluate(async () => {
  const g = K.g,
    o = {},
    dark = () => document.querySelector('#fade').classList.contains('on');
  for (const [x, z] of [
    [-5000, 7720],
    [-2100, 9020],
  ])
    await g.travel(x, z);
  o.nowhere = !dark() && !g.metro.busy;
  const car = g.p.car;
  if (car) g.p.leave();
  // down the stairs, with a hand on the taxi's door and an eye on the map
  const going = g.metro.enter(g.metro.doors[0]);
  Object.assign(g.p, { x: g.taxi.x + 2, z: g.taxi.z });
  g.useCar();
  g.openMap();
  await g.travel(g.taxi.x, g.taxi.z);
  o.quiet = !g.p.car && !g.mapOpen && g.metro.busy;
  await going;
  o.down = !!g.p.metro && !g.p.car && !g.metro.busy && !dark();
  // an error in the dark must not leave the screen black
  await g.metro.dark(() => Promise.reject(new Error('on purpose'))).catch(() => {});
  o.light = !dark() && !g.metro.busy;
  return o;
});
check('travelling to a place without a road does nothing', r.nowhere);
check('car keys and map wait while you go down to the metro', r.quiet);
check('then you stand on the platform', r.down);
check('an error does not leave the screen black', r.light);
// ---- a saved game
await p.evaluate(() => {
  K.g.money = 777;
  K.g.save();
});
const { save } = await now();
await open();
await p.tap('[data-who]');
const no = await now();
check('a new game asks before it replaces a saved one', asked == 1 && !no.on && no.save == save);
await p.tap('#cont');
await until('K.g.running');
check('gentler steering is still on after a reload', await p.evaluate('K.g.gentle'));
check('Continue does not ask, and keeps the money', asked == 1 && (await p.evaluate('K.g.money')) == 777);
await open();
answer = true;
await p.tap('[data-who]');
await until('K.g.running');
check('after a yes the new game starts', asked == 2 && (await p.evaluate('K.g.money')) != 777);
check('no errors on the page', !p.errors.length);
await b.close();
await stop();
process.exit(failed ? 1 : 0);
