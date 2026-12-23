'use strict';
/* ------ Shallow water simulation ------
   State texture: x = water depth h, y = u at the cell's +x face, z = v at the +z face, w = bed.
   Stelling & Duinmeijer style staggered upwinding, which is mass-positive and handles
   wet/dry fronts, so waves run up and drain back on the sand with no special casing. */
const SIM_COMMON=`
uniform sampler2D tS; uniform float uDx,uDt,uHmax,uTide,uT,uBreakD,uRockEta,uTall; uniform ivec2 uCells; uniform vec2 uDomMin;
uniform vec4 uSwK[8]; uniform float uSwA[8]; uniform int uSpongeN;
/* A sped-up tide on wide flats (tide.nudge, tide.keep in js/scenes.js; TECHLOG 92): uTideK pulls deep water
   toward the tide's level, uFilmKeep keeps that share of the thin films that would soak into the ground. 0 (unset) leaves every other
   coast as it was. */
uniform float uTideK,uFilmKeep;
/* A river flowing in across the landward edge (riverVals below): x, the z of its channel there; y, the
   half-width the inflow is spread over; z, the discharge per metre of that width (m²/s); w, 1 when the coast
   has a river. */
uniform vec4 uRiver;
#define G 9.81
#define EPS 0.0012
/* Breaking (brkLoss in FS_SIMU, and the same in FS_FOAM). uTall: 1, or 0 on a coast with a tide, where the
   water in the creeks stands well above or below the sea for hours and that is no wave. BRK_LOSS: how fast a breaker is slowed, per second. The
   pairs are the surface's distance from the still level over the depth, between which that comes in: BRK_ON
   for any wave (a crest at half the depth is a wave about as tall as the water is deep, where real ones
   break on beds as steep as these), BRK_KEEP for one that has broken, until it is down to about half. */
#define BRK_LOSS 3.
#define BRK_ON .42,.62
#define BRK_KEEP .20,.40
ivec2 cl(ivec2 c){ return clamp(c,ivec2(0),uCells-1); }
vec4 F(ivec2 c){ return texelFetch(tS,cl(c),0); }
void swell(vec2 p,out float e,out float ux,out float vz){
  e=0.;ux=0.;vz=0.;
  for(int i=0;i<8;i++){ vec4 k=uSwK[i]; float s=uSwA[i]*sin(dot(k.xy,p)-k.z*uT+k.w);
    e+=s; float gw=G/k.z; ux+=gw*k.x*s; vz+=gw*k.y*s; }
}
float spongeX(int x){ return smoothstep(float(uCells.x-uSpongeN),float(uCells.x-2),float(x)); }
float spongeZ(int z){ float e=float(min(z,uCells.y-1-z)); return 1.-smoothstep(0.,26.,e); }
/* How much of the river's discharge enters through the landward face of edge cell c: all of it across the
   channel, none on the banks. Only where the bed is below the sea, so water is never poured onto dry land
   if the channel and the inflow are a few metres apart. */
float riverShare(ivec2 c,float bed){
  if(uRiver.w<.5) return 0.;
  float z=uDomMin.y+(float(c.y)+.5)*uDx;
  return (1.-smoothstep(.55,1.,abs(z-uRiver.x)/uRiver.y))*smoothstep(-.3,-1.2,bed);
}
`;
const FS_SIMINIT=HEAD+SIM_COMMON+`
in vec2 vUV; out vec4 o; uniform sampler2D tT;
void main(){
  ivec2 c=ivec2(gl_FragCoord.xy);
  float T=textureLod(tT,vUV,1.).r;
  float sp=spongeX(c.x);
  float b=mix(max(T,-uHmax),-uHmax,sp);
  vec2 p=uDomMin+vec2(c)*uDx+.5*uDx;
  float e,ux,vz; swell(p,e,ux,vz);
  float deepF=smoothstep(.6,uHmax*.8,uTide-b);
  float eta=uTide+e*deepF;
  float h=max(eta-b,0.);
  if(h<.002) h=0.;
  o=vec4(h,ux*deepF,vz*deepF,b);
}`;
/* Velocities. Two things make waves break here as real ones do (TECHLOG 91):
   - The water's momentum is carried in the form that conserves it (Stelling & Duinmeijer 2003: each cell's
     flow is moved by the discharge through its sides). The simpler form used until December 2026, u du/dx,
     conserves energy instead, so a steep front lost almost none and the sea stood lower at the shore than
     offshore, where real surf piles it up.
   - brkLoss: a breaker loses its height as white water faster than these equations alone allow. */
const FS_SIMU=HEAD+SIM_COMMON+`
in vec2 vUV; out vec4 o; uniform float uN2; uniform sampler2D tFx;
/* The depth of water that flows through a face, from the side it comes from. */
float hup(vec4 A,vec4 B,float vel){ return max((vel>0.?A.x+A.w:B.x+B.w)-max(A.w,B.w),0.); }
/* How fast (per second) a breaking wave is slowed. a: the surface's distance from the still level, above it
   or below: both the crest and the trough, or the sea would be pushed away from the shore. A wave stands up
   until it is too tall for the depth, breaks, and is then brought down further than that: bub, the white
   water at this spot, lasts about as long as the time between two waves, so the water where waves have been
   breaking remembers it. Where nothing breaks (a river, a lagoon) there is none. Nor in the last thin water,
   where waves run up the sand. */
float brkLoss(float a,float bed,float bub){
  float d=uTide-bed, q=a/max(d,.05);
  return uTall*BRK_LOSS*max(smoothstep(.003,.02,bub)*smoothstep(BRK_KEEP,q),smoothstep(BRK_ON,q))*smoothstep(.12,.36,d/uBreakD);
}
void main(){
  ivec2 c=ivec2(gl_FragCoord.xy);
  vec4 C=F(c),E=F(c+ivec2(1,0)),W=F(c-ivec2(1,0)),N=F(c+ivec2(0,1)),S=F(c-ivec2(0,1));
  vec4 SE=F(c+ivec2(1,-1)),NW=F(c+ivec2(-1,1));
  vec4 EE=F(c+ivec2(2,0)),NN=F(c+ivec2(0,2)),NE=F(c+ivec2(1,1));
  float eC=C.x+C.w,eE=E.x+E.w,eN=N.x+N.w;
  float u=C.y,v=C.z; float vmax=.24*uDx/uDt;
  float idx=1./uDx;
  float strain=length(vec3((C.y-W.y),(C.z-S.z),.5*(N.y-S.y+E.z-W.z)))*idx;
  float nuL=.05*uDx*uDx*strain;
  /* Discharge through the faces around the two this cell keeps. */
  float qx=C.y*hup(C,E,C.y),qxW=W.y*hup(W,C,W.y),qxE=E.y*hup(E,EE,E.y),qxN=N.y*hup(N,NE,N.y),qxNW=NW.y*hup(NW,N,NW.y);
  float qz=C.z*hup(C,N,C.z),qzS=S.z*hup(S,C,S.z),qzN=N.z*hup(N,NN,N.z),qzE=E.z*hup(E,NE,E.z),qzSE=SE.z*hup(SE,E,SE.z);
  float bub=texelFetch(tFx,c,0).g;
  /* x face */
  float hfx=max(max(eC,eE)-max(C.w,E.w),0.);
  bool blockX=(C.x<EPS&&eE<=C.w)||(E.x<EPS&&eC<=E.w)||hfx<EPS;
  if(blockX) u=0.; else {
    float vb=.25*(C.z+E.z+S.z+SE.z);
    float ih=.5/max(.5*(C.x+E.x),.01);
    vec4 a=clamp(vec4(qx+qxE,qxW+qx,qz+qzE,qzS+qzSE)*ih,-vmax,vmax);
    float adv=(min(a.x,0.)*(E.y-u)+max(a.y,0.)*(u-W.y)+min(a.z,0.)*(N.y-u)+max(a.w,0.)*(u-S.y))*idx;
    float lap=(E.y+W.y+N.y+S.y-4.*u)*idx*idx;
    float nl=1.-smoothstep(uBreakD,uBreakD*1.6,uTide-max(C.w,E.w));
    u+=uDt*(-G*(eE-eC)*idx-adv*nl+nuL*lap);
    float sp=length(vec2(u,vb)); float hb=max(hfx,.008);
    u/=1.+uDt*(G*uN2*sp/pow(hb,1.3333)+brkLoss(max(abs(eC-uTide),abs(eE-uTide)),.5*(C.w+E.w),bub));
    float vl=min(vmax,4.5*sqrt(G*hfx)+.2); u=clamp(u,-vl,vl);
  }
  /* z face */
  float hfz=max(max(eC,eN)-max(C.w,N.w),0.);
  bool blockZ=(C.x<EPS&&eN<=C.w)||(N.x<EPS&&eC<=N.w)||hfz<EPS;
  if(blockZ) v=0.; else {
    float ub=.25*(C.y+N.y+W.y+NW.y);
    float ih=.5/max(.5*(C.x+N.x),.01);
    vec4 a=clamp(vec4(qz+qzN,qzS+qz,qx+qxN,qxW+qxNW)*ih,-vmax,vmax);
    float adv=(min(a.x,0.)*(N.z-v)+max(a.y,0.)*(v-S.z)+min(a.z,0.)*(E.z-v)+max(a.w,0.)*(v-W.z))*idx;
    float lap=(E.z+W.z+N.z+S.z-4.*v)*idx*idx;
    float nl=1.-smoothstep(uBreakD,uBreakD*1.6,uTide-max(C.w,N.w));
    v+=uDt*(-G*(eN-eC)*idx-adv*nl+nuL*lap);
    float sp=length(vec2(ub,v)); float hb=max(hfz,.008);
    v/=1.+uDt*(G*uN2*sp/pow(hb,1.3333)+brkLoss(max(abs(eC-uTide),abs(eN-uTide)),.5*(C.w+N.w),bub));
    float vl=min(vmax,4.5*sqrt(G*hfz)+.2); v=clamp(v,-vl,vl);
  }
  o=vec4(C.x,u,v,C.w);
}`;
const FS_SIMH=HEAD+SIM_COMMON+`
in vec2 vUV; out vec4 o;
float fx(vec4 A,vec4 B,float vel){ float eA=A.x+A.w,eB=B.x+B.w; float bf=max(A.w,B.w); float D=uTide-bf;
  float hn=max((vel>0.?eA:eB)-bf,0.); return vel*mix(hn,max(D,0.),smoothstep(uBreakD,uBreakD*1.6,D)); }
void main(){
  ivec2 c=ivec2(gl_FragCoord.xy);
  vec4 C=F(c),E=F(c+ivec2(1,0)),W=F(c-ivec2(1,0)),N=F(c+ivec2(0,1)),S=F(c-ivec2(0,1));
  float Fe=c.x>=uCells.x-1?C.y*C.x:fx(C,E,C.y);
  /* The landward edge is a wall, except where a river comes in through it. */
  float Fw=c.x<=0?uRiver.z*riverShare(c,C.w):fx(W,C,W.y);
  float Fn=c.y>=uCells.y-1?0.:fx(C,N,C.z);
  float Fs=c.y<=0?0.:fx(S,C,S.z);
  float h=C.x-uDt*(Fe-Fw+Fn-Fs)/uDx;
  if(C.x>.05){
    /* Shallow-water waves steepen without limit, but real swell is held back by dispersion.
       This smoothing stands in for that, so only depth-limited waves become bores. */
    float e0=C.x+C.w;
    float eE=E.x>EPS?E.x+E.w:e0,eW=W.x>EPS?W.x+W.w:e0,eN=N.x>EPS?N.x+N.w:e0,eS=S.x>EPS?S.x+S.w:e0;
    float sl=length(vec2(eE-eW,eN-eS))/(2.*uDx);
    float deepG=smoothstep(uBreakD*.75,uBreakD*1.2,C.x);
    h+=(eE+eW+eN+eS-4.*e0)*smoothstep(.12,.3,sl)*.035*deepG*min(uDt*60.,1.);
  }
  h=max(h,0.);
  /* Thin films soak into the sand */
  if(C.w>uTide-.4) h=max(h-uDt*.0035*(1.-uFilmKeep)*(1.-smoothstep(.02,.12,h)),0.);
  /* A tide sped up a hundredfold can't cross a kilometre of shallow water by flowing: a long wave there moves
     at 3 to 5 m/s, so the inner flats would barely flood. In the real, slow tide the deep water stands at
     the sea's level all over the flats, so here it is drawn to it (half a metre and more below the tide),
     and the solver moves only the shallow water: the sheets spreading over the flats and draining off. On
     the ebb, shallow water left standing above the falling tide drains away at nearly that rate (in the
     real tide it runs off through rills too fine for the solver), so the sheets thin out behind the water. */
  if(uTideK>0.){
    float D=uTide-C.w, k=max(smoothstep(.35,1.2,D),.8*smoothstep(0.,.04,C.x+C.w-uTide));
    h=mix(h,max(D,0.),min(uTideK*uDt,1.)*k);
  }
  float u=C.y,v=C.z;
  float spx=spongeX(c.x);
  if(spx>0.){
    vec2 p=uDomMin+(vec2(c)+.5)*uDx;
    float e,ux,vz; swell(p,e,ux,vz);
    float k=spx*.22*min(uDt*60.,1.);
    h=mix(h,uTide+e-C.w,k); u=mix(u,ux,k); v=mix(v,vz,k);
  }
  float spz=spongeZ(c.y);
  if(spz>0.){ float k=spz*.12*min(uDt*60.,1.); u*=1.-k; v*=1.-k; h=mix(h,max(uTide-C.w,0.),k*.5); }
  o=vec4(h,u,v,C.w);
}`;
const FS_SIMRM=HEAD+SIM_COMMON+`
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
void main(){
  ivec2 c=ivec2(gl_FragCoord.xy);
  vec4 C=F(c),E=F(c+ivec2(1,0)),W=F(c-ivec2(1,0)),N=F(c+ivec2(0,1)),S=F(c-ivec2(0,1));
  float e=C.x+C.w;
  float eE=E.x>EPS?E.x+E.w:e, eW=W.x>EPS?W.x+W.w:e, eN=N.x>EPS?N.x+N.w:e, eS=S.x>EPS?S.x+S.w:e;
  vec2 g=vec2(eE-eW,eN-eS)/(2.*uDx);
  float wf=smoothstep(.0,.05,C.x);
  /* A dry cell on a rock face takes the level of the water beside it. The surface then meets
     the rock in a clean waterline, instead of sloping up the face to the top of the cell. */
  float eOut=e;
  if(C.x<EPS){
    float se=0.,sn=0.;
    if(E.x>.02){se+=E.x+E.w;sn++;} if(W.x>.02){se+=W.x+W.w;sn++;}
    if(N.x>.02){se+=N.x+N.w;sn++;} if(S.x>.02){se+=S.x+S.w;sn++;}
    /* Rock with no water beside it takes a level well below the sea, not a metre under its own top: on a
       cliff that was 30 m up, and the drawn water, blended from the waterline up to it across one cell,
       stood out of the rock face wherever the drawn face (finer than the solver's) is set back: sheets of
       foam a cell wide up the foot of the cliff (the author, 25 November: the "white vertical bars"). */
    if(uRockEta>.5) eOut=sn>0.?min(se/sn,C.w):min(C.w-1.,uTide-2.);
    else if(sn>0.&&C.w-se/sn>.35) eOut=se/sn;
  }
  /* On the tidal flats (uTideK, TECHLOG 92) the water's edge comes from a level that is smooth across the
     waterline, and the view finds the edge where it meets the solver's ground (see surfAt). Outside the deeper
     water, how far the water stands above the ground (up to 5 cm; a dry cell, 3 cm below) is blurred over two
     cells and added to the ground, so the edge, where that is zero, runs smoothly between the cells; but no
     higher than the level of the water near it (weighted by depth), or on a creek's bank the level would
     climb the bank with the ground. With no water within two cells, a level a metre under the ground.
     From the solver's own depth or level, or any rule picking wet and dry cells, the edge followed the
     1.6 m cells, which along a gentle bank are wet or dry by a film of millimetres, one by one: saw teeth
     along every bank and creek. (Carrying the nearby water's level flat over the dry cells instead flooded
     them up to two cells out, in the same teeth.) */
  if(uTideK>0.){
    float sp=0.,sw=0.,sl=0.,sd=0.,sg=0.;
    for(int j=-2;j<=2;j++) for(int i=-2;i<=2;i++){
      vec4 Q=F(c+ivec2(i,j)); float g=exp(-float(i*i+j*j)/2.5);
      sp+=g*(Q.x>EPS?min(Q.x,.05):-.03); sw+=g;
      float d=g*max(Q.x-.004,0.); sl+=d*(Q.x+Q.w); sd+=d; sg+=Q.x>EPS?g:0.;
    }
    float lv=sg>0.?C.w+sp/sw:C.w-1.;
    if(sd>1e-6) lv=min(lv,sl/sd);
    eOut=mix(lv,e,smoothstep(.05,.12,C.x));
  }
  o0=vec4(eOut,C.x,.5*(C.y+W.y),.5*(C.z+S.z));
  o1=vec4(g*wf,(C.y-W.y+C.z-S.z)/uDx,1.);
}`;
/* Foam, and the memory of each breaking front (oM; TECHLOG 91). Every step the front of a wave takes over what
   the front just behind it, a moment earlier, remembered; off the fronts it is forgotten within a second.
     r  how broken it is: 0 an unbroken wave, 1 a breaker
     g  how long ago it broke, in seconds
     b  whether it broke by plunging (1: a steep bed, the crest thrown forward) or by spilling (0), decided once
     a  how high the crest stands over the still sea, taken from the top of the front
   A wave starts to break where it grows too tall or too steep, and stops only once its front is much gentler
   than that (Kennedy et al. 2000 do the same with the speed at which the surface rises), or once it is low for
   the depth it has reached: a wave under about 0.4 of the depth re-forms (Dally, Dean and Dalrymple 1985). */
const FS_FOAM=HEAD+SIM_COMMON+`
layout(location=0) out vec4 oF; layout(location=1) out vec4 oA; layout(location=2) out vec4 oM;
uniform sampler2D tMem; uniform float uWaveL;
vec4 Mem(vec2 p){ return textureLod(tMem,(p+.5)/vec2(uCells),0.); }
uniform sampler2D tFx,tAdv,tNoise; uniform vec2 uDomSize; uniform vec2 uReset; uniform float uDecay,uFoamGen,uSedGen,uTau; uniform vec4 uFallFoot;
/* uSedK: how fast suspended sediment settles or is mixed away (per second). uRiverSeed, uRiverStart: on a
   river's first step, the water landward of x = uRiverStart.x is river water already, and a fan of it spreads
   from the mouth at (y, z), thinning by e every w metres (riverVals). */
uniform float uSedK,uRiverSeed; uniform vec4 uRiverStart;
void main(){
  ivec2 c=ivec2(gl_FragCoord.xy);
  vec4 C=F(c),E=F(c+ivec2(1,0)),W=F(c-ivec2(1,0)),N=F(c+ivec2(0,1)),S=F(c-ivec2(0,1));
  vec2 uv=(vec2(c)+.5)/vec2(uCells);
  vec2 vel=vec2(.5*(C.y+W.y),.5*(C.z+S.z));
  if(C.x<.0015) vel=vec2(0.);
  vec2 back=uv-vel*uDt/uDomSize;
  vec4 f=textureLod(tFx,back,0.); vec4 a=textureLod(tAdv,back,0.);
  float e=C.x+C.w;
  float eE=E.x>EPS?E.x+E.w:e, eW=W.x>EPS?W.x+W.w:e, eN=N.x>EPS?N.x+N.w:e, eS=S.x>EPS?S.x+S.w:e;
  vec2 ge=vec2(eE-eW,eN-eS)/(2.*uDx); float slope=length(ge);
  float div=(C.y-W.y+C.z-S.z)/uDx;
  float sp=length(vel); float h=C.x;
  vec2 wp=uDomMin+uv*uDomSize;
  float patchN=textureLod(tNoise,wp/95.+uT*.006,0.).r;
  float fineN=textureLod(tNoise,wp/21.-uT*.012,0.).g;
  /* Bore fronts: steep surface and strong convergence. */
  float brk=smoothstep(.11,.30,slope)*smoothstep(.10,.48,-div)*smoothstep(.015,.14,h);
  brk*=1.-smoothstep(uBreakD*.7,uBreakD*1.25,h);
  /* Some steep fronts stay glassy, which is right for swell in deeper water. In the shallows a
     front that steep always breaks: an unbroken one there looks like a ridge of glass. */
  float glassy=smoothstep(.22,.52,textureLod(tNoise,wp/37.+vec2(uT*.017,-uT*.009),0.).r+(patchN-.5)*.4);
  brk*=mix(glassy,1.,1.-smoothstep(uBreakD*.25,uBreakD*.6,h));
  /* A face far steeper than that breaks at any depth: its crest spills over. Without this, swell
     climbing onto the edge of a rock shelf stood up as a long wall of glass. */
  brk=max(brk,smoothstep(.38,.62,slope)*smoothstep(.05,.36,-div)*smoothstep(.1,.4,h)*(.6+.4*glassy));
  /* So does the front of a wave too tall for the depth, where the water step starts to bring it down. */
  { float d=uTide-C.w; brk=max(brk,uTall*smoothstep(BRK_ON,(e-uTide)/max(d,.05))*smoothstep(.12,.36,d/uBreakD)*smoothstep(.06,.30,-div)*(.5+.5*glassy)); }
  /* The front's memory. rise: how fast the surface climbs here over the speed of the wave, which for a wave
     running in is the steepness of its front. */
  vec4 mem=vec4(0.);
  {
    vec2 p=vec2(c), d=slope>.02?-ge/slope:vec2(0.), t=vec2(-d.y,d.x);
    float rise=-div*sqrt(h/G);
    float on=smoothstep(.05,.11,rise)*smoothstep(.05,.15,h)*step(-.2,dot(vel,d));
    vec4 own=Mem(p), beh=Mem(p-d);
    mem=beh.r>own.r?beh:own;
    /* A break also runs along the crest, a few metres a second. */
    vec4 s1=Mem(p+t), s2=Mem(p-t); if(s2.r>s1.r) s1=s2;
    mem.a=max(mem.a*exp(-.25*uDt),e-uTide);
    float d0=uTide-C.w; on*=1.-smoothstep(4.5,7.5,d0/max(mem.a,.02));
    float run=s1.r*smoothstep(.14,.26,rise)*uDt*4.;
    float start=brk*uDt*6.;
    if(mem.r<.04&&start+run>0.){
      /* A new break. Plunging or spilling goes by the bed's slope over the wave's steepness (the surf-similarity
         number at the breaker: over 0.4 it plunges, Battjes 1974). The slope is the steeper of the 8 m ahead and
         the 8 m it has just climbed: a wave breaking on the edge of a reef has a flat bed ahead. */
      float n=ceil(8./uDx), bs=max(max(F(ivec2(round(p+d*n))).w-C.w,C.w-F(ivec2(round(p-d*n))).w),0.)/(n*uDx), H=max(1.6*(e-uTide),.15*uBreakD);
      mem.gb=vec2(0.,smoothstep(.4,.8,bs/sqrt(H/uWaveL)));
    }
    mem.r=min(mem.r+start+run,1.)*mix(exp(-5.*uDt),1.,on);
    mem.g=min(mem.g+uDt,20.);
    if(mem.r<.02) mem=vec4(0.);
    /* What has broken goes on making white water, however gentle its front has become. */
    brk=max(brk,mem.r*on*.75);
  }
  /* The leading edge of run-up churns white too. */
  float swash=(1.-smoothstep(.015,.17,h))*smoothstep(.25,1.2,sp)*step(.002,h);
  /* Water slamming into rock. */
  vec2 gb=vec2(E.w-W.w,N.w-S.w)/(2.*uDx);
  float impact=smoothstep(.25,1.9,dot(vel,gb)*(1.+.8*sp))*smoothstep(.01,.12,h)*smoothstep(.22,.75,length(gb));
  /* And water rising fast at the foot of a wall, as a wave arrives there (the jets in FS_SPRAY_STEP): it
     falls back churned white. */
  {
    float st=length(gb); vec2 dW=gb/max(st,1e-3);
    float shore=step(e+.15,F(c+ivec2(round(dW*2.))).w);
    impact=max(impact,smoothstep(.6,2.5,max(-h*div,dot(vel,dW)*smoothstep(.04,.3,h)))*smoothstep(.3,.9,st)*shore);
  }
  /* A peeling section moves along a crest as its depth and compression change.
     The strong part of the bore still makes white water across a shallow shelf. */
  float load=slope-.24*div+.10*(patchN-.5);
  float peel=smoothstep(.13,.38,load);
  brk*=mix(.28,1.12,peel);
  float impB=smoothstep(.34,.65,fineN+(patchN-.5)*.5);
  float gen=(brk*3.0+swash*1.9+impact*1.62*impB*(1.-smoothstep(uBreakD*1.5,uBreakD*4.,h)*.55))*(.55+.9*patchN)*uFoamGen;
  /* Where a waterfall lands (fallMeasure in js/world.js) the sea is churned white, and the foam drifts off
     with the water like any other. */
  float fallK=0.;
  if(uFallFoot.w>0.){ vec2 df=wp-uFallFoot.xz; fallK=exp(-dot(df,df)/26.)*smoothstep(.005,.08,h)*uFallFoot.w; gen+=fallK*2.6*(.6+.8*fineN); }
  float foam=f.r;
  foam*=exp(-clamp(div,-1.2,1.2)*uDt*.75);
  float dec=uDecay*(.6+1.2*fineN+.9*smoothstep(.55,.25,patchN));
  float shear=length(vec2(E.z-W.z,N.y-S.y))/(2.*uDx);
  // Residual foam stretches and opens in the return flow off each ledge.
  dec+=.22*smoothstep(.08,.65,shear)+.19*smoothstep(.03,.42,div);
  dec+=smoothstep(uBreakD,uBreakD*2.2,h)*.34;
  dec+=h<.004?1.2:0.;
  dec+=(1.-smoothstep(.0,.05,h))*.45;
  foam=foam*exp(-dec*uDt)+gen*uDt;
  float bub=f.g*exp(-.62*uDt)+(brk*1.5+impact*1.1+swash*.3+fallK*1.6)*uDt;
  float wetTgt=smoothstep(.0012,.02,h);
  float wet=max(f.b-uDt/uTau,wetTgt);
  /* A river's silt is fine and settles slowly (uSedK), but where waves break it is mixed into the sea at the
     rate stirred sand settles on every coast (.042), so the surf along the open beach does not fill up with
     it. The bubbles (f.g) mark recent breaking. Off the shoals, in water deeper than the channel, the plume
     spreads thin over the sea and fades faster, before it reaches the edge of the solved region. */
  float sedK=uRiver.w>.5?mix(uSedK+.012*smoothstep(3.8,5.,h),.042,smoothstep(.02,.15,f.g)):uSedK;
  float sed=f.a*exp(-sedK*uDt)+(brk*.5+smoothstep(.45,2.,sp)*(1.-smoothstep(.4,3.,h))*.34)*uDt*uSedGen;
  if(C.x<.0015) sed*=exp(-1.5*uDt);
  /* River water is silty: it comes in through the landward edge at full strength and is carried out by the
     simulated current, thinning as it mixes, into a plume over the sea. On the first step the lagoon and the
     river are full of it already, and a fan of it lies off the mouth: the coast starts near the state it
     settles into, as the swell does (FS_SIMINIT), since the plume takes ten minutes of flow to build and the
     wait before the first picture can't be that long (TECHLOG 90). The currents shape it from there. */
  if(uRiver.w>.5){
    if(c.x<=2) sed=max(sed,riverShare(ivec2(0,c.y),C.w));
    if(uRiverSeed>.5&&C.x>.02) sed=wp.x<uRiverStart.x?1.:exp(-length(wp-uRiverStart.yz)/uRiverStart.w);
    /* The fields are stored as half floats, and the chip rounds what it writes toward zero. A slow decay
       takes off less than one step of that precision each frame, so the rounding, not the decay, set the
       rate: silt in a still lagoon thinned three times as fast as it should (TECHLOG 90). Adding a random part
       of one step before the chip cuts it off takes off the right amount on average. */
    float ulp=exp2(floor(log2(max(sed,1e-4)))-10.);
    sed+=(fract(sin(dot(vec2(c)+fract(uT*7.31),vec2(12.9898,78.233)))*43758.5453))*ulp;
  }
  oF=vec4(clamp(foam,0.,1.25),clamp(bub,0.,1.2),wet,clamp(sed,0.,1.));
  a.xy+=vel*uDt; a.zw+=vel*uDt;
  if(uReset.x>.5) a.xy=vec2(0.);
  if(uReset.y>.5) a.zw=vec2(0.);
  oA=a; oM=mem;
}`;

/* The simulation's settings for a coast's river (river in LOCATIONS), and for coasts without one. Every
   coast passes them, since a uniform never set is zero (no settling at all). */
function riverVals(L){
  const R=L.river;
  if(!R) return {uRiver:[0,1,0,0],uSedK:.042,uRiverSeed:0,uRiverStart:[-1e9,0,0,1]};
  return {uRiver:[R.z,R.half,R.q,1],uSedK:R.settle,uRiverSeed:L.t<.1?1:0,uRiverStart:[R.mouth,...R.plume]};
}
