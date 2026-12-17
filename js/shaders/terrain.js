'use strict';
/* ------ Procedural coast. Height plus material masks ------ */
const TERRAIN_ROCK=`
mat2 rot2(float a){ float c=cos(a),s=sin(a); return mat2(c,-s,s,c); }
/* Jointed rock: Voronoi cells, each one a tilted block, with a crack along every edge. */
float blocks(vec2 p,float cell,float amp,float crackD){
  vec2 x=p/cell,ic=floor(x),fc=x-ic; float F1=9.,F2=9.; vec2 id=vec2(0.),rn=vec2(0.);
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    vec2 g=vec2(i,j),r=g+hash22(ic+g)-fc; float dd=dot(r,r);
    if(dd<F1){F2=F1;F1=dd;id=ic+g;rn=r;} else if(dd<F2) F2=dd;
  }
  vec2 tilt=hash22(id+11.)-.5;
  float h=hash21(id+5.)-.5+dot(rn,tilt)*1.1;
  float crack=sqrt(F2)-sqrt(F1);
  return amp*(h-crackD*(1.-smoothstep(0.,.16,crack)));
}
vec2 rockRelief(vec2 q){
  vec2 w=vec2(fbm(q/24.,3),fbm(q/24.+7.,3))-.5, w2=vec2(fbm(q/6.5,3),fbm(q/6.5+3.,3))-.5;
  vec2 a=rot2(.6)*(q+w*16.+w2*8.);
  float big=blocks(a*vec2(1.,1.7),30.,5.5,.14)+blocks(rot2(1.1)*(q+w*6.+w2*4.),10.,2.4,.24);
  float fine=0.;
  if(uNear>.5){
    fine=blocks(rot2(2.1)*(q+w2*1.6),3.3,.85,.42);
    if(uTexel<.42) fine+=blocks(rot2(.4)*q,1.15,.26,.42)+(ridged(q/2.7,3)-.4)*.22;
  }
  return vec2(big,fine);
}
`;
/* Paths through the plants to the beach, a few hundred metres apart and not on every stretch: a metre or
   two wide, wandering, from the back of the beach up into the woods. 1 on a path. d: metres from the
   shore, negative inland; y: along the coast. */
const BEACH_PATH_GLSL=`
float beachPath(float y,float d,float seed){
  float sp=380.,k=floor(y/sp),h=fract(sin(k*91.7+seed*13.1)*43758.5);
  if(h>.62) return 0.;
  float zc=(k+.25+.5*fract(h*7.3))*sp+7.*sin(d/23.+h*6.3)+2.5*sin(d/6.5+h*2.);
  float w=.9+.6*fract(h*3.1);
  return (1.-smoothstep(w,w+1.3,abs(y-zc)))*smoothstep(6.,-10.,d)*(1.-smoothstep(-170.,-240.,d));
}
`;
/* Beyond the simulated stretch the coast mustn't run on straight for ever: on a real coast a headland, a
   point or a bend ends the view within a few kilometres. On each side (chosen from the seed, so each coast
   and each end differs) the shore either bulges out into a rounded, hilly headland whose tip is 2.5 to 4 km
   away, then sweeps inland behind it, or curves steadily away inland, as it does seen from a point. Toward
   the far map's ends, 8.5 km away, what land is left tapers into the sea (farEnd in js/shaders/view.js),
   so there is no land for the map's edge to repeat to the horizon. Zero over the simulated stretch
   (|y| < uHalf), so near and far maps still match.
   Returns metres to add to the shore's position (positive is out to sea); hk says how much of a headland
   the point is part of (0 to 1), for its hills. */
const FAR_BEND=`
float farBend(float y,float headOdds,out float hk){
  hk=0.;
  float yE=max(abs(y)-uHalf,0.);
  if(yE<=0.) return 0.;
  float side=y>0.?1.:-1.;
  float h1=fract(sin(uSeed*12.9898+side*78.233)*43758.5453), h2=fract(h1*91.7+.31), h3=fract(h1*317.3+.57);
  float head=step(1.-headOdds,h1);
  /* A headland: a smooth bulge 0.8 to 1.9 km out to sea, its tip 2.5 to 4 km past the stretch; past the
     tip the coast sweeps back inland, with a radius of about 1.5 km, behind its hills. */
  float c=2500.+1500.*h2, A=800.+1100.*h3;
  float swing=head*A*(.5-.5*cos(3.14159*clamp(yE/c,0.,1.)))*(1.-smoothstep(c,c*1.7,yE));
  /* The curve away: from a point the coast bends round with a radius of 2.5 to 4 km. */
  float s0=head>.5?c*.9:300.+700.*h3, R=head>.5?1300.+500.*h2:2500.+1500.*h2;
  float away=max(yE-s0,0.);
  hk=head*smoothstep(c*.35,c*.8,yE)*(1.-smoothstep(c*1.1,c*1.6,yE));
  /* Smaller points and coves along the way, so the far shore isn't one smooth line. */
  float ragged=smoothstep(300.,1500.,yE)*(280.*(fbm(vec2(y/1100.,uSeed*1.7),3)-.5)+90.*(fbm(vec2(y/260.,uSeed*2.3),2)-.5));
  return swing-away*away/(2.*R)+ragged;
}
/* A headland's hills: high ground right behind its shore, so it stands up in the view and hides the coast
   turning away behind it. d: metres from the shore, negative inland. */
float headHills(vec2 q,float d,float hk){
  return hk*smoothstep(-15.,-260.,d)*(35.+110.*fbm(q/520.,4))*(1.-smoothstep(-1400.,-2600.,d));
}`;
/* The beach between the water (d=0) and the back of the beach (d<0). y runs along the coast; H and Ls set
   the beach's height and width; bn() is the smooth noise (0 to 1) of the shader it's in.
   Real beaches change along their length. Until 5 November the profile never did, so every band on the
   sand (wet, wrack, swash) ran evenly along the whole coast. Now:
   - the height and width vary every few hundred metres;
   - on some stretches the waves have built a berm, a flat top with a low rounded crest;
   - cusps come and go, and their spacing varies. */
const BEACH_PROF=`
/* A shallow, discontinuous bar behind the outer break. Its gaps carry the backwash
   through deeper water while the adjacent shoals steepen the incoming swell. */
float innerBar(vec2 q,float d){
  float meander=bn(vec2(q.y/160.,uSeed+17.));
  float across=d-37.-22.*(meander-.5);
  float channel=smoothstep(.46,.65,bn(vec2((q.y+.22*d)/68.,uSeed+2.7)));
  float crest=exp(-across*across/135.);
  float gutter=exp(-across*across/620.);
  return smoothstep(6.,20.,d)*(1.05*crest*(1.-channel)-.88*gutter*channel);
}

float smin(float a,float b,float k){ float h=clamp(.5+.5*(b-a)/k,0.,1.); return mix(b,a,h)-k*h*(1.-h); }
float cuspPhase(float y){ return y*2.*PI/27.+9.*bn(vec2(y/380.,uSeed+11.))+4.*bn(vec2(y/70.,1.3)); }
float cuspK(float y){ return smoothstep(.45,.62,bn(vec2(y/310.,uSeed+12.))); }
float beachProf(float d,float y,float H,float Ls,float cuspA){
  float a1=bn(vec2(y/420.,uSeed+.7))-.5,a2=bn(vec2(y/170.,uSeed+2.1))-.5;
  float Hh=H*(1.+.36*a1),L=Ls*(1.+.7*a2+.2*a1);
  float h=Hh*(1.-exp(d/L));
  /* Berm: the foreshore rises a little more steeply to a rounded crest about where the biggest waves
     stop; the top runs nearly flat, dipping slightly behind the crest, until the beach rises again. */
  float bk=smoothstep(.40,.60,bn(vec2(y/260.,uSeed+5.)));
  if(bk>0.){
    float hc=Hh*(.70+.28*(bn(vec2(y/90.,uSeed+4.))-.5));
    float hf=Hh*(1.-exp(d/(L*.72)));
    float X=-L*.72*log(1.-hc/Hh);
    float hb=smin(hf,hc,.06*Hh)-.06*Hh*exp(-pow((d+X+L*.45)/(L*.35),2.));
    h=mix(h,mix(hb,max(h,hb),smoothstep(-X-L*.5,-X-L*1.8,d)),bk);
  }
  /* (A storm scarp, a small sand cliff at the back of the beach, was tried on 5 November and left out:
     from the air its sunlit face read as a line drawn along the beach, first as a winding footpath, then,
     straightened, as a track.) */
  /* Cusps: scallops across the swash, on some stretches only. */
  h+=cuspA*cuspK(y)*sin(cuspPhase(y))*exp(-pow(d/(L*.42),2.));
  return h;
}`;
// Valley cuts across the strike; sediment masks the individual beds beside it.
const REEF_BREAKS=`
vec3 reefBreaks(vec2 p,float d,float centre,float noiseK){
  float z=p.y-centre;
  float line=z-.46*(d-42.)-8.*sin(d/25.)-9.*(noiseK-.5);
  float joint=exp(-pow(line/(4.5+2.2*noiseK),2.));
  float pool=exp(-pow((d-48.)/27.,2.)-pow((line+9.)/17.,2.));
  float rubble=exp(-pow((d-60.)/45.,2.)-pow((line-29.)/24.,2.));
  return vec3(joint,pool,rubble)*smoothstep(-3.,10.,d)*(1.-smoothstep(115.,164.,d));
}`;
const FS_TERRAIN=HEAD+NOISE+BEACH_PATH_GLSL+REEF_BREAKS+`
in vec2 vUV; layout(location=0) out vec4 o; uniform vec2 uMin,uSize; uniform float uSeed,uNear,uTexel,uHalf; uniform int uType,uForm;
/* A coast's waterfall (fall in js/scenes.js; drawn by fallAt in js/shaders/view.js): where along the coast
   its stream runs (x), whether there is one (y), and about where the cliff's lip is (z). The stream runs
   straight out to sea near the cliff and wanders a little further inland; view.js has the same line. */
uniform vec4 uFall;
/* A cascade (uFall.w 1) wanders from side to side all the way down, as streams do: straight, it read as a
   chute (the author, 23 November: "Waterfall is very straight"). The same line as fallZ in js/shaders/view.js. */
float fallZ(float x){ float dx=x-uFall.z; return uFall.x+5.*sin(dx*.05)*smoothstep(-20.,-80.,dx)+(uFall.w>.5?6.*sin(dx*.032+.7)+2.5*sin(dx*.097+2.1):0.); }
`+FAR_BEND+`
float fine(vec2 p,int o1,int o2){ return uNear>.5?fbm(p,o2):fbm(p,o1); }
float bn(vec2 p){ return fbm(p,3); }
`+BEACH_PROF+`

vec4 tropical(vec2 p){
  vec2 q=p+uSeed*vec2(37.,91.);
  float hk; float sh=22.*sin(p.y/310.+uSeed)+10.*sin(p.y/127.+2.+uSeed*2.)+24.*(fbm(vec2(q.y/420.,uSeed),3)-.5)+farBend(p.y,.5,hk);
  float d=p.x-sh+7.*(fbm(q/60.,3)-.5);
  float h,veg=0.,patchy=0.;
  if(d>=0.){
    float deep=.016*d+.055*pow(d,.72);
    float off=420.+180.*(fbm(q/520.,3)-.5);
    deep+=26.*smoothstep(off,off+280.,d);
    float bars=smoothstep(25.,70.,d)*(1.-smoothstep(230.,340.,d));
    deep-=1.5*bars*max(fbm(vec2(q.x/46.,q.y/170.),4)-.40,0.);
    h=-deep+(fine(q/16.,3,5)-.5)*.32*smoothstep(3.,28.,d);
    h+=(fbm(q/3.3,3)-.5)*.07*smoothstep(1.,12.,d);
    vec2 wp=q+40.*vec2(fbm(q/90.,3),fbm(q/90.+4.,3));
    float sg=fine(wp/34.,4,6);
    patchy=smoothstep(.535,.625,sg)*smoothstep(55.,120.,d)*(1.-smoothstep(390.,520.,d));
    h+=patchy*.3*fbm(q/2.2,3);
    if(uForm==1){
      // Two reef arms enclose a sand basin. The cut runs obliquely out to sea.
      float y=p.y, bend=cos((y-20.)/245.);
      float axis=116.+48.*bend+17.*sin(y/93.)+13.*(sg-.5)
                 -74.*smoothstep(120.,300.,y)+12.*sin(y/41.);
      float width=16.+9.*bend+19.*fbm(vec2(y/65.,uSeed+8.),3);
      float crest=exp(-pow((d-axis)/width,2.));
      float pass=1.-smoothstep(10.,43.,abs(y-26.-.32*(d-150.)+7.*sin(d/27.)));
      float ends=1.-smoothstep(250.,430.,abs(y+12.));
      float arms=crest*ends*(1.-pass);
      float basin=smoothstep(18.,62.,d)*(1.-smoothstep(axis-45.,axis-10.,d))*ends;
      h-=basin*1.35+pass*ends*1.1*smoothstep(40.,86.,d);
      float top=-.22+2.6*(sg-.5)+.53*(fbm(q/5.,3)-.5)
                +.48*sin(y/27.)-.6*exp(-pow((y+104.)/13.,2.));
      h=mix(h,top,arms);
      patchy=max(patchy,smoothstep(.12,.78,arms)*(.52+.45*sg));
    }
  } else {
    h=beachProf(d,p.y,1.7,15.,0.);
    h+=(fine(q/28.,3,5)-.5)*1.1*smoothstep(-12.,-40.,d);
    float eN=16.*(fbm(q/34.,3)-.5)+7.*(fbm(q/4.5,4)-.5);
    /* Where the plants begin wanders along the beach: tongues of scrub reaching down, and bays of open
       sand where the wind has blown the dune out. */
    float eW=30.*(fbm(vec2(q.y/230.,5.3),3)-.5)+38.*smoothstep(.60,.80,fbm(vec2(q.y/140.,9.1),3))-6.;
    float veM=smoothstep(-46.,-66.,d+eN+eW);
    veg=smoothstep(-16.,-72.,d+eN*.8+eW)*(1.-.9*beachPath(p.y,d,uSeed));
    float hv=smoothstep(.30,.95,veM);
    h+=hv*(1.1+1.5*fbm(q/23.,3));
    patchy=veg;
    h+=smoothstep(-400.,-1800.,d)*26.*fbm(q/300.,5);
    h+=smoothstep(-650.,-2700.,d)*420.*pow(fbm(q/1500.,4),1.5);
    h+=headHills(q,d,hk);
  }
  return vec4(h,0.,veg,patchy);
}

vec4 surf(vec2 p){
  vec2 q=p+uSeed*vec2(53.,29.);
  float hk; float sh=34.*sin(p.y/900.+uSeed)+16.*(fbm(vec2(q.y/300.,uSeed),3)-.5)+farBend(p.y,.55,hk);
  float d=p.x-sh;
  float h,veg=0.,litter=0.;
  float yw=q.y;
  float cuspPh=cuspPhase(yw),cuspA=cuspK(yw);
  if(d>=0.){
    float deep=.032*d+.075*pow(d,.67);
    float rip=smoothstep(.30,.56,fbm(vec2(yw/210.,3.1),3));
    float bx=88.+50.*(fbm(vec2(yw/270.,7.),3)-.5);
    deep-=1.15*rip*exp(-pow((d-bx)/34.,2.));
    deep-=.55*exp(-pow((d-235.)/70.,2.))*fbm(vec2(yw/320.,2.),2)*2.;
    deep+=4.5*smoothstep(350.,900.,d);
    h=-deep+(fbm(q/21.,4)-.5)*.3*smoothstep(4.,40.,d);
    h+=innerBar(q,d);
    h+=.11*cuspA*sin(cuspPh)*exp(-pow(d/11.,2.));
  } else {
    h=beachProf(d,yw,2.3,19.,.15);
    float dn=smoothstep(-52.,-110.,d+22.*(fbm(q/70.,3)-.5));
    h+=dn*(7.5*fbm(q/42.,5)+.8*fbm(q/6.,3));
    float eS=18.*(fbm(q/48.,3)-.5)+6.*(fbm(q/5.,4)-.5);
    float eW=30.*(fbm(vec2(q.y/230.,5.3),3)-.5)+38.*smoothstep(.60,.80,fbm(vec2(q.y/140.,9.1),3))-6.;
    veg=smoothstep(-30.,-118.,d+eS+eW)*(.55+.9*fbm(q/31.,3))*(1.-.9*beachPath(p.y,d,uSeed));
    litter=veg;
    float inland=smoothstep(-280.,-520.,d);
    /* Inland, woods and open heath in patches a kilometre or so across, not one even band of green. */
    veg=max(veg,inland*mix(.5,.97,smoothstep(.32,.62,fbm(q/1300.,3))));
    h+=inland*(3.+3.*fbm(q/38.,3));
    h+=smoothstep(-500.,-3000.,d)*90.*fbm(q/620.,5);
    h+=smoothstep(-900.,-3400.,d)*520.*pow(fbm(q/1700.,4),1.6);
    h+=headHills(q,d,hk);
  }
  float pa=smoothstep(.55,.72,fbm(vec2(q.x/3.1,q.y/38.),4))*.42*smoothstep(-70.,-30.,d);
  return vec4(h,0.,veg,max(pa,litter));
}

`+TERRAIN_ROCK+`
/* form 0: high cliffs with a narrow bench. form 1: low cliffs and a wide wave-cut platform.
   form 2: a low headland behind a broad reef of ridges, channels and outcrops. */
vec4 rockyRaw(vec2 p){
  vec2 q=p+uSeed*vec2(71.,13.);
  int form=uForm;
  float hk; float coast=170.*(fbm(vec2(q.y/640.,uSeed),4)-.5)*(form==2?.6:1.)+farBend(p.y,.7,hk);
  float cove=form==1?exp(-pow((p.y-60.)/72.,2.)):0.;
  /* The cliff line. Ridged noise alone gave it knife-edged salients every few tens of metres, which stood
     up from the sea as rows of pointed pinnacles (the author, 16 November: the cliffs "don't look great"). Mostly
     rounded now, with a little of the sharpness kept. */
  float d=p.x-coast+58.*(fbm(q/88.,4)-.5)+11.*(fbm(q/27.,4)-.5)+5.*(ridged(q/27.,4)-.45)+58.*cove;
  if(form==0) d+=20.*(fbm(q/46.,3)-.5)+8.*(ridged(q/46.,3)-.42);
  /* Tilted beds of rock: each has a long gentle back and a short steep front. */
  float ang=(form==2?.82:.34)+uSeed*.37; vec2 sv=vec2(cos(ang),sin(ang));
  float warp=16.*(fbm(q/70.,3)-.5)+3.5*(fbm(q/15.,3)-.5);
  /* Past the simulated stretch, the reef's ribs vary in spacing and strength, with stretches of plain
     reef between, and fade with distance; evenly repeated, they ran in a comb to the horizon. The
     simulated stretch keeps its reef exactly. */
  float yE=max(abs(p.y)-uHalf,0.), farR=smoothstep(0.,900.,yE);
  float ribK=form==2?mix(1.,smoothstep(.3,.62,fbm(q/600.+3.,3))*(1.-.6*smoothstep(1500.,4000.,yE)),farR):1.;
  if(form==2) warp+=26.*(fbm(q/420.,3)-.5)*farR;
  float bed=(dot(q,sv)+warp)/(form==2?19.:14.);
  float saw=fract(bed),scarp=saw<.78?saw/.78:(1.-saw)/.22;
  float bedK=smoothstep(.28,.66,fbm(q/65.,3))*ribK;
  float ledge=(scarp-.45)*2.1*bedK;
  /* Surge channels cut along the beds */
  vec2 cq=rot2(ang)*q+11.*vec2(fbm(q/48.,3),fbm(q/48.+5.,3));
  float chan=smoothstep(.70,.90,ridged(vec2(cq.x/34.,cq.y/170.),3))*ribK;
  float h,veg=0.,sand=0.;
  if(d>=0.){
    float Pw=(form==0?20.:form==1?62.:165.)*(.55+.9*fbm(q/190.,3));
    /* High cliffs: along about half the coast the bench is gone and the wall drops straight into water a few
       metres deep, so the waves reach it unbroken and burst up it (FS_SPRAY_STEP). With a bench all along,
       every wave broke on it 20 to 40 m out and only spent white water reached the wall: "the sea meets the
       cliffs in a clean line" (audit, tech log 78). */
    float plg=form==0?smoothstep(.44,.6,fbm(vec2(q.y/300.,uSeed+4.1),3)):0.;
    Pw*=1.-.85*plg;
    float pk=smoothstep(0.,Pw,d);
    float plat=mix(form==0?mix(.55,-2.2,plg):.25,form==0?-1.25-1.4*plg:-1.6,pk)+ledge*(1.-.7*plg)-chan*(1.2+2.4*pk);
    if(form==2){
      vec3 cut=max(reefBreaks(p,d,-46.,fbm(q/33.,3)),reefBreaks(p,d,174.,fbm(q/33.,3)));
      float burial=max(cut.y,cut.z);
      plat=mix(plat,mix(.25,-1.6,pk)+.32*(fbm(q/6.,3)-.5),burial);
      plat-=2.1*cut.x+2.4*cut.y;
    }
    float off=smoothstep(Pw*.82,Pw*1.1+26.,d);
    float past=max(d-Pw*.82,0.);
    h=mix(plat,-min(2.4+.20*past+.9*sqrt(past),32.),off);
    sand=smoothstep(.4,.8,cove)*smoothstep(52.,14.,d);
    h=mix(h,-(.055*d),sand);
  } else {
    float C=form==0?(26.+24.*fbm(q/230.,4)):form==1?(8.+15.*fbm(q/170.,4)):(3.5+7.*fbm(q/130.,4));
    float W=C*(.55+.75*fbm(q/40.,3))+2.;
    float prof=smoothstep(0.,W,-d);
    h=.55+ledge*(1.-prof)+C*pow(prof,.82);
    /* The top: gently rolling, as bedded rock weathers, rather than a crest of spikes. */
    h+=prof*prof*(2.6*fbm(q/43.,uNear>.5?5:3)+1.1*ridged(q/43.,uNear>.5?5:3));
    h+=smoothstep(-200.,-2200.,d)*96.*fbm(q/650.,5)+headHills(q,d,hk);
    /* The stream's bed: a gully across the cliff top, deepest in a notch at the lip, and a shallow chute
       down the face. Nothing grows in it. */
    float fk=0.;
    if(uFall.y>.5){
      /* Across the top, a shallow, uneven bed with banks that come and go, not a deep even V: it read as a
         gutter (the author, 23 November: "the river/stream looks terrible"). The notch at the lip stays. */
      /* A wide, shallow hollow (about 8 m to each side) with a narrow channel in its floor; only at the lip a
         deeper notch. It was one cut, 3 m wide and up to 4.6 m deep near the edge: a V-shaped slot. */
      float fz=p.y-fallZ(p.x)+1.6*(fbm(q/9.,3)-.5);
      float run=1.-smoothstep(150.,260.,-d);
      float fkW=exp(-fz*fz/128.)*run, fkN=exp(-fz*fz/6.4)*run;
      float notch=smoothstep(.5,1.,prof)*(1.-smoothstep(W,W+30.,-d));
      h-=fkW*(.4+1.4*prof)+fkN*(.45+.35*fbm(q/17.,3))+exp(-fz*fz/mix(14.,30.,prof))*run*2.2*notch;
      fk=max(fkN,fkW*.35);
    }
    float inl=smoothstep(W+5.,W+24.,-d+12.*(fbm(q/31.,3)-.5));
    veg=inl*(.42+.92*fbm(q/23.,4))*(1.-fk);
    /* Plants in patches right up to the cliff's edge, where it was bare rock for the first 5 to
       24 m (the author, 16 November: "the trees on the cliffs don't look great"): from the water the edge now has
       trees and cypresses along it, not a few pines standing back from it. */
    float rim=smoothstep(W-1.,W+5.,-d+4.*(fbm(q/17.,3)-.5))*smoothstep(.36,.6,fbm(q/13.,3));
    veg=max(veg,rim*.75*(1.-fk));
    h+=veg*(.3+.5*fbm(q/7.,3));
    float bs=smoothstep(.4,.8,cove)*smoothstep(-36.,-12.,d);
    if(bs>0.){ sand=bs; h=mix(h,1.5*(1.-exp(d/10.)),bs); }
  }
  /* Stacks, skerries and half-drowned reefs, long in the direction of the beds */
  const float OC=62.;
  vec2 ic=floor(q/OC),fc=q/OC-ic;
  vec2 wr=7.*(vec2(fbm(q/12.,2),fbm(q/12.+9.,2))-.5);
  mat2 mr=rot2(ang);
  float keepP=form==0?.60:form==1?.50:.26, reach=form==0?170.:form==1?125.:300.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
    vec2 g=vec2(x,y),jt=hash22(ic+g+3.),r=(g+jt-fc)*OC+wr;
    float cellD=d-r.x;
    if(jt.y<keepP) continue;
    float zoneK=smoothstep(-12.,3.,cellD)*(1.-smoothstep(reach-35.,reach,cellD));
    if(zoneK<=0.) continue;
    float kk=(jt.y-keepP)/(1.-keepP);
    float R=mix(7.,form==2?33.:25.,jt.x*jt.x);
    vec2 rr=mr*r*vec2(1.,1.+.9*jt.x);
    float rd=length(rr)/R;
    if(rd>=1.35) continue;
    rd+=(fbm(q/(R*.42)+jt*9.,3)-.5)*.75;
    if(rd>=1.) continue;
    float peak=form==0?mix(-1.,15.,kk*kk):form==1?mix(-1.,9.,kk*kk):mix(-1.4,6.5,kk*kk*kk);
    float bump=-6.5+(peak+6.5)*pow(1.-max(rd,0.)*max(rd,0.),.42)+ledge*.6;
    bump=min(bump,peak*(.62+.3*jt.x)+.4*ledge);
    bump=mix(-8.,bump,zoneK);
    /* The rock's foot slopes down to the seabed around it. It stopped at a fixed depth, so where the bed is
       deeper it ended in a step round its edge, whose shadow outlined every rock under water in a dark
       line (seen from above; the audit, tech log 78, item 9). */
    bump=mix(bump,min(bump,h-.3),smoothstep(.45,1.,rd)*(1.-smoothstep(-2.5,-1.,bump)));
    if(bump>h){ h=bump; sand=0.; }
  }
  /* Rock is broken into big blocks, then cut into dipping ledges by its beds, then given fine relief.
     The ledges come after the big blocks: cut first, the blocks' sharp corners poked out of every
     ledge as rows of little teeth along the cliff faces. */
  float rockK=1.-sand;
  vec2 rel=rockRelief(q);
  float vK=rockK*(1.-.8*veg);
  float hIn=h;
  float wall=smoothstep(.5,1.7,length(vec2(dFdx(hIn),dFdy(hIn)))/uTexel);
  h+=rel.x*smoothstep(.8,5.,hIn)*vK*mix(1.,.34,wall);
  if(h>1.5&&veg<.5){
    /* The ledges' height and how stepped a face is vary along the coast: every face stepped alike, every
       3.1 m, read as stacked plates up close. */
    /* The beds' thickness also varies with height, so they don't repeat like a stack of plates. */
    float tilt=dot(q,sv)*.055, wv=1.5*sin(h*.37+1.1)+.8*sin(h*1.09+2.3);
    float st=(form==2?1.9:3.1)*(.72+.62*fbm(q/140.,2));
    float xs=(h+tilt+wv)/st;
    float xt=(floor(xs)+smoothstep(0.,.55,fract(xs)))*st-tilt-wv;
    h=mix(h,xt,min(.72*(.5+1.*fbm(q/230.+4.,2)),.88)*smoothstep(1.5,3.5,h)*(1.-veg));
    if(form==0){ float wb=4.*sin(h*.11+.4); float xb=(h+tilt+wb)/11.5; float xu=(floor(xb)+smoothstep(0.,.62,fract(xb)))*11.5-tilt-wb; h=mix(h,xu,.5*smoothstep(4.,9.,h)*(1.-veg)); }
  }
  h+=rel.y*mix(.34,1.,smoothstep(1.,5.,hIn))*smoothstep(-3.2,.4,hIn)*vK*mix(1.,.12,wall);
  /* Pale sand collects in the low parts of the reef. */
  if(d>=0.) sand=max(sand,smoothstep(-1.4,-3.2,h)*smoothstep(.42,.58,fbm(q/34.,4)));
  return vec4(h,0.,veg,sand);
}
vec4 rocky(vec2 p){
  vec4 a=rockyRaw(p);
  float sl=length(vec2(dFdx(a.x),dFdy(a.x)))/uTexel;
  a.y=max(smoothstep(.34,.72,sl),a.x<3.2?1.:0.);
  a.y=max(a.y,(1.-a.z)*smoothstep(0.,.1,a.x));
  a.w*=1.-smoothstep(1.5,2.7,a.x);
  a.y*=1.-a.w;
  return a;
}
void main(){
  vec2 p=uMin+vUV*uSize;
  o = TERRAIN_KIND(p);
}`;
/* One program for each kind of coast (uType 0, 1, 2). As one shader that chose by uType, the D3D compiler
   took 27 s, most of the startup; apart, the three compile side by side in about 5 s. */
const FS_TERRAIN_KINDS=['tropical','surf','rocky'].map(f=>FS_TERRAIN.replace('TERRAIN_KIND',f));

const FS_TERRAIN_MIX=HEAD+NOISE+BEACH_PATH_GLSL+REEF_BREAKS+`
in vec2 vUV; layout(location=0) out vec4 o; uniform vec2 uMin,uSize; uniform float uSeed,uNear,uTexel,uHalf; uniform int uForm; uniform sampler2D tNoise;
/* uBoulderV: 1, Palm cove's reshaped boulders (the default since 8 November); 0, the old smooth domes
   (?boulders=1). */
uniform float uBoulderV;
/* A coast's waterfall, as in FS_TERRAIN above. */
uniform vec4 uFall;
/* A cascade (uFall.w 1) wanders from side to side all the way down, as streams do: straight, it read as a
   chute (the author, 23 November: "Waterfall is very straight"). The same line as fallZ in js/shaders/view.js. */
float fallZ(float x){ float dx=x-uFall.z; return uFall.x+5.*sin(dx*.05)*smoothstep(-20.,-80.,dx)+(uFall.w>.5?6.*sin(dx*.032+.7)+2.5*sin(dx*.097+2.1):0.); }
/* Noise from the baked texture: as good for shapes this size, and it keeps the shader small. Full
   noise functions get unrolled by the D3D compiler, and this shader took a minute to compile with them. */
float fa(vec2 p){ return textureLod(tNoise,p/4.,0.).r; }
float ra(vec2 p){ float b=textureLod(tNoise,p/6.,0.).b; return b*b; }
float bn(vec2 p){ return fa(p); }
/* The Alpine lake's mountains before erosion: a range of ridges two kilometres high, rising with the
   distance u from the shore. */
float mtnM(vec2 qm,float u){
  return smoothstep(120.,2600.,u)*(700.+1500.*ra(qm/1900.))*(.55+.6*fa(qm/800.))
    +smoothstep(300.,1800.,u)*240.*ra(qm/430.)+smoothstep(200.,1500.,u)*60.*ra(qm/120.);
}
/* Gullies down the fall line (after the "eroded terrain" noise of Clay John and Rune Skovbo Johansen):
   in each cell of a grid, waves running across the slope, so their troughs run straight down it; blended
   over the neighbouring cells, they wander and fork. Several sizes, each finer one turned by the slope of
   the ones before, so small gullies feed into bigger ones. Returns the height in m. */
vec3 eroCell(vec2 p,vec2 dir){
  vec2 ip=floor(p),fp=fract(p); vec3 va=vec3(0.); float wt=0.;
  for(int i=-2;i<=1;i++) for(int j=-2;j<=1;j++){
    vec2 o=vec2(i,j), pp=fp+o-hash22(ip-o)*.5;
    float w=exp(-dot(pp,pp)*2.); wt+=w;
    float mg=dot(pp,dir)*6.2832;
    va+=vec3(cos(mg),-sin(mg)*dir)*w;
  }
  return va/wt;
}
float erodeH(vec2 p,vec2 g){
  vec2 n=normalize(vec2(g.y,-g.x)+1e-6);
  vec3 acc=vec3(0.); float a=1.,f=1./340.;
  /* Three sizes, 340, 170 and 85 m: a finer one is under five points of the far map (16 m each) and came
     out as crumpled spikes. */
  for(int o=0;o<3;o++){
    vec3 e=eroCell(p*f,n*1.4+vec2(acc.z,-acc.y)*1.2);
    acc+=e*a*vec3(1.,1.,1.);
    a*=.45; f*=2.;
  }
  /* Gullies cut in more than the ridges between them stand out. */
  return (acc.x-.35)*55.;
}
`+BEACH_PROF+TERRAIN_ROCK+`
/* Granite boulders, rounded by weathering, on a jittered grid. Each is a squat ellipsoid standing on
   the ground beneath it; where boulders overlap the higher one wins, leaving crevices between them.
   dens (0 to 1) thins them out and makes them smaller. dens is known only at the point being baked,
   not at each boulder's centre, so a boulder sinks smoothly into the ground as dens falls past its
   own threshold; a hard cut-off sliced boulders in half with sheer walls. */
float boulders(vec2 q,float cell,float rMin,float rMax,float dens,float base,float seed){
  float h=-99.;
  vec2 ic=floor(q/cell),fc=q/cell-ic;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    vec2 g=vec2(i,j),r=hash22(ic+g+seed);
    float on=smoothstep(0.,.3,dens-r.y);
    if(on<=0.) continue;
    vec2 c=(g+.12+.76*hash22(ic+g+seed+17.)-fc)*cell;
    float rad=mix(rMin,rMax,pow(r.x,1.6))*(.7+.3*dens);
    vec2 e=rot2(r.x*6.28)*c*vec2(1.,1.+.6*fract(r.x*7.31));
    float k=fract(r.y*91.7);
    /* Reshaped (uBoulderV): seen close, perfect ellipses read as domes. Two and three bulges round the
       edge make each outline uneven. */
    if(uBoulderV>.5) rad*=1.+.16*sin(2.*atan(e.y,e.x)+k*6.28)+.08*sin(3.*atan(e.y,e.x)+r.x*40.);
    float dd=dot(e,e)/(rad*rad);
    if(dd<1.){
      float tall=rad*(.5+.4*fract(r.y*13.7))*(.75+.25*dens);
      float prof=sqrt(1.-dd);
      if(uBoulderV>.5){
        /* Weathered granite: flatter on top and fuller at the shoulders, with lumps; about a third split
           by a joint, a groove across the top. */
        prof=sqrt(1.-dd*dd)*(1.+.14*(fa(q/2.6+r*7.)-.5));
        vec2 n=rot2(k*6.28)*vec2(1.,0.);
        if(k<.35) prof*=1.-.3*exp(-pow(dot(e,n)/(.07*rad+.15),2.));
      }
      h=max(h,base+((tall+.8)*prof-.8)*on);
    }
  }
  return h;
}
/* Coasts that mix sand and rock. form 3: a crescent bay between headlands. form 4: a broken coast of
   points and pocket beaches. form 5: a palm-fringed cove with a rocky point.
   rk says how rocky each stretch is. Beyond the simulated part, the coast swings out and back
   by hundreds of metres, so the view ends in distant headlands rather than a straight line. */
vec4 mixedCoast(vec2 p){
  vec2 q=p+uSeed*vec2(71.,13.);
  float y=p.y,yE=max(abs(y)-uHalf,0.);
  float nA=fa(vec2(y/150.,uSeed+q.x/500.)),nB=fa(q/95.);
  float coast,rk;
  if(uForm==3){
    float t=y/300.,at=abs(t);
    coast=-175.*exp(-t*t)+70.*exp(-pow((at-1.25)/.38,2.))+22.*(fa(vec2(y/90.,uSeed))-.5);
    // A projecting nose, a narrow inlet and a shorter shoulder on the southern point.
    float nose=(y+394.)/24., inlet=(y+362.)/13., shoulder=(y+335.)/30.;
    coast+=13.*exp(-nose*nose)-18.*exp(-inlet*inlet)+7.*exp(-shoulder*shoulder);
    rk=smoothstep(.78,1.08,at+(nB-.5)*.55);
  } else if(uForm==4){
    coast=150.*(fa(vec2(y/240.,uSeed))-.5)+70.*(fa(vec2(y/70.,uSeed+3.))-.5);
    rk=smoothstep(.40,.50,nA+(nB-.5)*.25);
  } else if(uForm==5){
    float t=(y-70.)/250.;
    coast=-150.*exp(-t*t)+85.*exp(-pow((y+330.)/85.,2.))+16.*(fa(vec2(y/80.,uSeed))-.5);
    rk=max(smoothstep(.5,.85,exp(-pow((y+330.)/120.,2.))),smoothstep(.60,.68,nB)*.9);
  } else {
    /* form 6, an alpine lake: a gently wandering shore with rocky stretches. */
    coast=70.*(fa(vec2(y/380.,uSeed))-.5)+25.*(fa(vec2(y/110.,uSeed+3.))-.5);
    rk=smoothstep(.56,.68,nB)*.85;
  }
  coast+=smoothstep(0.,1200.,yE)*(1500.*(fa(vec2(y/3600.,uSeed))-.5)+320.*(fa(vec2(y/700.,uSeed+9.))-.5));
  /* ...and from about 3 km on it curves away inland (see farBend in FS_TERRAIN). Not the lake. */
  if(uForm!=6){ float a=max(yE-2600.-900.*fa(vec2(uSeed,y>0.?1.:2.)),0.); coast-=a*a/4500.; }
  rk=mix(rk,smoothstep(.44,.56,fa(vec2(y/420.,uSeed+5.))),smoothstep(0.,300.,yE));
  /* A ragged shoreline where the coast is rocky. Not at Palm cove: there it folded the beach into
     pointed ridges, and its boulders make the shoreline ragged instead. */
  float d=p.x-coast+rk*(uForm==5?.3:1.)*(46.*(fa(q/88.)-.5)+15.*(ra(q/27.)-.45)+6.*(fa(q/8.)-.5))+(1.-rk)*7.*(fa(q/60.)-.5);
  float ang=.5+uSeed*.37; vec2 sv=vec2(cos(ang),sin(ang));
  float warp=16.*(fa(q/70.)-.5)+3.5*(fa(q/15.)-.5);
  float bed=(dot(q,sv)+warp)/14.;
  float saw=fract(bed),scarp=saw<.78?saw/.78:(1.-saw)/.22;
  float ledge=(scarp-.45)*2.1*smoothstep(.28,.66,fa(q/65.));
  vec2 cq=rot2(ang)*q+11.*vec2(fa(q/48.),fa(q/48.+5.));
  float chan=smoothstep(.70,.90,ra(vec2(cq.x/34.,cq.y/170.)));
  float cuspPh=cuspPhase(y),cuspA=cuspK(y);
  float h,veg=0.;
  if(d>=0.){
    float deepB=uForm==5?.016*d+.055*pow(d,.72)+10.*smoothstep(300.,700.,d):.032*d+.075*pow(d,.67)+4.5*smoothstep(350.,900.,d);
    if(uForm!=5) deepB-=1.15*smoothstep(.30,.56,fa(vec2(y/210.,3.1)))*exp(-pow((d-88.-50.*(fa(vec2(y/270.,7.))-.5))/34.,2.));
    float hB=-deepB+(fa(q/21.)-.5)*.3*smoothstep(4.,40.,d)+.11*cuspA*sin(cuspPh)*exp(-pow(d/11.,2.));
    if(uForm==3||uForm==4) hB+=innerBar(q,d);
    float Pw=70.*(.55+.9*fa(q/190.)),pk=smoothstep(0.,Pw,d);
    float plat=mix(.25,-1.6,pk)+ledge-chan*(1.2+2.4*pk);
    if(uForm==3){
      vec3 cut=reefBreaks(p,d,-360.,fa(q/33.));
      plat=mix(plat,mix(.25,-1.6,pk)+.36*(fa(q/5.)-.5),max(cut.y,cut.z));
      plat-=1.4*cut.x+1.9*cut.y;
      float tip=(y+375.)/55., reach=exp(-tip*tip);
      float groove=(d-.19*(y+375.)-21.-5.*nB)/5.;
      plat+=reach*(.7*scarp-1.8*exp(-groove*groove))*smoothstep(0.,7.,d);
    }
    float hR=mix(plat,min(hB,-1.)-.5,smoothstep(Pw*.82,Pw*1.1+26.,d));
    rk*=1.-smoothstep(Pw*1.1,Pw*1.1+70.,d);
    /* Palm cove has no rock platform: its boulders stand straight on the sand of the seabed. */
    h=uForm==5?hB:mix(hB,hR,rk);
  } else {
    float hB=beachProf(d,y,2.2,17.,.13);
    hB+=smoothstep(-48.,-105.,d+22.*(fa(q/70.)-.5))*(uForm==5?2.5:6.5)*fa(q/42.);
    float eS=18.*(fa(q/48.)-.5)+6.*(fa(q/5.)-.5);
    float eW=30.*(fa(vec2(y/230.,uSeed+5.3))-.5)+38.*smoothstep(.60,.80,fa(vec2(y/140.,uSeed+9.1)))-6.;
    float vB=smoothstep(-22.,-95.,d+eS+eW)*(.55+.9*fa(q/31.))*(1.-.9*beachPath(y,d,uSeed));
    /* Rock shows only at the shore: a little way inland it all becomes the same hillside. */
    rk*=1.-.85*smoothstep(-110.,-260.,d);
    float C=(uForm==3?14.+26.*fa(q/170.):uForm==4?6.+18.*fa(q/170.):7.+12.*fa(q/170.));
    hB+=C*.9*smoothstep(-70.,-300.,d);
    float W=C*(.55+.75*fa(q/40.))+2.,prof=smoothstep(0.,W,-d);
    /* Palm cove's point is a low, rounded rise; its boulders, added below, give it its shape. */
    float hC=uForm==5?.55+C*.5*pow(prof,.8):.55+ledge*(1.-prof)+C*pow(prof,.82)+prof*prof*4.*ra(q/43.);
    if(uForm==3){
      float tip=(y+389.)/32., cleft=(y+359.+.18*d)/16.;
      float spur=(8.*exp(-tip*tip)-11.*exp(-cleft*cleft))*prof;
      hC+=spur*(1.-smoothstep(44.,116.,-d));
    }
    float vC=smoothstep(W+5.,W+24.,-d+12.*(fa(q/31.)-.5))*(.42+.92*fa(q/23.));
    /* At Palm cove only the main point rises; small rocky patches on the beach are boulders on flat sand. */
    h=mix(hB,hC,uForm==5?smoothstep(.85,1.,rk):rk); veg=mix(vB,vC,rk);
    h+=veg*(.3+.5*fa(q/7.));
    float inland=smoothstep(-260.,-520.,d);
    veg=max(veg,inland*mix(.5,.97,smoothstep(.32,.62,fa(q/1300.))));
    h+=inland*(3.+3.*fa(q/38.));
    h+=smoothstep(-500.,-3000.,d)*90.*fa(q/620.);
    h+=smoothstep(-900.,-3400.,d)*(uForm==5?420.:520.)*pow(fa(q/1700.),1.6);
  }
  if(uForm==6){
    /* An alpine lake in a glacial valley. The lake shelves steeply to tens of metres; its far shore is
       about 800 m away. On both sides a narrow gravel shore gives way to forested slopes, then to bare
       rock and snowy peaks two kilometres high. */
    float dFar=d-820.-260.*(fa(vec2(y/1400.,uSeed+2.))-.5)-60.*(fa(vec2(y/300.,uSeed+4.))-.5);
    float eS=18.*(fa(q/48.)-.5)+6.*(fa(q/5.)-.5);
    if(d>=0.&&dFar<0.){
      float u=min(d,-dFar);
      h=-(.06*u+1.1*pow(u,.62))+(fa(q/21.)-.5)*.4*smoothstep(4.,40.,u);
      veg=0.;
    } else {
      float u=d<0.?-d:dFar;
      vec2 qm=q+(d<0.?0.:3100.);
      h=1.4*(1.-exp(-u/10.))+smoothstep(0.,260.,u)*(25.+70.*fa(qm/180.))+mtnM(qm,u);
      /* Cut by gullies and couloirs down the fall line, with ribs between: smooth, the peaks rose as single
         cones with even slopes ("mountains & snow don't look natural", 18 November; 2 stars each time; the
         audit, tech log 78, item 5). Only on the steep mountainsides, not the forested foot. u grows away
         from the shore on either side, by one metre for each metre across. */
      float mE=smoothstep(200.,800.,u);
      if(mE>0.){
        float s=d<0.?-1.:1., E=20.;
        vec2 gr=vec2(mtnM(qm+vec2(E,0.),u+s*E)-mtnM(qm-vec2(E,0.),u-s*E),mtnM(qm+vec2(0.,E),u)-mtnM(qm-vec2(0.,E),u))/(2.*E);
        /* Mostly on the high rock: on the lower slopes they read as regular ripples, and the forest covers
           them there. Stronger in some places than others. */
        h+=mE*erodeH(qm,gr)*smoothstep(.1,.45,length(gr))*smoothstep(150.,650.,h)*(.45+.8*fa(qm/650.));
      }
      /* Forest from just above the shore to the treeline, which wanders with the slope's exposure. */
      veg=smoothstep(8.,40.,u+eS)*(.6+.8*fa(q/31.))*(1.-smoothstep(380.,620.,h+140.*(fa(qm/300.)-.5)));
    }
    rk*=1.-smoothstep(-60.,-160.,d);
  }
  float sand=1.-smoothstep(.25,.75,rk);
  /* Stacks and skerries: many off rocky stretches, a few breaking up the beaches. */
  const float OC=62.;
  vec2 ic=floor(q/OC),fc=q/OC-ic;
  vec2 wr=7.*(vec2(fa(q/12.),fa(q/12.+9.))-.5);
  mat2 mr=rot2(ang);
  float keepP=mix(.80,.46,rk),reach=mix(90.,190.,rk);
  if(uForm!=5) for(int iy=-1;iy<=1;iy++)for(int ix=-1;ix<=1;ix++){
    vec2 g=vec2(ix,iy),jt=hash22(ic+g+3.),r=(g+jt-fc)*OC+wr;
    float cellD=d-r.x;
    if(jt.y<keepP) continue;
    float zoneK=smoothstep(-12.,3.,cellD)*(1.-smoothstep(reach-35.,reach,cellD));
    if(zoneK<=0.) continue;
    float kk=(jt.y-keepP)/(1.-keepP);
    float R=mix(6.,24.,jt.x*jt.x);
    vec2 rr=mr*r*vec2(1.,1.+.9*jt.x);
    float rd=length(rr)/R;
    if(rd>=1.35) continue;
    rd+=(fa(q/(R*.42)+jt*9.)-.5)*.75;
    if(rd>=1.) continue;
    float peak=mix(-1.,mix(4.,12.,rk),kk*kk);
    float bump=-6.5+(peak+6.5)*pow(1.-max(rd,0.)*max(rd,0.),.42)+ledge*.6;
    bump=min(bump,peak*(.62+.3*jt.x)+.4*ledge);
    /* In the lake, islets are low rounded domes of rock smoothed by the glacier that dug the valley, not
       sea stacks: a sheer, flat-topped pillar there "looks exactly like the rocks in the ocean" (the author,
       23 November). */
    if(uForm==6){ float pk=mix(-1.,4.5,kk*kk); bump=-5.+(pk+5.)*pow(1.-max(rd,0.)*max(rd,0.),1.3); }
    bump=mix(-8.,bump,zoneK);
    /* Its foot slopes down to the bed around it, as in rockyRaw(): no step and dark outline. */
    bump=mix(bump,min(bump,h-.3),smoothstep(.45,1.,rd)*(1.-smoothstep(-2.5,-1.,bump)));
    if(bump>h){ h=bump; sand=0.; }
  }
  if(uForm==5){
    /* Palm cove's rocks are granite boulders, rounded by weathering and piled against one another:
       many on the point, and a few small groups along the beach and in the shallows. Before, its rock
       rose with distance from the shore, so every narrow rocky patch came out as a pointed ridge. */
    float bz=rk*(1.-smoothstep(-80.,-130.,d))*(1.-smoothstep(20.,60.,d));
    bz=max(bz,smoothstep(.70,.77,fa(q/38.+3.3))*smoothstep(-15.,0.,d)*(1.-smoothstep(90.,130.,d))*.75);
    float dens=smoothstep(.12,.8,bz);
    /* Boulders thin out toward the edge of the detailed height map, where the view blends into the
       coarse one; otherwise a boulder half way across that blend is cut off by a sheer wall. */
    if(uNear>.5){ vec2 ue=min(p-uMin,uMin+uSize-p)/uSize; dens*=smoothstep(.05,.11,min(ue.x,ue.y)); }
    /* The ground between boulders is sand; only the boulders are rock. */
    sand=1.;
    if(dens>0.){
      float g0=h,bh;
      /* Far away, where the height map is too coarse for single boulders, a pile is a low smooth rise. */
      /* Reshaped (uBoulderV): fewer small stones, which dotted the sand evenly. */
      if(uNear>.5) bh=max(boulders(q,11.,3.,8.5,dens*.7,g0,51.),boulders(q+3.7,5.2,1.2,3.2,dens*(uBoulderV>.5?.4:.56),g0,83.));
      else bh=g0+dens*2.4;
      if(bh>h){ float up=bh-g0; h=bh; sand*=uNear>.5?1.-smoothstep(.05,.3,up):1.-.55*smoothstep(.1,.7,dens); veg*=1.-smoothstep(.3,1.2,up); }
    }
  }
  /* A cascade (the Alpine lake's): its stream bed cut into the slope as a stair of rock steps, each about
     8 m high, with a short run between, so the water drops, pools and drops again on its way to the lake.
     The steps follow the slope's contours. Below 8 m the bed is under the lake's level, a narrow inlet. */
  if(uFall.y>.5&&d<0.){
    float fz=p.y-fallZ(p.x), u=-d;
    float fk=exp(-fz*fz/mix(14.,40.,smoothstep(0.,120.,u)))*(1.-smoothstep(150.,230.,u))*smoothstep(1.,6.,u);
    /* Plants thin out toward the water, so the cascade isn't hidden in the forest, but grow down to its
       banks: cleared 9 m each side, the banks were a wide strip of bare pale rock, like a ditch. */
    float vk=exp(-fz*fz/30.)*(1.-smoothstep(150.,230.,u));
    veg*=1.-.85*vk;
    if(fk>.002){
      /* The steps are uneven, from about 2 to 14 m: laid out every 8 m in a height that is stretched and
         squeezed as it rises (the stretch never folds back, so the bed still only goes down). An even
         8 m stair read as built. */
      const float ST=8.;
      float hw=h+2.2*sin(h*.17)+.9*sin(h*.43+2.);
      float hs=h+((floor(hw/ST)+pow(fract(hw/ST),10.))*ST-hw);
      /* Boulders in the bed and along its banks, a metre or two across: smooth, the cut read as a ditch. */
      float bo=1.3*(fa(q/2.6+7.1)-.5)+.7*(fa(q/1.1+3.3)-.5);
      h=mix(h,hs-1.6,fk)+bo*smoothstep(.05,.5,fk); sand*=1.-fk;
    }
  }
  float rockK=1.-sand;
  vec2 rel=rockRelief(q);
  /* Blocky relief on worn granite boulders made spiky pinnacles: keep only a little. */
  if(uForm==5) rel*=vec2(.12,.3);
  float vK=rockK*(1.-.8*veg),hIn=h;
  float wall=smoothstep(.5,1.7,length(vec2(dFdx(hIn),dFdy(hIn)))/uTexel);
  /* Ledges and jointed blocks belong to sea cliffs. On the lake's mountains the ledges made whole faces
     stripy, and on ridges seen edge-on every 30 m block stood up as a tooth, so above the shore rocks
     both fade out. */
  float ledgeK=uForm==6?(1.-smoothstep(15.,40.,h))*(d>=0.?.25:1.):1.;
  /* Big blocks before the ledges, as in rockyRaw(), so their corners don't poke out as teeth. */
  h+=rel.x*smoothstep(.8,5.,hIn)*vK*mix(1.,.34,wall)*ledgeK;
  if(h>1.5&&veg<.5&&uForm!=5&&ledgeK>0.){
    float tilt=dot(q,sv)*.055,xs=(h+tilt)/3.1;
    float xt=(floor(xs)+smoothstep(0.,.55,fract(xs)))*3.1-tilt;
    h=mix(h,xt,.72*smoothstep(1.5,3.5,h)*(1.-veg)*rockK*ledgeK);
  }
  h+=rel.y*mix(.34,1.,smoothstep(1.,5.,hIn))*smoothstep(-3.2,.4,hIn)*vK*mix(1.,.12,wall);
  if(d>=0.) sand=max(sand,smoothstep(-1.4,-3.2,h)*smoothstep(.42,.58,fa(q/34.)));
  /* Around the alpine lake only the narrow shore is gravel. Above it, ground with neither trees nor a
     steep slope was left marked as sand, and every gentle hump on the bare mountains showed as a pale
     beach-coloured spot ("mountains & snow don't look natural", 18 November). It is rock and scree. */
  if(uForm==6) sand*=1.-smoothstep(4.,12.,h);
  return vec4(h,0.,veg,sand);
}
void main(){
  vec2 p=uMin+vUV*uSize;
  vec4 a=mixedCoast(p);
  float sl=length(vec2(dFdx(a.x),dFdy(a.x)))/uTexel;
  a.y=max(smoothstep(.34,.72,sl),a.x<3.2?1.:0.);
  a.y=max(a.y,(1.-a.z)*smoothstep(0.,.1,a.x));
  /* Sand lies on slopes up to about 35 degrees (a dune's lee), so only steeper ground shows rock: from .5
     the steep side of a sand mound on Broken coast showed its rock through, as a dark smudge. */
  a.w*=1.-smoothstep(.72,1.,sl)*smoothstep(.2,1.,a.x);
  a.y*=1.-a.w;
  o=a;
}`;

/* ------ Baked sun visibility and ambient occlusion for one lighting setup ------ */
const FS_LIT=HEAD+`
in vec2 vUV; out vec4 o; uniform sampler2D tT; uniform vec3 uSun; uniform vec2 uSize; uniform float uMaxH;
void main(){
  vec4 t0=textureLod(tT,vUV,0.); float h0=max(t0.r,0.);
  float sh=1.;
  vec2 dir=uSun.xz/max(length(uSun.xz),1e-3);
  float tanE=uSun.y/max(length(uSun.xz),1e-3);
  float maxDist=(uMaxH-h0)/max(tanE,.03); maxDist=min(maxDist,max(uSize.x,uSize.y)*.5);
  float s=max(uSize.x,uSize.y)/float(textureSize(tT,0).x); s=max(s,.15);
  float dist=max(s*1.6,4.2);
  for(int i=0;i<30;i++){
    vec2 q=vUV+dir*dist/uSize;
    if(dist>maxDist) break;
    float hh=textureLod(tT,q,dist<s*14.?1.5:.5).r;
    float rayH=h0+dist*tanE+s*1.5;
    float pen=(hh-rayH)/(dist*.12+.5);
    sh=min(sh,clamp(1.-pen,0.,1.));
    if(sh<=0.) break;
    dist*=1.17;
  }
  float ao=1.;
  float l1=textureLod(tT,vUV,2.5).r, l2=textureLod(tT,vUV,4.5).r, l3=textureLod(tT,vUV,6.).r;
  float px=max(uSize.x,uSize.y)/float(textureSize(tT,0).x);
  ao-=clamp((l1-t0.r)/(px*7.),0.,1.)*.30;
  ao-=clamp((l2-t0.r)/(px*28.),0.,1.)*.22;
  ao-=clamp((l3-t0.r)/(px*80.),0.,1.)*.16;
  /* Shade in hollows: in eight directions, how far the ground within about 10 m rises above this point's
     own slope (above the horizontal only: below it is ground in the sky light anyway). A gully in a
     cliff, the foot of a wall, a crack between boulders take less of the sky. The terms above, from the
     map's blurred heights, barely changed across a cliff: its gullies were lit as its open faces (the
     audit, TECHLOG 78: "lit evenly from top to bottom"). */
  vec2 tx=1./vec2(textureSize(tT,0));
  vec2 g=vec2(textureLod(tT,vUV+vec2(tx.x,0.),0.).r-textureLod(tT,vUV-vec2(tx.x,0.),0.).r,textureLod(tT,vUV+vec2(0.,tx.y),0.).r-textureLod(tT,vUV-vec2(0.,tx.y),0.).r)/(2.*px);
  float occ=0.;
  for(int i=0;i<8;i++){
    float a=float(i)*.7853982+.3927; vec2 d=vec2(cos(a),sin(a));
    float hor=0.;
    for(int j=1;j<=5;j++){ float r=float(j*j+1); hor=max(hor,(textureLod(tT,vUV+d*r*tx,0.).r-t0.r)/(r*px)); }
    float tg=max(dot(g,d),0.);
    occ+=max(hor/sqrt(1.+hor*hor)-tg/sqrt(1.+tg*tg),0.);
  }
  ao*=1.-clamp(occ/8.*1.3,0.,.75);
  o=vec4(sh,clamp(ao,0.,1.),0.,1.);
}`;

/* ------ Readback helper ------ */
const FS_GRID=HEAD+`in vec2 vUV; out vec4 o; uniform sampler2D tT; void main(){ o=textureLod(tT,vUV,2.); }`;
