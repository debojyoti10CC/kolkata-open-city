// The city beyond the first map: along the metro lines and Biswa Bangla Sarani.
//
// Main exports: startOuter() loads it once the game is on screen, updateOuter() runs every frame and keeps the
// square kilometres around you built, ready() waits for the place you are about to be sent to, onOuter() calls
// you back when the streets have arrived.
//
// geo.js knows how to read the data and city.js how to draw it. This file only decides what is needed when.
// A tile (see M.tiles in geo.js) gets these extra fields here: st state, 0 nothing, 1 its file is on the way,
// 2 its buildings are known, 3 drawn; bl its buildings; grp its meshes; todo the steps that are left to draw it.
import * as THREE from 'three';
import { M, loadOuter, addBuildings, markBlocked } from './geo.js';
import { base, still, partSteps, dropPart, dropFrame } from './city.js';
import { flyovers, stone } from './landmarks.js';
import { S as SF } from './surface.js';
import { drawOuter } from './ui.js';
import { gate } from './newtown.js';
// metres from a tile's side at which it is fetched, drawn and thrown away
const FETCH = 1700,
  DRAW = 1300,
  DROP = 2400;
let scene,
  Q,
  busy = null;
const wait = [];
/** Calls f as soon as the outer streets are part of the map, or at once if they are. */
export const onOuter = f => (M.tiles ? f() : wait.push(f));
/** Loads streets, water and metro lines, and draws the ground. Resolves when all of it is there. tries: how often to try the download. */
export async function startOuter(s, q, tries = 1) {
  scene = s;
  Q = q;
  const W = await loadOuter('outer.json', tries);
  const g = still(scene);
  base(g, W);
  dropFrame();
  parapets(g);
  flyovers(scene, M.decks2);
  // what stands on a new deck or under a new ramp is in the way
  const by = new Set(M.decks2.flatMap(d => d.r.nd));
  for (const d of M.decks2)
    for (const q of d.p) if (q.y < 6) for (const s of M.rg.near(q.x, q.z, 12, [])) by.add(s.a).add(s.b);
  markBlocked([...by]);
  for (const t of M.tiles) {
    t.st = 0;
    t.bl = [];
    t.near = M.tiles.filter(o => Math.abs(o.i - t.i) < 2 && Math.abs(o.j - t.j) < 2).flatMap(o => o.roads);
    t.pitch = [];
    const S = M.tileSize;
    t.own = n => Math.floor(M.nodes[n * 2] / S) == t.i && Math.floor(M.nodes[n * 2 + 1] / S) == t.j;
  }
  gate(scene);
  drawOuter(W);
  wait.splice(0).forEach(f => f());
}
/** Low walls along the streets that cross a canal. */
function parapets(g) {
  const o = new THREE.Object3D(),
    m = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 0.24).translate(0, 0.5, 0),
      stone(0xb9b3a6, { g: 0.6, s: SF.concrete }),
      M.par.length,
    );
  M.par.forEach(([ax, az, bx, bz], i) => {
    o.position.set((ax + bx) / 2, -0.4, (az + bz) / 2);
    o.rotation.y = Math.atan2(az - bz, bx - ax);
    o.scale.set(Math.hypot(bx - ax, bz - az) + 0.1, 1.35, 1);
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
  });
  m.castShadow = m.receiveShadow = true;
  m.frustumCulled = false;
  g.add(m);
}
/** Metres from x, z to the nearest side of tile t, 0 inside it. */
const off = (t, x, z) => {
  const h = M.tileSize / 2;
  return Math.hypot(Math.max(0, Math.abs(x - t.x) - h), Math.max(0, Math.abs(z - t.z) - h));
};
/** Gets the buildings of tile t and makes them solid. */
async function fetchTile(t) {
  t.st = 1;
  let l = [];
  try {
    if (t.n) l = await (await fetch(`outer/${t.i}_${t.j}.json`)).json();
  } catch {
    // no network just now: try again later
    t.st = 0;
    t.late = performance.now() + 4000;
    return;
  }
  t.bl = addBuildings(l);
  markBlocked([...new Set(t.roads.flatMap(r => r.nd))]);
  t.st = 2;
}
/** Gets a tile ready to be drawn, step by step. */
const plan = t => {
  t.grp = still(scene);
  t.todo = partSteps(t.grp, t, Q);
};
/**
 * Call every frame with the place you are at. Does at most one step of drawing per call, so that nothing stutters.
 * all: do everything now.
 */
export function updateOuter(x, z, all = false) {
  if (!M.tiles) return;
  for (const t of M.tiles) {
    const d = off(t, x, z);
    if (t.st == 0 && d < FETCH && !(t.late > performance.now())) fetchTile(t);
    else if (t.st == 3 && d > DROP) {
      dropPart(t.grp, t);
      t.st = 2;
      t.grp = null;
    } else if (busy === t && d > DROP && !all) {
      // left before it was finished
      dropPart(t.grp, t);
      t.grp = busy = null;
    }
  }
  do {
    if (!busy) {
      let b = DRAW;
      for (const t of M.tiles) {
        const d = t.st == 2 ? off(t, x, z) : 1e9;
        if (d < b) {
          b = d;
          busy = t;
        }
      }
      if (!busy) return;
      plan(busy);
    }
    busy.todo.shift()();
    if (!busy.todo.length) {
      busy.st = 3;
      busy = null;
    }
  } while (all);
}
/** Is everything within r metres of x, z drawn? True where the first map is all there is. */
export const isReady = (x, z, r = 350) => !M.tiles || M.tiles.every(t => t.st == 3 || off(t, x, z) > r);
/** Waits until the city around x, z is there, 8 seconds at most. Use it behind a dark screen. */
export async function ready(x, z) {
  for (let i = 0; i < 160 && !isReady(x, z); i++) {
    updateOuter(x, z);
    updateOuter(x, z);
    await new Promise(r => setTimeout(r, i < 40 ? 0 : 50));
  }
}
