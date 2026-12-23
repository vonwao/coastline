'use strict';
/* ------ Tidal flats (form 13; TECHLOG 92) ------
   Open flats like the Wadden Sea: kilometres of bare sand and mud a little either side of mean sea level,
   cut by a branching network of tidal channels, wide gullies narrowing into creeks and rills. The tide
   (tide in js/scenes.js) drains the flats through the channels and floods them again.
   Coast metres as everywhere: x grows out to sea, z runs along the coast. The heights are set against
   the tide: high water is +0.85 m, low water -0.85 m.
   Out: height; rock (none); plants (only on the far island's dunes and the mainland's salt meadow); mud,
   0 for clean sand on the higher banks to 1 for soft mud in the hollows and along the channels. */
const FS_TERRAIN_FLATS=HEAD+NOISE+`
in vec2 vUV; out vec4 o; uniform vec2 uMin,uSize;
/* One channel: from S in direction ang, len metres long, w0 to w1 wide (to the top of its banks) and cut
   d0 to d1 below the flats. It meanders (amplitude A, wavelength lam) and closes in a rounded head.
   Returns the cut, and in y how near the channel the point is (1 on its bed, 0 well away). */
vec2 chan(vec2 p,vec2 S,float ang,float len,float w0,float w1,float d0,float d1,float A,float lam,float ph){
  vec2 dir=vec2(cos(ang),sin(ang)),nr=vec2(-dir.y,dir.x),q=p-S;
  float s=dot(q,dir),n=dot(q,nr);
  if(s<-2.*w0||s>len+4.*w1||abs(n)>A*1.6+3.*w0+30.) return vec2(0.);
  float k=clamp(s/len,0.,1.);
  // The meander grows from nothing where the channel leaves its parent, so the two join.
  float g=(.3+.7*smoothstep(0.,.18,k))*A;
  float a1=s/lam+ph,a2=s/(lam*.43)+ph*2.3;
  float c=g*(sin(a1)+.32*sin(a2)), dc=g*(cos(a1)/lam+.32*cos(a2)/(lam*.43));
  float w=mix(w0,w1,pow(k,.75))*(1.+.18*sin(s/(lam*.31)+ph*5.));
  float r=abs(n-c)/sqrt(1.+dc*dc)/w;
  // Past its head the channel closes; behind its start it is the parent's water.
  r=max(r,max(s-len,0.)/w*1.1);
  r=max(r,max(-s,0.)/w0*1.3);
  float d=mix(d0,d1,k)*(1.-.75*smoothstep(len*.8,len,s));
  // Steep banks near the top, a flat-ish bed: a gully, not a ditch.
  float prof=1.-smoothstep(.45,1.,r);
  prof=prof*prof*(3.-2.*prof);
  return vec2(d*mix(prof,1.-smoothstep(0.,1.,r),.35),1.-smoothstep(.6,2.6,r));
}
/* The centre line of a channel at s metres along it, as chan draws it (for where a branch leaves). */
vec2 along(vec2 S,float ang,float len,float A,float lam,float ph,float s){
  vec2 dir=vec2(cos(ang),sin(ang)),nr=vec2(-dir.y,dir.x);
  float k=clamp(s/len,0.,1.), g=(.3+.7*smoothstep(0.,.18,k))*A;
  return S+dir*s+nr*g*(sin(s/lam+ph)+.32*sin(s/(lam*.43)+ph*2.3));
}
/* The far gullies, beyond the network (chan above). */
void gully(vec2 p,vec2 S,float ang,float len,float w0,float w1,float d0,float d1,float A,float lam,float ph,inout float cut,inout float near){
  vec2 c=chan(p,S,ang,len,w0,w1,d0,d1,A,lam,ph);
  cut=max(cut,c.x); near=max(near,c.y);
}
/* The creek network (flatsNetwork below), in tChan as one list of texels, 1024 to a row: pieces of creek of
   up to 12 segments (a box, then where their points start and how many), a grid of 64 m cells (where each
   cell's list of pieces starts and how long it is), the lists, and the points (x, z, width to the top of
   the banks, depth). Each ground point looks only at the pieces listed in its cell. */
uniform sampler2D tChan; uniform vec4 uNetGrid,uNetAt;
vec4 netT(int k){ return texelFetch(tChan,ivec2(k%1024,k/1024),0); }
void network(vec2 p,inout float cut,inout float near){
  ivec2 c=ivec2(floor((p-uNetGrid.xy)/uNetGrid.z));
  int n=int(uNetGrid.w);
  if(c.x<0||c.y<0||c.x>=n||c.y>=n) return;
  vec4 cell=netT(int(uNetAt.y)+c.y*n+c.x);
  for(int m=0;m<64;m++){
    if(m>=int(cell.y)) break;
    int pc=int(netT(int(uNetAt.z)+int(cell.x)+m).x);
    vec4 bb=netT(int(uNetAt.x)+2*pc);
    if(p.x<bb.x||p.y<bb.y||p.x>bb.z||p.y>bb.w) continue;
    vec4 sc=netT(int(uNetAt.x)+2*pc+1);
    int s0=int(uNetAt.w)+int(sc.x);
    vec4 A=netT(s0);
    for(int k=1;k<13;k++){
      if(k>=int(sc.y)) break;
      vec4 B=netT(s0+k);
      vec2 ab=B.xy-A.xy; float t=clamp(dot(p-A.xy,ab)/max(dot(ab,ab),1e-4),0.,1.);
      float d=length(p-A.xy-ab*t);
      vec2 wd=mix(A.zw,B.zw,t);
      /* No groove narrower than about two of the solver's 1.6 m cells: a narrower one is drawn that wide and
         as much shallower (the same hollow, spread), so a creek's head and its runnels fade by shallowing.
         Narrower, the cells caught it only where their centres fell in it, and it showed as a dotted line. */
      wd=vec2(max(wd.x,3.4),wd.y*min(wd.x/3.4,1.));
      float r=d/(.5*wd.x);
      if(r<1.6){
        /* Banks with an edge at the top, so the bank facing the sun is lit and the other shaded (a soft V
           all the way across read as a raised tube from the air), steeper on the gullies; a rounded bed. */
        float steep=smoothstep(8.,40.,wd.x);
        /* The bank spans at least two of the solver's 1.6 m cells: a sharper one shows the cells, as
           stitches along both banks. */
        float prof=1.-smoothstep(clamp(1.-6.4/wd.x,.05,mix(.3,.5,steep)),1.,r);
        prof=prof*prof*(3.-2.*prof);
        cut=max(cut,wd.y*prof);
        /* Mud on the banks and bed, not outside them: a dark band beyond the banks reads as the shadow of
           something raised. Less in the shallowest (a faint runnel drawn as a dark line reads as a scratch). */
        near=max(near,(1.-smoothstep(.75,1.05,r))*smoothstep(.02,.25,wd.y));
      }
      A=B;
    }
  }
}
void main(){
  vec2 p=uMin+vUV*uSize;
  float x=p.x,z=p.y;
  /* The flats: a broad, very gentle slope down toward the inlet, with banks and basins over hundreds of
     metres (the higher, sandier banks dry first), swells over tens, and low bedforms over a few. */
  float big=fbm(p/520.+vec2(3.1,7.7),4)-.5, mid=fbm(p/110.+vec2(1.3,5.2),4)-.5, small=fbm(p/17.+vec2(9.,2.),3)-.5;
  float base=mix(.46,-.04,smoothstep(-1400.,300.,x));
  float hf=base+.95*big+.30*mid+.05*small;
  // Low bedforms across the flow, a few tens of metres apart, faint (megaripples seen from the air).
  vec2 wq=p+70.*vec2(fbm(p/130.,3),fbm(p/130.+4.,3));
  hf+=.022*sin(dot(wq,vec2(.94,.34))/(6.+3.*fbm(p/200.,2)))*smoothstep(.55,.75,fbm(p/160.+9.,3));
  /* Rills: the finest drainage, a few tens of centimetres deep, in branching lines down the slopes of the
     banks. Ridged noise stretched across the slope. */
  float rill=1.-abs(2.*fbm(vec2(p.x/34.,p.y/11.)+.6*vec2(fbm(p/60.,3),fbm(p/47.+2.,3)),4)-1.);
  hf-=.05*smoothstep(.9,.985,rill)*smoothstep(-.1,.25,big+.2);
  /* The channels: one drainage network (flatsNetwork), from gullies 60 m wide at the inlet to creeks a few
     metres wide at their heads. */
  float cut=0.,near=0.;
  network(p,cut,near);
  /* Further off, beyond the network, two broad gullies (seen from kilometres away only they show). */
  if(abs(z)>1100.){
    gully(p,vec2(900.,-1500.),3.3,2600.,150.,25.,4.5,1.,140.,320.,1.2,cut,near);
    gully(p,vec2(900.,1450.),3.0,2500.,140.,25.,4.5,1.,140.,300.,2.6,cut,near);
  }
  /* Mud settles in the hollows, along the creeks and on the inner flats; the higher banks are clean
     sand. */
  float mud=clamp(.5-1.4*(hf-base)+.55*near+.25*smoothstep(-300.,-1200.,x)+.25*(fbm(p/160.,3)-.5)+.1*(fbm(p/35.,3)-.5),0.,1.);
  float h=hf-cut;
  /* Toward the inlet the flats fall away into deeper water (x > 250 m here), beyond the gullies' mouths. */
  float ebb=smoothstep(110.,250.,x+110.*(fbm(vec2(z/300.,1.),3)-.5)+40.*(fbm(p/60.,3)-.5));
  h=mix(h,min(h,-2.4-5.*smoothstep(400.,1100.,x)),ebb);
  /* The outer bar, a kilometre and more out, where the sea's swell breaks: a long, low shoal across the
     inlet's mouth, broken by the channel through it. */
  float barX=1350.+120.*sin(z/700.)+80.*(fbm(vec2(z/260.,4.),3)-.5);
  float bar=exp(-pow((x-barX)/110.,2.))*(1.-.85*exp(-pow((z+250.)/260.,2.)));
  h=max(h,mix(-9.,-.15+.5*(fbm(p/150.,3)-.5),bar));
  h-=smoothstep(1600.,3200.,x)*14.;
  /* Two low barrier islands on the horizon to sea, with the inlet between them: a beach, dunes 8 to 18 m
     high grown with marram, and their tips running out into sand spits. */
  float veg=0.;
  for(int i=0;i<2;i++){
    float zc=i==0?3800.:-4300., halfL=i==0?2900.:3100., xc=i==0?1050.:1150.;
    float u=(z-zc)/halfL;
    float wid=230.*sqrt(max(1.-u*u,0.))+40.*(fbm(vec2(z/300.,float(i)*5.),3)-.5);
    float dx=abs(x-xc-60.*sin(z/900.));
    float isl=1.-smoothstep(wid,wid+180.,dx);
    if(isl>0.){
      float core=1.-smoothstep(wid*.15,wid*.85,dx);
      float dunes=core*(6.+12.*fbm(p/120.+float(i)*3.,4))*smoothstep(1.,.75,abs(u));
      float ih=mix(-2.5,1.4+dunes,isl);
      if(ih>h){ h=ih; mud=0.; veg=max(veg,core*smoothstep(2.,5.,ih)*(.35+.4*fbm(p/60.,3))); }
    }
  }
  /* The mainland, far behind: salt meadow rising above high water, then a green dike and flat farmland,
     a line on the horizon. */
  float coast=-3300.+250.*(fbm(vec2(z/900.,8.),3)-.5)+200.*sin(z/2300.);
  float land=smoothstep(coast+300.,coast-200.,x);
  if(land>0.){
    float meadow=mix(h,1.1+.25*fbm(p/50.,3),land);
    float dike=6.*exp(-pow((x-(coast-420.))/22.,2.));
    float polder=smoothstep(coast-430.,coast-520.,x)*(.6+.8*fbm(p/200.,3));
    h=max(meadow,dike+polder);
    veg=max(veg,land*(.45+.3*fbm(p/80.,3)));
    mud*=1.-land;
  }
  o=vec4(h,0.,veg,mud);
}`;
/* The creek network, grown once in the page and handed to the ground's shader as a texture (TERRAIN_U in
   js/world.js). Tidal creeks are a drainage tree: each only joins, never crosses, and narrows toward its
   head (TECHLOG 92; drawn as separate meandering strokes they crossed like an X). So the flats are a grid of
   points (24 m apart, each shifted a little at random) with a made-up height: rising inland, with broad
   lows and rises. From five mouths on the inlet the tree grows into the flats, always next into the lowest
   point it touches (as water floods them), so every point drains by one path to one mouth and the paths
   follow the lows. A point is on a creek where 10 or more points drain through it; the creek's width and
   depth grow with the square root of that area. Each branch runs from where it joins to its head, smoothed. */
let FLATS_NET=null;
function flatsNetwork(){
  if(FLATS_NET) return FLATS_NET;
  const S=24,X0=-1900,X1=420,Z0=-1150,Z1=1150,nx=Math.round((X1-X0)/S)+1,nz=Math.round((Z1-Z0)/S)+1,N=nx*nz;
  let seed=91; const rnd=()=>{ seed=(seed*16807)%2147483647; return seed/2147483647; };
  const hsh=(i,j)=>{ const v=Math.sin(i*127.1+j*311.7)*43758.5453; return v-Math.floor(v); };
  const vnoise=(x,z)=>{ const i=Math.floor(x),j=Math.floor(z),fx=x-i,fz=z-j,u=fx*fx*(3-2*fx),v=fz*fz*(3-2*fz);
    return (hsh(i,j)*(1-u)+hsh(i+1,j)*u)*(1-v)+(hsh(i,j+1)*(1-u)+hsh(i+1,j+1)*u)*v; };
  const fbm=(x,z)=>{ let a=.5,s=0; for(let o=0;o<4;o++){ s+=a*vnoise(x,z); x=x*2.03+17.1; z=z*2.03+9.7; a*=.5; } return s; };
  const px=new Float32Array(N),pz=new Float32Array(N),E=new Float32Array(N);
  for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){ const k=j*nx+i;
    px[k]=X0+i*S+(i>0&&i<nx-1?(rnd()-.5)*S*.6:0); pz[k]=Z0+j*S+(j>0&&j<nz-1?(rnd()-.5)*S*.6:0);
    E[k]=(X1-px[k])*.0009+.7*fbm(px[k]/520,pz[k]/520)+.3*fbm(px[k]/150+5,pz[k]/150)+.012*rnd(); }
  const par=new Int32Array(N).fill(-1),seen=new Uint8Array(N),order=[];
  // A binary heap of [key, node, from].
  const H=[]; const push=e=>{ H.push(e); let c=H.length-1; while(c>0){ const q=(c-1)>>1; if(H[q][0]<=H[c][0]) break; [H[q],H[c]]=[H[c],H[q]]; c=q; } };
  const pop=()=>{ const top=H[0],l=H.pop(); if(H.length){ H[0]=l; let c=0; for(;;){ const a=2*c+1,b=a+1; let m=c; if(a<H.length&&H[a][0]<H[m][0]) m=a; if(b<H.length&&H[b][0]<H[m][0]) m=b; if(m===c) break; [H[m],H[c]]=[H[c],H[m]]; c=m; } } return top; };
  for(const z of [-930,-420,150,620,1010]){ const j=Math.round((z-Z0)/S),k=j*nx+nx-1; push([-1,k,-2]); }
  const linked=(a,b)=>par[a]===b||par[b]===a;
  while(H.length){
    const [key,k,from]=pop(); if(seen[k]) continue;
    // A diagonal step may not cross a diagonal already in the tree.
    if(from>=0){ const fi=from%nx,fj=(from/nx)|0,ki=k%nx,kj=(k/nx)|0;
      if(fi!==ki&&fj!==kj&&linked(fj*nx+ki,kj*nx+fi)) continue; }
    seen[k]=1; par[k]=from>=0?from:-1; order.push(k);
    const i=k%nx,j=(k/nx)|0;
    for(let dj=-1;dj<=1;dj++)for(let di=-1;di<=1;di++){ if(!di&&!dj) continue; const a=i+di,b=j+dj; if(a<0||b<0||a>=nx||b>=nz) continue;
      const q=b*nx+a; if(!seen[q]) push([E[q]+(di&&dj?.004:0),q,k]); }
  }
  const area=new Float32Array(N).fill(1);
  for(let n=order.length-1;n>0;n--){ const k=order[n]; if(par[k]>=0) area[par[k]]+=area[k]; }
  const ON=10, kids=Array.from({length:N},()=>[]);
  for(const k of order) if(par[k]>=0&&area[k]>=ON) kids[par[k]].push(k);
  const width=a=>1.2+1.45*Math.sqrt(a), depth=a=>.22+.075*Math.sqrt(a);
  const branches=[];
  const walk=(start,first)=>{
    const pts=first>=0?[first]:[]; let k=start;
    for(;;){ pts.push(k); const c=kids[k]; if(!c.length) break; c.sort((a,b)=>area[b]-area[a]);
      for(let m=1;m<c.length;m++) walk(c[m],k); k=c[0]; }
    branches.push(pts);
  };
  for(const k of order) if(par[k]<0&&area[k]>=ON) walk(k,-1);
  /* Points along each branch. The tree's paths step from grid point to grid point, so each is smoothed over
     a stretch in proportion to its width (a gully sweeps, a creek wanders), its width with it; the main
     branches first, so a side branch can start from where its parent now runs. Then rounded off twice
     more, and the head drawn out to a point. */
  branches.sort((a,b)=>area[b[0]]-area[a[0]]);
  /* Bends at every size: the points are moved by a smooth field (tens of metres across, up to 9 m), the
     same for every branch at a place, so joins stay joined, and gentle enough (its slope well under 1)
     that it cannot fold two creeks across each other. The smaller creeks' width wanders along them too. */
  const warp=(x,z)=>[x+9*(2*fbm(x/110+31,z/110)-1)+2.2*(2*vnoise(x/36+7,z/36)-1),z+9*(2*fbm(x/110,z/110+17)-1)+2.2*(2*vnoise(x/36,z/36+3)-1)];
  const headLen=()=>45;
  /* The last stretch of a branch, from where it is still at its smallest width, narrows and shallows to
     nothing: width as the square root, depth straight down, over 45 m or so. */
  const shapeHead=st=>{
    const e=P.length-1; let s=0;
    for(let k=e;k>=st;k--){
      if(k<e) s+=Math.hypot(P[k][0]-P[k+1][0],P[k][1]-P[k+1][1]);
      const f=Math.min(s/45,1); if(f>=1) break;
      P[k][2]*=Math.sqrt(f); P[k][3]*=f;
    }
    for(let k=st;k<=e;k++){ const [x,z,w]=P[k], u=1-Math.min(Math.max((w-8)/12,0),1);
      P[k][2]=w*(1+u*.7*(vnoise(x/45+3,z/45+9)-.5)); const [wx,wz]=warp(x,z); P[k][0]=wx; P[k][1]=wz; }
  };
  /* In pieces of up to 12 segments, each with its box (out to where a creek's sides end). */
  const addPieces=(start,n)=>{
    for(let m=0;m<n-1;m+=12){
      const e=Math.min(m+12,n-1); let mn=[1e9,1e9],mx=[-1e9,-1e9];
      for(let k=start+m;k<=start+e;k++){ const [x,z,w]=P[k]; mn=[Math.min(mn[0],x-1.6*w),Math.min(mn[1],z-1.6*w)]; mx=[Math.max(mx[0],x+1.6*w),Math.max(mx[1],z+1.6*w)]; }
      B.push([mn[0],mn[1],mx[0],mx[1],start+m,e-m+1]);
    }
  };
  const sm=new Map(),dsp=new Map(),P=[],B=[];
  for(const br of branches){
    const raw=br.map(k=>[px[k],pz[k],area[k]]), n=raw.length;
    let q=raw.map((v,m)=>{
      if(m===0||m===n-1) return v.slice();
      const sg=Math.min(Math.max(width(v[2])/16,.8),4), R=Math.ceil(2*sg); let w=0,x=0,z=0,a=0;
      for(let o=-R;o<=R;o++){ const t=Math.min(Math.max(m+o,0),n-1),g=Math.exp(-o*o/(2*sg*sg)); w+=g; x+=g*raw[t][0]; z+=g*raw[t][1]; a+=g*Math.log(raw[t][2]); }
      return [x/w,z/w,Math.exp(a/w)];
    });
    // A side branch starts on its parent's line, at its own width.
    if(par[br[0]]>=0&&sm.has(br[0])) q[0]=[...sm.get(br[0]).slice(0,2),q[1][2]];
    /* Meanders. Smoothing leaves the wide gullies running straight for hundreds of metres; real ones swing
       from side to side every ten widths or so, by most of a width. The narrower creeks get their bends
       from the warp below (warp). A side branch is carried with its parent where it joins, letting go of
       that over five steps, so it stays joined (23 December). */
    const inh=par[br[0]]>=0&&dsp.has(br[0])?dsp.get(br[0]):[0,0];
    let ph=hsh(br[0]%nx,(br[0]/nx)|0)*6.2832;
    const dv=q.map((v,m)=>{
      if(m===0) return [0,0];
      const a=q[m-1],b=q[Math.min(m+1,n-1)],tx=b[0]-a[0],tz=b[1]-a[1],tl=Math.hypot(tx,tz)||1,w=width(v[2]);
      ph+=6.2832*Math.hypot(v[0]-a[0],v[1]-a[1])/(10*w);
      const u=Math.min(Math.max((w-6)/14,0),1),amp=.7*w*u*u*(3-2*u)*Math.min(1,m/4)*Math.min(1,(n-1-m)/3)*Math.sin(ph),keep=Math.max(0,1-m/5);
      return [-tz/tl*amp+inh[0]*keep,tx/tl*amp+inh[1]*keep];
    });
    q.forEach((v,m)=>{ v[0]+=dv[m][0]; v[1]+=dv[m][1]; });
    br.forEach((k,m)=>{ if(m>0){ sm.set(k,q[m]); dsp.set(k,dv[m]); } });
    if(par[br[0]]<0) q.unshift([q[0][0]+300,q[0][1],q[0][2]]);
    /* The head runs on for three more steps, bending a little, at the smallest width: below, it then narrows
       and shallows to nothing over that stretch (a blunt end reads as something lying on the sand). */
    { const last=q[q.length-1],prev=q[q.length-2]||[last[0]+1,last[1],last[2]];
      let dx=last[0]-prev[0],dz=last[1]-prev[1]; const l=Math.hypot(dx,dz)||1; dx*=S/l; dz*=S/l;
      let [x,z]=last;
      for(let e=0;e<3;e++){ const b=(rnd()-.5)*.7,c=Math.cos(b),sn=Math.sin(b); [dx,dz]=[dx*c-dz*sn,dx*sn+dz*c]; x+=dx; z+=dz; q.push([x,z,1]); } }
    for(let it=0;it<2;it++){ const r=[q[0]]; for(let m=0;m<q.length-1;m++){ const a=q[m],b=q[m+1];
      if(m>0) r.push([.75*a[0]+.25*b[0],.75*a[1]+.25*b[1],.75*a[2]+.25*b[2]]);
      r.push([.25*a[0]+.75*b[0],.25*a[1]+.75*b[1],.25*a[2]+.75*b[2]]); } r.push(q[q.length-1]); q=r; }
    const start=P.length;
    for(const [x,z,a] of q) P.push([x,z,width(a),depth(a)]);
    shapeHead(start);
    addPieces(start,q.length);
    /* Two or three faint runnels fan out from the head, as the creek gathers them. */
    if(P[P.length-1][2]<.2){
      const e=P.length-1; let k=e; while(k>start&&Math.hypot(P[k][0]-P[e][0],P[k][1]-P[e][1])<.55*headLen(start)) k--;
      const [x0,z0,w0,d0]=P[k]; let dx=P[e][0]-x0,dz=P[e][1]-z0; const l=Math.hypot(dx,dz)||1; dx/=l; dz/=l;
      const nr=2+(rnd()<.4?1:0);
      for(let f=0;f<nr;f++){
        let a=(f-(nr-1)/2)*.75+(rnd()-.5)*.35, x=x0,z=z0; const len=22+28*rnd(), st=len/8, s0=P.length;
        for(let m=0;m<=8;m++){ const t=m/8;
          P.push([x,z,Math.max(.55*w0,1.)*(1-t)*(1-t*.3),.45*d0*(1-t)]);
          a+=(rnd()-.5)*.8; const c=Math.cos(a),sn=Math.sin(a); x+=(dx*c-dz*sn)*st; z+=(dx*sn+dz*c)*st; }
        addPieces(s0,9);
      }
    }
  }
  /* The grid of 64 m cells over the network, and which pieces' boxes reach into each. */
  const G=64,gx0=X0-400,gz0=Z0-400,gn=Math.ceil(Math.max(X1+700-gx0,Z1+400-gz0)/G),lists=Array.from({length:gn*gn},()=>[]);
  B.forEach((b,i)=>{ for(let j=Math.max(0,Math.floor((b[1]-gz0)/G));j<=Math.min(gn-1,Math.floor((b[3]-gz0)/G));j++)
    for(let c=Math.max(0,Math.floor((b[0]-gx0)/G));c<=Math.min(gn-1,Math.floor((b[2]-gx0)/G));c++) lists[j*gn+c].push(i); });
  const flat=[],cells=[]; for(const l of lists){ cells.push([flat.length,Math.min(l.length,64)]); flat.push(...l.slice(0,64)); }
  const at=[0,2*B.length]; at.push(at[1]+cells.length); at.push(at[2]+flat.length);
  const W=1024,rows=Math.ceil((at[3]+P.length)/W),d=new Float32Array(W*rows*4);
  B.forEach((b,i)=>{ d.set(b.slice(0,4),(2*i)*4); d.set([b[4],b[5],0,0],(2*i+1)*4); });
  cells.forEach((c,i)=>d.set([c[0],c[1],0,0],(at[1]+i)*4));
  flat.forEach((v,i)=>{ d[(at[2]+i)*4]=v; });
  P.forEach((p,k)=>d.set(p,(at[3]+k)*4));
  FLATS_NET={tex:null,data:d,W,rows,at,grid:[gx0,gz0,G,gn],pieces:B.length,points:P.length,most:Math.max(...lists.map(l=>l.length))};
  return FLATS_NET;
}
function flatsUniforms(){
  const n=flatsNetwork();
  if(!n.tex) n.tex=makeTex(n.W,n.rows,{fmt:'RGBA32F',filter:'nearest',data:n.data});
  return {tChan:n.tex,uNetGrid:n.grid,uNetAt:n.at};
}
