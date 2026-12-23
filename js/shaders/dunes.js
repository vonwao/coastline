'use strict';
/* Desert dunes meeting the sea, after the Namib coast (20 December: the author chose it as a scene that shows the
   sand, surf and light the simulation does best, with no trees and no rock). From the sea inland: a seabed
   with a surf bar cut by rip channels, a broad beach, then transverse dunes, tens of metres high, running on
   to the horizon. Along one stretch the dunes reach the beach and the waves have cut their foot into a
   scarp. The wind blows along the coast and a little inland (toward -x, +z), so the crests lie across it and
   the steep slip faces look downwind.
   x runs out to sea, z along the coast. Out: height, no rock, no plants, and dark mineral streaks on the
   lower beach (the fourth channel, as on the other sand coasts). */
const FS_TERRAIN_DUNES=HEAD+`
in vec2 vUV; out vec4 o; uniform vec2 uMin,uSize; uniform float uTexel; uniform sampler2D tNoise;
float fa(vec2 p){return textureLod(tNoise,p/4.,0.).r;}
/* Smooth noise, about 0 to 1, with features about one unit across. Whatever bends or scales the big dunes
   must use this, not fa: the noise picture is read with straight lines between its pixels, so its slope
   jumps at each one. Stretched over a kilometre those pixels are metres wide, and a dune's crest line bent
   by them came out in flat facets with straight edges, dark and light stripes at a low sun (22 December). */
float h21(vec2 i){ i=mod(i,289.); vec3 q=fract(vec3(i.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float sn1(vec2 p){
  vec2 i=floor(p),f=p-i; f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(h21(i),h21(i+vec2(1.,0.)),f.x),mix(h21(i+vec2(0.,1.)),h21(i+vec2(1.,1.)),f.x),f.y);
}
float sn(vec2 p){ return .72*sn1(p)+.28*sn1(p*2.13+17.3); }
float sminD(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
/* One row of transverse dunes. ph: the place along the wind, in wavelengths (a whole number at each
   trough); lam: the wavelength in metres; A: the height. The windward slope rises gently, steepening a
   little to the brink; the slip face falls at the angle of repose (about 33 degrees, a slope of .65) to the
   next trough. The two meet at a crest rounded over about a metre. */
float dune(float ph,float lam,float A){
  float x=fract(ph)*lam, lee=A/.65, xc=max(lam-lee,lam*.45);
  float stoss=A*pow(x/xc,1.4);
  float slip=A*(lam-x)/(lam-xc);
  return max(sminD(stoss,slip,1.2+.02*A),0.);
}
/* The small dunes riding on them: low swells with a rounded back and a gentle lee. With a sharp crest and a
   steep lee only the lee showed from the air, a thin dark line, and a row of them read as tyre tracks. */
float dune2(float ph,float lam,float A){
  float x=fract(ph), c=.68, y=x<c?x/c:(1.-x)/(1.-c);
  return A*y*y*(3.-2.*y);
}
/* The big dunes at p: height (x), the height they would reach (y), and the place on the windward slope (z,
   0 at the trough, 1 at the crest and beyond it). */
const vec2 WIND=vec2(-.4185,.9082);
vec3 bigDune(vec2 p){
  float along=dot(p,WIND),across=dot(p,vec2(WIND.y,-WIND.x));
  float ph=along/320.+1.5*(sn(vec2(across/560.,.71))-.5)+.35*(sn(p/300.+9.)-.5);
  float A=mix(20.,62.,smoothstep(.25,.7,sn(vec2(across/420.,4.3)+p/1100.)))*mix(1.,1.2,smoothstep(600.,2500.,-p.x));
  return vec3(dune(ph,320.,A),A,min(fract(ph)*320./max(320.-A/.65,144.),1.));
}
void main(){
  vec2 p=uMin+vUV*uSize;
  float n=fa(p/90.)-.5,fine=fa(p/11.)-.5;
  // The shore: a few gentle bays, and a stretch where the dunes come down to the sea.
  float shore=9.*sin(p.y/230.+1.)+5.*sin(p.y/83.+.4)+14.*(sn(vec2(p.y/500.,.37))-.5);
  float u=shore-p.x;
  float meet=smoothstep(.45,.7,sn(vec2(p.y/700.,2.9)));
  float beachW=mix(48.+36.*sn(vec2(p.y/300.,5.1)),22.,meet);
  // The seabed: the beach face, a trough, a surf bar about 110 m out, then the shelf. Every 250 to 300 m a
  // rip channel cuts the bar.
  float s=max(-u,0.);
  float rip=exp(-pow((fract(p.y/270.+.3*fa(vec2(p.y/600.,1.3)))-.5)*270./22.,2.));
  float bar=1.7*exp(-pow((s-108.-12.*n)/30.,2.))*(1.-.8*rip);
  float bed=-.065*min(s,40.)-.022*max(s-40.,0.)-.009*max(s-260.,0.)+bar+.6*n;
  // The beach rises to a berm and then, gently, to the foot of the dunes.
  float beach=mix(.055*u,2.3+.012*(u-40.),smoothstep(25.,55.,u))+.25*n+.08*fine;
  float h=u<0.?mix(beach,bed,smoothstep(0.,14.,s)):beach;
  // The dunes: two sizes of transverse dune, both across the wind. The big ones' crests wander and their
  // heights vary, so some fall away into flat corridors between them; the small ones ride on the big ones'
  // gentle windward slopes and fill the corridors.
  vec3 bd=bigDune(p);
  float big=bd.x,A1=bd.y;
  vec2 W2=normalize(vec2(-.30,.95));
  float ph2=dot(p,W2)/38.+1.2*(sn(vec2(dot(p,vec2(W2.y,-W2.x))/110.,6.1))-.5)+.7*(sn(p/85.+3.)-.5);
  float A2=(.7+1.9*smoothstep(.3,.75,sn(p/120.+5.)))*smoothstep(9.,4.,uTexel);
  // Small dunes only on the windward slope, gone well before the crest: fading them out across the crest
  // itself left a step two metres high along it.
  float onStoss=1.-smoothstep(.66,.95,bd.z);
  // They ride on the big dunes, not out on the flat corridors and the plain behind the beach, where their
  // lone crests lined up like terraces.
  float small=dune2(ph2,38.,A2)*onStoss*smoothstep(.12,.4,big/A1)*smoothstep(beachW+70.,beachW+260.,u);
  // Inland the dunes grow; at the coast they begin behind the beach, small at first.
  float start=beachW+10.;
  float grow=smoothstep(start,start+100.,u);
  float field=grow*(big*mix(.65,1.,smoothstep(start+40.,start+350.,u))+small)+smoothstep(1500.,6000.,u)*20.*sn(p/1200.);
  float land=beach+field;
  // Where the dunes reach the sea the waves cut their foot: a steep scarp of sand above the beach.
  float scarp=beach+3.+1.1*max(u-start+6.,0.);
  land=mix(land,min(land,scarp),meet*smoothstep(start-5.,start+25.,u));
  if(u>0.) h=land;
  else h=max(h,land);
  // Dark streaks of heavy minerals on the lower beach, drawn out along the shore.
  float streak=smoothstep(.55,.72,fa(vec2(p.x/3.,p.y/40.)))*.4*smoothstep(-5.,8.,u)*(1.-smoothstep(30.,60.,u));
  o=vec4(h,0.,0.,streak);
}`;
