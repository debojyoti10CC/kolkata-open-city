// The seasons of Kolkata, and how much fog hangs in the air at any hour.
//
// Exports: SEASONS, breathe() (works out the fog, called by env.js every frame), makePlaces() (where water and
// parks are, since mist gathers there).
//
// Bengal has six seasons. The story takes place in autumn, at Durga Puja. Once it is told, every new day brings
// the next season. The menu can also hold one season, or force the fog on or off.
//
// Fog is counted in light lost per metre: at 0.02 you see about 200 m, at 0.001 the far end of the city turns pale.
import * as THREE from 'three';
import { M, inside, inWater } from './geo.js';
const { smoothstep, lerp } = THREE.MathUtils;
/**
 * t, bn: name. s: what to expect. haze: fog all day. dawn, eve: fog added in the early morning and from the evening on.
 * often: share of days on which that is thick. rain: mist that rises from warm wet streets after rain.
 * top: how high the fog reaches, metres. c: its tint.
 */
export const SEASONS = [
  [
    'Summer',
    'গ্রীষ্ম',
    'Hot, with dust in the air',
    0.0011,
    0.0008,
    0.0006,
    0.3,
    0.004,
    90,
    [1.06, 0.97, 0.82],
  ],
  ['Monsoon', 'বর্ষা', 'Mist rises after the rain', 0.0011, 0.004, 0.0015, 0.5, 0.0065, 45, [0.95, 1, 1.03]],
  ['Autumn', 'শরৎ', 'Clear days, a little mist at dawn', 0.0005, 0.0055, 0.0008, 0.6, 0.004, 26, [1, 1, 1]],
  ['Late autumn', 'হেমন্ত', 'Mist morning and evening', 0.0009, 0.012, 0.004, 0.7, 0.004, 28, [1.02, 1, 0.96]],
  ['Winter', 'শীত', 'Thick fog until the sun is up', 0.0019, 0.017, 0.007, 0.75, 0.003, 38, [1, 1, 1.01]],
  [
    'Spring',
    'বসন্ত',
    'Soft light, thin mist by the river',
    0.0006,
    0.0035,
    0.0008,
    0.4,
    0.004,
    24,
    [1.02, 1, 0.97],
  ],
].map(([t, bn, s, haze, dawn, eve, often, rain, top, c]) => ({
  t,
  bn,
  s,
  haze,
  dawn,
  eve,
  often,
  rain,
  top,
  c,
}));
/** A number 0..1 that stays the same for the same day. */
const luck = (day, k) => {
  const v = Math.sin(day * 12.9898 + k * 78.233 + 4.1) * 43758.5453;
  return v - Math.floor(v);
};
/** The season now: the one held in the menu, or else the one the days have come to. */
export const seasonOf = st => SEASONS[st.hold ?? st.season];
/**
 * Works out the fog and lets the air drift towards it.
 * @param {object} air result: k light lost per metre near the ground, top height of the fog in metres, low mist that
 *   lies on water and grass, patch how uneven it is 0..1, c tint
 * @param {object} st weather state, see env.js
 * @param {number} dt seconds since the last frame
 * @param {number} h hour
 * @param {number} rn rain now 0..1
 * @param {number} wet wetness of the streets 0..1
 */
export function breathe(air, st, dt, h, rn, wet) {
  const q = seasonOf(st),
    // most likely just before the sun is up, gone by late morning
    dawn = h < 12 ? smoothstep(h, 1.5, 5.4) * (1 - smoothstep(h, 6.6, 9.8)) : 0,
    eve = h > 12 ? smoothstep(h, 17.6, 21) : 1 - smoothstep(h, 1.5, 5.4),
    a = smoothstep(luck(st.day, 1), 1 - q.often - 0.15, 1 - q.often + 0.1),
    thick = 0.35 + 0.65 * a;
  let k = q.haze + (q.dawn * dawn + q.eve * eve) * thick,
    low = (0.005 + q.dawn * 0.5) * (dawn + eve * 0.3) * thick,
    top = q.top;
  // rain washes the air, but is a veil itself. Afterwards the warm streets steam
  k = k * (1 - rn * 0.6) + rn * 0.0032 + q.rain * wet * (1 - rn) * 0.8;
  low = low * (1 - rn) + q.rain * wet * (1 - rn) * 0.7;
  top = lerp(top, 70, rn);
  if (st.fog == 1) {
    k = Math.max(k, 0.018);
    low = Math.max(low, 0.014);
  } else if (st.fog == 2) k = low = 0;
  // fog rolls in over some seconds. The very first time it is simply there
  const v = air.k === undefined ? 1 : Math.min(1, dt * 0.6);
  air.k = lerp(air.k ?? 0, k, v);
  air.low = lerp(air.low ?? 0, low, v);
  air.top = lerp(air.top ?? 0, top, v);
  air.patch = 0.55;
  air.c ??= new THREE.Color(1, 1, 1);
  air.c.lerp(tint.setRGB(...q.c), v);
}
const tint = new THREE.Color();
const N = 64,
  CELL = 24;
/** Width in metres of the square that makePlaces() covers. */
export const PLACES_W = N * CELL;
/** Is x, z in the outline r = [ring, holes...]? The box around it is kept on the outline. */
function inPoly(x, z, r) {
  if (!r.box) {
    const b = (r.box = [1e9, 1e9, -1e9, -1e9]);
    for (let i = 0; i < r[0].length; i += 2) {
      b[0] = Math.min(b[0], r[0][i]);
      b[1] = Math.min(b[1], r[0][i + 1]);
      b[2] = Math.max(b[2], r[0][i]);
      b[3] = Math.max(b[3], r[0][i + 1]);
    }
  }
  const b = r.box;
  return x > b[0] && x < b[2] && z > b[1] && z < b[3] && inside(x, z, r[0]);
}
/**
 * A small map of the land around the camera: red is water, green is grass. It repeats, so that when you move only
 * the squares that come into reach are looked up, some in each frame.
 * @returns {{tex: THREE.DataTexture, update: Function}}
 */
export function makePlaces() {
  const d = new Uint8Array(N * N * 4),
    own = new Int32Array(N * N * 2).fill(1 << 30),
    tex = new THREE.DataTexture(d, N, N);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  let at = 0,
    first = true;
  /** Looks up what is new around x, z. all: at once. */
  function update(x, z, all) {
    const ci = Math.floor(x / CELL) - N / 2,
      cj = Math.floor(z / CELL) - N / 2;
    let left = all || first ? 1e9 : 40,
      any = false;
    first = false;
    for (let n = 0; n < N * N && left > 0; n++) {
      at = (at + 1) % (N * N);
      const u = at % N,
        v = (at / N) | 0,
        // the square of the world that this pixel stands for now
        i = ci + ((((u - ci) % N) + N) % N),
        j = cj + ((((v - cj) % N) + N) % N);
      if (own[at * 2] == i && own[at * 2 + 1] == j) continue;
      own[at * 2] = i;
      own[at * 2 + 1] = j;
      const X = (i + 0.5) * CELL,
        Z = (j + 0.5) * CELL,
        w = inWater(X, Z);
      d[at * 4] = w ? 255 : 0;
      d[at * 4 + 1] = !w && M.green.some(g => inPoly(X, Z, g)) ? 255 : 0;
      any = true;
      left--;
    }
    if (any) tex.needsUpdate = true;
  }
  return { tex, update };
}
