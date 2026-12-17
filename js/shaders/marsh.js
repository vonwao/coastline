'use strict';
const FS_TERRAIN_MARSH=HEAD+`
in vec2 vUV; out vec4 o; uniform vec2 uMin,uSize;uniform sampler2D tNoise;
float mottling(vec2 p){return textureLod(tNoise,p/4.,0.).r-.5;}
float trunk(float x){return 8.+13.*sin(x/36.)+6.*sin(x/14.+.2);}
void main(){
  vec2 p=uMin+vUV*uSize;
  float x=p.x,z=p.y,n=mottling(p/23.),s=mottling(p/6.);
  float width=10.+5.*smoothstep(-95.,70.,x)+1.5*sin(x/22.);
  width*=mix(.18,1.,smoothstep(-135.,-60.,x));
  float mainD=(abs(z-trunk(x))+1.45*max(-137.-x,0.))/width;
  // Two tributaries peel away from the main channel and close in the upper marsh.
  float north=trunk(17.)+.62*(17.-x)+4.*sin((17.-x)/12.);
  float south=trunk(-12.)-.50*(-12.-x)-3.*sin((-12.-x)/10.);
  float taper=mix(.22,1.,smoothstep(-105.,-57.,x));
  float dN=(abs(z-north)+max(x-17.,0.)*1.6+max(-105.-x,0.)*2.)/((5.+2.*smoothstep(-100.,16.,x))*taper);
  float dS=(abs(z-south)+max(x+12.,0.)*1.8+max(-106.-x,0.)*2.)/((3.8+2.*smoothstep(-100.,-12.,x))*taper);
  float bank=.81+.30*n+.12*s+.14*sin(x/48.+z/34.);
  // A low mud bench on the inside bend floods before the grassy platform.
  bank-=.57*exp(-dot((p-vec2(-16.,25.))/vec2(35.,23.),(p-vec2(-16.,25.))/vec2(35.,23.)));
  float head=1.-smoothstep(-138.,-88.,x);
  float h=mix(-1.74+.18*n+.94*head,bank,smoothstep(.30,1.36,mainD));
  h=min(h,mix(-1.20+.12*n,bank,smoothstep(.19,1.38,dN)));
  h=min(h,mix(-1.04+.11*n,bank,smoothstep(.18,1.40,dS)));
  float sea=smoothstep(47.,101.,x+9.*sin(z/34.)+6.*n);
  h=mix(h,-2.7-.007*max(0.,x-97.),sea);
  h+=smoothstep(95.,470.,-x)*(.8+3.*mottling(p/85.))+smoothstep(380.,1800.,-x)*(28.+24.*mottling(p/320.));
  float grass=smoothstep(.41,.87,h+.16*n+.13*s)*(1.-sea);
  o=vec4(h,0.,grass,1.-grass);
}`;