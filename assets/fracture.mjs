import {createFragmentGPUSession} from './physics-webgpu.mjs';
import {createPhysicsWorkerBridge,browserPhysicsWorker,missionTerrainHeight} from './physics-worker-client.mjs';
// Deterministic surface fracture: assign complete triangles to spatial bins.
 // This preserves the original outer surface but does not create interior cut faces.
export function partitionTriangles(vertices,indices,bins=2){
 if(!Array.isArray(vertices)||!vertices.length||!vertices.every(p=>p.length===3&&p.every(Number.isFinite))||!Array.isArray(indices)||indices.length%3||!indices.every(i=>Number.isInteger(i)&&i>=0&&i<vertices.length))return [];
 bins=Math.max(1,Math.min(3,Math.floor(Number.isFinite(bins)?bins:2)));
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
 for(const p of vertices)for(let k=0;k<3;k++){min[k]=Math.min(min[k],p[k]);max[k]=Math.max(max[k],p[k]);}
 const buckets=new Map();
 for(let i=0;i<indices.length;i+=3){
  const tri=indices.slice(i,i+3),center=[0,1,2].map(k=>tri.reduce((s,j)=>s+vertices[j][k],0)/3);
  const key=center.map((v,k)=>Math.min(bins-1,Math.max(0,Math.floor((v-min[k])/(max[k]-min[k]||1)*bins)))).join(':');
  if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(i/3);
 }
 return [...buckets.values()].map(triangles=>{
  const ids=triangles.flatMap(i=>indices.slice(i*3,i*3+3));
  const unique=[...new Set(ids)],center=[0,1,2].map(k=>unique.reduce((s,j)=>s+vertices[j][k],0)/unique.length);
  return {triangles,indices:ids,center};
 });
}
// Convex closed surface split along one axis. Input must be outward-wound.
// A quantized edge audit rejects open or non-manifold output; arbitrary
// concave meshes, holes and multiple cap loops are outside this prototype.
const diff=(a,b)=>a.map((v,k)=>v-b[k]);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const key=p=>p.map(v=>Math.round(v*1e7)).join(':');
export function auditClosed(tris){
 const edges=new Map();let volume=0;
 for(const [a,b,c] of tris){
  if(Math.hypot(...cross(diff(b,a),diff(c,a)))<1e-10)continue;
  const n=cross(b,c);volume+=(a[0]*n[0]+a[1]*n[1]+a[2]*n[2])/6;
  for(const [p,q] of [[a,b],[b,c],[c,a]]){
   const u=key(p),v=key(q);if(u===v)continue;
   const k=u<v?u+'|'+v:v+'|'+u,s=edges.get(k)??[0,0];
   s[0]++;s[1]+=u<v?1:-1;edges.set(k,s);
  }
 }
 return {closed:edges.size>0&&[...edges.values()].every(([n,b])=>n===2&&b===0),volume,edges:edges.size};
}
export function splitConvex(vertices,indices,axis=0,fraction=.47){
 if(![0,1,2].includes(axis)||!Number.isFinite(fraction)||fraction<=0||fraction>=1||!Array.isArray(vertices)||!vertices.length||!vertices.every(p=>p.length===3&&p.every(Number.isFinite))||!Array.isArray(indices)||indices.length%3||!indices.every(i=>Number.isInteger(i)&&i>=0&&i<vertices.length))return null;
 const values=vertices.map(p=>p[axis]),lo=Math.min(...values),hi=Math.max(...values);
 if(hi-lo<1e-6)return null;
 let plane=lo+(hi-lo)*fraction;
 // Avoid slicing through a source vertex, including duplicated UV seams.
 if(values.some(v=>Math.abs(v-plane)<1e-7))plane+=(hi-lo)*.000137;
 if(values.some(v=>Math.abs(v-plane)<1e-7)||plane>=hi)return null;
 const source=[];for(let i=0;i<indices.length;i+=3){const tri=indices.slice(i,i+3).map(j=>vertices[j]);if(Math.hypot(...cross(diff(tri[1],tri[0]),diff(tri[2],tri[0])))>=1e-10)source.push(tri);}
 const original=auditClosed(source);if(!original.closed||original.volume<=1e-9)return null;
 const halves=[[],[]],boundary=new Map();
 for(const tri of source){
  for(let side=0;side<2;side++){
   const sign=side===0?1:-1,poly=[];
   for(let i=0;i<3;i++){
    const a=tri[i],b=tri[(i+1)%3],da=(a[axis]-plane)*sign,db=(b[axis]-plane)*sign;
    if(da>=0)poly.push(a);
    if((da>=0)!==(db>=0)){
     const u=da/(da-db),p=a.map((v,k)=>v+(b[k]-v)*u);p[axis]=plane;poly.push(p);boundary.set(key(p),p);
    }
   }
   for(let i=1;i+1<poly.length;i++)halves[side].push([poly[0],poly[i],poly[i+1]]);
  }
 }
 const ring=[...boundary.values()];if(ring.length<3)return null;
 const center=[0,1,2].map(k=>ring.reduce((s,p)=>s+p[k],0)/ring.length);
 const u=(axis+1)%3,v=(axis+2)%3;
 ring.sort((a,b)=>Math.atan2(a[v]-center[v],a[u]-center[u])-Math.atan2(b[v]-center[v],b[u]-center[u]));
 for(let i=0;i<ring.length;i++){
  const a=ring[i],b=ring[(i+1)%ring.length];
  halves[0].push([center,b,a]);halves[1].push([center,a,b]);
 }
 const audits=halves.map(auditClosed);
 if(audits.some(a=>!a.closed||a.volume<=1e-9)||Math.abs(audits[0].volume+audits[1].volume-original.volume)>Math.max(1e-8,original.volume*1e-6))return null;
 return {halves,audits,originalVolume:original.volume,capTriangles:ring.length*2};
}
// Approximate rigid fragment collision using bounding spheres, with inverse
// mass weighting and restitution. Angular impulse is deliberately omitted.
// Isotropic sphere inertia approximation; friction at the contact point
// couples translational and angular velocity. Not a mesh inertia tensor.
const inner=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const scaled=(a,s)=>a.map(v=>v*s);
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const inverseInertia=a=>2.5*a.invMass/Math.max(1e-6,a.radius*a.radius);
export function fragmentAngularState(omega=[0,0,0]){return {omega:[...omega],q:[0,0,0,1]};}
export function integrateFragmentRotation(state,dt){
 const w=state.omega,speed=Math.hypot(...w);
 if(speed<1e-9||dt<=0)return;
 const h=speed*dt*.5,axis=scaled(w,Math.sin(h)/speed),c=Math.cos(h);
 const q=state.q,v=q.slice(0,3),out=add(add(scaled(v,c),scaled(axis,q[3])),cross(axis,v));
 const result=[...out,c*q[3]-inner(axis,v)],len=Math.hypot(...result);
 for(let i=0;i<4;i++)q[i]=result[i]/len;
}
function applyFriction(a,b,n,normalImpulse){
 const ra=scaled(n,a.radius),rb=scaled(n,-b.radius);
 const va=add(a.v,cross(a.angular.omega,ra)),vb=add(b.v,cross(b.angular.omega,rb));
 const rel=diff(vb,va),tan=diff(rel,scaled(n,inner(rel,n))),speed=Math.hypot(...tan);
 if(speed<1e-9)return;
 const ia=inverseInertia(a),ib=inverseInertia(b);
 const den=a.invMass+b.invMass+ia*a.radius*a.radius+ib*b.radius*b.radius;
 const mu=Math.min(1-a.drag,1-b.drag),j=Math.min(speed/den,Math.max(0,mu)*normalImpulse);
 const impulse=scaled(tan,-j/speed),ta=cross(ra,scaled(impulse,-1)),tb=cross(rb,impulse);
 for(let k=0;k<3;k++){
  a.v[k]-=impulse[k]*a.invMass;b.v[k]+=impulse[k]*b.invMass;
  a.angular.omega[k]+=ta[k]*ia;b.angular.omega[k]+=tb[k]*ib;
 }
}
export function fragmentContact(a,b,angular=false,touch=false){
 const r=a.radius+b.radius,delta=b.p.map((x,i)=>x-a.p[i]),len=Math.hypot(...delta);
 if(touch?len>r+1e-7:len>=r)return false;
 const n=len>1e-8?delta.map(v=>v/len):[1,0,0];
 const wa=a.invMass,wb=b.invMass,sum=wa+wb;
 if(sum<=0)return false;
 const depth=Math.max(0,r-len);
 for(let k=0;k<3;k++){a.p[k]-=n[k]*depth*wa/sum;b.p[k]+=n[k]*depth*wb/sum;}
 const speed=n.reduce((s,x,k)=>s+x*(b.v[k]-a.v[k]),0);
 if(speed<0){
  const e=Math.max(0,Math.min(1,a.bounce,b.bounce)),j=-(1+e)*speed/sum;
  for(let k=0;k<3;k++){a.v[k]-=j*n[k]*wa;b.v[k]+=j*n[k]*wb;}
  if(angular&&a.angular&&b.angular)applyFriction(a,b,n,j);
 }
 return true;
}
export function fragmentGround(a,terrain,angular=false){
 const floor=terrain(a.p[0],a.p[2])+a.radius;
 if(!Number.isFinite(floor)||a.p[1]>floor)return false;
 a.p[1]=floor;
 if(a.v[1]<0){
  const before=a.v[1];a.v[1]=Math.abs(before)<.3?0:-before*a.bounce;
  if(angular&&a.angular&&a.invMass>0){
   const r=[0,-a.radius,0],rel=add(a.v,cross(a.angular.omega,r));rel[1]=0;
   const speed=Math.hypot(...rel),ii=inverseInertia(a),den=a.invMass+ii*a.radius*a.radius;
   const j=Math.min(speed/den,Math.max(0,1-a.drag)*(a.v[1]-before)/a.invMass);
   if(speed>1e-9){const impulse=scaled(rel,-j/speed),torque=cross(r,impulse);
    for(let k=0;k<3;k++){a.v[k]+=impulse[k]*a.invMass;a.angular.omega[k]+=torque[k]*ii;}
   }
  }else{a.v[0]*=a.drag;a.v[2]*=a.drag;}
 }
 return true;
}
// Center-cell spatial hash. Cell width is at least the largest diameter,
// therefore overlapping spheres must occupy the same or adjacent cells.
export function spatialPairs(bodies){
 const size=Math.max(.04,...bodies.map(b=>b.radius*2)),grid=new Map(),cells=[];
 const key=(x,y,z)=>x+':'+y+':'+z;
 for(let i=0;i<bodies.length;i++){
  const c=bodies[i].p.map(v=>Math.floor(v/size));cells.push(c);
  const k=key(...c);if(!grid.has(k))grid.set(k,[]);grid.get(k).push(i);
 }
 const pairs=[];
 for(let i=0;i<cells.length;i++){
  const [x,y,z]=cells[i];
  for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)for(let c=-1;c<=1;c++){
   for(const j of grid.get(key(x+a,y+b,z+c))??[])if(j>i)pairs.push([i,j]);
  }
 }
 return pairs.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
}
// Sweep-and-prune for small fragment pools. Numeric pair keys preserve the
// original solver order, avoiding string hash keys and nested pair arrays.
function sweepPairKeys(bodies,horizon=0){
 const count=bodies.length,order=new Array(count),lo=new Array(count),hi=new Array(count);
 for(let i=0;i<count;i++){
  const b=bodies[i],p=b.p[0],end=p+b.v[0]*horizon;
  order[i]=i;lo[i]=Math.min(p,end)-b.radius;hi[i]=Math.max(p,end)+b.radius;
 }
 order.sort((a,b)=>lo[a]-lo[b]||a-b);
 const keys=[];
 for(let a=0;a<count;a++){
  const i=order[a];
  for(let b=a+1;b<count;b++){
   const j=order[b];if(lo[j]>hi[i])break;
   keys.push(Math.min(i,j)*count+Math.max(i,j));
  }
 }
 return keys.sort((a,b)=>a-b);
}
export function sweepPairs(bodies,horizon=0){
 const n=bodies.length;
 return sweepPairKeys(bodies,horizon).map(k=>[Math.floor(k/n),k%n]);
}
function axesOverlap(a,b,r){
 return Math.abs(a.p[0]-b.p[0])<r&&Math.abs(a.p[1]-b.p[1])<r&&Math.abs(a.p[2]-b.p[2])<r;
}
function sweptAxesOverlap(a,b,r,dt){
 for(let k=0;k<3;k++)if(Math.abs(a.p[k]-b.p[k])>r+Math.abs(a.v[k]-b.v[k])*dt)return false;
 return true;
}
// Resting bodies remain in the broadphase so moving fragments can wake them.
 // Sleep state lives on the persistent body even when the render radius changes.
export function fragmentSleepState(){return {sleeping:false,quiet:0};}
export function updateFragmentSleep(a,h,grounded){
 const s=a.sleepState;
 if(!s||s.sleeping)return false;
 if(grounded&&Math.hypot(...a.v)<.075&&(!a.angular||Math.hypot(...a.angular.omega)<.2))s.quiet+=h;
 else s.quiet=0;
 if(s.quiet<.25)return false;
 s.sleeping=true;a.v.fill(0);a.angular?.omega.fill(0);return true;
}
// Analytic time of impact for moving spheres at constant velocity.
// Penetrating bodies are left to the discrete contact solver.
export function sweptSphereTOI(a,b,dt){
 if(!Number.isFinite(dt)||dt<=0)return null;
 const px=b.p[0]-a.p[0],py=b.p[1]-a.p[1],pz=b.p[2]-a.p[2];
 const vx=b.v[0]-a.v[0],vy=b.v[1]-a.v[1],vz=b.v[2]-a.v[2],r=a.radius+b.radius;
 const c=px*px+py*py+pz*pz-r*r,pv=px*vx+py*vy+pz*vz,vv=vx*vx+vy*vy+vz*vz;
 if(vv<1e-12||pv>=0||c< -1e-9)return null;
 if(c<=0)return 0;
 const discriminant=pv*pv-vv*c;
 if(discriminant<=1e-12*vv*r*r)return null;
 const time=c/(-pv+Math.sqrt(discriminant));
 if(time<0||time>dt||pv+vv*time>=-1e-10)return null;
 return time;
}
// Chronological sphere contacts with a bounded event budget.
// Terrain is not swept; a discrete solver handles remaining overlaps.
export function advanceSweptFragments(bodies,dt,angular=false,resting=()=>false,wake=()=>false,maxEvents=8,optimized=false){
 let remaining=dt,events=0,checks=0,woken=0,broadphaseChecks=0;
 const move=h=>{for(const a of bodies)if(!resting(a))for(let k=0;k<3;k++)a.p[k]+=a.v[k]*h;};
 while(remaining>1e-10&&events<maxEvents){
  let earliest=Infinity,pair=null;
  function check(i,j){
   broadphaseChecks++;
   const a=bodies[i],b=bodies[j];if(resting(a)&&resting(b))return;
   const r=a.radius+b.radius;
   if(!sweptAxesOverlap(a,b,r,remaining))return;
   checks++;
   const hit=sweptSphereTOI(a,b,remaining);
   if(hit!==null&&hit<earliest){earliest=hit;pair=[a,b];}
  }
  if(optimized){const n=bodies.length;for(const k of sweepPairKeys(bodies,remaining))check(Math.floor(k/n),k%n);}
  else for(let i=0;i<bodies.length;i++)for(let j=i+1;j<bodies.length;j++)check(i,j);
  if(!pair)break;
  move(earliest);remaining-=earliest;
  if(!fragmentContact(pair[0],pair[1],angular,true))break;
  if(wake(pair[0]))woken++;if(wake(pair[1]))woken++;
  events++;
 }
 const capped=events===maxEvents&&remaining>1e-10;
 if(remaining>0)move(remaining);
 return {events,checks,capped,woken,broadphaseChecks};
}
export function advanceFragments(bodies,dt,terrain,options={}){
 const sleep=options.sleep===true,angular=options.angular===true,ccd=options.ccd===true;
 if(angular)for(const a of bodies)a.angular??=fragmentAngularState();
 if(sleep)for(const a of bodies)a.sleepState??=fragmentSleepState();
 const resting=a=>sleep&&a.sleepState.sleeping;
 const wake=a=>{if(!sleep)return false;const was=a.sleepState.sleeping;a.sleepState.sleeping=false;a.sleepState.quiet=0;return was;};
 const optimized=options.optimized===true,observer=options.observer;
 const sweep=optimized&&options.broadphase!=='hash'&&bodies.length<=96;
 const lod=optimized&&Array.isArray(observer)&&observer.length===3&&observer.every(Number.isFinite);
 const range=18;
 const step=Math.max(0,Math.min(.05,Number.isFinite(dt)?dt:0));
 if(!step)return {pairs:0,contacts:0,ground:0,candidates:0,baseline:0,lodSkipped:0,sleeping:bodies.filter(resting).length,integrated:0,sleepSkipped:0,woken:0,ccdEvents:0,ccdChecks:0,ccdCapped:0,ccdBroadphaseChecks:0,maxSpin:angular?Math.max(0,...bodies.map(b=>Math.hypot(...b.angular.omega))):0};
 const substeps=Math.ceil(step/(1/120)),h=step/substeps;
 let pairs=0,contacts=0,ground=0,candidates=0,baseline=0,lodSkipped=0,integrated=0,sleepSkipped=0,woken=0,ccdEvents=0,ccdChecks=0,ccdCapped=0,ccdBroadphaseChecks=0;
 for(let n=0;n<substeps;n++){
  for(const a of bodies){
   if(resting(a)){
    // Follow the supporting terrain while the visible fragment shrinks.
    const floor=terrain(a.p[0],a.p[2])+a.radius;
    if(Number.isFinite(floor)){a.p[1]=floor;continue;}
    if(wake(a))woken++;
   }
   integrated++;a.v[1]-=9.81*h;if(!ccd)for(let k=0;k<3;k++)a.p[k]+=a.v[k]*h;
  }
  if(ccd){const s=advanceSweptFragments(bodies,h,angular,resting,wake,8,sweep);ccdBroadphaseChecks+=s.broadphaseChecks;ccdEvents+=s.events;ccdChecks+=s.checks;ccdCapped+=Number(s.capped);woken+=s.woken;}
  const grounded=new Set();
  for(let pass=0;pass<3;pass++){
   baseline+=bodies.length*(bodies.length-1)/2;
   const near=lod?bodies.map(b=>Math.hypot(...b.p.map((v,k)=>v-observer[k]))<=range+b.radius):null;
   function check(i,j){
    candidates++;
    if(near&&!near[i]&&!near[j]){lodSkipped++;return;}
    const a=bodies[i],b=bodies[j],r=a.radius+b.radius;
    if(resting(a)&&resting(b)){sleepSkipped++;return;}
    // Cheap axis rejection before calculating square roots.
    if(!axesOverlap(a,b,r))return;
    pairs++;if(fragmentContact(a,b,angular)){contacts++;if(sleep){if(wake(a))woken++;if(wake(b))woken++;}}
   }
   if(sweep){const n=bodies.length;for(const k of sweepPairKeys(bodies))check(Math.floor(k/n),k%n);}
   else if(optimized){for(const [i,j] of spatialPairs(bodies))check(i,j);}
   else{for(let i=0;i<bodies.length;i++)for(let j=i+1;j<bodies.length;j++)check(i,j);}
   grounded.clear();
   for(const a of bodies)if(!resting(a)&&fragmentGround(a,terrain,angular)){ground++;grounded.add(a);}
  }
  if(angular)for(const a of bodies)if(!resting(a)){
   // Explicit rolling resistance approximates energy loss on rough ground.
   if(grounded.has(a)){const damp=Math.exp(-3*h);for(let k=0;k<3;k++){a.angular.omega[k]*=damp;if(k!==1)a.v[k]*=damp;}}
   integrateFragmentRotation(a.angular,h);
  }
  if(sleep)for(const a of bodies)updateFragmentSleep(a,h,grounded.has(a));
 }
 return {pairs,contacts,ground,candidates,baseline,lodSkipped,sleeping:bodies.filter(resting).length,integrated,sleepSkipped,woken,ccdEvents,ccdChecks,ccdCapped,ccdBroadphaseChecks,maxSpin:angular?Math.max(0,...bodies.map(b=>Math.hypot(...b.angular.omega))):0};
}
// Convex Voronoi fracture: each cell is the intersection of the source
// solid and all nearest-site halfspaces. Reject unaudited cells.
function clipCell(tris,n,offset){
 const distance=p=>inner(n,p)-offset,eps=1e-9;
 const ring=new Map(),result=[];
 let hasIn=false,hasOut=false;
 const push=(poly,p)=>{if(!poly.length||key(poly.at(-1))!==key(p))poly.push(p);};
 for(const tri of tris){
  const poly=[];
  for(let i=0;i<3;i++){
   const a=tri[i],b=tri[(i+1)%3],da=distance(a),db=distance(b);
   if(da< -eps)hasIn=true;if(da>eps)hasOut=true;
   if(da<=eps){push(poly,a);if(Math.abs(da)<=eps)ring.set(key(a),a);}
   if((da< -eps&&db>eps)||(da>eps&&db< -eps)){
    // Canonical endpoint order keeps shared edge intersections consistent.
    const [p,q,dp,dq]=key(a)<key(b)?[a,b,da,db]:[b,a,db,da];
    const hit=p.map((v,k)=>v+(q[k]-v)*dp/(dp-dq));
    push(poly,hit);ring.set(key(hit),hit);
   }
  }
  if(poly.length>1&&key(poly[0])===key(poly.at(-1)))poly.pop();
  for(let i=1;i+1<poly.length;i++)if(Math.hypot(...cross(diff(poly[i],poly[0]),diff(poly[i+1],poly[0])))>=1e-10)result.push([poly[0],poly[i],poly[i+1]]);
 }
 if(!hasOut)return tris;
 if(!hasIn)return [];
 const cap=[...ring.values()];if(cap.length<3)return null;
 const center=[0,1,2].map(k=>cap.reduce((s,p)=>s+p[k],0)/cap.length);
 const ref=Math.abs(n[0])<.8?[1,0,0]:[0,1,0],u0=cross(ref,n),u=scaled(u0,1/Math.hypot(...u0)),v=cross(n,u);
 const angle=p=>Math.atan2(inner(diff(p,center),v),inner(diff(p,center),u));
 cap.sort((a,b)=>angle(a)-angle(b));
 for(let i=0;i<cap.length;i++)result.push([center,cap[i],cap[(i+1)%cap.length]]);
 return result;
}
export function fractureSites(vertices){
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
 for(const p of vertices)for(let k=0;k<3;k++){min[k]=Math.min(min[k],p[k]);max[k]=Math.max(max[k],p[k]);}
 return [[.32,.39,.42],[.66,.38,.57],[.43,.69,.63],[.58,.65,.31]].map(s=>s.map((v,k)=>min[k]+(max[k]-min[k])*v));
}
export function voronoiConvex(vertices,indices,sites){
 if(!Array.isArray(vertices)||!vertices.length||!vertices.every(p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite))||!Array.isArray(indices)||indices.length%3||!indices.every(i=>Number.isInteger(i)&&i>=0&&i<vertices.length)||!Array.isArray(sites)||sites.length<2||sites.length>8||!sites.every(p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)))return null;
 const source=[];for(let i=0;i<indices.length;i+=3){const tri=indices.slice(i,i+3).map(j=>vertices[j]);if(Math.hypot(...cross(diff(tri[1],tri[0]),diff(tri[2],tri[0])))>=1e-10)source.push(tri);}
 const original=auditClosed(source);if(!original.closed||original.volume<=1e-9)return null;
 const cells=[],audits=[];
 for(let i=0;i<sites.length;i++){
  let cell=source;
  for(let j=0;j<sites.length;j++)if(i!==j){
   const delta=diff(sites[j],sites[i]),len=Math.hypot(...delta);if(len<1e-7)return null;
   const n=scaled(delta,1/len),offset=inner(n,scaled(add(sites[i],sites[j]),.5));
   cell=clipCell(cell,n,offset);if(!cell?.length||cell.length>16000)return null;
  }
  const audit=auditClosed(cell);if(!audit.closed||audit.volume<=1e-9)return null;
  // Verify every output vertex belongs to the intended nearest-site cell.
  for(const tri of cell)for(const p of tri)for(let j=0;j<sites.length;j++)if(j!==i){
   const delta=diff(sites[j],sites[i]),n=scaled(delta,1/Math.hypot(...delta));
   if(inner(n,diff(p,scaled(add(sites[i],sites[j]),.5)))>1e-7)return null;
  }
  cells.push(cell);audits.push(audit);
 }
 const total=audits.reduce((s,a)=>s+a.volume,0);
 if(Math.abs(total-original.volume)>Math.max(1e-8,original.volume*1e-6))return null;
 return {cells,audits,originalVolume:original.volume};
}
// Worker-compatible asynchronous GPU transport uses the existing single-flight
// bridge, ID validation, CPU replay on failure and stale-reply protection.
export function createFragmentGPUTransport(open=()=>createFragmentGPUSession()){
 let session=null,dead=false,opening=null;
 const transport={onmessage:null,onerror:null,onmessageerror:null,
  postMessage(job){
   opening??=Promise.resolve().then(open);
   opening.then(s=>{
    if(dead){s?.dispose();return null;}
    if(!s)throw Error('WebGPU unavailable');
    session=s;return s.step(job.bodies,Math.max(1,Math.min(6,Math.round(job.dt*120))));
   }).then(result=>{if(!dead&&result)transport.onmessage?.({data:{id:job.id,bodies:result.bodies,stats:result.stats}});},()=>{if(!dead)transport.onerror?.();});
  },
  terminate(){if(dead)return;dead=true;session?.dispose();session=null;}
 };
 return transport;
}
export function createFractureReview(T,scene,capacity=48,volumetric=false,collision=false,optimized=false,sleep=false,angular=false,ccd=false,voronoi=false,workerPhysics=false,gpuPhysics=false){
 const fragments=[];let nextId=0,queuedDt=0,droppedDt=0;
 const bridge=gpuPhysics||workerPhysics?createPhysicsWorkerBridge(gpuPhysics?()=>createFragmentGPUTransport(()=>createFragmentGPUSession({capacity})):browserPhysicsWorker,job=>({id:job.id,bodies:job.bodies,stats:{...advanceFragments(job.bodies,job.dt,missionTerrainHeight,job.options),backend:'cpu'}}),()=>performance.now(),gpuPhysics?1000:100,!gpuPhysics):null;
 let emitted=0,triangles=0,closedSplits=0,voronoiSplits=0,voronoiFallbacks=0,fallbacks=0,lastCollision={pairs:0,contacts:0,ground:0};
 const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
 function remove(i){const f=fragments[i];scene.remove(f.mesh);f.mesh.geometry.dispose();fragments.splice(i,1);}
 function spawn(o,profile){
  if(reduced||!o?.geometry?.attributes.position)return 0;
  o.updateWorldMatrix(true,false);
  const g=o.geometry,p=g.attributes.position;
  const vertices=Array.from({length:p.count},(_,i)=>new T.Vector3().fromBufferAttribute(p,i).applyMatrix4(o.matrixWorld).toArray());
  const indices=g.index?Array.from(g.index.array):vertices.map((_,i)=>i);
  // Training anchor ellipsoids are convex. Other parts retain surface fallback.
  const convex=['Drill dummy | torso','Practice target | straw effigy','Practice target | body'].includes(o.name);
  const cells=voronoi&&convex?voronoiConvex(vertices,indices,fractureSites(vertices)):null;
  if(voronoi&&convex){if(cells)voronoiSplits++;else voronoiFallbacks++;}
  const split=!cells&&volumetric&&convex?splitConvex(vertices,indices):null;
  if(volumetric){if(cells||split)closedSplits++;else fallbacks++;}
  const solids=cells?.cells??split?.halves;
  const parts=solids?solids.map(tris=>{
   const flat=tris.flat(),center=[0,1,2].map(k=>flat.reduce((s,p)=>s+p[k],0)/flat.length);
   return {flat,center,triangles:tris};
  }):partitionTriangles(vertices,indices);
  const sourceNormal=g.attributes.normal,sourceUV=g.attributes.uv,normalMatrix=new T.Matrix3().getNormalMatrix(o.matrixWorld);
  const origin=o.getWorldPosition(new T.Vector3());
  for(const part of parts){
   if(fragments.length>=capacity)remove(0);
   const pos=[],norm=[],uv=[];
   if(part.flat){for(const p of part.flat)pos.push(...p.map((v,k)=>v-part.center[k]));}
   else for(const i of part.indices){
    pos.push(...vertices[i].map((v,k)=>v-part.center[k]));
    if(sourceNormal)norm.push(...new T.Vector3().fromBufferAttribute(sourceNormal,i).applyNormalMatrix(normalMatrix).toArray());
    if(sourceUV)uv.push(sourceUV.getX(i),sourceUV.getY(i));
   }
   const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3));
   if(!part.flat&&sourceNormal)geometry.setAttribute('normal',new T.Float32BufferAttribute(norm,3));else geometry.computeVertexNormals();
   if(!part.flat&&sourceUV)geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
   if(part.flat){const coords=[];for(const p of part.flat)coords.push(p[0]-part.center[0],p[1]-part.center[1]);geometry.setAttribute('uv',new T.Float32BufferAttribute(coords,2));}
   const mesh=new T.Mesh(geometry,Array.isArray(o.material)?o.material[0]:o.material);
   mesh.position.fromArray(part.center);scene.add(mesh);
   const dir=mesh.position.clone().sub(origin);dir.y=0;
   if(dir.lengthSq()<1e-8)dir.set(1,0,0);dir.normalize();
   const v=dir.multiplyScalar(profile.spread).add(new T.Vector3(0,profile.lift,0));
   // Radius is measured about the fragment pivot, not geometry.boundingSphere.center.
   let radius=.02;for(let i=0;i<pos.length;i+=3)radius=Math.max(radius,Math.hypot(pos[i],pos[i+1],pos[i+2]));
   const density=profile.density??1,invMass=1/Math.max(.001,density*radius**3);
   const body={id:++nextId,p:mesh.position.toArray(),v:v.toArray(),radius,invMass,bounce:profile.bounce,drag:profile.drag,sleepState:fragmentSleepState(),...(angular?{angular:fragmentAngularState([dir.x*2+1,0,.8])}:{})};
   fragments.push({mesh,v,body,age:0,profile,spin:dir.x*2+1});emitted++;triangles+=part.triangles.length;
  }
  return parts.length;
 }
 function step(dt,terrain,observer){
  dt=Math.max(0,Math.min(.05,Number.isFinite(dt)?dt:0));
  if(collision){
   for(let i=fragments.length-1;i>=0;i--){const f=fragments[i];f.age+=dt;if(f.age>=f.profile.life)remove(i);}
   // Shrinking render meshes use matching shrinking proxies.
   const bodies=fragments.map(f=>({...f.body,radius:f.body.radius*Math.min(1,(f.profile.life-f.age)*3)}));
   const options={optimized,observer,sleep,angular,ccd};
   if(bridge){
    const reply=bridge.poll();
    if(reply){
     const live=new Map(fragments.map(f=>[f.body.id,f.body]));
     for(const b of reply.bodies){const dest=live.get(b.id);if(!dest)continue;dest.p=b.p;dest.v=b.v;dest.sleepState=b.sleepState;if(angular)dest.angular=b.angular;}
     lastCollision=reply.stats;
     // Rebuild snapshots after applying the completed worker frame.
     for(let i=0;i<bodies.length;i++){const b=bodies[i],liveBody=fragments[i].body;b.p=liveBody.p;b.v=liveBody.v;b.sleepState=liveBody.sleepState;if(angular)b.angular=liveBody.angular;}
    }
    if(!bodies.length){bridge.reset();queuedDt=0;}
    else{
     droppedDt+=Math.max(0,queuedDt+dt-.05);queuedDt=Math.min(.05,queuedDt+dt);
     if(!bridge.busy()&&queuedDt>0){
      const elapsed=gpuPhysics?Math.floor((queuedDt+1e-10)*120)/120:queuedDt;
      if(elapsed>0){if(!bridge.submit(bodies,elapsed,options))lastCollision={...advanceFragments(bodies,elapsed,terrain,options),backend:'cpu'};queuedDt=Math.max(0,queuedDt-elapsed);}
     }
    }
   }else lastCollision=advanceFragments(bodies,dt,terrain,options);
   for(const f of fragments){f.mesh.position.fromArray(f.body.p);if(angular)f.mesh.quaternion.fromArray(f.body.angular.q);else if(!sleep||!f.body.sleepState.sleeping){f.mesh.rotation.x+=dt*f.spin;f.mesh.rotation.z+=dt*.8;}f.mesh.scale.setScalar(Math.min(1,(f.profile.life-f.age)*3));}
   return;
  }
  for(let i=fragments.length-1;i>=0;i--){
   const f=fragments[i];f.age+=dt;if(f.age>=f.profile.life){remove(i);continue;}
   f.v.y-=9.81*dt;f.mesh.position.addScaledVector(f.v,dt);
   const floor=terrain(f.mesh.position.x,f.mesh.position.z)+.08;
   if(f.mesh.position.y<floor){f.mesh.position.y=floor;f.v.y=Math.abs(f.v.y)*f.profile.bounce;f.v.x*=f.profile.drag;f.v.z*=f.profile.drag;}
   f.mesh.rotation.x+=dt*f.spin;f.mesh.rotation.z+=dt*.8;
   f.mesh.scale.setScalar(Math.min(1,(f.profile.life-f.age)*3));
  }
 }
 function reset(){bridge?.reset();queuedDt=0;droppedDt=0;while(fragments.length)remove(fragments.length-1);lastCollision={pairs:0,contacts:0,ground:0};}
 return {spawn,step,reset,dispose(){reset();bridge?.dispose();},stats:()=>({worker:bridge&&!gpuPhysics?{...bridge.stats(),queuedDt,droppedDt}:null,gpu:bridge&&gpuPhysics?{...bridge.stats(),queuedDt,droppedDt,backend:lastCollision.backend??'initializing'}:null,active:fragments.length,capacity,emitted,triangles,closedSplits,voronoiSplits,voronoiFallbacks,fallbacks,collision:collision?lastCollision:null})};
}
