// Fog you can see light in: shafts of sun between the houses, halos round street lamps, beams of headlights,
// and mist that lies on the river and the parks. weather.js decides how much there is.
//
// Exports: Fog, a pass for the effect composer. It goes after the scene and its corner shading, before the glow.
//
// For every pixel of a smaller picture it walks from the camera to what is seen there, in steps that grow with the
// distance. At each step it asks how thick the fog is and what light falls on it. The shadow picture of the sun
// tells whether the sun reaches that place, and that makes the shafts. The result is the light to add (red, green,
// blue) and the share of the scene that still comes through (alpha). It is smoothed and laid over the big picture.
//
// Short names: T share that comes through, S light gathered, k light lost per metre, top height of the fog.
import * as THREE from 'three';
import { Pass } from 'postprocessing';
import { U } from './env.js';
import { makePlaces, PLACES_W } from './weather.js';
const VERT = `
  varying vec2 u;
  void main() {
    u=position.xy*.5+.5;
    gl_Position=vec4(position.xy,1.,1.);
  }
`;
/** Shader function metres(pixel): how far away the thing seen there is, straight ahead. */
const DEPTH = `
  uniform highp sampler2D depth;
  uniform vec2 nf;
  float metres(ivec2 p) {
    float d=texelFetch(depth,clamp(p,ivec2(0),textureSize(depth,0)-1),0).r;
    return nf.x*nf.y/(nf.y-d*(nf.y-nf.x));
  }
`;
const full = (uniforms, fragmentShader, defines = {}) =>
  new THREE.ShaderMaterial({
    uniforms,
    defines,
    vertexShader: VERT,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
  });
/** The fog pass. Call update() every frame before the composer renders. */
export class Fog extends Pass {
  /**
   * @param {object} Q quality level: fog = { steps, scale, lamps, min }
   * @param {object} env from makeEnv()
   * @param {THREE.Camera} cam
   */
  constructor(Q, env, cam) {
    super('Fog');
    this.needsDepthTexture = true;
    this.q = Q.fog;
    this.env = env;
    this.cam = cam;
    this.places = makePlaces();
    const n = this.q.lamps,
      v3 = () => new THREE.Vector3(),
      rt = () =>
        new THREE.WebGLRenderTarget(1, 1, {
          type: THREE.HalfFloatType,
          depthBuffer: false,
          minFilter: THREE.NearestFilter,
          magFilter: THREE.NearestFilter,
        });
    this.a = rt();
    this.b = rt();
    // shared by the three steps
    const s = { depth: { value: null }, nf: { value: new THREE.Vector2() } };
    this.shared = s;
    this.march = full(
      {
        ...s,
        noise: U.noise,
        time: U.time,
        sunD: U.sunDir,
        place: { value: this.places.tex },
        shadow: { value: null },
        shadowM: { value: new THREE.Matrix4() },
        shadowOn: { value: 0 },
        inv: { value: new THREE.Matrix4() },
        eye: { value: v3() },
        look: { value: v3() },
        sunC: { value: new THREE.Color() },
        amb: { value: new THREE.Color() },
        air: { value: new THREE.Vector4() },
        // lamps: x, y, z and strength
        lamp: { value: Array.from({ length: n }, () => new THREE.Vector4()) },
        lampC: { value: new THREE.Color('#ff9f4d') },
        // headlights: place, direction, strength
        hp: { value: v3() },
        hd: { value: v3() },
        hk: { value: 0 },
      },
      `
        varying vec2 u;
        uniform sampler2D noise,place;
        uniform highp sampler2DShadow shadow;
        uniform mat4 shadowM,inv;
        uniform vec3 eye,look,sunD,sunC,amb,lampC,hp,hd;
        // k, top, mist on water and grass, how uneven
        uniform vec4 air;
        uniform float time,shadowOn,hk;
        uniform vec4 lamp[LAMPS];
        ${DEPTH}
        /** Light lost per metre at p. */
        float thick(vec3 p) {
          vec2 w=vec2(time*.9,time*.35);
          float a=texture2D(noise,(p.xz+w+p.y*1.7)/210.).r,b=texture2D(noise,(p.xz*1.3-w*.6-p.y*2.3)/61.).g;
          float n=mix(1.,clamp((a*.6+b*.4-.5)*3.4+1.,.15,2.2),air.w);
          vec2 far=abs(p.xz-eye.xz)/${(PLACES_W / 2).toFixed(1)};
          vec2 g=texture2D(place,p.xz/${PLACES_W.toFixed(1)}).rg*smoothstep(1.,.75,max(far.x,far.y));
          float low=g.r*exp(-max(p.y+3.6,0.)/3.2)*1.3+g.g*exp(-max(p.y,0.)/1.6);
          return n*(air.x*exp(-max(p.y,0.)/air.y)+air.z*low);
        }
        /** Does the sun reach p? Beyond the shadow picture: mostly. */
        float sunlit(vec3 p) {
          if(shadowOn<.5)return .8;
          vec4 q=shadowM*vec4(p,1.);
          vec3 c=q.xyz/q.w;
          vec2 e=smoothstep(vec2(.5),vec2(.42),abs(c.xy-.5));
          float in1=e.x*e.y*step(c.z,1.);
          return in1>0.?mix(.8,texture(shadow,vec3(c.xy,c.z-.002)),in1):.8;
        }
        void main() {
          ivec2 px=ivec2(gl_FragCoord.xy);
          float z=metres(ivec2(u*vec2(textureSize(depth,0))));
          vec4 w=inv*vec4(u*2.-1.,1.,1.);
          vec3 d=normalize(w.xyz/w.w-eye);
          bool sky=z>nf.y*.7;
          float D=sky?9000.:z/max(dot(d,look),.05),E=min(D,REACH);
          // fog throws light mostly onwards, so it is brightest towards the sun
          float c=dot(d,sunD);
          float ph=.05+.075*min((1.-.45)/pow(1.+.45-1.342*c,1.5),3.);
          vec3 sun=sunC*ph;
          // each pixel of a block of 4 x 4 starts at another depth. smooth() then averages exactly one block
          float j=(float(((px.x&1)<<3)|(((px.x^px.y)&1)<<2)|((px.x&2))|(((px.x^px.y)&2)>>1))+.5)/16.;
          float T=1.,t0=0.;
          vec3 S=vec3(0.);
          for(int i=0;i<STEPS;i++) {
            float f=(float(i)+1.)/float(STEPS),t1=E*f*f,dt=t1-t0;
            vec3 p=eye+d*(t0+dt*j);
            float a=1.-exp(-thick(p)*dt);
            // in the shade less of the sky is seen too
            float s=sunlit(p);
            vec3 l=amb*mix(.4,1.,s)+sun*1.35*s;
            if(hk>0.) {
              vec3 v=p-hp;
              float r=length(v);
              l+=vec3(1.,.86,.62)*hk*smoothstep(.86,.97,dot(v,hd)/max(r,.01))/(3.+r*r*.07);
            }
            S+=T*a*l;
            T*=1.-a;
            t0=t1;
          }
          // ---- the rest of the way in one go: too far for shafts
          if(D>E) {
            float y0=max(eye.y+d.y*E,0.),y1=max(eye.y+d.y*D,0.),L=D-E;
            float o=abs(y1-y0)<.5?exp(-y0/air.y)*L:air.y*abs(exp(-y0/air.y)-exp(-y1/air.y))*L/abs(y1-y0);
            // looking down the way ends at the ground
            float a=1.-exp(-air.x*o);
            S+=T*a*(amb*.9+sun*1.0);
            T*=1.-a;
          }
          // ---- halos: light of a lamp gathered along the whole way, worked out exactly
          float kk=air.x+air.z*.25;
          for(int i=0;i<LAMPS;i++) {
            vec4 q=lamp[i];
            if(q.w<=0.)continue;
            vec3 v=q.xyz-eye;
            float b=dot(v,d),h=sqrt(max(dot(v,v)-b*b,.0)+.09);
            float g=(atan((D-b)/h)+atan(b/h))/h;
            S+=lampC*q.w*kk*g*exp(-kk*max(b,0.)*.8)*smoothstep(26.,4.,h);
          }
          gl_FragColor=vec4(S,T);
        }
      `,
      { STEPS: this.q.steps, LAMPS: n, REACH: '320.' },
    );
    // average of 4 x 4 pixels, but only of those at about the same distance
    this.smooth = full(
      { ...s, t: { value: null } },
      `
        varying vec2 u;
        uniform sampler2D t;
        ${DEPTH}
        void main() {
          ivec2 p=ivec2(gl_FragCoord.xy),n=textureSize(t,0);
          vec2 k=vec2(textureSize(depth,0))/vec2(n);
          float z=metres(ivec2((vec2(p)+.5)*k)),W=0.;
          vec4 c=vec4(0.);
          for(int y=-2;y<2;y++)for(int x=-2;x<2;x++) {
            ivec2 q=clamp(p+ivec2(x,y),ivec2(0),n-1);
            float e=metres(ivec2((vec2(q)+.5)*k)),w=1e-4+max(0.,1.-abs(e-z)/(.4+z*.12));
            c+=texelFetch(t,q,0)*w;
            W+=w;
          }
          gl_FragColor=c/W;
        }
      `,
    );
    // the big picture: the four fog pixels around, again by distance
    this.lay = full(
      { ...s, t: { value: null }, pic: { value: null } },
      `
        varying vec2 u;
        uniform sampler2D t,pic;
        ${DEPTH}
        void main() {
          ivec2 n=textureSize(t,0);
          vec2 k=vec2(textureSize(depth,0))/vec2(n),g=u*vec2(n)-.5,f=fract(g);
          ivec2 o=ivec2(floor(g));
          float z=metres(ivec2(gl_FragCoord.xy)),W=0.;
          vec4 c=vec4(0.);
          for(int i=0;i<4;i++) {
            ivec2 e=ivec2(i&1,i>>1),q=clamp(o+e,ivec2(0),n-1);
            vec2 b=mix(1.-f,f,vec2(e));
            float w=(b.x*b.y+1e-3)*(1e-3+max(0.,1.-abs(metres(ivec2((vec2(q)+.5)*k))-z)/(.4+z*.12)));
            c+=texelFetch(t,q,0)*w;
            W+=w;
          }
          c/=W;
          vec4 s=texture2D(pic,u);
          // alpha: light of its own, see glow.js. Fog swallows that as well
          gl_FragColor=vec4(s.rgb*c.a+c.rgb,1.-(1.-s.a)*c.a);
        }
      `,
    );
    this.near = [];
    this.nf = 0;
  }
  setDepthTexture(t) {
    this.shared.depth.value = t;
  }
  /**
   * Gets ready for this frame.
   * @param {object} o under: below the ground, where there is no weather. lamps: list of street lamps, see city.js.
   *   heads: the two headlights. all: no spreading of work over frames
   */
  update(o) {
    const { env, cam } = this,
      { air, sun } = env,
      m = this.march.uniforms;
    this.enabled = !o.under && air.k + air.low * 0.5 > this.q.min;
    if (!this.enabled) return;
    const n = U.night.value,
      p = cam.position;
    this.places.update(p.x, p.z, o.all);
    cam.updateMatrixWorld();
    m.inv.value.copy(cam.matrixWorld).multiply(cam.projectionMatrixInverse);
    m.eye.value.copy(p);
    cam.getWorldDirection(m.look.value);
    this.shared.nf.value.set(cam.near, cam.far);
    m.air.value.set(air.k, air.top, air.low, air.patch);
    m.sunC.value.copy(sun.color).multiplyScalar(sun.intensity);
    // light from the whole sky, and at night a little from the city
    m.amb.value.copy(env.fogC).multiply(air.c).multiplyScalar(0.92);
    m.amb.value.r += n * 0.1;
    m.amb.value.g += n * 0.062;
    m.amb.value.b += n * 0.034;
    const s = sun.shadow;
    m.shadow.value = s.map?.depthTexture || null;
    m.shadowOn.value = s.map?.depthTexture && sun.intensity > 0.02 ? 1 : 0;
    m.shadowM.value.copy(s.matrix);
    // ---- the lamps that matter most: near, and in front of you
    if (this.nf++ % 12 == 0 || o.all) {
      const L = this.near,
        f = m.look.value;
      L.length = 0;
      if (n > 0.02)
        for (const l of o.lamps) {
          const dx = l[0] - p.x,
            dz = l[1] - p.z;
          if (Math.abs(dx) > 130 || Math.abs(dz) > 130) continue;
          const r = Math.hypot(dx, dz),
            front = dx * f.x + dz * f.z;
          if (r < 130 && (front > -6 || r < 12)) L.push([r, l]);
        }
      L.sort((a, b) => a[0] - b[0]);
      L.length = Math.min(L.length, this.q.lamps + 1);
    }
    // the last ones fade, so that none appears all at once
    const end = this.near.length > this.q.lamps ? this.near[this.q.lamps][0] : 130;
    m.lamp.value.forEach((v, i) => {
      const e = this.near[i];
      if (!e || i >= this.q.lamps) return v.set(0, 0, 0, 0);
      const l = e[1],
        r = Math.hypot(l[0] - p.x, l[1] - p.z),
        // l[4]: the post with three globes. The other kind has an arm
        arm = l[4] ? 0 : 1.75;
      v.set(
        l[0] + Math.sin(l[2]) * arm,
        l[4] ? 4.95 : 7.45,
        l[1] + Math.cos(l[2]) * arm,
        36 * n * Math.max(0, Math.min(1, (end - r) / 18)),
      );
    });
    // ---- headlights: the two beams as one
    const [a, b] = o.heads;
    m.hk.value = a && a.visible && a.intensity > 0 ? Math.min(16, a.intensity * 0.018) : 0;
    if (m.hk.value) {
      m.hp.value.copy(a.position).add(b.position).multiplyScalar(0.5);
      m.hd.value
        .copy(a.target.position)
        .add(b.target.position)
        .multiplyScalar(0.5)
        .sub(m.hp.value)
        .normalize();
    }
  }
  render(renderer, input, output) {
    const go = (m, to) => {
      this.fullscreenMaterial = m;
      renderer.setRenderTarget(to);
      renderer.render(this.scene, this.camera);
    };
    go(this.march, this.a);
    this.smooth.uniforms.t.value = this.a.texture;
    go(this.smooth, this.b);
    this.lay.uniforms.t.value = this.b.texture;
    this.lay.uniforms.pic.value = input.texture;
    go(this.lay, this.renderToScreen ? null : output);
  }
  setSize(w, h) {
    const k = this.q.scale;
    this.a.setSize(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
    this.b.setSize(this.a.width, this.a.height);
  }
}
