// Debug ragdoll: distance-constrained particle rig. No skinned mesh replacement.
export const RAGDOLL_JOINTS=['Hips','Torso','Neck','Head','UpperArmL','LowerArmL','PalmL','UpperArmR','LowerArmR','PalmR','UpperLegL','LowerLegL','FootL','UpperLegR','LowerLegR','FootR'];
const links=[[0,1],[1,2],[2,3],[1,4],[4,5],[5,6],[1,7],[7,8],[8,9],[0,10],[10,11],[11,12],[0,13],[13,14],[14,15]];
const braces=[[4,7],[10,13],[0,4],[0,7],[1,10],[1,13]];
const radius=RAGDOLL_JOINTS.map((_,i)=>i===3?.09:i===0||i===1?.08:.045);
const dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
// Minimum interior angle for elbows and knees, represented as a minimum
// endpoint separation. This does not enforce a one-axis anatomical hinge.
export function jointSpan(l1,l2,degrees){
 const theta=Math.max(0,Math.min(180,degrees))*Math.PI/180;
 return Math.sqrt(Math.max(0,l1*l1+l2*l2-2*l1*l2*Math.cos(theta)));
}
export function ragdollBlend(age){
 if(!Number.isFinite(age)||age<0||age>=3)return 0;
 return Math.min(1,age/.12,(3-age)/.65);
}
export function createRagdoll(positions,impulse=[0,0,0]){
 if(!Array.isArray(positions)||positions.length!==16||!positions.every(p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)))return null;
 const points=positions.map(p=>[...p]),h=1/120;
 const v=impulse.map(x=>Math.max(-5,Math.min(5,Number.isFinite(x)?x:0)));
 const prior=points.map((p,i)=>p.map((x,k)=>x-h*v[k]*(i===3?1.3:1)));
 const constraints=[...links,...braces].map(([i,j])=>[i,j,dist(points[i],points[j])]).filter(e=>e[2]>.001);
 if(constraints.length<links.length)return null;
 const hinges=[[4,5,6,25],[7,8,9,25],[10,11,12,20],[13,14,15,20]].map(([i,j,k,angle])=>[i,k,jointSpan(dist(points[i],points[j]),dist(points[j],points[k]),angle)]);
 let accumulator=0,steps=0,groundContacts=0;
 function substep(terrain){
  steps++;groundContacts=0;
  for(let i=0;i<points.length;i++){
   const p=points[i],old=prior[i];
   for(let k=0;k<3;k++){const x=p[k];p[k]+=(p[k]-old[k])*.985+(k===1?-9.81*h*h:0);old[k]=x;}
  }
  const touching=new Set();
  for(let pass=0;pass<10;pass++){
   for(const [i,j,len] of constraints){
    const a=points[i],b=points[j],d=dist(a,b);if(d<1e-8)continue;
    const s=(d-len)/(2*d);
    for(let k=0;k<3;k++){const x=(b[k]-a[k])*s;a[k]+=x;b[k]-=x;}
   }
   for(const [i,j,min] of hinges){
    const a=points[i],b=points[j],d=dist(a,b);
    if(d>=min)continue;
    const dir=d>1e-8?b.map((x,k)=>(x-a[k])/d):[1,0,0];
    const correction=(min-d)*.5;
    for(let k=0;k<3;k++){a[k]-=dir[k]*correction;b[k]+=dir[k]*correction;}
   }
   for(let i=0;i<points.length;i++){
    const p=points[i],floor=terrain(p[0],p[2])+radius[i];
    if(Number.isFinite(floor)&&p[1]<floor){p[1]=floor;touching.add(i);}
   }
  }
  for(const i of touching){
   const p=points[i],old=prior[i];old[1]=p[1];old[0]+=(p[0]-old[0])*.42;old[2]+=(p[2]-old[2])*.42;
  }
  groundContacts=touching.size;
 }
 function advance(dt,terrain=()=>0){
  accumulator+=Math.max(0,Math.min(.05,Number.isFinite(dt)?dt:0));
  let n=0;while(accumulator+1e-10>=h&&n<6){substep(terrain);accumulator=Math.max(0,accumulator-h);n++;}
  return n;
 }
 function stats(){return {joints:points.length,constraints:constraints.length,angleLimits:hinges.length,maxSpanViolation:Math.max(0,...hinges.map(([i,j,min])=>min-dist(points[i],points[j]))),steps,groundContacts,maxLengthError:Math.max(...constraints.map(([i,j,len])=>Math.abs(dist(points[i],points[j])-len)))};}
 return {points,advance,stats};
}
export function createRagdollReview(T,scene){
 let sim=null,age=0;
 const lineGeo=new T.BufferGeometry(),pointGeo=new T.BufferGeometry();
 const linePos=new T.BufferAttribute(new Float32Array(links.length*6),3).setUsage(T.DynamicDrawUsage);
 const jointPos=new T.BufferAttribute(new Float32Array(16*3),3).setUsage(T.DynamicDrawUsage);
 lineGeo.setAttribute('position',linePos);pointGeo.setAttribute('position',jointPos);
 const lineMat=new T.LineBasicMaterial({color:0xffbf80,transparent:true,opacity:.85});
 const jointMat=new T.PointsMaterial({color:0xffdfab,size:.075,transparent:true,opacity:.85});
 const line=new T.LineSegments(lineGeo,lineMat),joints=new T.Points(pointGeo,jointMat);
 line.frustumCulled=joints.frustumCulled=false;scene.add(line,joints);
 function reset(){sim=null;age=0;line.visible=joints.visible=false;}
 reset();
 function spawn(pose,impulse){reset();sim=createRagdoll(pose,impulse);return Boolean(sim);}
 function step(dt,terrain){
  if(!sim)return;
  age+=Math.max(0,Math.min(.1,dt));if(age>=3){reset();return;}
  sim.advance(dt,terrain);
  for(let i=0;i<links.length;i++){const [a,b]=links[i];linePos.setXYZ(i*2,...sim.points[a]);linePos.setXYZ(i*2+1,...sim.points[b]);}
  for(let i=0;i<16;i++)jointPos.setXYZ(i,...sim.points[i]);
  linePos.needsUpdate=jointPos.needsUpdate=true;
  line.visible=joints.visible=true;lineMat.opacity=jointMat.opacity=.85*Math.min(1,(3-age)*2);
 }
 return {spawn,step,reset,pose:()=>sim?{points:sim.points,weight:ragdollBlend(age)}:null,stats:()=>sim?{active:true,age,...sim.stats()}:{active:false},dispose(){reset();scene.remove(line,joints);lineGeo.dispose();pointGeo.dispose();lineMat.dispose();jointMat.dispose();}};
}
