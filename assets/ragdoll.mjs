import {createResidentRagdollGPU} from './physics-webgpu.mjs';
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
// Non-adjacent joint spheres are approximate collision proxies, not
// a full capsule or triangle-mesh collision system.
export function separateSpheres(a,b,minimum){
 const d=dist(a,b);if(d>=minimum)return 0;
 const dir=d>1e-8?b.map((x,k)=>(x-a[k])/d):[1,0,0],depth=minimum-d;
 for(let k=0;k<3;k++){a[k]-=dir[k]*depth*.5;b[k]+=dir[k]*depth*.5;}
 return depth;
}
// Sphere versus expanded static AABB. The expanded box is conservative
// near corners. Return the axis and depth of the minimum exit.
export function resolveProxyBox(p,r,box){
 const lo=box.min.map(x=>x-r),hi=box.max.map(x=>x+r);
 if(p.some((x,i)=>x<=lo[i]||x>=hi[i]))return null;
 let axis=0,depth=Infinity,sign=0;
 for(let k=0;k<3;k++){
  const a=p[k]-lo[k],b=hi[k]-p[k];
  if(a<depth){axis=k;depth=a;sign=-1;}
  if(b<depth){axis=k;depth=b;sign=1;}
 }
 p[axis]=sign<0?lo[axis]:hi[axis];
 return {axis,depth,sign};
}
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const clamp01=x=>Math.max(0,Math.min(1,x));
// Closest points on two finite segments, including parallel and degenerate cases.
export function closestSegments(a,b,c,d){
 const u=sub(b,a),v=sub(d,c),w=sub(a,c);
 const A=dot(u,u),B=dot(u,v),C=dot(v,v),D=dot(u,w),E=dot(v,w);
 let s=0,t=0;
 if(A<1e-12&&C<1e-12){}
 else if(A<1e-12)t=clamp01(E/C);
 else if(C<1e-12)s=clamp01(-D/A);
 else{
  const den=A*C-B*B;s=den>1e-12?clamp01((B*E-C*D)/den):0;
  t=(B*s+E)/C;
  if(t<0){t=0;s=clamp01(-D/A);}else if(t>1){t=1;s=clamp01((B-D)/A);}
 }
 const p=a.map((x,i)=>x+s*u[i]),q=c.map((x,i)=>x+t*v[i]);
 return {s,t,p,q,distance:dist(p,q)};
}
export function separateCapsules(a,b,c,d,minimum){
 const hit=closestSegments(a,b,c,d),depth=minimum-hit.distance;
 if(depth<=0)return 0;
 let n=sub(hit.q,hit.p);
 if(hit.distance<1e-8){
  const u=sub(b,a),v=sub(d,c);
  n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
  if(Math.hypot(...n)<1e-8){const axis=Math.abs(u[0])<Math.abs(u[1])?[1,0,0]:[0,1,0];n=[u[1]*axis[2]-u[2]*axis[1],u[2]*axis[0]-u[0]*axis[2],u[0]*axis[1]-u[1]*axis[0]];}
 }
 const len=Math.hypot(...n);n=len>1e-8?n.map(x=>x/len):[0,0,1];
 const weights=[1-hit.s,hit.s,1-hit.t,hit.t],den=weights.reduce((s,x)=>s+x*x,0);
 [a,b,c,d].forEach((p,i)=>{const sign=i<2?-1:1;for(let k=0;k<3;k++)p[k]+=sign*n[k]*depth*weights[i]/den;});
 return depth;
}
export function createRagdoll(positions,impulse=[0,0,0],options={}){
 if(!Array.isArray(positions)||positions.length!==16||!positions.every(p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)))return null;
 const points=positions.map(p=>[...p]),h=1/120;
 const v=impulse.map(x=>Math.max(-5,Math.min(5,Number.isFinite(x)?x:0)));
 const prior=points.map((p,i)=>p.map((x,k)=>x-h*v[k]*(i===3?1.3:1)));
 const constraints=[...links,...braces].map(([i,j])=>[i,j,dist(points[i],points[j])]).filter(e=>e[2]>.001);
 if(constraints.length<links.length)return null;
 const hinges=[[4,5,6,25],[7,8,9,25],[10,11,12,20],[13,14,15,20]].map(([i,j,k,angle])=>[i,k,jointSpan(dist(points[i],points[j]),dist(points[j],points[k]),angle)]);
 const pairs=[];
 if(options.selfCollision){
  // Skip neighbors and two-hop joints that naturally share anatomy.
  const graph=Array.from({length:16},()=>new Set());
  for(const [i,j] of [...links,...braces]){graph[i].add(j);graph[j].add(i);}
  for(let i=0;i<16;i++)for(let j=i+1;j<16;j++){
   if(graph[i].has(j)||[...graph[i]].some(k=>graph[k].has(j)))continue;
   pairs.push([i,j,Math.min(radius[i]+radius[j],dist(points[i],points[j]))]);
  }
 }
 const capsulePairs=[];
 if(options.capsuleCollision){
  const segments=links.filter(([i,j])=>i>=4&&j>=4||i===0&&j===1||i===1&&j===2);
  for(let i=0;i<segments.length;i++)for(let j=i+1;j<segments.length;j++){
   const [a,b]=segments[i],[c,d]=segments[j];
   if([a,b].some(x=>x===c||x===d))continue;
   const r1=(a===0||a===1)?.085:.042,r2=(c===0||c===1)?.085:.042;
   const rest=closestSegments(points[a],points[b],points[c],points[d]).distance;
   const minimum=Math.min(r1+r2,rest);if(minimum>.005)capsulePairs.push([a,b,c,d,minimum]);
  }
 }
 const boxes=Array.isArray(options.boxes)?options.boxes:[],activeBoxes=boxes.filter(b=>b.min?.length===3&&b.max?.length===3&&b.min.every(Number.isFinite)&&b.max.every(Number.isFinite)&&b.min.every((x,i)=>x<=b.max[i]));
 let accumulator=0,steps=0,groundContacts=0,selfContacts=0,propContacts=0,capsuleContacts=0;
 function substep(terrain){
  steps++;groundContacts=0;
  for(let i=0;i<points.length;i++){
   const p=points[i],old=prior[i];
   for(let k=0;k<3;k++){const x=p[k];p[k]+=(p[k]-old[k])*.985+(k===1?-9.81*h*h:0);old[k]=x;}
  }
  const touching=new Set(),selfTouching=new Set(),propTouching=new Map(),capsuleTouching=new Set();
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
   for(let k=0;k<capsulePairs.length;k++){
    const [a,b,c,d,min]=capsulePairs[k];
    if(separateCapsules(points[a],points[b],points[c],points[d],min)>1e-6)capsuleTouching.add(k);
   }
   for(const [i,j,min] of pairs)if(separateSpheres(points[i],points[j],min)>1e-6)selfTouching.add(i*16+j);
   for(let i=0;i<points.length;i++){
    for(let j=0;j<activeBoxes.length;j++){
     if(options.isBoxActive&&!options.isBoxActive(activeBoxes[j].id))continue;
     const hit=resolveProxyBox(points[i],radius[i],activeBoxes[j]);
     if(hit)propTouching.set(i*activeBoxes.length+j,{i,axis:hit.axis,sign:hit.sign});
    }
    const p=points[i],floor=terrain(p[0],p[2])+radius[i];
    if(Number.isFinite(floor)&&p[1]<floor){p[1]=floor;touching.add(i);}
   }
  }
  for(const i of touching){
   const p=points[i],old=prior[i];old[1]=p[1];old[0]+=(p[0]-old[0])*.42;old[2]+=(p[2]-old[2])*.42;
  }
  for(const {i,axis,sign} of propTouching.values()){const p=points[i],old=prior[i];if((p[axis]-old[axis])*sign<0)old[axis]=p[axis];}
  groundContacts=touching.size;selfContacts=selfTouching.size;propContacts=propTouching.size;capsuleContacts=capsuleTouching.size;
 }
 function advance(dt,terrain=()=>0){
  accumulator+=Math.max(0,Math.min(.05,Number.isFinite(dt)?dt:0));
  let n=0;while(accumulator+1e-10>=h&&n<6){substep(terrain);accumulator=Math.max(0,accumulator-h);n++;}
  return n;
 }
 function stats(){return {joints:points.length,constraints:constraints.length,angleLimits:hinges.length,maxSpanViolation:Math.max(0,...hinges.map(([i,j,min])=>min-dist(points[i],points[j]))),steps,groundContacts,selfPairs:pairs.length,selfContacts,propContacts,capsulePairs:capsulePairs.length,capsuleContacts,maxCapsuleOverlap:Math.max(0,...capsulePairs.map(([a,b,c,d,min])=>min-closestSegments(points[a],points[b],points[c],points[d]).distance)),maxSelfOverlap:Math.max(0,...pairs.map(([i,j,min])=>min-dist(points[i],points[j]))),maxLengthError:Math.max(...constraints.map(([i,j,len])=>Math.abs(dist(points[i],points[j])-len)))};}
 function snapshot(){
  const state=new Float32Array(128);
  for(let i=0;i<16;i++)state.set([...points[i],radius[i],...prior[i],0],i*8);
  return {state,steps};
 }
 function activeProps(){return activeBoxes.filter(b=>!options.isBoxActive||options.isBoxActive(b.id));}
 function fixture(){
  return {count:1,state:snapshot().state,constraints:[...constraints.map(([a,b,len])=>({a,b,len:Math.fround(len),minimum:0})),...hinges.map(([a,b,len])=>({a,b,len:Math.fround(len),minimum:1})),...pairs.filter(e=>e[2]>1e-6).map(([a,b,len])=>({a,b,len:Math.fround(len),minimum:2}))],capsulePairs:capsulePairs.map(([a,b,c,d,len])=>({a,b,c,d,len:Math.fround(len)})),boxes:activeProps().map(b=>({min:[...b.min],max:[...b.max]}))};
 }
 function adopt(s){
  for(let i=0;i<16;i++){points[i].splice(0,3,...s.state.subarray(i*8,i*8+3));prior[i].splice(0,3,...s.state.subarray(i*8+4,i*8+7));}
  steps=s.steps;accumulator=0;groundContacts=s.metrics?.grounded??0;selfContacts=s.metrics?.selfOverlaps??0;propContacts=0;capsuleContacts=0;
 }
 return {points,advance,stats,snapshot,fixture,activeProps,adopt};
}
// The CPU rig retains the last valid snapshot; no concurrent simulation.
export function createHybridRagdoll(positions,impulse,options={}){
 const cpu=createRagdoll(positions,impulse,options);if(!cpu)return null;
 const open=options.openGPU??createResidentRagdollGPU,clock=options.clock??(()=>globalThis.performance?.now()??Date.now());
 const f=cpu.fixture(),props=cpu.activeProps().map(b=>b.id);
 let session=null,backend='initializing',pending=false,disposed=false,reason=null,acc=0,submitted=0,seed=true,started=0,dropped=0;
 function fallback(e){reason=String(e?.message??e);backend='cpu';session?.dispose();session=null;pending=false;acc=0;}
 Promise.resolve().then(()=>open(f)).then(s=>{if(disposed||backend!=='initializing'){s?.dispose();return;}if(!s){fallback('WebGPU unavailable');return;}session=s;backend='gpu';},e=>{if(!disposed)fallback(e);});
 function advance(dt,terrain){
  if(disposed)return 0;
  if(backend==='gpu'||backend==='initializing'){
   const active=cpu.activeProps();
   if(active.length!==props.length||active.some((b,i)=>b.id!==props[i]))fallback('scene colliders changed');
  }
  if(backend!=='gpu')return cpu.advance(dt,terrain);
  if(pending&&clock()-started>250){fallback('ragdoll readback timeout');return cpu.advance(dt,terrain);}
  const total=acc+Math.max(0,Math.min(.05,Number.isFinite(dt)?dt:0));dropped+=Math.max(0,total-.05);acc=Math.min(.05,total);
  if(pending)return 0;
  const n=Math.min(6,Math.floor((acc+1e-10)*120));if(!n)return 0;
  acc=Math.max(0,acc-n/120);pending=true;started=clock();submitted+=n;
  const active=session,initial=seed?cpu.snapshot():null;seed=false;
  Promise.resolve().then(()=>active.step(n,initial)).then(s=>{
   if(disposed||backend!=='gpu')return;
   cpu.adopt(s);pending=false;
  },e=>{if(!disposed&&backend==='gpu')fallback(e);});
  return n;
 }
 function dispose(){if(disposed)return;disposed=true;session?.dispose();session=null;pending=false;backend='disposed';}
 return {points:cpu.points,advance,dispose,stats:()=>({...cpu.stats(),backend,reason,pending,submitted,droppedSeconds:dropped})};
}
export function createRagdollReview(T,scene,options={}){
 let sim=null,age=0;
 const lineGeo=new T.BufferGeometry(),pointGeo=new T.BufferGeometry();
 const linePos=new T.BufferAttribute(new Float32Array(links.length*6),3).setUsage(T.DynamicDrawUsage);
 const jointPos=new T.BufferAttribute(new Float32Array(16*3),3).setUsage(T.DynamicDrawUsage);
 lineGeo.setAttribute('position',linePos);pointGeo.setAttribute('position',jointPos);
 const lineMat=new T.LineBasicMaterial({color:0xffbf80,transparent:true,opacity:.85});
 const jointMat=new T.PointsMaterial({color:0xffdfab,size:.075,transparent:true,opacity:.85});
 const line=new T.LineSegments(lineGeo,lineMat),joints=new T.Points(pointGeo,jointMat);
 line.frustumCulled=joints.frustumCulled=false;scene.add(line,joints);
 function reset(){sim?.dispose?.();sim=null;age=0;line.visible=joints.visible=false;}
 reset();
 function spawn(pose,impulse){reset();sim=(options.gpu?createHybridRagdoll:createRagdoll)(pose,impulse,options);return Boolean(sim);}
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
