'use strict';
// The render-field pass stores water elevation, wet depth and the two centred
// horizontal velocities used by the foam. Read small neighbourhoods only while
// drifters are present. Positions and tracks stay in coast metres.
function marshFlowReader(L){
  const width=5,data=new Float32Array(width*width*4);
  let left=-width,bottom=-width;
  return function sample(x,z){
    const gx=(x-L.domMin[0])/L.dx,gz=(z-L.domMin[1])/L.dx;
    if(gx<0||gz<0||gx>=L.nx||gz>=L.nz)return null;
    const i=Math.floor(gx-.5),j=Math.floor(gz-.5);
    const ix=Math.max(0,Math.min(i,L.nx-2)),iz=Math.max(0,Math.min(j,L.nz-2));
    if(ix<left||ix+1>=left+width||iz<bottom||iz+1>=bottom+width){
      left=Math.max(0,Math.min(ix-1,L.nx-width));bottom=Math.max(0,Math.min(iz-1,L.nz-width));
      gl.readPixels(left,bottom,width,width,gl.RGBA,gl.FLOAT,data);
    }
    const u=Math.max(0,Math.min(1,gx-.5-ix)),v=Math.max(0,Math.min(1,gz-.5-iz));
    const offset=4*((iz-bottom)*width+ix-left);
    function channel(k){
      const a=offset+k,b=a+4*width;
      return (1-v)*((1-u)*data[a]+u*data[a+4])+v*((1-u)*data[b]+u*data[b+4]);
    }
    const cell=4*((Math.floor(gz)-bottom)*width+Math.floor(gx)-left);
    return {height:channel(0),depth:Math.min(data[cell+1],channel(1)),u:channel(2),v:channel(3)};
  };
}

function withMarshFlow(L,fn){
  const old=gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER,L.rmF);
  const attachment=gl.getParameter(gl.READ_BUFFER);
  try{gl.readBuffer(gl.COLOR_ATTACHMENT0);return fn(marshFlowReader(L));}
  finally{gl.readBuffer(attachment);gl.bindFramebuffer(gl.READ_FRAMEBUFFER,old);}
}

const FLOAT_DRAFT=.055;
// A grounded float can lift again with the next flood. Test the middle and
// end of each short step so a narrow bank cannot be skipped.
function driftMarshFloat(f,elapsed,dx,sample){
  let flow=sample(f.x,f.z);
  while(flow&&elapsed>1e-6){
    f.y=flow.height;f.grounded=flow.depth<FLOAT_DRAFT;
    if(f.grounded)return;
    const dt=Math.min(elapsed,.2,.32*dx/Math.max(.01,Math.hypot(flow.u,flow.v)));
    const mid=sample(f.x+.5*dt*flow.u,f.z+.5*dt*flow.v);
    if(!mid){f.exited=true;return;}
    if(mid.depth<FLOAT_DRAFT){f.grounded=true;return;}
    const x=f.x+dt*mid.u,z=f.z+dt*mid.v,next=sample(x,z);
    if(!next){f.exited=true;return;}
    if(next.depth<FLOAT_DRAFT){f.grounded=true;return;}
    f.x=x;f.z=z;f.y=next.height;
    elapsed-=dt;flow=next;
  }
}

function createMarshFloats(){
  const colors=['#ffa24f','#5fe5eb','#fff181','#ed93e3','#9eea86','#abc6ff'];
  const floats=[];
  const overlay=document.createElement('canvas');overlay.id='driftTracks';
  overlay.setAttribute('aria-hidden','true');
  const panel=document.createElement('section');panel.id='floatTools';panel.setAttribute('aria-label','Marsh drift floats');
  panel.innerHTML='<div><strong>Drift floats</strong><span class="float-tide"></span></div><p role="status">Click the water on either side of the fork.</p><button type="button" disabled>Clear floats</button>';
  overlay.hidden=panel.hidden=true;document.body.append(overlay,panel);
  const ctx=overlay.getContext('2d'),message=panel.querySelector('p'),clear=panel.querySelector('button'),tide=panel.querySelector('span');
  const originalLabel=canvas.getAttribute('aria-label'),originalTitle=document.title;
  let owner=null,camera=null,lastSample=0,lastTide='',nextNumber=1;
  function clearFloats(){
    floats.length=0;nextNumber=1;clear.disabled=true;
    message.textContent='Click the water on either side of the fork.';paint();
  }
  clear.onclick=clearFloats;
  clear.addEventListener('keydown',e=>{if(e.key===' '||e.key==='Enter')e.stopPropagation();});
  function paint(){
    if(!owner||!camera)return;
    const w=innerWidth,h=innerHeight,scale=Math.min(devicePixelRatio||1,2);
    const pw=Math.round(w*scale),ph=Math.round(h*scale);
    if(overlay.width!==pw||overlay.height!==ph){overlay.width=pw;overlay.height=ph;}
    ctx.setTransform(scale,0,0,scale,0,0);ctx.clearRect(0,0,w,h);
    const c=camera,aspect=RT.w/RT.h;
    function project(x,y,z){
      const delta=[x-c.ro[0],y-c.ro[1],z-c.ro[2]],dot=LandmarkLook.dot;
      const front=dot(delta,c.F);if(front<=.1)return null;
      return [w*.5*(1+dot(delta,c.R)/(front*c.tan*aspect)),h*.5*(1-dot(delta,c.Up)/(front*c.tan))];
    }
    for(const f of floats){
      ctx.beginPath();let pen=false;
      for(const point of f.trail){
        const p=project(...point);if(!p){pen=false;continue;}
        if(pen)ctx.lineTo(...p);else ctx.moveTo(...p);pen=true;
      }
      const tip=project(f.x,f.y,f.z);
      if(tip&&pen)ctx.lineTo(...tip);
      ctx.lineJoin=ctx.lineCap='round';ctx.strokeStyle='#10282dd6';ctx.lineWidth=3.6;ctx.stroke();
      ctx.strokeStyle=f.color;ctx.lineWidth=1.6;ctx.stroke();
      const start=project(...f.start);
      if(start){ctx.beginPath();ctx.arc(...start,3.6,0,2*Math.PI);ctx.strokeStyle='#123037';ctx.lineWidth=3;ctx.stroke();ctx.strokeStyle=f.color;ctx.lineWidth=1.4;ctx.stroke();}
      if(!tip)continue;
      const [x,y]=tip;
      ctx.beginPath();ctx.ellipse(x+1,y+1,6,2.5,0,0,Math.PI*2);ctx.fillStyle='#102a30af';ctx.fill();
      ctx.beginPath();ctx.arc(x,y-3,5,0,Math.PI*2);ctx.fillStyle=f.color;ctx.fill();ctx.lineWidth=1.5;ctx.strokeStyle='#173338';ctx.stroke();
      ctx.beginPath();ctx.arc(x-1.3,y-4.7,1.5,0,2*Math.PI);ctx.fillStyle='#ffffed';ctx.fill();
      ctx.font='bold 12px "Segoe UI",sans-serif';ctx.lineWidth=3;
      ctx.strokeText(String(f.number),x+7,y-6);ctx.fillText(String(f.number),x+7,y-6);
    }
  }
  function drop(result){
    if(!owner)return false;
    const p=result.point;
    if(!p||result.water<.50){message.textContent='Choose open water inside a creek.';return true;}
    const flow=withMarshFlow(owner,sample=>sample(p[0],p[2]));
    if(!flow||flow.depth<FLOAT_DRAFT){message.textContent='Too shallow here. Try the middle of the creek.';return true;}
    if(floats.length>=colors.length){message.textContent='Six floats are out. Clear them to start again.';return true;}
    const start=[p[0],flow.height,p[2]],number=nextNumber++;
    floats.push({number,color:colors[floats.length],x:p[0],z:p[2],y:flow.height,start,trail:[start],time:owner.t,grounded:false,exited:false});
    clear.disabled=false;message.textContent='Float '+number+' released. '+(floats.length===1?'Try the other branch.':'Follow the colored trails.');
    paint();return true;
  }
  function view(shot,cam){
    const L=shot?.L?.water==='marsh'?shot.L:null;
    if(owner!==L){
      owner=L;camera=cam;clearFloats();overlay.hidden=panel.hidden=!L;
      document.body.classList.toggle('float-study',!!L);
      document.title=L?'Tidal Marsh Fork · Drift Floats':originalTitle;
      canvas.setAttribute('aria-label',L?'Tidal marsh fork. Click water to drop a drift float, or press Enter to drop at the center.':originalLabel);
      if(L){lastSample=L.t;lastTide='';}
    }
    if(!owner)return;
    camera=cam;
    const phase=L.t*2*Math.PI/L.tide.period,slope=Math.sin(phase);
    const phaseText=Math.abs(slope)<.12?(Math.cos(phase)>0?'Low tide':'High tide'):(slope>0?'Rising tide':'Falling tide');
    if(lastTide!==phaseText){tide.textContent=lastTide=phaseText;}
    if(floats.length&&(L.t-lastSample+SIM_P)%SIM_P>=.16){
      lastSample=L.t;
      withMarshFlow(L,sample=>{
        for(const f of floats){
          if(f.exited)continue;
          const wasGrounded=f.grounded,elapsed=(L.t-f.time+SIM_P)%SIM_P;
          f.time=L.t;driftMarshFloat(f,elapsed,L.dx,sample);
          const last=f.trail[f.trail.length-1];
          if(Math.hypot(f.x-last[0],f.z-last[2])>=.45){
            f.trail.push([f.x,f.y,f.z]);if(f.trail.length>360)f.trail.shift();
          }
          if(f.exited)message.textContent='Float '+f.number+' left the modeled marsh.';
          else if(wasGrounded!==f.grounded)message.textContent='Float '+f.number+(f.grounded?' grounded on a bank.':' is floating again.');
        }
      });
    }
    if(floats.length)paint();
  }
  return {view,drop};
}
const marshFloats=MARSH_FLOAT_MODE&&!TEST?createMarshFloats():null;
