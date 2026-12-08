import {createSurfaceGPUSession,createPhysicsLOD} from './physics-webgpu.mjs';
// Local elastic surface modes. This is a damped displacement approximation,
// not a volumetric finite-element or fully coupled soft-body solver.
export function createElasticSurface(vertices){
 const rest=vertices.map(p=>[...p]),points=rest.map(p=>[...p]);
 const modes=[];let accumulator=0,steps=0;
 const h=1/120;
 function hit(point,direction,strength=.15,radius=.85){
  if(!point?.every(Number.isFinite)||!direction?.every(Number.isFinite)||!Number.isFinite(strength)||!Number.isFinite(radius)||radius<=0)return false;
  const d=Math.hypot(...direction);if(d<1e-8)return false;
  if(modes.length>=4)modes.shift();
  const dir=direction.map(v=>v/d),weights=rest.map(p=>Math.max(0,1-Math.hypot(...p.map((v,i)=>v-point[i]))/radius)**2);
  if(!weights.some(w=>w>0))return false;
  modes.push({dir,weights,x:0,v:Math.max(0,Math.min(.22,strength))*18});
  return true;
 }
 function advanceModes(dt){
  accumulator+=Math.max(0,Math.min(.05,Number.isFinite(dt)?dt:0));let n=0;
  while(accumulator+1e-10>=h&&n<6){
   for(const m of modes){m.v+=(-180*m.x-18*m.v)*h;m.x+=m.v*h;}
   accumulator=Math.max(0,accumulator-h);n++;steps++;
  }
  for(let i=modes.length-1;i>=0;i--)if(Math.abs(modes[i].x)<.0001&&Math.abs(modes[i].v)<.001)modes.splice(i,1);
  return n;
 }
 function project(){
  for(let i=0;i<points.length;i++){
   const p=points[i],r=rest[i];let dx=0,dy=0,dz=0;
   for(const m of modes){const w=m.x*m.weights[i];dx+=m.dir[0]*w;dy+=m.dir[1]*w;dz+=m.dir[2]*w;}
   const scale=Math.min(1,.16/(Math.hypot(dx,dy,dz)||1));
   p[0]=r[0]+dx*scale;p[1]=r[1]+dy*scale;p[2]=r[2]+dz*scale;
  }
 }
 function advance(dt){const n=advanceModes(dt);project();return n;}
 function reset(){modes.length=0;accumulator=0;steps=0;for(let i=0;i<rest.length;i++)points[i].splice(0,3,...rest[i]);}
 return {points,rest,hit,advance,advanceModes,project,modeSnapshot:()=>modes.map(m=>({dir:[...m.dir],weights:[...m.weights],x:m.x})),reset,stats:()=>({vertices:points.length,modes:modes.length,steps,maxDisplacement:Math.max(0,...points.map((p,i)=>Math.hypot(...p.map((x,k)=>x-rest[i][k]))))})};
}
// Only vertex projection is offloaded; CPU mode evolution remains authoritative.
export function createHybridElasticSurface(vertices,{open=createSurfaceGPUSession,clock=()=>globalThis.performance?.now()??Date.now()}={}){
 const cpu=createElasticSurface(vertices);let session=null,backend='idle',pending=false,disposed=false,epoch=0,reason=null,started=0,submitted=0;
 function fallback(e){reason=String(e?.message??e);backend='cpu';session?.dispose();session=null;pending=false;epoch++;cpu.project();}
 function hit(...args){
  if(disposed)return false;
  const ok=cpu.hit(...args);
  if(ok&&backend==='idle'){
   backend='initializing';const generation=epoch;
   Promise.resolve().then(()=>open(cpu.rest)).then(s=>{if(disposed||epoch!==generation){s?.dispose();return;}if(!s){fallback('WebGPU unavailable');return;}session=s;backend='gpu';},e=>{if(!disposed&&epoch===generation)fallback(e);});
  }
  return ok;
 }
 function advance(dt){
  if(disposed)return 0;
  if(backend!=='gpu'){
   const n=cpu.advance(dt);
   if(backend==='initializing'&&!cpu.stats().modes)reset();
   return n;
  }
  const n=cpu.advanceModes(dt);
  if(pending&&clock()-started>250){fallback('surface readback timeout');return n;}
  if(!cpu.stats().modes){reset();return n;}
  if(pending)return n;
  pending=true;started=clock();submitted++;
  const generation=epoch,active=session,snapshot=cpu.modeSnapshot();
  Promise.resolve().then(()=>active.project(snapshot)).then(state=>{
   if(disposed||epoch!==generation)return;
   if(state.length!==cpu.points.length*4||!state.every(Number.isFinite)){fallback('invalid surface reply');return;}
   for(let i=0;i<cpu.points.length;i++)cpu.points[i].splice(0,3,...state.subarray(i*4,i*4+3));pending=false;
  },e=>{if(!disposed&&epoch===generation)fallback(e);});
  return n;
 }
 function reset(){epoch++;pending=false;session?.dispose();session=null;if(backend!=='cpu')backend='idle';cpu.reset();}
 function dispose(){if(disposed)return;reset();disposed=true;backend='disposed';}
 return {points:cpu.points,hit,advance,reset,dispose,stats:()=>({...cpu.stats(),backend,pending,reason,submitted})};
}
export function createSoftBodyReview(T,entries,isAlive=()=>true,gpu=false){
 const surfaces=new Map();
 for(const {o,id} of entries){
  if(o.name!=='Practice target | straw effigy')continue;
  const original=o.geometry,geometry=original.clone(),p=geometry.attributes.position;
  const vertices=Array.from({length:p.count},(_,i)=>[p.getX(i),p.getY(i),p.getZ(i)]);
  const sim=(gpu?createHybridElasticSurface:createElasticSurface)(vertices);
  o.geometry=geometry;p.setUsage(T.DynamicDrawUsage);
  // Fixed conservative bounds, including the capped displacement.
  geometry.computeBoundingSphere();geometry.boundingSphere.radius+=.16;
  geometry.computeBoundingBox();geometry.boundingBox.expandByScalar(.16);
  surfaces.set(id,{o,original,geometry,p,sim,lod:createPhysicsLOD(),dirty:false});
 }
 function hit(hits){
  for(const h of hits){
   const s=surfaces.get(h.id);if(!s||!isAlive(h.id))continue;
   s.o.updateWorldMatrix(true,false);
   const p=s.o.worldToLocal(new T.Vector3(...h.point));
   const inward=p.clone().negate().normalize();
   if(s.sim.hit(p.toArray(),inward.toArray()))s.dirty=true;
  }
 }
 function write(s){for(let i=0;i<s.sim.points.length;i++)s.p.setXYZ(i,...s.sim.points[i]);s.p.needsUpdate=true;s.geometry.computeVertexNormals();}
 function step(dt,observer=null,averageMs=null){
  for(const [id,s] of surfaces){if(!isAlive(id)){if(s.sim.stats().modes||s.dirty){s.sim.reset();s.lod.reset();s.dirty=false;write(s);}continue;}
   if(!s.sim.stats().modes)continue;
   s.sim.advance(dt);
   const finished=!s.sim.stats().modes;
   // Only mesh/normal updates are throttled; elastic modes still advance.
   const distance=observer?Math.hypot(s.o.position.x-observer[0],s.o.position.z-observer[1]):0;
   if(averageMs===null||s.lod.sample(dt,distance,averageMs,s.dirty||finished)>0||finished){write(s);s.dirty=false;}
   if(finished)s.lod.reset();
  }
 }
 function reset(){for(const s of surfaces.values()){s.sim.reset();s.lod.reset();s.dirty=false;write(s);}}
 return {hit,step,reset,stats:()=>({targets:surfaces.size,active:[...surfaces.values()].filter(s=>s.sim.stats().modes>0).length,maxDisplacement:Math.max(0,...[...surfaces.values()].map(s=>s.sim.stats().maxDisplacement)),backends:Object.fromEntries([...surfaces].map(([id,s])=>[id,s.sim.stats().backend??'cpu'])),lod:Object.fromEntries([...surfaces].map(([id,s])=>[id,s.lod.stats()]))}),dispose(){for(const s of surfaces.values()){s.sim.dispose?.();s.o.geometry=s.original;s.geometry.dispose();}surfaces.clear();}};
}
