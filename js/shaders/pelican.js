'use strict';
const VS_PELICAN=HEAD+`
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec3 aColor;
uniform vec3 uBase,uRo,uR,uU,uF,uSun; uniform vec2 uHeading,uMapCenter,uJit;
uniform vec4 uMotion; uniform float uTan,uAspect,uDA,uDB,uMapSize,uScale; uniform int uShadow;
out vec3 vColor,vNormal,vWorld;
void main(){
  float s=abs(aP.x),hinge=max(s-.11,0.),tip=max(s-.55,0.);
  float flap=uMotion.x,flex=uMotion.y;
  vec3 p=aP;
  p.y+=hinge*flap+tip*tip*flex;
  p.z-=tip*abs(flap)*.10;
  vec3 n=normalize(aN+vec3(-sign(aP.x)*(flap+2.*tip*flex)*aN.y*step(.11,s),0.,0.));
  float roll=uMotion.z,pitch=uMotion.w;
  mat2 bank=mat2(cos(roll),sin(roll),-sin(roll),cos(roll));
  mat2 tilt=mat2(cos(pitch),sin(pitch),-sin(pitch),cos(pitch));
  p.xy=bank*p.xy;n.xy=bank*n.xy;p.zy=tilt*p.zy;n.zy=tilt*n.zy;
  vec3 side=vec3(uHeading.y,0.,-uHeading.x),ahead=vec3(uHeading.x,0.,uHeading.y);
  vec3 world=uBase+uScale*(p.x*side+vec3(0.,p.y,0.)+p.z*ahead);
  vNormal=normalize(n.x*side+vec3(0.,n.y,0.)+n.z*ahead);vColor=aColor;vWorld=world;
  if(uShadow==1){
    vec2 sunPlane=world.xz-uSun.xz/uSun.y*world.y;
    gl_Position=vec4((sunPlane-uMapCenter)*2./uMapSize,0.,1.);
  }else{
    vec3 d=world-uRo;float z=dot(d,uF);
    gl_Position=vec4(dot(d,uR)/(uTan*uAspect),dot(d,uU)/uTan,uDA*z+uDB,z);
    gl_Position.xy-=uJit*z;
  }
}`;
const FS_PELICAN=HEAD+`
in vec3 vColor,vNormal,vWorld;uniform vec3 uSun,uSunE,uRo;uniform sampler2D tEnv;uniform int uShadow;
out vec4 o;
void main(){
  if(uShadow==1){o=vec4(1.);return;}
  vec3 eye=normalize(uRo-vWorld),n=normalize(vNormal);
  if(dot(n,eye)<0.)n=-n;
  vec3 sky=textureLod(tEnv,vec2(.5,.86),6.).rgb;
  float diffuse=max(0.,dot(n,uSun)),skyView=.38+.62*max(n.y,0.);
  vec3 light=uSunE/PI*(.06+.94*diffuse)+sky*skyView+vec3(.13,.17,.18)*(1.-max(n.y,0.));
  vec3 h=normalize(eye+uSun);
  o=vec4(vColor*light+uSunE*.009*pow(max(dot(n,h),0.),24.),1.);
}`;
// Project each visible water pixel into the same sun plane as the animated
// mesh. The receiver's actual elevation comes from the ray-marched G-buffer.
const FS_PELICAN_SHADE=HEAD+`
in vec2 vUV;out vec4 o;uniform sampler2D tMask;uniform highp usampler2D tSurface;
uniform vec3 uRo,uR,uU,uF,uSun;uniform vec2 uMapCenter,uJit;
uniform float uTan,uAspect,uMapSize;
void main(){
  /* Stage A's packed picture (packA, js/shaders/view.js): the distance along the ray and the water's share. */
  uvec4 a=texelFetch(tSurface,ivec2(gl_FragCoord.xy),0);
  vec4 s=vec4(0.,0.,uintBitsToFloat(a.x),float(a.w>>24)/255.);
  if(s.z<=0.||s.w<.01)discard;
  vec2 ndc=vUV*2.-1.+uJit;
  vec3 ray=normalize(uF+uR*ndc.x*uTan*uAspect+uU*ndc.y*uTan);
  vec3 p=uRo+s.z*ray;
  vec2 uv=.5+(p.xz-uSun.xz/uSun.y*p.y-uMapCenter)/uMapSize;
  if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))discard;
  vec2 texel=1./vec2(textureSize(tMask,0));
  float shade=.40*texture(tMask,uv).r;
  for(int i=0;i<4;i++){
    float a=.38+float(i)*PI*.5;
    shade+=.15*texture(tMask,uv+1.25*texel*vec2(cos(a),sin(a))).r;
  }
  // Preserve the sky fill and water detail inside the penumbra.
  o=vec4(mix(vec3(1.),vec3(.36,.43,.50),shade*s.w),1.);
}`;
