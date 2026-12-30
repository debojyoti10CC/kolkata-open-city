// Every texture in the game is drawn here, in code, at load time.
//
// Exports: cv and tex (make a canvas, turn it into a texture), R (repeatable random numbers),
// noiseTex, facades (walls), signAtlas and SIGNS (shop signs), leafTex, frondTex, glowTex.
//
// Short names in the facade code: S = tile size in pixels, F = list of tiles, t = the tools for one tile.
// t.a = colour canvas, t.h = height canvas (brighter sticks out more), t.m = mask canvas
// (red: glass, green: how much of the building's own paint colour shows, blue: roughness).
// col = colour, ht = height 0..255, o.g = glass, o.t = tint 0..255, o.r = roughness 0..255,
// sd = current random seed. A capital H is a height in pixels, because h is the height canvas.
import * as THREE from 'three';
/** Makes a canvas of w by h pixels. Returns [canvas, 2D context]. */
export const cv = (w, h = w) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
};
let sd = 11;
/** Random number that is the same on every run. R() is 0..1, R(a) is 0..a, R(a, b) is a..b. */
export const R = (a = 1, b) => {
  sd = (sd * 16807) % 2147483647;
  const u = (sd - 1) / 2147483646;
  return b === undefined ? u * a : a + u * (b - a);
};
/** Canvas to texture. o.data: numbers rather than colours. o.clamp: do not repeat at the edges. */
export const tex = (c, o = {}) => {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = o.data ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = o.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
};
/** Numbers behind the noise image, for surface.js: d = rgba bytes, S = pixels per side. */
export const noiseData = { d: null, S: 512 };
/** Tileable fbm noise, S by S pixels: four different fields in rgba. */
export function noiseTex(S = 512) {
  const d = new Uint8Array(S * S * 4);
  // one grid of p by p random values
  const lat = (p, sd) => {
    const a = new Float32Array(p * p);
    let s = sd;
    for (let i = 0; i < a.length; i++) {
      s = (s * 16807) % 2147483647;
      a[i] = s / 2147483647;
    }
    return a;
  };
  // noise from `oct` layers, each twice as fine as the one before. base: cells across in the first layer
  const f = (base, oct, seed) => {
    const o = new Float32Array(S * S);
    let amp = 1,
      tot = 0,
      p = base;
    for (let k = 0; k < oct; k++) {
      const L = lat(p, seed + k * 97);
      for (let y = 0; y < S; y++) {
        const fy = (y / S) * p,
          iy = fy | 0,
          ty = fy - iy,
          sy = ty * ty * (3 - 2 * ty),
          y1 = (iy + 1) % p;
        for (let x = 0; x < S; x++) {
          const fx = (x / S) * p,
            ix = fx | 0,
            tx = fx - ix,
            sx = tx * tx * (3 - 2 * tx),
            x1 = (ix + 1) % p;
          const a = L[iy * p + ix],
            b = L[iy * p + x1],
            c = L[y1 * p + ix],
            e = L[y1 * p + x1];
          o[y * S + x] += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + e) * sx * sy);
        }
      }
      tot += amp;
      amp *= 0.55;
      p *= 2;
    }
    return o.map(v => v / tot);
  };
  const A = f(4, 6, 31),
    B = f(16, 5, 77),
    C = f(64, 3, 123),
    D = f(3, 4, 555);
  for (let i = 0; i < S * S; i++) {
    d[i * 4] = A[i] * 255;
    d[i * 4 + 1] = B[i] * 255;
    d[i * 4 + 2] = C[i] * 255;
    d[i * 4 + 3] = D[i] * 255;
  }
  noiseData.d = d;
  const t = new THREE.DataTexture(d, S, S);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
// ---------- facades. One tile is one bay (3.2 m) by one floor (3.3 m).
const S = 512;
/** Draws one facade tile. draw gets the tools described at the top. Returns [colour, height, mask] canvases. */
function tile(draw) {
  const [ca, a] = cv(S),
    [ch, h] = cv(S),
    [cm, m] = cv(S); // albedo, height, mask(r glass, g wall tint, b roughness)
  a.fillStyle = '#e9e6df';
  a.fillRect(0, 0, S, S);
  h.fillStyle = '#808080';
  h.fillRect(0, 0, S, S);
  m.fillStyle = 'rgb(0,255,225)';
  m.fillRect(0, 0, S, S);
  // faint stains all over the plaster
  for (let i = 0; i < 900; i++) {
    a.fillStyle = `rgba(${R() > 0.5 ? '255,255,250' : '70,60,50'},${R(0.05)})`;
    const r = R(3, 40);
    a.beginPath();
    a.ellipse(R(S), R(S), r, r * R(0.4, 1.6), 0, 0, 7);
    a.fill();
  }
  // rectangle on all three canvases. Leave ht out to keep the height as it was.
  const box = (x, y, w, H, col, ht, o = {}) => {
    a.fillStyle = col;
    a.fillRect(x, y, w, H);
    if (ht != null) {
      h.fillStyle = `rgb(${ht},${ht},${ht})`;
      h.fillRect(x, y, w, H);
    }
    m.fillStyle = `rgb(${o.g ? 255 : 0},${o.t ?? 0},${o.r ?? 190})`;
    m.fillRect(x, y, w, H);
  };
  // the same for any outline; path(context) must trace it
  const shape = (path, col, ht, o = {}) => {
    a.fillStyle = col;
    path(a);
    a.fill();
    h.fillStyle = `rgb(${ht},${ht},${ht})`;
    path(h);
    h.fill();
    m.fillStyle = `rgb(${o.g ? 255 : 0},${o.t ?? 0},${o.r ?? 190})`;
    path(m);
    m.fill();
  };
  // soft shadow that fades downwards, al is its darkness
  const shade = (x, y, w, H, al = 0.35) => {
    const g = a.createLinearGradient(0, y, 0, y + H);
    g.addColorStop(0, `rgba(20,14,10,${al})`);
    g.addColorStop(1, 'rgba(20,14,10,0)');
    a.fillStyle = g;
    a.fillRect(x, y, w, H);
  };
  // dirty streaks running down from y, up to l pixels long
  const drip = (x, y, w, l) => {
    for (let i = 0; i < w / 5; i++) {
      const X = x + R(w),
        L = R(l * 0.3, l),
        g = a.createLinearGradient(0, y, 0, y + L);
      g.addColorStop(0, `rgba(38,34,28,${R(0.12, 0.34)})`);
      g.addColorStop(1, 'rgba(38,34,28,0)');
      a.fillStyle = g;
      a.fillRect(X, y, R(2, 7), L);
    }
  };
  draw({ a, h, m, box, shape, shade, drip });
  return [ca, ch, cm];
}
/** Outline of an arched opening w wide and H tall. k: rise of the arch as a part of its width. */
const arch =
  (x, y, w, H, k = 0.5) =>
  c => {
    c.beginPath();
    c.moveTo(x, y + H);
    c.lineTo(x, y + w * k);
    c.ellipse(x + w / 2, y + w * k, w / 2, w * k, 0, Math.PI, 0);
    c.lineTo(x + w, y + H);
    c.closePath();
  };
/** Shutter with slats. */
const louvre = (t, x, y, w, H, col, open) => {
  t.box(x, y, w, H, col, 118);
  const n = Math.round(H / 13);
  for (let i = 0; i < n; i++) {
    const Y = y + 6 + (i * (H - 12)) / n;
    t.a.fillStyle = 'rgba(0,0,0,.36)';
    t.a.fillRect(x + 7, Y, w - 14, 4);
    t.a.fillStyle = 'rgba(255,255,255,.13)';
    t.a.fillRect(x + 7, Y + 5, w - 14, 3);
    t.h.fillStyle = '#565656';
    t.h.fillRect(x + 7, Y, w - 14, 4);
  }
  t.a.strokeStyle = 'rgba(0,0,0,.45)';
  t.a.lineWidth = 2;
  t.a.strokeRect(x + 1, y + 1, w - 2, H - 2);
};
/** Window pane with a soft reflection. c: colour behind the glass. */
const glass = (t, x, y, w, H, c = '#24333a') => {
  t.box(x, y, w, H, c, 60, { g: 1, r: 28 });
  const g = t.a.createLinearGradient(x, y, x + w, y + H);
  g.addColorStop(0, 'rgba(190,215,225,.30)');
  g.addColorStop(0.5, 'rgba(60,80,90,.05)');
  g.addColorStop(1, 'rgba(150,180,190,.18)');
  t.a.fillStyle = g;
  t.a.fillRect(x, y, w, H);
};
/** Moulding across the whole tile, with its shadow below. */
const band = (t, y, H, c = '#f4f0e6', ht = 190) => {
  t.box(0, y, S, H, c, ht, { t: 150, r: 210 });
  t.shade(0, y + H, S, 34, 0.4);
};
/** Iron window bars. */
const grille = (t, x, y, w, H, c = '#2b2b28') => {
  t.a.strokeStyle = c;
  t.a.lineWidth = 5;
  t.a.beginPath();
  for (let i = 0; i <= 6; i++) {
    t.a.moveTo(x + (w * i) / 6, y);
    t.a.lineTo(x + (w * i) / 6, y + H);
  }
  for (let j = 0; j <= 5; j++) {
    t.a.moveTo(x, y + (H * j) / 5);
    t.a.lineTo(x + w, y + (H * j) / 5);
  }
  t.a.stroke();
};
// The order matters: the index of a tile is the number that city.js puts in each wall.
// 0..7 are upper floors by building style, 8..13 ground floors, 14 a blank wall, 15 the roof.
const F = [
  // 0 colonial
  t => {
    band(t, 0, 34);
    t.box(0, 34, 26, 478, '#f6f2ea', 165, { t: 200, r: 215 });
    t.box(486, 34, 26, 478, '#f6f2ea', 165, { t: 200, r: 215 });
    // arched window with green shutters
    t.shape(arch(126, 84, 260, 350, 0.42), '#f7f3ea', 185, { t: 120 });
    t.shape(arch(146, 104, 220, 330, 0.42), '#1d2b26', 50, { g: 1, r: 60 });
    louvre(t, 92, 196, 64, 238, '#2f6a50');
    louvre(t, 356, 196, 64, 238, '#2f6a50');
    louvre(t, 150, 300, 104, 134, '#357458');
    louvre(t, 258, 300, 104, 134, '#357458');
    t.box(104, 434, 304, 18, '#efe9dc', 205, { t: 120 });
    t.drip(104, 452, 304, 60);
  },
  // 1 long verandah
  t => {
    band(t, 0, 44, '#f8f4ea', 205);
    t.box(70, 70, 372, 404, '#28302c', 40, { g: 1, r: 80 });
    for (const x of [90, 212, 334]) {
      louvre(t, x, 110, 88, 364, '#3d7f6b');
    }
    t.box(40, 60, 34, 452, '#fbf7ee', 210, { t: 140 });
    t.box(438, 60, 34, 452, '#fbf7ee', 210, { t: 140 });
    // iron railing, in colour and in height
    t.a.strokeStyle = '#1d2320';
    t.a.lineWidth = 6;
    t.h.strokeStyle = '#d0d0d0';
    t.h.lineWidth = 7;
    for (const c of [t.a, t.h]) {
      c.beginPath();
      for (let i = 0; i < 14; i++) {
        const x = 72 + i * 28.5;
        c.moveTo(x, 360);
        c.lineTo(x, 486);
        c.moveTo(x + 24, 424);
        c.arc(x + 14, 424, 10, 0, 7);
      }
      c.moveTo(70, 360);
      c.lineTo(444, 360);
      c.stroke();
    }
    t.box(0, 486, 512, 26, '#efe9da', 225, { t: 120 });
    t.drip(40, 20, 420, 80);
  },
  // 2 plain concrete, grille
  t => {
    t.box(96, 116, 320, 34, '#dcd8cd', 230, { t: 210 });
    t.shade(96, 150, 320, 60, 0.55);
    t.box(116, 150, 280, 220, '#e8e2d4', 150, { t: 60 });
    for (const x of [126, 262]) {
      glass(t, x, 160, 126, 200, '#2a3638');
    }
    grille(t, 122, 156, 268, 208);
    t.box(104, 370, 304, 14, '#cfcabf', 200, { t: 180 });
    t.drip(104, 384, 304, 120);
    t.box(440, 0, 16, 512, '#8d8f8a', 210, { t: 40 });
  },
  // 3 ribbon windows and an air conditioner
  t => {
    band(t, 0, 30, '#d9d5ca', 180);
    t.box(0, 130, 512, 220, '#c9c5ba', 140, { t: 120 });
    for (let i = 0; i < 4; i++) glass(t, 8 + i * 126, 140, 114, 200, i % 2 ? '#31444a' : '#263a42');
    t.box(300, 250, 130, 96, '#d8d8d2', 235);
    t.a.fillStyle = '#777';
    for (let i = 0; i < 9; i++) t.a.fillRect(308, 258 + i * 9, 80, 4);
    t.drip(0, 350, 512, 110);
  },
  // 4 curtain wall
  t => {
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 2; j++) glass(t, 4 + i * 170, 6 + j * 254, 164, 246, j ? '#31535f' : '#3d6876');
    t.a.fillStyle = '#8fa0a6';
    for (let i = 0; i < 4; i++) t.a.fillRect(i * 170 - 4, 0, 8, 512);
    t.a.fillRect(0, 254, 512, 6);
    t.a.fillRect(0, 0, 512, 8);
  },
  // 5 bare brick
  t => {
    t.a.fillStyle = '#a65a3e';
    t.a.fillRect(0, 0, S, S);
    t.m.fillStyle = 'rgb(0,30,235)';
    t.m.fillRect(0, 0, S, S);
    bricks(t, '#9b5138', '#bfa995');
    t.box(0, 0, 512, 42, '#a9a69c', 175);
    t.box(150, 140, 212, 230, '#59616a', 70);
    glass(t, 160, 150, 192, 210, '#222b2e');
    grille(t, 156, 146, 200, 218, '#3d3a34');
    t.drip(0, 42, 512, 150);
  },
  // 6 Writers' red
  t => {
    t.m.fillStyle = 'rgb(0,20,225)';
    t.m.fillRect(0, 0, S, S);
    bricks(t, '#a03a2a', '#b9705c');
    band(t, 0, 46, '#efe3cc', 210);
    t.m.fillStyle = 'rgb(0,0,210)';
    t.m.fillRect(0, 0, 512, 46);
    t.box(0, 46, 44, 466, '#eadcc2', 200);
    t.box(468, 46, 44, 466, '#eadcc2', 200);
    t.shape(arch(120, 96, 272, 350, 0.5), '#f0e4cd', 215);
    t.shape(arch(146, 122, 220, 324, 0.5), '#1c2523', 45, { g: 1, r: 60 });
    louvre(t, 152, 250, 102, 196, '#3c6b53');
    louvre(t, 258, 250, 102, 196, '#3c6b53');
    t.box(108, 446, 296, 20, '#efe3cc', 220);
    t.drip(108, 466, 296, 46);
  },
  // 7 tin and plaster
  t => {
    for (let i = 0; i < 16; i++) {
      t.a.fillStyle = i % 2 ? 'rgba(0,0,0,.14)' : 'rgba(255,255,255,.1)';
      t.a.fillRect(i * 32, 0, 18, 512);
      t.h.fillStyle = i % 2 ? '#686868' : '#989898';
      t.h.fillRect(i * 32, 0, 32, 512);
    }
    t.a.fillStyle = 'rgba(120,58,24,.35)';
    for (let i = 0; i < 30; i++) t.a.fillRect(R(S), R(200), R(6, 40), R(60, 300));
    t.box(170, 150, 150, 150, '#4b3a2c', 100);
    glass(t, 182, 162, 126, 126, '#1e2222');
    t.box(0, 0, 512, 20, '#6f6a60', 200);
  },
  // ---- ground floors 8..13
  // 8 closed shutter
  t => {
    band(t, 0, 30);
    shop(t, '#3f6f86', 0);
  },
  // 9 shop with shelves
  t => {
    band(t, 0, 30);
    shop(t, '#7f8a86', 1);
  },
  // 10 cloth shop
  t => {
    band(t, 0, 30);
    shop(t, '#8c3b32', 2);
  },
  // 11 old door
  t => {
    t.box(0, 0, 512, 40, '#efe9da', 215, { t: 150 });
    t.shape(arch(96, 70, 320, 442, 0.45), '#f7f2e6', 200, { t: 110 });
    t.shape(arch(126, 100, 260, 412, 0.45), '#4a2d1c', 70);
    t.a.strokeStyle = '#2a180e';
    t.a.lineWidth = 5;
    t.a.strokeRect(150, 240, 96, 250);
    t.a.strokeRect(266, 240, 96, 250);
    t.a.fillStyle = '#d2a64a';
    t.a.fillRect(244, 360, 6, 16);
    t.a.fillRect(264, 360, 6, 16);
    t.box(100, 488, 312, 24, '#a9a49a', 225);
  },
  // 12 plain door
  t => {
    t.box(60, 120, 170, 392, '#5d4a39', 80);
    t.box(70, 130, 150, 382, '#77604a', 95);
    t.box(290, 170, 170, 170, '#dcd5c6', 150, { t: 80 });
    glass(t, 300, 180, 150, 150);
    grille(t, 294, 174, 162, 162);
    t.box(0, 470, 512, 42, '#7a4a3c', 190);
    t.drip(0, 0, 512, 240);
  },
  // 13 glass lobby
  t => {
    for (let i = 0; i < 2; i++) glass(t, 6 + i * 254, 60, 246, 430, '#2d4850');
    t.box(0, 0, 512, 58, '#5a6367', 200);
  },
  // 14 blank wall
  t => {
    t.drip(0, 0, 512, 420);
    t.drip(0, 0, 512, 300);
    t.box(0, 0, 512, 20, '#e4dfd3', 165, { t: 190 });
  },
  // 15 roof
  t => {
    t.m.fillStyle = 'rgb(0,90,235)';
    t.m.fillRect(0, 0, S, S);
    for (let i = 0; i < 60; i++) {
      t.a.fillStyle = `rgba(50,46,40,${R(0.12)})`;
      t.a.beginPath();
      t.a.ellipse(R(S), R(S), R(20, 120), R(20, 90), 0, 0, 7);
      t.a.fill();
    }
    t.a.strokeStyle = 'rgba(60,55,48,.35)';
    t.a.lineWidth = 3;
    t.a.strokeRect(0, 0, S, S);
  },
];
/** Fills the tile with bricks. c: brick colour as #rrggbb, mort: mortar colour. */
function bricks(t, c, mort) {
  t.a.fillStyle = mort;
  t.a.fillRect(0, 0, S, S);
  for (let y = 0; y < 32; y++)
    for (let x = -1; x < 9; x++) {
      const k = R(-22, 22);
      const n = parseInt(c.slice(1), 16);
      t.a.fillStyle = `rgb(${(n >> 16) + k},${((n >> 8) & 255) + k * 0.7},${(n & 255) + k * 0.6})`;
      t.a.fillRect(x * 64 + (y % 2) * 32 + 2, y * 16 + 2, 60, 12);
    }
  for (let y = 0; y < 32; y++) {
    t.h.fillStyle = '#6c6c6c';
    t.h.fillRect(0, y * 16, S, 2);
  }
}
/** Shop front. c: shutter colour. k: 0 shutter down, 1 shelves of goods, 2 hanging cloth. */
function shop(t, c, k) {
  t.box(20, 120, 472, 392, '#1a1512', 30, { r: 200 });
  if (k == 0) {
    const n = 26;
    t.box(28, 120, 456, 392, c, 110, { r: 120 });
    for (let i = 0; i < n; i++) {
      t.a.fillStyle = 'rgba(0,0,0,.3)';
      t.a.fillRect(28, 120 + i * 15, 456, 4);
      t.a.fillStyle = 'rgba(255,255,255,.14)';
      t.a.fillRect(28, 126 + i * 15, 456, 3);
      t.h.fillStyle = '#4c4c4c';
      t.h.fillRect(28, 120 + i * 15, 456, 5);
    }
    t.drip(28, 120, 456, 200);
    // ---- open: light inside, brighter near the top
  } else {
    const g = t.a.createLinearGradient(0, 130, 0, 512);
    g.addColorStop(0, '#ffdf9c');
    g.addColorStop(0.6, '#a8713a');
    g.addColorStop(1, '#3b2616');
    t.a.fillStyle = g;
    t.a.fillRect(32, 130, 448, 382);
    t.m.fillStyle = 'rgb(255,0,200)';
    t.m.fillRect(32, 130, 448, 300);
    if (k == 2) {
      const g2 = t.a.createLinearGradient(0, 130, 0, 512);
      g2.addColorStop(0, '#6b4a2c');
      g2.addColorStop(1, '#1c120c');
      t.a.fillStyle = g2;
      t.a.fillRect(32, 130, 448, 382);
      const CC = ['#a8483f', '#d8b25a', '#e9e0cc', '#4f7f86', '#7d3f63', '#6d8a55', '#c9764a'];
      for (let i = 0; i < 9; i++) {
        t.a.fillStyle = CC[(i * 3) % 7];
        const h2 = R(110, 190);
        t.a.fillRect(44 + i * 48, 140, 42, h2);
        t.a.fillStyle = 'rgba(0,0,0,.22)';
        t.a.fillRect(44 + i * 48 + 27, 140, 6, h2);
        t.a.fillStyle = 'rgba(255,240,200,.35)';
        t.a.fillRect(44 + i * 48, 140 + h2 - 16, 42, 6);
      }
      const gg = t.a.createRadialGradient(256, 150, 4, 256, 190, 190);
      gg.addColorStop(0, 'rgba(255,225,150,.95)');
      gg.addColorStop(1, 'rgba(255,190,90,0)');
      t.a.fillStyle = gg;
      t.a.fillRect(32, 130, 448, 300);
    } else {
      const P =
        k == 1
          ? ['#a8453c', '#cfa350', '#4d7f66', '#d9cfb8', '#56739a', '#b8703f', '#c7b48c', '#8a5a3a']
          : ['#d8457e', '#f0c23c', '#8a3aa8', '#2c8f86', '#e85c2a', '#f3ead6'];
      for (let r = 0; r < 4; r++) {
        t.a.fillStyle = '#5b3a22';
        t.a.fillRect(32, 206 + r * 66, 448, 7);
        for (let x = 38; x < 470;) {
          const w = R(12, 36),
            H = R(26, 54);
          t.a.fillStyle = P[R(P.length) | 0];
          t.a.fillRect(x, 206 + r * 66 - H, w - 3, H);
          t.a.fillStyle = 'rgba(255,255,255,.35)';
          t.a.fillRect(x + 3, 206 + r * 66 - H * 0.7, w - 9, H * 0.25);
          x += w;
        }
      }
    }
    t.box(32, 424, 448, 88, k == 1 ? '#7c5030' : '#c9c2b2', 170);
    t.a.fillStyle = 'rgba(0,0,0,.25)';
    for (let i = 0; i < 6; i++) t.a.fillRect(32 + i * 75, 424, 3, 88);
  }
  t.box(0, 30, 512, 90, '#cfc7b6', 180, { t: 60 });
  t.box(0, 120, 22, 392, '#e6dfd0', 200, { t: 170 });
  t.box(490, 120, 22, 392, '#e6dfd0', 200, { t: 170 });
}
/**
 * Draws all facade tiles and packs them into two array textures, one layer per tile.
 * @returns {[THREE.DataArrayTexture, THREE.DataArrayTexture]} first: colour, with glass in alpha.
 * Second: surface slope in red and green, roughness in blue, paint tint in alpha.
 */
export function facades() {
  const n = F.length,
    A = new Uint8Array(S * S * 4 * n),
    B = new Uint8Array(S * S * 4 * n),
    // red: occlusion in corners and behind frames, green: metalness
    O = new Uint8Array(S * S * 2 * n);
  F.forEach((f, l) => {
    // each tile has its own seed, so changing one does not change the others
    sd = 100 + l * 37;
    const [ca, ch, cm] = tile(f);
    const g = c => c.getContext('2d').getImageData(0, 0, S, S).data,
      a = g(ca),
      h = g(ch),
      m = g(cm);
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const i = (y * S + x) * 4,
          // canvases count rows from the top, textures from the bottom
          o = (l * S * S + (S - 1 - y) * S + x) * 4;
        A[o] = a[i];
        A[o + 1] = a[i + 1];
        A[o + 2] = a[i + 2];
        A[o + 3] = m[i];
        // slope from the height difference between neighbours, wrapping at the edges
        const X = d => h[(y * S + ((x + d + S) % S)) * 4],
          Y = d => h[(((y + d + S) % S) * S + x) * 4];
        const nx = (X(-1) - X(1)) * 0.55 + (X(-3) - X(3)) * 0.3,
          ny = (Y(1) - Y(-1)) * 0.55 + (Y(3) - Y(-3)) * 0.3;
        B[o] = Math.max(0, Math.min(255, 128 + nx));
        B[o + 1] = Math.max(0, Math.min(255, 128 + ny));
        B[o + 2] = m[i + 2];
        B[o + 3] = m[i + 1];
        let s = 0;
        for (const d of [5, 14]) s += X(-d) + X(d) + Y(-d) + Y(d);
        O[o / 2] = 255 * Math.max(0.35, 1 - Math.max(0, s / 8 - h[i]) * 0.011);
        // dark smooth parts that are not glass are ironwork
        O[o / 2 + 1] = m[i] < 90 && a[i] + a[i + 1] + a[i + 2] < 190 && m[i + 2] < 150 ? 190 : 0;
      }
  });
  const mk = (d, srgb, two) => {
    const t = new THREE.DataArrayTexture(d, S, S, n);
    if (two) t.format = THREE.RGFormat;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return [mk(A, true), mk(B), mk(O, false, true)];
}
// ---------- shop signs: 4 x 16 atlas
/** Shop signs: [name in Bengali, small line in English]. */
export const SIGNS = [
  ['মা তারা মিষ্টান্ন ভান্ডার', 'SWEETS & CURD'],
  ['দে বুক স্টোর', 'BOOKS • STATIONERY'],
  ['কলকাতা রোল কর্নার', 'EGG ROLL • KATHI ROLL'],
  ['শ্রী গুরু বস্ত্রালয়', 'SAREE • DHOTI'],
  ['বিশ্বাস চা ঘর', 'SINCE 1948'],
  ['ঘোষ ব্রাদার্স', 'HARDWARE & PAINTS'],
  ['নিউ বেঙ্গল ফার্মেসি', 'CHEMIST'],
  ['রেডিও হাউস', 'REPAIRS UNDERTAKEN'],
  ['দাশগুপ্ত অ্যান্ড সন্স', 'OPTICIANS'],
  ['লক্ষ্মী জুয়েলার্স', '22 CT GOLD'],
  ['মুখার্জি টেলার্স', 'SUITING SHIRTING'],
  ['পাল স্টুডিও', 'PASSPORT PHOTO 10 MIN'],
  ['ভোজন', 'BHAAT • MAACH • DAL'],
  ['রসগোল্লা মহল', 'NOLEN GUR'],
  ['বীণাপাণি মিউজিক', 'HARMONIUM • TABLA'],
  ['ইলিশ', 'FISH & RICE HOTEL'],
  ['সেন অ্যান্ড কোং', 'TEA MERCHANTS'],
  ['ছাপাখানা', 'OFFSET PRINTERS'],
  ['আলো ইলেকট্রিক', 'LIGHTS • FANS'],
  ['কফি ও আড্ডা', 'COFFEE'],
  ['জয় বাবা লোকনাথ', 'STORES'],
  ['চৌরঙ্গী টাইপ স্কুল', 'TYPING • SHORTHAND'],
  ['বিরিয়ানি', 'WITH ALOO, ALWAYS'],
  ['মডার্ন ডেকরেটর্স', 'PANDAL • LIGHT • MIKE'],
];
/** Draws 64 painted signs, 4 across and 16 down, 512 by 128 pixels each. Returns the texture. */
export function signAtlas() {
  const [c, g] = cv(2048, 2048);
  sd = 5;
  // background and lettering colours
  const P = [
    ['#b3202a', '#ffe9a8'],
    ['#0d4f8b', '#fff'],
    ['#f2b705', '#8e1b1b'],
    ['#0f6b4a', '#fff3c9'],
    ['#fff6df', '#a3172d'],
    ['#5b1a5e', '#ffd766'],
    ['#e2571e', '#fff'],
    ['#16324f', '#ffd23f'],
  ];
  for (let i = 0; i < 64; i++) {
    const x = (i % 4) * 512,
      y = (i >> 2) * 128,
      s = SIGNS[i % SIGNS.length],
      p = P[(i * 5 + (i >> 2)) % 8];
    g.fillStyle = p[0];
    g.fillRect(x, y, 512, 128);
    g.strokeStyle = p[1];
    g.lineWidth = 5;
    g.strokeRect(x + 9, y + 9, 494, 110);
    g.fillStyle = p[1];
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let z = 56;
    // shrink the letters until the name fits
    do {
      g.font = `${i % 3 ? '700' : '400'} ${z}px ${i % 3 ? '"Baloo Da 2"' : 'Galada'}`;
      z -= 3;
    } while (g.measureText(s[0]).width > 460);
    g.fillText(s[0], x + 256, y + 52);
    g.font = '600 25px "Hind Siliguri"';
    g.fillText(s[1], x + 256, y + 98);
    // dirt
    for (let k = 0; k < 14; k++) {
      g.fillStyle = `rgba(40,28,20,${R(0.16)})`;
      g.fillRect(x + R(512), y, R(2, 14), R(128));
    }
  }
  return tex(c, { clamp: 1 });
}
/** One clump of leaves with a see-through background. kind 0 also has red flowers. */
export function leafTex(kind) {
  const [c, g] = cv(256);
  sd = kind * 31 + 3;
  const cols =
    kind == 2
      ? ['#5d7d35', '#6f9142', '#48662a']
      : kind == 1
        ? ['#3f6129', '#527a33', '#35521f', '#6b8f3f']
        : ['#4a6b2b', '#5e8238', '#3b5722', '#7a9a48'];
  for (let i = 0; i < 300; i++) {
    const a = R(6.28),
      r = Math.sqrt(R()) * 104,
      x = 128 + Math.cos(a) * r,
      y = 128 + Math.sin(a) * r;
    g.save();
    g.translate(x, y);
    g.rotate(R(6.28));
    g.fillStyle = cols[R(cols.length) | 0];
    g.beginPath();
    g.ellipse(0, 0, R(8, 16), R(3, 7), 0, 0, 7);
    g.fill();
    g.fillStyle = 'rgba(255,255,220,.13)';
    g.fillRect(-9, -0.6, 18, 1.2);
    g.restore();
  }
  if (kind == 0)
    for (let i = 0; i < 34; i++) {
      const a = R(6.28),
        r = Math.sqrt(R()) * 96;
      g.fillStyle = ['#d9421f', '#e8642b'][R(2) | 0];
      g.beginPath();
      g.arc(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, R(3, 7), 0, 7);
      g.fill();
    }
  return tex(c, { clamp: 1 });
}
/** Palm frond: a stem along the middle with leaflets on both sides. */
export function frondTex() {
  const [c, g] = cv(256, 128);
  g.strokeStyle = '#7f8f45';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(0, 64);
  g.lineTo(256, 64);
  g.stroke();
  for (let i = 0; i < 60; i++) {
    const x = i * 4.3;
    g.strokeStyle = i % 3 ? '#567a34' : '#6c9040';
    g.lineWidth = 3.4;
    const L = 60 * Math.sin(Math.min(1, (i + 6) / 40) * 1.5) * (1 - (i / 60) ** 3);
    g.beginPath();
    g.moveTo(x, 64);
    g.lineTo(x + 16, 64 - L);
    g.moveTo(x, 64);
    g.lineTo(x + 16, 64 + L);
    g.stroke();
  }
  return tex(c, { clamp: 1 });
}
/** Soft round glow, white in the middle and clear at the edge. */
export function glowTex() {
  const [c, g] = cv(128);
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.25, 'rgba(255,255,255,.45)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return tex(c, { clamp: 1 });
}
