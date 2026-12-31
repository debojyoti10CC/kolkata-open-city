// Rules, missions and life in the street. This file ties the others together.
// Main exports: Game (made once by main.js, which calls update, camera, hud and sound every frame) and
// Pilot (steers a car along a route).
// Where to look: ui() keys and buttons, init() the people at their places, mission() and m1 to m6 the
// story, useCar() and act() the F and E keys, fareTick() taxi fares, update() everything that moves.
//
// Short names on the Game:
//   p    the Player            tr   Traffic             ppl  People          snd  Sound
//   m    the mission being played, or null              next the person to talk to for the next one
//   goal where you must go { x, z, r radius }           pin  the spot you chose on the map
//   route  points [x, z] to follow                      waits  things that until() and sleep() wait for
//   cast the people who speak  hail  someone waving for a taxi               fare the fare being driven
//   cine close-up while talking        shot  a fixed camera        env.st  hour, rain and wetness to aim for
// Elsewhere: x, z metres (z grows to the south), h heading of a car in radians, q an answer from
// nearRoad, st is env.st, dt seconds since the last frame. M is the map, L the landmarks.
import * as THREE from 'three';
import { M, nearRoad, nearDeck, route, fromLL, hash } from './geo.js';
import { U } from './env.js';
import { L } from './landmarks.js';
import { Car, Player } from './player.js';
import { Traffic } from './traffic.js';
import { People, Crowd } from './people.js';
import { durga, lod } from './vehicles.js';
import { Sound } from './audio.js';
import { $, PLACES, mini, Map as PaperMap, drawMap } from './ui.js';
import { MISSIONS, LINES, DAYS } from './story.js';
import { glowTex } from './textures.js';
import { ready, isReady } from './outer.js';
import { Metro } from './metro.js';
// KEY: the name of the saved game in the browser. STEER: the same for the steering choice. cl keeps a number between two limits.
// ang brings an angle into -PI..PI
const KEY = 'kolkata-open-city',
  STEER = KEY + '-gentle-steering',
  TAU = Math.PI * 2,
  cl = THREE.MathUtils.clamp,
  ang = a => Math.atan2(Math.sin(a), Math.cos(a));
/** A goal that stays on a vehicle c, which may be pushed before you reach it. r is the radius in metres. */
const at = (c, r) => ({
  r,
  get x() {
    return c.x;
  },
  get z() {
    return c.z;
  },
});
/** Thrown inside a mission when it is given up or lost. The message says why. */
class Quit extends Error {}
/** The game itself: what you own, what you are doing, and all that moves around you. */
export class Game {
  /** scene, cam and env come from main.js. Q holds the detail settings, such as Q.people and Q.cars. */
  constructor(scene, cam, env, Q) {
    Object.assign(this, { scene, cam, env, Q });
    this.ppl = new People(scene, Q.people + 100);
    this.p = new Player(this, this.ppl);
    this.tr = new Traffic(scene, Q.cars);
    this.crowd = new Crowd(this.ppl, Q.people);
    this.metro = new Metro(this);
    this.snd = new Sound();
    this.tr.honk = a => {
      if (Math.hypot(a.x - this.p.pos.x, a.z - this.p.pos.z) < 50) this.snd.horn(a.kind);
    };
    this.keys = new Set();
    this.touch = { x: 0, y: 0 };
    this.lx = this.ly = 0;
    this.money = 500;
    this.done = 0;
    this.seen = new Set();
    this.route = null;
    this.pin = null;
    this.goal = null;
    this.waits = [];
    this.acts = [];
    this.cars = [];
    this.running = false;
    this.m = null;
    // hours of game time per second: an hour lasts 75 seconds
    this.clock = 1 / 75;
    this.day = 0;
    this.hold = 0;
    this.fares = 0;
    this.talkP = null;
    this.fw = [];
    this.t = 0;
    this.cine = null;
    // ---- the saved game, if there is one
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (s) {
        this.saved = s;
      }
    } catch {}
    // gentle: a held steering key turns the wheel slowly. sx: how far it has turned, -1..1
    this.gentle = false;
    this.sx = 0;
    try {
      this.gentle = localStorage.getItem(STEER) == '1';
    } catch {}
    this.places = PLACES.map(([t, b, la, lo, f], i) => {
      const [x, z] = fromLL(la, lo);
      return { t, b, x, z, f, i, seen: false };
    });
    drawMap();
    this.map = new PaperMap(this);
    this.mg = $('#mini').getContext('2d');
    // ---- the beacon over a goal, and the arrows on the road
    const cg = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true).translate(0, 0.5, 0),
      cm = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { c: { value: new THREE.Color('#ffb02e') }, time: U.time },
        vertexShader: `
            varying vec2 u;
            void main() {
              u=uv;
              gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
            }
          `,
        fragmentShader: `
            varying vec2 u;
            uniform vec3 c;
            uniform float time;
            void main() {
              float a=pow(1.-u.y,2.4)*(.62+.2*sin(time*3.-u.y*9.));
              gl_FragColor=vec4(c*.8,a*.55);
            }
          `,
      });
    this.beacon = new THREE.Mesh(cg, cm);
    this.beacon.visible = false;
    scene.add(this.beacon);
    const s = new THREE.Shape(
      [
        [0, 0.9],
        [1.1, -0.3],
        [1.1, -0.9],
        [0, 0.25],
        [-1.1, -0.9],
        [-1.1, -0.3],
      ].map(p => new THREE.Vector2(...p)),
    );
    this.arrows = new THREE.InstancedMesh(
      new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffc23d, transparent: true, opacity: 0.8, depthWrite: false }),
      14,
    );
    this.arrows.frustumCulled = false;
    this.arrows.count = 0;
    this.arrows.renderOrder = 6;
    scene.add(this.arrows);
    // ---- headlights (hl), and a few real lights that move to the nearest street lamps (pl)
    this.hl = [-1, 1].map(() => {
      const l = new THREE.SpotLight(0xffe2b0, 0, 60, 0.5, 0.65, 1.3);
      scene.add(l, l.target);
      return l;
    });
    this.pl = Array.from({ length: Q.lamps }, () => {
      const l = new THREE.PointLight(0xffa95a, 0, 24, 1.7);
      scene.add(l);
      return l;
    });
    // ---- smoke and dust. sm: i next to use, N how many, p positions, a [opacity, size], v speeds
    const N = 160,
      g = new THREE.BufferGeometry();
    this.sm = {
      i: 0,
      N,
      p: new Float32Array(N * 3),
      a: new Float32Array(N * 2),
      v: Array.from({ length: N }, () => [0, 0, 0, 0]),
    };
    g.setAttribute('position', new THREE.BufferAttribute(this.sm.p, 3));
    g.setAttribute('a', new THREE.BufferAttribute(this.sm.a, 2));
    this.smoke = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { m: { value: glowTex() }, n: U.night },
        vertexShader: `
            attribute vec2 a;
            varying float o;
            void main() {
              o=a.x;
              vec4 p=modelViewMatrix*vec4(position,1.);
              gl_Position=projectionMatrix*p;
              gl_PointSize=a.y*620./-p.z;
            }
          `,
        fragmentShader: `
            uniform sampler2D m;
            uniform float n;
            varying float o;
            void main() {
              gl_FragColor=vec4(vec3(.72,.68,.62)*mix(1.,.25,n),texture2D(m,gl_PointCoord).r*o);
            }
          `,
      }),
    );
    this.smoke.frustumCulled = false;
    scene.add(this.smoke);
    // ---- rubber left on the road. rb: i next to use, N how many, p corners, l last spot of each wheel
    {
      const N = 420,
        g = new THREE.BufferGeometry(),
        I = [];
      this.rb = { N, i: 0, p: new Float32Array(N * 12), l: [null, null] };
      for (let i = 0; i < N; i++) I.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3);
      g.setAttribute('position', new THREE.BufferAttribute(this.rb.p, 3).setUsage(THREE.DynamicDrawUsage));
      g.setIndex(I);
      this.skids = new THREE.Mesh(
        g,
        new THREE.MeshBasicMaterial({
          color: 0x08080a,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      this.skids.frustumCulled = false;
      this.skids.renderOrder = 4;
      scene.add(this.skids);
    }
    // ---- fireworks. fk: i next to use, N how many, p positions, c colours, v [x, y, z speed, seconds left]
    const FN = 1400,
      fg = new THREE.BufferGeometry();
    this.fk = {
      N: FN,
      i: 0,
      p: new Float32Array(FN * 3),
      c: new Float32Array(FN * 3),
      v: new Float32Array(FN * 4),
    };
    fg.setAttribute('position', new THREE.BufferAttribute(this.fk.p, 3));
    fg.setAttribute('color', new THREE.BufferAttribute(this.fk.c, 3));
    this.fire = new THREE.Points(
      fg,
      new THREE.PointsMaterial({
        size: 1.5,
        map: glowTex(),
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.fire.frustumCulled = false;
    scene.add(this.fire);
    this.boats();
    this.ui();
  }
  /**
   * The spot on the nearest road to a latitude and longitude.
   * maxC: smallest road class allowed. off: metres past the edge of the road, on the side of the real place;
   * left out, the middle of the road.
   * Returns { x, z, h heading along the road, q, face heading of a person who looks at the road }.
   */
  ll(la, lo, maxC = 3, off = null) {
    const [x, z] = fromLL(la, lo),
      q = nearRoad(x, z, maxC),
      o = off ?? 0;
    const s = o ? Math.sign((x - q.x) * -q.hz + (z - q.z) * q.hx) || 1 : 0;
    return {
      x: q.x - q.hz * s * ((q.r.w / 2) * Math.sign(o) + o),
      z: q.z + q.hx * s * ((q.r.w / 2) * Math.sign(o) + o),
      h: Math.atan2(-q.hz, q.hx),
      q,
      face: Math.atan2(q.x - (q.x - q.hz * s), q.z - (q.z + q.hx * s)),
    };
  }
  /** Places the people, the tea stall and the trams. Called once, after the landmarks are built. */
  init() {
    const P = L.pandal,
      a = P.road;
    // the spots that the missions use
    this.spot = {
      pandal: { x: P.front[0], z: P.front[1] },
      pandalRoad: { x: a.x, z: a.z, h: Math.atan2(-a.hz, a.hx) },
      howrah: this.ll(22.5838, 88.3431, 3),
      tea: this.ll(22.5762, 88.3637, 3, 1.4),
      writers: this.ll(22.57325, 88.3493, 3),
      montu: this.ll(22.5625, 88.3512, 2, 1.4),
      kumor: this.ll(22.5996, 88.3613, 3, 1),
      ghat: this.ll(22.5683, 88.3405, 2),
      espl: this.ll(22.564, 88.3515, 1),
    };
    // ---- the people at the pandal. W(u, v): u metres across its front, v metres out from it.
    // mk(u, v, looks, heading) puts a person there
    const f = P.ry,
      c = Math.cos(f),
      s = Math.sin(f),
      W = (u, v) => [P.x + c * u + s * v, P.z - s * u + c * v];
    const mk = (u, v, o, r = f) => {
      const [x, z] = W(u, v);
      return this.ppl.add({ x, z, r, ...o });
    };
    // ---- the cast. The names must match those in story.js
    this.cast = {
      'Haru Kaku': mk(-6.6, 12.6, { k: 1, top: '#e9e3d2', bot: '#f4f1e6', skin: '#a26a46' }),
      Mini: mk(6.4, 12.8, { k: 2, top: '#1f7a6d', bot: '#e0922f', skin: '#c08a60', s: 0.95, vis: false }),
      'Shefali-di': this.ppl.add({
        ...this.xz(this.spot.tea),
        r: this.spot.tea.face,
        k: 2,
        top: '#f0ead8',
        bot: '#2456a4',
        skin: '#94603f',
        s: 0.93,
      }),
      Montu: this.ppl.add({
        ...this.xz(this.spot.montu),
        r: this.spot.montu.face,
        k: 0,
        top: '#1467d8',
        bot: '#f0ede4',
        skin: '#c08a60',
        s: 1.02,
      }),
      'Nimai Pal': this.ppl.add({
        ...this.xz(this.spot.kumor),
        r: this.spot.kumor.face,
        k: 1,
        top: '#c9b79a',
        bot: '#d9d2bf',
        skin: '#94603f',
        s: 0.97,
      }),
    };
    this.dress();
    // ---- dancers, and three dhakis with their drums
    this.dance = [];
    for (let i = 0; i < 14; i++) {
      const p = mk((hash(i, 2) - 0.5) * 15, (i % 2 ? 13 : 15) + hash(i, 3) * 3, {
        k: i % 3 ? 2 : 0,
        top: ['#d8437a', '#e8b23a', '#c9553c', '#f2ecdc'][i % 4],
        bot: i % 3 ? ['#c3203a', '#f2ede0', '#d8437a', '#e0922f'][i % 4] : '#f0ebdd',
        mode: i % 4 == 0 ? 1 : 0,
        r: Math.PI + f + (hash(i, 5) - 0.5) * 1.5,
      });
      this.dance.push(p);
    }
    this.dhak = [];
    // eslint-disable-next-line no-unused-vars
    const dm = new THREE.Group();
    for (const u of [-5.2, -3.6, 3.6]) {
      const p = mk(u, 11.6, { k: 1, top: '#c3203a', bot: '#f4f1e6', mode: 1 });
      this.dance.push(p);
      this.dhakDrum(p);
    }
    this.teaStall(this.spot.tea);
    this.tr.initTrams(6);
    this.fareT = 8;
  }
  /** Small things worn by the speaking cast: hair, glasses, scarves, jewellery. */
  dress() {
    // ml(colour, roughness, metalness) makes a material.
    // add(name, f) gives f a function A(shape, material, x, y, z, turn x, turn y, turn z) that adds a piece
    const ml = (c, r = 0.7, m = 0) =>
        new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m }),
      wh = ml(0xe6e2da, 0.95),
      bk = ml(0x15130f, 0.4),
      add = (n, f) => {
        const p = this.cast[n],
          g = new THREE.Group();
        f((geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => {
          const e = new THREE.Mesh(geo, m);
          e.position.set(x, y, z);
          e.rotation.set(rx, ry, rz);
          e.castShadow = true;
          g.add(e);
          return e;
        });
        this.scene.add(g);
        p.acc = g;
      };
    const hair = (A, m, r = 0.1) => {
        const e = A(new THREE.SphereGeometry(r, 20, 14), m, 0, 1.676, -0.025);
        e.scale.set(1.0, 0.95, 1.1);
      },
      specs = (A, m) => {
        for (const s of [-1, 1]) {
          A(new THREE.TorusGeometry(0.024, 0.0032, 6, 20), m, s * 0.033, 1.624, 0.108);
          A(new THREE.BoxGeometry(0.003, 0.004, 0.1), m, s * 0.08, 1.63, 0.055, 0, s * -0.42);
        }
        A(new THREE.BoxGeometry(0.02, 0.004, 0.004), m, 0, 1.628, 0.112);
      };
    const cloth = (A, c) => {
      const m = ml(c, 0.95);
      for (const s of [-1, 1])
        A(new THREE.BoxGeometry(0.085, 0.42, 0.018), m, s * 0.11, 1.19, 0.128, 0.06, 0, s * 0.05);
      A(new THREE.TorusGeometry(0.115, 0.03, 8, 20, Math.PI), m, 0, 1.385, 0.02, -1.45, 0, Math.PI * 0);
    };
    add('Haru Kaku', A => {
      hair(A, wh);
      specs(A, bk);
      for (const s of [-1, 1])
        A(
          new THREE.CapsuleGeometry(0.0075, 0.03, 4, 8),
          wh,
          s * 0.017,
          1.5605,
          0.108,
          0,
          0,
          1.571 + s * -0.28,
        );
      cloth(A, 0xb5282f);
    });
    add('Nimai Pal', A => {
      hair(A, ml(0x8d8a84, 0.95), 0.099);
      specs(A, ml(0xc9a04a, 0.3, 0.8));
      cloth(A, 0xd8cfb8);
    });
    add('Montu', A => {
      for (const s of [-1, 1]) {
        const e = A(new THREE.SphereGeometry(0.03, 14, 10), bk, s * 0.034, 1.624, 0.094);
        e.scale.set(1, 0.8, 0.5);
      }
      A(new THREE.BoxGeometry(0.04, 0.005, 0.005), bk, 0, 1.63, 0.106);
      A(new THREE.TorusGeometry(0.085, 0.006, 6, 24), ml(0xd9a441, 0.3, 0.9), 0, 1.36, 0.03, 1.2);
    });
    add('Mini', A => {
      for (const s of [-1, 1])
        A(new THREE.SphereGeometry(0.011, 10, 8), ml(0xd9a441, 0.3, 0.9), s * 0.09, 1.57, 0.0);
      A(new THREE.TorusGeometry(0.072, 0.005, 6, 24), ml(0xd9a441, 0.3, 0.9), 0, 1.385, 0.02, 1.3);
    });
  }
  /** Just the x and z of o. */
  xz(o) {
    return { x: o.x, z: o.z };
  }
  /** Hangs a feathered drum in front of the person p. */
  dhakDrum(p) {
    const g = new THREE.Group(),
      b = new THREE.Mesh(
        new THREE.CylinderGeometry(0.2, 0.2, 0.62, 18).rotateZ(1.571).scale(1, 1.15, 1.15),
        new THREE.MeshStandardMaterial({ color: 0xe9dcc0, roughness: 0.7 }),
      );
    g.add(b);
    for (const s of [-1, 1]) {
      const r = new THREE.Mesh(
        new THREE.TorusGeometry(0.235, 0.03, 8, 22).rotateY(1.571).translate(s * 0.3, 0, 0),
        new THREE.MeshStandardMaterial({ color: 0xb3122c }),
      );
      g.add(r);
    }
    for (let i = 0; i < 9; i++) {
      const f = new THREE.Mesh(
        new THREE.PlaneGeometry(0.1, 0.62),
        new THREE.MeshStandardMaterial({ color: 0xffffff, side: 2 }),
      );
      f.position.set(0.32, 0.42, (i - 4) * 0.05);
      f.rotation.x = (i - 4) * 0.16;
      g.add(f);
    }
    g.position.set(p.x + Math.sin(p.r) * 0.34, 0.98, p.z + Math.cos(p.r) * 0.34);
    g.rotation.y = p.r;
    this.scene.add(g);
    p.drum = g;
  }
  /** Builds the tea stall behind the spot s. */
  teaStall(s) {
    const g = new THREE.Group(),
      w = new THREE.MeshStandardMaterial({ color: 0x6b4124, roughness: 0.8 }),
      cl2 = new THREE.MeshStandardMaterial({ color: 0x2c6da8, roughness: 0.8, side: 2 }),
      al = new THREE.MeshStandardMaterial({ color: 0xc4c7c8, metalness: 0.9, roughness: 0.3 }),
      cy = new THREE.MeshStandardMaterial({ color: 0xa85a35, roughness: 0.9 });
    // B(material, x, y, z, width, height, depth) adds a box
    const B = (m, x, y, z, a, b, c) => {
      const e = new THREE.Mesh(new THREE.BoxGeometry(a, b, c), m);
      e.position.set(x, y, z);
      e.castShadow = e.receiveShadow = true;
      g.add(e);
    };
    B(w, 0, 0.45, 0, 1.8, 0.9, 0.7);
    for (const x of [-0.95, 0.95]) for (const z of [-0.5, 0.5]) B(w, x, 1.1, z, 0.06, 2.2, 0.06);
    const r = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 1.7), cl2);
    r.rotation.x = -1.4;
    r.position.set(0, 2.25, 0.1);
    r.castShadow = true;
    g.add(r);
    const k = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12).scale(1, 0.85, 1), al);
    k.position.set(-0.5, 1.05, 0);
    g.add(k);
    for (let i = 0; i < 12; i++) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.028, 0.085, 10), cy);
      c.position.set(0.05 + (i % 6) * 0.12, 0.945, -0.12 + ((i / 6) | 0) * 0.16);
      c.castShadow = true;
      g.add(c);
    }
    B(w, 1.7, 0.22, 0.5, 1.1, 0.08, 0.35);
    g.rotation.y = s.face;
    g.position.set(s.x + Math.sin(s.face) * -0.75, 0, s.z + Math.cos(s.face) * -0.75);
    this.scene.add(g);
  }
  /** Three ferries and six country boats, which go up and down the river. */
  boats() {
    this.bt = [];
    const w = new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.8 }),
      wh = new THREE.MeshStandardMaterial({ color: 0xe8e6dc, roughness: 0.6 }),
      bl = new THREE.MeshStandardMaterial({ color: 0x2467a8, roughness: 0.6 }),
      lt = new THREE.MeshStandardMaterial({ color: 0xffe9c0, emissive: 0xffc070, emissiveIntensity: 0 });
    this.boatL = lt;
    // a hull of length l, width b and depth h, with a pointed bow
    const hull = (l, b, h) => {
      const s = new THREE.Shape();
      s.moveTo(-l / 2, -b / 2);
      s.quadraticCurveTo(l * 0.35, -b * 0.6, l / 2, 0);
      s.quadraticCurveTo(l * 0.35, b * 0.6, -l / 2, b / 2);
      return new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false }).rotateX(-Math.PI / 2);
    };
    // the course of the river
    const path = [
      [-1330, 900],
      [-1300, 300],
      [-1250, -300],
      [-1050, -900],
      [-800, -1500],
      [-560, -2050],
    ];
    for (let i = 0; i < 9; i++) {
      const g = new THREE.Group(),
        f = i < 3;
      if (f) {
        g.add(new THREE.Mesh(hull(24, 6.5, 1.8), bl));
        const B = (m, y, a, b, c, x = 0) => {
          const e = new THREE.Mesh(new THREE.BoxGeometry(a, b, c), m);
          e.position.set(x, y, 0);
          g.add(e);
        };
        B(wh, 2.9, 15, 2.2, 5.2, -2);
        B(bl, 4.1, 16, 0.2, 5.8, -2);
        B(wh, 5, 3.4, 1.7, 3.4, 2);
        B(lt, 2.9, 13, 0.7, 5.3, -2);
      } else {
        g.add(new THREE.Mesh(hull(8.5, 1.9, 0.7), w));
        const r = new THREE.Mesh(
          new THREE.CylinderGeometry(0.95, 0.95, 3, 14, 1, true, -1.571, 3.142).rotateX(1.571).rotateY(1.571),
          new THREE.MeshStandardMaterial({ color: 0x9b7b4c, roughness: 0.95, side: 2 }),
        );
        r.rotation.y = 0;
        r.position.set(-1, 0.7, 0);
        g.add(r);
      }
      g.traverse(o => {
        o.castShadow = true;
      });
      this.scene.add(g);
      // g model, f ferry, t 0..1 along the river, o metres off its middle, d direction, sp speed
      this.bt.push({
        g,
        f,
        t: hash(i, 3),
        o: (hash(i, 4) - 0.5) * 190,
        d: i % 2 ? 1 : -1,
        sp: f ? 0.0016 : 0.0006,
      });
    }
    this.bpath = path;
  }
  // ------ interface plumbing
  /** Connects the keyboard, the mouse, the buttons and, on phones, the stick. Called once. */
  ui() {
    const D = document,
      k = this.keys;
    // ---- keyboard
    addEventListener('keydown', e => {
      if (e.target.matches?.('input') && e.code != 'Escape') return;
      const c = e.code;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(c)) e.preventDefault();
      if (e.repeat) return;
      k.add(c);
      if (!this.running) return;
      if (c == 'KeyM') this.mapOpen ? this.closeMap() : this.openMap();
      if (c == 'Escape') {
        if (this.mapOpen) this.closeMap();
        else if (this.paused) this.resume();
        else this.pause();
      }
      if (this.mapOpen || this.paused) return;
      if (this.talkP && (c == 'KeyE' || c == 'Space' || c == 'Enter')) {
        this.talkP();
        return;
      }
      if (c == 'KeyF') this.useCar();
      if (c == 'KeyE') this.act();
      if (this.p.metro) {
        if (c == 'Space') this.metro.space();
        if (c == 'KeyC') this.metro.keyC();
      } else {
        if (c == 'KeyH') this.beep();
        if (c == 'KeyC') this.p.view ^= 1;
      }
      if (c == 'KeyR') this.unstick();
      if (c == 'KeyX' && this.m) this.giveUp();
      if (c == 'KeyT') {
        this.env.st.hour = (this.env.st.hour + 3) % 24;
        this.toast('Three hours later');
      }
    });
    addEventListener('keyup', e => k.delete(e.code));
    addEventListener('blur', () => k.clear());
    // ---- mouse and finger: looking around. lx and ly add up until the camera uses them
    const v = $('#view');
    let d = null;
    v.addEventListener('pointerdown', e => {
      if (this.talkP) {
        this.talkP();
        return;
      }
      d = [e.clientX, e.clientY, e.pointerId];
      if (e.pointerType == 'mouse' && this.running && !this.paused && !this.mapOpen)
        v.requestPointerLock?.()?.catch?.(() => {});
    });
    addEventListener('pointermove', e => {
      if (D.pointerLockElement == v) {
        this.lx += e.movementX * 0.0026;
        this.ly += e.movementY * 0.002;
      } else if (d && d[2] == e.pointerId) {
        this.lx += (e.clientX - d[0]) * 0.006;
        this.ly += (e.clientY - d[1]) * 0.004;
        d[0] = e.clientX;
        d[1] = e.clientY;
      }
    });
    addEventListener('pointerup', e => {
      if (d && d[2] == e.pointerId) d = null;
    });
    // ---- buttons
    $('#mapbtn').onclick = () => this.openMap();
    $('#mapclose').onclick = () => this.closeMap();
    $('#menubtn').onclick = () => this.pause();
    $('#goon').onclick = () => this.resume();
    $('#giveup').onclick = () => {
      this.resume();
      this.giveUp();
    };
    $('#sndbtn').onclick = () => {
      const s = this.snd;
      if (s.on) {
        s.on = false;
        s.c.suspend();
      } else s.start();
      $('#sndbtn').textContent = 'Sound ' + (s.on ? 'on' : 'off');
    };
    const steer = () => ($('#steerbtn').textContent = 'Gentler steering ' + (this.gentle ? 'on' : 'off'));
    $('#steerbtn').onclick = () => {
      this.gentle = !this.gentle;
      steer();
      try {
        localStorage.setItem(STEER, this.gentle ? '1' : '0');
      } catch {}
    };
    steer();
    $('#hour').oninput = e => {
      this.env.st.hour = +e.target.value;
      this.showHour();
    };
    $('#rainbtn').onclick = () => {
      const s = this.env.st;
      s.rainT = s.rainT ? 0 : 0.8;
      $('#rainbtn').textContent = s.rainT ? 'Stop the rain' : 'Make it rain';
    };
    $('#talk').onclick = () => this.talkP?.();
    // ---- phones: the round stick, and buttons that act as keys
    if (matchMedia('(pointer:coarse)').matches) {
      D.body.classList.add('touch');
      const st = $('#stick'),
        n = st.firstElementChild;
      let id = null;
      const mv = e => {
        const r = st.getBoundingClientRect();
        let x = ((e.clientX - r.left) / r.width) * 2 - 1,
          y = ((e.clientY - r.top) / r.height) * 2 - 1;
        const l = Math.max(1, Math.hypot(x, y));
        this.touch.x = x / l;
        this.touch.y = y / l;
        n.style.transform = `translate(${(x / l) * 34}px,${(y / l) * 34}px)`;
      };
      st.onpointerdown = e => {
        id = e.pointerId;
        st.setPointerCapture(id);
        mv(e);
      };
      st.onpointermove = e => {
        if (e.pointerId == id) mv(e);
      };
      st.onpointerup = st.onpointercancel = () => {
        id = null;
        this.touch.x = this.touch.y = 0;
        n.style.transform = '';
      };
      for (const b of D.querySelectorAll('#pad button')) {
        // in the metro the horn button changes the view instead. The key let go is always the one that went down
        let c = b.dataset.k;
        b.onpointerdown = e => {
          e.preventDefault();
          c = b.dataset.k;
          dispatchEvent(new KeyboardEvent('keydown', { code: c }));
        };
        b.onpointerup = b.onpointercancel = () => dispatchEvent(new KeyboardEvent('keyup', { code: c }));
      }
    }
  }
  /** Shows the time on the clock, for example 7:05 pm. */
  showHour() {
    const h = this.env.st.hour,
      H = Math.floor(h) % 24,
      m = Math.floor((h % 1) * 60);
    const s = `${((H + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${H < 12 ? 'am' : 'pm'}`;
    if (this._h != s) {
      this._h = s;
      $('#clock').textContent = s;
      $('#hourl').textContent = s;
    }
  }
  /** A small message for a few seconds. t: bold text. s: the smaller text after it. */
  toast(t, s = '') {
    const e = document.createElement('div');
    e.className = 'toast';
    e.innerHTML = '<b></b><span></span>';
    e.firstChild.textContent = t;
    e.lastChild.textContent = s;
    $('#toasts').append(e);
    setTimeout(() => e.classList.add('out'), 4200);
    setTimeout(() => e.remove(), 4800);
  }
  /** Shows what to do now. Without t it hides the line. */
  obj(t) {
    $('#obj').hidden = !t;
    $('#objt').textContent = t || '';
    $('#objx').textContent = '';
  }
  /** The big title card. a: small line above, t: title, bn: Bengali title, s: line below. */
  card(a, t, bn, s) {
    const c = $('#card');
    c.querySelector('small').textContent = a;
    c.querySelector('h2').textContent = t;
    c.querySelector('em').textContent = bn;
    c.querySelector('p').textContent = s || '';
    c.hidden = false;
    c.classList.remove('go');
    // asking for the size makes the browser start the animation again
    void c.offsetWidth;
    c.classList.add('go');
    clearTimeout(this.cT);
    this.cT = setTimeout(() => (c.hidden = true), 4300);
  }
  /** Goes dark, runs f, and comes back. */
  async fade(f) {
    $('#fade').classList.add('on');
    try {
      await this.sleep(0.55);
      await f?.();
      await this.sleep(0.25);
    } finally {
      // whatever went wrong, never leave the player in the dark
      $('#fade').classList.remove('on');
    }
  }
  /** Opens the city map, which also stops the game. */
  openMap() {
    if (!this.running || this.talkP || this.metro.busy) return;
    document.exitPointerLock?.();
    this.mapOpen = true;
    this.map.open();
  }
  /** Closes the city map. */
  closeMap() {
    this.mapOpen = false;
    $('#map').hidden = true;
  }
  /** Opens the pause menu. */
  pause() {
    if (!this.running) return;
    document.exitPointerLock?.();
    this.paused = true;
    $('#pause').hidden = false;
    $('#giveup').hidden = !this.m;
    $('#hour').value = this.env.st.hour;
    $('#hour').disabled = !!this.m;
    $('#log').textContent =
      `Part ${Math.min(this.done + 1, MISSIONS.length)} of ${MISSIONS.length}. ${this.seen.size} of ${PLACES.length} places found. ${this.fares} fares driven.`;
  }
  /** Closes the pause menu. */
  resume() {
    this.paused = false;
    $('#pause').hidden = true;
  }
  /** Saves the game in this browser. Nothing happens if storage is blocked. */
  save() {
    try {
      localStorage.setItem(
        KEY,
        JSON.stringify({
          who: this.p.who,
          money: this.money,
          done: this.done,
          seen: [...this.seen],
          fares: this.fares,
        }),
      );
    } catch {}
  }
  /** Adds n rupees (or takes them, if below 0), says why, and saves. */
  pay(n, why) {
    this.money += n;
    $('#money').textContent = '₹' + this.money.toLocaleString('en-IN');
    if (why) this.toast((n < 0 ? '−₹' : '+₹') + Math.abs(n).toLocaleString('en-IN'), why);
    this.save();
  }
  /** Whatever is moving you: car, tram or your own feet. It has x and z. */
  me() {
    return this.p.pos;
  }
  /** Which way you face, in radians clockwise from north, for the maps. */
  heading() {
    const c = this.p.car || this.p.tram?.cars[0];
    return c ? Math.atan2(Math.cos(c.h), Math.sin(c.h)) : Math.atan2(Math.sin(this.p.r), -Math.cos(this.p.r));
  }
  /** True when no mission, talk or fare is going on. */
  free() {
    return !this.m && !this.busy && !this.fare;
  }
  /** The coloured dots for both maps. See the top of ui.js for what a mark is. */
  marks() {
    const o = [];
    if (this.goal) o.push({ x: this.goal.x, z: this.goal.z, c: '#f08c00', r: 7, pin: 1 });
    else if (this.next && !this.m) o.push({ x: this.next.x, z: this.next.z, c: '#c2185b', r: 7, pin: 1 });
    if (this.pin) o.push({ ...this.pin, c: '#2a7de1', r: 6, pin: 1 });
    if (!this.p.car && this.taxi) o.push({ x: this.taxi.x, z: this.taxi.z, c: '#f2b410', r: 5 });
    if (this.hail) o.push({ x: this.hail.x, z: this.hail.z, c: '#1c9b5e', r: 5 });
    return o;
  }
  /** Sets a route to x, z. */
  setPin(x, z) {
    this.pin = { x, z };
    this.reroute(true);
  }
  /** Finds the way to the goal, or else to the pin. */
  reroute(f) {
    const g = this.goal || this.pin;
    if (!g) {
      this.route = null;
      this.arrows.count = 0;
      return;
    }
    const m = this.me();
    this.route = route(m.x, m.z, g.x, g.z, false, m.y || 0);
    if (this.route.length) this.route.push([g.x, g.z, 0]);
    this.rt = 0;
  }
  /** Puts you in your car on the road nearest to x, z. */
  warp(x, z, h) {
    const q = nearRoad(x, z, 3);
    const c = this.p.car || this.taxi;
    // a quarter of the width to the left, to keep left
    const o = q.r.w * 0.24;
    // eslint-disable-next-line no-unused-vars
    const H = h ?? Math.atan2(-q.hz, q.hx);
    this.p.leave();
    this.p.tram = null;
    this.metro.quit();
    c.x = q.x + q.hz * o;
    c.z = q.z - q.hx * o;
    c.h = Math.atan2(-q.hz, q.hx);
    c.vf = c.vl = c.yr = 0;
    // nearRoad knows only the street, so this is also the way down from a flyover
    c.y = c.vy = c.tilt = 0;
    c.pose();
    this.p.enter(c);
    this.p.sy = undefined;
    // a camera this far off jumps to its place instead of gliding
    this.p.cam.set(1e6, 0, 0);
    this.clear(c.x, c.z, 14);
    this.reroute();
  }
  /** The same from the map. Far away, the screen goes dark until the streets there are drawn. */
  async travel(x, z) {
    if (this.metro.busy) return;
    if (!nearRoad(x, z, 3)) return this.toast('No road there', 'Pick a spot nearer to a street');
    if (isReady(x, z)) return this.warp(x, z);
    await this.metro.dark(async () => {
      this.warp(x, z);
      await ready(x, z);
    });
  }
  /** Removes traffic within r metres of x, z. */
  clear(x, z, r) {
    for (const a of [...this.tr.a]) if (Math.hypot(a.x - x, a.z - z) < r) this.tr.drop(a);
  }
  /** The R key: back to the nearest road. */
  unstick() {
    if (this.p.metro) {
      this.metro.leave();
      return;
    }
    const m = this.me(),
      // out in the open country there may be no road near: then it is back to the start
      q = nearRoad(m.x, m.z, 3) || this.spot.pandalRoad;
    if (this.p.car) {
      this.warp(q.x, q.z);
    } else {
      this.p.x = q.x;
      this.p.z = q.z;
      this.p.y = this.p.b.y = 0;
    }
  }
  // ------ start
  /** Starts playing. who: 'm' or 'f'. cont: go on with the saved game. */
  async begin(who, cont) {
    const s = cont && this.saved;
    this.p.dress(s ? s.who : who);
    if (s) {
      this.money = s.money;
      this.done = s.done;
      s.seen.forEach(i => {
        this.seen.add(i);
        this.places[i] && (this.places[i].seen = true);
      });
      this.fares = s.fares || 0;
    }
    // ---- the taxi waits beside the pandal
    const r = this.spot.pandalRoad;
    this.taxi = new Car(this.scene, 'taxi', r.x + r.h * 0, r.z, r.h);
    this.cars.push(this.taxi);
    const q = L.pandal.road;
    const lo = q.r.w * 0.25;
    this.taxi.x += q.hz * lo + q.hx * 7;
    this.taxi.z += -q.hx * lo + q.hz * 7;
    this.taxi.pose();
    // ---- you, in front of it
    const f = this.spot.pandal;
    this.p.x = f.x;
    this.p.z = f.z;
    this.p.r = L.pandal.ry + Math.PI;
    this.p.yaw = this.p.r;
    this.p.cam.set(1e6, 0, 0);
    this.running = true;
    document.body.classList.add('play');
    this.cast.Mini.vis = this.done > 0;
    this.pay(0);
    this.setNext();
    const M0 = MISSIONS[this.done] || MISSIONS.at(-1);
    this.day = M0.day;
    this.env.st.hour = this.done >= MISSIONS.length ? 18 : M0.h - 0.1;
    $('#day').textContent = DAYS[this.day];
    const todo =
      this.done >= MISSIONS.length
        ? 'The story is told. The city is yours'
        : M0.who == 'Haru Kaku'
          ? 'Find Haru Kaku outside the pandal'
          : `Find ${M0.who}. The map shows where`;
    this.card(DAYS[this.day], 'Kolkata', 'কলকাতা', todo);
    this.hint();
  }
  /** Reminds you of the controls. */
  hint() {
    this.toast(
      document.body.classList.contains('touch')
        ? 'Stick to move, buttons to act'
        : 'WASD to move, F for vehicles, E to talk, M for the map',
      'Esc for time, weather and sound',
    );
  }
  /** Finds who has the next mission. */
  setNext() {
    const m = MISSIONS[this.done];
    if (!m) {
      this.next = null;
      return;
    }
    const c = this.cast[m.who];
    this.next = { x: c.x, z: c.z, m };
  }
  // ------ mission language: a mission reads from top to bottom, and "await" waits for you to do it
  /** Waits until f() is true. Throws Quit if the mission is given up first. */
  until(f) {
    return new Promise((res, rej) => this.waits.push({ f, res, rej, m: this.m }));
  }
  /** Waits s seconds of game time. Goes on even if the mission is given up. */
  sleep(s) {
    const e = this.t + s;
    return new Promise(res => this.waits.push({ f: () => this.t >= e, res, rej: res, m: null }));
  }
  /**
   * Sends you to x, z and waits until you are within r metres. text: what to show.
   * o.stop: you must also stand almost still. o.car: you must be in this car.
   */
  async go(x, z, r, text, o = {}) {
    this.goal = { x, z, r };
    this.obj(text);
    this.reroute();
    try {
      await this.until(() => {
        const m = this.me();
        return (
          Math.hypot(m.x - x, m.z - z) < r &&
          (!o.stop || Math.abs(this.p.car?.vf || 0) < 2.2) &&
          (!o.car || this.p.car === o.car)
        );
      });
    } finally {
      this.goal = null;
      this.route = null;
      this.arrows.count = 0;
    }
    this.snd.blip();
  }
  /** Plays lines of dialogue, each [name, text], with a close-up of whoever speaks. */
  async talk(lines) {
    this.busy = true;
    $('#talk').hidden = false;
    document.body.classList.add('talking');
    for (const [n, t] of lines) {
      // this.extra: speakers who are not in the cast
      const c = this.cast[n] || this.extra?.[n];
      $('#talk b').textContent = n;
      const p = $('#talk p');
      p.textContent = t;
      if (c && c.vis !== false) {
        this.cine = { p: c, t: 0, s: hash(t.length, 1) > 0.5 ? 1 : -1 };
        c.mode = 1;
        const me = this.p;
        if (!me.car) {
          c.r = Math.atan2(me.x - c.x, me.z - c.z);
        }
      }
      this.snd.blip();
      await new Promise(r => {
        const e = this.t + 0.25;
        this.talkP = () => {
          if (this.t > e) r();
        };
        // auto is set by the tests: go on by itself after this many seconds
        if (this.auto) this.waits.push({ f: () => this.t > e + this.auto, res: r, rej: r, m: null });
      });
      if (c) c.mode = 0;
    }
    this.talkP = null;
    this.cine = null;
    this.busy = false;
    $('#talk').hidden = true;
    document.body.classList.remove('talking');
  }
  /** Plays the mission m (from MISSIONS) from its first line to its reward, or until it is given up. */
  async mission(m) {
    this.m = m;
    const st = this.env.st;
    try {
      this.next = null;
      this.pin = null;
      this.hail = null;
      $('#day').textContent = DAYS[m.day];
      await this.talk(LINES[m.id]);
      this.card(`Part ${m.day + 1}`, m.t, m.bn, m.sum);
      // runs m1(), m2() ...
      await this[m.id](st);
      this.done++;
      this.m = null;
      this.obj();
      this.snd.good();
      this.save();
      this.setNext();
      // ---- on to the next day
      if (this.done < MISSIONS.length) {
        const n = MISSIONS[this.done];
        await this.sleep(2.6);
        if (!this.m)
          await this.fade(() => {
            this.env.st.hour = n.h - 0.1;
            this.env.st.rainT = 0;
            this.env.st.wetT = 0;
            $('#day').textContent = DAYS[n.day];
            this.day = n.day;
          });
        this.toast(DAYS[n.day], `${n.who} is looking for you`);
      }
      // ---- given up or lost: put everything back. Real errors go on to the console
    } catch (e) {
      if (!(e instanceof Quit)) throw e;
      this.m = null;
      this.obj();
      this.goal = null;
      this.route = null;
      this.arrows.count = 0;
      st.rainT = 0;
      st.wetT = 0;
      this.snd.bad();
      this.toast(m.t, e.message || 'Another time, then');
      this.setNext();
    } finally {
      this.busy = false;
      this.meter();
      this.cleanup?.();
      this.cleanup = null;
      this.tr.jam = 1;
    }
  }
  /** Ends the mission. why: the reason shown, if it was lost. */
  giveUp(why) {
    if (!this.m) return;
    const m = this.m;
    for (const w of this.waits.filter(w => w.m == m)) w.rej(new Quit(why || ''));
    this.waits = this.waits.filter(w => w.m != m);
  }
  /** The bar on the screen. l: name, v: 0..1, c: colour. Without values it is hidden. */
  meter(l, v, c) {
    const e = $('#meter');
    e.hidden = l === undefined;
    if (l === undefined) return;
    $('#ml').textContent = l;
    $('#mb').style.width = cl(v, 0, 1) * 100 + '%';
    $('#mb').style.background = c || '#f2b410';
  }
  /** Puts a car you may drive on the street and returns it. i picks its colour. */
  own(kind, x, z, h, i = 0) {
    const c = new Car(this.scene, kind, x, z, h, i);
    this.cars.push(c);
    this.clear(x, z, 12);
    return c;
  }
  /** Removes the car c, and puts you out of it first. */
  rm(c) {
    if (this.p.car === c) this.p.leave();
    const i = this.cars.indexOf(c);
    if (i >= 0) {
      this.cars.splice(i, 1);
      c.dispose();
    }
  }
  /** Waits until you are in your taxi. If it is more than 60 m away it is brought to you. */
  async inTaxi() {
    if (this.p.car !== this.taxi) {
      const m = this.me();
      if (Math.hypot(this.taxi.x - m.x, this.taxi.z - m.z) > 60) {
        const q = nearRoad(m.x, m.z, 3);
        this.taxi.x = q.x;
        this.taxi.z = q.z;
        this.taxi.h = Math.atan2(-q.hz, q.hx);
        this.taxi.vf = 0;
        this.taxi.pose();
        this.clear(q.x, q.z, 10);
      }
      this.obj('Get in the taxi');
      this.goal = at(this.taxi, 2.4);
      await this.until(() => this.p.car === this.taxi);
      this.goal = null;
    }
  }
  /** Mission 1: fetch Mini from Howrah Station. */
  async m1(st) {
    await this.inTaxi();
    const h = this.spot.howrah;
    const mini = this.cast.Mini,
      home = { x: mini.x, z: mini.z, r: mini.r };
    mini.x = h.x - h.q.hz * (h.q.r.w / 2 + 1.5);
    mini.z = h.z + h.q.hx * (h.q.r.w / 2 + 1.5);
    mini.vis = true;
    // cleanup runs when a mission ends in any way
    this.cleanup = () => {
      Object.assign(mini, home);
      mini.vis = this.done > 0;
    };
    await this.go(h.x, h.z, 9, 'Drive to Howrah Station', { stop: 1, car: this.taxi });
    await this.talk(LINES.m1b);
    mini.vis = false;
    const r = this.spot.pandalRoad;
    await this.go(r.x, r.z, 9, 'Take Mini over the bridge to the pandal', { stop: 1, car: this.taxi });
    Object.assign(mini, home);
    mini.vis = true;
    this.cleanup = null;
    await this.talk(LINES.m1c);
    this.pay(500, 'From Haru Kaku, for petrol');
  }
  /** Mission 2: carry tea to Writers' Building without spilling it. */
  async m2() {
    await this.inTaxi();
    const w = this.spot.writers;
    // tea: how much is left, 0..1. T: seconds left
    let tea = 1,
      T = 360;
    const c = this.taxi;
    let pv = c.vf,
      // eslint-disable-next-line no-unused-vars
      ph = c.yr;
    // tick runs on every frame. a: braking or speeding up, l: cornering, both in m/s2
    const tick = dt => {
      const a = Math.abs(c.vf - pv) / Math.max(dt, 0.001),
        l = Math.abs(c.yr * c.vf);
      pv = c.vf;
      let s = Math.max(0, a - 9) * 0.004 + Math.max(0, l - 7) * 0.012;
      tea -= s * dt * 1.3;
      if (c.hit > 2) tea -= c.hit * 0.008;
      T -= dt;
      this.meter('Tea', tea, tea < 0.35 ? '#c62828' : '#b5713a');
      $('#objx').textContent = Math.ceil(T) + ' s';
      if (tea <= 0) this.giveUp('The tea is on the floor mat');
      if (T <= 0) this.giveUp('The tea went cold');
    };
    this.tick = tick;
    try {
      await this.go(w.x, w.z, 9, 'Tea to Writers’ Building. Drive gently', { stop: 1, car: c });
    } finally {
      this.tick = null;
    }
    this.meter();
    await this.talk(LINES.m2c);
    this.pay(1000 + Math.round(tea * 10) * 100, `${Math.max(1, Math.round(tea * 5))} full cups of five`);
  }
  /** Mission 3: race Montu round the Maidan. */
  async m3() {
    await this.inTaxi();
    const s = this.spot.espl,
      // the gates
      LLs = [
        [22.5572, 88.351],
        [22.5528, 88.3503],
        [22.5575, 88.3478],
        [22.5625, 88.3462],
        [22.564, 88.3515],
      ].map(([a, b]) => this.ll(a, b, 1));
    await this.go(s.x, s.z, 9, 'Line up at Esplanade', { stop: 1, car: this.taxi });
    // ---- the whole way round, for Montu to follow
    const full = [];
    let p = s;
    for (const q of LLs) {
      const r = route(p.x, p.z, q.x, q.z);
      full.push(...(full.length ? r.slice(1) : r));
      p = q;
    }
    // ---- both cars on the line, side by side
    const t = this.taxi,
      d = Math.atan2(-(full[3][1] - full[0][1]), full[3][0] - full[0][0]);
    t.h = d;
    t.vf = t.vl = 0;
    t.x = s.x;
    t.z = s.z;
    t.pose();
    this.p.sy = undefined;
    const lx = -Math.sin(d) * 3.1,
      lz = -Math.cos(d) * 3.1;
    const R = this.own('rival', s.x + lx, s.z + lz, d);
    R.ap = new Pilot(full, 27);
    R.ap.off = 0;
    this.cleanup = () => this.rm(R);
    this.tr.jam = 0.45;
    for (const a of [...this.tr.a]) if (Math.hypot(a.x - s.x, a.z - s.z) < 60) this.tr.drop(a);
    this.freeze = true;
    for (const n of ['3', '2', '1']) {
      this.big(n);
      this.snd.blip();
      await this.sleep(0.8);
    }
    this.freeze = false;
    this.big('Go');
    R.go = true;
    // k: your next gate. R.k: Montu's
    let done = 0,
      k = 0;
    this.tick = () => {
      // left(o, i): metres still to go for car o from gate i
      const left = (o, i) => {
        let l = 0,
          a = o;
        for (let j = i; j < LLs.length; j++) {
          l += Math.hypot(LLs[j].x - a.x, LLs[j].z - a.z);
          a = LLs[j];
        }
        return l;
      };
      while (R.k < LLs.length && Math.hypot(R.x - LLs[R.k].x, R.z - LLs[R.k].z) < 22) R.k++;
      const me = left(t, k),
        he = left(R, Math.min(R.k, LLs.length));
      const ahead = he - me;
      $('#objx').textContent = ahead > 0 ? '1st' : '2nd';
      // Montu slows down when he is ahead, and hurries when he is behind
      R.ap.max = ahead < -90 ? 13 : ahead < -35 ? 18 : cl(25 + ahead * 0.05, 18, 34);
      if (R.k >= LLs.length && k < LLs.length - 0 && !done) this.giveUp('Montu got there first');
    };
    R.k = 0;
    try {
      for (; k < LLs.length; k++)
        await this.go(
          LLs[k].x,
          LLs[k].z,
          15,
          k == LLs.length - 1 ? 'Finish at Esplanade' : `Round the Maidan, gate ${k + 1} of ${LLs.length}`,
          { car: t },
        );
      done = 1;
    } finally {
      this.tick = null;
      this.freeze = false;
    }
    this.big('1st');
    await this.sleep(1.4);
    await this.talk(LINES.m3w);
    this.pay(5000, 'Montu, counting it twice');
  }
  /** Mission 4: drive the goddess from Kumortuli to the pandal, gently. */
  async m4() {
    const k = this.spot.kumor,
      q = k.q,
      G = this.spot.pandalRoad;
    const rt = route(q.x, q.z, G.x, G.z),
      pt = new Pilot(rt),
      A = pt.at(5, 0, 0),
      tk = this.own('truck', A[0], A[1], A[2]);
    // move the taxi out of the way of the truck
    {
      const t = this.taxi,
        fx = Math.cos(A[2]),
        fz = -Math.sin(A[2]);
      if (this.p.car !== t && Math.hypot(t.x - tk.x, t.z - tk.z) < 24) {
        const n = nearRoad(A[0] - fx * 13, A[1] - fz * 13, 3);
        t.x = n.x;
        t.z = n.z;
        t.h = Math.atan2(-n.hz, n.hx);
        t.vf = t.vl = 0;
        t.pose();
      }
    }
    const d = durga();
    d.scale.setScalar(0.36);
    d.position.set(-1, 0.95, 0);
    d.rotation.y = Math.PI / 2;
    tk.v.body.add(d);
    // ok: she has arrived, so the truck is already gone
    let ok = 0;
    this.cleanup = () => {
      if (!ok) this.rm(tk);
    };
    this.goal = at(tk, 3);
    this.obj('Get in the truck');
    await this.until(() => this.p.car === tk);
    // hp: how whole she is, 0..1. Hard corners, brakes and knocks harm her
    let hp = 1;
    let pv = 0;
    this.tick = dt => {
      const a = Math.abs(tk.vf - pv) / Math.max(dt, 0.001);
      pv = tk.vf;
      hp -= Math.max(0, Math.abs(tk.yr * tk.vf) - 8) * 0.006 * dt + Math.max(0, a - 13) * 0.0015 * dt;
      if (tk.hit > 2.5) hp -= tk.hit * 0.009;
      this.meter('The goddess', hp, hp < 0.35 ? '#c62828' : '#e0922f');
      if (hp <= 0) this.giveUp('Nimai Pal is crying');
    };
    const r = this.spot.pandalRoad;
    try {
      await this.go(r.x, r.z, 10, 'Bring her to the pandal. Nothing sudden', { stop: 1, car: tk });
    } finally {
      this.tick = null;
    }
    this.meter();
    await this.fade(() => {
      ok = 1;
      this.p.leave();
      this.rm(tk);
      const f = this.spot.pandal;
      this.p.x = f.x;
      this.p.z = f.z;
      this.p.r = this.p.yaw = L.pandal.ry + Math.PI;
      this.taxi.x = r.x + q.hx * 0 + L.pandal.road.hx * 8;
      this.taxi.z = r.z + L.pandal.road.hz * 8;
      this.taxi.h = r.h;
      this.taxi.pose();
      this.p.cam.set(1e6, 0, 0);
    });
    await this.talk(LINES.m4c);
    this.pay(8000, 'The para passed a hat round');
  }
  /** Mission 5: fetch three dhakis in the rain. */
  async m5(st) {
    st.rainT = 1;
    st.wetT = 1;
    await this.inTaxi();
    const S = [
      ['Bishu', 'near Sealdah', 22.5672, 88.368],
      ['Kesto', 'at Bowbazar', 22.569, 88.359],
      ['Gopal', 'on Park Street', 22.553, 88.354],
    ].map(a => ({ n: a[0], w: a[1], ...this.ll(a[2], a[3], 2) }));
    const men = S.map(s => {
      const p = this.ppl.add({
        k: 1,
        top: '#c3203a',
        bot: '#f4f1e6',
        x: s.x - s.q.hz * (s.q.r.w / 2 + 1.2),
        z: s.z + s.q.hx * (s.q.r.w / 2 + 1.2),
        mode: 1,
      });
      return p;
    });
    this.cleanup = () => men.forEach(p => this.ppl.remove(p));
    // T: seconds left. fl: seconds until the next lightning
    let T = 870,
      fl = 5;
    this.tick = dt => {
      T -= dt;
      fl -= dt;
      if (fl < 0) {
        fl = 6 + Math.random() * 10;
        st.flash = 0.35;
        this.snd.thunder();
      }
      $('#objx').textContent = Math.floor(T / 60) + ':' + String(Math.floor(T % 60)).padStart(2, '0');
      if (T <= 0) this.giveUp('The sandhi puja began without drums');
    };
    try {
      for (let i = 0; i < 3; i++) {
        await this.go(S[i].x, S[i].z, 10, `Fetch ${S[i].n} ${S[i].w} (${i + 1} of 3)`, {
          stop: 1,
          car: this.taxi,
        });
        men[i].vis = false;
        this.toast(S[i].n + ' is in, with drum', 'Mind the feathers');
      }
      const r = this.spot.pandalRoad;
      await this.go(r.x, r.z, 9, 'Drums to the pandal', { stop: 1, car: this.taxi });
    } finally {
      this.tick = null;
    }
    this.extra = { 'Dhaki Bishu': this.dance.at(-1) };
    await this.talk(LINES.m5c);
    this.pay(6000, 'The last of the twenty thousand');
    st.rainT = 0;
  }
  /** Mission 6: lead the procession to the ghat, slowly. */
  async m6(st) {
    const e = this.spot.espl,
      g = this.spot.ghat;
    let tk;
    // pr: the people walking behind. Each has p.pr: metres along the truck (below 0 is behind it) and to its side
    const pr = [];
    await this.fade(() => {
      const r = route(e.x, e.z, g.x, g.z);
      const h = Math.atan2(-(r[1][1] - r[0][1]), r[1][0] - r[0][0]);
      tk = this.own('truck', e.x, e.z, h);
      const d = durga();
      d.scale.setScalar(0.36);
      d.position.set(-1, 0.95, 0);
      d.rotation.y = Math.PI / 2;
      tk.v.body.add(d);
      this.p.leave();
      this.p.enter(tk);
      this.p.sy = undefined;
      this.p.cam.set(1e6, 0, 0);
      for (let i = 0; i < 26; i++) {
        const p = this.ppl.rand(i % 2 ? 2 : 1);
        p.mode = i % 3 == 0 ? 1 : 0;
        p.pr = [-(5 + (i % 7) * 1.4), ((i % 4) - 1.5) * 1.5];
        p.x = e.x;
        p.z = e.z;
        pr.push(p);
      }
    });
    this.cleanup = () => {
      pr.forEach(p => this.ppl.remove(p));
      this.rm(tk);
    };
    this.tr.jam = 0.35;
    // far: how far the procession is left behind, 0..1
    let far = 0;
    this.tick = dt => {
      const c = Math.cos(tk.h),
        s = -Math.sin(tk.h);
      for (const p of pr) {
        const x = tk.x + c * p.pr[0] - s * p.pr[1],
          z = tk.z + s * p.pr[0] + c * p.pr[1],
          dx = x - p.x,
          dz = z - p.z,
          d = Math.hypot(dx, dz),
          v = Math.min(d * 1.4, 5.5);
        if (d > 0.15) {
          p.x += (dx / d) * v * dt;
          p.z += (dz / d) * v * dt;
          p.r = Math.atan2(dx, dz);
        }
        p.ph += (v * 3.5 + 2) * dt;
        p.amp = 0.35 + Math.min(0.8, v * 0.25);
      }
      const sp = Math.abs(tk.vf);
      far += sp > 9.5 ? dt * 0.16 : -dt * 0.1;
      far = cl(far, 0, 1);
      this.meter('Procession', 1 - far, far > 0.6 ? '#c62828' : '#e0922f');
      if (far >= 1) this.giveUp('You left the procession behind');
      if (Math.random() < dt * 0.5)
        this.burst(
          tk.x + (Math.random() - 0.5) * 160,
          60 + Math.random() * 30,
          tk.z + (Math.random() - 0.5) * 160,
        );
    };
    try {
      await this.go(g.x, g.z, 11, 'To the ghat, slower than 35 km/h', { stop: 1, car: tk });
    } finally {
      this.tick = null;
    }
    this.meter();
    await this.immerse(tk, pr);
    this.pay(1962, 'For Taxi 1962');
  }
  /** The immersion: the goddess goes into the river, with fireworks. tk is the truck. */
  async immerse(tk, pr) {
    const kk = this.cast['Haru Kaku'],
      mi = this.cast.Mini,
      // eslint-disable-next-line no-unused-vars
      a = { x: kk.x, z: kk.z, r: kk.r },
      // eslint-disable-next-line no-unused-vars
      b = { x: mi.x, z: mi.z, r: mi.r };
    // ---- look in wider and wider circles for the river. W is [x, z, direction x, direction z]
    let W = null;
    for (let r = 20; r < 420 && !W; r += 8)
      for (let k = 0; k < 24; k++) {
        const x = tk.x + Math.cos((k / 24) * TAU) * r,
          z = tk.z + Math.sin((k / 24) * TAU) * r;
        if (M.water.some(w => w[0].length > 200 && ins(x, z, w[0]))) {
          W = [x, z, Math.cos((k / 24) * TAU), Math.sin((k / 24) * TAU)];
          break;
        }
      }
    W = W || [tk.x - 60, tk.z, -1, 0];
    const d = durga();
    d.scale.setScalar(0.62);
    await this.fade(() => {
      this.scene.add(d);
      d.position.set(W[0] + W[2] * 9, -3.2, W[1] + W[3] * 9);
      d.rotation.y = Math.atan2(-W[2], -W[3]);
      this.shot = { p: [W[0] - W[2] * 8, 2.4, W[1] - W[3] * 8], l: d.position, f: 46 };
    });
    let y = 0;
    for (let i = 0; i < 5; i++) {
      this.burst(
        d.position.x + (Math.random() - 0.5) * 70 + W[2] * 50,
        42 + Math.random() * 24,
        d.position.z + (Math.random() - 0.5) * 70 + W[3] * 50,
      );
      await this.sleep(0.5);
    }
    // she sinks, faster and faster
    this.tick = dt => {
      y += dt;
      d.position.y = -3.2 - Math.pow(y / 7, 1.6) * 4.8;
      d.rotation.x = -y * 0.045;
      if (Math.random() < dt * 2)
        this.burst(
          d.position.x + (Math.random() - 0.5) * 90 + W[2] * 50,
          40 + Math.random() * 30,
          d.position.z + (Math.random() - 0.5) * 90 + W[3] * 50,
        );
    };
    await this.sleep(7);
    this.tick = null;
    await this.fade(() => {
      this.scene.remove(d);
      this.shot = null;
      const f = this.spot.pandal,
        r = this.spot.pandalRoad;
      this.p.leave();
      this.p.x = f.x;
      this.p.z = f.z;
      this.p.r = this.p.yaw = L.pandal.ry + Math.PI;
      this.p.cam.set(1e6, 0, 0);
      this.taxi.x = r.x + L.pandal.road.hx * 7;
      this.taxi.z = r.z + L.pandal.road.hz * 7;
      this.taxi.h = r.h;
      this.taxi.vf = 0;
      this.taxi.pose();
    });
    await this.talk(LINES.m6c);
    this.card(
      'Shubho Bijoya',
      'The city is yours',
      'শুভ বিজয়া',
      'Drive fares, ride the tram, find every place',
    );
  }
  /** Huge text in the middle of the screen, such as 3, 2, 1. */
  big(t) {
    const b = $('#big');
    b.textContent = t;
    b.classList.remove('go');
    void b.offsetWidth;
    b.classList.add('go');
  }
  // ------ actions
  /** What the F key would get into: ['own', car], ['ai', traffic vehicle], ['tram', tram] or null. */
  nearCar() {
    const p = this.p;
    let best = null,
      bd = 4.2;
    // f(c, k): c is of sort k. Keep it if it is the nearest
    const f = (c, k) => {
      const d = Math.hypot(c.x - p.x, c.z - p.z) - (c.L || c.d?.L || 4) * 0.3;
      // not the one on the flyover above
      if (d < bd && Math.abs((c.y || 0) - p.y) < 2) {
        bd = d;
        best = [k, c];
      }
    };
    this.cars.forEach(c => c.go || f(c, 'own'));
    this.tr.a.forEach(a => a.kind != 'rick' && f(a, 'ai'));
    this.tr.trams.forEach(t =>
      t.cars.forEach(c => {
        const d = Math.hypot(c.x - p.x, c.z - p.z) - 3;
        if (d < bd - 0.5) {
          bd = d;
          best = ['tram', t];
        }
      }),
    );
    return best;
  }
  /** The horn. Traffic in front makes room. */
  beep() {
    this.snd.horn(this.p.car?.kind || 'taxi');
    if (this.p.car) this.tr.horn(this.p.car);
  }
  /** The F key: get in, get out, or ride a tram. */
  useCar() {
    const p = this.p;
    if (this.freeze || this.talkP || this.metro.busy) return;
    if (p.metro) return this.metro.keyF();
    if (p.tram) {
      const c = p.tram.cars[0];
      p.tram = null;
      p.x = c.x - Math.sin(c.h) * 2.4;
      p.z = c.z - Math.cos(c.h) * 2.4;
      p.b.vis = true;
      p.cam.set(1e6, 0, 0);
      return;
    }
    if (p.car) {
      if (Math.abs(p.car.vf) > 5) {
        this.toast('Slow down first');
        return;
      }
      p.leave();
      return;
    }
    const n = this.nearCar();
    if (!n) return;
    const [k, c] = n;
    if (k == 'own') p.enter(c);
    else if (k == 'tram') {
      p.tram = c;
      p.b.vis = false;
      this.snd.horn('tram');
      this.toast('Tram to wherever it goes', 'Oldest running tramway in Asia. F to hop off');
    } else {
      // ---- borrow a vehicle from the traffic: it gets the full driving model
      const i = this.tr.a.indexOf(c);
      this.tr.a.splice(i, 1);
      const n2 = new Car(this.scene, c.kind, c.x, c.z, c.h, 0, c.v);
      n2.y = c.y;
      n2.tilt = c.tilt;
      this.cars.push(n2);
      p.enter(n2);
      this.toast('Borrowed', 'The owner is having tea');
    }
  }
  /** The E key: talk to the person with the next mission. */
  act() {
    const p = this.p;
    if (this.talkP || this.busy) return;
    if (p.metro) return void (p.metro.st && this.metro.leave());
    const d = this.metro.door();
    if (d) {
      if (this.free()) this.metro.enter(d);
      return;
    }
    if (
      this.next &&
      !this.m &&
      !this.fare &&
      Math.hypot(p.pos.x - this.next.x, p.pos.z - this.next.z) < (p.car ? 9 : 4) &&
      Math.abs(p.car?.vf || 0) < 3
    ) {
      this.mission(this.next.m);
      return;
    }
    if (this.near && !this.near.seen) this.find(this.near);
  }
  /** You found the place p: a card, a postcard and 200 rupees. */
  find(p) {
    p.seen = true;
    this.seen.add(p.i);
    this.snd.good();
    this.card('Found', p.t, p.b, p.f);
    this.pay(200, `Postcard ${this.seen.size} of ${PLACES.length}`);
  }
  // ------ fares
  /** Taxi fares, on every frame: someone waves, you stop beside them, the time runs. */
  fareTick(dt) {
    const p = this.p;
    if (this.m || this.busy || p.car?.kind != 'taxi') {
      if (this.hail && !this.fare) {
        this.hail.mode = 0;
        this.hail = null;
      }
      return;
    }
    if (this.fare) {
      const f = this.fare;
      f.T -= dt;
      // f.T: seconds left for a tip
      $('#objx').textContent = Math.ceil(Math.max(0, f.T)) + ' s';
      return;
    }
    if (!this.hail) {
      this.fareT -= dt;
      // ---- pick somebody on the footpath, 25 to 90 m away
      if (this.fareT < 0) {
        const c = this.crowd.w.filter(q => {
          const d = Math.hypot(q.x - p.car.x, q.z - p.car.z);
          return d > 25 && d < 90 && q.e.r.c <= 3 && !q.e.r.b;
        });
        if (c.length) {
          this.hail = c[(Math.random() * c.length) | 0];
          this.hail.idle = true;
          this.hail.mode = 1;
        }
        this.fareT = 3;
      }
    } else {
      // ---- someone is waving: have we stopped beside them, or left them behind?
      const h = this.hail,
        d = Math.hypot(h.x - p.car.x, h.z - p.car.z);
      if (d > 140 || !this.ppl.list.includes(h)) {
        this.hail = null;
        this.fareT = 2;
      } else if (d < 6.5 && Math.abs(p.car.vf) < 2) this.takeFare(h);
    }
  }
  /** Drives the walker h to one of the famous places, 500 to 2600 m away, and pays you. */
  async takeFare(h) {
    this.hail = null;
    this.ppl.remove(h);
    const i = this.crowd.w.indexOf(h);
    if (i >= 0) this.crowd.w.splice(i, 1);
    const me = this.me();
    const o = this.places.filter(p => {
      const d = Math.hypot(p.x - me.x, p.z - me.z);
      return d > 500 && d < 2600;
    });
    // at the corners of the map nothing may be in that range, so take the nearest place that is not right here
    const far = p => Math.hypot(p.x - me.x, p.z - me.z),
      t =
        o[(Math.random() * o.length) | 0] ||
        this.places.filter(p => far(p) > 500).sort((a, b) => far(a) - far(b))[0],
      q = nearRoad(t.x, t.z, 3);
    const r = route(me.x, me.z, q.x, q.z);
    let l = 0;
    for (let i = 1; i < r.length; i++) l += Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]);
    // 60 rupees and 9 paise a metre. There is a tip if you average about 10 m/s
    const base = Math.round((60 + l * 0.09) / 10) * 10;
    this.fare = { T: l / 10.5 + 18, base };
    this.snd.blip();
    const F = this.fare;
    try {
      await this.go(q.x, q.z, 10, `Fare to ${t.t}`, { stop: 1, car: this.p.car });
      const tip = F.T > 0 ? Math.round((F.T * 3) / 10) * 10 : 0;
      this.fares++;
      this.pay(base + tip, tip ? `Fare, with ₹${tip} for speed` : 'Fare. They looked at their watch');
      this.snd.good();
    } catch {}
    this.fare = null;
    this.obj();
    this.fareT = 6;
  }
  // ------ sparks
  /** A firework at x, z in metres and height y, with n sparks. */
  burst(x, y, z, n = 90) {
    const f = this.fk,
      c = new THREE.Color().setHSL([0.12, 0.98, 0.33, 0.55, 0.8, 0.05][(Math.random() * 6) | 0], 0.9, 0.6);
    for (let i = 0; i < n; i++) {
      const k = (f.i = (f.i + 1) % f.N),
        u = Math.random() * TAU,
        w = Math.acos(2 * Math.random() - 1),
        v = 13 + Math.random() * 3;
      f.p.set([x, y, z], k * 3);
      f.v.set(
        [
          Math.sin(w) * Math.cos(u) * v,
          Math.cos(w) * v,
          Math.sin(w) * Math.sin(u) * v,
          1.7 + Math.random() * 0.6,
        ],
        k * 4,
      );
      f.c.set([c.r * 2.6, c.g * 2.6, c.b * 2.6], k * 3);
    }
    if (this.snd.on) this.snd.tick(this.snd.c.currentTime + 0.15, 160, 0.6, 0.6, 0.35, this.snd.m);
  }
  /** Moves the sparks: they slow down, fall and fade. */
  sparks(dt) {
    const f = this.fk;
    let any = 0;
    for (let i = 0; i < f.N; i++) {
      if (f.v[i * 4 + 3] <= 0) {
        if (f.c[i * 3] || f.c[i * 3 + 1]) {
          f.c[i * 3] = f.c[i * 3 + 1] = f.c[i * 3 + 2] = 0;
          any = 1;
        }
        continue;
      }
      any = 1;
      const q = Math.exp(-dt * 1.5);
      f.v[i * 4] *= q;
      f.v[i * 4 + 1] = f.v[i * 4 + 1] * q - 5 * dt;
      f.v[i * 4 + 2] *= q;
      for (let k = 0; k < 3; k++) f.p[i * 3 + k] += f.v[i * 4 + k] * dt;
      // L: seconds this spark has left
      const L = (f.v[i * 4 + 3] -= dt);
      if (L < 0.7) {
        const s = Math.exp(-dt * 4);
        f.c[i * 3] *= s;
        f.c[i * 3 + 1] *= s;
        f.c[i * 3 + 2] *= s;
      }
      if (L <= 0) f.c.fill(0, i * 3, i * 3 + 3);
    }
    if (any) {
      this.fire.geometry.attributes.position.needsUpdate = true;
      this.fire.geometry.attributes.color.needsUpdate = true;
    }
  }
  /** A puff of dust at x, z. s: size in metres. a: opacity 0..1. y: height of the road there. */
  puff(x, z, s, a, y = 0) {
    const m = this.sm,
      i = (m.i = (m.i + 1) % m.N);
    m.p.set([x, y + 0.2, z], i * 3);
    m.a.set([a, s], i * 2);
    m.v[i] = [(Math.random() - 0.5) * 0.9, 0.5 + Math.random() * 0.6, (Math.random() - 0.5) * 0.9, 1];
  }
  /** Gentler steering: turns x, a key's -1, 0 or 1, into a wheel that needs 0.7 s to turn fully. Else x itself. */
  ease(dt, x) {
    if (!this.gentle || !this.p.car) return (this.sx = x);
    // letting go or steering the other way brings the wheel back faster
    const v = x && x * this.sx >= 0 ? 1.4 : 5;
    return (this.sx += cl(x - this.sx, -v * dt, v * dt));
  }
  // ------ every frame
  /** Moves the whole world by dt seconds. */
  update(dt) {
    this.t += dt;
    const p = this.p,
      k = this.keys,
      st = this.env.st;
    // ---- input. mx: right, my: forward, each -1..1. hb: hand brake
    const D = (a, b) => (k.has(a) || k.has(b) ? 1 : 0);
    let mx = this.ease(dt, D('KeyD', 'ArrowRight') - D('KeyA', 'ArrowLeft')) + this.touch.x,
      my = D('KeyW', 'ArrowUp') - D('KeyS', 'ArrowDown') - this.touch.y,
      hb = k.has('Space');
    // the tests and the film steer through this
    if (this.drive) {
      [my, mx, hb] = this.drive(p.car) || [0, 0, 0];
    }
    if (this.freeze || this.talkP || (this.shot && !this.drive)) {
      mx = my = 0;
      hb = !!p.car;
    }
    if (!this.m) st.hour = (st.hour + dt * this.clock) % 24;
    // ---- you: driving or walking
    if (p.car) {
      const c = p.car;
      c.step(dt, cl(my, -1, 1), cl(mx, -1, 1), hb);
      for (const a of this.tr.a) if (Math.abs(a.x - c.x) < 13 && Math.abs(a.z - c.z) < 13) c.bump(a, dt);
      for (const t of this.tr.trams)
        for (const a of t.cars) if (Math.hypot(a.x - c.x, a.z - c.z) < 13) c.bump(a, dt);
      for (const a of this.cars) if (a !== c && Math.hypot(a.x - c.x, a.z - c.z) < 11) c.bump(a, dt);
      if (c.hit > 2.2) {
        this.snd.crash(c.hit);
        p.shake = Math.min(1, c.hit * 0.09);
        for (let i = 0; i < 4; i++)
          this.puff(c.x + Math.cos(c.h) * 2, c.z - Math.sin(c.h) * 2, 0.5, 0.4, c.y);
      }
      if (c.thump > 0.7) this.snd.thump?.(c.thump);
      this.rubber(c);
      if (c.skid > 0.15 || (my > 0 && Math.abs(c.vf) < 3)) {
        const bx = c.x - Math.cos(c.h) * c.L * 0.36,
          bz = c.z + Math.sin(c.h) * c.L * 0.36;
        if (Math.random() < dt * 34)
          this.puff(bx + (Math.random() - 0.5), bz + (Math.random() - 0.5), 0.55, 0.2 + 0.3 * c.skid, c.y);
      }
    } else if (!p.tram && !p.metro && this.running)
      p.walk(
        dt,
        mx,
        my,
        k.has('ShiftLeft') || k.has('ShiftRight') || Math.hypot(this.touch.x, this.touch.y) > 0.92,
      );
    this.metro.update(
      dt,
      mx,
      my,
      k.has('ShiftLeft') || k.has('ShiftRight') || Math.hypot(this.touch.x, this.touch.y) > 0.92,
    );
    // ---- your other cars: Montu's has a Pilot (ap), the rest roll to a stop
    for (const c of this.cars)
      if (c !== p.car) {
        if (c.go && c.ap) {
          const [a, b, h] = c.ap.step(c, this.obs());
          c.step(dt, a, b, h);
        } else if (Math.abs(c.vf) + Math.abs(c.vl) > 0.02) c.step(dt, 0, 0, true);
        else if (
          Math.abs(c.hy || 0) +
            Math.abs(c.hv || 0) +
            Math.abs(c.roll || 0) +
            Math.abs(c.rv || 0) +
            Math.abs(c.pitch || 0) +
            Math.abs(c.pv || 0) >
          0.002
        ) {
          c.acc = c.yr = 0;
          c.body(dt);
        }
      }
    // ---- traffic and people. mv is what walkers step away from
    const m = this.me();
    const obs = this.obs();
    this.tr.update(
      dt,
      m.x,
      m.z,
      p.car || p.tram || p.metro ? obs : [...obs, { x: p.x, z: p.z, y: p.y, L: 0.8, W: 0.8 }],
      this.crowd.w,
    );
    const mv = [
      // people in the street do not mind what drives on the flyover above them
      ...this.tr.a.filter(a => a.y < 2).map(a => ({ x: a.x, z: a.z, h: a.h, v: a.sp, L: a.d.L, W: a.d.W })),
      ...this.tr.trams.flatMap(t => t.cars.map(c => ({ x: c.x, z: c.z, h: c.h, v: t.sp, L: c.L, W: c.W }))),
      ...this.cars.filter(c => c.y < 2).map(c => ({ x: c.x, z: c.z, h: c.h, v: c.vf, L: c.L, W: c.W })),
    ];
    this.crowd.update(dt, m.x, m.z, mv);
    this.beats(dt);
    this.sparks(dt);
    // ---- the mission: its own tick, then everything that until() and sleep() wait for
    this.tick?.(dt);
    for (const w of [...this.waits]) {
      if (!this.waits.includes(w)) continue;
      if (w.f()) {
        this.waits.splice(this.waits.indexOf(w), 1);
        w.res();
      }
    }
    // ---- fares, places to find, and the route
    if (this.running) {
      this.fareTick(dt);
      this.places.forEach(q => (q.d = Math.hypot(q.x - m.x, q.z - m.z)));
      this.near = this.places.reduce((a, b) => (a.d < b.d ? a : b));
      if (
        // the Victoria Memorial and Eden Gardens are big, so they count from further away
        this.near.d < (this.near.i == 11 || this.near.i == 7 ? 150 : 95) &&
        !this.near.seen &&
        !this.busy &&
        !p.metro &&
        !this.m &&
        !this.fare
      )
        this.find(this.near);
      if (this.pin && !this.goal && Math.hypot(this.pin.x - m.x, this.pin.z - m.z) < 14) {
        this.pin = null;
        this.route = null;
        this.arrows.count = 0;
      }
      this.rt = (this.rt || 0) + dt;
      // more than 24 m off the route: find a new one, but not from a train
      if (this.route && !this.p.metro && this.rt > 1.2) {
        this.rt = 0;
        let d = 1e9;
        for (let i = 1; i < this.route.length; i++) {
          const a = this.route[i - 1],
            b = this.route[i],
            dx = b[0] - a[0],
            dz = b[1] - a[1];
          let t = ((m.x - a[0]) * dx + (m.z - a[1]) * dz) / (dx * dx + dz * dz || 1);
          t = cl(t, 0, 1);
          d = Math.min(d, Math.hypot(m.x - a[0] - dx * t, m.z - a[1] - dz * t));
        }
        if (d > 24) this.reroute();
      }
    }
    // ---- smoke: fades, grows and drifts
    {
      const s = this.sm;
      for (let i = 0; i < s.N; i++) {
        if (s.a[i * 2] <= 0) continue;
        s.a[i * 2] -= dt * 0.38;
        s.a[i * 2 + 1] += dt * 1.7;
        for (let k2 = 0; k2 < 3; k2++) s.p[i * 3 + k2] += s.v[i][k2] * dt;
      }
      this.smoke.geometry.attributes.position.needsUpdate =
        this.smoke.geometry.attributes.a.needsUpdate = true;
    }
    this.lights(m);
    // ---- hair, glasses and so on follow the person who wears them
    for (const n in this.cast) {
      const p = this.cast[n];
      if (p.acc) {
        p.acc.visible = p.vis !== false;
        p.acc.position.set(p.x, p.y + 0.004, p.z);
        p.acc.rotation.y = p.r;
        p.acc.scale.setScalar(p.s);
      }
    }
    this.ppl.draw(this.cam);
    // ---- vehicles far away become simpler
    {
      const c = this.cam.position,
        nt = U.night.value > 0.05 || U.rain.value > 0.2,
        z = Math.max(0.3, this.cam.fov / 58);
      for (const a of this.tr.a) lod(a.v, Math.hypot(a.x - c.x, a.z - c.z) * z, nt);
      for (const a of this.cars) if (a.v) lod(a.v, Math.hypot(a.x - c.x, a.z - c.z) * z, nt);
    }
    // ---- boats
    for (const b of this.bt) {
      b.t += b.sp * dt * b.d;
      if (b.t < 0.02 || b.t > 0.98) b.d *= -1;
      const P = this.bpath,
        n = P.length - 1,
        q = cl(b.t, 0, 0.999) * n,
        i = q | 0,
        f = q - i,
        ax = P[i][0] + (P[i + 1][0] - P[i][0]) * f,
        az = P[i][1] + (P[i + 1][1] - P[i][1]) * f,
        dx = (P[i + 1][0] - P[i][0]) * b.d,
        dz = (P[i + 1][1] - P[i][1]) * b.d,
        l = Math.hypot(dx, dz);
      b.g.position.set(
        ax - (dz / l) * b.o * b.d,
        -3.75 + Math.sin(this.t * 1.1 + b.o) * 0.07,
        az + (dx / l) * b.o * b.d,
      );
      const h = Math.atan2(-dz, dx);
      b.g.rotation.set(Math.sin(this.t + b.o) * 0.02, h, Math.sin(this.t * 0.8 + b.o) * 0.015);
    }
    this.boatL.emissiveIntensity = U.night.value * 2.5;
    U.hero.value.set(m.x, 0, m.z);
  }
  /** The cars that traffic must stop for. */
  obs() {
    return this.p.tram ? this.cars : this.cars;
  }
  /** The dancing at the pandal, and this.puja, 0..1: how close you are to the drums. */
  beats(dt) {
    const P = L.pandal,
      m = this.me(),
      d = Math.hypot(P.x - m.x, P.z - m.z);
    this.puja = cl(1 - (d - 18) / 120, 0, 1);
    if (d < 160)
      for (const p of this.dance) {
        p.ph += dt * (p.drum ? 0 : 6.6);
        p.amp = p.drum ? 0.06 : 0.42;
        p.r += p.drum ? 0 : Math.sin(this.t * 1.2 + p.seed) * dt * 0.7;
        if (p.drum) p.drum.position.y = 0.98 + Math.abs(Math.sin(this.t * 8.8)) * 0.03;
      }
  }
  /** Headlights and street lamps. m is where you are. */
  lights(m) {
    const n = Math.max(U.night.value, U.rain.value * 0.5),
      c = this.p.car;
    this.hl.forEach((l, i) => {
      if (!c || n < 0.05) {
        l.intensity = 0;
        return;
      }
      const s = i ? 1 : -1,
        fx = Math.cos(c.h),
        fz = -Math.sin(c.h);
      l.intensity = n * 900;
      l.position.set(
        c.x + fx * c.L * 0.48 - fz * s * 0.55,
        c.y + 0.85,
        c.z + fz * c.L * 0.48 + fx * s * 0.55,
      );
      l.target.position.set(c.x + fx * 18 - fz * s * 1.3, c.y, c.z + fz * 18 + fx * s * 1.3);
    });
    if (this.p.metro) {
      // above the street the lamps are in the roof of the platform or of the coach
      this.pl.forEach((l, i) => {
        const o = this.metro.lamp(i - (this.pl.length - 1) / 2);
        l.position.set(o.x, o.y, o.z);
        l.intensity = this.metro.under ? 0 : U.night.value * (this.p.metro.st ? 60 : 8);
      });
    } else if (this.pl.length && U.night.value > 0.05) {
      // look for the nearest lamps only now and then. Each is [x, z, heading, road class, 1 if it has three globes]
      this.lt = (this.lt || 0) + 1;
      if (this.lt % 12 == 1 && this.lamps) {
        const cd = this.cam.getWorldDirection(new THREE.Vector3());
        this.ln = this.lamps
          .map(l => [Math.hypot(l[0] - m.x - cd.x * 14, l[1] - m.z - cd.z * 14), l])
          .filter(a => a[0] < 70)
          .sort((a, b) => a[0] - b[0])
          .slice(0, this.pl.length);
      }
      this.pl.forEach((l, i) => {
        const q = this.ln?.[i];
        if (!q) {
          l.intensity = 0;
          return;
        }
        const s = q[1][4] ? 0 : 1.75;
        l.position.set(q[1][0] + Math.sin(q[1][2]) * s, q[1][4] ? 5.1 : 7.1, q[1][1] + Math.cos(q[1][2]) * s);
        l.intensity = U.night.value * (q[1][4] ? 150 : 260) * cl((70 - q[0]) / 22, 0, 1);
      });
    } else this.pl.forEach(l => (l.intensity = 0));
  }
  /** Points the camera: a fixed shot, a close-up while talking, or behind you. */
  camera(dt) {
    const p = this.p;
    // ---- shot: p where the camera is, l what it looks at, f the lens in degrees
    if (this.shot) {
      const s = this.shot;
      this.cam.position.set(...s.p);
      this.cam.lookAt(s.l);
      if (this.cam.fov != s.f) {
        this.cam.fov = s.f;
        this.cam.updateProjectionMatrix();
      }
      this.lx = this.ly = 0;
      return;
    }
    // ---- cine: p who is talking, t seconds so far, s which side of the face
    if (this.cine) {
      const c = this.cine;
      c.t += dt;
      const q = c.p,
        f = q.r + c.s * (0.34 - c.t * 0.012),
        h = 1.55 * q.s,
        d = 1.25 - Math.min(0.2, c.t * 0.02);
      const cx = q.x + Math.sin(f) * d,
        cz = q.z + Math.cos(f) * d;
      this.cam.position.set(cx, h + 0.06, cz);
      this.cam.lookAt(q.x + Math.cos(q.r) * 0.1 * c.s, h - 0.06, q.z - Math.sin(q.r) * 0.1 * c.s);
      if (this.cam.fov != 40) {
        this.cam.fov = 40;
        this.cam.updateProjectionMatrix();
      }
      p.fov = 58;
      this.wasC = 1;
      p.b.vis = false;
      return;
    }
    // ---- the close-up is over: jump back
    if (this.wasC) {
      this.wasC = 0;
      p.b.vis = !p.car && !p.tram;
      p.cam.set(1e6, 0, 0);
      p.camera(this.cam, 0, 0, 0);
      this.cam.fov = p.fov;
      this.cam.updateProjectionMatrix();
    }
    if (!this.metro.camera(this.cam, this.lx, this.ly)) p.camera(this.cam, dt, this.lx, this.ly);
    this.lx = this.ly = 0;
  }
  /** Everything drawn over the world: beacon, arrows, small map, speed, street name and key hints. */
  hud(dt) {
    const p = this.p,
      m = this.me(),
      g =
        this.goal || (this.next && !this.m && !this.fare ? { x: this.next.x, z: this.next.z, r: 1.3 } : null);
    this.beacon.visible = !!g && this.running && !this.cine && !this.shot;
    if (g) {
      this.beacon.position.set(g.x, 0.05, g.z);
      const r = g.r * 0.8;
      this.beacon.scale.set(r, this.goal ? 15 : 9, r);
    }
    // ---- arrows on the road. First the nearest spot on the route: piece i0, bt 0..1 along it
    if (this.route && (this.goal || this.pin) && p.car) {
      let i0 = 0,
        bd = 1e9,
        bt = 0;
      const R = this.route;
      for (let i = 1; i < R.length; i++) {
        const a = R[i - 1],
          b = R[i],
          dx = b[0] - a[0],
          dz = b[1] - a[1];
        let t = cl(((m.x - a[0]) * dx + (m.z - a[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        const d = Math.hypot(m.x - a[0] - dx * t, m.z - a[1] - dz * t);
        if (d < bd - 0.01) {
          bd = d;
          i0 = i;
          bt = t;
        }
      }
      const o = this._o || (this._o = new THREE.Object3D());
      let n = 0,
        acc = -(9 + ((this.t * 7) % 9)),
        i = i0;
      // a point of the route is x, z and the height of the road, which only a flyover has
      const mix = (a, b, u) => [0, 1, 2].map(k => (a[k] || 0) + ((b[k] || 0) - (a[k] || 0)) * u);
      let a = mix(R[i0 - 1], R[i0], bt);
      // eslint-disable-next-line no-unused-vars
      acc = 9 - ((this.t * 0) % 9);
      // then an arrow every 9 m. need: metres to the next one
      let need = 10;
      while (i < R.length && n < 10) {
        const b = R[i],
          l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l < need) {
          need -= l;
          a = b;
          i++;
          continue;
        }
        const u = need / l;
        a = mix(a, b, u);
        o.position.set(a[0], a[2] + 0.13, a[1]);
        o.rotation.set(0, Math.atan2(-(b[0] - a[0]), -(b[1] - a[1])), 0);
        o.scale.setScalar(0.8 * (1 - n * 0.05));
        o.updateMatrix();
        this.arrows.setMatrixAt(n++, o.matrix);
        need = 9;
      }
      this.arrows.count = n;
      this.arrows.instanceMatrix.needsUpdate = true;
    } else this.arrows.count = 0;
    if (!this.running) return;
    // ---- clock, small map and speed. ht counts frames, so slow things need not run on each one
    this.ht = (this.ht || 0) + 1;
    this.showHour();
    // be: where the camera looks, in radians clockwise from north
    const cd = this.cam.getWorldDirection(this._v || (this._v = new THREE.Vector3())),
      be = Math.atan2(cd.x, -cd.z);
    if (this.ht % 2 == 0)
      mini(this.mg, m.x, m.z, -be, {
        route: this.goal || this.pin ? this.route : null,
        marks: this.marks(),
        head: this.heading() - be,
      });
    const c = p.car || (p.metro && !p.metro.st && { vf: this.metro.now.v });
    $('#dial').hidden = !c;
    if (c) {
      const v = Math.round(Math.abs(c.vf) * 3.6);
      $('#kmh').textContent = v;
      $('#needle').style.transform = `rotate(${-120 + Math.min(240, (v / 140) * 240)}deg)`;
    }
    // ---- street name and key hints
    if (this.ht % 10 == 0) {
      const q = (m.y > 1 && !p.metro && nearDeck(m.x, m.z, m.y)) || nearRoad(m.x, m.z, 5);
      const n = p.metro
        ? this.metro.label()
        : q?.r.b
          ? 'Howrah Bridge'
          : (q?.d < 25 && q.r.n) || this.wn || '';
      if (n != this.wn) {
        this.wn = n;
        $('#street').textContent = n;
      }
      let h = '';
      const K = (a, b) => `<span><kbd>${a}</kbd>${b}</span>`;
      if (!this.busy && !this.talkP) h = this.metro.hints(K);
      if (!this.busy && !p.metro) {
        const nx =
          this.next &&
          !this.m &&
          !this.fare &&
          Math.hypot(m.x - this.next.x, m.z - this.next.z) < (c ? 9 : 4);
        if (nx) h += K('E', 'Talk to ' + this.next.m.who);
        if (p.tram) h += K('F', 'Hop off');
        else if (c) {
          if (Math.abs(c.vf) < 5) h += K('F', 'Get out');
        } else {
          const v = this.nearCar();
          if (v)
            h += K(
              'F',
              v[0] == 'tram' ? 'Ride the tram' : v[1] === this.taxi ? 'Drive the taxi' : 'Borrow it',
            );
        }
        if (this.hail && c) h += `<span>Someone is waving for a taxi. Stop beside the green dot</span>`;
        if (this.m) h += K('X', 'Give up');
      }
      if (h != this._p) {
        this._p = h;
        $('#prompt').innerHTML = h;
      }
      const w = this.metro.pad();
      if (w.join() != this._w) {
        this._w = w.join();
        document.querySelectorAll('#pad button').forEach((b, i) => (b.textContent = w[i]));
        document.querySelectorAll('#pad button')[2].dataset.k = p.metro ? 'KeyC' : 'KeyH';
      }
    }
    // ---- distance to the goal
    if (this.beacon.visible && this.goal) {
      const d = Math.hypot(this.goal.x - m.x, this.goal.z - m.z);
      $('#objd').textContent = d > 950 ? (d / 1000).toFixed(1) + ' km' : Math.round(d / 10) * 10 + ' m';
    } else $('#objd').textContent = '';
  }
  /** Skid marks behind the back wheels of the car c while it slides on tarmac. */
  rubber(c) {
    const b = this.rb,
      on = c.skid > 0.3 && !c.off;
    [-1, 1].forEach((s, k) => {
      const x = c.x - Math.cos(c.h) * c.L * 0.3 - Math.sin(c.h) * s * c.W * 0.4,
        z = c.z + Math.sin(c.h) * c.L * 0.3 - Math.cos(c.h) * s * c.W * 0.4,
        l = b.l[k];
      if (!on) {
        b.l[k] = null;
        return;
      }
      if (!l) {
        b.l[k] = [x, z, c.y];
        return;
      }
      const dx = x - l[0],
        dz = z - l[1],
        d = Math.hypot(dx, dz);
      // a new piece every 35 cm. A jump of more than 4 m is a teleport, not a skid
      if (d < 0.35) return;
      b.l[k] = [x, z, c.y];
      if (d > 4) return;
      const nx = (-dz / d) * 0.1,
        nz = (dx / d) * 0.1;
      b.p.set(
        [
          l[0] - nx,
          l[2] + 0.025,
          l[1] - nz,
          l[0] + nx,
          l[2] + 0.025,
          l[1] + nz,
          x - nx,
          c.y + 0.025,
          z - nz,
          x + nx,
          c.y + 0.025,
          z + nz,
        ],
        b.i * 12,
      );
      b.i = (b.i + 1) % b.N;
      this.skids.geometry.attributes.position.needsUpdate = true;
    });
  }
  /** Tells the sound what is going on. */
  sound() {
    const c = this.p.car;
    const m = this.p.metro,
      u = this.metro.under;
    this.snd.frame({
      under: u,
      rail: m && !m.st ? this.metro.now.v : 0,
      car: !!c && !this.paused,
      v: c?.vf || 0,
      thr: c && (this.keys.has('KeyW') || this.keys.has('ArrowUp')) ? 1 : 0,
      skid: c?.skid || 0,
      rain: u ? 0 : U.rain.value,
      puja: u ? 0 : this.puja || 0,
      big: c && c.L > 5,
    });
  }
}
/** The same test as inside() in geo.js: is x, z in the ring r? */
const ins = (x, z, r) => {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
    if (r[i + 1] > z != r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i])
      c = !c;
  return c;
};
/** Drives any Car along a list of points. Montu uses it, and so do the tests. */
export class Pilot {
  /**
   * path: points [x, z]. max: top speed, m/s. o.off: metres left of the path.
   * o.lat: how fast it takes corners, more is faster.
   */
  constructor(path, max = 20, o = {}) {
    this.p = path;
    this.max = max;
    // i, t: which piece of the path, and 0..1 along it. st: seconds stuck. rev: seconds left backing up
    this.i = 0;
    this.t = 0;
    this.off = o.off || 0;
    this.lat = o.lat || 6.5;
    this.rev = 0;
    this.st = 0;
  }
  /** The point d metres further along. Returns [x, z, heading], and a 1 after that if it is the end. */
  at(d, x, z) {
    let i = this.i,
      a = this.p[i],
      b = this.p[i + 1];
    let u = this.t;
    let r = d;
    while (i < this.p.length - 1) {
      a = this.p[i];
      b = this.p[i + 1];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l * (1 - u) >= r) {
        const k = u + r / (l || 1),
          dx = (b[0] - a[0]) / (l || 1),
          dz = (b[1] - a[1]) / (l || 1);
        return [
          a[0] + (b[0] - a[0]) * k + dz * this.off,
          a[1] + (b[1] - a[1]) * k - dx * this.off,
          Math.atan2(-dz, dx),
        ];
      }
      r -= l * (1 - u);
      u = 0;
      i++;
    }
    const e = this.p.at(-1),
      f = this.p.at(-2);
    return [e[0], e[1], Math.atan2(-(e[1] - f[1]), e[0] - f[0]), 1];
  }
  /**
   * What the driver of car c does now. obs: things to stop for.
   * Returns [throttle -1..1, steer -1..1, hand brake], ready for Car.step.
   */
  step(c, obs = []) {
    // ---- where are we on the path? Only look a few pieces ahead
    let bd = 1e9;
    for (let j = this.i; j < Math.min(this.i + 7, this.p.length - 1); j++) {
      const a = this.p[j],
        b = this.p[j + 1],
        dx = b[0] - a[0],
        dz = b[1] - a[1];
      const t = cl(((c.x - a[0]) * dx + (c.z - a[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1),
        d = Math.hypot(c.x - a[0] - dx * t, c.z - a[1] - dz * t);
      if (d < bd - 0.05) {
        bd = d;
        this.ni = j;
        this.t = t;
      }
    }
    this.i = this.ni ?? 0;
    // ---- A: the point to steer at. d: how far we must turn to face it
    const v = Math.abs(c.vf),
      A = this.at(5 + v * 0.5);
    const w = Math.atan2(-(A[1] - c.z), A[0] - c.x),
      d = ang(w - c.h);
    // ---- how fast: slower before corners
    let want = this.max;
    for (const q of [8, 16, 26, 40]) {
      if (q > 8 + v * 1.8) break;
      const B = this.at(q),
        t = Math.abs(ang(B[2] - c.h));
      if (t > 0.2) want = Math.min(want, Math.sqrt((this.lat * 14) / t) * (0.62 + q * 0.012));
    }
    if (Math.abs(d) > 1) want = Math.min(want, 6);
    if (A[3] && Math.hypot(A[0] - c.x, A[1] - c.z) < 4) want = 0;
    // ---- something in front? After a long wait, push past slowly
    {
      const fx = Math.cos(c.h),
        fz = -Math.sin(c.h);
      let held = 0;
      const w0 = want;
      for (const o of obs) {
        // not for what is on the flyover above, or in the street below
        if (o === c || Math.abs((o.y || 0) - (c.y || 0)) > 2.5) continue;
        const dx = o.x - c.x,
          dz = o.z - c.z,
          f = dx * fx + dz * fz,
          l = Math.abs(dx * fz - dz * fx),
          g = f - c.L / 2 - (o.L || o.d?.L || 4) / 2;
        if (f > 0 && g < 6 + v * 1.5 && l < (c.W + (o.W || o.d?.W || 1.7)) / 2 + 0.3)
          want = Math.min(want, Math.max(0, g - 2) * 0.9 + (o.sp || 0) * 0.8);
      }
      held = want < 0.6 && w0 > 1;
      if (this.nudge > 0) {
        this.nudge -= 0.033;
        want = Math.max(want, Math.min(w0, 2.4));
      } else if (held && v < 0.5) {
        if ((this.wait || 0) > 2) this.beep = 1;
        this.wait = (this.wait || 0) + 0.033;
        if (this.wait > 5) {
          this.wait = 0;
          this.nudge = 4;
        }
      } else this.wait = 0;
    }
    this.end = A[3] && Math.hypot(A[0] - c.x, A[1] - c.z) < 12;
    // ---- stuck against something: back up for a moment
    if (v < 0.8 && want > 2) this.st += 0.016;
    else this.st = Math.max(0, this.st - 0.03);
    if (this.st > 1.3) {
      this.rev = 1.1;
      this.st = 0;
    }
    if (this.rev > 0) {
      this.rev -= 0.016;
      return [-1, cl(d * 2, -1, 1), false];
    }
    return [cl((want - c.vf) * 0.5, -1, 1), cl(-d * 2.3, -1, 1), false];
  }
}
