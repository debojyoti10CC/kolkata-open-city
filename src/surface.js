// PBR surfaces: what plaster, brick, asphalt, wood, steel, cloth and so on are made of. Drawn in code at load.
//
// Exports: S (numbers of the surfaces), makeSurfaces() (draws them all once), surf() (gives a material one),
// surfGLSL() (the shader part, for city.js, which has its own ground shader), uvMaps() (normal, roughness and
// occlusion maps for a picture that is laid on with uv coordinates).
//
// All surfaces lie in two texture arrays, one layer each:
//   pbA: rgb what to multiply the colour of the object with, 0.5 = leave it as it is; a metalness
//   pbB: rg slope of the surface, b roughness, a ambient occlusion
// The object keeps its own colour; the surface adds the grain, the wear and the way it takes the light.
//
// There are no uv coordinates for most of the city, so a surface is laid on from the side it faces: walls along
// their own direction, floors along x and z. Things that move use their own axes instead of the world's.
import * as THREE from 'three';
import { U } from './env.js';
import { noiseData, cv } from './textures.js';
/** Numbers of the surfaces. The order is the same as in LAYERS. */
export const S = {
  plaster: 0,
  stone: 1,
  concrete: 2,
  brick: 3,
  asphalt: 4,
  paving: 5,
  dirt: 6,
  grass: 7,
  bark: 8,
  wood: 9,
  paint: 10,
  metal: 11,
  cloth: 12,
  rubber: 13,
  skin: 14,
  terrazzo: 15,
  hair: 16,
  coat: 17,
};
/** Turns a surface into the fourth number of a vertex colour, for materials that say 'color'. See surf(). */
export const surfA = s => (s === undefined ? 1 : (s + 1) / 32);
/** Metres that one repeat of each surface covers. */
export const SIZE = [2.4, 2, 2.4, 1, 1.9, 1.68, 2, 2.7, 0.9, 0.9, 1, 0.6, 0.12, 0.25, 0.16, 1.2, 0.12, 0.8];
const mix = (a, b, t) => a + (b - a) * t,
  sat = v => (v < 0 ? 0 : v > 1 ? 1 : v),
  step = (a, b, v) => {
    const t = sat((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
/**
 * Draws one surface. The function gets x and y from 0 to 1 and returns
 * [height, brightness, roughness, metalness, red, green, blue], the last three only where the hue changes.
 * n(channel, times, shift): smooth noise that repeats at the edges. c(cells, seed): [distance to the nearest
 * of many scattered points, distance to the edge between two, a number for that point].
 */
const LAYERS = [
  // ---- old lime plaster: trowel marks, hair cracks, places where the top coat came off
  ({ n }) => {
    const a = n(1, 1),
      f = n(3, 3),
      // hair cracks, only here and there
      crack = (1 - step(0, 0.02, Math.abs(n(1, 1, 200) - 0.5))) * step(0.5, 0.7, n(0, 2, 60)),
      chip = step(0.8, 0.86, n(1, 3, 90));
    return [
      a * 1.4 + n(3, 1) * 0.9 + f * 0.5 - chip * 0.7 - crack * 1.6,
      1 + (f - 0.5) * 0.14 + (a - 0.5) * 0.12 - chip * 0.07 - crack * 0.2,
      0.86 + chip * 0.08 - a * 0.06,
      0,
    ];
  },
  // ---- dressed stone or marble: tool marks, pits, faint veins
  ({ n }) => {
    const v = (1 - step(0, 0.035, Math.abs(n(1, 1, 130) - 0.5))) * step(0.4, 0.7, n(0, 2, 30)),
      f = n(3, 3),
      g = n(3, 1);
    return [
      n(1, 2) * 0.5 + g * 0.6 + f * 0.35,
      1 + (f - 0.5) * 0.08 + (g - 0.5) * 0.08 - v * 0.12,
      0.6 + f * 0.16 + g * 0.1 - v * 0.08,
      0,
    ];
  },
  // ---- concrete: lines of the boards it was cast in, air holes, rain streaks
  ({ y, n, c }) => {
    const b = Math.abs(((y * 4) % 1) - 0.5) * 2,
      line = step(0.965, 0.99, b),
      e = c(48, 5),
      hole = e[2] > 0.9 ? 1 - step(0.08, 0.26, e[0]) : 0,
      board = (Math.floor(y * 4) * 0.37) % 1,
      f = n(3, 3);
    return [
      n(1, 2) * 1.1 + f * 0.7 + board * 0.6 - line * 1.4 - hole * 1.4,
      1 + (f - 0.5) * 0.2 + (board - 0.5) * 0.08 + (n(1, 1) - 0.5) * 0.14 - line * 0.14 - hole * 0.16,
      0.84 + f * 0.1,
      0,
    ];
  },
  // ---- brick in running bond, 4 by 12 to the metre
  ({ x, y, n }) => {
    const r = Math.floor(y * 12),
      u = x * 4 + (r & 1) * 0.5,
      k = Math.floor(u) % 4,
      ex = Math.min(u % 1, 1 - (u % 1)) / 4,
      ey = Math.min((y * 12) % 1, 1 - ((y * 12) % 1)) / 12,
      f = n(3, 3),
      e = step(0.003, 0.0095, Math.min(ex, ey) + (f - 0.5) * 0.004),
      t = (Math.sin(k * 41.3 + r * 17.7) * 43.7) % 1;
    return [
      e * 4.5 + f * 1.4 + t * 0.6,
      mix(1.25, 0.95 + t * 0.2 + (f - 0.5) * 0.3, e),
      mix(0.96, 0.82 + f * 0.1, e),
      0,
      mix(1, 1.04, e),
      1,
      mix(1.08, 0.96, e),
    ];
  },
  // ---- asphalt: stones of all sizes in tar, some polished by wheels
  ({ n, c }) => {
    const a = c(72, 1),
      b = c(34, 2),
      s = 1 - step(0.18, 0.5, a[0]),
      l = b[2] > 0.5 ? 1 - step(0.2, 0.42, b[0]) : 0;
    return [
      s * 1.5 + l * 1.5 + n(3, 2) * 0.5,
      0.84 + s * 0.22 * a[2] + l * (b[2] - 0.35) * 0.5 + (n(3, 2) - 0.5) * 0.2,
      0.95 - s * 0.12 - l * 0.16,
      0,
    ];
  },
  // ---- paving slabs, 4 by 4, worn at the edges. Their joints fall on every 0.42 m, as in the walk shader
  ({ x, y, n }) => {
    const u = (x * 4) % 1,
      v = (y * 4) % 1,
      f = n(3, 3),
      d = Math.min(u, 1 - u, v, 1 - v) + (n(1, 4) - 0.5) * 0.02,
      e = step(0.008, 0.05, d),
      t = Math.abs(Math.sin(Math.floor(x * 4) * 12.9 + Math.floor(y * 4) * 78.2) * 43758.5) % 1,
      // each slab has sunk a little to one side
      tilt = (u - 0.5) * (t - 0.5) * 2.4 + (v - 0.5) * (((t * 7) % 1) - 0.5) * 2.4,
      pit = step(0.66, 0.75, n(2, 4));
    return [
      e * 5 + tilt + f * 0.9 - pit * 1.3,
      mix(0.5, 1 + (t - 0.5) * 0.14 + (f - 0.5) * 0.2 - pit * 0.2, e),
      mix(0.97, 0.74 + f * 0.14, e),
      0,
    ];
  },
  // ---- trodden earth with gravel
  ({ n, c }) => {
    const b = c(40, 3),
      p = b[2] > 0.55 ? 1 - step(0.12, 0.4, b[0]) : 0;
    return [
      n(0, 1) * 4 + n(1, 3) * 2 + p * 3,
      0.95 + (n(1, 2) - 0.5) * 0.4 + p * (b[2] - 0.6),
      0.96 - p * 0.14,
      0,
      1.02,
      1,
      0.97,
    ];
  },
  // ---- grass: tufts of blades that lean every way
  ({ x, y, n, c }) => {
    const b = c(30, 7),
      a = b[2] * 6.28,
      s = Math.sin(((x * Math.cos(a) + y * Math.sin(a)) * 512) / 3.1),
      w = 1 - step(0.1, 0.62, b[0]);
    return [
      w * 3.5 + s * 1.3 * w + n(1, 2) * 2,
      0.8 + w * 0.3 + s * 0.12 + (n(3, 2) - 0.5) * 0.3,
      0.86 - w * 0.12,
      0,
      1 + (b[2] - 0.5) * 0.24,
      1,
      0.94,
    ];
  },
  // ---- bark: long plates with deep cracks between them
  ({ x, y, n }) => {
    const u = x * 9 + (n(0, 1) - 0.5) * 3.4 + Math.sin(y * 12.566) * 0.25,
      d = Math.abs((((u % 1) + 1) % 1) - 0.5) * 2,
      k = step(0.55, 0.98, d),
      q = step(0.62, 0.7, n(1, 2, 60)),
      f = n(3, 3);
    return [
      (1 - k) * 6 - q * 2 + f * 1.6,
      1.12 - k * 0.5 - q * 0.16 + (f - 0.5) * 0.4,
      0.93,
      0,
      1.03,
      1,
      0.95,
    ];
  },
  // ---- wood: boards with grain and a knot here and there
  ({ x, y, n }) => {
    const p = Math.floor(x * 5),
      u = (x * 5) % 1,
      w = n(0, 1, p * 71),
      g = Math.sin((u * 5 + w * 7 + Math.sin(y * 6.283 + p) * 0.5) * 6.283),
      f = n(3, 4),
      e = step(0.012, 0.05, Math.min(u, 1 - u));
    return [
      e * 3.4 + g * 0.55 + f * 0.7,
      mix(0.45, 1 + g * 0.1 + (f - 0.5) * 0.25 + (((p * 0.618) % 1) - 0.5) * 0.22, e),
      0.72 + f * 0.14 - g * 0.04,
      0,
      1.02,
      1,
      0.96,
    ];
  },
  // ---- painted iron: brush marks, and rust where the paint came off
  ({ n }) => {
    const f = n(3, 3),
      r = step(0.655, 0.685, n(1, 2, 20) * 0.62 + n(2, 1) * 0.3 + f * 0.1);
    return [
      n(1, 3) * 0.8 + f * 0.25 - r * 1.8 + r * f * 2.2,
      mix(1 + (f - 0.5) * 0.08, 0.72 + f * 0.3, r),
      mix(0.42 + f * 0.14, 0.95, r),
      0,
      mix(1, 1.45, r),
      mix(1, 0.92, r),
      mix(1, 0.66, r),
    ];
  },
  // ---- bare metal: fine scratches along it, dull spots
  ({ n }) => {
    const l = n(3, 1, 0, 16),
      d = step(0.55, 0.72, n(1, 2));
    return [
      l * 0.8 + n(3, 4) * 0.2 - d * 0.3,
      1 + (l - 0.5) * 0.18 - d * 0.16,
      0.24 + l * 0.18 + d * 0.3,
      1 - d * 0.25,
    ];
  },
  // ---- woven cloth, 28 threads each way
  ({ x, y, n }) => {
    const u = x * 28,
      v = y * 28,
      over = (Math.floor(u) + Math.floor(v)) & 1,
      a = Math.sin((u % 1) * Math.PI),
      b = Math.sin((v % 1) * Math.PI),
      h = over ? a * (0.55 + 0.45 * b) : b * (0.55 + 0.45 * a);
    return [h * 4.4 + n(3, 2) * 0.6, 0.82 + h * 0.24 + (n(3, 2) - 0.5) * 0.12, 0.92 - h * 0.08, 0];
  },
  // ---- rubber and leather: a pebbled skin
  ({ n, c }) => {
    const b = c(34, 9),
      e = step(0.02, 0.26, b[1]);
    return [e * 2.4 + n(3, 2) * 0.4, 0.86 + e * 0.16 + (n(1, 1) - 0.5) * 0.14, 0.82 - e * 0.16, 0];
  },
  // ---- skin: fine lines and pores
  ({ n, c }) => {
    const b = c(44, 4),
      e = step(0, 0.2, b[1]);
    return [
      e * 0.9 + n(1, 2) * 1,
      0.96 + e * 0.04 + (n(1, 1) - 0.5) * 0.1,
      0.56 - e * 0.08 + n(3, 2) * 0.1,
      0,
      1.03,
      1,
      0.98,
    ];
  },
  // ---- terrazzo: polished chips of stone in cement
  ({ n, c }) => {
    const b = c(24, 6),
      e = step(0.06, 0.12, b[1]);
    return [
      e * 0.25 + n(3, 1) * 0.12,
      mix(0.84, 0.86 + b[2] * 0.3, e),
      mix(0.5, 0.2 + b[2] * 0.08, e) + n(1, 1) * 0.12,
      0,
    ];
  },
  // ---- hair: strands that run down
  ({ n }) => {
    const s = n(3, 5, 0, 1, 7),
      l = n(1, 3, 0, 1, 9);
    return [s * 4 + l * 3, 0.72 + s * 0.4 + l * 0.2, 0.42 + s * 0.16, 0];
  },
  // ---- car paint: nearly flat, with road dust and fine scratches
  ({ n }) => {
    const f = n(3, 2),
      d = step(0.45, 0.75, n(0, 1));
    return [n(1, 3) * 0.16, 1 - d * 0.06 + (f - 0.5) * 0.03, 0.26 + d * 0.2 + f * 0.08, 0];
  },
];
/** Fills one layer of A and B, N by N pixels, from byte o on. Returns its average roughness. */
function draw(f, A, B, o, N) {
  const D = noiseData.d,
    Z = noiseData.S,
    q = Z / N,
    h = new Float32Array(N * N),
    p = { x: 0, y: 0 };
  let X = 0,
    Y = 0,
    sum = 0,
    rough = 0;
  // the noise is stretched over the full range, because layered noise stays close to its middle
  p.n = (ch, k, shift = 0, sx = 1, sy = 1) => {
    const a = (((X * q * k) / sx + shift) | 0) & (Z - 1),
      b = (((Y * q * k) / sy + shift * 3) | 0) & (Z - 1);
    return sat((D[(b * Z + a) * 4 + ch] / 255 - 0.5) * 1.5 + 0.5);
  };
  const ring = [[], []];
  let turn = 0;
  p.c = (n, seed) => {
    const u = p.x * n,
      v = p.y * n,
      iu = Math.floor(u),
      iv = Math.floor(v);
    let a = 9,
      b = 9,
      id = 0;
    // two results are kept apart, since a surface may ask twice for one pixel
    const last = ring[(turn ^= 1)];
    for (let j = -1; j < 2; j++)
      for (let i = -1; i < 2; i++) {
        const cx = (iu + i + n) % n,
          cy = (iv + j + n) % n;
        // scrambled twice, or neighbours come out alike and the points stand in rows
        let r = Math.imul(cx * 374761393 + cy * 668265263 + seed * 69069, 1274126177);
        r = Math.imul(r ^ (r >>> 15), 0x85ebca6b);
        r = Math.imul(r ^ (r >>> 13), 0xc2b2ae35);
        r = (r ^ (r >>> 16)) >>> 0;
        const dx = iu + i + (r & 1023) / 1024 - u,
          dy = iv + j + ((r >>> 10) & 1023) / 1024 - v,
          d = Math.sqrt(dx * dx + dy * dy);
        if (d < a) {
          b = a;
          a = d;
          id = ((r >>> 20) & 1023) / 1023;
        } else if (d < b) b = d;
      }
    last[0] = a;
    last[1] = b - a;
    last[2] = id;
    return last;
  };
  const col = new Float32Array(N * N * 3);
  for (Y = 0; Y < N; Y++)
    for (X = 0; X < N; X++) {
      p.x = (X + 0.5) / N;
      p.y = (Y + 0.5) / N;
      const [e, b, r, m, cr = 1, cg = 1, cb = 1] = f(p),
        i = Y * N + X;
      h[i] = e;
      col[i * 3] = b * cr;
      col[i * 3 + 1] = b * cg;
      col[i * 3 + 2] = b * cb;
      sum += b * (cr + cg + cb);
      rough += r;
      A[o + i * 4 + 3] = m * 255;
      B[o + i * 4 + 2] = sat(r) * 255;
    }
  // on average a surface must not make things lighter or darker
  const k = 127.5 / (sum / (N * N * 3)),
    w = N - 1,
    H = (x, y) => h[(y & w) * N + (x & w)],
    // the slopes are for 512 pixels, whatever the size
    g = 26 * (N / 512),
    far = Math.max(1, N >> 7);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = y * N + x,
        j = o + i * 4,
        e = h[i];
      for (let c = 0; c < 3; c++) A[j + c] = Math.min(255, col[i * 3 + c] * k);
      B[j] = Math.max(0, Math.min(255, 128 + (H(x - 1, y) - H(x + 1, y)) * g));
      B[j + 1] = Math.max(0, Math.min(255, 128 + (H(x, y - 1) - H(x, y + 1)) * g));
      // occlusion: how much higher the surroundings are
      let s = 0;
      for (const d of [far, far * 3])
        s +=
          H(x - d, y) +
          H(x + d, y) +
          H(x, y - d) +
          H(x, y + d) +
          H(x - d, y - d) +
          H(x + d, y + d) +
          H(x - d, y + d) +
          H(x + d, y - d);
      B[j + 3] = 255 * Math.max(0.3, 1 - Math.max(0, s / 16 - e) * 0.24);
    }
  return rough / (N * N);
}
// false when the quality level does without surfaces
let on = true;
/**
 * Draws all surfaces, N by N pixels each, into U.pbA and U.pbB. Call once, after noiseTex(). pause: see main.js.
 * With N = 0 there are none: reading them for every pixel is too much for weak graphics chips.
 */
export async function makeSurfaces(N, pause) {
  on = N > 0;
  if (!on) return U.pbMid.value.fill(PLAIN);
  const n = LAYERS.length,
    A = new Uint8Array(N * N * 4 * n),
    B = new Uint8Array(N * N * 4 * n);
  for (let i = 0; i < n; i++) {
    U.pbMid.value[i] = draw(LAYERS[i], A, B, i * N * N * 4, N);
    if (i % 4 == 3) await pause();
  }
  const mk = d => {
    const t = new THREE.DataArrayTexture(d, N, N, n);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = N > 256 ? 8 : 2;
    t.needsUpdate = true;
    return t;
  };
  U.pbA.value = mk(A);
  U.pbB.value = mk(B);
}
// roughness that stands for every surface when there are none
const PLAIN = 0.86;
/** Shader part that reads a surface: pbGet(layer, place, size of a pixel in x and y) fills pbC and pbM. */
export const surfGLSL = () => `
  ${on ? 'uniform mediump sampler2DArray pbA,pbB;' : ''}
  // average roughness of each surface
  uniform float pbMid[${SIZE.length}];
  // pbC: rgb what to multiply the colour with, a metalness. pbM: slope, roughness, occlusion
  vec4 pbC,pbM;
  void pbGet(float l,vec2 uv,vec2 dx,vec2 dy) {
    ${
      on
        ? `
          pbC=textureGrad(pbA,vec3(uv,l),dx,dy);
          pbM=textureGrad(pbB,vec3(uv,l),dx,dy);
          pbC.rgb*=2.;
          pbM.xy=pbM.xy*2.-1.;
        `
        : `
          pbC=vec4(1.,1.,1.,0.);
          pbM=vec4(0.,0.,${PLAIN},1.);
        `
    }
  }
`;
const SIZES = `const float pbSize[${SIZE.length}]=float[${SIZE.length}](${SIZE.map(v => v.toFixed(3)).join(',')});`;
/**
 * Gives material m a surface. Works on any standard or physical material, also one that patch() changed.
 * @param {THREE.Material} m
 * @param {number | string} l a number from S, or shader code that gives one. 'color': from the fourth number of the
 *   vertex colour, see surfA(); plain paint where that is not set
 * @param {object} o
 *   own: 1 for things that move, so that the surface moves with them. size: metres per repeat.
 *   a, n, r: strength of colour, relief and roughness, 0 to 1. The roughness of m stays the middle value.
 *   abs: 1 to take the roughness from the surface alone
 *   metal: 1 to take the metalness from the surface too. k: shader code, 0 to 1, for places without a surface
 */
export function surf(m, l, o = {}) {
  const f = m.onBeforeCompile,
    key = m.customProgramCacheKey(),
    lay = typeof l == 'number' ? l.toFixed(1) : 'pbL',
    code = l === 'color' ? `vColor.a>.6?${S.paint}.:floor(vColor.a*32.-.5)` : l,
    F = v => Number(v).toFixed(3),
    size = o.size ? F(o.size) : typeof l == 'number' ? F(SIZE[l]) : 'pbSize[int(pbL)]',
    k = o.k || '1.';
  m.onBeforeCompile = (s, r) => {
    f.call(m, s, r);
    if (!on) return;
    s.uniforms.pbA = U.pbA;
    s.uniforms.pbB = U.pbB;
    s.uniforms.pbMid = U.pbMid;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 pbP,pbN;${o.own ? 'varying vec3 pbX,pbY,pbZ;' : ''}`,
      )
      .replace(
        '#include <fog_vertex>',
        `
          #include <fog_vertex>
          {
            mat4 q=modelMatrix;
            #ifdef USE_INSTANCING
            q=q*instanceMatrix;
            #endif
            ${
              o.own
                ? `
                  // in metres, also for copies that are stretched
                  pbP=position*vec3(length(q[0]),length(q[1]),length(q[2]));
                  pbN=normal;
                  mat3 v=mat3(viewMatrix)*mat3(q);
                  pbX=normalize(v[0]);
                  pbY=normalize(v[1]);
                  pbZ=normalize(v[2]);
                `
                : `
                  pbP=(q*vec4(position,1.)).xyz;
                  pbN=mat3(q)*normal;
                `
            }
          }
        `,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `
          #include <common>
          varying vec3 pbP,pbN;
          ${o.own ? 'varying vec3 pbX,pbY,pbZ;' : ''}
          ${surfGLSL()}${SIZES}
          vec3 pbT,pbU;
          float pbK,pbL;
        `,
      )
      .replace(
        '#include <alphamap_fragment>',
        `
          {
            ${typeof l == 'number' ? '' : `pbL=${code};`}
            vec3 N=normalize(pbN);
            vec2 q;
            if(abs(N.y)>.72) {
              q=pbP.xz;
              pbT=vec3(1.,0.,0.);
              pbU=vec3(0.,0.,1.);
            } else {
              // along the wall, in one of 16 directions, so that round things do not smear. The odd numbers keep
              // the change of direction away from the angles that columns and pipes are made of
              float a=(floor(atan(N.x,N.z)*2.5465+.63)-.13)/2.5465;
              pbT=vec3(cos(a),0.,-sin(a));
              pbU=vec3(0.,1.,0.);
              q=vec2(dot(pbP,pbT),pbP.y);
            }
            q/=${size};
            // the size of a pixel, from the place itself: q jumps where the direction changes
            vec3 dx=dFdx(pbP)/${size},dy=dFdy(pbP)/${size};
            pbGet(${lay},q,vec2(dot(dx,pbT),dot(dx,pbU)),vec2(dot(dy,pbT),dot(dy,pbU)));
            pbK=${k};
            diffuseColor.rgb*=mix(vec3(1.),pbC.rgb,${F(o.a ?? 1)}*pbK);
          }
          #include <alphamap_fragment>
        `,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `
          #include <metalnessmap_fragment>
          // the surface moves the roughness of the material up or down
          roughnessFactor=clamp(roughnessFactor+${o.abs ? '(pbM.z-roughnessFactor)' : `(pbM.z-pbMid[int(${lay})])*${F(o.r ?? 0.8)}`}*pbK,.05,1.);
          ${o.metal ? 'metalnessFactor=mix(metalnessFactor,pbC.a,pbK);' : ''}
        `,
      )
      .replace(
        '#include <clearcoat_normal_fragment_begin>',
        `
          {
            vec3 d=(pbT*pbM.x+pbU*pbM.y)*${F(o.n ?? 1)}*pbK;
            normal=normalize(normal+${o.own ? 'mat3(pbX,pbY,pbZ)*d' : '(viewMatrix*vec4(d,0.)).xyz'});
          }
          #include <clearcoat_normal_fragment_begin>
        `,
      )
      .replace(
        '#include <aomap_fragment>',
        `
          #include <aomap_fragment>
          {
            float o=mix(1.,pbM.w,pbK);
            reflectedLight.indirectDiffuse*=o;
            reflectedLight.indirectSpecular*=o;
            // a little on direct light too, or cracks vanish in the sun
            reflectedLight.directDiffuse*=mix(1.,o,.35);
          }
        `,
      );
  };
  m.customProgramCacheKey = () => key + '|pb' + JSON.stringify([l, o]);
  return m;
}
/**
 * Normal, roughness and occlusion maps for a canvas that is laid on with uv coordinates.
 * Light parts of the picture stand out, dark lines lie deeper.
 * @param {HTMLCanvasElement} c
 * @param {object} o n: strength of the relief, r: [roughness of dark parts, of light parts], clamp: as in tex(),
 *   repeat: of the texture
 * @returns {object} settings for a standard material
 */
export function uvMaps(c, o = {}) {
  if (!on) return { roughness: o.r ? (o.r[0] + o.r[1]) / 2 : 0.75 };
  if (Math.max(c.width, c.height) > 1024) {
    // half as sharp as the picture is enough for relief
    const [q, g] = cv(c.width / 2, c.height / 2);
    g.drawImage(c, 0, 0, q.width, q.height);
    c = q;
  }
  const w = c.width,
    h = c.height,
    d = c.getContext('2d').getImageData(0, 0, w, h).data,
    L = new Float32Array(w * h),
    A = new Uint8Array(w * h * 4),
    B = new Uint8Array(w * h * 4),
    [r0, r1] = o.r || [0.9, 0.6],
    n = (o.n ?? 1) * 160;
  for (let i = 0; i < w * h; i++) L[i] = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.6 + d[i * 4 + 2] * 0.1) / 255;
  const at = (x, y) => L[((y + h) % h) * w + ((x + w) % w)];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const e = L[y * w + x],
        // canvases count rows from the top, textures from the bottom
        j = ((h - 1 - y) * w + x) * 4,
        s = (at(x - 3, y) + at(x + 3, y) + at(x, y - 3) + at(x, y + 3)) / 4;
      A[j] = Math.max(0, Math.min(255, 128 + (at(x - 1, y) - at(x + 1, y)) * n));
      A[j + 1] = Math.max(0, Math.min(255, 128 + (at(x, y + 1) - at(x, y - 1)) * n));
      A[j + 2] = 255;
      A[j + 3] = 255;
      // three.js reads occlusion from red, roughness from green, metalness from blue
      B[j] = 255 * Math.max(0.35, 1 - Math.max(0, s - e) * 1.4);
      B[j + 1] = 255 * mix(r0, r1, e);
      B[j + 2] = 255;
      B[j + 3] = 255;
    }
  const mk = q => {
    const t = new THREE.DataTexture(q, w, h);
    t.wrapS = t.wrapT = o.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    if (o.repeat) t.repeat.set(...o.repeat);
    t.needsUpdate = true;
    return t;
  };
  const orm = mk(B);
  return { normalMap: mk(A), roughnessMap: orm, aoMap: orm, roughness: 1 };
}
