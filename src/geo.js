// The map. Loads city.json (made from OpenStreetMap by tools/build-data.mjs) and answers questions
// about it: which road is near, what is solid, how to get from A to B.
// Main exports: M (the loaded map), loadMap, loadOuter (the rest of the city), addBuildings, nearRoad, onRoad, collide, ray, route, fromLL, toLL,
// and for the flyovers deckY (the height of the road under a point) and overDeck.
//
// Directions: x grows to the east, z grows to the SOUTH, y is up. Everything here is in metres.
// city.json stores decimetres, so loadMap divides by 10.
// Short names:
//   M.b     map edges [x0, z0, x1, z1]        M.o    [lat0, lon0, metres per degree lon, per degree lat]
//   M.bl    buildings { f floors, s style, n name index, p outline, c centre, r radius, h height }
//   M.roads { c class, w width, n name, o one-way (1, -1 or 0), b on Howrah Bridge, nd node numbers }
//   class   0 main road, 1 secondary, 2 tertiary, 3 small street, 4 lane or footway, 5 service road
//   M.nodes street corners as x, z, x, z ...  M.adj  for each node, the edges you may drive out along
//   edge    { a from node, b to node, r road, l length, blk 1 if something solid stands in it }
//   M.rg, M.wg, M.bg  grids for finding roads, walls and buildings quickly
//   M.tiles the 1 km squares of the outer city { i, j, x, z middle, n buildings, roads, green }, see src/outer.js
//   M.zone  edges of the whole city once loadOuter has run, M.metro its metro lines, M.par parapets of bridges
//   ring    a closed outline as a flat list: x, z, x, z ...
// Heights: streets are at 0. A flyover is a road with e set, whose nodes have a height in M.ny. Such roads are in
//   M.fly and M.adj, so routes and traffic use them, but not in M.roads or M.rg: nearRoad and onRoad see the street only.
//   M.fg    grid of the deck pieces { ax, az, bx, bz, ya, yb heights, ka, kb rise at each end, a, b nodes, r road, l length }
//   M.decks, M.decks2  what landmarks.js draws: [{ r road, p: [{ x, z, y, id node }] }], for the first map and the rest
//   wall    { ax, az, bx, bz } and perhaps lo, hi: it is solid only for things above lo and below hi metres
/** The loaded map. Empty until loadMap has finished. See the list at the top of this file. */
export const M = {};
/**
 * Undoes the packing in city.json, where each point is stored as the step from the one before.
 * Changes the array and returns it.
 */
const undl = a => {
  for (let i = 2; i < a.length; i++) a[i] += a[i - 2];
  return a;
};
/** A repeatable "random" number from 0 to 1. The same a and b always give the same answer. */
export const hash = (a, b = 0) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
/** One number for a point, to the nearest 10 cm. Points that the map files give the same place get the same key. */
const nkey = (x, z) => (Math.round(x * 10) + 300000) * 600000 + Math.round(z * 10) + 300000;
/** Adds street corners to the map. xz is a flat list x, z, x, z ... Returns the number of the first new one. */
function grow(xz) {
  const id = M.nodes.length / 2,
    N = new Float32Array(M.nodes.length + xz.length);
  N.set(M.nodes);
  N.set(xz, M.nodes.length);
  M.nodes = N;
  const deg = new Uint8Array(N.length / 2),
    ny = new Float32Array(N.length / 2);
  deg.set(M.deg);
  ny.set(M.ny);
  M.deg = deg;
  M.ny = ny;
  for (let i = xz.length / 2; i--;) M.adj.push([]);
  M.back = null;
  return id;
}
/** Is the point x, z inside the ring r? */
export const inside = (x, z, r) => {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
    if (r[i + 1] > z != r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i])
      c = !c;
  return c;
};
/** Sorts things into square cells, so a search only looks at the cells nearby. */
class Grid {
  /** s is the cell size in metres. */
  constructor(s) {
    this.s = s;
    this.m = new Map();
  }
  /** One number that stands for the cell in column i, row j. */
  k(i, j) {
    return (i + 2000) * 5000 + j + 2000;
  }
  /** Files v under every cell touched by the box from x0, z0 to x1, z1. */
  add(x0, z0, x1, z1, v) {
    const s = this.s;
    for (let i = Math.floor(Math.min(x0, x1) / s); i <= Math.floor(Math.max(x0, x1) / s); i++)
      for (let j = Math.floor(Math.min(z0, z1) / s); j <= Math.floor(Math.max(z0, z1) / s); j++) {
        const k = this.k(i, j);
        const a = this.m.get(k);
        a ? a.push(v) : this.m.set(k, [v]);
      }
  }
  /**
   * Everything filed in the cells within r metres of x, z. The list is reused if you pass out, and can
   * hold the same thing twice. It is a rough answer: check the real distance yourself.
   */
  near(x, z, r, out = []) {
    const s = this.s;
    out.length = 0;
    for (let i = Math.floor((x - r) / s); i <= Math.floor((x + r) / s); i++)
      for (let j = Math.floor((z - r) / s); j <= Math.floor((z + r) / s); j++) {
        const a = this.m.get(this.k(i, j));
        if (a) for (const v of a) out.push(v);
      }
    return out;
  }
}
/**
 * Howrah Bridge: a and b are its two ends [x, z], w its width in metres.
 * The block below adds len (metres), d (direction from a to b) and c (the middle).
 */
export const BR = { a: [-177, -2204], b: [-653, -2330], w: 24 };
{
  const dx = BR.b[0] - BR.a[0],
    dz = BR.b[1] - BR.a[1];
  BR.len = Math.hypot(dx, dz);
  BR.d = [dx / BR.len, dz / BR.len];
  BR.c = [(BR.a[0] + BR.b[0]) / 2, (BR.a[1] + BR.b[1]) / 2];
}
/** Is x, z on Howrah Bridge? Allows 60 m past each end, and m extra metres at each side. */
export const onBridge = (x, z, m = 0) => {
  const px = x - BR.a[0],
    pz = z - BR.a[1],
    // s runs along the bridge, t across it
    s = px * BR.d[0] + pz * BR.d[1],
    t = px * -BR.d[1] + pz * BR.d[0];
  return s > -60 && s < BR.len + 60 && Math.abs(t) < BR.w / 2 + m;
};
/**
 * Fetches city.json, unpacks it into M and builds the search grids.
 * Returns M. Must finish before anything else here is used.
 */
export async function loadMap(url = 'city.json') {
  const c = await (await fetch(url)).json();
  const n = undl(c.nodes);
  M.nodes = new Float32Array(n.length);
  for (let i = 0; i < n.length; i++) M.nodes[i] = n[i] / 10;
  M.b = c.b;
  M.zone = c.b;
  M.hist = c.hist && Object.fromEntries(Object.entries(c.hist).map(([k, a]) => [k, a.map(v => v / 10)]));
  M.o = c.o;
  M.names = c.names;
  // dm: decimetres to metres
  const dm = r => Float32Array.from(r, v => v / 10);
  const polys = a => a.map(p => p.map(dm));
  M.land = polys(c.land);
  M.water = polys(c.water);
  M.green = polys(c.green);
  M.pitch = polys(c.pitch);
  M.tram = c.tram.map(dm);
  M.rail = c.rail.map(dm);
  M.elev = c.elev.map(e => ({ w: e[0], n: e[1], p: dm(e.slice(2)) }));
  M.places = c.places.map(p => ({ x: p[0] / 10, z: p[1] / 10, k: p[2], n: p[3] }));
  // ---- buildings and roads
  M.bl = c.bl.map((b, i) => ({ f: b[0], s: b[1], n: b[2], p: dm(undl(b.slice(3))), i }));
  M.roads = c.roads.map((r, i) => ({
    i,
    c: r[0],
    w: r[4] ? 21 : r[1] / 10,
    n: M.names[r[2]],
    o: r[3],
    b: r[4],
    nd: r.slice(5),
  }));
  // ---- street graph: M.adj holds one edge for each direction you may drive
  const N = n.length / 2;
  M.adj = Array.from({ length: N }, () => []);
  M.deg = new Uint8Array(N);
  // nc: corners in the file. ny: height of each corner. nk: corner at a place, see nkey
  M.nc = N;
  M.ny = new Float32Array(N);
  M.nk = new Map();
  for (let i = N; i--;) M.nk.set(nkey(M.nodes[i * 2], M.nodes[i * 2 + 1]), i);
  M.rg = new Grid(30);
  M.fg = new Grid(30);
  M.fly = [];
  M.fk = new Map();
  M.fend = new Map();
  for (const r of M.roads) addRoad(r);
  M.decks = addFlyovers(M.elev);
  M.bl = M.bl.filter(b => !inDeck(b.p, b.f * 3.3 + 0.9));
  // ---- walls: every solid line that people, cars and the camera stop at
  M.wg = new Grid(16);
  M.bg = new Grid(40);
  /** Adds a solid line from ax, az to bx, bz. Landmarks use it too, as M.wall. */
  const wall = (ax, az, bx, bz) => {
    const w = { ax, az, bx, bz },
      // a kiosk or a pillar under a flyover does not reach up to its deck
      s = M.fg.m.size && deckAt((ax + bx) / 2, (az + bz) / 2, 99);
    if (s && s.y >= FOOT) w.hi = s.y - 1.2;
    M.wg.add(ax, az, bx, bz, w);
    return w;
  };
  M.wall = wall;
  M.bl.forEach(addWalls);
  // river banks and ponds, in short pieces so that the bridge can be left open
  for (const w of M.water)
    for (const r of w)
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        if (cutEdge(r[i], r[i + 1], r[j], r[j + 1])) continue;
        const l = Math.hypot(r[i] - r[j], r[i + 1] - r[j + 1]),
          n = Math.ceil(l / 12);
        for (let k = 0; k < n; k++) {
          const ax = r[j] + ((r[i] - r[j]) * k) / n,
            az = r[j + 1] + ((r[i + 1] - r[j + 1]) * k) / n,
            bx = r[j] + ((r[i] - r[j]) * (k + 1)) / n,
            bz = r[j + 1] + ((r[i + 1] - r[j + 1]) * (k + 1)) / n;
          if (!onBridge((ax + bx) / 2, (az + bz) / 2, 1))
            Object.assign(wall(ax, az, bx, bz), { wet: 1, hi: WET });
        }
      }
  // the two sides of the bridge
  {
    const o = BR.w / 2,
      px = -BR.d[1] * o,
      pz = BR.d[0] * o;
    for (const s of [-1, 1]) wall(BR.a[0] + px * s, BR.a[1] + pz * s, BR.b[0] + px * s, BR.b[1] + pz * s);
  }
  // the edge of the map
  const [x0, z0, x1, z1] = M.b;
  for (const w of [wall(x0, z0, x1, z0), wall(x1, z0, x1, z1), wall(x1, z1, x0, z1), wall(x0, z1, x0, z0)])
    w.edge = 1;
  return M;
}
/** Water is cut off 40 m outside the first map. Is this side of an outline such a cut? Then it is no bank. */
export const cutEdge = (ax, az, bx, bz) => {
  const [x0, z0, x1, z1] = M.b,
    on = (a, b, v) => Math.abs(a - v) < 1.2 && Math.abs(b - v) < 1.2;
  return on(ax, bx, x0 - 40) || on(ax, bx, x1 + 40) || on(az, bz, z0 - 40) || on(az, bz, z1 + 40);
};
/** Puts road r into the street graph and the road grid. */
function addRoad(r) {
  for (let i = 1; i < r.nd.length; i++) {
    const a = r.nd[i - 1],
      b = r.nd[i],
      ax = M.nodes[a * 2],
      az = M.nodes[a * 2 + 1],
      bx = M.nodes[b * 2],
      bz = M.nodes[b * 2 + 1],
      l = Math.hypot(bx - ax, bz - az);
    // skip segments too short to have a direction
    if (l < 0.05) continue;
    if (r.o >= 0) M.adj[a].push({ a, b, r, l });
    if (r.o <= 0) M.adj[b].push({ a: b, b: a, r, l });
    M.deg[a]++;
    M.deg[b]++;
    M.rg.add(ax, az, bx, bz, { ax, az, bx, bz, a, b, r, l });
  }
}
/** Makes building b solid and works out its centre c, radius r and height h. */
function addWalls(b) {
  const p = b.p,
    hi = b.f * 3.3 + 0.9;
  let x0 = 1e9,
    z0 = 1e9,
    x1 = -1e9,
    z1 = -1e9;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    // a flyover may pass over a low roof
    M.wall(p[j], p[j + 1], p[i], p[i + 1]).hi = hi;
    x0 = Math.min(x0, p[i]);
    x1 = Math.max(x1, p[i]);
    z0 = Math.min(z0, p[i + 1]);
    z1 = Math.max(z1, p[i + 1]);
  }
  // A floor is 3.3 m, plus a parapet
  b.c = [(x0 + x1) / 2, (z0 + z1) / 2];
  b.r = Math.hypot(x1 - x0, z1 - z0) / 2;
  b.h = hi;
  M.bg.add(x0, z0, x1, z1, b);
}
/**
 * The rest of the city: streets, water, walls and the metro lines, but not the buildings, which addBuildings
 * brings in tile by tile. Joins it all on to M and opens the edge of the first map. Run it after loadMap.
 * Made by tools/build-outer.mjs. Returns what is needed to draw the ground: { land, water, green, pitch, tram, rail }.
 */
export async function loadOuter(url = 'outer.json', tries = 1) {
  let c;
  while (!c)
    try {
      c = await (await fetch(url)).json();
    } catch (e) {
      // a phone may lose its connection for a moment: try again in 5 seconds
      if (--tries < 1) throw e;
      await new Promise(r => setTimeout(r, 5000));
    }
  const dm = r => Float32Array.from(undl(r), v => v / 10),
    polys = a => a.map(p => p.map(dm));
  // ---- nodes and roads carry on counting where the first map stopped
  const n0 = (M.n0 = M.nodes.length),
    n = dm(c.nodes),
    // the file counts on from the corners of the first map, but the flyovers have added sh corners since
    sh = n0 / 2 - M.nc,
    // a flyover of the first map that ended in the air may come down on one of the new corners: then they are one
    same = new Map();
  grow(n);
  const N = M.nodes;
  for (let i = 0; i < n.length; i += 2) {
    const k = nkey(n[i], n[i + 1]),
      f = M.fend.get(k);
    if (f !== undefined) same.set(n0 / 2 + i / 2, f);
    else if (!M.nk.has(k)) M.nk.set(k, n0 / 2 + i / 2);
  }
  for (const f of same.values()) M.nk.set(nkey(N[f * 2], N[f * 2 + 1]), f);
  M.fend.clear();
  M.names = M.names.concat(c.names);
  M.tiles = c.tiles.map(([i, j, n]) => ({
    i,
    j,
    n,
    x: (i + 0.5) * c.t,
    z: (j + 0.5) * c.t,
    roads: [],
    green: [],
  }));
  M.tileSize = c.t;
  const old = [];
  for (const q of c.roads) {
    const nd = q.slice(5);
    for (let i = 1; i < nd.length; i++) nd[i] += nd[i - 1];
    for (let i = 0; i < nd.length; i++) {
      if (nd[i] >= M.nc) nd[i] += sh;
      nd[i] = same.get(nd[i]) ?? nd[i];
    }
    const r = { i: M.roads.length, c: q[0], w: q[1] / 10, n: M.names[q[2]], o: q[3], b: 0, nd };
    M.roads.push(r);
    M.tiles[q[4]].roads.push(r);
    addRoad(r);
    if (nd.some(k => k * 2 < n0)) old.push(r);
  }
  // ---- open the edge of the first map, and its river banks where a new street crosses them
  const drop = new Set();
  for (const a of M.wg.m.values()) for (const w of a) if (w.edge) drop.add(w);
  for (const r of old)
    for (let i = 1; i < r.nd.length; i++) {
      const [ax, az, bx, bz] = [r.nd[i - 1], r.nd[i]].flatMap(k => [N[k * 2], N[k * 2 + 1]]),
        l = Math.hypot(bx - ax, bz - az);
      for (let s = 0; s <= l; s += 2)
        for (const w of M.wg.near(ax + ((bx - ax) * s) / l, az + ((bz - az) * s) / l, 8, []))
          if (w.wet && segDist((w.ax + w.bx) / 2, (w.az + w.bz) / 2, ax, az, bx, bz) < r.w / 2 + 4)
            drop.add(w);
    }
  for (const [k, a] of M.wg.m)
    if (a.some(w => drop.has(w)))
      M.wg.m.set(
        k,
        a.filter(w => !drop.has(w)),
      );
  M.elev2 = c.elev.map(e => ({ w: e[0], n: e[1], p: dm(e.slice(2)) }));
  M.decks2 = addFlyovers(M.elev2);
  for (const w of c.wall) M.wall(w[0] / 10, w[1] / 10, (w[0] + w[2]) / 10, (w[1] + w[3]) / 10);
  // the walls that are gone no longer block a street
  const blk = new Set();
  for (const E of M.adj.flat())
    if (E.blk) {
      E.blk = 0;
      blk.add(E.a);
    }
  markBlocked([...blk]);
  M.par = c.par.map(w => [w[0] / 10, w[1] / 10, (w[0] + w[2]) / 10, (w[1] + w[3]) / 10]);
  const o = { roads: [], bl: [] };
  for (const k of ['land', 'water', 'green', 'pitch']) o[k] = polys(c[k]);
  for (const k of ['tram', 'rail']) o[k] = c[k].map(dm);
  M.water = M.water.concat(o.water);
  // parks belong to the tile of their first corner, which plants their trees
  for (const g of o.green) {
    const t = tileAt(g[0][0], g[0][1]);
    if (t) t.green.push(g);
  }
  M.metro = c.metro.map(l => {
    const xz = dm(l.xz),
      y = l.y;
    for (let i = 1; i < y.length; i++) y[i] += y[i - 1];
    // the place of each station, which is given in metres from the start of the line; points are 10 m apart
    const st = l.st.map(s => {
      const i = Math.min(y.length - 2, Math.floor(s.s / 10)),
        f = s.s / 10 - i,
        at = k => xz[i * 2 + k] + (xz[i * 2 + 2 + k] - xz[i * 2 + k]) * f;
      return { ...s, x: at(0), z: at(1) };
    });
    return { ...l, xz, st, y: Float32Array.from(y, v => v / 10) };
  });
  M.zone = c.b;
  return o;
}
// ---- flyovers
// FH: height of a deck in metres. FR: metres a ramp takes to get there. WET: river banks stop only what is lower than this.
// FOOT: below this height a ramp stands on a solid foot; above it the deck is on pillars and the street runs under it
export const FH = 7.4,
  FR = 110,
  WET = 0.6,
  FOOT = 4.4;
/**
 * Turns flyover lines, as the map files give them ({ w width, n name, p points }), into roads with a height.
 * Pieces that share a point become one flyover. An end that meets nothing else comes down to the street, and if
 * a street corner is there the two are joined, so that routes and traffic go over. The deck is cut into pieces
 * of 12 m at most, and of 3 m on the ramps, each with a corner of its own, and is straight between them.
 * Returns what there is to draw: [{ r road, p: [{ x, z, y, id }] }].
 */
export function addFlyovers(list) {
  // ---- the lines, and the points they share. A point is { x, z, k key, adj: [[point, metres]], d, j }
  const at = new Map(),
    pts = [],
    lines = [];
  for (const e of list) {
    // the Setu and the roads on the Howrah side are modelled in landmarks.js, or not at all
    if (/setu|Hooghly/i.test(e.n) || e.p[0] < -1500) continue;
    const p = [];
    for (let i = 0; i < e.p.length; i += 2) {
      const k = nkey(e.p[i], e.p[i + 1]);
      let q = at.get(k);
      if (!q) {
        q = { x: e.p[i], z: e.p[i + 1], k, adj: [], d: 1e9, j: 1e9 };
        at.set(k, q);
        pts.push(q);
      }
      if (p.at(-1) !== q) p.push(q);
    }
    for (let i = 1; i < p.length; i++) {
      const l = Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z);
      p[i].adj.push([p[i - 1], l]);
      p[i - 1].adj.push([p[i], l]);
    }
    if (p.length > 1) lines.push({ e, p });
  }
  // ---- a flyover is all the lines that hang together. Under 70 m it is a culvert: leave it out
  for (const q of pts) {
    if (q.c) continue;
    const c = { l: 0 },
      todo = [q];
    q.c = c;
    while (todo.length)
      for (const [o, l] of todo.pop().adj) {
        c.l += l / 2;
        if (!o.c) {
          o.c = c;
          todo.push(o);
        }
      }
  }
  // ---- where it touches the street: d is the way from there along the flyover, in metres
  for (const q of pts) {
    // f: a flyover that is already there has this point too. Carry on from its height
    q.f = M.fk.get(q.k);
    if (q.f !== undefined && M.ny[q.f] > 0.01) q.j = (FH - M.ny[q.f]) / 0.15;
    else if (q.f !== undefined || q.adj.length == 1) {
      q.d = 0;
      // (the outer map also lists the corners of the flyovers themselves, which no street uses)
      if (q.f === undefined && M.deg[M.nk.get(q.k)]) q.g = M.nk.get(q.k);
    }
  }
  for (const key of ['d', 'j'])
    for (let more = true; more;) {
      more = false;
      for (const q of pts)
        for (const [o, l] of q.adj)
          if (q[key] + l < o[key] - 1e-6) {
            o[key] = q[key] + l;
            more = true;
          }
    }
  const sm = t => (t >= 1 ? 1 : t * t * (3 - 2 * t)),
    high = (d, j) => (d <= 0 ? 0 : Math.max(FH * sm(d / FR), FH - 0.15 * j));
  // ---- one-way, as the streets at its ends say. hasIn: can you drive into the street corner g? hasOut: and away?
  const way = (g, out) =>
      M.rg
        .near(M.nodes[g * 2], M.nodes[g * 2 + 1], 1, [])
        .some(
          s => (s.a == g && (out ? s.r.o >= 0 : s.r.o <= 0)) || (s.b == g && (out ? s.r.o <= 0 : s.r.o >= 0)),
        ),
    single = g =>
      M.rg.near(M.nodes[g * 2], M.nodes[g * 2 + 1], 1, []).some(s => (s.a == g || s.b == g) && s.r.o);
  for (const q of pts) if (q.g !== undefined && single(q.g)) q.c.one = 1;
  // ---- the new corners
  const xz = [],
    ys = [],
    // ds: for each new corner, the metres along the flyover to where it touches the street
    ds = [],
    base = M.nodes.length / 2,
    make = (x, z, y, d) => {
      xz.push(x, z);
      ys.push(y);
      ds.push(d);
      return base + ys.length - 1;
    },
    decks = [],
    links = [];
  for (const { e, p } of lines) {
    if (p[0].c.l < 70) continue;
    const out = [];
    p.forEach((q, i) => {
      if (q.id === undefined) {
        q.id = q.g ?? q.f ?? make(q.x, q.z, high(q.d, q.j), q.d);
        if (q.f === undefined) M.fk.set(q.k, q.id);
        // an end in the air that no street meets. The rest of the city may bring one
        if (q.d == 0 && q.g === undefined && q.f === undefined) M.fend.set(q.k, q.id);
      }
      if (i) {
        const a = p[i - 1],
          l = Math.hypot(q.x - a.x, q.z - a.z);
        // short pieces where the deck climbs, so that the slope changes a little at a time and a car
        // does not feel steps; long ones where it is level
        for (let s = 0; ;) {
          const step = Math.min(a.d + s, q.d + l - s, a.j + s, q.j + l - s) < FR + 6 ? 3 : 12;
          s += step;
          if (l - s < step * 0.5) break;
          const t = s / l,
            y = high(Math.min(a.d + l * t, q.d + l * (1 - t)), Math.min(a.j + l * t, q.j + l * (1 - t)));
          out.push({
            x: a.x + (q.x - a.x) * t,
            z: a.z + (q.z - a.z) * t,
            y,
            id: make(
              a.x + (q.x - a.x) * t,
              a.z + (q.z - a.z) * t,
              y,
              Math.min(a.d + l * t, q.d + l * (1 - t)),
            ),
          });
        }
      }
      out.push({ x: q.x, z: q.z, y: 0, id: q.id });
    });
    // which way: along the line, unless the street at one end says the opposite
    let o = p[0].c.one ? 1 : 0;
    if (o) {
      const a = p[0].g,
        b = p.at(-1).g;
      if ((a !== undefined && way(a, 1) && !way(a, 0)) || (b !== undefined && way(b, 0) && !way(b, 1)))
        o = -1;
    }
    decks.push({
      r: {
        i: -1,
        c: 0,
        w: Math.max(6, Math.min(8, e.w * 0.55)),
        n: e.n,
        o,
        b: 0,
        e: 1,
        nd: out.map(q => q.id),
      },
      p: out,
    });
    // an end that came down beside a street, not on one of its corners, gets a short link below
    for (const q of [p[0], p.at(-1)])
      if (q.d == 0 && q.g === undefined && q.f === undefined && !q.link) {
        q.link = 1;
        // into the flyover where it begins, out of it where it ends
        links.push({ q, e, o, into: (q === p[0]) == o > 0 });
      }
  }
  if (!decks.length) return decks;
  // ---- round the profile off. A short flyover would have a sharp crest where the way up meets the way down,
  // and a car feels every sudden change of slope. Each new corner moves towards the mean of its neighbours;
  // the ends on the street and the corners of older flyovers stay where they are
  {
    const nb = new Map();
    for (const { p } of decks)
      for (let i = 1; i < p.length; i++) {
        const w = 1 / Math.max(0.5, Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z));
        for (const [a, b] of [
          [p[i - 1].id, p[i].id],
          [p[i].id, p[i - 1].id],
        ])
          if (a >= base && ys[a - base] > 0) (nb.get(a) || nb.set(a, []).get(a)).push([b, w]);
      }
    const yOf = id => (id >= base ? ys[id - base] : M.ny[id]),
      was = ys.slice();
    for (let it = 0; it < 60; it++) {
      const next = new Map();
      for (const [id, l] of nb) {
        let sum = 0,
          ws = 0;
        for (const [o, w] of l) {
          sum += yOf(o) * w;
          ws += w;
        }
        next.set(id, (ys[id - base] + sum / ws) / 2);
      }
      for (const [id, y] of next) ys[id - base] = y;
    }
    // for its first metres the ramp was right as it was: it must leave the ground without a kink
    ys.forEach((y, i) => (ys[i] = was[i] + (y - was[i]) * sm(Math.max(0, Math.min(1, (ds[i] - 6) / 30)))));
  }
  grow(xz);
  ys.forEach((y, i) => (M.ny[base + i] = y));
  for (const { q, e, o, into } of links) {
    // the nearest place on a street, if it is close: one of its corners, or a new one
    const at = nearRoad(q.x, q.z, 3, 30);
    if (!at || at.d > 30) continue;
    const u = at.t * at.s.l,
      n = u < 3 ? at.s.a : at.s.l - u < 3 ? at.s.b : splitAt(at.s, at.t),
      a = into ? n : q.id,
      b = into ? q.id : n,
      l = Math.hypot(M.nodes[b * 2] - M.nodes[a * 2], M.nodes[b * 2 + 1] - M.nodes[a * 2 + 1]),
      r = { i: -1, c: 0, w: 6, n: e.n, o: o ? 1 : 0, b: 0, e: 1, nd: [a, b] };
    M.fend.delete(q.k);
    M.fly.push(r);
    M.adj[a].push({ a, b, r, l });
    if (!o) M.adj[b].push({ a: b, b: a, r, l });
    M.deg[a]++;
    M.deg[b]++;
  }
  // ---- into the street graph, and into the grid that deckY reads
  for (const { r, p } of decks) {
    M.fly.push(r);
    for (const q of p) q.y = M.ny[q.id];
    // k: the slope of the deck at each point, the mean of the pieces before and after it. The deck is drawn
    // straight from point to point, but a car follows a curve with these slopes, which has no corners
    const slope = i =>
      (p[i].y - p[i - 1].y) / Math.max(0.05, Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z));
    p.forEach((q, i) => {
      q.k = !q.y ? 0 : !i ? slope(1) : i == p.length - 1 ? slope(i) : (slope(i) + slope(i + 1)) / 2;
    });
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1],
        b = p[i],
        l = Math.hypot(b.x - a.x, b.z - a.z);
      if (l < 0.05) continue;
      if (r.o >= 0) M.adj[a.id].push({ a: a.id, b: b.id, r, l });
      if (r.o <= 0) M.adj[b.id].push({ a: b.id, b: a.id, r, l });
      M.deg[a.id]++;
      M.deg[b.id]++;
      const m = r.w / 2 + 1;
      M.fg.add(
        Math.min(a.x, b.x) - m,
        Math.min(a.z, b.z) - m,
        Math.max(a.x, b.x) + m,
        Math.max(a.z, b.z) + m,
        {
          ax: a.x,
          az: a.z,
          bx: b.x,
          bz: b.z,
          ya: a.y,
          yb: b.y,
          ka: a.k * l,
          kb: b.k * l,
          a: a.id,
          b: b.id,
          r,
          l,
        },
      );
    }
  }
  return decks;
}
/** Puts a new corner on the piece of street s, as M.rg holds it, at t (0..1) along it. Returns its number. */
function splitAt(s, t) {
  const x = s.ax + (s.bx - s.ax) * t,
    z = s.az + (s.bz - s.az) * t,
    n = grow([x, z]),
    { a, b, r } = s,
    la = s.l * t,
    lb = s.l - la;
  // each direction you may drive becomes two edges
  for (const [u, v] of [
    [a, b],
    [b, a],
  ]) {
    const i = M.adj[u].findIndex(E => E.b == v && E.r === r);
    if (i < 0) continue;
    const blk = M.adj[u][i].blk;
    M.adj[u][i] = { a: u, b: n, r, l: u == a ? la : lb, blk };
    M.adj[n].push({ a: n, b: v, r, l: u == a ? lb : la, blk });
  }
  M.deg[n] = 2;
  const i = r.nd.findIndex((k, i) => (k == a && r.nd[i + 1] == b) || (k == b && r.nd[i + 1] == a));
  if (i >= 0) r.nd.splice(i + 1, 0, n);
  // in the grid, s is now the first half
  M.rg.add(x, z, s.bx, s.bz, { ax: x, az: z, bx: s.bx, bz: s.bz, a: n, b, r, l: lb });
  Object.assign(s, { bx: x, bz: z, b: n, l: la });
  return n;
}
const fl = [];
/**
 * The deck of a flyover at x, z, for something that is at the height y: the one nearest to that height which
 * it can step on to, so no more than `up` metres above it. Returns the piece of deck with y (its height here) and t (0..1
 * along it) set, or null when there is only the street.
 */
export function deckAt(x, z, y = 0, up = 0.8) {
  let best = null,
    bd = 1e9;
  for (const s of M.fg.near(x, z, 0.5, fl)) {
    const dx = s.bx - s.ax,
      dz = s.bz - s.az,
      u = ((x - s.ax) * dx + (z - s.az) * dz) / (s.l * s.l),
      t = Math.max(0, Math.min(1, u));
    if (Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) > s.r.w / 2 + 0.1) continue;
    // a curve through both ends with the slopes ka and kb there. It stays within millimetres of the flat piece
    const h = s.ya + (s.yb - s.ya) * t * t * (3 - 2 * t) + t * (1 - t) * (s.ka * (1 - t) - s.kb * t);
    if (h > y + up) continue;
    // A piece also covers a half circle beyond each of its ends, which fills the gaps in a bend. But out there
    // it only knows the height of its end, so the piece that the point is really beside goes first: without
    // that a car would keep the old height for some metres past every joint and then jump, like on stairs
    const d = Math.abs(h - y) + (u < 0 || u > 1 ? 1 : 0);
    if (d < bd) {
      bd = d;
      best = s;
      s.y = h;
      s.t = t;
    }
  }
  return best;
}
/**
 * Raised floors that you can walk on: { x, z the middle, ry heading, w half the width, d half the depth, h height,
 * sw half the width of the steps, run how far the steps reach out in front }. Landmarks fill it.
 */
export const floors = [];
/** Height in metres of the raised floor or its steps under x, z. 0 where there is none. */
function floorY(x, z) {
  for (const f of floors) {
    const dx = x - f.x,
      dz = z - f.z;
    if (Math.abs(dx) + Math.abs(dz) > 2 * (f.w + f.d + f.run)) continue;
    // u metres across the floor, v metres towards its front
    const c = Math.cos(f.ry),
      s = Math.sin(f.ry),
      u = Math.abs(c * dx - s * dz),
      v = s * dx + c * dz;
    if (u <= f.w && Math.abs(v) <= f.d) return f.h;
    // the steps count as a slope along their edges
    if (u <= f.sw && v > f.d && v < f.d + f.run) return f.h * (1 - (v - f.d) / f.run);
  }
  return 0;
}
/** Height in metres of what is under x, z for something at the height y: 0 in the street, more on a flyover or a floor. */
export const deckY = (x, z, y = 0) => Math.max(floorY(x, z), M.fg.m.size ? deckAt(x, z, y)?.y || 0 : 0);
/** The flyover under x, z at about the height y, in the form that nearRoad gives. Null if there is none. */
export function nearDeck(x, z, y) {
  const s = deckAt(x, z, y);
  if (!s || Math.abs(s.y - y) > 2) return null;
  const hx = (s.bx - s.ax) / s.l,
    hz = (s.bz - s.az) / s.l;
  return { d: 0, x: s.ax + hx * s.l * s.t, z: s.az + hz * s.l * s.t, y: s.y, t: s.t, s, r: s.r, hx, hz };
}
/**
 * Is x, z under or on a flyover, or within m metres of its side? min: only where the deck is at least this high.
 * Trees and lamps ask before they take root.
 */
export function overDeck(x, z, m = 0, min = 0) {
  for (const s of M.fg.near(x, z, m + 1, fl)) {
    if (Math.max(s.ya, s.yb) < min) continue;
    if (segDist(x, z, s.ax, s.az, s.bx, s.bz) < s.r.w / 2 + m) return true;
  }
  return false;
}
/**
 * Does a flyover run through the building with the outline p, which is top metres high? The map has a few.
 * A roof that fits under the deck may stay.
 */
function inDeck(p, top) {
  if (!M.fg.m.size) return false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const l = Math.hypot(p[i] - p[j], p[i + 1] - p[j + 1]),
      n = Math.ceil(l / 2) || 1;
    for (let k = 0; k < n; k++) {
      const x = p[j] + ((p[i] - p[j]) * k) / n,
        z = p[j + 1] + ((p[i + 1] - p[j + 1]) * k) / n;
      for (const s of M.fg.near(x, z, 1, fl))
        if (Math.min(s.ya, s.yb) - 1.4 < top && segDist(x, z, s.ax, s.az, s.bx, s.bz) < s.r.w / 2 + 0.6)
          return true;
    }
  }
  return false;
}
/**
 * Is x, z in the solid foot of a ramp, or within m metres of it? Nobody on foot in the street can be there.
 */
export function inFoot(x, z, m = 0.3) {
  for (const s of M.fg.near(x, z, m + 1, fl))
    if (Math.min(s.ya, s.yb) < FOOT && segDist(x, z, s.ax, s.az, s.bx, s.bz) < s.r.w / 2 + m) return true;
  return false;
}
/** The tile of the outer city that x, z lies in, if there is one. */
export const tileAt = (x, z) => {
  const i = Math.floor(x / M.tileSize),
    j = Math.floor(z / M.tileSize);
  return M.tiles?.find(t => t.i == i && t.j == j);
};
/** Adds the buildings of a tile, as they come out of its file, to the map. Returns them. */
export function addBuildings(list) {
  const i0 = M.bl.length;
  return list
    .map((q, i) => ({
      f: q[0],
      s: q[1],
      n: q[2],
      p: Float32Array.from(undl(q.slice(3)), v => v / 10),
      i: i0 + i,
    }))
    .filter(b => !inDeck(b.p, b.f * 3.3 + 0.9))
    .map(b => {
      M.bl.push(b);
      addWalls(b);
      return b;
    });
}
/** Metres from x, z to the line from ax, az to bx, bz. */
export const segDist = (x, z, ax, az, bx, bz) => {
  const dx = bx - ax,
    dz = bz - az,
    t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
};
/** Is x, z in the river or a pond? Islands do not count as water. */
export const inWater = (x, z) =>
  M.water.some(w => {
    if (!w.box) {
      const b = (w.box = [1e9, 1e9, -1e9, -1e9]);
      for (let i = 0; i < w[0].length; i += 2) {
        b[0] = Math.min(b[0], w[0][i]);
        b[1] = Math.min(b[1], w[0][i + 1]);
        b[2] = Math.max(b[2], w[0][i]);
        b[3] = Math.max(b[3], w[0][i + 1]);
      }
    }
    if (x < w.box[0] || x > w.box[2] || z < w.box[1] || z > w.box[3]) return false;
    return inside(x, z, w[0]) && !w.slice(1).some(h => inside(x, z, h));
  });
const tmp = [];
/**
 * The road closest to x, z. Looks further and further out until it finds one.
 * maxC: the smallest road allowed, as a class number (3 leaves out lanes and service roads).
 * rad: how far to look first, in metres.
 * Returns { d distance, x, z the point on its centre line, t 0..1 along the segment, s segment, r road,
 * hx, hz direction of the segment }, or null.
 */
export function nearRoad(x, z, maxC = 5, rad = 45) {
  let best = null,
    bd = 1e9;
  for (const s of M.rg.near(x, z, rad, tmp)) {
    if (s.r.c > maxC) continue;
    const dx = s.bx - s.ax,
      dz = s.bz - s.az;
    let t = ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz);
    t = Math.max(0, Math.min(1, t));
    const px = s.ax + dx * t,
      pz = s.az + dz * t,
      d = Math.hypot(x - px, z - pz);
    if (d < bd) {
      bd = d;
      best = { d, x: px, z: pz, t, s, r: s.r, hx: dx / s.l, hz: dz / s.l };
    }
  }
  return best || (rad < 400 ? nearRoad(x, z, maxC, rad * 2.5) : null);
}
/**
 * Is x, z on the tarmac of any road other than r? Pass null for r to count every road.
 * m adds a margin in metres.
 */
export function onRoad(x, z, r, m = 0) {
  for (const s of M.rg.near(x, z, 12, tmp)) {
    if (s.r === r) continue;
    const dx = s.bx - s.ax,
      dz = s.bz - s.az;
    let t = ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz);
    t = Math.max(0, Math.min(1, t));
    if (Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) < s.r.w / 2 + m) return true;
  }
  return false;
}
const wl = [];
/**
 * Pushes a circle out of the walls. p is { x, z } and is changed; rad is its radius in metres.
 * y is the height it stands at: 0 in the street, more on a flyover, where other walls count.
 * Walls with car set stop only vehicles: people, who are narrower than half a metre, go through.
 * Returns the direction it was pushed as [x, z], or null if it touched nothing.
 */
export function collide(p, rad, y = 0) {
  let nx = 0,
    nz = 0,
    hit = false;
  // twice, because leaving one wall can push into another
  for (let it = 0; it < 2; it++)
    for (const s of M.wg.near(p.x, p.z, rad, wl)) {
      if (y <= s.lo || y >= s.hi || (s.car && rad < 0.5)) continue;
      const dx = s.bx - s.ax,
        dz = s.bz - s.az,
        L = dx * dx + dz * dz;
      if (L < 1e-6) continue;
      let t = ((p.x - s.ax) * dx + (p.z - s.az) * dz) / L;
      t = Math.max(0, Math.min(1, t));
      const ex = p.x - s.ax - dx * t,
        ez = p.z - s.az - dz * t,
        d = Math.hypot(ex, ez);
      if (d < rad && d > 1e-5) {
        const k = (rad - d) / d;
        p.x += ex * k;
        p.z += ez * k;
        nx += ex / d;
        nz += ez / d;
        hit = true;
      }
    }
  if (!hit) return null;
  const l = Math.hypot(nx, nz) || 1;
  return [nx / l, nz / l];
}
/**
 * Distance in metres to the first wall from x, z in the direction dx, dz (length 1), up to max.
 * y is the height to look at. The camera uses it to stay out of buildings.
 */
export function ray(x, z, dx, dz, max, y = 0) {
  let best = max;
  const n = Math.ceil(max / 8);
  const seen = new Set();
  for (let i = 0; i <= n; i++)
    for (const s of M.wg.near(x + dx * i * 8, z + dz * i * 8, 5, wl)) {
      if (seen.has(s) || y <= s.lo || y >= s.hi) continue;
      seen.add(s);
      const ex = s.bx - s.ax,
        ez = s.bz - s.az,
        // where two lines cross: t along the ray, u along the wall
        den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-6) continue;
      const t = ((s.ax - x) * ez - (s.az - z) * ex) / den,
        u = ((s.ax - x) * dz - (s.az - z) * dx) / den;
      if (t > 0 && t < best && u >= 0 && u <= 1) best = t;
    }
  return best;
}
/**
 * Walks along every street and sets blk on edges that something solid stands in, so that routes and
 * traffic go round. Run it after the landmarks have added their walls. nodes: only the streets that leave these.
 * Returns how many were marked.
 */
export function markBlocked(nodes) {
  const N = M.nodes;
  let n = 0;
  for (const L of nodes ? nodes.map(i => M.adj[i]) : M.adj)
    for (const E of L) {
      if (E.r.c > 3 || E.r.b) continue;
      const ax = N[E.a * 2],
        az = N[E.a * 2 + 1],
        dx = (N[E.b * 2] - ax) / E.l,
        dz = (N[E.b * 2 + 1] - az) / E.l;
      // on a flyover, look at the height of the deck
      const ya = M.ny[E.a],
        yb = M.ny[E.b];
      for (let s = 0; s <= E.l; s += 2)
        if (collide({ x: ax + dx * s, z: az + dz * s }, 1.15, ya + ((yb - ya) * s) / E.l)) {
          E.blk = 1;
          n++;
          break;
        }
    }
  return n;
}
/**
 * Finds a way through the streets from x0, z0 to x1, z1, using the A* search.
 * any: may go the wrong way down one-way streets. It is tried by itself when there is no legal way.
 * y0: the height you start at, for a start on a flyover.
 * Returns a list of points [[x, z, height], ...], or an empty list if there is no way at all.
 */
export function route(x0, z0, x1, z1, any = false, y0 = 0) {
  const s = (y0 > 1 && nearDeck(x0, z0, y0)) || nearRoad(x0, z0, 4),
    e = nearRoad(x1, z1, 4);
  if (!s || !e) return [];
  const N = M.nodes,
    // G and H are the two ends of the street we are going to
    G = e.s.a,
    H = e.s.b,
    gx = N[G * 2],
    gz = N[G * 2 + 1],
    g = new Map(),
    from = new Map(),
    heap = [];
  // ---- a small heap: push adds [score, node], pop takes the lowest score
  const push = (f, n) => {
    let i = heap.push([f, n]) - 1;
    while (i) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const t = heap[0],
      l = heap.pop();
    if (heap.length) {
      heap[0] = l;
      let i = 0;
      for (;;) {
        let a = 2 * i + 1;
        if (a >= heap.length) break;
        if (a + 1 < heap.length && heap[a + 1][0] < heap[a][0]) a++;
        if (heap[i][0] <= heap[a][0]) break;
        [heap[a], heap[i]] = [heap[i], heap[a]];
        i = a;
      }
    }
    return t;
  };
  // a guess of what is left: the straight line
  const h = n => Math.hypot(N[n * 2] - gx, N[n * 2 + 1] - gz);
  for (const n of [s.s.a, s.s.b]) {
    const d = Math.hypot(N[n * 2] - s.x, N[n * 2 + 1] - s.z);
    g.set(n, d);
    push(d + h(n), n);
  }
  // smaller roads, narrow streets and blocked edges cost more, so routes prefer the big ones
  const C = [1, 1.03, 1.1, 1.4, 2.2, 3.4],
    cost = E => E.l * C[E.r.c] * (E.r.w < 5 ? 1.9 : 1) * (E.blk ? 14 : 1);
  // ---- the search
  let end = -1;
  const done = new Set();
  while (heap.length) {
    const [, n] = pop();
    if (done.has(n)) continue;
    done.add(n);
    if (n === G || n === H) {
      end = n;
      break;
    }
    const gn = g.get(n);
    const list = M.adj[n];
    for (const E of list) {
      const d = gn + cost(E);
      if (d < (g.get(E.b) ?? 1e9)) {
        g.set(E.b, d);
        from.set(E.b, n);
        push(d + h(E.b), E.b);
      }
    }
    if (any)
      for (const o of M.back?.[n] || []) {
        const d = gn + cost(o) * 1.6;
        if (d < (g.get(o.a) ?? 1e9)) {
          g.set(o.a, d);
          from.set(o.a, n);
          push(d + h(o.a), o.a);
        }
      }
  }
  // ---- no legal way: build the list of reversed edges once, then try again
  if (end < 0) {
    if (any) return [];
    if (!M.back) {
      M.back = M.nodes ? Array.from({ length: M.nodes.length / 2 }, () => []) : [];
      for (const l of M.adj) for (const E of l) M.back[E.b].push(E);
    }
    return route(x0, z0, x1, z1, true, y0);
  }
  // ---- walk back from the end to the start
  const out = [[e.x, e.z, 0]];
  for (let n = end; n !== undefined; n = from.get(n)) out.push([N[n * 2], N[n * 2 + 1], M.ny[n]]);
  out.push([s.x, s.z, s.y || 0]);
  return out.reverse();
}
/** Metres on the map to [latitude, longitude]. */
export const toLL = (x, z) => [M.o[0] - z / M.o[3], M.o[1] + x / M.o[2]];
/** Latitude and longitude to [x, z] in metres on the map. */
export const fromLL = (la, lo) => [(lo - M.o[1]) * M.o[2], -(la - M.o[0]) * M.o[3]];
