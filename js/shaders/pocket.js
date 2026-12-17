'use strict';
const FS_TERRAIN_POCKET=HEAD+`
in vec2 vUV;out vec4 o;uniform vec2 uMin,uSize;uniform float uTexel;uniform sampler2D tNoise;
float noiseM(vec2 p){return textureLod(tNoise,p/4.,0.).r-.5;}
float gauss(float x){return exp(-x*x);}
void main(){
  vec2 p=uMin+vUV*uSize;
  float n=noiseM(p/32.),fine=noiseM(p/6.);
  float south=gauss((p.y+76.)/34.),north=gauss((p.y-131.)/42.);
  float cove=gauss((p.y-18.)/66.);
  float beyond=smoothstep(180.,1000.,abs(p.y));
  float coast=5.+80.*south+38.*north-54.*cove+7.*sin(p.y/47.)
             +beyond*(135.*noiseM(vec2(p.y/410.,.7))+65.*sin(p.y/330.));
  float sand=smoothstep(.25,.72,cove)*(1.-south)*(1.-north);
  float d=coast-p.x+(1.-sand)*(12.*n+4.*fine+4.*sin(p.y/8.1));
  float inland=max(d,0.);
  float beach=mix(d*.072,2.2+inland*.035,smoothstep(19.,46.,d))+.25*n;
  float lip=9.+14.*south+3.4*sin(p.y*.19)+5.*noiseM(p/19.);
  float lava=mix(-5.3,-.35,smoothstep(-24.,-2.,d))
            +lip*smoothstep(-2.,6.5+4.*n,d)+.09*inland;
  float h=mix(lava,beach,sand);
  // Coastal scarps die into a broad upland; the pocket does not run uphill as a trench.
  float upland=12.+.045*inland+17.*noiseM(p/112.)+7.*noiseM(p/48.);
  h=mix(h,upland,smoothstep(37.,132.,inland));
  // A distant ridge slopes into the sea beyond the cove.
  h+=smoothstep(165.,1400.,inland)*(83.+67.*noiseM(p/380.));
  h-=smoothstep(800.,3300.,p.x)*100.;
  // A leaning, many-sided basalt remnant. The rock meets the seabed beneath the waves.
  vec2 q=p-vec2(105.,-20.);
  float r=max(abs(q.x+.18*q.y)/12.,max(abs(q.y-.23*q.x)/17.,abs(q.x+.74*q.y)/15.));
  r+=.085*n+.035*fine;
  float notch=4.7*gauss((q.x+.51*q.y-1.)/2.4);
  float stack=mix(-7.,19.+.28*q.x-.17*q.y+4.*n-notch,1.-smoothstep(.54,1.28,r));
  if(stack>h){h=stack;sand=0.;}
  // Irregular toes of two earlier flows are exposed around the western point.
  vec2 e=p-vec2(79.,-66.);
  float toe=length(vec2((e.x+.37*e.y)/34.,(e.y-.2*e.x)/13.))+.2*n;
  float ledge=mix(-6.,3.3+2.*n+.5*fine,1.-smoothstep(.38,1.14,toe));
  if(ledge>h){h=ledge;sand=0.;}
  float slope=length(vec2(dFdx(h),dFdy(h)))/uTexel;
  float green=smoothstep(8.,26.,inland)*smoothstep(1.,8.,h)*(1.-smoothstep(.32,.84,slope))*(.65+.52*n);
  float beachMask=sand*(1.-smoothstep(26.,54.,inland))*(1.-smoothstep(.5,.94,slope));
  o=vec4(h,(1.-beachMask)*(1.-.8*green),green,beachMask);
}`;