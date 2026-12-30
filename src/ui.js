// The paper map, the little round map, and the places to find.
// Main exports: $ (finds an element), PLACES, drawMap, drawOuter, mini (the round map), Map (the full-screen map).
// The first map is painted once onto a canvas (base). The rest of the city has a small overview (plan) and a
// canvas for each square kilometre (sheet), painted when it is first needed. Both maps only copy pieces of these.
//
// Short names: x, z metres in the world (z grows to the south); la, lo latitude and longitude;
//   g a canvas drawing context; S map pixels per metre; k zoom; G the Game from game.js
// A mark is { x, z, c colour, r size in pixels, pin 1 to keep it at the edge when it is far away }.
import { M, toLL, nearRoad } from './geo.js';
import { cv } from './textures.js';
/** The first element that matches a CSS selector, for example $('#money'). */
export const $ = s => document.querySelector(s);
// map pixels per metre
const S = 0.5;
// the painted map, once drawMap has run
let base;
/**
 * The places to find: [English name, Bengali name, latitude, longitude, one true sentence].
 * Add new ones at the end: saved games remember a place by its number in this list.
 */
export const PLACES = [
  [
    'Howrah Bridge',
    'হাওড়া ব্রিজ',
    22.58515,
    88.3469,
    'Opened in 1943 without a ceremony, for fear of bombers. Its steel is held together by rivets, not nuts and bolts.',
  ],
  [
    'Howrah Station',
    'হাওড়া স্টেশন',
    22.5838,
    88.3427,
    'The eastern end of the Grand Trunk line. The red brick building by Halsey Ricardo dates from 1905.',
  ],
  [
    'Kumortuli',
    'কুমোরটুলি',
    22.5996,
    88.3613,
    'The potters’ quarter. Nearly every goddess in the city begins here as straw, bamboo and river clay.',
  ],
  [
    'College Square',
    'কলেজ স্কোয়ার',
    22.5745,
    88.3648,
    'A tank, a swimming club, and one of the oldest crowds of Puja week.',
  ],
  [
    'Coffee House',
    'কফি হাউস',
    22.5762,
    88.3637,
    'Albert Hall until 1942. Arguments here have outlasted several governments.',
  ],
  [
    'Nakhoda Mosque',
    'নাখোদা মসজিদ',
    22.5764,
    88.356,
    'Built in red sandstone in 1926 after Akbar’s tomb at Sikandra.',
  ],
  [
    'General Post Office',
    'জিপিও',
    22.5727,
    88.3478,
    'Finished in 1868, where part of the old Fort William once stood.',
  ],
  ['Eden Gardens', 'ইডেন গার্ডেন্স', 22.5646, 88.3433, 'Cricket has been played here since 1864.'],
  [
    'Shaheed Minar',
    'শহীদ মিনার',
    22.5628,
    88.3492,
    '48 metres tall, with an Egyptian foot, a Syrian shaft and a Turkish cap.',
  ],
  ['New Market', 'নিউ মার্কেট', 22.5606, 88.35265, 'Opened in 1874. The clock tower came from Huddersfield.'],
  [
    'Princep Ghat',
    'প্রিন্সেপ ঘাট',
    22.5565,
    88.3312,
    'A Palladian porch for James Prinsep, who learned to read Ashoka’s script.',
  ],
  [
    'Victoria Memorial',
    'ভিক্টোরিয়া মেমোরিয়াল',
    22.5448,
    88.3426,
    'White Makrana marble, the same stone as the Taj Mahal. Finished in 1921.',
  ],
  [
    'Biswa Bangla Gate',
    'বিশ্ব বাংলা গেট',
    22.5786,
    88.4716,
    'Two steel arches 55 metres high over Biswa Bangla Sarani, with a glass gallery hanging 25 metres up.',
  ],
  [
    'Eco Park',
    'ইকো পার্ক',
    22.6045,
    88.4699,
    'A lake and 480 acres of gardens beside Biswa Bangla Sarani, laid out with the new town.',
  ],
];
/** Adds the line through the points q, a flat list of x, z, to the path t. */
const along = (t, q) => {
  for (let i = 0; i < q.length; i += 2) i ? t.lineTo(q[i], q[i + 1]) : t.moveTo(q[i], q[i + 1]);
};
/** The points of the road r as a flat list of x, z. */
const pts = r => r.nd.flatMap(n => [M.nodes[n * 2], M.nodes[n * 2 + 1]]);
/**
 * Paints streets, parks, water and buildings between x0, z0 and x1, z1 on a new canvas, s pixels per metre.
 * W says what to paint: { green, pitch, water, bl, roads, tram }.
 */
function paint(W, x0, z0, x1, z1, s) {
  const w = Math.round((x1 - x0) * s),
    h = Math.round((z1 - z0) * s),
    [c, g] = cv(w, h);
  g.fillStyle = '#efe9dc';
  g.fillRect(0, 0, w, h);
  // from here on everything is in metres
  g.setTransform(s, 0, 0, s, -x0 * s, -z0 * s);
  // ---- parks, playing fields and water. evenodd leaves holes open
  const poly = (p, f) => {
    const t = new Path2D();
    for (const r of p) {
      along(t, r);
      t.closePath();
    }
    g.fillStyle = f;
    g.fill(t, 'evenodd');
  };
  W.green.forEach(p => poly(p, '#c5dfae'));
  W.pitch.forEach(p => poly(p, '#b1d59a'));
  W.water.forEach(p => poly(p, '#9cc9dc'));
  // ---- buildings, filled in groups of 150 to keep each path small
  g.fillStyle = '#ddd4c3';
  for (let i = 0; i < W.bl.length; i += 150) {
    const t = new Path2D();
    for (const b of W.bl.slice(i, i + 150)) {
      along(t, b.p);
      t.closePath();
    }
    g.fill(t);
  }
  g.lineCap = g.lineJoin = 'round';
  // ---- streets, sorted by class: first a wide dark line, then a narrower light one on top
  const by = [0, 1, 2, 3, 4, 5].map(() => []),
    nr = [0, 0, 0, 0, 0, 0];
  // the flyovers are few, so every map gets them all
  for (const r of [...W.roads, ...M.fly]) {
    if (nr[r.c]++ % 60 == 0) by[r.c].push(new Path2D());
    along(by[r.c].at(-1), pts(r));
  }
  // L(class, width in pixels, colour) draws lines
  const L = (i, w, f) => {
    g.lineWidth = w / s;
    g.strokeStyle = f;
    for (const q of by[i]) g.stroke(q);
  };
  // thinner on the overview
  const k = s < 0.3 ? 0.42 : 1,
    wd = [8, 6.5, 5, 3, 2, 1.6];
  if (k == 1) for (let i = 5; i >= 0; i--) L(i, wd[i] + 1.6, i < 2 ? '#c08a3a' : '#bfb5a3');
  for (let i = 5; i >= 0; i--)
    L(i, wd[i] * k, i == 0 ? '#f7c968' : i == 1 ? '#fbdf98' : k < 1 ? '#cbbfa8' : '#fff');
  // ---- tram lines, dashed
  g.setLineDash([4 / s, 3 / s]);
  g.lineWidth = 1.3 / s;
  g.strokeStyle = '#2467a8';
  const t = new Path2D();
  W.tram.forEach(q => along(t, q));
  g.stroke(t);
  g.setLineDash([]);
  return c;
}
/**
 * Finds room for street names: on the longest straight piece, big roads first.
 * Returns [x, z, angle, name, size in pixels] for each.
 */
function names(roads) {
  const [, g] = cv(4),
    used = new globalThis.Map(),
    out = [],
    // names already placed, sorted into squares of 340 m
    ck = v => Math.floor(v / 340);
  for (const r of roads.filter(r => r.c < 4 && r.n).sort((a, b) => a.c - b.c || b.nd.length - a.nd.length)) {
    const p = pts(r);
    let l = 0,
      i = 0;
    for (let k = 2; k < p.length; k += 2) {
      const d = Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]);
      if (d > l) {
        l = d;
        i = k;
      }
    }
    const f = r.c < 2 ? 10 : 8,
      ax = p[i - 2],
      az = p[i - 1];
    g.font = `600 ${f}px "Hind Siliguri"`;
    // skip a name that does not fit, or that is too close to another one
    if (l * S < g.measureText(r.n).width * 0.75) continue;
    let ok = true;
    for (let a = -1; a < 2 && ok; a++)
      for (let b = -1; b < 2 && ok; b++)
        for (const u of used.get(`${ck(ax) + a},${ck(az) + b}`) || [])
          if (Math.hypot(u[0] - ax, u[1] - az) < (u[2] == r.n ? 340 : 84)) ok = false;
    if (!ok) continue;
    const k = `${ck(ax)},${ck(az)}`;
    (used.get(k) || used.set(k, []).get(k)).push([ax, az, r.n]);
    let an = Math.atan2(p[i + 1] - az, p[i] - ax);
    // never upside down
    if (Math.abs(an) > Math.PI / 2) an += Math.PI;
    out.push([(ax + p[i]) / 2, (az + p[i + 1]) / 2, an, r.n, f]);
  }
  return out;
}
/** Writes the names l from names() on the canvas c, whose top left corner is x0, z0. */
function write(c, l, x0, z0) {
  const g = c.getContext('2d');
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 2.6;
  g.strokeStyle = 'rgba(255,255,255,.9)';
  g.fillStyle = '#5a4a35';
  for (const [x, z, an, n, f] of l) {
    const X = (x - x0) * S,
      Z = (z - z0) * S;
    if (X < -150 || Z < -150 || X > c.width + 150 || Z > c.height + 150) continue;
    g.setTransform(Math.cos(an), Math.sin(an), -Math.sin(an), Math.cos(an), X, Z);
    g.font = `600 ${f}px "Hind Siliguri"`;
    g.strokeText(n, 0, 0);
    g.fillText(n, 0, 0);
  }
  return c;
}
/** Paints the first map onto a canvas. Needs loadMap to have finished. Returns the canvas. */
export function drawMap() {
  const [x0, z0, x1, z1] = M.b;
  base = paint(M, x0, z0, x1, z1, S);
  return write(base, names(M.roads), x0, z0);
}
// The rest of the city, once drawOuter has run. plan: a small canvas with all of it, PS pixels per metre.
// tags: street names. paths: one Path2D for each metro line. sheets: painted tiles, the newest last.
let plan, tags, paths;
const PS = 0.125,
  sheets = new globalThis.Map();
/** Paints the overview of the whole city. W is what loadOuter returned. */
export function drawOuter(W) {
  const [x0, z0, x1, z1] = M.zone;
  plan = paint({ ...W, bl: [], roads: M.roads.filter(r => r.c < 4), tram: [] }, x0, z0, x1, z1, PS);
  tags = names(M.roads.filter(r => r.nd.some(n => n * 2 >= M.n0)));
  // the green and water of each tile, found by their outlines
  for (const t of M.tiles) {
    const b = [t.i, t.j, t.i + 1, t.j + 1].map(v => v * M.tileSize),
      hit = p => {
        let x0 = 1e9,
          z0 = 1e9,
          x1 = -1e9,
          z1 = -1e9;
        for (let i = 0; i < p[0].length; i += 2) {
          x0 = Math.min(x0, p[0][i]);
          x1 = Math.max(x1, p[0][i]);
          z0 = Math.min(z0, p[0][i + 1]);
          z1 = Math.max(z1, p[0][i + 1]);
        }
        return x0 < b[2] && x1 > b[0] && z0 < b[3] && z1 > b[1];
      };
    t.draw = { green: W.green.filter(hit), pitch: W.pitch.filter(hit), water: W.water.filter(hit) };
  }
  paths = M.metro.map(l => {
    const p = new Path2D();
    along(p, l.xz);
    return p;
  });
}
/** The painted canvas of tile t. Paints it if need be, but not if can is false: then you may get nothing. */
function sheet(t, can) {
  const k = t.i + ',' + t.j,
    o = sheets.get(k);
  if (o && o.n == t.bl.length) {
    // used just now, so it goes to the end of the queue
    sheets.delete(k);
    sheets.set(k, o);
    return o.c;
  }
  if (!can) return o?.c;
  const T = M.tileSize,
    x = t.i * T,
    z = t.j * T,
    c = paint({ ...t.draw, bl: t.bl, roads: t.near, tram: [] }, x, z, x + T, z + T, S);
  write(c, tags, x, z);
  sheets.delete(k);
  sheets.set(k, { c, n: t.bl.length });
  if (sheets.size > 48) sheets.delete(sheets.keys().next().value);
  return c;
}
/**
 * Draws the painted city with the middle of the canvas at x, z. The drawing context must already be moved there.
 * k: zoom. w, h: how many pixels to each side are needed. Returns true if something is still to be painted.
 */
function city(g, x, z, k, w, h) {
  const X = v => (v - x) * S * k,
    Z = v => (v - z) * S * k;
  let left = false;
  if (plan) {
    const f = (S * k) / PS;
    g.drawImage(plan, X(M.zone[0]), Z(M.zone[1]), plan.width * f, plan.height * f);
    if (k > 0.45) {
      const T = M.tileSize;
      let n = 0;
      for (const t of M.tiles) {
        const a = X(t.i * T),
          b = Z(t.j * T),
          d = T * S * k;
        if (a > w || b > h || a + d < -w || b + d < -h) continue;
        const had = sheets.get(t.i + ',' + t.j)?.n == t.bl.length,
          c = sheet(t, n < 1);
        // one new tile for each drawing, so that dragging stays smooth
        if (!had) n++ < 1 || (left = true);
        // half a pixel more, or thin gaps show
        if (c) g.drawImage(c, a, b, d + 0.5, d + 0.5);
      }
    }
  }
  // only the piece that shows, or big canvases get slow
  const s = S * k,
    a = Math.max(0, (x - w / s - M.b[0]) * S),
    b = Math.max(0, (z - h / s - M.b[1]) * S),
    c = Math.min(base.width, (x + w / s - M.b[0]) * S),
    d = Math.min(base.height, (z + h / s - M.b[1]) * S);
  if (c > a && d > b)
    g.drawImage(base, a, b, c - a, d - b, X(M.b[0] + a / S), Z(M.b[1] + b / S), (c - a) * k, (d - b) * k);
  return left;
}
/** Draws metro lines and stations over city(). r: size of a station in pixels. */
function metro(g, x, z, k, r) {
  if (!paths) return;
  const s = S * k;
  g.save();
  g.scale(s, s);
  g.translate(-x, -z);
  g.lineJoin = 'round';
  M.metro.forEach((l, i) => {
    g.strokeStyle = '#fff';
    g.lineWidth = (r * 1.5) / s;
    g.stroke(paths[i]);
    g.strokeStyle = l.col;
    g.lineWidth = r / s;
    // not open yet: dashed
    if (!l.open) g.setLineDash([(r * 2) / s, (r * 1.6) / s]);
    g.stroke(paths[i]);
    g.setLineDash([]);
  });
  for (const l of M.metro)
    for (const q of l.st) {
      g.beginPath();
      g.arc(q.x, q.z, (r * 1.05) / s, 0, 7);
      g.fillStyle = '#fff';
      g.fill();
      g.strokeStyle = l.open ? l.col : '#8a8378';
      g.lineWidth = (r * 0.6) / s;
      g.stroke();
    }
  g.restore();
}
/**
 * Draws the little round map.
 * g: its drawing context. x, z: the middle. yaw: turns the map, in radians.
 * o: { route list of [x, z], marks, head which way the arrow points, in radians }
 */
export function mini(g, x, z, yaw, o) {
  // R: radius in pixels, sc: zoom
  const R = 110,
    sc = 1.05;
  g.save();
  g.clearRect(0, 0, R * 2, R * 2);
  g.beginPath();
  g.arc(R, R, R - 9, 0, 7);
  g.clip();
  g.fillStyle = '#efe9dc';
  g.fillRect(0, 0, R * 2, R * 2);
  g.translate(R, R);
  g.rotate(yaw);
  g.scale(sc, sc);
  city(g, x, z, 1, R * 1.45, R * 1.45);
  metro(g, x, z, 1, 4);
  if (o.route?.length) {
    g.strokeStyle = '#c2185b';
    g.lineWidth = 4.2;
    g.lineJoin = 'round';
    g.beginPath();
    o.route.forEach((p, i) => {
      const a = (p[0] - x) * S,
        b = (p[1] - z) * S;
      i ? g.lineTo(a, b) : g.moveTo(a, b);
    });
    g.stroke();
  }
  // ---- marks. Pinned ones slide along the rim when they are too far away
  for (const m of o.marks || []) {
    let a = (m.x - x) * S,
      b = (m.z - z) * S;
    const d = Math.hypot(a, b),
      mx = (R - 20) / sc;
    if (d > mx) {
      if (!m.pin) continue;
      a *= mx / d;
      b *= mx / d;
    }
    g.fillStyle = m.c;
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(a, b, m.r || 5, 0, 7);
    g.fill();
    g.stroke();
  }
  g.restore();
  // ---- you
  g.save();
  g.translate(R, R);
  g.rotate(o.head ?? 0);
  g.fillStyle = '#1d3f8f';
  g.strokeStyle = '#fff';
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(0, -11);
  g.lineTo(8, 9);
  g.lineTo(0, 5);
  g.lineTo(-8, 9);
  g.closePath();
  g.stroke();
  g.fill();
  g.restore();
  // ---- the rim, dotted like alpona, and the N for north
  g.save();
  g.translate(R, R);
  g.lineWidth = 9;
  g.strokeStyle = '#8f1328';
  g.beginPath();
  g.arc(0, 0, R - 6, 0, 7);
  g.stroke();
  for (let i = 0; i < 36; i++) {
    g.save();
    g.rotate((i * Math.PI) / 18);
    g.fillStyle = i % 2 ? '#fff4df' : '#f2b410';
    g.beginPath();
    g.ellipse(0, -R + 6, 2.1, 3.4, 0, 0, 7);
    g.fill();
    g.restore();
  }
  g.rotate(yaw);
  g.fillStyle = '#8f1328';
  g.beginPath();
  g.arc(0, -R + 15, 8, 0, 7);
  g.fill();
  g.fillStyle = '#fff';
  g.font = '700 11px "Hind Siliguri"';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.translate(0, -R + 15);
  g.rotate(-yaw);
  g.fillText('N', 0, 1);
  g.restore();
}
/** A link to a spot in Google Maps. */
export const gmaps = (la, lo) =>
  `https://www.google.com/maps/search/?api=1&query=${la.toFixed(6)}%2C${lo.toFixed(6)}`;
/** A link to Google Street View at a spot. h: which way to look, in degrees from north. */
export const gview = (la, lo, h = 0) =>
  `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${la.toFixed(6)}%2C${lo.toFixed(6)}&heading=${Math.round(((h % 360) + 360) % 360)}`;
/**
 * The full-screen paper map. It shares its name with the built-in Map, so game.js imports it as PaperMap
 * and this file writes globalThis.Map for the built-in one.
 * x, z: the middle of the view in metres. k: zoom. sel: the spot that was tapped.
 */
export class Map {
  /** Sets up dragging, pinching, the wheel and tapping. G is the Game. */
  constructor(G) {
    this.G = G;
    this.c = $('#mapc');
    this.g = this.c.getContext('2d');
    this.k = 1;
    this.x = 0;
    this.z = 0;
    const c = this.c;
    // d: last pointer position. moved: how far it went, to tell a tap from a drag. pts: fingers down
    let d = null,
      moved = 0;
    const pts = new globalThis.Map();
    c.addEventListener('pointerdown', e => {
      c.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      d = [e.clientX, e.clientY];
      moved = 0;
    });
    c.addEventListener('pointermove', e => {
      if (!d || !pts.has(e.pointerId)) return;
      // two fingers: zoom by how much further apart they are
      if (pts.size == 2) {
        const o = [...pts.entries()].find(p => p[0] != e.pointerId)[1],
          p = pts.get(e.pointerId),
          a = Math.hypot(p[0] - o[0], p[1] - o[1]),
          b = Math.hypot(e.clientX - o[0], e.clientY - o[1]);
        this.k = this.zoom((this.k * b) / a);
        moved = 9;
      } else {
        const r = devicePixelRatio;
        this.x -= ((e.clientX - d[0]) * r) / this.k / S;
        this.z -= ((e.clientY - d[1]) * r) / this.k / S;
        moved += Math.abs(e.clientX - d[0]) + Math.abs(e.clientY - d[1]);
      }
      d = [e.clientX, e.clientY];
      pts.set(e.pointerId, d);
      this.draw();
    });
    const up = e => {
      pts.delete(e.pointerId);
      if (d && moved < 6) this.click(e);
      d = null;
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', e => {
      pts.delete(e.pointerId);
      d = null;
    });
    c.addEventListener(
      'wheel',
      e => {
        e.preventDefault();
        // keep the spot under the mouse where it is
        const [a, b] = this.un(e),
          k = Math.exp(-e.deltaY * 0.0014);
        this.k = this.zoom(this.k * k);
        const [p, q] = this.un(e);
        this.x += a - p;
        this.z += b - q;
        this.draw();
      },
      { passive: false },
    );
  }
  /** Keeps the zoom k between the whole city and single houses. */
  zoom(k) {
    const w = Math.min(this.c.width / (M.zone[2] - M.zone[0]), this.c.height / (M.zone[3] - M.zone[1])) / S;
    return Math.max(Math.min(0.3, w * 0.9), Math.min(6, k));
  }
  /** The spot on the map under a mouse or touch event, as [x, z] in metres. */
  un(e) {
    const r = this.c.getBoundingClientRect(),
      q = this.c.width / r.width;
    return [
      ((e.clientX - r.left) * q - this.c.width / 2) / this.k / S + this.x,
      ((e.clientY - r.top) * q - this.c.height / 2) / this.k / S + this.z,
    ];
  }
  /** Shows the map with you in the middle. */
  open() {
    const p = this.G.me();
    this.x = p.x;
    this.z = p.z;
    this.k = 1.5 * devicePixelRatio;
    $('#map').hidden = false;
    this.size();
    this.info(null);
  }
  /** Fits the canvas to the window. */
  size() {
    const r = this.c.getBoundingClientRect();
    this.c.width = r.width * devicePixelRatio;
    this.c.height = r.height * devicePixelRatio;
    this.draw();
  }
  /** A tap: picks a famous place within 22 pixels, or else the street there. */
  click(e) {
    const [x, z] = this.un(e);
    let best = null,
      bd = (22 * devicePixelRatio) / this.k / S;
    for (const p of this.G.places) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    for (const l of M.metro || [])
      for (const q of l.st) {
        const d = Math.hypot(q.x - x, q.z - z);
        if (d < bd) {
          bd = d;
          // several lines may stop here
          const all = M.metro.filter(o =>
            o.st.some(e => e.n == q.n && Math.hypot(e.x - q.x, e.z - q.z) < 450),
          );
          best = {
            x: q.x,
            z: q.z,
            t: q.n + ' metro station',
            b: q.bn,
            f: l.open
              ? all
                  .filter(o => o.open)
                  .map(o => o.n)
                  .join(' and ') + '. Look for the blue M signs in the street.'
              : l.n + '. This part is not open yet.',
            any: 1,
          };
        }
      }
    const r = nearRoad(x, z, 5);
    this.info(best || { x, z, t: r?.r.n || 'An unnamed lane', f: '', any: 1 });
  }
  /**
   * Fills the panel beside the map. p is a place, or { x, z, t title, f text, any 1 }; null shows the intro.
   */
  info(p) {
    this.sel = p;
    const b = $('#mapinfo');
    if (!p) {
      b.innerHTML =
        '<h3>Kolkata</h3><p>Real streets and buildings from OpenStreetMap. Tap anywhere to set a route, or to see the same spot in Google Maps.</p>';
      this.draw();
      return;
    }
    const [la, lo] = toLL(p.x, p.z);
    b.innerHTML = '';
    // el(tag, text, class) adds an element
    const el = (t, x, c) => {
      const e = document.createElement(t);
      e.textContent = x;
      if (c) e.className = c;
      b.append(e);
      return e;
    };
    el('h3', p.t);
    if (p.b) el('p', p.b, 'bn');
    if (p.f) el('p', p.f);
    const row = document.createElement('div');
    row.className = 'row';
    b.append(row);
    const bt = document.createElement('button');
    bt.textContent = 'Route here';
    bt.onclick = () => {
      this.G.setPin(p.x, p.z);
      this.G.closeMap();
    };
    row.append(bt);
    // when no job or fare is on, you may jump to places you have found or to any ordinary spot
    if (p.seen || (p.any && this.G.free())) {
      const f = document.createElement('button');
      f.textContent = 'Go there now';
      f.onclick = () => {
        this.G.closeMap();
        this.G.travel(p.x, p.z);
      };
      if (this.G.free()) row.append(f);
    }
    for (const [t, u] of [
      ['Google Maps', gmaps(la, lo)],
      ['Street View', gview(la, lo)],
    ]) {
      const a = document.createElement('a');
      a.textContent = t;
      a.href = u;
      a.target = '_blank';
      a.rel = 'noopener';
      row.append(a);
    }
    this.draw();
  }
  /** Draws the map as it is now: city, route, places, marks and you. */
  draw() {
    const { g, c, k } = this,
      w = c.width,
      h = c.height,
      D = devicePixelRatio;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#e4dccb';
    g.fillRect(0, 0, w, h);
    // P turns metres into canvas pixels
    const P = (x, z) => [(x - this.x) * S * k + w / 2, (z - this.z) * S * k + h / 2];
    g.imageSmoothingQuality = 'high';
    g.save();
    g.translate(w / 2, h / 2);
    const more = city(g, this.x, this.z, k, w / 2, h / 2);
    metro(g, this.x, this.z, k, (k > 0.5 * D ? 6 : 4) * D);
    g.restore();
    // some tiles are not painted yet: go on in the next frame
    if (more && !this.wait)
      this.wait = requestAnimationFrame(() => {
        this.wait = 0;
        if (this.G.mapOpen) this.draw();
      });
    const rt = this.G.route;
    if (rt?.length) {
      g.strokeStyle = '#c2185b';
      g.lineWidth = 5 * D;
      g.lineJoin = 'round';
      g.beginPath();
      rt.forEach((p, i) => {
        const q = P(...p);
        i ? g.lineTo(...q) : g.moveTo(...q);
      });
      g.stroke();
    }
    g.textAlign = 'center';
    if (k > 0.42 * D)
      for (const l of M.metro || [])
        for (const q of l.st) {
          const [x, y] = P(q.x, q.z);
          if (x < -99 || y < -99 || x > w + 99 || y > h + 99) continue;
          g.font = `600 ${11 * D}px "Hind Siliguri"`;
          g.lineWidth = 3.5 * D;
          g.strokeStyle = '#fff';
          g.fillStyle = l.open ? l.col : '#6e675c';
          g.strokeText(q.n, x, y + 19 * D);
          g.fillText(q.n, x, y + 19 * D);
        }
    for (const p of this.G.places) {
      const [x, y] = P(p.x, p.z);
      g.fillStyle = p.seen ? '#8f1328' : '#7a6c57';
      g.strokeStyle = '#fff';
      g.lineWidth = 2.5 * D;
      g.beginPath();
      g.arc(x, y, 7 * D, 0, 7);
      g.fill();
      g.stroke();
      if (k > 0.7 * D) {
        g.font = `700 ${13 * D}px "Hind Siliguri"`;
        g.lineWidth = 4 * D;
        g.strokeText(p.t, x, y - 13 * D);
        g.fillText(p.t, x, y - 13 * D);
      }
    }
    for (const m of this.G.marks()) {
      const [x, y] = P(m.x, m.z);
      g.fillStyle = m.c;
      g.strokeStyle = '#fff';
      g.lineWidth = 3 * D;
      g.beginPath();
      g.arc(x, y, 9 * D, 0, 7);
      g.fill();
      g.stroke();
    }
    if (this.sel) {
      const [x, y] = P(this.sel.x, this.sel.z);
      g.strokeStyle = '#c2185b';
      g.lineWidth = 3 * D;
      g.beginPath();
      g.arc(x, y, 13 * D, 0, 7);
      g.stroke();
    }
    const m = this.G.me(),
      [x, y] = P(m.x, m.z);
    g.save();
    g.translate(x, y);
    g.rotate(this.G.heading());
    g.scale(D, D);
    g.fillStyle = '#1d3f8f';
    g.strokeStyle = '#fff';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, -14);
    g.lineTo(10, 11);
    g.lineTo(0, 6);
    g.lineTo(-10, 11);
    g.closePath();
    g.stroke();
    g.fill();
    g.restore();
  }
}
