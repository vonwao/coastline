'use strict';
// Åland reference: polished bedrock, joint-bounded blocks and gravel caught behind rock lips.
// Heights and substrate weights are baked into the same terrain used by water, trees and flight.
const FS_TERRAIN_ISLANDS=HEAD+`
in vec2 vUV; out vec4 o;
uniform vec2 uMin,uSize; uniform float uTexel; uniform sampler2D tNoise;
float grain(vec2 p){return textureLod(tNoise,p/4.,0.).r-.5;}
vec2 axes(vec2 p,vec2 centre,vec2 direction){
  vec2 d=p-centre;
  return vec2(dot(d,direction),dot(d,vec2(-direction.y,direction.x)));
}
// A swept, smoothly abraded back. The toe continues underwater.
float whaleback(vec2 p,vec2 size,float height){
  vec2 q=p/size;
  q.y+=.19*q.x*q.x+.11*q.x;
  float r=dot(q,q);
  return -5.+(height+5.)*pow(max(0.,1.-r),1.35)*(1.-.26*q.x);
}
// A slab bounded by three fracture directions, with a dipping upper surface.
// The corners are rounded and the top falls away towards its edges: ice rounds the shoulders of a block
// (review of the flight, 16 December: square slabs with sheer sides read as loaves and bricks).
float slab(vec2 p,vec2 size,float height,float dip,float bevel){
  vec2 q=p/size;
  vec3 e=abs(vec3(q.y+.15*q.x,q.x-.16*q.y,(.65*q.x+.76*q.y)*.91));
  e*=e;e*=e*e;
  float edge=pow(e.x+e.y+e.z,1./6.);
  float top=height+dip*p.y-.028*p.x-.3*height*edge*edge;
  bevel=max(bevel,.3);
  return mix(-6.,top,1.-smoothstep(1.-bevel,1.+.6*bevel,edge));
}
// A skerry or a loose block: one rock worn smooth all over by ice, in place of a slab's straight sides
// (review of 20 December: the outer rocks still read as rounded rectangles). Its outline wanders in bays
// and points a third to half its width across, one end blunter than the other; its back is low and flat
// (hump near 0) or a dome (near 1), with low swells; crack is the depth of a joint cut across it (0: none),
// deeper than the rock is high to split it in two. Each rock takes its own noise, and the joint its own
// direction, from its size and height.
float skerry(vec2 p,vec2 size,float height,float dip,float hump,float crack){
  float L=min(size.x,size.y);
  vec2 s=vec2(size.x*3.71+height*9.3,size.y*5.17+dip*61.);
  vec2 w=p+L*vec2(.9*grain(p/(.6*L)+s)+.14*grain(p/(.25*L)+s.yx),
                  .9*grain(p/(.6*L)+s+23.)+.14*grain(p/(.25*L)+s.yx+11.));
  vec2 q=w/size;
  q.x*=q.x>0.?1.18:.9;
  q.y+=.12*q.x*q.x*sign(fract(s.x*.37)-.5);
  float n=2.2+.9*fract(s.y*.53);
  float e=pow(pow(abs(q.x),n)+pow(abs(q.y),n),1./n);
  float profile=mix(1.-smoothstep(.5,1.06,e),pow(max(0.,1.-e*e),.85),hump);
  float top=height+dip*p.y-.02*p.x+.2*height*grain(p/(.7*L)+s.yx+5.);
  float h=mix(-5.,top,profile);
  if(crack>0.){
    float a=6.2832*fract(s.x*.137+s.y*.071);
    float d=dot(w,vec2(cos(a),sin(a)))-.25*L*(fract(s.y*.31)-.5)+1.4*grain(p/7.+s);
    h-=crack*(1.-smoothstep(.2,1.8+.1*L,abs(d)))*smoothstep(-4.,0.,h);
  }
  return h;
}
vec2 headAxes(vec2 p){return axes(p,vec2(-66.,45.),vec2(.93,-.37));}
float pocket(vec2 q,vec2 radius){vec2 v=q/radius;return exp(-dot(v,v));}
float bedrock(vec2 p){
  float large=grain(p/27.),small=grain(p/6.);
  vec2 w=p+vec2(3.4*large+1.4*small,4.*grain((p+37.)/34.));
  vec2 q=headAxes(w);
  float h=-6.8+1.8*grain(p/105.);
  // Main island: a long glacial spine on the weather side, a broken wall to the east,
  // and a hollow running between them. There is no central notch repeated on other islands.
  float spine=whaleback(q.yx-vec2(3.,-12.),vec2(91.,39.),18.7);
  // A transverse fault offsets the two halves of the sea-facing wall.
  float split=smoothstep(-2.2,1.4,q.y+.31*q.x-12.+large);
  vec2 wallP=q-vec2(11.5+4.5*split,4.);
  float wall=slab(wallP,vec2(25.,52.),11.4+1.2*split,.036,.16);
  float head=max(spine,wall);
  head-=4.8*pocket(q-vec2(9.,9.),vec2(13.,30.));
  head-=2.2*pocket(q-vec2(24.,-19.),vec2(21.,6.));
  h=max(h,head);
  h=max(h,skerry(q-vec2(32.,-14.),vec2(9.,18.),5.4,-.07,.75,0.));
  h=max(h,skerry(axes(q,vec2(36.,21.),vec2(.47,.883)),vec2(16.,7.2),4.,.11,.45,5.));
  h=max(h,skerry(axes(q,vec2(41.,-7.),vec2(.87,.493)),vec2(6.6,5.5),3.0,-.13,.85,0.));
  // Loose plucked blocks and a stranded rib cut into the middle-distance silhouette.
  h=max(h,skerry(axes(w,vec2(-16.,19.),vec2(.62,.78)),vec2(8.,4.7),3.1,-.13,.7,0.));
  h=max(h,skerry(axes(w,vec2(-12.,33.),vec2(.91,-.42)),vec2(5.7,3.8),2.35,.10,.3,0.));
  h=max(h,whaleback(axes(w,vec2(-9.,48.),vec2(.32,.95)),vec2(10.,4.8),1.1));
  h=max(h,whaleback(axes(w,vec2(-97.,-13.),vec2(.51,.86)),vec2(51.,25.),7.8));
  // The low outer reef: a long domed back, a low table split by a joint, a humped block off its end, and
  // two rocks barely awash.
  vec2 a=axes(w,vec2(60.,-42.),vec2(.77,-.64));
  h=max(h,skerry(a-vec2(8.,0.),vec2(55.,26.),5.,.02,.8,0.));
  h=max(h,skerry(a-vec2(42.,-9.),vec2(21.,11.),2.,-.037,.2,3.2));
  h=max(h,skerry(a-vec2(60.,11.),vec2(9.,6.5),1.8,.051,.9,0.));
  h=max(h,skerry(a-vec2(-30.,24.),vec2(5.,3.2),.6,0.,.5,0.));
  h=max(h,skerry(a-vec2(18.,-27.),vec2(3.8,2.6),.4,0.,.6,0.));
  // Further up the passage, a table reef split by a joint, a humped skerry, and a hooked spit sheltering a bay.
  h=max(h,skerry(axes(w,vec2(126.,84.),vec2(.94,.34)),vec2(35.,17.),3.4,.06,.35,5.));
  h=max(h,skerry(axes(w,vec2(148.,98.),vec2(.67,.74)),vec2(25.,13.),2.4,0.,.75,0.));
  vec2 b=axes(w,vec2(28.,180.),vec2(.82,.57));
  h=max(h,whaleback(b,vec2(76.,37.),11.2));
  h=max(h,skerry(b-vec2(25.,-22.),vec2(47.,12.),3.8,.041,.3,0.));
  h=max(h,skerry(b-vec2(52.,-38.),vec2(15.,13.),2.6,-.045,.85,4.));
  // The skyline alternates long, shallow sills with separate bluffs and saddles.
  h=max(h,whaleback(axes(w,vec2(-191.,-249.),vec2(.82,.57)),vec2(129.,47.),13.));
  h=max(h,slab(axes(w,vec2(-272.,-190.),vec2(.81,-.59)),vec2(69.,37.),8.3,.04,.38));
  h=max(h,slab(axes(w,vec2(263.,498.),vec2(.98,.20)),vec2(152.,66.),16.,.063,.40));
  h=max(h,whaleback(axes(w,vec2(-281.,713.),vec2(.96,-.28)),vec2(318.,128.),28.));
  h=max(h,whaleback(axes(w,vec2(-631.,-116.),vec2(.75,.66)),vec2(260.,93.),23.));
  h=max(h,slab(axes(w,vec2(-1218.,273.),vec2(.97,-.24)),vec2(432.,173.),32.,-.04,.46));
  h=max(h,whaleback(axes(w,vec2(43.,1607.),vec2(.98,.20)),vec2(440.,148.),31.));
  float distant=smoothstep(240.,550.,length(p));
  if(distant>0. && h>-4.){
    // Long troughs separate distant spines. These also let the horizon fall to sea level between lobes.
    float swale=sin(dot(w,vec2(.012,.018))+1.7*sin(w.x*.008));
    float relief=5.4*grain(p/79.)+3.7*grain(p/32.)-11.*smoothstep(.33,.96,swale);
    h+=distant*relief*smoothstep(-4.,5.,h);
  }
  // Short, inclined fracture faces cross the main wall. They end before the polished spine.
  float face=pocket(q-vec2(26.,0.),vec2(22.,39.));
  h-=face*(1.5*(1.-smoothstep(.45,2.5,abs(q.y+.31*q.x-12.+large)))
             +.9*(1.-smoothstep(.3,1.8,abs(q.y-.53*q.x+9.))));
  // Plucking leaves rougher relief on the broken wall, while the broad backs stay smooth.
  float fractured=face*smoothstep(14.,27.,q.x);
  float blockEdge=abs(fract((q.y+.27*q.x+2.8*large)/12.7+.5)-.5)*12.7;
  h-=fractured*(1.-smoothstep(.35,2.2,blockEdge))*(1.1+1.9*small);
  return h+smoothstep(-3.,2.,h)*(2.1*large+(.5+1.1*fractured)*small);
}
void main(){
  vec2 p=uMin+vUV*uSize,q=headAxes(p);
  float h=bedrock(p),slope=length(vec2(dFdx(h),dFdy(h)))/uTexel;
  // Fine material collects in two lee hollows on the main island and in larger inland basins.
  // Small outer reefs have no sediment catchment above the wash line.
  float basin=max(pocket(q-vec2(9.,9.),vec2(18.,33.)),.87*pocket(q-vec2(20.,-19.),vec2(18.,9.)));
  basin=max(basin,pocket(p-vec2(31.,184.),vec2(24.,19.)));
  basin=max(basin,pocket(p-vec2(-179.,-238.),vec2(49.,25.)));
  basin=max(basin,pocket(p-vec2(-264.,735.),vec2(101.,58.)));
  basin=max(basin,pocket(p-vec2(-610.,-89.),vec2(76.,44.)));
  if(length(p)>300.) basin=max(basin,.88*smoothstep(.01,.86,sin(dot(p,vec2(.012,.018))+1.7*sin(p.x*.008))));
  float relief=0.;
  if(basin>.09 && h>1.){
    // The prevailing exposure is from the west. Require higher rock within a short upwind fetch.
    relief=max(bedrock(p+vec2(-14.,4.)),bedrock(p+vec2(-25.,7.)))-h;
    if(length(p)>300.) relief=max(relief,bedrock(p+vec2(-54.,15.))-h);
  }
  float soil=smoothstep(.14,.79,basin+.13*grain(p/8.))*smoothstep(.48,2.4,relief)
            *(1.-smoothstep(.36,.67,slope))*smoothstep(1.2,3.2,h);
  float cover=smoothstep(.51,.91,soil)*smoothstep(1.8,3.7,relief);
  // Above the reach of waves and ice, real skerries are not bare: heath, juniper and pine take every
  // hollow and crack, and islands a few hundred metres long are wooded, with bare rock on the knobs and
  // round the shore. (Review of the flight, 16 December: soil only in the two lee pockets left every
  // island a bare beige dome with one planted bed on top.) Rock within 9 m all round must be clear of the
  // wash; low reefs and skerries stay bare; soil gathers where the ground is lower than its ring
  // (a hollow), and the larger islands carry more.
  float ring=1e3,around=0.;
  for(int i=0;i<6;i++){
    float a=float(i)*1.0472,r=bedrock(p+9.*vec2(cos(a),sin(a)));
    ring=min(ring,r);around+=r/6.;
  }
  float clump=.6*grain(p/31.)+.4*grain(p/9.);
  float hollow=.6*(around-h)+2.5*clump+2.2*smoothstep(6.,14.,h);
  float wild=smoothstep(1.6,4.5,ring)*smoothstep(4.5,8.,h)*(1.-smoothstep(.42,.75,slope))*smoothstep(-1.2,.6,hollow);
  // Islands beyond the flight are seen only as skylines: wooded from a few metres above the water, closed
  // woods over all but the steepest rock (20 December: the cover thinned on lower ground and the woods
  // stopped short of the shore, leaving the far islands pale).
  float far=smoothstep(230.,420.,length(p));
  float farWood=far*smoothstep(1.5,4.,h)*smoothstep(.3,2.,ring)*(1.-smoothstep(.7,1.1,slope));
  wild=max(wild,farWood);
  soil=max(soil,wild);
  cover=max(cover,smoothstep(.35,.9,wild)*(.5+.5*smoothstep(8.,20.,h)));
  cover=max(cover,smoothstep(.2,.7,farWood));
  float sand=.58*(1.-smoothstep(-4.,-.25,h))*smoothstep(-.32,.34,grain(p/43.));
  // Soil lies thin on the rock: the old raise of .38 m stood each bed up like a planter.
  o=vec4(h+.1*soil,1.-max(soil,sand),cover,sand);
}`;