// Start of the game. Picks a quality level, builds the world, then runs the frame loop.
//
// There are no exports. boot() does everything and puts the main objects on window.K, which the
// scripts in tools/ and the browser console use.
//
// Address options: ?q=low|mid|high forces a quality level, ?film and ?test stop the automatic loop
// so that a script can call K.frame() itself.
//
// Short names: q = address options, Q = settings of the chosen quality level, g = the Game,
// cam = camera, comp = effect composer, U = values shared by all shaders (see env.js),
// CG = objects shared by city.js, L = objects shared by landmarks.js, ao = ambient occlusion,
// spd / sp = the speed blur and its pass, tm = tone mapping, dpr = device pixel ratio.
import * as Geo from './geo.js';
import * as THREE from 'three';
import {
  EffectComposer,
  RenderPass,
  EffectPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  Effect,
  EffectAttribute,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import '@fontsource/galada/bengali-400.css';
import '@fontsource/galada/latin-400.css';
import '@fontsource/baloo-da-2/bengali-700.css';
import '@fontsource/baloo-da-2/latin-700.css';
import '@fontsource/hind-siliguri/latin-400.css';
import '@fontsource/hind-siliguri/latin-600.css';
import '@fontsource/hind-siliguri/latin-700.css';
import '@fontsource/hind-siliguri/bengali-600.css';
import './style.css';
import { deckAt, loadMap, M } from './geo.js';
import { makeEnv, U } from './env.js';
import { makeMirrors } from './mirror.js';
import { Glow } from './glow.js';
import { Fog } from './fog.js';
import { Grade } from './grade.js';
import { noiseTex } from './textures.js';
import { makeSurfaces } from './surface.js';
import { buildCity, updateCity, cityLights, fineMeshes, G as CG } from './city.js';
import { buildLandmarks, landLights, L } from './landmarks.js';
import * as Outer from './outer.js';
import { vehLights } from './vehicles.js';
import { Game } from './game.js';
import { startNewGame } from './new-game.js';
import { $ } from './ui.js';
const q = new URLSearchParams(location.search);
/**
 * Quality levels. shadow: shadow map size in pixels. shadowR: half the width of the shadowed area, metres.
 * rain: number of drops. refl: width of the mirror images in pixels.
 * mirrors: how many of them are drawn per frame, 0 turns them off. glass: 1 if walls of glass get one. lite: 1 for simpler ground.
 * leaf: leaf cards per tree. treeN: metres up to which trees are drawn in full. people, cars: how many.
 * lamps: real lights kept near the player. dpr: highest pixel ratio. ao: ambient occlusion, 0 off, 2 better.
 * tex: pixels per side of the PBR surfaces, 0 for none. near: how far people keep their fine bodies, 1 is normal.
 * det: metres around the camera that get balconies, signs and so on. fine: the same for window frames, pipes,
 * street furniture and other small things. smaa: smooth edges, 1 on.
 * glow: how wide lamps glow, in steps that each double the width.
 * fog: steps along the view, scale of its picture, street lamps with a halo, and the least fog worth
 * drawing. null: plain haze instead, which costs nothing.
 */
const LEVEL = {
  low: {
    shadow: 1024,
    shadowR: 90,
    rain: 2500,
    refl: 1,
    mirrors: 0,
    glass: 0,
    lite: 1,
    leaf: 70,
    treeN: 70,
    people: 46,
    cars: 20,
    lamps: 0,
    dpr: 1,
    ao: 0,
    det: 260,
    fine: 0,
    tex: 0,
    smaa: 0,
    glow: 5,
    near: 0.7,
    fog: null,
  },
  mid: {
    shadow: 2048,
    shadowR: 120,
    rain: 5000,
    refl: 640,
    mirrors: 0.5,
    glass: 0,
    leaf: 110,
    treeN: 110,
    people: 90,
    cars: 32,
    lamps: 4,
    dpr: 1.25,
    ao: 1,
    det: 390,
    fine: 0,
    tex: 0,
    smaa: 1,
    glow: 7,
    near: 0.7,
    fog: null,
  },
  high: {
    shadow: 4096,
    shadowR: 170,
    rain: 9000,
    refl: 1024,
    mirrors: 2,
    glass: 1,
    leaf: 150,
    treeN: 170,
    people: 150,
    cars: 44,
    lamps: 6,
    dpr: 1.5,
    ao: 2,
    det: 520,
    fine: 170,
    tex: 512,
    smaa: 1,
    glow: 7,
    near: 1,
    fog: { steps: 20, scale: 0.5, lamps: 14, min: 0.0004 },
  },
};
/** Blurs the edges of the picture outwards when driving fast. Uniform k is the strength, 0 is off. */
class Speed extends Effect {
  constructor() {
    super(
      'Speed',
      `
        uniform float k;
        void mainImage(const in vec4 i,const in vec2 uv,out vec4 o) {
          vec2 d=uv-vec2(.5,.54);
          float r=smoothstep(.16,.8,length(d));
          vec3 c=i.rgb;
          float w=1.;
          for(int s=1;s<8;s++) {
            c+=texture2D(inputBuffer,uv-d*r*k*float(s)/8.).rgb;
            w+=1.;
          }
          o=vec4(c/w,i.a);
        }
      `,
      { attributes: EffectAttribute.CONVOLUTION, uniforms: new Map([['k', new THREE.Uniform(0)]]) },
    );
  }
}
// loading times: window.PT collects [step, milliseconds since this script started]
let pt = performance.now();
window.PT = [];
// prog(k) moves the loading bar, k from 0 to 1. pause() lets the browser draw it.
const prog = k => {
    PT.push([+k.toFixed(2), Math.round(performance.now() - pt)]);
    $('#bar').style.transform = `scaleX(${k})`;
  },
  pause = () => new Promise(r => setTimeout(r));
/** Loads the map, builds the scene and starts the loop. Runs once. */
async function boot() {
  const renderer = new THREE.WebGLRenderer({
    canvas: $('#view'),
    antialias: false,
    powerPreference: 'high-performance',
    stencil: false,
    preserveDrawingBuffer: q.has('film'),
  });
  // ---- choose a quality level from the graphics chip, unless the address says which
  const gl = renderer.getContext(),
    ex = gl.getExtension('WEBGL_debug_renderer_info'),
    gpu = ex ? gl.getParameter(ex.UNMASKED_RENDERER_WEBGL) : '';
  const mob = matchMedia('(pointer:coarse)').matches;
  const lv =
    q.get('q') ||
    (mob
      ? 'low'
      : /RTX|GTX 1[06]|Radeon RX|Apple M|Arc/i.test(gpu)
        ? 'high'
        : /Intel|SwiftShader|Mali|Adreno/i.test(gpu)
          ? 'low'
          : 'mid');
  const Q = { ...(LEVEL[lv] || LEVEL.mid) };
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;
  let dpr = Math.min(devicePixelRatio, Q.dpr);
  if (q.has('film')) dpr = 1;
  renderer.setPixelRatio(dpr);
  renderer.info.autoReset = false;
  const scene = new THREE.Scene(),
    cam = new THREE.PerspectiveCamera(58, 1, 0.25, 6000);
  // ---- the map, and the Bengali and English fonts that signs are drawn with
  await Promise.all([
    loadMap(),
    ...['700 40px "Baloo Da 2"', '400 40px Galada', '600 20px "Hind Siliguri"'].flatMap(f => [
      document.fonts.load(f, 'কলকাতা'),
      document.fonts.load(f, 'Kolkata'),
    ]),
  ]);
  prog(0.12);
  await pause();
  U.noise.value = noiseTex();
  await makeSurfaces(Q.tex, pause);
  const env = makeEnv(renderer, scene, Q),
    mirrors = makeMirrors(renderer, scene, Q);
  await pause();
  // landmarks go first: lamps and trees then keep clear of the walls they add. markBlocked() flags lanes with a wall in them.
  buildLandmarksFirst();
  function buildLandmarksFirst() {
    buildLandmarks(scene);
    Geo.markBlocked();
  }
  prog(0.2);
  await pause();
  await buildCity(scene, Q, k => prog(0.2 + k * 0.7));
  PT.push(['city', Math.round(performance.now() - pt)]);
  const g = new Game(scene, cam, env, Q);
  g.lamps = CG.lamps;
  g.init();
  prog(0.95);
  await pause();
  // ---- effects, in drawing order: scene, ambient occlusion, fog, collecting the glow, speed blur, then glow, tone mapping and colour
  const comp = new EffectComposer(renderer, {
    frameBufferType: THREE.HalfFloatType,
    multisampling: 0,
    stencilBuffer: true,
  });
  const rp = new RenderPass(scene, cam);
  rp.clearPass.setClearFlags(true, true, true);
  comp.addPass(rp);
  let ao = null;
  if (Q.ao) {
    ao = new N8AOPostPass(scene, cam, innerWidth, innerHeight);
    Object.assign(ao.configuration, {
      aoRadius: 2.4,
      distanceFalloff: 1.1,
      intensity: 1.9,
      halfRes: true,
      transparencyAware: false,
      depthAwareUpsampling: true,
      gammaCorrection: false,
      screenSpaceRadius: false,
    });
    ao.autoDetectTransparency = false;
    ao.configuration.autoDetectTransparency = false;
    ao.setQualityMode(Q.ao > 1 ? 'Low' : 'Performance');
    comp.addPass(ao);
  }
  const fog = Q.fog && new Fog(Q, env, cam),
    glow = new Glow(Q.glow);
  if (fog) comp.addPass(fog);
  comp.addPass(glow.pass);
  const spd = new Speed(),
    sp = new EffectPass(cam, spd);
  comp.addPass(sp);
  const tm = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
  const grade = new Grade(),
    fx = [glow, tm, grade];
  if (Q.smaa) fx.push(new SMAAEffect({ preset: Q.smaa > 1 ? SMAAPreset.HIGH : SMAAPreset.MEDIUM }));
  comp.addPass(new EffectPass(cam, ...fx));
  /** Fits the camera and all effects to the window. */
  const size = () => {
    const w = innerWidth,
      h = innerHeight;
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    comp.setSize(w, h);
    if (g.mapOpen) g.map.size();
  };
  addEventListener('resize', size);
  size();
  // title view: slow drift past the river and the bridge
  let tt = 0;
  /** Camera of the title screen. dt in seconds. */
  const title = dt => {
    tt += dt;
    const a = tt * 0.02;
    cam.position.set(-70 - Math.sin(a) * 26, 13 + Math.sin(a * 1.7) * 2, -2075 + Math.cos(a) * 18);
    cam.lookAt(-430, 34, -2290);
    if (cam.fov != 44) {
      cam.fov = 44;
      cam.updateProjectionMatrix();
    }
  };
  // foc: where shadows are centred. f3: the way the camera looks. nf: frame counter
  const foc = new THREE.Vector3(),
    f3 = new THREE.Vector3();
  let nf = 0;
  /**
   * Moves the game on and draws one frame.
   * @param {number} dt seconds since the last frame
   * @param {{film?: boolean}} o film: run even when paused and build all nearby detail at once
   */
  function frame(dt, o = {}) {
    if ((!g.paused && !g.mapOpen) || o.film) {
      g.update(dt);
      if (g.running || g.shot) g.camera(dt);
      else title(dt);
    } else {
      g.lx = g.ly = 0;
    }
    cam.getWorldDirection(f3);
    // centre the shadows, and below the building detail, a little ahead of the camera
    const sr = Q.shadowR;
    foc.set(cam.position.x + f3.x * sr * 0.62, 0, cam.position.z + f3.z * sr * 0.62);
    env.set(dt, cam, foc);
    // without the fog pass the haze of the scene stands in for it
    if (!fog) scene.fog.density += env.air.k * 0.7;
    g.metro.light(env);
    cityLights();
    landLights();
    vehLights();
    updateCity(
      scene,
      cam.position.x + f3.x * Q.det * 0.35,
      cam.position.z + f3.z * Q.det * 0.35,
      Q.det,
      o.film ? 40 : 1,
      cam.position.x + f3.x * Q.fine * 0.4,
      cam.position.z + f3.z * Q.fine * 0.4,
    );
    Outer.updateOuter(cam.position.x, cam.position.z);
    g.hud(dt);
    g.sound();
    // wet air spreads light more
    glow.power = 2 + U.rain.value * 0.7 + Math.min(1, env.air.k * 40);
    grade.plain = g.plain;
    // a paused game still has to show what the menu changes
    grade.look(dt || 0.016, {
      st: env.st,
      k: env.air.k,
      under: g.metro.under,
      pandal: Math.hypot(cam.position.x - L.pandal.x, cam.position.z - L.pandal.z),
    });
    tm.adaptive = false;
    renderer.toneMappingExposure = 1.75;
    // speed blur starts above 12 m/s
    const v = Math.abs(g.p.car?.vf || 0);
    spd.uniforms.get('k').value = g.shot || g.cine ? 0 : Math.max(0, v - 12) * 0.0042;
    sp.enabled = spd.uniforms.get('k').value > 0.001;
    renderer.info.reset();
    // shadows are redrawn every second frame to save time
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = !!o.film || nf % 2 == 0;
    // ---- mirror images: whatever floor lies flat around you, the river, and a glass wall
    const me = g.p.car || g.p,
      wet = U.wet.value > 0.03,
      s = wet && !g.p.metro && me.y > 1 ? deckAt(me.x, me.z, me.y) : null,
      rise = s && (s.yb - s.ya) / (s.l * s.l);
    mirrors.update(cam, dt, {
      under: g.metro.under,
      y: g.metro.floor() ?? (g.metro.under ? null : s ? s.y : wet ? 0 : nearPools() ? L.poolY : null),
      deck: s && { x: me.x, z: me.z, gx: rise * (s.bx - s.ax), gz: rise * (s.bz - s.az) },
      flat: [...CG.ground, ...CG.water, ...L.pools],
      always: [g.beacon, g.arrows, g.smoke, env.rain],
      fine: fineMeshes(),
      haze: !fog || g.metro.under ? 0 : env.air.k,
    });
    fog?.update({ under: g.metro.under, lamps: CG.lamps, heads: g.hl, all: o.film });
    // so close to its walls, shading in the corners of a coach turns into smudges
    if (ao) ao.enabled = !(g.p.metro && !g.p.metro.st && !g.p.metro.out);
    comp.render(dt);
    nf++;
  }
  /** Is the camera near one of the pools of the Victoria Memorial? */
  const nearPools = () => L.pools.some(p => p.position.distanceTo(cam.position) < 160);
  Object.assign(window, {
    K: {
      geo: Geo,
      outer: Outer,
      ao,
      sp,
      CG,
      g,
      env,
      mirrors,
      glow,
      fog,
      grade,
      scene,
      cam,
      renderer,
      frame,
      U,
      L,
      M,
      Q,
      lv,
      gpu,
      comp,
      size,
    },
  });
  title(0);
  env.set(0, cam, new THREE.Vector3());
  prog(0.97);
  await pause();
  // ---- compile every shader now, so that nothing stutters later
  {
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    renderer.setRenderTarget(rt);
    await renderer.compileAsync(scene, cam);
    renderer.setRenderTarget(null);
    rt.dispose();
  }
  PT.push(['compiled', Math.round(performance.now() - pt)]);
  updateCity(scene, cam.position.x, cam.position.z, Q.det, q.has('film') ? 99 : 6);
  PT.push(['detail', Math.round(performance.now() - pt)]);
  frame(1 / 60);
  PT.push(['frame', Math.round(performance.now() - pt)]);
  // the rest of the city: players get it a moment after the title appears, scripts wait for it
  const more = tries => Outer.startOuter(scene, Q, tries).catch(e => console.warn('No outer city:', e));
  if (q.has('film') || q.has('test')) await more();
  else setTimeout(more, 300, 100);
  PT.push(['outer', Math.round(performance.now() - pt)]);
  prog(1);
  document.body.classList.add('ready');
  $('#go').hidden = false;
  if (g.saved) {
    $('#cont').hidden = false;
  }
  // ---- title screen buttons
  for (const b of document.querySelectorAll('[data-who]'))
    b.onclick = () =>
      startNewGame(g.saved, () => {
        g.snd.start();
        $('#sndbtn').textContent = 'Sound on';
        start(b.dataset.who);
      });
  $('#cont').onclick = () => {
    g.snd.start();
    $('#sndbtn').textContent = 'Sound on';
    start(null, true);
  };
  /** Leaves the title screen. w: which character was picked, c: true to continue the saved game. */
  function start(w, c) {
    $('#title').classList.add('off');
    setTimeout(() => ($('#title').hidden = true), 700);
    g.begin(w, c);
  }
  K.start = start;
  if (q.has('film') || q.has('test')) return;
  // ---- the loop. slow: smoothed frame time in seconds, cnt: frames counted towards the next change of resolution
  let last = performance.now(),
    slow = 1 / 60,
    cnt = 0;
  const dpr0 = dpr;
  const loop = t => {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (t - last) / 1000);
    const raw = (t - last) / 1000;
    last = t;
    frame(dt);
    if (g.running && !document.hidden) {
      if (raw < 0.25) slow = slow * 0.98 + raw * 0.02;
      // under 45 frames a second: draw fewer pixels. Over 57 for a while: try more again.
      if (++cnt > 120 && slow > 1 / 45 && dpr > 0.6) {
        dpr = Math.max(0.6, dpr * 0.86);
        renderer.setPixelRatio(dpr);
        size();
        cnt = 30;
        slow = 1 / 60;
      } else if (cnt > 900 && slow < 1 / 57 && dpr < dpr0) {
        dpr = Math.min(dpr0, dpr * 1.12);
        renderer.setPixelRatio(dpr);
        size();
        cnt = 0;
      }
    }
  };
  requestAnimationFrame(loop);
}
boot().catch(e => {
  console.error(e);
  $('#lt').textContent = 'This browser could not open the city: ' + e.message;
});
