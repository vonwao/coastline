'use strict';
const pelicanPass=(()=>{
  if(!PELICAN_MODE)return null;
  let track=null,patch=null,gpu=null,shown=null,birds=[],frameTime=-1,frameClock=-1,frameShot=null;
  const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
  const ease=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};
  const posZ=t=>-98+9.15*t;
  const mapSize=22;

  // Read a narrow swath of the same surface texture that the water shader
  // ray marches. Between reads, move the last field by the crest's velocity.
  function readSwath(L,x,z,wide){
    const width=wide?109:61,height=27;
    const left=clamp(Math.floor((x-L.domMin[0])/L.dx-width/2),0,L.nx-width);
    const bottom=clamp(Math.floor((z-L.domMin[1])/L.dx-13),0,L.nz-height);
    const data=patch?.data.length===width*height*4?patch.data:new Float32Array(width*height*4);
    const old=gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,L.rmF);
    const attachment=gl.getParameter(gl.READ_BUFFER);
    try{gl.readBuffer(gl.COLOR_ATTACHMENT0);gl.readPixels(left,bottom,width,height,gl.RGBA,gl.FLOAT,data);}
    finally{gl.readBuffer(attachment);gl.bindFramebuffer(gl.READ_FRAMEBUFFER,old);}
    return {data,width,height,x:L.domMin[0]+(left+.5)*L.dx,z:L.domMin[1]+(bottom+.5)*L.dx,dx:L.dx,time:L.t};
  }
  function water(x,z){
    const a=patch,u=clamp((x-a.x)/a.dx,0,a.width-1.001),v=clamp((z-a.z)/a.dx,0,a.height-1.001);
    const i=Math.floor(u),j=Math.floor(v),s=u-i,t=v-j,k=4*(j*a.width+i),m=k+4*a.width;
    return (1-t)*((1-s)*a.data[k]+s*a.data[k+4])+t*((1-s)*a.data[m]+s*a.data[m+4]);
  }
  function ridge(x,z,radius,penalty){
    let best=x,score=-Infinity;
    for(let q=x-radius;q<=x+radius;q+=.4){
      const value=water(q,z)-penalty*(q-x)*(q-x);
      if(value>score){score=value;best=q;}
    }
    return best;
  }
  function prepare(S,t){
    const L=S.L,z=posZ(t);
    if(S===frameShot&&frameClock===L.t&&frameTime===t)return;
    const first=S!==frameShot||!track||t<frameTime-.001||t-frameTime>1.5||L.t<frameClock;
    const clock=L.t;
    let x=first?213-7.25*t:track.x+track.vx*(clock-track.clock)+track.slope*(z-track.z);
    if(first||clock-patch.time>.095||Math.abs(z-track.z)>2.2){
      patch=readSwath(L,x,z,first);
      if(first)x=ridge(x,z,39,.00014);
      const peak=ridge(x,z,6,.0010);
      const tangent=clamp((ridge(peak,z+3,3,.001)-ridge(peak,z-3,3,.001))/6,-.42,.42);
      const speed=-Math.sqrt(9.81*Math.min(L.hmax,Math.max(1,-groundAt(L,x,z))));
      // A different crest arrives on each replay. Turn alongshore before a
      // fast crest breaks in the inner surf zone of the sand coast.
      const offshore=ease((x-16)/32);
      const targetVx=offshore*(speed+clamp(1.25*(peak-x),-2.5,2.5));
      const vx=first?targetVx:track.vx+(targetVx-track.vx)*(1-Math.exp(-3*(clock-track.clock)));
      track={x,z,clock,vx,speed,slope:first?offshore*tangent:.78*track.slope+.22*offshore*tangent};
    }
    const age=clock-patch.time;
    const surface=(px,pz)=>water(px-track.speed*age,pz);
    birds=[0,1,2].map(i=>{
      const beat=(center,length)=>Math.exp(-((t-center)**2)/(length*length));
      const turnAt=i===0?11.4:12.3+i,turnWidth=i===0?2.05:1.9;
      const bankArc=(i===0?1:.18)*beat(turnAt,turnWidth);
      const lag=[0,-3.15,-6.65][i],bz=z+lag+.22*Math.sin(.56*t+i);
      const lane=[-1.9,-2.45,-1.18][i]+3.5*bankArc+.18*Math.sin(t*.78+i);
      const bx=x+track.slope*(bz-z)+lane;
      const crossSpeed=-2*(t-turnAt)/turnWidth**2*3.5*bankArc;
      const vx=track.vx+9.15*track.slope+crossSpeed,vz=9.15,velocity=Math.hypot(vx,vz);
      const heading=[vx/velocity,vz/velocity],side=[heading[1],-heading[0]];
      const flap=.34*Math.sin(t*5.7+i*2.2)*(beat(2.4+i*2.5,1.05)+.83*beat(15.6+i*.97,.95));
      const roll=(i===0?.30:-.10)*beat(9.8+i*.4,1.35)-(i===0?.24:-.09)*beat(13.25+i*.43,1.35)+.04*Math.sin(t*.79+i);
      const flex=.083*Math.sin(t*1.24+i*2.4)-.22*flap;
      const pitch=.025*Math.sin(.93*t+i)+.055*bankArc,scale=[1.04,.96,1][i];
      const sea=surface(bx,bz),tip=1.06*scale;
      const leftWater=surface(bx-side[0]*tip,bz-side[1]*tip),rightWater=surface(bx+side[0]*tip,bz+side[1]*tip);
      const lowWing=scale*(Math.min(0,flap)*.98-.06);
      const skim=.43+.065*Math.sin(t*.73+i)+.19*bankArc;
      const y=Math.max(sea+skim,leftWater+.17+tip*Math.sin(roll)-lowWing,rightWater+.17-tip*Math.sin(roll)-lowWing);
      return {pos:[bx,y,bz],heading,scale,motion:[flap,flex,roll,pitch],sea,crest:x+track.slope*(bz-z)};
    });
    frameShot=S;frameTime=t;frameClock=clock;
  }
  function camera(t,aspect){
    // Overtake offshore of the formation. Frame the other two birds while
    // the leader banks across the crest so its roll doesn't steer the drone.
    const mid=birds[1].pos,arc=ease(t/14),out=ease((t-13)/7);
    const x=mid[0]+13-3.8*arc+1.8*out,y=6.4-1.45*arc+.35*out,z=posZ(t)-6.9+10.6*arc+1.4*out;
    const ro=[x,y,z],aim=[mid[0]+.55,.76,posZ(t)-2.85+.40*Math.sin(t*.27)];
    const F=vnorm(aim.map((v,i)=>v-ro[i])),R=vnorm(vcross(F,[0,1,0]));
    return {ro,F,R,Up:vcross(R,F),tan:Math.tan(.42)*Math.max(1,1.55/aspect)};
  }
  function buffers(){
    if(gpu)return gpu;
    const data=buildPelicanMesh(),vao=gl.createVertexArray(),vbo=gl.createBuffer();
    gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,vbo);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
    for(let i=0;i<3;i++){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,3,gl.FLOAT,false,36,i*12);}
    gl.bindVertexArray(emptyVAO);
    const mask=makeTex(512,512,{fmt:'RGBA8'}),fb=makeFBO(mask);
    return gpu={vao,count:data.length/9,mask,fb};
  }
  function draw(S,cam,asp,Li){
    const g=buffers(),sun=Li.sun,mid=birds[1].pos;
    const center=[mid[0]-mid[1]*sun[0]/sun[1],mid[2]-mid[1]*sun[2]/sun[1]];
    const U={uRo:cam.ro,uR:cam.R,uU:cam.Up,uF:cam.F,uTan:cam.tan,uAspect:asp,uJit:renderJit,uSun:sun,uSunE:Li.sunE,uDA:DEPTH_A,uDB:DEPTH_B,uMapSize:mapSize,uMapCenter:center};
    const models=shadow=>{
      gl.bindVertexArray(g.vao);
      for(const b of birds){
        use(PR.pelican,{...U,uShadow:shadow,uHeading:b.heading,uBase:b.pos,uMotion:b.motion,uScale:b.scale,tEnv:Li.env});
        gl.drawArrays(gl.TRIANGLES,0,g.count);
      }
      gl.bindVertexArray(emptyVAO);
    };
    gl.disable(gl.DEPTH_TEST);gl.bindFramebuffer(gl.FRAMEBUFFER,g.fb);gl.viewport(0,0,512,512);
    gl.clearBufferfv(gl.COLOR,0,new Float32Array(4));models(1);
    gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.ZERO,gl.SRC_COLOR,gl.ZERO,gl.ONE);
    use(PR.pelicanShade,{...U,tSurface:RT.g.a1,tMask:g.mask});drawTo(RT.hdrA.f);
    gl.disable(gl.BLEND);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);models(0);
    shown={cam,asp,shot:S};
  }
  function screen(cam,asp,p,box){
    const dot=LandmarkLook.dot,d=p.map((x,i)=>x-cam.ro[i]),front=dot(d,cam.F);
    if(front<1)return null;
    return [box.left+.5*box.width*(1+dot(d,cam.R)/(front*cam.tan*asp)),box.top+.5*box.height*(1-dot(d,cam.Up)/(front*cam.tan))];
  }
  // Project the actual span and bill/body axes. Padding is in screen pixels
  // so a moving wing remains selectable with a mouse or a finger.
  function pick(x,y,box,keyboard){
    if(!shown)return null;
    let choice=keyboard?0:-1,best=Infinity;
    if(!keyboard)birds.forEach((b,i)=>{
      const [fx,fz]=b.heading,origin=b.pos;
      const project=(side,fore)=>screen(shown.cam,shown.asp,[origin[0]+b.scale*(fz*side+fx*fore),origin[1]+Math.sin(b.motion[2])*side,origin[2]+b.scale*(-fx*side+fz*fore)],box);
      for(const [a,c] of [[project(-1.05,-.07),project(1.05,-.07)],[project(0,-.56),project(0,.70)]]){
        if(!a||!c)continue;
        const dx=c[0]-a[0],dy=c[1]-a[1],t=clamp(((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy||1),0,1);
        const dist=Math.hypot(x-a[0]-dx*t,y-a[1]-dy*t);
        const radius=clamp(Math.hypot(dx,dy)*.11,10,24);
        if(dist<=radius&&dist<best){best=dist;choice=i;}
      }
    });
    const shot=shown.shot,current=()=>state.cur===shot&&shot.pelicans;
    if(choice<0)return {point:null,miss:'Click a pelican to follow its flight',current};
    return {point:birds[choice].pos,track:()=>birds[choice].pos,marker:keyboard?screen(shown.cam,shown.asp,birds[choice].pos,box):null,current};
  }
  return {prepare,camera,draw,pick,get birds(){return birds;}};
})();
