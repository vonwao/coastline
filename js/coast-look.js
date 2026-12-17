'use strict';
// Read the single surface distance the main renderer already computed at the
// chosen pixel. This includes the actual shoreline, water level and far terrain.
const coastLandmark=(()=>{
  if(TEST)return null;
  const look=new LandmarkLook();
  let owner=null,base=null,shown=null,targets=null,jitter=[0,0];
  const viewing=()=>!!state.cur&&!state.cur.flying&&!FLY.on&&!REEL_LIVE.on&&!window.IN_WALLPAPER;
  const available=()=>viewing()&&!state.next&&!!shown&&owner===state.cur&&targets===RT&&
    !document.querySelector('#menu:not([hidden]),#studio:not([hidden]),#rate:not([hidden]),#beach:not([hidden]),dialog[open]');
  function pick(surface,clientX,clientY,keyboard){
    const box=surface.getBoundingClientRect(),x=(clientX-box.left)/box.width,y=1-(clientY-box.top)/box.height;
    if(owner.pelicans)return pelicanPass.pick(clientX,clientY,box,keyboard);
    const col=Math.max(0,Math.min(RT.w-1,Math.floor(x*RT.w))),row=Math.max(0,Math.min(RT.h-1,Math.floor(y*RT.h)));
    const data=new Float32Array(4),previous=gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,RT.g.a);
    const attachment=gl.getParameter(gl.READ_BUFFER);
    try{
      gl.readBuffer(gl.COLOR_ATTACHMENT1);
      gl.readPixels(col,row,1,1,gl.RGBA,gl.FLOAT,data);
    }finally{
      gl.readBuffer(attachment);gl.bindFramebuffer(gl.READ_FRAMEBUFFER,previous);
    }
    const direction=LandmarkLook.ray(shown.F,shown.R,shown.Up,(2*col+1)/RT.w-1+jitter[0],(2*row+1)/RT.h-1+jitter[1],shown.tan,RT.w/RT.h);
    const shot=owner;
    return {point:data[2]>0?shown.ro.map((v,i)=>v+direction[i]*data[2]):null,water:data[3],current:()=>state.cur===shot};
  }
  const controls=landmarkControls([canvas],{pick,available,look,deferDouble:true,onSelect:marshFloats?.drop});
  return {
    reset(){controls.reset();marshFloats?.view(null,null);base=null;shown=null;owner=null;},
    get active(){return !!look.mode;},
    camera(shot,cam){
      if(owner!==shot){controls.reset();base=null;owner=shot;}
      if(!viewing()){if(look.mode)controls.reset();marshFloats?.view(null,null);shown=null;return cam;}
      if(!state.paused||!base)base=cam;
      const aim=look.aim(base.ro,base.F,base.R,base.Up,performance.now()/1000);
      targets=RT;jitter=renderJit;shown=aim?{...base,...aim,tan:base.tan*(1-.32*look.zoom)}:base;
      if(marshFloats)marshFloats.view(state.next?null:shot,shown);
      else controls.introduce(shot.pelicans?'Click a pelican to follow its flight':undefined);
      return shown;
    }
  };
})();
