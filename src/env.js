// Sky, sun, haze and rain.
//
// Exports: U, the values shared by all shaders, and makeEnv(), which builds the sky and the lights.
//
// Short names: st = weather state that the game changes, KEY = colours through the day,
// zen / hor = colour at the top of the sky and at the horizon, hemi = light from the whole sky,
// pm = tool that turns the sky into an environment map, es = small scene it photographs,
// rn = rain now, h = hour,
// Q = quality settings from main.js, C(h) = make a colour.
import * as THREE from 'three';
import { breathe } from './weather.js';
import './textures.js'; // nothing is used from it here; this only keeps the order in which files are loaded
/**
 * Shared shader uniforms. Give the same object to a material and it follows along by itself.
 * time: seconds. night, wet, rain: 0 to 1. noise: tileable noise image (textures.js).
 * pbA, pbB, pbMid: the PBR surfaces (surface.js).
 * refl.., reflW.., reflG..: images of the floor, water and glass mirrors, each with its matrix (M) and strength (On),
 *   and the planes of the floor (P) and the glass (GP): normal and distance. See mirror.js.
 * sunDir: direction to the sun, or to the moon at night. hero: set to the player's place on the ground.
 */
export const U = {
  time: { value: 0 },
  night: { value: 0 },
  wet: { value: 0 },
  rain: { value: 0 },
  noise: { value: null },
  pbA: { value: null },
  pbB: { value: null },
  pbMid: { value: new Float32Array(18) },
  refl: { value: null },
  reflM: { value: new THREE.Matrix4() },
  reflOn: { value: 0 },
  reflP: { value: new THREE.Vector4(0, 1, 0, 0) },
  reflW: { value: null },
  reflWM: { value: new THREE.Matrix4() },
  reflWOn: { value: 0 },
  reflG: { value: null },
  reflGM: { value: new THREE.Matrix4() },
  reflGP: { value: new THREE.Vector4() },
  reflGOn: { value: 0 },
  sunDir: { value: new THREE.Vector3(0, 1, 0) },
  hero: { value: new THREE.Vector3() },
};
const C = h => new THREE.Color(h);
// hour, zenith, horizon, sun colour, sun power, ambient power, exposure (not read at present)
const KEY = [
  [0, '#070b1c', '#1c2140', '#8fa4e0', 0.35, 0.34, 1],
  [4.6, '#0b1230', '#2b2c4e', '#8fa4e0', 0.35, 0.36, 1],
  [5.6, '#3d5488', '#e7a27e', '#ff9a5c', 1.3, 0.6, 1],
  [7, '#5c8bc0', '#f3d3aa', '#ffcf96', 3.2, 0.85, 1],
  [10, '#4a86c8', '#d5dcd8', '#fff0d8', 4.4, 1, 1],
  [14, '#4c86c4', '#dcdccf', '#fff1da', 4.3, 1, 1],
  [16.4, '#5f93cc', '#f6dcae', '#ffd796', 4.4, 1.15, 1],
  [17.5, '#5a74b0', '#fbad6c', '#ff9a50', 3.5, 1.0, 1],
  [18.3, '#2c3468', '#d4708a', '#ff6a4a', 1.0, 0.8, 1],
  [19.2, '#0e1433', '#3a3158', '#8fa4e0', 0.32, 0.4, 1],
  [24, '#070b1c', '#1c2140', '#8fa4e0', 0.35, 0.34, 1],
].map(k => [k[0], C(k[1]), C(k[2]), C(k[3]), k[4], k[5], k[6]]);
/**
 * Builds sky, sun, fog and rain.
 * @param {THREE.WebGLRenderer} renderer
 * @param {THREE.Scene} scene
 * @param {object} Q quality level: shadow, shadowR, rain and fog are used
 * @returns {{st, set, sky, sun, hemi, rain, air, fogC}} st is the weather state, set runs every frame,
 *   air and fogC are how thick the fog is and its colour
 */
export function makeEnv(renderer, scene, Q) {
  // ---- sky dome: gradient, sun disc, clouds, stars
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(4200, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        zen: { value: C('#48c') },
        hor: { value: C('#fff') },
        sunC: { value: C('#fff') },
        sunD: U.sunDir,
        night: U.night,
        time: U.time,
        cover: { value: 0.42 },
        noise: U.noise,
        sunUp: { value: 1 },
        // haze in front of the sky where there is no fog pass: how much, looking straight up, and its colour
        veil: { value: 0 },
        veilC: { value: new THREE.Color() },
      },
      vertexShader: `
          varying vec3 d;
          void main() {
            d=position;
            gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
            gl_Position.z=gl_Position.w*.99999;
          }
        `,
      fragmentShader: `
        varying vec3 d;
        uniform vec3 zen,hor,sunC,sunD,veilC;
        uniform float night,time,cover,sunUp,veil;
        uniform sampler2D noise;
        float cl(vec2 p) {
          vec4 a=texture2D(noise,p),b=texture2D(noise,p*3.1+.2);
          return a.r*.72+b.g*.28;
        }
        void main() {
          vec3 v=normalize(d);
          float h=max(v.y,0.);
          vec3 c=mix(hor,zen,pow(smoothstep(0.,.75,h),.55));
          float s=max(dot(v,sunD),0.);
          c+=sunC*(pow(s,8.)*.16+pow(s,64.)*.35)*(1.-night*.8);
          float glow=smoothstep(.99955,.99975,s);
          c+=sunC*glow*mix(14.,3.,night);
          if(v.y>.015) {
            vec2 p=v.xz/(v.y+.12);
            vec2 w=vec2(time*.0016,time*.0007);
            float n=cl(p*.075+w);
            float n2=cl(p*.075+w+sunD.xz*.012);
            float a=smoothstep(1.-cover-.12,1.-cover+.16,n)*smoothstep(.015,.16,v.y);
            float lit=clamp(.62+(n-n2)*5.,0.,1.4);
            vec3 dark=mix(zen*.55+hor*.32,vec3(.36,.38,.42)*(.25+.75*(1.-night)),smoothstep(.6,1.,cover)),cc=mix(dark,mix(hor,sunC,.45)*1.12+pow(s,6.)*sunC*.5,lit*(1.-smoothstep(.65,1.,cover)*.75));
            cc=mix(cc,zen*.9+hor*.22,night*.75);
            c=mix(c,cc,a*.93);
            vec2 g=v.xz/(1.+v.y)*170.;
            vec2 id=floor(g);
            float r=fract(sin(dot(id,vec2(12.98,78.2)))*43758.5);
            float st=step(.985,r)*smoothstep(.35,.0,length(fract(g)-.5));
            glow*=1.-a*.93;
            c+=st*night*(1.-a)*(.4+.6*sin(time*2.+r*90.))*smoothstep(.05,.4,h);
          }
          float far=exp(-veil/max(v.y,.02));
          c=mix(veilC,c,far);
          glow*=far;
          // alpha: see glow.js
          gl_FragColor=vec4(c,1.-glow);
        }
      `,
    }),
  );
  sky.frustumCulled = false;
  sky.renderOrder = 70;
  scene.add(sky);
  // ---- sun with shadows, sky light, haze
  const sun = new THREE.DirectionalLight(0xffffff, 4);
  sun.castShadow = true;
  const sz = Q.shadow;
  sun.shadow.mapSize.set(sz, sz);
  const R = Q.shadowR;
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 10, far: 900 });
  sun.shadow.bias = -0.00025;
  sun.shadow.normalBias = 0.09;
  sun.shadow.radius = 2.2;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x6b5a45, 1);
  scene.add(hemi);
  scene.fog = new THREE.FogExp2(0xffffff, 0.0006);
  // ---- a copy of the sky with plain ground below, photographed for reflections on shiny things
  const pm = new THREE.PMREMGenerator(renderer),
    es = new THREE.Scene(),
    sky2 = new THREE.Mesh(sky.geometry, sky.material.clone());
  for (const k in sky.material.uniforms) sky2.material.uniforms[k] = sky.material.uniforms[k];
  es.add(sky2);
  const gnd = new THREE.Mesh(
    new THREE.CircleGeometry(4000, 24).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x555048 }),
  );
  gnd.position.y = -30;
  es.add(gnd);
  // ---- rain: each drop is a short line. The box of drops wraps around the camera in the shader.
  const RN = Q.rain,
    rp = new Float32Array(RN * 6),
    ro = new Float32Array(RN * 2);
  for (let i = 0; i < RN; i++) {
    const x = Math.random() * 50,
      y = Math.random() * 26,
      z = Math.random() * 50;
    rp.set([x, y, z, x, y, z], i * 6);
    ro[i * 2 + 1] = 1;
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
  rg.setAttribute('e', new THREE.BufferAttribute(ro, 1));
  const rain = new THREE.LineSegments(
    rg,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        time: U.time,
        cam: { value: new THREE.Vector3() },
        k: U.rain,
        col: { value: C('#cfd8e0') },
      },
      vertexShader: `
          attribute float e;
          uniform float time;
          uniform vec3 cam;
          varying float a;
          void main() {
            vec3 p=position;
            p.y-=time*19.;
            p.x-=time*2.5;
            vec3 o=cam-vec3(25.,9.,25.);
            p=mod(p-o,vec3(50.,26.,50.))+o;
            p.y+=e*.62;
            p.x+=e*.08;
            a=e;
            gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
          }
        `,
      fragmentShader: `
          uniform float k;
          uniform vec3 col;
          varying float a;
          void main() {
            gl_FragColor=vec4(col,.30*k*a);
          }
        `,
    }),
  );
  rain.frustumCulled = false;
  rain.visible = false;
  scene.add(rain);
  // hour 0..24, cloud cover 0..1, rainT and wetT: the rain and wetness to drift towards (0..1),
  // season: 0..5, see weather.js, hold: season held in the menu, or null, fog: 0 by the weather, 1 thick, 2 none, day: counts up,
  // last and lastC: hour and rain when the environment map was last made, flash: seconds of lightning left
  const st = {
    hour: 8.2,
    cloud: 0.42,
    rainT: 0,
    wetT: 0,
    last: -9,
    lastC: -9,
    flash: 0,
    season: 2,
    hold: null,
    fog: 0,
    day: 0,
  };
  // the fog in the air, see weather.js. fogC: its colour
  const air = {},
    fogC = new THREE.Color();
  let envRT = null;
  const a = new THREE.Color(),
    b = new THREE.Color();
  /**
   * Updates everything for this frame from st.
   * @param {number} dt seconds since the last frame
   * @param {THREE.Camera} cam
   * @param {THREE.Vector3} focus point on the ground that shadows are centred on
   */
  function set(dt, cam, focus) {
    U.time.value += dt;
    U.rain.value += (st.rainT - U.rain.value) * Math.min(1, dt * 0.5);
    // streets get wet quickly and dry slowly
    const wt = Math.max(st.wetT, st.rainT);
    U.wet.value += (wt - U.wet.value) * Math.min(1, dt * (wt > U.wet.value ? 0.35 : 0.02));
    // ---- find the two KEY rows around this hour and blend them
    const h = ((st.hour % 24) + 24) % 24;
    let i = 0;
    while (i < KEY.length - 2 && KEY[i + 1][0] <= h) i++;
    const p = KEY[i],
      q = KEY[i + 1],
      t = (h - p[0]) / (q[0] - p[0]),
      sm = sky.material.uniforms,
      rn = U.rain.value;
    const L = n => p[n] + (q[n] - p[n]) * t;
    sm.zen.value.copy(p[1]).lerp(q[1], t);
    sm.hor.value.copy(p[2]).lerp(q[2], t);
    sm.sunC.value.copy(p[3]).lerp(q[3], t);
    sm.cover.value = Math.min(1, st.cloud * (1 - U.night.value * 0.45) + rn * 0.6);
    const grey = a.setRGB(0.42, 0.45, 0.48);
    const lum = 0.25 + 0.75 * (1 - U.night.value);
    sm.zen.value.lerp(b.copy(grey).multiplyScalar(lum * 0.7), rn * 0.8);
    sm.hor.value.lerp(b.copy(grey).multiplyScalar(lum * 1.15), rn * 0.75);
    // ---- one light plays the sun by day and the moon by night (isN). an: angle along its path
    const isN = h < 5.2 || h > 18.75;
    const an = isN ? (((h < 12 ? h + 24 : h) - 18.75) / 10.45) * Math.PI : ((h - 5.2) / 13.55) * Math.PI;
    U.sunDir.value
      .set(-Math.cos(an) * -0.9, Math.max(0.09, Math.sin(an) * (isN ? 0.75 : 0.9)), 0.42)
      .normalize();
    U.night.value =
      h < 12 ? 1 - THREE.MathUtils.smoothstep(h, 4.9, 6.2) : THREE.MathUtils.smoothstep(h, 17.4, 18.9);
    const f = focus;
    const tx = (R * 2) / sz;
    sun.color.copy(sm.sunC.value);
    sun.intensity = L(4) * (1 - rn * 0.88);
    hemi.color.copy(sm.zen.value).lerp(sm.hor.value, 0.55);
    hemi.color.lerp(b.set('#6b7fb8'), U.night.value * 0.5);
    hemi.groundColor.copy(sm.hor.value).multiplyScalar(0.5);
    hemi.intensity = L(5) * (4.3 - rn * 0.6) * (1 + U.night.value * 1.5);
    // move the shadow camera in steps of eight shadow pixels, so that shadow edges do not crawl
    sun.target.position.set(Math.round(f.x / tx / 8) * tx * 8, 0, Math.round(f.z / tx / 8) * tx * 8);
    sun.position.copy(sun.target.position).addScaledVector(U.sunDir.value, 420);
    scene.fog.color.copy(sm.hor.value).lerp(sm.zen.value, 0.18);
    // haze: thicker in rain, at night and around a quarter to seven in the morning
    scene.fog.density =
      0.00042 +
      rn * 0.0011 +
      U.night.value * 0.00022 +
      (h > 5 && h < 8.5 ? 0.00035 * (1 - Math.abs(h - 6.7) / 1.9) : 0);
    // ---- fog: takes away sun and gives back light from all sides
    breathe(air, st, dt, h, rn, U.wet.value);
    fogC.copy(scene.fog.color);
    sm.veil.value = Q.fog ? 0 : air.k * air.top;
    sm.veilC.value.copy(fogC);
    const veil = 1 - Math.exp(-air.k * air.top * 0.7);
    sun.intensity *= 1 - veil * 0.6;
    hemi.intensity *= 1 + veil * 0.12;
    if (st.flash > 0) {
      st.flash -= dt;
      hemi.intensity += Math.max(0, st.flash) * 14 * (Math.sin(st.flash * 70) > 0 ? 1 : 0.3);
    }
    sky.position.set(cam.position.x, 0, cam.position.z);
    rain.visible = rn > 0.02;
    rain.material.uniforms.cam.value.copy(cam.position);
    // the environment map is slow to make, so only when the hour or the rain has changed enough
    if (Math.abs(h - st.last) > 0.2 || Math.abs(rn - st.lastC) > 0.2) {
      st.last = h;
      st.lastC = rn;
      gnd.material.color.copy(hemi.groundColor);
      const o = envRT;
      envRT = pm.fromScene(es, 0, 1, 9000);
      scene.environment = envRT.texture;
      o?.dispose();
    }
    scene.environmentIntensity = 1.35 + U.night.value * 0.9;
  }
  return { st, set, sky, sun, hemi, rain, air, fogC };
}
