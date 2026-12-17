'use strict';
// Local axes are span, height, and bill-forward. The same mesh and wing pose
// draw the bird and its sunlight silhouette. Dimensions are in metres.
function buildPelicanMesh(){
  const vertices=[],mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
  const mantle=[.20,.17,.145],scapular=[.31,.29,.26],belly=[.12,.105,.095];
  const dark=[.054,.044,.038],neck=[.28,.154,.10],ivory=[.77,.69,.51],crown=[.79,.65,.35];
  function vertex(p,n,c){return [...p,...n,...c];}
  function quad(a,b,c,d){vertices.push(...a,...b,...c,...a,...c,...d);}
  // Elliptical cross-sections form a continuous back, tucked neck and tapered bill.
  function loft(sections,top,under,offset=0){
    const rings=[],count=20;
    for(let i=0;i<sections.length;i++){
      const [z,y,rx,ry]=sections[i],prev=sections[Math.max(0,i-1)],next=sections[Math.min(sections.length-1,i+1)];
      const ring=[];
      for(let k=0;k<count;k++){
        const angle=k*2*Math.PI/count,cs=Math.cos(angle),sn=Math.sin(angle);
        const p=[offset+rx*cs,y+ry*sn,z];
        const along=[(next[2]-prev[2])*cs,next[1]-prev[1]+(next[3]-prev[3])*sn,next[0]-prev[0]];
        const normal=vnorm(vcross([-rx*sn,ry*cs,0],along));
        ring.push(vertex(p,normal,mix(under,top,Math.max(0,Math.min(1,.49+.57*sn)))));
      }
      rings.push(ring);
    }
    for(let i=1;i<rings.length;i++)for(let k=0;k<count;k++){
      const j=(k+1)%count;quad(rings[i-1][k],rings[i-1][j],rings[i][j],rings[i][k]);
    }
  }
  loft([[-.57,-.028,.008,.008],[-.43,-.005,.075,.034],[-.28,.022,.113,.087],[-.12,.016,.149,.133],[.05,-.004,.147,.15],[.17,-.01,.106,.12],[.22,.026,.051,.071],[.23,.038,.002,.004]],mantle,belly);
  loft([[-.072,.097,.014,.025],[.006,.117,.069,.067],[.116,.143,.082,.077],[.215,.166,.069,.069],[.274,.177,.044,.047],[.288,.174,.004,.007]],neck,ivory);
  loft([[.111,.18,.005,.025],[.165,.206,.063,.073],[.237,.214,.078,.078],[.30,.206,.061,.058],[.336,.197,.039,.034],[.348,.195,.006,.009]],crown,ivory);
  loft([[.268,.179,.029,.024],[.315,.184,.05,.027],[.47,.173,.037,.023],[.61,.153,.021,.017],[.689,.141,.01,.011],[.704,.126,.002,.004]],[.53,.46,.38],[.30,.235,.19]);
  loft([[.258,.155,.02,.023],[.307,.146,.048,.028],[.40,.139,.046,.030],[.545,.142,.026,.015],[.664,.137,.005,.005]],[.37,.24,.17],[.285,.124,.08]);
  for(const side of [-1,1]){
    loft([[.255,.226,.002,.003],[.266,.226,.006,.009],[.277,.226,.002,.003]],dark,dark,side*.072);
    loft([[-.404,-.076,.004,.006],[-.35,-.065,.018,.013],[-.23,-.058,.016,.012],[-.2,-.046,.005,.006]],dark,dark,side*.052);
  }
  const stations=[[.065,.16,-.16,.045],[.18,.16,-.225,.062],[.37,.18,-.225,.095],[.55,.184,-.18,.094],[.71,.134,-.14,.065],[.84,.06,-.105,.029],[.91,.0,-.074,.005]];
  function section(s){
    let i=0;while(i<stations.length-2&&s>stations[i+1][0])i++;
    const a=stations[i],b=stations[i+1],k=Math.max(0,Math.min(1,(s-a[0])/(b[0]-a[0])));
    return mix(a,b,k);
  }
  function surface(s,z){const [,front,back,y]=section(s),t=Math.max(0,Math.min(1,(z-back)/(front-back)));return y+.029*Math.sin(t*Math.PI);}
  // Asymmetric vanes have a gently crowned shaft, a rounded shoulder and a
  // narrowing free tip. Overlap at the roots, leave slots between primaries.
  function feather(side,start,end,width,color,layer,wing=true){
    const dx=end[0]-start[0],dz=end[1]-start[1],len=Math.hypot(dx,dz);
    let prev;
    for(const [t,wide] of [[0,.16],[.18,.82],[.52,1],[.82,.70],[.96,.30],[1,.025]]){
      const x=start[0]+t*dx,z=start[1]+t*dz;
      const row=[-1,0,1].map(edge=>{
        const w=wide*width*edge*(edge<0?.78:1);
        const s=x-dz/len*w,f=z+dx/len*w;
        const y=(wing?surface(s,f):.002-.04*t)+layer+(edge===0?.0045:0)-t*t*.022;
        return vertex([side*s,y,f],[0,1,.08],mix(color,scapular,edge===0?.13:.015));
      });
      if(prev){quad(prev[0],prev[1],row[1],row[0]);quad(prev[1],prev[2],row[2],row[1]);}prev=row;
    }
  }
  for(const side of [-1,1]){
    let prev;
    for(const [s,front,back,y] of stations){
      const ring=Array.from({length:14},(_,k)=>{
        const a=k*2*Math.PI/14,t=(1+Math.cos(a))*.5,z=back+(front-back)*t;
        const normal=vnorm([side*(s>.55?.18:-.08),Math.sin(a),Math.cos(a)*.36]);
        return vertex([side*s,y+Math.sin(a)*.029,z],normal,mix(mantle,scapular,t*.60));
      });
      if(prev)for(let k=0;k<14;k++){const j=(k+1)%14;quad(prev[k],prev[j],ring[j],ring[k]);}prev=ring;
    }
    for(let n=0;n<13;n++){
      const s=.12+n*.04,[,front,back]=section(s);
      feather(side,[s,front*.40],[s+.045,back-.052-.013*Math.sin(n*.48)],.030,mix(dark,mantle,n/26),.004);
      feather(side,[s-.008,front*.62],[s+.038,back*.66],.033,mix(scapular,mantle,(n%3)*.16),.013);
    }
    const tips=[[.74,-.244],[.855,-.224],[.954,-.190],[1.023,-.132],[1.057,-.068],[1.045,-.005],[.997,.041]];
    tips.forEach(([x,z],i)=>feather(side,[.52+i*.031,-.065+i*.032],[x,z],.053-i*.0022,mix(dark,mantle,.08+i*.026),.006+i*.0007));
    for(let i=0;i<4;i++)feather(side,[.012+i*.014,-.25],[.025+i*.026,-.537+i*.012],.022,mantle,.014+i*.001,false);
    for(let i=0;i<4;i++)feather(side,[.057+i*.013,.090],[.092+i*.019,-.252+i*.013],.023,scapular,.050+i*.002);
  }
  return new Float32Array(vertices);
}
