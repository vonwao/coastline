'use strict';
/* A gimbal can turn independently while the drone follows its authored path.
   The target is a world position. Offset directions live in the flight camera's
   own basis so that even a second click or an early return starts from the current framing. */
class LandmarkLook {
  constructor(onChange=()=>{}) {
    this.onChange=onChange;
    this.reset();
  }
  reset() {
    const wasActive=!!this.mode;
    this.mode=null;
    this.offset=[0,0,1];
    this.zoom=0;
    this.target=null;
    if(wasActive)this.onChange(false);
  }
  focus(point,now) {
    this.from=this.offset.slice();
    this.fromZoom=this.zoom;
    this.target=point;
    this.start=now;
    this.mode='follow';
    this.onChange(true);
  }
  release(now) {
    if(this.mode!=='follow')return;
    this.from=this.offset.slice();
    this.fromZoom=this.zoom;
    this.start=now;
    this.mode='return';
    this.onChange(true,true);
  }
  static dot(a,b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
  static unit(v){const n=Math.hypot(...v);return n?v.map(x=>x/n):[0,0,1];}
  static cross(a,b){return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];}
  static ray(F,R,Up,x,y,tan,aspect) {
    return LandmarkLook.unit(F.map((v,i)=>v+R[i]*x*tan*aspect+Up[i]*y*tan));
  }
  static ease(t){const k=Math.max(0,Math.min(1,t));return k*k*(3-2*k);}
  aim(eye,F,R,Up,now) {
    if(!this.mode)return null;
    const {dot,unit,cross,ease}=LandmarkLook;
    let goal=[0,0,1];
    if(this.mode==='follow'){
      const moving=typeof this.target==='function',point=moving?this.target():this.target;
      const delta=point.map((v,i)=>v-eye[i]),distance=Math.hypot(...delta);
      const direction=unit(delta);
      goal=[dot(direction,R),dot(direction,Up),dot(direction,F)];
      // A nearby subject can pass under or behind the drone. Hand the camera
      // back while it still has a forward view instead of spinning round.
      if((!moving&&now-this.start>=6.5)||distance<2||goal[2]<.23){this.release(now);goal=[0,0,1];}
    }
    const t=(now-this.start)/(this.mode==='follow'?1.65:1.85);
    if(this.mode==='return'&&t>=1){this.reset();return null;}
    const mix=ease(t);
    const targetZoom=this.mode==='follow'&&typeof this.target==='function'?1:0;
    this.zoom=this.fromZoom+(targetZoom-this.fromZoom)*mix;
    this.offset=unit(goal.map((v,i)=>this.from[i]+(v-this.from[i])*mix));
    const [x,y,z]=this.offset;
    const f=unit(F.map((v,i)=>R[i]*x+Up[i]*y+v*z));
    const side=dot(R,f),projected=unit(R.map((v,i)=>v-side*f[i]));
    // Keep the inherited horizon level, including the small roll of the
    // original shot. Use its own right axis for straight-down views.
    const levelWeight=ease((Math.min(Math.hypot(F[0],F[2]),Math.hypot(f[0],f[2]))-.18)/.25);
    let right=projected;
    if(levelWeight>0){
      const horizontal=unit([-f[2],0,f[0]]),vertical=cross(horizontal,f);
      const roll=Math.atan2(R[1],Up[1]);
      right=unit(projected.map((v,i)=>v*(1-levelWeight)+levelWeight*(horizontal[i]*Math.cos(roll)+vertical[i]*Math.sin(roll))));
    }
    return {F:f,R:right,Up:cross(right,f)};
  }
}

/* Keep picking and feedback shared across the two live renderers. An adapter
   maps the clicked pixel to its landscape or returns null for a control, sky,
   letterbox or a scene that's changing. */
function landmarkControls(surfaces,{pick,available,look,deferDouble=false,onSelect}){
  const tip=document.createElement('div'),back=document.createElement('button'),mark=document.createElement('div');
  tip.className='landmark-tip';tip.setAttribute('role','status');
  back.className='landmark-back';back.type='button';back.hidden=true;
  back.title='Return to the original framing (Esc)';
  mark.className='landmark-mark';mark.setAttribute('aria-hidden','true');
  document.body.append(tip,back,mark);
  let pointer=null,pending=0,pendingTap=null,tipTimer=0,markTimer=0,generation=0,introduced=false;
  const now=()=>performance.now()/1000;
  function hint(text,ms){
    clearTimeout(tipTimer);tip.textContent=text;tip.classList.add('visible');
    tipTimer=setTimeout(()=>tip.classList.remove('visible'),ms);
  }
  function clearPending(){clearTimeout(pending);pending=0;pendingTap=null;generation++;}
  look.onChange=(on,returning=false)=>{
    back.hidden=!on;back.disabled=returning;
    back.textContent=returning?'Returning to flight view…':'Return to flight view';
    if(on){clearTimeout(tipTimer);tip.classList.remove('visible');}
  };
  function release(){clearPending();look.release(now());}
  back.onclick=release;
  back.addEventListener('keydown',e=>{if(e.key===' '||e.key==='Enter')e.stopPropagation();});
  addEventListener('keydown',e=>{
    if(e.key==='Escape'&&(look.mode||pending)&&available()&&!document.querySelector('dialog[open]'))release();
  });
  function select(surface,x,y,delayed,keyboard=false){
    // Two separate drops can be quicker than a double click. Keep both when
    // their release points are apart; a double click in place still goes full screen.
    if(onSelect&&pendingTap&&Math.hypot(x-pendingTap.x,y-pendingTap.y)>7){
      clearTimeout(pending);pendingTap.accept();
    }
    clearPending();
    if(!available())return;
    const result=pick(surface,x,y,keyboard);
    if(!result)return;
    const current=generation;
    function accept(){
      pending=0;pendingTap=null;
      if(current!==generation||!available()||!result.current())return;
      if(onSelect?.(result))return;
      if(!result.point){hint(result.miss||'Choose a point on the land or water',2100);return;}
      look.focus(result.track||result.point,now());
      const [markX,markY]=result.marker||[x,y];
      mark.style.left=markX+'px';mark.style.top=markY+'px';mark.classList.add('visible');
      clearTimeout(markTimer);markTimer=setTimeout(()=>mark.classList.remove('visible'),420);
    }
    if(delayed){pendingTap={x,y,accept};pending=setTimeout(accept,280);}else accept();
  }
  for(const surface of surfaces){
    surface.addEventListener('pointerdown',e=>{
      if(!e.isPrimary||e.button!==0||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||!available()){pointer=null;return;}
      pointer={id:e.pointerId,x:e.clientX,y:e.clientY,surface};
    },true);
    surface.addEventListener('pointermove',e=>{
      if(pointer&&pointer.id===e.pointerId&&Math.hypot(e.clientX-pointer.x,e.clientY-pointer.y)>7)pointer=null;
    });
    surface.addEventListener('pointerup',e=>{
      const tap=pointer;pointer=null;
      if(e.button!==0||!tap||tap.id!==e.pointerId||tap.surface!==surface||Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>7)return;
      select(surface,e.clientX,e.clientY,deferDouble);
    });
    surface.addEventListener('pointercancel',()=>{pointer=null;});
    surface.addEventListener('pointerleave',()=>{pointer=null;});
    if(deferDouble)surface.addEventListener('dblclick',()=>{clearPending();look.release(now());});
    surface.addEventListener('keydown',e=>{
      if(e.key!=='Enter'||e.repeat)return;
      e.preventDefault();const box=surface.getBoundingClientRect();
      select(surface,box.left+box.width*.5,box.top+box.height*.5,false,true);
    });
  }
  return {
    introduce(text='Click a landmark to follow it'){if(!introduced&&available()){introduced=true;hint(text,5200);}},
    reset(){
      clearPending();clearTimeout(tipTimer);clearTimeout(markTimer);
      pointer=null;look.reset();tip.classList.remove('visible');mark.classList.remove('visible');
    }
  };
}
