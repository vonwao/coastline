'use strict';
/* A river mouth on a sandy coastal plain (form 12, TECHLOG 90). x runs out to sea, z along the shore. The river
   meanders across the plain into a long, shallow lagoon behind a sand barrier, turns north along the back of
   the barrier, where the drift along the shore has pushed its outlet, cuts out obliquely past the tip of the
   southern spit, and runs out across a fan of shoals (the ebb delta) on which the swell breaks either side of
   the channel. The water solver is given the river's flow at the landward edge (river in LOCATIONS;
   riverShare in js/shaders/sim.js), where the channel crosses at z = riverZ(xMin), -122 m. */
const FS_TERRAIN_RIVER=HEAD+`
in vec2 vUV; out vec4 o; uniform vec2 uMin,uSize; uniform sampler2D tNoise;
float grain(vec2 p){return textureLod(tNoise,p/4.,0.).r-.5;}
// Smooth noise for the large shapes of tall ground: the noise texture is read bilinearly, so its slope jumps at
// every texel, and stretched over hundreds of metres that drew straight-edged facets of light and shade in a
// low sun. Value noise with a quintic blend has a smooth slope. Roughly -.5 to .5.
float hash2(vec2 q){vec3 p3=fract(vec3(q.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash2(i),hash2(i+vec2(1,0)),u.x),mix(hash2(i+vec2(0,1)),hash2(i+vec2(1,1)),u.x),u.y);}
float smoothN(vec2 p){return .55*vnoise(p)+.3*vnoise(p*2.03+5.2)+.15*vnoise(p*4.1+1.7)-.5;}
// Upstream, the channel's centre line as z for each x: meanders on the plain that grow far inland, where the
// river wanders a kilometre either way.
float riverZ(float x){
  return -95.+58.*sin(x/120.+.6)+24.*sin(x/53.+2.)
         +smoothstep(-500.,-1800.,x)*(220.*sin(x/1100.+.4)+90.*sin(x/310.));
}
// From the landward edge of the solved region to the sea, the channel is a smooth line through these points
// (Catmull-Rom), since there it runs along the coast as much as across it.
const int NP=17;
const vec2 PTS[NP]=vec2[NP](vec2(-400.,-117.),vec2(-360.,-110.),vec2(-330.,-122.),vec2(-300.,-136.),vec2(-263.,-127.),
  vec2(-228.,-98.),vec2(-198.,-68.),vec2(-168.,-34.),vec2(-138.,2.),vec2(-110.,40.),vec2(-84.,74.),vec2(-52.,102.),
  vec2(-14.,124.),vec2(28.,139.),vec2(78.,149.),vec2(132.,151.),vec2(190.,144.));
vec2 cr(vec2 a,vec2 b,vec2 c,vec2 d,float t){
  return .5*(2.*b+(c-a)*t+(2.*a-5.*b+4.*c-d)*t*t+(3.*b-a-3.*c+d)*t*t*t);
}
// Distance from p to the channel's line, and the x of the nearest point on it.
vec2 chainDist(vec2 p){
  float best=1e9,bx=0.;
  for(int i=1;i<NP-2;i++){
    // Skip spans too far away to matter.
    vec2 lo=min(PTS[i],PTS[i+1])-90.,hi=max(PTS[i],PTS[i+1])+90.;
    if(any(lessThan(p,lo))||any(greaterThan(p,hi))) continue;
    vec2 q0=PTS[i];
    for(int k=1;k<=6;k++){
      vec2 q1=cr(PTS[i-1],PTS[i],PTS[i+1],PTS[i+2],float(k)/6.);
      vec2 e=q1-q0; float t=clamp(dot(p-q0,e)/dot(e,e),0.,1.);
      vec2 c=q0+e*t; float dd=length(p-c);
      if(dd<best){best=dd;bx=c.x;}
      q0=q1;
    }
  }
  return vec2(best,bx);
}
// Where the beach meets the sea, along the shore; far off the coast bends away gently.
float shoreX(float z){
  float a=abs(z);
  return 5.*sin(z/270.)+8.*smoothN(vec2(z/310.,.3))+smoothstep(900.,4000.,a)*(260.*sin(z/2600.+.5)+90.)
        // The barrier bulges seaward a little where the delta shelters it, north of the mouth.
        +11.*exp(-pow((z-170.)/210.,2.));
}
void main(){
  vec2 p=uMin+vUV*uSize;
  float x=p.x,z=p.y,n=grain(p/31.),s=grain(p/7.),m=grain(p/97.);
  // The channel: the upstream line beyond the solved region, the drawn line within it.
  float zr=riverZ(x),slope=(riverZ(x+2.)-riverZ(x-2.))/4.;
  float dn=abs(z-zr)/sqrt(1.+slope*slope),cx=x;
  vec2 cd=chainDist(p);
  float up=smoothstep(-395.,-375.,x);
  dn=mix(dn,cd.x,up);cx=mix(x,cd.y,up);
  // Width and bed: 44 m on the plain, 60 m in the throat, where the ebb scours it to 3.5 m, spreading and
  // shoaling over the delta until it is lost in the sea floor.
  float halfW=mix(21.,30.,smoothstep(-130.,-60.,cx))+16.*smoothstep(20.,180.,cx)+5.*m;
  float bed=-2.4-.3*n-1.*exp(-pow((cx+35.)/45.,2.))+1.25*smoothstep(40.,185.,cx);
  float chan=1.-smoothstep(.45,1.4,dn/halfW+.14*s+.1*n);
  float chanK=1.-smoothstep(170.,235.,cx);
  // The plain: low, a metre or two above the sea, with natural levees along the river.
  float plain=1.45+.5*m+.3*n+.12*s+.5*exp(-pow((dn-halfW*1.5)/22.,2.))*smoothstep(-150.,-260.,x);
  plain+=smoothstep(700.,3200.,-x)*(9.+8.*smoothN(p/700.))+smoothstep(2600.,7000.,-x)*(70.+60.*smoothN(p/1900.));
  // The barrier and the beach. d is metres out to sea from the waterline.
  float d=x-shoreX(z)+3.*s;
  // The lagoon: a long, shallow water behind the barrier, wide where the river comes in and in a second basin
  // by the outlet, narrowing to nothing at either end, its shores bitten into by small bays; sand flats just
  // awash, and low marsh islands.
  float wid=125.*exp(-pow((z+50.)/190.,2.))+80.*exp(-pow((z-165.)/105.,2.))+45.*exp(-pow((z+330.)/80.,2.))
           -18.+70.*grain(vec2(z/130.,4.7));
  // (The noise texture's values mostly lie within a fifth either side of its middle, hence the large factors.)
  float warp=55.*grain(p/90.+7.)+22.*grain(p/27.)+6.*s;
  float inner=-d-74.+warp;
  float lag=smoothstep(-4.,9.,inner)*(1.-smoothstep(wid-10.,wid+8.,inner));
  float lagBed=-.4+2.4*grain(p/61.+3.)+.8*n+.3*s+.3*smoothstep(.6,0.,lag);
  float h=mix(plain,lagBed,lag);
  float beach=1.75*(1.-exp(d/23.));
  // The barrier's back is ragged: washover fans and blowouts, not a ruled line.
  float dw=d-.6*warp;
  float dune=smoothstep(-26.,-44.,d)*(1.-smoothstep(-52.,-80.,dw))*(1.1+1.4*grain(p/23.)+.5*grain(p/9.)+.4*m);
  float barrier=beach+max(dune,0.);
  float back=smoothstep(-56.,-90.,dw);
  h=d<0.?mix(barrier,h,back):h;
  // The sea floor: a beach face, a trough and a bar along the open shore, then deeper water.
  float sea=-(.026*d+.07*pow(max(d,0.),.68))+.55*exp(-pow((d-80.)/24.,2.))-.35*exp(-pow((d-50.)/14.,2.))
           +.3*grain(p/43.)*smoothstep(10.,60.,d)-smoothstep(400.,3500.,d)*25.;
  // The ebb delta: a fan of sand off the mouth, skewed north by the drift, broken into swash bars by the
  // channels between them; a mouth bar lies across the end of the main channel.
  vec2 lc=vec2((x-95.)/95.,(z-165.)/(z>165.?250.:190.));
  float lobe=exp(-dot(lc,lc));
  float bars=1.6*grain(p/58.+1.3)+.8*grain(p/23.)+.4*grain(p/9.);
  float shoal=-1.05+.8*bars+.4*n;
  float mbar=exp(-pow((x-200.)/28.,2.)-pow((z-150.)/75.,2.));
  sea=mix(sea,max(sea,shoal),smoothstep(.12,.6,lobe));
  sea=max(sea,mix(sea,-.75+.3*n,mbar));
  if(d>=0.) h=sea;
  // The channel, cut through all of it.
  h=mix(h,min(h,bed),chan*chanK);
  // Ground cover: grass and low scrub on the dunes and the plain, marsh grass on the lagoon's islands, none on
  // bare sand by the water; trees only well inland, where the cover closes.
  float dry=smoothstep(.35,1.1,h)*(1.-chan);
  float grass=dry*(.5+.16*n+.1*m)*mix(.7,1.,smoothstep(-90.,-200.,dw));
  grass*=1.-smoothstep(-40.,-26.,d);
  grass=max(grass,dry*smoothstep(800.,2400.,-x)*smoothstep(-.12,.15,grain(p/420.)));
  o=vec4(h,0.,clamp(grass,0.,1.),0.);
}`;
