// Colour grading: the last touch on the picture, as in a film. Noon is bright and warm, dusk violet and gold, night
// blue in the shadows and amber in the lamps, rain cool and quiet.
//
// Exports: Grade, an effect that goes after tone mapping. Call look() every frame.
//
// A look is a row of numbers, so that two looks can be blended:
//   wb  r g b   white balance: what white turns into            ex   brightness
//   sh  r g b   colour laid into the shadows                    con  contrast 0..1
//   hi  r g b   colour laid into the lights                     mid  middle tones: above 1 brighter, below darker
//   sat         strength of all colours                         vib  strength of the pale ones only, so that saris
//   blk         how light black is                                   and taxis, which are strong already, stay as they are
//   vig         how dark the corners are
import * as THREE from 'three';
import { Effect } from 'postprocessing';
import { U } from './env.js';
/** Looks through the day: hour, wb, sh, hi, ex, con, mid, sat, vib, blk, vig. */
const DAY = [
  [
    0,
    [0.97, 0.99, 1.06],
    [-0.012, 0.0, 0.034],
    [0.03, 0.012, -0.024],
    1.08,
    0.3,
    1.16,
    1.06,
    0.12,
    0.032,
    0.42,
  ],
  [
    4.4,
    [0.96, 0.99, 1.08],
    [-0.012, 0.0, 0.036],
    [0.026, 0.01, -0.016],
    1.08,
    0.28,
    1.16,
    1.04,
    0.12,
    0.034,
    0.42,
  ],
  [
    5.7,
    [0.95, 0.99, 1.11],
    [-0.01, 0.006, 0.036],
    [0.022, 0.008, 0.01],
    1.14,
    0.22,
    1.12,
    1.08,
    0.2,
    0.04,
    0.36,
  ],
  [
    7.3,
    [1.035, 1.0, 0.955],
    [-0.006, 0.006, 0.02],
    [0.028, 0.014, -0.02],
    1.14,
    0.26,
    1.1,
    1.08,
    0.22,
    0.034,
    0.32,
  ],
  [
    10,
    [1.03, 1.005, 0.94],
    [-0.004, 0.006, 0.012],
    [0.016, 0.01, -0.014],
    1.2,
    0.32,
    1.1,
    1.08,
    0.26,
    0.028,
    0.28,
  ],
  [
    14,
    [1.035, 1.005, 0.93],
    [-0.002, 0.006, 0.01],
    [0.018, 0.01, -0.016],
    1.2,
    0.32,
    1.1,
    1.08,
    0.26,
    0.028,
    0.28,
  ],
  [
    16.4,
    [1.05, 1.0, 0.92],
    [-0.006, 0.004, 0.018],
    [0.034, 0.016, -0.026],
    1.16,
    0.32,
    1.09,
    1.1,
    0.24,
    0.03,
    0.32,
  ],
  [
    17.5,
    [1.05, 0.985, 0.95],
    [-0.01, 0.002, 0.03],
    [0.046, 0.014, -0.028],
    1.16,
    0.3,
    1.12,
    1.1,
    0.2,
    0.034,
    0.36,
  ],
  [
    18.4,
    [0.99, 0.975, 1.05],
    [-0.008, -0.002, 0.036],
    [0.044, 0.008, -0.014],
    1.14,
    0.28,
    1.14,
    1.08,
    0.18,
    0.036,
    0.4,
  ],
  [
    19.4,
    [0.97, 0.99, 1.06],
    [-0.012, 0.0, 0.034],
    [0.034, 0.014, -0.024],
    1.1,
    0.3,
    1.16,
    1.06,
    0.14,
    0.032,
    0.42,
  ],
  [
    24,
    [0.97, 0.99, 1.06],
    [-0.012, 0.0, 0.034],
    [0.03, 0.012, -0.024],
    1.08,
    0.3,
    1.16,
    1.06,
    0.12,
    0.032,
    0.42,
  ],
].map(k => [k[0], k.slice(1).flat()]);
/** What each season does to daylight: wb to multiply, then what is added to con, sat and vib. Order as in weather.js. */
const SEASON = [
  // summer: bleached and dusty yellow
  [[1.06, 1, 0.86], 0.04, -0.12, -0.06],
  // monsoon: washed green
  [[0.94, 1.02, 0.985], 0, 0.04, 0.16],
  // autumn: clear air, deep blue sky
  [[0.985, 1, 1.03], 0.07, 0.06, 0.08],
  // late autumn: straw gold
  [[1.045, 1, 0.9], 0, 0, 0.04],
  // winter: pale and thin
  [[0.985, 1, 1.05], -0.12, -0.15, -0.08],
  // spring: palash and krishnachura in flower
  [[1.035, 0.99, 0.97], 0.03, 0.12, 0.14],
];
const RAIN = [
  0.955, 1.0, 1.035, -0.01, 0.006, 0.018, -0.004, 0.006, 0.01, 1.12, 0.24, 1.12, 0.92, 0.14, 0.038, 0.38,
];
/** Tube light on a platform: clean, with a breath of green. */
const METRO = [
  0.99, 1.012, 0.985, -0.004, 0.006, 0.008, 0.01, 0.008, -0.006, 1.02, 0.3, 1.04, 1.05, 0.12, 0.026, 0.34,
];
/** At the pandal: gold on red, the richest picture of all. */
const PUJA = [
  1.04, 0.995, 0.93, 0.01, -0.002, 0.012, 0.036, 0.018, -0.022, 1.12, 0.32, 1.12, 1.1, 0.14, 0.028, 0.4,
];
/** Only what a screen needs. The menu calls it natural colours. */
const PLAIN = [1, 1, 1, 0, 0, 0, 0, 0, 0, 1.1, 0.12, 1.08, 1, 0, 0.022, 0.14];
const N = PLAIN.length,
  { smoothstep, lerp } = THREE.MathUtils;
/** Blends look b into look a by k. */
const mix = (a, b, k) => {
  for (let i = 0; i < N; i++) a[i] = lerp(a[i], b[i], k);
};
export class Grade extends Effect {
  constructor() {
    const v = () => new THREE.Uniform(new THREE.Vector3());
    super(
      'Grade',
      `
        uniform vec3 wb,sh,hi;
        // brightness, contrast, middle tones / colour, pale colours, black, corners
        uniform vec3 tone;
        uniform vec4 col;
        const vec3 Y=vec3(.2126,.7152,.0722);
        void mainImage(const in vec4 i,const in vec2 uv,out vec4 o) {
          vec2 d=(uv-.5)*vec2(1.,.82);
          vec3 c=max(i.rgb,0.);
          // ---- as light: white balance, brightness, corners. White balance alone changes no brightness
          c*=wb/dot(wb,Y)*tone.x*(1.-smoothstep(.32,.85,length(d))*col.w);
          // brighter, but lights still end softly at white
          c=c*(1.+c*.12)/(1.+c*(tone.x*1.12-1.)*.9);
          // ---- as the eye sees it: tones and colours
          c=pow(c,vec3(1./(2.2*tone.z)));
          float l=dot(c,Y);
          vec3 s=clamp(c,0.,1.);
          c=mix(c,s*s*(3.-2.*s),tone.y);
          c+=sh*(1.-smoothstep(0.,.55,l))*smoothstep(-.12,.16,l)+hi*smoothstep(.35,.95,l)*(1.-smoothstep(.93,1.,l)*.6);
          l=dot(c,Y);
          float a=max(c.r,max(c.g,c.b)),b=min(c.r,min(c.g,c.b));
          c=mix(vec3(l),c,col.x+col.y*(1.-smoothstep(0.,.55,a-b)));
          c=max(c,0.)*(1.-col.z)+col.z*vec3(.86,.95,1.25);
          // grain, which also keeps the sky and the fog free of stripes
          float g=fract(sin(dot(uv*resolution+fract(time)*61.,vec2(12.9898,78.233)))*43758.5453)-.5;
          c+=g*mix(.016,.007,smoothstep(0.,.7,l));
          o=vec4(pow(clamp(c,0.,1.),vec3(2.2)),i.a);
        }
      `,
      {
        uniforms: new Map([
          ['wb', v()],
          ['sh', v()],
          ['hi', v()],
          ['tone', v()],
          ['col', new THREE.Uniform(new THREE.Vector4())],
        ]),
      },
    );
    /** true: natural colours, without a look. Set by the menu. */
    this.plain = false;
    // how much of each special look there is now
    this.w = { metro: 0, puja: 0, plain: 0 };
    this.first = true;
  }
  /**
   * Finds the look for this moment. Not called update(), because the effect library calls that one itself.
   * @param {number} dt seconds since the last frame
   * @param {object} o st: weather state, see env.js, k: fog, under: in the metro below the ground,
   *   pandal: metres to the pandal
   */
  look(dt, o) {
    const { st } = o,
      h = ((st.hour % 24) + 24) % 24,
      n = U.night.value,
      rn = U.rain.value;
    let i = 0;
    while (i < DAY.length - 2 && DAY[i + 1][0] <= h) i++;
    const [h0, a] = DAY[i],
      [h1, b] = DAY[i + 1],
      c = [...a];
    mix(c, b, smoothstep(h, h0, h1));
    // ---- the season colours the daylight, and only a little of the night
    const [wb, con, sat, vib] = SEASON[st.hold ?? st.season],
      k = 1 - n * 0.75;
    for (let j = 0; j < 3; j++) c[j] *= lerp(1, wb[j], k);
    c[10] += con * k;
    c[12] += sat * k;
    c[13] += vib * k;
    // ---- rain, and streets that are still wet. By night the lamps keep their colour
    mix(c, RAIN, Math.max(rn, U.wet.value * 0.3) * (0.8 - n * 0.45));
    // thick fog is soft: do not pull it apart
    c[10] *= 1 - smoothstep(o.k, 0.002, 0.02) * 0.45;
    // ---- places. They fade in as you come, not all at once
    const w = this.w,
      v = this.first ? 1 : Math.min(1, dt * 1.6);
    this.first = false;
    w.metro = lerp(w.metro, o.under ? 1 : 0, v);
    w.puja = lerp(w.puja, o.under ? 0 : (1 - smoothstep(o.pandal, 14, 60)) * (0.35 + n * 0.5), v);
    w.plain = lerp(w.plain, this.plain ? 1 : 0, Math.min(1, v * 3));
    mix(c, PUJA, w.puja);
    mix(c, METRO, w.metro);
    mix(c, PLAIN, w.plain);
    const u = this.uniforms;
    u.get('wb').value.set(c[0], c[1], c[2]);
    u.get('sh').value.set(c[3], c[4], c[5]);
    u.get('hi').value.set(c[6], c[7], c[8]);
    u.get('tone').value.set(c[9], c[10], c[11]);
    u.get('col').value.set(c[12], c[13], c[14], c[15]);
  }
}
