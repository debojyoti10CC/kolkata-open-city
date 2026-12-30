// People: three bodies, dressed per person, walked by the vertex shader.
// This keeps a crowd cheap: each body is one mesh, drawn many times with instancing, and
// the graphics card moves the arms and legs.
// Main exports: People (draws everybody) and Crowd (walkers on the footpaths).
//
// A person p has: x, y, z in metres; r heading in radians (0 is south); s size (1 is normal);
//   k body: 0 man in shirt and trousers, 1 man in kurta and dhoti, 2 woman in a sari
//   top, bot, skin colours; ph point in the stride; amp length of the stride, 0 stands still
//   mode 0 normal, 1 waving an arm, 2 sitting; seed so that people do not move alike; vis drawn or not
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { U } from './env.js';
import { M, nearRoad, inFoot } from './geo.js';
import { walkW } from './city.js';
// Each corner of a body carries two numbers (attribute zb).
//   zone, which picks the colour: 0 skin, 1 top, 2 bottom, 3 hair, 4 white, 5 dark, 6 red, 7 darker skin
//   bone, which picks the movement: 0 body, 1 and 2 legs, 3 and 4 arms, 5 head, 6 sari skirt
//   1 and 3 are on the person's right (x below 0), 2 and 4 on the left
/** Writes zone z and bone b on every corner of the shape g. Returns the shape, ready to merge. */
const tag = (g, z, b) => {
  g = g.index ? g.toNonIndexed() : g;
  g.deleteAttribute('uv');
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    a[i * 2] = z;
    a[i * 2 + 1] = b;
  }
  g.setAttribute('zb', new THREE.BufferAttribute(a, 2));
  return g;
};
// low quality: true while the simple figures for far away are being made
let LQ = false;
/**
 * A tube through a list of ovals, bottom to top. N is the number of sides.
 * Each oval is [height, half width, half depth, z of its centre, x of its centre], in metres.
 */
const ring = (st, N = 16) => {
  if (LQ) {
    N = N > 12 ? 8 : 5;
    if (st.length > 4) st = st.filter((_, i) => i % 2 == 0 || i == st.length - 1);
  }
  const P = [],
    I = [];
  st.forEach(([y, rx, rz, cz = 0, cx = 0], k) => {
    for (let i = 0; i < N; i++) {
      const a = (i / N) * 6.283;
      P.push(cx + Math.cos(a) * rx, y, cz + Math.sin(a) * rz);
    }
    if (k)
      for (let i = 0; i < N; i++) {
        const a = (k - 1) * N + i,
          b = (k - 1) * N + ((i + 1) % N),
          c = k * N + i,
          d = k * N + ((i + 1) % N);
        I.push(a, c, b, b, c, d);
      }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
};
/** A ball of radius r at x, y, z, stretched by sx, sy, sz. Tiny ones are left out of the far figures. */
const sph = (r, x, y, z, sx = 1, sy = 1, sz = 1, n = 12) =>
  LQ && r < 0.03
    ? null
    : LQ
      ? new THREE.SphereGeometry(r, 6, 4).scale(sx, sy, sz).translate(x, y, z)
      : new THREE.SphereGeometry(r, n, (n * 0.75) | 0).scale(sx, sy, sz).translate(x, y, z);
/**
 * Builds one body, 1.75 m tall with its feet at 0 and facing +z. kind is 0, 1 or 2, as in p.k.
 * far=true gives a plain figure for people down the street.
 */
function body(kind, far) {
  LQ = !!far;
  const o = [],
    // W: a woman. A(shape, zone, bone) adds a part
    W = kind == 2,
    A = (g, z, b) => g && o.push(tag(g, z, b));
  // ---- head: skull, nose, chin, ears, eyes, brows, lips, hair
  A(
    ring(
      [
        [1.4, 0.052, 0.055],
        [1.47, 0.05, 0.054, 0.004],
        [1.5, 0.056, 0.066, 0.012],
        [1.525, 0.068, 0.086, 0.014],
        [1.57, 0.08, 0.098, 0.008],
        [1.62, 0.085, 0.103, 0.0],
        [1.67, 0.082, 0.101, -0.004],
        [1.715, 0.062, 0.08, -0.006],
        [1.74, 0.03, 0.04, -0.006],
        [1.748, 0.002, 0.002],
      ],
      20,
    ),
    0,
    5,
  );
  A(sph(0.015, 0, 1.604, 0.108, 0.75, 2.1, 1.1), 0, 5);
  A(sph(0.0215, 0, 1.58, 0.115, 1.05, 0.75, 0.95), 0, 5);
  A(sph(0.03, 0, 1.513, 0.083, 1.1, 0.7, 0.7), 0, 5);
  for (const s of [-1, 1]) {
    A(sph(0.024, s * 0.086, 1.605, -0.005, 0.45, 1.25, 0.8), 0, 5);
    A(sph(0.0145, s * 0.032, 1.625, 0.0895, 1.2, 0.55, 0.6), 4, 5);
    A(sph(0.008, s * 0.032, 1.6255, 0.0968, 1, 0.95, 0.6), 5, 5);
    A(sph(0.0165, s * 0.032, 1.633, 0.088, 1.2, 0.42, 0.62), 7, 5);
    A(sph(0.018, s * 0.033, 1.648, 0.094, 1.25, 0.28, 0.5), 3, 5);
  }
  A(sph(0.024, 0, 1.5445, 0.0925, 1.0, 0.27, 0.5), W ? 6 : 7, 5);
  A(sph(0.02, 0, 1.537, 0.092, 0.95, 0.32, 0.5), W ? 6 : 7, 5);
  if (W) {
    A(sph(0.098, 0, 1.655, -0.022, 0.98, 1.08, 1.08, 16), 3, 5);
    A(sph(0.055, 0, 1.6, -0.13, 1.1, 1, 0.9), 3, 5);
    A(sph(0.008, 0, 1.665, 0.104), 6, 5);
  } else {
    A(sph(0.095, 0, 1.672, -0.022, 1.0, 0.94, 1.1, 16), 3, 5);
    // a moustache
    if (kind == 0) A(sph(0.026, 0, 1.566, 0.1, 1.35, 0.3, 0.5), 3, 5);
  }
  // ---- top: long kurta, blouse or shirt
  if (kind == 1)
    A(
      ring(
        [
          [0.62, 0.2, 0.155],
          [0.8, 0.2, 0.15],
          [0.95, 0.185, 0.135],
          [1.1, 0.18, 0.125],
          [1.25, 0.2, 0.125],
          [1.34, 0.185, 0.11],
          [1.4, 0.09, 0.07],
          [1.42, 0.055, 0.055],
        ],
        20,
      ),
      1,
      0,
    );
  else if (W)
    A(
      ring(
        [
          [1.0, 0.15, 0.115],
          [1.08, 0.135, 0.105],
          [1.2, 0.155, 0.125, 0.012],
          [1.28, 0.165, 0.12, 0.01],
          [1.35, 0.15, 0.095],
          [1.4, 0.075, 0.06],
          [1.41, 0.052, 0.05],
        ],
        20,
      ),
      1,
      0,
    );
  else
    A(
      ring(
        [
          [0.86, 0.17, 0.13],
          [0.95, 0.178, 0.13],
          [1.08, 0.175, 0.12],
          [1.22, 0.2, 0.125],
          [1.33, 0.19, 0.11],
          [1.385, 0.1, 0.075],
          [1.41, 0.06, 0.06],
        ],
        20,
      ),
      1,
      0,
    );
  // ---- legs and arms, one side at a time. b and a are the bones, x and X how far out they sit
  for (const s of [-1, 1]) {
    const b = s < 0 ? 1 : 2,
      a = s < 0 ? 3 : 4,
      x = s * 0.09;
    // feet, then trousers or dhoti, then shoes
    if (W) {
      A(
        ring(
          [
            [0.03, 0.05, 0.09, 0.03, x],
            [0.07, 0.045, 0.06, 0, x],
            [0.12, 0.04, 0.045, 0, x],
          ],
          10,
        ),
        0,
        b,
      );
    } else {
      A(
        ring(
          kind == 1
            ? [
                [0.5, 0.075, 0.08, 0, x],
                [0.72, 0.095, 0.1, 0, x],
                [0.9, 0.1, 0.11, 0, x],
              ]
            : [
                [0.07, 0.062, 0.075, 0, x],
                [0.3, 0.066, 0.078, 0, x],
                [0.5, 0.074, 0.083, 0, x],
                [0.72, 0.088, 0.1, 0, x],
                [0.93, 0.092, 0.115, 0, x],
              ],
          12,
        ),
        2,
        b,
      );
      if (kind == 1)
        A(
          ring(
            [
              [0.05, 0.05, 0.05, 0, x],
              [0.25, 0.058, 0.062, 0, x],
              [0.52, 0.062, 0.066, 0, x],
            ],
            10,
          ),
          4,
          b,
        );
      A(
        ring(
          [
            [0, 0.045, 0.1, 0.045, x],
            [0.04, 0.05, 0.115, 0.04, x],
            [0.08, 0.042, 0.07, 0.01, x],
            [0.1, 0.02, 0.03, 0, x],
          ],
          12,
        ),
        5,
        b,
      );
    }
    // sleeve, lower arm, hand, and bangles
    const X = s * 0.215;
    A(
      ring(
        [
          [1.08, 0.047, 0.05, 0, X],
          [1.2, 0.05, 0.055, 0, X],
          [1.31, 0.055, 0.06, 0, s * 0.198],
          [1.36, 0.035, 0.045, 0, s * 0.17],
        ],
        10,
      ),
      1,
      a,
    );
    A(
      ring(
        [
          [0.83, 0.028, 0.03, 0.0, X],
          [0.95, 0.034, 0.036, 0, X],
          [1.1, 0.041, 0.043, 0, X],
        ],
        10,
      ),
      kind == 1 ? 1 : 0,
      a,
    );
    A(sph(0.042, X, 0.78, 0.01, 0.62, 1.25, 0.95), 0, a);
    if (W) A(new THREE.TorusGeometry(0.034, 0.008, 5, 12).rotateX(1.571).translate(X, 0.86, 0), 6, a);
  }
  // ---- sari: skirt, red border, then the loose end
  if (W) {
    A(
      ring(
        [
          [0.05, 0.26, 0.24],
          [0.09, 0.255, 0.235],
          [0.4, 0.215, 0.2],
          [0.75, 0.19, 0.17],
          [0.92, 0.185, 0.15],
          [1.02, 0.155, 0.12],
        ],
        22,
      ),
      2,
      6,
    );
    A(
      ring(
        [
          [0.045, 0.265, 0.245],
          [0.11, 0.26, 0.24],
        ],
        22,
      ),
      6,
      6,
    ); // pallu over the shoulder
    const P = [],
      I = [];
    const pth = [
      [0.17, 0.98, 0.1],
      [0.1, 1.12, 0.145],
      [-0.02, 1.25, 0.15],
      [-0.12, 1.375, 0.075],
      [-0.15, 1.4, -0.03],
      [-0.15, 1.28, -0.13],
      [-0.14, 1.0, -0.165],
      [-0.13, 0.72, -0.19],
    ];
    pth.forEach(([x, y, z], i) => {
      const w = 0.095 + i * 0.004;
      P.push(x - w * 0.75, y - w * 0.55, z, x + w * 0.75, y + w * 0.3, z);
      if (i) {
        const k = i * 2;
        I.push(k - 2, k - 1, k, k, k - 1, k + 1);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setIndex(I);
    g.computeVertexNormals();
    A(g, 2, 0);
  }
  return mergeGeometries(o);
}
// Shader code that moves the bones. pose() bends the knee and elbow first, then swings the whole limb.
// aP is (ph, amp, mode, seed). cT, cB and cS are the colours of top, bottom and skin.
const VS = `
  attribute vec2 zb;
  attribute vec4 aP;
  attribute vec3 cT,cB,cS;
  varying vec3 vC;
  varying float vZ;
  uniform float time;
  mat3 rx(float a) {
    float c=cos(a),s=sin(a);
    return mat3(1.,0.,0.,0.,c,s,0.,-s,c);
  }
  mat3 rz(float a) {
    float c=cos(a),s=sin(a);
    return mat3(c,s,0.,-s,c,0.,0.,0.,1.);
  }
  void pose(inout vec3 p,inout vec3 n) {
    float b=zb.y,ph=aP.x,amp=aP.y,mode=aP.z;
    float s=sin(ph),sd=b==1.||b==4.?1.:-1.;
    if(mode>1.5) {
      // sit
      if(b==1.||b==2.) {
        if(p.y<.5) {
          vec3 k=vec3(0.,.5,0.);
        }
        float up=smoothstep(.4,.6,p.y);
        vec3 h=vec3(0.,.9,0.);
        vec3 q=p-h;
        mat3 r=rx(-1.45*step(0.,1.));
        if(p.y>.5) {
          p=r*q+h;
          n=r*n;
        } else {
          vec3 kn=r*(vec3(0.,.5,0.)-h)+h;
          p=kn+(p-vec3(0.,.5,0.));
        }
      }
      if(b==3.||b==4.) {
        vec3 h=vec3(0.,1.33,0.);
        mat3 r=rx(-1.0);
        p=r*(p-h)+h;
        n=r*n;
      }
      p.y-=.42;
      return;
    }
    if(b==1.||b==2.) {
      float a=s*sd*.62*amp;
      float kn=max(0.,-cos(ph)*sd)*1.05*amp;
      if(p.y<.5) {
        vec3 k=vec3(0.,.5,0.);
        mat3 r=rx(kn);
        p=r*(p-k)+k;
        n=r*n;
      }
      vec3 h=vec3(0.,.92,0.);
      mat3 r=rx(-a);
      p=r*(p-h)+h;
      n=r*n;
    }
    else if(b==3.||b==4.) {
      float a=s*sd*-.5*amp;
      float el=.18+.5*amp;
      if(mode>.5&&b==4.) {
        a=-1.1-.25*sin(time*3.+aP.w);
        el=1.2+.3*sin(time*2.3+aP.w);
      } else if(mode<.5&&amp<.05) {
        a=-.05+.04*sin(time*1.3+aP.w);
      }
      if(p.y<1.09) {
        vec3 k=vec3(0.,1.09,0.);
        mat3 r=rx(-el);
        p=r*(p-k)+k;
        n=r*n;
      }
      vec3 h=vec3(0.,1.33,0.);
      mat3 r=rx(a);
      mat3 q=rz((b==4.?1.:-1.)*.07);
      p=q*(r*(p-h))+h;
      n=q*(r*n);
    }
    else if(b==6.) {
      float d=1.-smoothstep(.05,.95,p.y);
      p.z+=s*.10*amp*d;
      p.x*=1.+.06*amp*d;
      p.z*=1.+.25*amp*d*abs(s);
    }
    else if(b==5.) {
      float t=.12*sin(time*.7+aP.w);
      float c=cos(t),q=sin(t);
      p.xz=mat2(c,-q,q,c)*p.xz;
      n.xz=mat2(c,-q,q,c)*n.xz;
    }
    p.y+=abs(cos(ph))*.035*amp-.02*amp;
    if(b!=1.&&b!=2.)p.y+=.004*sin(time*1.8+aP.w);
  }
`;
/** Puts the movement, and the colours, into a three.js material m. depth: this one draws the shadow. */
const hook = (m, depth) => {
  m.onBeforeCompile = s => {
    s.uniforms.time = U.time;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VS);
    if (depth)
      s.vertexShader = s.vertexShader.replace(
        '#include <begin_vertex>',
        'vec3 transformed=position,nn=vec3(0.);pose(transformed,nn);',
      );
    else {
      s.vertexShader = s.vertexShader
        .replace(
          '#include <beginnormal_vertex>',
          'vec3 objectNormal=normal;vec3 pp=position;pose(pp,objectNormal);',
        )
        .replace(
          '#include <begin_vertex>',
          `
            vec3 transformed=pp;
            vZ=zb.x;
            vC=zb.x>6.5?cS*vec3(.62,.46,.44):zb.x<.5?cS:zb.x<1.5?cT:zb.x<2.5?cB:zb.x<3.5?vec3(.018,.014,.013):zb.x<4.5?vec3(.75,.73,.68):zb.x<5.5?vec3(.04,.035,.03):vec3(.55,.03,.03);
          `,
        );
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vC;varying float vZ;')
        .replace('#include <map_fragment>', 'diffuseColor.rgb=vC;')
        .replace(
          '#include <opaque_fragment>',
          `
            if(vZ<.5)outgoingLight+=vC*vec3(.9,.35,.2)*.10*pow(1.-max(dot(normal,normalize(vViewPosition)),0.),2.);
            #include <opaque_fragment>
          `,
        );
    }
  };
  m.customProgramCacheKey = () => 'ppl' + depth;
  return m;
};
/** Colours that random people are dressed from. */
export const SKIN = ['#b0764e', '#c08a60', '#94603f', '#cf9c72', '#a26a46'],
  TOP = [
    '#e8e4d8',
    '#3f6fa8',
    '#c9553c',
    '#7fa58c',
    '#e3b04b',
    '#6a4a86',
    '#2d3b55',
    '#d98f9b',
    '#f4f1e6',
    '#8c2f39',
  ],
  BOT = ['#2c2f3a', '#4a4238', '#6d6555', '#1e2532', '#8a8478'],
  SAREE = ['#c3203a', '#e0922f', '#1f7a6d', '#7c2a7d', '#f2ede0', '#2456a4', '#d8437a', '#6d8f2c'];
const C = h => new THREE.Color(h);
/** Everybody you can see. add() a person, change their numbers, and draw() shows them. */
export class People {
  /** max is the most people of one body that can be drawn at once. */
  constructor(scene, max) {
    this.max = max;
    // meshes 0 to 2 are the full bodies, 3 to 5 the same ones for far away
    this.m = [0, 1, 2, 3, 4, 5].map(k => {
      const g = body(k % 3, k > 2),
        I = new THREE.InstancedBufferGeometry();
      I.index = g.index;
      for (const a in g.attributes) I.setAttribute(a, g.attributes[a]);
      // at(name, size): one value per person that the shader can read
      const at = (n, s) => {
        const b = new THREE.InstancedBufferAttribute(new Float32Array(max * s), s);
        b.setUsage(THREE.DynamicDrawUsage);
        I.setAttribute(n, b);
        return b;
      };
      const o = { aP: at('aP', 4), cT: at('cT', 3), cB: at('cB', 3), cS: at('cS', 3) };
      const m = new THREE.InstancedMesh(
        I,
        hook(new THREE.MeshStandardMaterial({ roughness: 0.78, side: THREE.DoubleSide }), false),
        max,
      );
      m.customDepthMaterial = hook(
        new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }),
        true,
      );
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      m.count = 0;
      m.a = o;
      scene.add(m);
      return m;
    });
    this.list = [];
    this.o = new THREE.Object3D();
  }
  /**
   * Adds a person. Pass what differs from the usual, and at least top and bot. Returns the person;
   * change its numbers and it moves.
   */
  add(p) {
    p = {
      x: 0,
      z: 0,
      y: 0,
      r: 0,
      ph: Math.random() * 6,
      amp: 0,
      mode: 0,
      k: 0,
      s: 1,
      seed: Math.random() * 9,
      vis: true,
      ...p,
    };
    p.cT = C(p.top);
    p.cB = C(p.bot);
    p.cS = C(p.skin || SKIN[(Math.random() * 5) | 0]);
    this.list.push(p);
    return p;
  }
  /** Adds a person in random clothes. k picks the body; left out, it is random too. */
  rand(k = Math.random() < 0.42 ? 2 : Math.random() < 0.25 ? 1 : 0) {
    const q = a => a[(Math.random() * a.length) | 0];
    return this.add({
      k,
      top: k == 2 ? q(TOP) : q(TOP),
      bot: k == 2 ? q(SAREE) : k == 1 ? '#f0ebdd' : q(BOT),
      s: 0.93 + Math.random() * 0.12 - (k == 2 ? 0.05 : 0),
    });
  }
  /** Takes a person away. */
  remove(p) {
    const i = this.list.indexOf(p);
    if (i >= 0) this.list.splice(i, 1);
  }
  /** Sends everybody to the graphics card, once per frame. Skips people who are too far or behind cam. */
  draw(cam) {
    const n = [0, 0, 0, 0, 0, 0],
      o = this.o,
      e = cam?.matrixWorld.elements,
      // nr: beyond this many metres the simple body will do. It shrinks when the lens is wide
      k0 = cam ? Math.tan(cam.fov * 0.00873) : 1,
      nr = (cam?.film ? 46 : 24) / Math.max(0.35, k0 * 1.8);
    for (const p of this.list) {
      if (!p.vis) continue;
      let K = p.k;
      if (e) {
        const dx = p.x - e[12],
          dz = p.z - e[14],
          d = Math.hypot(dx, dz),
          // f: metres in front of the camera
          f = -dx * e[8] - dz * e[10];
        if (d > 230 || (d > 14 && f < d * 0.05)) continue;
        if (d > nr) K += 3;
      }
      const m = this.m[K],
        i = n[K];
      if (i >= this.max) continue;
      n[K]++;
      o.position.set(p.x, p.y, p.z);
      o.rotation.set(0, p.r, 0);
      o.scale.setScalar(p.s);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      m.a.aP.setXYZW(i, p.ph, p.amp, p.mode, p.seed);
      m.a.cT.setXYZ(i, p.cT.r, p.cT.g, p.cT.b);
      m.a.cB.setXYZ(i, p.cB.r, p.cB.g, p.cB.b);
      m.a.cS.setXYZ(i, p.cS.r, p.cS.g, p.cS.b);
    }
    this.m.forEach((m, k) => {
      m.count = n[k];
      m.instanceMatrix.needsUpdate = true;
      for (const a in m.a) m.a[a].needsUpdate = true;
    });
  }
}
/**
 * Pedestrians: each one follows a street's footpath.
 * On top of the usual numbers a walker has: e the street segment, t metres along it, dir 1 or -1,
 * side 1 or -1 of the road, sp speed in m/s, off 0..1 how far from the kerb, idle standing still,
 * fx, fz a push away from a car.
 */
export class Crowd {
  /** ppl is the People that draws them. n is how many walkers to keep around you. */
  constructor(ppl, n) {
    this.p = ppl;
    this.w = [];
    this.n = n;
  }
  /** Adds one walker near a street, r0 to r1 metres from x, z. Gives up after 12 tries. */
  spawn(x, z, r0, r1) {
    for (let t = 0; t < 12; t++) {
      const a = Math.random() * 6.283,
        d = r0 + Math.random() * (r1 - r0),
        q = nearRoad(x + Math.cos(a) * d, z + Math.sin(a) * d, 4, 40);
      if (!q || q.d > 30) continue;
      const dd = Math.hypot(q.x - x, q.z - z);
      if (dd < r0 * 0.8 || dd > r1 * 1.2) continue;
      const p = this.p.rand();
      p.e = { a: q.s.a, b: q.s.b, r: q.r, l: q.s.l };
      p.t = q.t * q.s.l;
      p.dir = Math.random() < 0.5 ? 1 : -1;
      p.side = Math.random() < 0.5 ? 1 : -1;
      p.sp = 0.95 + Math.random() * 0.55;
      p.off = Math.random();
      p.fx = 0;
      p.fz = 0;
      p.idle = Math.random() < 0.22;
      this.place(p);
      // not inside the ramp of a flyover
      if (inFoot(p.x, p.z)) {
        this.p.remove(p);
        continue;
      }
      this.w.push(p);
      return;
    }
  }
  /**
   * Moves a walker to its spot on the footpath. dt 0 puts it there at once, otherwise it walks there.
   * lag is how many metres it still has to go: many when it crosses the road at a corner.
   */
  place(p, dt = 0) {
    const N = M.nodes,
      e = p.e,
      ax = N[e.a * 2],
      az = N[e.a * 2 + 1],
      bx = N[e.b * 2],
      bz = N[e.b * 2 + 1],
      dx = (bx - ax) / e.l,
      dz = (bz - az) / e.l;
    // o: metres from the middle of the road. Lanes have no footpath, so people walk inside the edge
    const o = e.r.b
      ? 9.9 + p.off * 1.2
      : e.r.c >= 4
        ? Math.max(0.2, e.r.w / 2 - 0.5 - p.off * 0.9)
        : e.r.w / 2 + 0.45 + p.off * (walkW(e.r) - 1);
    const x = ax + dx * p.t - dz * o * p.side,
      z = az + dz * p.t + dx * o * p.side;
    if (!dt) {
      p.x = x;
      p.z = z;
    } else {
      const d = Math.hypot(x - p.x, z - p.z),
        // not faster than somebody in a hurry
        k = Math.min(1, dt * 3, (2.4 * dt) / (d || 1));
      p.x += (x - p.x) * k;
      p.z += (z - p.z) * k;
      p.lag = d * (1 - k);
    }
    // it looks where it goes
    const r =
      dt && p.lag > 1.5
        ? Math.atan2(x - p.x, z - p.z)
        : Math.atan2(dx * p.dir, dz * p.dir) + (p.idle ? p.seed : 0);
    let d = r - p.r;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    p.r += dt ? d * Math.min(1, dt * 6) : d;
  }
  /**
   * Moves everybody by dt seconds. x, z is where you are: walkers far from it are replaced.
   * cars is a list of { x, z, h heading, v speed in m/s, L length, W width in metres } to step away from.
   */
  update(dt, x, z, cars) {
    const far = 130;
    for (let i = this.w.length - 1; i >= 0; i--) {
      const p = this.w[i];
      if (Math.hypot(p.x - x, p.z - z) > far + 25) {
        this.p.remove(p);
        this.w.splice(i, 1);
        continue;
      }
      let v = p.idle ? 0 : p.sp;
      for (const c of cars) {
        if (Math.abs(c.v) < 0.6) continue;
        const dx = p.x - c.x,
          dz = p.z - c.z,
          fx = Math.cos(c.h),
          fz = -Math.sin(c.h),
          // f: metres in front of its middle, the way it moves. l: metres to its side
          f = (dx * fx + dz * fz) * Math.sign(c.v),
          l = dz * fx - dx * fz,
          // inn: how far inside the strip it needs. The strip reaches half a second ahead of the bumper
          inn = c.W / 2 + 0.9 - Math.abs(l);
        if (inn <= 0 || f < -c.L / 2 - 0.3 || f > c.L / 2 + 1 + Math.abs(c.v) * 0.5) continue;
        // step out sideways, to the nearer side
        const k = Math.min(inn * 16, 7) * dt * (l < 0 ? -1 : 1);
        p.fx -= fz * k;
        p.fz += fx * k;
        v = 3.4;
        p.scare = 1;
      }
      // still crossing the road: get there first, then go on along the street
      if (!p.idle && !(p.lag > 1.5)) {
        p.t += v * dt * p.dir;
        // at the corner: pick another street, or turn round
        if (p.t < 0 || p.t > p.e.l) {
          const n = p.t < 0 ? p.e.a : p.e.b,
            o = M.adj[n].filter(E => E.r.c <= 4 && !E.r.e),
            E = o[(Math.random() * o.length) | 0];
          if (!E || (o.length < 2 && Math.random() < 0.5)) {
            p.dir *= -1;
            p.t = Math.max(0, Math.min(p.e.l, p.t));
          } else {
            p.e = E;
            p.t = 0;
            p.dir = 1;
            if (E.r.b !== 0) p.side = 1;
          }
        }
      }
      this.place(p, dt);
      // the footpath runs into the ramp of a flyover: turn round. Whoever is still inside after that goes
      p.turn = Math.max(0, (p.turn || 0) - dt);
      if (inFoot(p.x, p.z)) {
        let out = false;
        if (!p.turn && !p.idle) {
          p.turn = 3;
          p.dir *= -1;
          for (let k = 0; k < 12 && !out; k++) {
            p.t = Math.max(0, Math.min(p.e.l, p.t + 0.4 * p.dir));
            this.place(p);
            out = !inFoot(p.x, p.z);
          }
        }
        if (!out) {
          this.p.remove(p);
          this.w.splice(i, 1);
          continue;
        }
      }
      p.x += p.fx;
      p.z += p.fz;
      p.fx *= 0.0;
      p.fz *= 0.0;
      p.ph += v * dt * 4.4;
      p.amp += ((v ? Math.min(1.35, 0.55 + v * 0.25) : 0) - p.amp) * Math.min(1, dt * 6);
    }
    // at most three new walkers per frame. Close by at first, then out of sight
    let b = 3;
    while (this.w.length < this.n && b--) this.spawn(x, z, this.w.length < this.n * 0.6 ? 8 : 60, far);
  }
}
