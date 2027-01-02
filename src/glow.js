// Glow (bloom): lamps, lit windows, signs and other things that give off light shine into the air around them.
//
// Exports: Glow (effect for the last pass; its .pass collects the light and goes right after the scene),
// solid() (materials that are nothing but light), additive() (blending for light that is laid over the scene).
//
// The usual way is to blur whatever is bright, but then sunlit walls glow and red tail lamps do not. Here every
// material says how much of its colour is light of its own, in the alpha of the picture:
//   alpha 1: none, 0: all of it. Solid things have no other use for alpha.
// Glass, smoke and rain in front of a lamp bring alpha back towards 1, so they cover the glow as they should.
// The sky does this in env.js, for the sun. Mirrors pass on the glow of what they show, see mrMix() in mirror.js.
//
// The lines are added to pieces of three.js that all its materials share, so this file must be loaded before
// anything is drawn. Shader names: GLOW_LIT material with light of its own, GLOW_ALL only light, GLOW_NOT never,
// GLOW_MIRROR material that shows a mirror image.
import * as THREE from 'three';
import { Effect, BlendFunction, MipmapBlurPass, Pass } from 'postprocessing';
const C = THREE.ShaderChunk;
C.lights_fragment_begin += '\n#define GLOW_LIT\n';
C.opaque_fragment += `
  #ifdef OPAQUE
  {
    vec3 e=vec3(0.);
    #if defined(GLOW_ALL)
    e=outgoingLight;
    #elif defined(GLOW_LIT)&&!defined(GLOW_NOT)
    e=totalEmissiveRadiance;
    #endif
    // a lamp glows fully, a lit window a little, and a floor that is only brighter than its surroundings not at all
    e*=smoothstep(.7,3.,max(e.r,max(e.g,e.b)));
    #ifdef GLOW_MIRROR
    e=mix(e,mrE,mrK);
    #endif
    gl_FragColor.a=1.-clamp(max(e.r,max(e.g,e.b))/max(max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b)),1e-4),0.,1.);
  }
  #endif
`;
// haze takes the place of the light that it hides
C.fog_fragment += `
  #if defined(USE_FOG)&&defined(OPAQUE)
  gl_FragColor.a=mix(gl_FragColor.a,1.,fogFactor);
  #endif
`;
/** For a material that is nothing but light, such as a bulb. Returns it. */
export function solid(m) {
  m.defines = { ...m.defines, GLOW_ALL: '' };
  return m;
}
/**
 * Adds a transparent material to what is behind it, without hiding the glow there.
 * @param {THREE.Material} m
 * @param {boolean} glows does it glow itself?
 */
export function additive(m, glows) {
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.SrcAlphaFactor;
  m.blendDst = THREE.OneFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = glows ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor;
  return m;
}
/** Takes the light out of the picture of the scene and blurs it, from narrow to very wide. */
class Collect extends Pass {
  constructor(levels) {
    super('Glow');
    this.needsSwap = false;
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.blur = new MipmapBlurPass();
    this.blur.radius = 0.78;
    this.blur.levels = levels;
    this.blur.initialize(null, false, THREE.HalfFloatType);
    this.fullscreenMaterial = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { t: { value: null }, px: { value: new THREE.Vector2() } },
      vertexShader: `
        varying vec2 u;
        void main() {
          u=position.xy*.5+.5;
          gl_Position=vec4(position.xy,1.,1.);
        }
      `,
      fragmentShader: `
        varying vec2 u;
        uniform sampler2D t;
        uniform vec2 px;
        vec3 one(vec2 p) {
          vec4 c=texture2D(t,p);
          // a broken pixel would spread over the whole screen
          if(!(c.r+c.g+c.b<1e5))return vec3(0.);
          c=max(c,0.);
          float m=max(c.r,max(c.g,c.b));
          // light of its own, and a little of the glints of sun and lamps on metal and water.
          // The upper limits keep far lamps, smaller than a pixel, from flashing
          float own=clamp(1.-c.a,0.,1.),glint=.3*smoothstep(3.,7.,m)*(1.-own);
          return c.rgb/max(m,1e-4)*(min(m*own,40.)+min(m*glint,2.5));
        }
        void main() {
          gl_FragColor=vec4((one(u+px*vec2(-.5,-.5))+one(u+px*vec2(.5,-.5))+one(u+px*vec2(-.5,.5))+one(u+px*.5))*.25,1.);
        }
      `,
    });
  }
  render(renderer, input) {
    const m = this.fullscreenMaterial;
    m.uniforms.t.value = input.texture;
    m.uniforms.px.value.set(1 / input.width, 1 / input.height);
    renderer.setRenderTarget(this.rt);
    renderer.render(this.scene, this.camera);
    this.blur.render(renderer, this.rt, null);
  }
  setSize(w, h) {
    w = Math.max(1, Math.round(w / 2));
    h = Math.max(1, Math.round(h / 2));
    this.rt.setSize(w, h);
    this.blur.setSize(w, h);
  }
}
/** Lays the glow over the picture. Goes before tone mapping, since it adds real amounts of light. */
export class Glow extends Effect {
  /** @param {number} levels how many times the light is halved in size: more is wider */
  constructor(levels) {
    const p = new Collect(levels);
    super(
      'Glow',
      `
        uniform sampler2D map;
        uniform float power;
        void mainImage(const in vec4 i,const in vec2 uv,out vec4 o) {
          vec3 c=texture2D(map,uv).rgb*power;
          // right in front of a lamp the whole screen would turn white
          o=vec4(c/(1.+max(c.r,max(c.g,c.b))*.22),0.);
        }
      `,
      {
        blendFunction: BlendFunction.ADD,
        uniforms: new Map([
          ['map', new THREE.Uniform(p.blur.texture)],
          ['power', new THREE.Uniform(1)],
        ]),
      },
    );
    this.pass = p;
  }
  /** Strength of the glow. */
  set power(v) {
    this.uniforms.get('power').value = v;
  }
}
