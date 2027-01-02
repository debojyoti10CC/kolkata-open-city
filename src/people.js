// People: three bodies, dressed per person, drawn many at a time. Shapes come from body.js, movement from gait.js;
// here are their skin, silk, hair and the light on them.
// Main exports: People (draws everybody) and Crowd (walkers on the footpaths).
//
// A person p has: x, y, z in metres; r heading in radians (0 is south); s size (1 is normal);
//   k body: 0 man in shirt and trousers, 1 man in kurta and dhoti, 2 woman in a sari
//   top, bot, skin colours; ph point in the stride; amp length of the stride, 0 stands still
//   mode 0 normal, 1 talking or waving an arm, 2 sitting; seed so that people do not move alike; vis drawn or not
//   hair: 'open' or 'plait' for a woman. wear: list of names in OPT of body.js. Both are random if left out
import * as THREE from 'three';
import { U } from './env.js';
import { M, nearRoad, inFoot } from './geo.js';
import { walkW } from './city.js';
import { S as SF, surf } from './surface.js';
import { body, OPT } from './body.js';
import { move, BONES } from './gait.js';
// The bones of everybody, as a picture that the vertex shader reads: one row per person, three pixels per bone, then
// one pixel with: parts they wear, how far the eyes are open, how silky the clothes are, how grey the hair is
const WIDE = BONES * 3 + 1;
const VS = `
  attribute vec4 zb;
  attribute vec3 zo;
  attribute vec4 cT,cB,cS;
  uniform highp sampler2D bones;
  varying vec3 vC,vO,vR;
  varying vec4 vI;
  varying float vZ,vH;
  vec4 bq(float i,int k) {
    return texelFetch(bones,ivec2(int(i)*3+k,int(cS.w)),0);
  }
  void pose(inout vec3 p,inout vec3 n) {
    vec4 a=mix(bq(zb.y,0),bq(zb.z,0),zb.w),b=mix(bq(zb.y,1),bq(zb.z,1),zb.w),c=mix(bq(zb.y,2),bq(zb.z,2),zb.w);
    // whoever does not wear spectacles, a beard and so on has them folded into one point inside the body
    int w=int(texelFetch(bones,ivec2(${WIDE - 1},int(cS.w)),0).x+.5);
    if(zo.x>.5&&((w>>int(zo.x+.5))&1)==0)p=vec3(0.,.95,0.);
    vec4 q=vec4(p,1.);
    p=vec3(dot(a,q),dot(b,q),dot(c,q));
    n=normalize(vec3(dot(a.xyz,n),dot(b.xyz,n),dot(c.xyz,n)));
  }
`;
// ---- what is painted on: q is the place on the standing figure, in metres
const PAINT = `
  // 1 where d is below 0, with an edge one pixel wide
  float ink(float d) {
    return clamp(.5-d/max(fwidth(d),.00012),0.,1.);
  }
  // eyes, brows, lips, cheeks. s: seed. wet: how much the spot shines
  void face(vec3 q,vec3 skin,float s,float open,float grey,inout vec3 c,out float wet) {
    wet=0.;
    float x=abs(q.x),sx=q.x<0.?-1.:1.;
    // ---- cheeks, warm and soft; the nose and the ears are a little redder too
    float ch=exp(-dot(vec2(x-.043,q.y-1.583),vec2(x-.043,q.y-1.583))/.00042);
    c=mix(c,skin*vec3(1.16,.78,.7),ch*(WOMAN>.5?.42:.2)+.16*exp(-dot(vec2(q.x,q.y-1.585),vec2(q.x,q.y-1.585))/.00016));
    c*=1.+.05*smoothstep(1.64,1.69,q.y);
    // ---- eye: an almond between the lids
    vec2 e=vec2((x-.031)/.0142,q.y-1.627-(x-.031)*.13);
    float k=max(0.,1.-e.x*e.x),up=.0061*pow(k,.6)*open,lo=-.0046*pow(k,.8);
    if(WOMAN>.5)up*=1.08;
    // the lid above the eye, with its fold, and the hollow around it
    c*=1.-.16*exp(-pow((q.y-1.633)/.0095,2.)-pow((x-.031)/.0185,2.));
    float fold=abs(e.y-(.0061*pow(k,.6)+.0032));
    c*=1.-.42*(1.-smoothstep(.0002,.0012,fold))*step(.05,k)*smoothstep(1.25,.8,abs(e.x));
    float in_=ink(e.y-up)*ink(lo-e.y)*step(abs(e.x),1.);
    vec3 w=vec3(.6,.565,.53)*(.55+.45*smoothstep(up+.0005,up-.005,e.y));
    w=mix(w,vec3(.62,.3,.25),smoothstep(.75,1.,abs(e.x))*.6);
    // iris, pupil, and the window that shines in it. Both eyes look the same way
    vec2 g=vec2(q.x-sx*.031-.0008*sin(s*7.),q.y-1.6275);
    float r=length(g);
    vec3 ir=mix(vec3(.085,.036,.014),vec3(.2,.09,.035),smoothstep(.0015,.0052,r)*(.6+.4*sin(atan(g.y,g.x)*23.)));
    ir*=1.-.8*smoothstep(.0052,.0066,r);
    w=mix(w,ir,ink(r-.0066));
    w=mix(w,vec3(.004),ink(r-.0027));
    w=mix(w,vec3(1.35),ink(length(g-vec2(.0018,.0022))-.00125)*.92);
    w=mix(w,vec3(.5),ink(length(g-vec2(-.0019,-.0022))-.0008)*.5);
    c=mix(c,w,in_);
    wet=in_;
    // lashes: a dark rim, longer at the outer corner. Kohl for women
    float la=abs(e.y-up),lw=(WOMAN>.5?.0015:.0008)*(1.+.7*smoothstep(-.2,1.,e.x));
    c=mix(c,vec3(.012,.008,.007),(1.-smoothstep(lw*.55,lw*1.25,la))*step(abs(e.x),WOMAN>.5?1.1:1.02)*.95);
    if(WOMAN>.5)c=mix(c,vec3(.03,.018,.015),(1.-smoothstep(.0003,.0009,abs(e.y-lo)))*step(abs(e.x),1.)*.7);
    // ---- brow, of single hairs
    float bx=(x-.011)/.041,by=1.6445+.0062*sin(clamp(bx,0.,1.)*2.35)-.0016*bx,bw=(WOMAN>.5?.0030:.0046)*(1.-.6*bx*bx)*smoothstep(-.04,.12,bx);
    float hair=.72+.28*sin((q.y*1.7+x*(1.1-bx))*2600.);
    c=mix(c,mix(vec3(.014,.009,.007),vec3(.3),grey),(1.-smoothstep(.55,1.15,abs(q.y-by)/max(bw,.0001)))*step(0.,bx+.04)*step(bx,1.02)*hair*.93);
    // ---- lips: a bow above, full below, a dark line between
    float lx=x/(WOMAN>.5?.0215:.0225),m=max(0.,1.-lx*lx),ln=1.5492+.0014*lx*lx-.0006*cos(lx*5.);
    float u=(WOMAN>.5?.0068:.0052)*pow(m,.7)*(1.-.22*exp(-pow(lx/.13,2.))),d=(WOMAN>.5?.0088:.0068)*pow(m,.62);
    float li=smoothstep(.0008,-.0008,q.y-ln-u)*smoothstep(.001,-.001,ln-d-q.y)*step(lx,1.);
    vec3 lip=WOMAN>.5?mix(skin*vec3(1.02,.5,.48),fract(s*3.7)>.5?vec3(.42,.035,.05):vec3(.46,.1,.1),.62):skin*vec3(.86,.6,.56);
    lip*=1.+.12*sin(q.x*3200.)*smoothstep(.2,.9,m);
    c=mix(c,lip,li*.9);
    wet=max(wet,li*(WOMAN>.5?.55:.25));
    c=mix(c,skin*vec3(.2,.09,.08),(1.-smoothstep(.0002,.0011,abs(q.y-ln)))*smoothstep(1.06,.92,lx)*.85);
    // nostrils
    c=mix(c,skin*.16,(1.-smoothstep(.55,1.1,length(vec2((x-.0068)/.0036,(q.y-1.5762)/.0019))))*.85);
    #if WOMAN==1
    // a red bindi, and vermilion in the parting of some
    c=mix(c,vec3(.5,.012,.02),ink(length(q.xy-vec2(0.,1.6655))-.0042));
    #else
    // the shadow of a shaved beard
    float sh=smoothstep(1.575,1.555,q.y)*smoothstep(.02,.06,length(vec2(q.x,(q.y-1.549)*1.4))+.02);
    c=mix(c,skin*vec3(.62,.63,.68),sh*.34);
    #endif
  }
  // a woven border, and small flowers of gold thread. Returns how much of it is gold
  float zari(vec3 q,float s,inout vec3 c) {
    float g=0.;
    #if WOMAN==1
    if(vZ>1.5) {
      float hang=smoothstep(.02,-.02,q.z+.05)*step(.0,q.x)*step(q.y,1.36);
      float a=atan(q.x,q.z),edge=q.y;
      vec3 bc=fract(s*5.3)>.45?vec3(.5,.02,.03):c*.35;
      float px=fwidth(q.y);
      // hem of the skirt
      float b=smoothstep(.118+px,.118-px,edge);
      // both long sides of the pallu, and its end
      if(vO.z>.001) {
        float e=vO.z;
        b=max(b,smoothstep(.1,.085,min(e,1.-e)));
        b=max(b,smoothstep(.66,.64,q.y));
        edge=min(min(e,1.-e)*.6,.2);
      }
      c=mix(c,bc,b);
      float l=max(1.-smoothstep(.004,.006,abs(edge-.1)),1.-smoothstep(.003,.005,abs(edge-.045)));
      float t=smoothstep(.25,.6,sin((vO.z>.001?q.y*150.:a*70.))*.5+.5)*(1.-smoothstep(.016,.02,abs(edge-.072)));
      g=max(l,t)*b;
      // flowers, in rows
      vec2 f=vec2(a*2.86+floor(q.y*17.)*.5,q.y*17.),i=fract(f)-.5;
      float d=length(i*vec2(1.05,1.))-(.1+.045*cos(atan(i.y,i.x)*5.));
      g=max(g,(1.-b)*(1.-smoothstep(0.,.03+fwidth(f.y),d))*step(.35,fract(s*9.1))*.9);
      g*=1.-smoothstep(.006,.02,px);
    }
    #else
    // a silk kurta has thread work round the buttons
    if(vI.z>.5&&vZ<1.5) {
      float x=abs(q.x),in_=step(1.17,q.y)*step(0.,q.z);
      g=in_*(1.-smoothstep(.002,.004,abs(x-.03)))+in_*step(x,.03)*step(.0155,x)*smoothstep(.2,.6,sin(q.y*520.)*sin(x*900.));
      g=max(g,(1.-smoothstep(.002,.004,abs(q.y-.62)))*step(q.y,.7));
      g*=.8*(1.-smoothstep(.002,.008,fwidth(q.y)));
    }
    #endif
    c=mix(c,vec3(.78,.5,.15),g);
    return g;
  }
`;
// ---- light. three.js calls RE_Direct once for every lamp and for the sun
const LIGHT = `
  float pSkin=0.,pSilk=0.,pHair=0.,pThin=0.,pFace=0.;
  vec3 pUp=vec3(0.,1.,0.),pTint=vec3(1.);
  void RE_Person(const in IncidentLight l,const in vec3 gp,const in vec3 n,const in vec3 v,const in vec3 cn,const in PhysicalMaterial m,inout ReflectedLight r) {
    RE_Direct_Physical(l,gp,n,v,cn,m,r);
    float nl=dot(n,l.direction),nv=max(dot(n,v),0.);
    vec3 h=normalize(l.direction+v);
    if(pSkin>.5) {
      // light enters the skin and comes out a little further on, red the furthest: the edge of a shadow turns soft and
      // warm. w is how far each colour gets round the corner
      vec3 w=vec3(.46,.19,.09),d=clamp((nl+w)/(1.+w),0.,1.);
      d=d*d*(3.-2.*d)*.35+d*.65;
      r.directDiffuse+=l.color*(d/(1.+w*.45)-max(nl,0.))*BRDF_Lambert(m.diffuseContribution);
      // and straight through ears, nose and fingers when the light is behind them
      float t=pow(max(dot(v,-normalize(l.direction+n*.4)),0.),3.);
      r.directDiffuse+=l.color*t*pThin*vec3(1.,.2,.08)*.5*m.diffuseContribution;
      // a faint oily film over the soft shine
      r.directSpecular+=l.color*max(nl,0.)*pow(max(dot(n,h),0.),60.)*.03;
    }
    if(pSilk>.01) {
      // threads shine across their length. Warp and weft have different colours, so silk changes as it moves
      vec3 a=normalize(cross(n,pUp)+vec3(1e-4)),b=cross(a,n);
      float ta=dot(a,h),tb=dot(b,h),q=smoothstep(-.15,.5,nl);
      float s1=pow(max(1.-tb*tb,0.),34.),s2=pow(max(1.-ta*ta,0.),12.);
      vec3 c1=mix(pTint*1.3,vec3(1.,.95,.86),.1),c2=pTint.gbr*.35+pTint*.65;
      r.directSpecular+=l.color*q*pSilk*(c1*s1*.085+c2*s2*.04+c1*pow(1.-nv,3.)*.03);
    }
    if(pHair>.5) {
      // two bands of shine along the strands: a sharp white one, and a wide brown one further down
      vec3 t=normalize(pUp-n*dot(pUp,n)+vec3(1e-4)),t1=normalize(t+n*(.12+pTint.x)),t2=normalize(t-n*(.14-pTint.x));
      float a=dot(t1,h),b=dot(t2,h),q=smoothstep(-.3,.6,nl);
      r.directSpecular+=l.color*q*(vec3(.95,.97,1.)*pow(max(1.-a*a,0.),130.)*.055+vec3(.5,.3,.18)*pow(max(1.-b*b,0.),26.)*.06);
    }
    // the sun from behind draws a bright line round shoulders and hair
    float back=max(-dot(l.direction,v),0.);
    r.directSpecular+=l.color*back*pow(1.-nv,3.5)*smoothstep(-.4,.3,nl)*(pHair>.5?vec3(.3,.2,.12):.025+.6*m.diffuseContribution);
  }
  #undef RE_Direct
  #define RE_Direct RE_Person
`;
const KEY = `
  {
    // Portrait light, as a photographer sets it up. A soft key from the front, high on one side, so that faces always
    // read; and a rim from behind on the other side, so that people stand out from the street.
    // Both are as bright as the light that is there: nothing glows in the dark
    vec3 L=vec3(.299,.587,.114);
    float amb=dot(irradiance,L);
    #if defined(USE_ENVMAP)&&defined(STANDARD)
    amb+=dot(iblIrradiance,L);
    #endif
    amb+=.035;
    // faces never quite vanish in the night
    float fa=max(amb,.12);
    vec3 n=normal,v=normalize(vViewPosition),k=normalize(vec3(-.5,.52,.72)),b=normalize(vec3(.62,.38,-.68));
    float kd=dot(n,k),nv=max(dot(n,v),0.);
    vec3 w=pSkin>.5?vec3(.55,.42,.36):vec3(.3);
    vec3 soft=clamp((vec3(kd)+w)/(1.+w),0.,1.);
    reflectedLight.indirectDiffuse+=(pSkin>.5?fa:amb)*vec3(1.08,1.,.9)*(soft*soft-.16)*(pFace>.5?.52:pSkin>.5?.36:.2)*BRDF_Lambert(material.diffuseContribution);
    if(pSkin>.5)reflectedLight.indirectSpecular+=amb*vec3(1.,.97,.92)*pow(max(dot(n,normalize(k+v)),0.),22.)*.012;
    float rim=smoothstep(.35,1.,1.-nv)*smoothstep(-.25,.7,dot(n,b)+.12);
    reflectedLight.indirectSpecular+=amb*rim*(pHair>.5?vec3(.1,.085,.075):mix(vec3(.05),material.diffuseContribution*.5+.03,.7))*vec3(1.05,1.,.93);
    if(pSilk>.01) {
      // the whole sky is a lamp too: silk catches it in soft bands along its folds
      vec3 a=normalize(cross(n,pUp)+vec3(1e-4)),c=cross(a,n),h=normalize(k+v);
      float t=dot(c,h);
      reflectedLight.indirectSpecular+=amb*pSilk*mix(pTint*1.5,vec3(1.),.1)*(pow(max(1.-t*t,0.),14.)*.085*smoothstep(-.3,.6,kd)+pow(1.-nv,2.5)*.05);
    }
  }
`;
// the surface of each zone, as shader code
const ZONE = `vZ<.5||(vZ>6.5&&vZ<7.5)?${SF.skin}.:vZ<2.5?${SF.cloth}.:vZ<3.5?${SF.hair}.:vZ<4.5?${SF.cloth}.:vZ>7.5&&vZ<8.5?${SF.metal}.:${SF.rubber}.`;
/** Puts bones, colours and light into a three.js material m. bones: the picture. woman: 0 or 1. depth: for shadows. */
const hook = (m, bones, woman, depth) => {
  m.onBeforeCompile = s => {
    s.uniforms.bones = { value: bones };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VS);
    if (depth) {
      s.vertexShader = s.vertexShader.replace(
        '#include <begin_vertex>',
        'vec3 transformed=position,nn=vec3(0.,1.,0.);pose(transformed,nn);',
      );
      return;
    }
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
          vO=zo;
          vR=position;
          vI=vec4(cT.w,texelFetch(bones,ivec2(${WIDE - 1},int(cS.w)),0).yzw);
          // 1 on the head, so that nothing else gets a face
          vH=zb.y==2.&&zb.z==2.?1.:0.;
          vec3 hr=mix(vec3(.02,.013,.01),vec3(.36,.35,.34),vI.w);
          vC=zb.x>9.5?vec3(.42,.2,.07):zb.x>8.5?vec3(.03):zb.x>7.5?vec3(.78,.5,.15):zb.x>6.5?cS.rgb*vec3(.62,.46,.44):zb.x<.5?cS.rgb:zb.x<1.5?cT.rgb:zb.x<2.5?cB.rgb:zb.x<3.5?hr:zb.x<4.5?vec3(.75,.73,.68):zb.x<5.5?vec3(.05,.038,.03):vec3(.55,.03,.03);
        `,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\n#define WOMAN ${woman}\nvarying vec3 vC,vO,vR;varying vec4 vI;varying float vZ,vH;float pGold,pWet;${PAINT.replace(/WOMAN>\.5/g, 'WOMAN==1')}`,
      )
      .replace(
        '#include <lights_physical_pars_fragment>',
        '#include <lights_physical_pars_fragment>\n' + LIGHT,
      )
      .replace(
        '#include <map_fragment>',
        `
          vec3 pc=vC;
          pGold=0.;
          pWet=0.;
          if(vZ<.5) {
            pSkin=1.;
            pThin=vO.z;
            if(vH>.5&&vR.z>.03) {
              pFace=1.;
              face(vR,vC,vI.x,vI.y,vI.w,pc,pWet);
              pSkin=1.-step(.6,pWet);
            }
          } else if(vZ<2.5) {
            pGold=zari(vR,vI.x,pc);
            pSilk=vI.z*(1.-pGold)*(WOMAN==1&&vZ<1.5?.6:1.);
            #if WOMAN==0
            if(vZ>1.5)pSilk=0.;
            #endif
            pTint=pc;
          } else if(vZ<3.5) {
            pHair=1.;
            // strands: they run down from the crown
            float a=vR.y>1.62?atan(vR.x,-vR.z+.02)*34.:vR.x*620.+sin(vR.y*21.)*3.;
            float f=sin(a)*.5+sin(a*2.7+1.3)*.3+sin(a*6.1+vR.y*30.)*.2;
            pc*=1.+.55*f;
            pTint=vec3(f*.07);
          } else if(vZ>7.5&&vZ<8.5)pGold=1.;
          pc*=mix(1.,vO.y,.55);
          diffuseColor.rgb=pc;
        `,
      )
      // skin, hair, shoes and gold take the light differently from cloth
      .replace(
        '#include <roughnessmap_fragment>',
        'float roughnessFactor=vZ<.5||(vZ>6.5&&vZ<7.5)?mix(.5,pWet>.7?.06:.3,pWet):vZ<2.5?mix(mix(.88,.5,pSilk),.34,pGold):vZ<3.5?.55:vZ<4.5?.7:vZ<5.5?.42:vZ<6.5?.45:vZ<8.5?.28:vZ<9.5?.2:.7;',
      )
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=pGold*.92;')
      .replace(
        '#include <lights_fragment_begin>',
        `
          pUp=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz);
          // shining cotton is not silk, and an eye is not skin
          #include <lights_fragment_begin>
        `,
      )
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + KEY)
      .replace(
        '#include <aomap_fragment>',
        `
          #include <aomap_fragment>
          reflectedLight.indirectDiffuse*=vO.y;
          reflectedLight.indirectSpecular*=vO.y;
        `,
      );
  };
  m.customProgramCacheKey = () => 'ppl' + depth + woman;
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
  /** max is the most people that can be drawn at once. near: how far fine bodies reach, 1 is normal. */
  constructor(scene, max, near = 1) {
    this.max = max;
    this.near = near;
    this.rows = new Float32Array(max * WIDE * 4);
    this.bones = new THREE.DataTexture(this.rows, WIDE, max, THREE.RGBAFormat, THREE.FloatType);
    this.bones.needsUpdate = true;
    // meshes 0 to 2 are the three bodies close by, 3 to 5 the same across the street, 6 to 8 far away
    this.m = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(k => {
      const g = body(k % 3, 2 - ((k / 3) | 0)),
        W = k % 3 == 2 ? 1 : 0,
        I = new THREE.InstancedBufferGeometry();
      I.index = g.index;
      for (const a in g.attributes) I.setAttribute(a, g.attributes[a]);
      // at(name): one colour per person that the shader can read, and one number more
      const at = n => {
        const b = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
        b.setUsage(THREE.DynamicDrawUsage);
        I.setAttribute(n, b);
        return b;
      };
      // the fourth number of cT is the seed, of cS the row in the picture with the bones
      const o = { cT: at('cT'), cB: at('cB'), cS: at('cS') };
      const m = new THREE.InstancedMesh(
        I,
        surf(
          hook(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }), this.bones, W, false),
          ZONE,
          // smooth young skin: only a hint of pores
          { own: 1, k: 'vZ<.5?.3:vZ>.5&&vZ<2.5?mix(.8,.3,vI.z):1.' },
        ),
        max,
      );
      m.customDepthMaterial = hook(
        new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }),
        this.bones,
        W,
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
    // when draw() last ran
    this.t = 0;
    // number of the frame
    this.turn = 0;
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
    // ---- looks, from the seed: no more dice, so that nothing else in the game falls differently
    const h = n => (Math.abs(Math.sin(p.seed * n + 1.7)) * 43.7) % 1,
      W = p.k == 2,
      w = p.wear?.slice() || [
        ...(h(3.1) < 0.22 ? ['specs'] : []),
        ...(h(5.3) < 0.26 ? ['bag'] : []),
        ...(!W && h(7.7) < 0.5 ? ['tache'] : []),
        ...(!W && h(9.1) < 0.2 ? ['tache', 'beard'] : []),
        ...(p.k == 1 && h(10.3) < 0.3 ? ['scarf'] : []),
      ];
    if (W) w.push(p.hair || (h(2.3) < 0.62 ? 'open' : 'plait'));
    p.bits = w.reduce((a, n) => a | (1 << OPT[n]), 0);
    p.grey = p.grey ?? (h(6.7) < 0.14 ? 0.45 + h(8.9) * 0.5 : 0);
    // saris are silk, some kurtas too
    p.silk = p.silk ?? (W ? 0.75 + h(4.1) * 0.25 : p.k == 1 && h(4.1) < 0.5 ? 0.85 : 0.06);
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
  /** Moves everybody who can be seen and sends them to the graphics card, once per frame. Skips people who are too
   *  far or behind cam. */
  draw(cam) {
    const n = this.m.map(() => 0),
      o = this.o,
      t = U.time.value,
      dt = Math.min(0.05, Math.max(0, t - this.t)),
      e = cam?.matrixWorld.elements,
      k0 = cam ? Math.tan(cam.fov * 0.00873) : 1,
      // beyond nr metres the simpler body will do, beyond fr the plain one. Both shrink when the lens is wide
      w = Math.max(0.35, k0 * 1.8),
      nr = ((cam?.film ? 16 : 5.5) * this.near) / w,
      fr = ((cam?.film ? 60 : 19) * this.near) / w;
    this.t = t;
    this.turn++;
    // the row of the picture that the next person gets
    let row = 0;
    for (const p of this.list) {
      if (!p.vis || row >= this.max) continue;
      let K = p.k,
        // every: a pose is worked out once in so many frames
        every = 1;
      if (e) {
        const dx = p.x - e[12],
          dz = p.z - e[14],
          d = Math.hypot(dx, dz),
          // f: metres in front of the camera
          f = -dx * e[8] - dz * e[10];
        if (d > 230 || (d > 14 && f < d * 0.05)) continue;
        if (d > nr) K += d > fr ? 6 : 3;
        if (!cam.film && d > fr) every = d > fr * 3 ? 4 : 2;
      }
      const m = this.m[K],
        i = n[K]++,
        q = row * WIDE * 4;
      // not all in the same frame. Somebody new, or back in view, gets a pose at once
      p.wait = (p.wait ?? 0) + dt;
      if (!p.pose || this.turn - p.posed >= every) {
        p.pose ||= new Float32Array(WIDE * 4);
        move(p, Math.min(0.05, p.wait), t, p.pose, 0);
        p.wait = 0;
        p.posed = this.turn;
      }
      this.rows.set(p.pose, q);
      // a blink every few seconds, now and then two
      const b = (t * 0.27 + p.seed * 1.37) % 1,
        lid = Math.min(1, Math.abs(b - 0.5) * 42, p.seed % 1 > 0.6 ? Math.abs(b - 0.58) * 42 : 1);
      this.rows[q + WIDE * 4 - 4] = p.bits;
      this.rows[q + WIDE * 4 - 3] = lid * 1.1 - 0.1;
      this.rows[q + WIDE * 4 - 2] = p.silk;
      this.rows[q + WIDE * 4 - 1] = p.grey;
      o.position.set(p.x, p.y, p.z);
      o.rotation.set(0, p.r, 0);
      o.scale.setScalar(p.s);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      m.a.cT.setXYZW(i, p.cT.r, p.cT.g, p.cT.b, p.seed);
      m.a.cB.setXYZW(i, p.cB.r, p.cB.g, p.cB.b, 0);
      m.a.cS.setXYZW(i, p.cS.r, p.cS.g, p.cS.b, row++);
    }
    if (row) this.bones.needsUpdate = true;
    this.m.forEach((m, k) => {
      m.count = n[k];
      if (!n[k]) return;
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
