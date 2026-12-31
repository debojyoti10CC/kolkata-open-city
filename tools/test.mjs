// npm test : plays the game in Chrome and fails if anything important broke. Takes a minute or two.
// npm test -- walk missions : runs only the named parts
import { spawn } from 'child_process';
import { serve } from './browser.mjs';

const PARTS = {
  walk: ['walk.mjs'],
  feel: ['feel.mjs'],
  flyover: ['fly.mjs'],
  people: ['people.mjs'],
  rides: ['side.mjs'],
  menu: ['menu.mjs'],
  metro: ['ride.mjs'],
  missions: ['play.mjs'],
};
const wanted = process.argv.slice(2);
const unknown = wanted.filter(w => !PARTS[w]);
if (unknown.length) {
  console.error(`No part called ${unknown.join(', ')}. Choose from ${Object.keys(PARTS).join(', ')}.`);
  process.exit(1);
}
const stop = await serve();
const run = name =>
  new Promise(done => {
    let text = '';
    const child = spawn(process.execPath, ['tools/' + PARTS[name][0]]);
    child.stdout.on('data', d => (text += d));
    child.stderr.on('data', d => (text += d));
    child.on('close', code => {
      console.log(`\n${name}\n${text.trim().replace(/^/gm, '  ')}`);
      done(code === 0);
    });
  });
// walk measures real time, so it goes first and alone
const names = wanted.length ? wanted : Object.keys(PARTS);
const results = [];
for (const n of names.filter(n => n == 'walk')) results.push(await run(n));
results.push(...(await Promise.all(names.filter(n => n != 'walk').map(run))));
await stop();
const ok = results.every(Boolean);
console.log(ok ? '\nAll good.' : '\nSomething failed. Look for FAIL above.');
process.exit(ok ? 0 : 1);
