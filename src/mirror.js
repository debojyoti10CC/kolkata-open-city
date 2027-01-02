// Flat mirrors: wet streets, polished platforms, pools, the river and glass walls show the real scene upside down.
//
// Exports: makeMirrors() (draws the mirror images, once per frame), mirrored() (makes a floor material reflect),
// MIRROR, REFL, REFLW and REFLG (shader lines for materials that read a mirror image themselves).
//
// There are three mirrors, each with its own image, so that they can be seen at the same time:
//   floor: whatever lies flat at one height: the wet street, a wet flyover, a metro platform, a pool
//   water: the river and all ponds, 3.6 m below the street
//   glass: one wall of a building, the one that fills most of the view
// A mirror image is the scene drawn again, so only Q.mirrors of them are drawn per frame and the mirrors take turns.
// An image that is a frame old still fits, because it is laid on with the matrix it was drawn with.
//
// Short names: vc = the mirrored camera, n and d = the plane of a mirror (a point p lies on it if n.p = d),
// rt = image, on = strength 0 to 1, U = shared shader values, see env.js.
import * as THREE from 'three';
import { U } from './env.js';
import { M, inWater, inside } from './geo.js';
/** Height of all water. */
const WATER = -3.6;
/** Shader functions mirrorAt(image, matrix, place, how far to bend, blur level) and mrMix(), which lays that on. */
export const MIRROR = `
  #define GLOW_MIRROR
  // light of its own in what the mirror shows, and how much of the mirror you see: for glow.js
  vec3 mrE=vec3(0.);
  float mrK=0.;
  vec3 mrMix(vec3 c,vec3 r,float k) {
    mrK=k;
    return mix(c,r,k);
  }
  vec3 mirrorAt(sampler2D t,mat4 m,vec3 p,vec2 bend,float lod) {
    vec4 q=m*vec4(p,1.);
    vec2 u=q.xy/q.w+bend;
    vec4 a;
    if(lod<1.) {
      a=textureLod(t,u,max(lod,0.));
      mrE=a.rgb*clamp(1.-a.a,0.,1.);
      return a.rgb;
    }
    // small mip levels are blocky: four of them, one above the other. Rough floors smear upwards anyway
    float s=exp2(lod)*.8/float(textureSize(t,0).y);
    vec3 c=vec3(0.);
    for(int i=0;i<4;i++) {
      a=textureLod(t,u+vec2(0.,(float(i)-1.5)*s),lod-.6);
      c+=a.rgb;
      mrE+=a.rgb*clamp(1.-a.a,0.,1.)*.25;
    }
    return c*.25;
  }
`;
/** Shader lines for the floor mirror. reflP: its plane, n and d. floorOn(p): how strongly the place p may use it. */
export const REFL = `
  uniform sampler2D refl;
  uniform mat4 reflM;
  uniform float reflOn;
  uniform vec4 reflP;
  float floorOn(vec3 p) {
    return reflOn*smoothstep(.45,.25,abs(dot(reflP.xyz,p)-reflP.w));
  }
  ${MIRROR}
`;
/** Shader lines for the water mirror. */
export const REFLW = `uniform sampler2D reflW;uniform mat4 reflWM;uniform float reflWOn;${MIRROR}`;
/** Shader lines for the glass mirror. reflGP: its plane, n and d. */
export const REFLG = `uniform sampler2D reflG;uniform mat4 reflGM;uniform vec4 reflGP;uniform float reflGOn;${MIRROR}`;
/**
 * Makes a standard material reflect like a polished floor wherever it lies flat at the height of the floor mirror.
 * Call it last, after patch() and surf().
 * @param {THREE.Material} m
 * @param {object} o f0: how much it reflects when you look straight down, bend: how much its relief bends the image,
 *   wet: 1 to reflect only in rain, with puddles, ripple: 1 for the moving surface of a pool
 */
export function mirrored(m, o = {}) {
  const f = m.onBeforeCompile,
    key = m.customProgramCacheKey(),
    F = v => Number(v).toFixed(3);
  m.onBeforeCompile = (s, r) => {
    f.call(m, s, r);
    for (const k of ['refl', 'reflM', 'reflOn', 'reflP', 'noise', 'wet', 'time']) s.uniforms[k] = U[k];
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 mrP;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nmrP=(modelMatrix*vec4(position,1.)).xyz;');
    // stone() has these two already
    const has = s.fragmentShader.includes('uniform sampler2D noise');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `
          #include <common>
          varying vec3 mrP;
          uniform float wet,time;
          ${has ? '' : 'uniform sampler2D noise;'}
          ${REFL}
        `,
      )
      .replace(
        '#include <clearcoat_normal_fragment_begin>',
        o.ripple
          ? `
            {
              vec2 a=texture2D(noise,mrP.xz/7.+time*vec2(.011,.006)).rg,b=texture2D(noise,mrP.xz/2.6-time*vec2(.013,.017)).gb;
              normal=normalize(normal+(viewMatrix*vec4((a.x+b.x-1.)*.16,0.,(a.y+b.y-1.)*.16,0.)).xyz);
            }
            #include <clearcoat_normal_fragment_begin>
          `
          : '#include <clearcoat_normal_fragment_begin>',
      )
      .replace(
        '#include <opaque_fragment>',
        `
          {
            vec3 N=inverseTransformDirection(normal,viewMatrix);
            float k=floorOn(mrP)*smoothstep(.7,.9,N.y),ro=roughnessFactor;
            ${
              o.wet
                ? `
                  float pud=smoothstep(.50,.60,texture2D(noise,mrP.xz/170.).g*.45+texture2D(noise,mrP.xz/23.).r*.62);
                  k*=wet*mix(.7,1.,pud);
                  ro=mix(.45,.08,pud);
                  N=normalize(mix(N,vec3(0.,1.,0.),pud));
                `
                : ''
            }
            if(k>.01) {
              vec3 V=normalize(cameraPosition-mrP);
              float fr=${F(o.f0 ?? 0.05)}+${F(1 - (o.f0 ?? 0.05))}*pow(1.-max(dot(V,N),0.),5.);
              vec3 r=mirrorAt(refl,reflM,mrP,N.xz*${F(o.bend ?? 0.1)},ro*5.5);
              outgoingLight=mrMix(outgoingLight,r,clamp(fr*(1.-ro*.6)*k,0.,.9));
            }
          }
          #include <opaque_fragment>
        `,
      );
  };
  m.customProgramCacheKey = () => key + '|mr' + JSON.stringify(o);
  return m;
}
/**
 * Prepares the mirrors.
 * @param {object} Q quality level: refl, mirrors and glass are used
 * @returns {{update: Function, list: object}} update draws the images; call it every frame before the scene itself
 */
export function makeMirrors(renderer, scene, Q) {
  const W = Q.refl,
    // stands in for an image while that image is being drawn, since the graphics chip cannot read and write it at once
    none = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  none.needsUpdate = true;
  for (const k of ['refl', 'reflW', 'reflG']) U[k].value = none;
  // tex, mat, on: names of the shared values. last: number of the frame it was drawn in, -1 never
  const make = (tex, mat, on, size) => ({
    tex: U[tex],
    mat: U[mat],
    on: U[on],
    n: new THREE.Vector3(0, 1, 0),
    d: 0,
    want: false,
    last: -1,
    rt: new THREE.WebGLRenderTarget(size, Math.round(size * 0.56), {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      // the layers of the ground need it
      stencilBuffer: true,
    }),
  });
  const list = {
    floor: make('refl', 'reflM', 'reflOn', W),
    water: make('reflW', 'reflWM', 'reflWOn', W),
    glass: make('reflG', 'reflGM', 'reflGOn', Q.glass ? W : 1),
  };
  const all = Object.values(list),
    vc = new THREE.PerspectiveCamera(),
    f = new THREE.Vector3(),
    tg = new THREE.Vector3(),
    tilt = new THREE.Vector3(),
    pl = new THREE.Plane(),
    cp = new THREE.Vector4(),
    q = new THREE.Vector4();
  /** Draws the image of mirror m as seen from cam. hide: things to leave out. */
  function draw(m, cam, hide, haze) {
    // ---- the camera behind the mirror
    const { n, d } = m,
      flip = v => v.addScaledVector(n, -2 * (n.dot(v) - d));
    vc.fov = cam.fov;
    vc.aspect = cam.aspect;
    vc.near = 0.2;
    vc.far = 2000;
    vc.layers.mask = cam.layers.mask;
    cam.getWorldDirection(f);
    tg.copy(cam.position).add(f);
    vc.position.copy(cam.position);
    flip(vc.position);
    flip(tg);
    vc.up.set(0, 1, 0).applyQuaternion(cam.quaternion).reflect(n);
    vc.lookAt(tg);
    vc.updateMatrixWorld();
    vc.updateProjectionMatrix();
    // the first matrix moves clip space (-1..1) to texture space (0..1)
    m.mat.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(vc.projectionMatrix)
      .multiply(vc.matrixWorldInverse);
    // ---- cut off all that lies behind the mirror, by laying the near plane into it (Lengyel, Oblique View Frustum)
    pl.set(n, -d - 0.02).applyMatrix4(vc.matrixWorldInverse);
    cp.set(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant);
    const e = vc.projectionMatrix.elements;
    q.set((Math.sign(cp.x) + e[8]) / e[0], (Math.sign(cp.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    cp.multiplyScalar(2 / cp.dot(q));
    e[2] = cp.x;
    e[6] = cp.y;
    e[10] = cp.z + 1;
    e[14] = cp.w;
    // ---- draw without mirrors in the mirror. The shadows of this frame are left for the real picture to make
    const was = hide.map(o => o.visible),
      on = all.map(o => o.on.value),
      s = renderer.shadowMap.needsUpdate;
    hide.forEach(o => (o.visible = false));
    all.forEach(o => (o.on.value = 0));
    renderer.shadowMap.needsUpdate = false;
    m.tex.value = none;
    renderer.setRenderTarget(m.rt);
    renderer.clear();
    // the fog pass does not see into mirrors, so plain haze stands in for it
    const { density } = scene.fog;
    scene.fog.density += haze;
    renderer.render(scene, vc);
    scene.fog.density = density;
    renderer.setRenderTarget(null);
    m.tex.value = m.rt.texture;
    renderer.shadowMap.needsUpdate = s;
    all.forEach((o, i) => (o.on.value = on[i]));
    hide.forEach((o, i) => (o.visible = was[i]));
  }
  /** Is there water in view, close enough to be worth a mirror? The higher you are, the further you see it. */
  function seesWater(cam) {
    const a = Math.atan2(f.z, f.x),
      p = cam.position,
      far = Math.min(900, 90 + Math.max(0, p.y) * 22);
    if (p.y < WATER + 0.1) return false;
    if (inWater(p.x, p.z)) return true;
    for (let r = 12; r < far; r *= 1.55)
      for (let i = -3; i <= 3; i++)
        if (inWater(p.x + Math.cos(a + i * 0.24) * r, p.z + Math.sin(a + i * 0.24) * r)) return true;
    return false;
  }
  // ---- the glass wall
  const near = [];
  /** The wall that fills most of the view: { b building, i number of the wall, x, z a corner, nx, nz, w how much }. */
  function bestWall(cam, now) {
    const p = cam.position;
    let best = null;
    near.length = 0;
    M.bg.near(p.x + f.x * 35, p.z + f.z * 35, 75, near);
    // a building can lie in several squares of the grid
    const set = new Set(near);
    for (const b of set) {
      // glass towers, and shop windows a little
      const k = b.dead ? 0 : b.s == 4 ? 1 : b.st ? 0.1 : 0;
      if (!k) continue;
      const o = b.p,
        N = o.length / 2;
      let A = 0;
      for (let i = 0, j = N - 1; i < N; j = i++) A += o[j * 2] * o[i * 2 + 1] - o[i * 2] * o[j * 2 + 1];
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N,
          dx = o[j * 2] - o[i * 2],
          dz = o[j * 2 + 1] - o[i * 2 + 1],
          l = Math.hypot(dx, dz);
        if (l < 1.9) continue;
        const s = A > 0 ? 1 : -1,
          nx = (s * dz) / l,
          nz = (-s * dx) / l,
          D = (p.x - o[i * 2]) * nx + (p.z - o[i * 2 + 1]) * nz;
        if (D < 0.4) continue;
        // the place on the wall nearest to what the camera looks at
        let t = 0.5;
        const v = f.x * nx + f.z * nz;
        if (v < -0.05)
          t = ((p.x + (f.x * D) / -v - o[i * 2]) * dx + (p.z + (f.z * D) / -v - o[i * 2 + 1]) * dz) / (l * l);
        t = Math.max(0.1, Math.min(0.9, t));
        const x = o[i * 2] + dx * t,
          z = o[i * 2 + 1] + dz * t,
          r = Math.max(4, Math.hypot(x - p.x, z - p.z)),
          c = ((x - p.x) * f.x + (z - p.z) * f.z) / r;
        if (c < 0.35 || r > 110) continue;
        const h = b.s == 4 ? Math.min(b.h, 30) : 3.3,
          same = now && now.b == b && now.i == i;
        const w = (k * Math.min(l, 40) * h * D * c * (same ? 1.35 : 1)) / r ** 3;
        if (w < 0.02 || (best && w <= best.w)) continue;
        // something in between?
        let free = true;
        for (let u = 1; u < 9 && free; u++) {
          const X = p.x + ((x - p.x) * u) / 9,
            Z = p.z + ((z - p.z) * u) / 9;
          for (const g of set) if (g != b && !g.dead && g.h > p.y && inside(X, Z, g.p)) free = false;
        }
        if (free) best = { b, i, x, z, nx, nz, w };
      }
    }
    return best;
  }
  let nf = 0,
    // turn: how many images may still be drawn. wall: the one in the mirror, next: the one it should be
    turn = 0,
    wall = null,
    next = null;
  /**
   * Decides which mirrors are in view and draws those whose turn it is.
   * @param {THREE.PerspectiveCamera} cam
   * @param {number} dt seconds since the last frame
   * @param {object} o y: height of the floor that reflects now, or null.
   *   deck: { x, z, gx, gz } if it is the ramp of a flyover: a place on it and how much it rises per metre there. under: below the ground, where there is
   *   neither water nor glass. flat: things that lie in the floor or water. always: things no mirror shows.
   *   haze: fog in the air, see weather.js.
   *   fine: small details, only shown in the floor mirror and only if Q.mirrors is 2 or more
   */
  function update(cam, dt, o) {
    if (!Q.mirrors) return;
    const { floor, water, glass } = list;
    nf++;
    cam.updateMatrixWorld();
    cam.getWorldDirection(f);
    floor.want = o.y !== null;
    if (floor.want) {
      const { deck: k } = o,
        was = floor.d;
      // ramps are made of short straight pieces, so the mirror tilts softly from one to the next
      tilt.set(k ? -k.gx : 0, 1, k ? -k.gz : 0).normalize();
      if (k) floor.n.lerp(tilt, Math.min(1, dt * 8)).normalize();
      else floor.n.copy(tilt);
      floor.d = k ? floor.n.x * k.x + floor.n.y * o.y + floor.n.z * k.z : o.y;
      if (!k && Math.abs(was - o.y) > 0.5) floor.last = -1;
      floor.want = floor.n.dot(cam.position) - floor.d > 0.05;
    }
    // looking for water and walls takes a moment, so not every frame
    if (o.under) water.want = false;
    else if (nf % 10 == 1) water.want = seesWater(cam);
    water.d = WATER;
    if (Q.glass && nf % 12 == 2) next = o.under ? null : bestWall(cam, wall);
    if (o.under) next = null;
    const same = wall && next && wall.b == next.b && wall.i == next.i;
    // fade the old wall out before the new one comes in
    if (!same && (!wall || glass.on.value < 0.02)) {
      wall = next;
      glass.last = -1;
      if (wall) {
        glass.n.set(wall.nx, 0, wall.nz);
        glass.d = wall.x * wall.nx + wall.z * wall.nz;
        U.reflGP.value.set(wall.nx, 0, wall.nz, glass.d);
      }
    }
    glass.want = !!wall && (!!same || wall === next) && glass.n.dot(cam.position) - glass.d > 0.1;
    // ---- the images, the oldest first
    const due = all.filter(m => m.want || m.on.value > 0.02).sort((a, b) => a.last - b.last);
    turn = Math.min(turn + Q.mirrors, Math.max(1, Q.mirrors));
    for (const m of due) {
      if (turn < 1) break;
      if (m.n.dot(cam.position) - m.d < 0.03) continue;
      const hide = [...o.always];
      // from below, the ground would cover everything. In glass you see it, and the water too
      if (m != glass) hide.push(...o.flat);
      if (m != floor || Q.mirrors < 2) hide.push(...o.fine);
      draw(m, cam, hide, o.haze);
      m.last = nf;
      turn--;
    }
    // ---- fade in once there is an image, and out when no longer wanted
    for (const m of all) {
      const to = m.want && m.last > 0 ? 1 : 0,
        v = m.on.value;
      m.on.value = m == floor ? to : v + Math.max(-dt * 4, Math.min(dt * 3, to - v));
    }
    U.reflP.value.set(floor.n.x, floor.n.y, floor.n.z, floor.d);
  }
  return { update, list };
}
