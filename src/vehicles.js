// Vehicles: lofted shells with hand-drawn side, front and back artwork projected on.
//
// Exports: def(kind) gives the numbers and parts of a kind, makeVehicle() builds one to put in the scene,
// lod() swaps it for a simpler one far away, spin() turns the wheels, vehLights() runs the lamps,
// headM, tailM, signM are the lamp materials. durga is passed on from landmarks.js.
//
// Every vehicle points along +x, with y up. Its origin is on the ground in the middle.
//
// Fields of a kind: parts [[geometry, material]..] with the painted body first, to which trim.js adds what only shows close by, wheels [front axle x,
// rear axle x, wheel radius, metres from the middle to each side, tyre width], L, W, H size in metres,
// max top speed in m/s, acc acceleration in m/s2, grip how fast it stops sliding sideways,
// steer largest steering angle in radians, tint body colours to choose from, trike one front wheel.
// Artwork: g, f, q = drawing contexts, s = side art, e = end art, px() = metres to pixels.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cv, tex } from './textures.js';
import { U } from './env.js';
import { patch } from './city.js';
import { durga } from './landmarks.js';
import { trim } from './trim.js';
import { S as SF, surf, surfA } from './surface.js';
// v is -1..1 round a circle; n = 2 keeps the circle, larger n makes it squarer
const sg = (v, n) => Math.sign(v) * Math.pow(Math.abs(v), 2 / n);
/**
 * Skins a row of cross sections into a closed shell along x.
 * @param {number[][]} st stations [x, y0, y1, halfWidth, squareness, topPinch], back to front.
 * topPinch below 1 makes the top narrower than the middle.
 * @param {number} N points round each section
 */
export function loft(st, N = 28) {
  const P = [],
    I = [];
  // the first and last station are repeated as a single point, which closes the ends
  const all = [st[0], ...st, st.at(-1)];
  all.forEach((s, k) => {
    const c = k == 0 || k == all.length - 1,
      [x, y0, y1, w, n, p = 1] = s;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2 + Math.PI / N,
        cx = c ? 0 : sg(Math.cos(a), n),
        cy = c ? 0 : sg(Math.sin(a), n);
      const y = (y0 + y1) / 2 + (cy * (y1 - y0)) / 2,
        pin = 1 - (1 - p) * Math.max(0, (cy + 1) / 2);
      P.push(x, y, cx * w * pin);
    }
    if (k)
      for (let i = 0; i < N; i++) {
        const a = (k - 1) * N + i,
          b = (k - 1) * N + ((i + 1) % N),
          c2 = k * N + i,
          d = k * N + ((i + 1) % N);
        I.push(a, c2, b, b, c2, d);
      }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}
/**
 * Body material. Art canvases: side is length x height, ends are width x height. Alpha 0 = glass.
 * o.side.a, o.side.b: the two sides. o.ends: front in the left half, back in the right half.
 * o.L, o.H, o.W: size in metres that the art covers. o.top: roof colour. o.inner: cabin light at night.
 */
function artMat(o) {
  const m = new THREE.MeshPhysicalMaterial({
    roughness: 0.32,
    metalness: 0.05,
    clearcoat: 0.8,
    clearcoatRoughness: 0.12,
  });
  const s = tex(o.side.a, { clamp: 1 }),
    sb = tex(o.side.b, { clamp: 1 }),
    e = tex(o.ends, { clamp: 1 });
  patch(
    m,
    q => {
      Object.assign(q.uniforms, {
        aS: { value: s },
        aB: { value: sb },
        aE: { value: e },
        night: U.night,
        noise: U.noise,
        dm: { value: new THREE.Vector3(o.L, o.H, o.W) },
        top: { value: new THREE.Color(o.top) },
      });
      q.vertexShader = q.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 op,on;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nop=position;on=normal;');
      q.fragmentShader = q.fragmentShader
        .replace(
          '#include <common>',
          `
            #include <common>
            varying vec3 op,on;
            uniform sampler2D aS,aB,aE,noise;
            uniform float night;
            uniform vec3 dm,top;
            float gl,li;
          `,
        )
        .replace(
          '#include <map_fragment>',
          `
            {
              vec3 n=normalize(on),a=abs(n);
              vec4 c;
              float ex=smoothstep(.0,.06,a.x*1.15-a.z);
              vec2 su=vec2(op.x/dm.x+.5,op.y/dm.y);
              vec2 eu=vec2((n.x>0.?-op.z:op.z)/dm.z*.5+.25+(n.x>0.?0.:.5),op.y/dm.y);
              vec4 sc=n.z>0.?texture2D(aS,su):texture2D(aB,su),ec=texture2D(aE,eu);
              c=mix(sc,ec,ex);
              float tp=smoothstep(.72,.82,n.y);
              if(c.a<.5)tp=smoothstep(.9,.97,n.y);
              c=mix(c,vec4(top,1.),tp);
              gl=1.-step(.5,c.a);
              li=0.;
              float d=texture2D(noise,op.xy*.23+op.z*.1).g;
              c.rgb*=1.-.34*smoothstep(.55,.0,op.y)*smoothstep(.3,.7,d);
              diffuseColor.rgb*=gl>.5?vec3(.03,.045,.05):c.rgb;
            }
          `,
        )
        .replace(
          '#include <color_fragment>',
          '#ifdef USE_COLOR\nif(gl<.5)diffuseColor.rgb*=vColor.rgb;\n#endif',
        )
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(roughness,.06,gl);')
        .replace(
          '#include <emissivemap_fragment>',
          `totalEmissiveRadiance+=gl*vec3(1.,.72,.4)*night*${(o.inner || 0).toFixed(2)};`,
        );
    },
    'art' + (o.inner || 0),
  );
  // dust and fine scratches on the paint, none on the glass
  return surf(m, SF.coat, { own: 1, k: '1.-gl' });
}
/** One wheel: tyre, rim and hub caps in a single geometry. r: radius, w: tyre width, metres. */
const wheel = (r, w, hub = '#c9c9c4') => {
  const a = new THREE.TorusGeometry(r * 0.78, r * 0.24, 8, 20).scale(1, 1, w / (r * 0.48)),
    b = new THREE.CylinderGeometry(r * 0.62, r * 0.62, w * 0.7, 20).rotateX(1.571),
    c = new THREE.SphereGeometry(r * 0.3, 8, 5).scale(1, 1, 0.5);
  // paints a whole geometry in one colour. s: what it is made of
  const col = (g, h, s) => {
    g = g.index ? g.toNonIndexed() : g;
    g.deleteAttribute('uv');
    const k = new THREE.Color(h),
      n = g.attributes.position.count,
      q = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) q.set([k.r, k.g, k.b, surfA(s)], i * 4);
    g.setAttribute('color', new THREE.BufferAttribute(q, 4));
    return g;
  };
  const out = [col(a, '#17171a', SF.rubber), col(b, '#55565a', SF.metal)];
  for (const s of [-1, 1])
    out.push(
      col(c.clone().translate(0, 0, s * w * 0.34), hub, SF.metal),
      col(new THREE.TorusGeometry(r * 0.5, 0.018, 4, 14).translate(0, 0, s * w * 0.37), hub, SF.metal),
    );
  // tread, wheel nuts and the valve
  for (let i = 0; i < 24; i++)
    for (const s of [-1, 1])
      out.push(
        col(
          new THREE.BoxGeometry(r * 0.11, r * 0.05, w * 0.4)
            .rotateY(s * 0.35)
            .translate(0, r * 1.0, s * w * 0.22)
            .rotateZ(((i + (s > 0 ? 0.5 : 0)) / 24) * 6.283),
          '#0f0f11',
          SF.rubber,
        ),
      );
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++)
      out.push(
        col(
          new THREE.CylinderGeometry(r * 0.045, r * 0.045, 0.03, 6)
            .rotateX(1.571)
            .translate(r * 0.38, 0, s * w * 0.37)
            .rotateZ(i * 1.2566),
          '#8c8f92',
          SF.metal,
        ),
      );
    out.push(
      col(
        new THREE.BoxGeometry(0.012, 0.05, 0.012).translate(0, r * 0.56, s * w * 0.4),
        '#0f0f11',
        SF.rubber,
      ),
    );
  }
  return mergeGeometries(out);
};
const wm = surf(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 }),
    'color',
    { own: 1, abs: 1, metal: 1 },
  ),
  chrome = surf(
    new THREE.MeshStandardMaterial({ color: 0xd8dadb, metalness: 1, roughness: 0.16 }),
    SF.metal,
    { own: 1, a: 0.6, r: 0.5 },
  ),
  blk = surf(new THREE.MeshStandardMaterial({ color: 0x141417, roughness: 0.7 }), SF.rubber, { own: 1 }),
  wood = surf(new THREE.MeshStandardMaterial({ color: 0x6e4526, roughness: 0.75 }), SF.wood, { own: 1 }),
  // the small parts from trim.js
  tm = surf(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.35 }),
    'color',
    { own: 1, abs: 1, metal: 1 },
  );
/** Lamp materials shared by all vehicles: headlamps, tail lamps and roof signs. */
export const headM = new THREE.MeshStandardMaterial({
    color: 0xfff8e4,
    emissive: 0xfff0cc,
    emissiveIntensity: 0.15,
    roughness: 0.1,
  }),
  tailM = new THREE.MeshStandardMaterial({
    color: 0x9b1512,
    emissive: 0xff1c0c,
    emissiveIntensity: 0.15,
    roughness: 0.3,
  }),
  signM = new THREE.MeshStandardMaterial({ color: 0xffe9a0, emissive: 0xffb52e, emissiveIntensity: 0 });
/**
 * Side art is drawn twice; on the far side only the lettering is mirrored, so it reads properly from both.
 * Returns [{ a, b } canvases, context]. Whatever is drawn on that context goes to both canvases.
 */
const dual = (w, h) => {
  const [a, g] = cv(w, h),
    [b, k] = cv(w, h);
  const F = k.fillText.bind(k);
  k.fillText = (t, x, y) => {
    k.save();
    k.translate(x, y);
    k.scale(-1, 1);
    F(t, 0, 0);
    k.restore();
  };
  const p = new Proxy(
    {},
    {
      get: (_, n) =>
        typeof g[n] == 'function'
          ? (...q) => {
              g[n](...q);
              k[n](...q);
            }
          : g[n],
      set: (_, n, v) => {
        g[n] = v;
        k[n] = v;
        return true;
      },
    },
  );
  return [{ a, b }, p];
};
// kinds built so far
const T = {};
/** Metres to pixels on a W by H canvas that covers L by HH metres. x(v) and y(v) are places, k and h pixels per metre. */
const px = (g, W, H, L, HH) => ({ x: v => (v / L + 0.5) * W, y: v => H - (v / HH) * H, k: W / L, h: H / HH });
/** Cuts a hole in the art, which becomes glass. f must trace the outline. */
const hole = (g, f) => {
  g.save();
  g.globalCompositeOperation = 'destination-out';
  f();
  g.fill();
  g.restore();
};
/** Traces a rounded rectangle. */
const rr = (g, x, y, w, h, r) => {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
};
/**
 * Paints side and end art for a car. Lengths are metres, x forward from the middle and y up.
 * L, H, W: length, height and half width. c: paint. band, by: stripe colour and height.
 * win: window outlines [[x, y]..]. doors, han, ax: x of door gaps, handles and axles. txt, tc: lettering and colour.
 * gw: windscreen width factor. wt, wb: its top and bottom. gt: top of the grille. plate, num: number plate.
 * Returns the options for artMat().
 */
function carArt(o) {
  const W = 1024,
    H = 380,
    [s, g] = dual(W, H),
    q = px(g, W, H, o.L, o.H);
  g.fillStyle = o.c;
  g.fillRect(0, 0, W, H);
  if (o.band) {
    g.fillStyle = o.band;
    g.fillRect(0, q.y(o.by + 0.09), W, 0.09 * q.h);
  }
  g.fillStyle = 'rgba(0,0,0,.65)';
  g.fillRect(0, q.y(0.3), W, H);
  for (const w of o.win) {
    hole(g, () => {
      g.beginPath();
      w.forEach((p, i) => (i ? g.lineTo(q.x(p[0]), q.y(p[1])) : g.moveTo(q.x(p[0]), q.y(p[1]))));
      g.closePath();
    });
    g.strokeStyle = '#c9c9c4';
    g.lineWidth = 4;
    g.beginPath();
    w.forEach((p, i) => (i ? g.lineTo(q.x(p[0]), q.y(p[1])) : g.moveTo(q.x(p[0]), q.y(p[1]))));
    g.closePath();
    g.stroke();
  }
  g.strokeStyle = 'rgba(20,14,8,.6)';
  g.lineWidth = 2.5;
  for (const d of o.doors) {
    g.beginPath();
    g.moveTo(q.x(d), q.y(1));
    g.lineTo(q.x(d), q.y(0.36));
    g.stroke();
  }
  g.fillStyle = '#ddd';
  for (const d of o.han) g.fillRect(q.x(d), q.y(0.88), 0.15 * q.k, 0.03 * q.h);
  for (const a of o.ax) {
    g.fillStyle = '#0e0e10';
    g.beginPath();
    g.ellipse(q.x(a), q.y(0.31), 0.4 * q.k, 0.4 * q.h, 0, 0, 7);
    g.fill();
  }
  if (o.txt) {
    g.fillStyle = o.tc || '#1b2f66';
    g.textAlign = 'center';
    g.font = '700 25px "Baloo Da 2"';
    g.fillText(o.txt, q.x(-0.02), q.y(0.62));
  }
  // ---- ends: b is 0 for the front, 1 for the back
  const [e, f] = cv(1024, H);
  f.fillStyle = o.c;
  f.fillRect(0, 0, 1024, H);
  f.fillStyle = 'rgba(0,0,0,.7)';
  f.fillRect(0, q.y(0.28), 1024, H);
  for (const b of [0, 1]) {
    const cx = 256 + b * 512,
      k = (512 / (o.W * 2)) * 1;
    hole(f, () => rr(f, cx - 0.56 * k * o.gw, q.y(o.wt), 1.12 * k * o.gw, (o.wt - o.wb) * q.h, 16));
    f.strokeStyle = '#b9b9b4';
    f.lineWidth = 4;
    rr(f, cx - 0.56 * k * o.gw, q.y(o.wt), 1.12 * k * o.gw, (o.wt - o.wb) * q.h, 16);
    f.stroke();
    if (!b) {
      f.fillStyle = '#1a1a1c';
      rr(f, cx - 0.36 * k, q.y(o.gt || 0.76), 0.72 * k, 0.24 * q.h, 14);
      f.fill();
      f.fillStyle = '#d9dbdc';
      for (let i = 0; i < 5; i++)
        f.fillRect(cx - 0.36 * k, q.y((o.gt || 0.76) - 0.02 - i * 0.048), 0.72 * k, 0.02 * q.h);
    }
    f.fillStyle = o.plate || '#f4c81e';
    rr(f, cx - 0.25 * k, q.y(b ? 0.68 : 0.46), 0.5 * k, 0.1 * q.h, 4);
    f.fill();
    f.fillStyle = '#111';
    f.font = '700 19px "Hind Siliguri"';
    f.textAlign = 'center';
    f.fillText(o.num || 'WB 04 1962', cx, q.y(b ? 0.605 : 0.385));
  }
  return { side: s, ends: e, L: o.L, H: o.H, W: o.W * 2, top: o.top || o.c };
}
/** Moves a geometry and returns it. */
const at = (g, x, y, z) => g.translate(x, y, z);
/**
 * Head and tail lamps on both sides, as parts. fx, fy, fz: place of a headlamp. bx, by, bz: the same for
 * the tail, measured backwards. r: headlamp radius. th: tail lamp height.
 */
function lights(o) {
  const h = [],
    t = [];
  for (const s of [-1, 1]) {
    h.push(at(new THREE.SphereGeometry(o.r || 0.105, 14, 10).scale(0.5, 1, 1), o.fx, o.fy, s * o.fz));
    t.push(at(new THREE.BoxGeometry(0.05, o.th || 0.16, 0.12), -o.bx, o.by, s * o.bz));
  }
  return [
    [mergeGeometries(h), headM],
    [mergeGeometries(t), tailM],
  ];
}
/** One function per kind of vehicle. Each runs once, when that kind is first needed. */
const DEF = {
  // ---- yellow taxi
  taxi() {
    const L = 4.32,
      H = 1.66;
    const body = loft(
        [
          [-2.14, 0.38, 0.74, 0.6, 3],
          [-2.06, 0.31, 0.88, 0.72, 3.4],
          [-1.75, 0.27, 0.97, 0.8, 3.6],
          [-1.2, 0.25, 1.03, 0.845, 3.8],
          [-0.4, 0.25, 1.05, 0.855, 4],
          [0.5, 0.25, 1.05, 0.85, 4],
          [1.05, 0.26, 1.04, 0.83, 3.6],
          [1.6, 0.28, 0.99, 0.78, 3.1],
          [1.95, 0.31, 0.9, 0.7, 2.9],
          [2.1, 0.36, 0.76, 0.56, 2.7],
        ],
        36,
      ),
      cab = loft(
        [
          [-1.42, 0.95, 1.08, 0.62, 3, 0.9],
          [-1.2, 0.95, 1.36, 0.7, 3.2, 0.84],
          [-0.85, 0.95, 1.56, 0.735, 3.4, 0.82],
          [-0.25, 0.95, 1.63, 0.745, 3.5, 0.82],
          [0.25, 0.95, 1.6, 0.74, 3.4, 0.82],
          [0.6, 0.95, 1.42, 0.72, 3.2, 0.86],
          [0.95, 0.95, 1.07, 0.68, 3, 0.95],
        ],
        32,
      );
    // mudguards
    const fend = [];
    for (const s of [-1, 1]) {
      fend.push(
        at(new THREE.SphereGeometry(0.5, 18, 12).scale(1.35, 0.72, 0.36), 1.42, 0.63, s * 0.66),
        at(new THREE.SphereGeometry(0.5, 18, 12).scale(1.25, 0.7, 0.34), -1.38, 0.62, s * 0.68),
      );
    }
    const g = mergeGeometries([
      body,
      cab,
      ...fend.map(f => {
        f = f.clone();
        f.deleteAttribute('uv');
        return f;
      }),
    ]);
    const mat = artMat({
      ...carArt({
        L,
        H,
        W: 0.88,
        c: '#f2b410',
        top: '#f0b00c',
        band: '#1d4a9e',
        by: 0.64,
        win: [
          [
            [-1.08, 1.07],
            [-0.92, 1.44],
            [-0.28, 1.5],
            [-0.28, 1.07],
          ],
          [
            [-0.2, 1.07],
            [-0.2, 1.5],
            [0.34, 1.44],
            [0.68, 1.07],
          ],
        ],
        doors: [-1.0, -0.24, 0.72],
        han: [-0.45, 0.42],
        ax: [-1.36, 1.4],
        txt: 'NO REFUSAL',
        gw: 1.02,
        wt: 1.46,
        wb: 1.1,
      }),
    });
    // chrome: bumpers, lamp rings, mirrors
    const ch = [];
    for (const s of [-1, 1]) {
      ch.push(
        at(new THREE.CylinderGeometry(0.05, 0.05, 1.5, 10).rotateX(1.571), s * 2.17, 0.42, 0),
        at(new THREE.TorusGeometry(0.115, 0.018, 8, 20).rotateY(1.571), 2.0, 0.75, s * 0.59),
        at(new THREE.SphereGeometry(0.09, 10, 8).scale(0.5, 0.8, 1), 0.75, 1.12, s * 0.92),
      );
      for (const u of [-0.4, 0.4]) ch.push(at(new THREE.BoxGeometry(0.07, 0.17, 0.05), s * 2.2, 0.44, u));
    }
    // roof sign
    const sb = new THREE.BoxGeometry(0.2, 0.16, 0.52).translate(-0.1, 1.72, 0);
    return {
      parts: [
        [g, mat],
        [mergeGeometries(ch), chrome],
        ...lights({ fx: 2.0, fy: 0.75, fz: 0.59, bx: 2.12, by: 0.7, bz: 0.52 }),
        [sb, signM],
      ],
      wheels: [1.4, -1.36, 0.31, 0.68, 0.17],
      L,
      W: 1.72,
      H,
      max: 33,
      acc: 7.5,
      grip: 7,
      steer: 0.56,
      mass: 1.1,
    };
  },
  // ---- small hatchback, in several colours
  car() {
    const L = 3.7,
      H = 1.52;
    const g = mergeGeometries([
      loft(
        [
          [-1.84, 0.34, 0.85, 0.66, 3.4],
          [-1.7, 0.25, 1.0, 0.76, 4],
          [-0.6, 0.22, 0.98, 0.8, 4.4],
          [0.6, 0.22, 0.96, 0.8, 4.4],
          [1.3, 0.23, 0.9, 0.76, 3.8],
          [1.75, 0.28, 0.74, 0.66, 3.2],
          [1.84, 0.33, 0.62, 0.56, 3],
        ],
        32,
      ),
      loft(
        [
          [-1.76, 0.9, 1.0, 0.62, 3.4, 0.95],
          [-1.55, 0.9, 1.38, 0.68, 3.6, 0.84],
          [-0.6, 0.9, 1.5, 0.7, 3.8, 0.82],
          [0.1, 0.9, 1.47, 0.7, 3.6, 0.82],
          [0.55, 0.9, 1.25, 0.7, 3.4, 0.88],
          [1.1, 0.88, 0.95, 0.68, 3, 0.95],
        ],
        28,
      ),
    ]);
    const mat = artMat(
      carArt({
        L,
        H,
        W: 0.82,
        c: '#f4f4f2',
        win: [
          [
            [-1.45, 1],
            [-1.35, 1.32],
            [-0.62, 1.4],
            [-0.62, 1],
          ],
          [
            [-0.52, 1],
            [-0.52, 1.4],
            [0.12, 1.37],
            [0.72, 1],
          ],
        ],
        doors: [-1.3, -0.56, 0.74],
        han: [-0.85, 0.0],
        ax: [-1.18, 1.2],
        gw: 1.05,
        wt: 1.38,
        wb: 1.0,
        gt: 0.6,
        plate: '#f4f4f2',
        num: 'WB 02 K 7741',
      }),
    );
    return {
      tint: ['#eceded', '#a9adb0', '#8c1d22', '#2b4a78', '#33363a', '#c8b89a', '#e2e2dc', '#5a6f64'],
      parts: [[g, mat], ...lights({ fx: 1.7, fy: 0.66, fz: 0.55, bx: 1.8, by: 0.8, bz: 0.6, r: 0.12 })],
      wheels: [1.2, -1.18, 0.29, 0.66, 0.17],
      L,
      W: 1.62,
      H,
      max: 36,
      acc: 8,
      grip: 8,
      steer: 0.55,
      mass: 1,
    };
  },
  // ---- the blue car of the race
  rival() {
    const d = DEF.car();
    return { ...d, tint: ['#1467d8'], max: 35.5 };
  },
  // ---- auto rickshaw
  auto() {
    const L = 2.7,
      H = 1.75,
      W = 0.66;
    const g = mergeGeometries([
      loft(
        [
          [-1.3, 0.35, 1.1, 0.58, 5],
          [-1.1, 0.28, 1.12, 0.64, 6],
          [-0.1, 0.26, 0.9, 0.64, 6],
          [0.45, 0.26, 0.85, 0.56, 5],
          [0.95, 0.3, 1.0, 0.36, 3.4],
          [1.25, 0.42, 0.95, 0.2, 2.6],
        ],
        28,
      ),
      loft(
        [
          [-1.32, 1.0, 1.58, 0.6, 5, 0.9],
          [-1.0, 1.05, 1.7, 0.64, 5, 0.88],
          [0.2, 1.45, 1.72, 0.62, 5, 0.9],
          [0.55, 1.0, 1.62, 0.5, 4, 0.9],
          [0.72, 0.95, 1.2, 0.42, 4, 0.95],
        ],
        28,
      ),
    ]);
    const [s, q] = dual(1024, 512),
      m = px(q, 1024, 512, L, H);
    q.fillStyle = '#1d7a3e';
    q.fillRect(0, 0, 1024, 512);
    q.fillStyle = '#f0c419';
    q.fillRect(0, 0, 1024, m.y(1.42));
    q.fillStyle = '#f0c419';
    q.fillRect(0, m.y(0.62), 1024, 20);
    q.fillStyle = '#191511';
    q.fillRect(m.x(-0.72), m.y(1.42), m.x(0.4) - m.x(-0.72), m.y(0.62) - m.y(1.42));
    q.fillStyle = '#5b2d22';
    q.fillRect(m.x(-0.7), m.y(0.95), 130, m.y(0.62) - m.y(0.95));
    q.fillStyle = '#fff';
    q.font = '700 40px "Baloo Da 2"';
    q.fillText('মা', m.x(-1.15), m.y(0.8));
    const [e, f] = cv(1024, 512);
    f.fillStyle = '#1d7a3e';
    f.fillRect(0, 0, 1024, 512);
    f.fillStyle = '#f0c419';
    f.fillRect(0, 0, 1024, m.y(1.42));
    hole(f, () => rr(f, 130, m.y(1.5), 252, m.h * 0.45, 14));
    f.fillStyle = '#f4c81e';
    f.fillRect(700, m.y(0.62), 136, 34);
    f.fillStyle = '#111';
    f.font = '700 22px "Hind Siliguri"';
    f.textAlign = 'center';
    f.fillText('WB 04 G 2210', 768, m.y(0.54));
    f.fillStyle = '#fff';
    f.font = '700 44px "Baloo Da 2"';
    f.fillText('আবার দেখা হবে', 768, m.y(0.85));
    return {
      parts: [
        [g, artMat({ side: s, ends: e, L, H, W: W * 2, top: '#e6b90f' })],
        [
          mergeGeometries([at(new THREE.SphereGeometry(0.11, 14, 10).scale(0.5, 1, 1), 1.24, 0.85, 0)]),
          headM,
        ],
        [
          mergeGeometries(
            [-1, 1].map(k => at(new THREE.BoxGeometry(0.05, 0.12, 0.1), -1.32, 0.75, k * 0.45)),
          ),
          tailM,
        ],
      ],
      wheels: [1.0, -0.95, 0.22, 0.5, 0.12],
      trike: 1,
      L,
      W: 1.3,
      H,
      max: 21,
      acc: 6,
      grip: 8,
      steer: 0.62,
      mass: 0.6,
    };
  },
  // ---- city bus
  bus() {
    const L = 9,
      H = 3.05,
      W = 1.2;
    const g = loft(
      [
        [-4.48, 0.55, 2.6, 1.05, 7],
        [-4.35, 0.42, 2.95, 1.17, 9, 0.95],
        [3.9, 0.42, 2.95, 1.17, 9, 0.95],
        [4.3, 0.45, 2.8, 1.12, 7, 0.93],
        [4.48, 0.55, 2.3, 1.02, 6],
      ],
      40,
    );
    const [s, q] = dual(2048, 700),
      m = px(q, 2048, 700, L, H);
    // stripe of colour c between heights a and b
    const st = (c, a, b) => {
      q.fillStyle = c;
      q.fillRect(0, m.y(b), 2048, (b - a) * m.h);
    };
    st('#f2c21a', 0, 3.1);
    st('#14489c', 0.4, 1.25);
    st('#f7f3e4', 1.25, 1.33);
    st('#c1272d', 0.86, 0.93);
    st('#14489c', 2.5, 2.95);
    for (let i = 0; i < 9; i++) {
      hole(q, () => rr(q, m.x(-4.1 + i * 0.86), m.y(2.38), 0.74 * m.k, 0.86 * m.h, 6));
    }
    q.fillStyle = '#d9d4c4';
    for (let i = 0; i < 9; i++) q.fillRect(m.x(-4.1 + i * 0.86), m.y(1.98), 0.74 * m.k, 5);
    q.fillStyle = '#15120f';
    q.fillRect(m.x(2.95), m.y(2.4), 0.75 * m.k, 1.9 * m.h);
    q.fillStyle = '#ffe9a8';
    q.textAlign = 'center';
    q.font = '700 66px "Baloo Da 2"';
    q.fillText('হাওড়া • ধর্মতলা • গড়িয়াহাট', 1000, m.y(2.62));
    q.fillStyle = '#fff';
    q.font = '400 74px Galada';
    q.fillText('মা মনসা', 820, m.y(0.98) - 6);
    for (const x of [80, 560, 1080, 1400]) {
      q.fillStyle = '#f2c21a';
      for (let k = 0; k < 8; k++) {
        q.beginPath();
        q.ellipse(x + Math.cos(k * 0.785) * 22, m.y(1.06) + Math.sin(k * 0.785) * 22, 14, 6, k * 0.785, 0, 7);
        q.fill();
      }
    }
    for (const a of [-2.7, 2.6]) {
      q.fillStyle = '#0c0c0e';
      q.beginPath();
      q.ellipse(m.x(a), m.y(0.5), 0.62 * m.k, 0.62 * m.h, 0, 0, 7);
      q.fill();
    }
    const [e, f] = cv(1024, 700);
    f.fillStyle = '#f2c21a';
    f.fillRect(0, 0, 1024, 700);
    f.fillStyle = '#14489c';
    f.fillRect(0, 0, 1024, m.y(2.5));
    f.fillRect(0, m.y(1.1), 1024, 300);
    hole(f, () => rr(f, 50, m.y(2.42), 412, 1.05 * m.h, 20));
    hole(f, () => rr(f, 610, m.y(2.3), 316, 0.7 * m.h, 20));
    f.textAlign = 'center';
    f.fillStyle = '#fff';
    f.font = '700 60px "Baloo Da 2"';
    f.fillText('২১৪ হাওড়া', 256, m.y(2.62));
    f.fillStyle = '#ffe15a';
    f.font = '400 58px Galada';
    f.fillText('ধীরে চলুন', 768, m.y(0.78));
    f.fillStyle = '#f4c81e';
    f.fillRect(180, m.y(0.66), 152, 38);
    f.fillStyle = '#111';
    f.font = '700 26px "Hind Siliguri"';
    f.fillText('WB 19 0214', 256, m.y(0.55));
    return {
      parts: [
        [g, artMat({ side: s, ends: e, L, H, W: W * 2, top: '#d9dcd8', inner: 0.55 })],
        [
          mergeGeometries([
            at(new THREE.BoxGeometry(0.12, 0.16, 2.2), 4.52, 0.5, 0),
            at(new THREE.BoxGeometry(0.1, 0.14, 2.1), -4.52, 0.52, 0),
          ]),
          blk,
        ],
        ...lights({ fx: 4.46, fy: 0.92, fz: 0.82, bx: 4.48, by: 0.95, bz: 0.92, r: 0.14, th: 0.3 }),
      ],
      wheels: [2.6, -2.7, 0.48, 1.0, 0.3],
      L,
      W: 2.36,
      H,
      max: 23,
      acc: 3.6,
      grip: 7,
      steer: 0.5,
      mass: 5,
    };
  },
  // ---- one tram car. A tram is two of these, see traffic.js
  tram() {
    const mk = () => {
      const L = 8.6,
        H = 3.15,
        g = loft(
          [
            [-4.28, 0.5, 2.7, 0.75, 6],
            [-4.0, 0.4, 3.0, 1.02, 8, 0.93],
            [4.0, 0.4, 3.0, 1.02, 8, 0.93],
            [4.28, 0.5, 2.7, 0.75, 6],
          ],
          36,
        );
      const [s, q] = dual(2048, 750),
        m = px(q, 2048, 750, L, H);
      q.fillStyle = '#e9e4d4';
      q.fillRect(0, 0, 2048, 750);
      q.fillStyle = '#2467a8';
      q.fillRect(0, m.y(1.3), 2048, 750);
      q.fillRect(0, m.y(2.86), 2048, 0.24 * m.h);
      q.fillStyle = '#f0c32e';
      q.fillRect(0, m.y(1.36), 2048, 12);
      for (let i = 0; i < 8; i++)
        hole(q, () => rr(q, m.x(-3.2 + i * 0.8), m.y(2.5), 0.68 * m.k, 1.02 * m.h, 8));
      for (const x of [-3.95, 3.3]) {
        q.fillStyle = '#17130f';
        q.fillRect(m.x(x), m.y(2.55), 0.62 * m.k, 2.05 * m.h);
      }
      q.fillStyle = '#fff';
      q.textAlign = 'center';
      q.font = '700 78px "Baloo Da 2"';
      q.fillText('কলকাতা ট্রাম  •  CALCUTTA TRAM', 1024, m.y(0.9));
      q.fillStyle = '#111';
      q.fillRect(0, m.y(0.5), 2048, 200);
      const [e, f] = cv(1024, 750);
      f.fillStyle = '#e9e4d4';
      f.fillRect(0, 0, 1024, 750);
      f.fillStyle = '#2467a8';
      f.fillRect(0, m.y(1.3), 1024, 750);
      for (const b of [0, 512]) {
        hole(f, () => rr(f, b + 110, m.y(2.45), 292, 1.0 * m.h, 12));
        f.fillStyle = '#16181a';
        f.fillRect(b + 130, m.y(2.86), 252, 0.32 * m.h);
        f.fillStyle = '#ffd45a';
        f.textAlign = 'center';
        f.font = '700 54px "Baloo Da 2"';
        f.fillText('৫ শ্যামবাজার', b + 256, m.y(2.62));
        f.fillStyle = '#fff';
        f.font = '700 80px "Hind Siliguri"';
        f.fillText('5', b + 256, m.y(0.85));
      }
      return [
        [g, artMat({ side: s, ends: e, L, H, W: 2.08, top: '#b9beba', inner: 0.75 })],
        [
          mergeGeometries([
            at(new THREE.BoxGeometry(5.4, 0.42, 1.5), 0, 0.35, 0),
            ...[-1.6, 1.6].flatMap(x =>
              [-0.72, 0.72].map(z =>
                at(new THREE.CylinderGeometry(0.36, 0.36, 0.1, 18).rotateX(1.571), x, 0.36, z),
              ),
            ),
          ]),
          blk,
        ],
      ];
    };
    const one = mk();
    return {
      parts: [...one, ...lights({ fx: 4.3, fy: 1.0, fz: 0, bx: 4.28, by: 1, bz: 0.5, r: 0.17 })],
      pole: 1,
      wheels: null,
      L: 8.6,
      W: 2.1,
      H: 3.15,
      max: 9,
      acc: 1,
      mass: 30,
    };
  },
  // ---- open truck
  truck() {
    const L = 5.6,
      H = 2.3,
      W = 0.98;
    const g = loft(
      [
        [0.95, 0.5, 2.05, 0.9, 6],
        [1.1, 0.4, 2.22, 0.95, 7, 0.93],
        [2.2, 0.4, 2.2, 0.95, 7, 0.93],
        [2.6, 0.4, 1.4, 0.93, 6],
        [2.78, 0.5, 1.25, 0.85, 5],
      ],
      32,
    );
    const [s, q] = dual(1024, 420),
      m = px(q, 1024, 420, L, H);
    q.fillStyle = '#c8321f';
    q.fillRect(0, 0, 1024, 420);
    hole(q, () => rr(q, m.x(1.32), m.y(2.0), 0.95 * m.k, 0.68 * m.h, 10));
    q.fillStyle = '#f3c22b';
    q.fillRect(0, m.y(1.15), 1024, 12);
    const [e, f] = cv(1024, 420);
    f.fillStyle = '#c8321f';
    f.fillRect(0, 0, 1024, 420);
    hole(f, () => rr(f, 60, m.y(2.02), 392, 0.74 * m.h, 14));
    f.fillStyle = '#ffe15a';
    f.textAlign = 'center';
    f.font = '400 46px Galada';
    f.fillText('দুর্গা দুর্গা', 256, m.y(0.88));
    f.fillStyle = '#f4c81e';
    f.fillRect(196, m.y(0.62), 120, 30);
    const bed = [
      at(new THREE.BoxGeometry(3.7, 0.14, 1.96), -0.95, 0.86, 0),
      at(new THREE.BoxGeometry(5.2, 0.2, 0.8), -0.1, 0.62, 0),
    ];
    for (const k of [-1, 1]) {
      for (let i = 0; i < 3; i++)
        bed.push(at(new THREE.BoxGeometry(3.7, 0.15, 0.05), -0.95, 1.02 + i * 0.2, k * 0.97));
      for (let i = 0; i < 5; i++)
        bed.push(at(new THREE.BoxGeometry(0.08, 0.66, 0.08), -2.7 + i * 0.88, 1.2, k * 1.0));
    }
    for (let i = 0; i < 3; i++)
      bed.push(at(new THREE.BoxGeometry(0.05, 0.15, 1.9), -2.78, 1.02 + i * 0.2, 0));
    return {
      parts: [
        [g, artMat({ side: s, ends: e, L, H, W: W * 2, top: '#b52a19' })],
        [mergeGeometries(bed), wood],
        ...lights({ fx: 2.74, fy: 0.85, fz: 0.66, bx: 2.8, by: 0.75, bz: 0.75, r: 0.12 }),
      ],
      wheels: [1.75, -1.75, 0.36, 0.82, 0.24],
      cargo: [-1, 0.93, 0],
      L,
      W: 1.96,
      H,
      max: 23,
      acc: 4.6,
      grip: 7,
      steer: 0.5,
      mass: 3,
    };
  },
  // ---- hand pulled rickshaw
  rick() {
    const w = [];
    const K = g => w.push(g.index ? g.toNonIndexed() : g);
    K(at(new THREE.BoxGeometry(0.8, 0.1, 0.8), -0.2, 0.85, 0));
    K(at(new THREE.BoxGeometry(0.1, 0.6, 0.8), -0.6, 1.15, 0));
    for (const s of [-1, 1]) {
      const g = new THREE.CylinderGeometry(0.03, 0.03, 2.2, 8).rotateZ(1.571 + 0.08);
      K(at(g, 0.95, 0.9, s * 0.36));
      K(at(new THREE.BoxGeometry(0.8, 0.35, 0.05), -0.2, 1.0, s * 0.4));
      K(at(new THREE.TorusGeometry(0.62, 0.035, 8, 30), -0.2, 0.64, s * 0.52));
      for (let i = 0; i < 6; i++) {
        K(at(new THREE.BoxGeometry(0.03, 1.2, 0.03).rotateZ((i * Math.PI) / 6), -0.2, 0.64, s * 0.52));
      }
    }
    const h = new THREE.CylinderGeometry(0.62, 0.62, 0.9, 16, 1, true, 2.6, 2.2).rotateX(1.571);
    const red = surf(
      new THREE.MeshStandardMaterial({ color: 0x8d1f1a, roughness: 0.7, side: 2 }),
      SF.rubber,
      { own: 1 },
    );
    return {
      parts: [
        [mergeGeometries(w), wood],
        [
          at(h, -0.15, 1.4, 0),
          surf(new THREE.MeshStandardMaterial({ color: 0x1b1b1f, roughness: 0.8, side: 2 }), SF.cloth, {
            own: 1,
          }),
        ],
        [at(new THREE.BoxGeometry(0.6, 0.12, 0.72), -0.22, 0.96, 0), red],
      ],
      wheels: null,
      L: 2.4,
      W: 1.2,
      H: 1.9,
      max: 3,
      acc: 2,
      mass: 0.4,
    };
  },
};
/** Numbers and parts of a kind, such as 'taxi'. Built on first use, then kept. */
export const def = k => T[k] || (T[k] = DEF[k]());
// wheel geometries by size
const wg = {};
// lamps cast no shadow
const shadowOff = new Set([headM, tailM, signM]);
/**
 * Builds one vehicle.
 * @param {string} kind a key of DEF
 * @param {number} i picks the body colour, where the kind has several
 * @returns {THREE.Group} with d (its definition), kind, body (the part that leans and dips) and w (wheels, if any)
 */
export function makeVehicle(kind, i = 0) {
  const d = def(kind),
    G = new THREE.Group();
  G.d = d;
  G.kind = kind;
  const b = (G.body = new THREE.Group());
  G.add(b);
  d.parts.forEach(([g, m], k) => {
    let mat = m;
    // one body material per colour, shared by all vehicles that have it
    if (k == 0 && d.tint) {
      const key = 'tm' + (i % d.tint.length);
      d[key] =
        d[key] ||
        (() => {
          const c = artClone(m);
          c.color.set(d.tint[i % d.tint.length]);
          return c;
        })();
      mat = d[key];
    }
    const e = new THREE.Mesh(g, mat);
    e.castShadow = !shadowOff.has(m);
    e.receiveShadow = true;
    b.add(e);
  });
  if (d.wheels) {
    const [f, r, rad, tr, w] = d.wheels;
    const key = kind == 'bus' ? kind : rad + '';
    wg[key] = wg[key] || wheel(rad, w, kind == 'bus' ? '#c23a2a' : '#d2d2cc');
    G.w = [];
    const pos = d.trike
      ? // p steers, p.m inside it rolls
        [
          [f, 0],
          [r, -tr],
          [r, tr],
        ]
      : [
          [f, -tr],
          [f, tr],
          [r, -tr],
          [r, tr],
        ];
    for (const [x, z] of pos) {
      const p = new THREE.Group(),
        m = new THREE.Mesh(wg[key], wm);
      m.castShadow = true;
      p.position.set(x, rad, z);
      p.add(m);
      p.front = x > 0;
      p.m = m;
      p.rad = rad;
      G.add(p);
      G.w.push(p);
    }
  }
  // trolley pole up to the wire
  if (d.pole) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 3.6, 6).rotateZ(-0.95), blk);
    m.position.set(-1.4, 4.05, 0);
    b.add(m);
  }
  // small parts, only shown close by
  const tg = trim(kind, d);
  if (tg) {
    G.trim = new THREE.Mesh(tg, tm);
    G.trim.receiveShadow = true;
    b.add(G.trim);
  }
  return G;
}
/** Beyond a few car lengths, everything but the painted body becomes one simple mesh. This makes it, once per kind. */
const farGeo = (kind, d) =>
  d.farG ||
  (d.farG = (() => {
    const o = [],
      // add a geometry in a single colour
      put = (g, c) => {
        g = g.index ? g.toNonIndexed() : g.clone();
        for (const k of Object.keys(g.attributes)) if (k != 'position' && k != 'normal') g.deleteAttribute(k);
        const n = g.attributes.position.count,
          q = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) q.set([c.r, c.g, c.b], i * 3);
        g.setAttribute('color', new THREE.BufferAttribute(q, 3));
        o.push(g);
      };
    d.parts.forEach(([g, m], k) => {
      if (k) put(g, m.color);
    });
    if (d.wheels) {
      const [f, r, rad, tr, w] = d.wheels,
        c = new THREE.Color('#1b1b1e'),
        h = new THREE.Color('#b9b9b2');
      for (const [x, z] of d.trike
        ? [
            [f, 0],
            [r, -tr],
            [r, tr],
          ]
        : [
            [f, -tr],
            [f, tr],
            [r, -tr],
            [r, tr],
          ]) {
        put(new THREE.CylinderGeometry(rad, rad, w, 12).rotateX(1.571).translate(x, rad, z), c);
        put(
          new THREE.CylinderGeometry(rad * 0.5, rad * 0.5, w + 0.04, 8).rotateX(1.571).translate(x, rad, z),
          h,
        );
      }
    }
    return o.length ? mergeGeometries(o) : null;
  })());
/**
 * Picks the level of detail. Call every frame.
 * @param {THREE.Group} v from makeVehicle
 * @param {number} dist metres to the camera
 * @param {boolean} night keep the lamps visible far away
 */
export function lod(v, dist, night) {
  // two limits, so that it does not flicker back and forth at one distance
  const far = dist > (v.isFar ? 36 : 42),
    key = far ? (night ? 2 : 1) : 0;
  if (v.lodk === key) return;
  v.lodk = key;
  v.isFar = far;
  if (v.trim) v.trim.visible = !far;
  if (!v.d.wheels || !v.w) return;
  if (far && !v.farM) {
    v.farM = new THREE.Mesh(farGeo(v.kind, v.d), wm);
    v.farM.castShadow = false;
    v.add(v.farM);
  }
  if (v.farM) v.farM.visible = far;
  v.body.children.forEach((m, i) => {
    if (i && m.isMesh && i < v.d.parts.length) {
      const p = v.d.parts[i][1];
      m.visible = !far || (night && shadowOff.has(p));
    }
  });
  for (const p of v.w) p.visible = !far;
}
/** Copy of an art material that keeps its shader changes; clone() alone would lose them. */
function artClone(m) {
  const c = m.clone();
  c.onBeforeCompile = m.onBeforeCompile;
  c.customProgramCacheKey = m.customProgramCacheKey;
  return c;
}
/** Rolls the wheels by dist metres and turns the front ones to steer radians. */
export function spin(v, dist, steer = 0) {
  if (v.w)
    for (const p of v.w) {
      p.m.rotation.z -= dist / p.rad;
      if (p.front) p.rotation.y = steer;
    }
}
/** Lamps get brighter at night, and the head and tail lamps in rain too. Call every frame. */
export function vehLights() {
  const n = U.night.value,
    w = Math.max(n, U.rain.value * 0.6);
  headM.emissiveIntensity = 0.12 + w * 16;
  tailM.emissiveIntensity = 0.15 + w * 7;
  signM.emissiveIntensity = 0.1 + n * 4;
}
export { durga };
