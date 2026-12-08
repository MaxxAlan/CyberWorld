import {missionTerrainHeight,missionBaseTerrainHeight} from '../assets/physics-worker-client.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {makeGPUFixture,integrateGPUReference,compareGPUResult,gpuCapability,probePhysicsGPU,makeBroadphaseFixture,broadphaseReference,compareBroadphase,probeBroadphaseGPU,compactBroadphase,narrowphaseReference,compareContacts,probeNarrowphaseGPU,buildContactGraph,makeSolverFixture,jacobiReference,solverMetrics,probeSolverGPU,auditSolverScene,angularJacobiReference,makeAngularSolverFixture,angularSolverMetrics,probeAngularSolverGPU,integrateQuaternion,makeResidentFixture,residentPipelineReference,residentMetrics,probeResidentGPU,dynamicGraphReference,dynamicPipelineReference,DYNAMIC_SOLVER_WGSL,gpuTerrainHeight,makeRestState,terrainPipelineReference,terrainMetrics,sweptTOIReference,ccdReference,makeCCDFixture,probeCCD_GPU,spatialGraphReference,compareSpatialGraph,probeSpatialGPU,spatialSolverGraph,makeGPUCloth,clothReference,clothMetrics,probeClothGPU,clothSelfReference,clothTetherReference,clothHashSeparation,makeGPURagdoll,ragdollGPUReference,ragdollGPUMetrics,probeRagdollGPU,gpuClosestSegments,gpuCapsuleProject,RAGDOLL_CAPSULE_WGSL,gpuPropDepth,gpuPropProject,RAGDOLL_PROP_WGSL,makeGPUSoftBody,signedTetVolume,projectTetVolume,softBodyGPUReference,softBodyGPUMetrics,probeSoftBodyGPU,projectSoftSphere,SOFTBODY_IMPACT_WGSL,makeBreakableFixture,bondDamage,destructionReference,destructionMetrics,DESTRUCTION_MATERIALS,probeDestructionGPU,fragmentComponents,fragmentRigidState,fragmentActiveGraph,fragmentCollisionReference,fragmentContactMetrics,fragmentFeedback,fragmentFeedbackMetrics,coupledDestructionReference,CCD_WGSL,RAGDOLL_GPU_WGSL,SOFTBODY_GPU_WGSL,DESTRUCTION_GPU_WGSL,FRAGMENT_COMPONENT_WGSL,createResidentClothGPU,probeResidentClothGPU,createResidentRagdollGPU,probeResidentRagdollGPU,packFragmentGPU,unpackFragmentGPU,createFragmentGPUSession,probeGameplayFragmentsGPU,packSurfaceModes,surfaceProjectionReference,createSurfaceGPUSession,probeGameplaySurfaceGPU,makeFluidGrid,fluidReference,fluidMetrics,probeFluidGPU,fluidImpulse,createFluidGPUSession,probeGameplayFluidGPU,createHybridFluid,createGameplayGPUManager,getGameplayGPUManager,probeSharedGameplayGPU,FLUID_WGSL,createPhysicsScheduler,createPhysicsLOD,probeScheduledGameplayGPU,physicsLatencySummary,probeUnifiedPhysicsStress} from '../assets/physics-webgpu.mjs';
test('GPU fixture and CPU reference preserve layout and apply semi-implicit gravity',()=>{
 const data=makeGPUFixture(48),out=integrateGPUReference(data);
 assert.equal(data.byteLength,1536);
 assert.ok(out[5]<data[5]);assert.ok(out[1]<data[1]);
 for(let i=0;i<48;i++){assert.equal(out[i*8+3],1);assert.equal(out[i*8+7],0);}
 assert.equal(data[5],0);assert.throws(()=>makeGPUFixture(0));
});
test('GPU parity rejects corrupted and divergent results',()=>{
 const a=integrateGPUReference(makeGPUFixture(48)),b=a.slice();
 assert.equal(compareGPUResult(a,b).pass,true);
 b[0]+=.01;assert.equal(compareGPUResult(a,b).pass,false);
 b[0]=NaN;assert.equal(compareGPUResult(a,b).maxError,null);
});
test('GPU probe falls back for missing API, adapter failure and cancellation',async()=>{
 assert.equal(gpuCapability(null,false).available,false);
 assert.equal((await probePhysicsGPU({gpu:null})).backend,'cpu');
 assert.equal((await probePhysicsGPU({gpu:{requestAdapter:async()=>null}})).status,'no-adapter');
 assert.equal((await probePhysicsGPU({gpu:{requestAdapter:async()=>{throw Error('denied');}}})).status,'failed');
 assert.equal((await probePhysicsGPU({gpu:{requestAdapter:async()=>null},signal:{aborted:true}})).status,'cancelled');
});

test('broadphase bitset includes all overlaps once and excludes diagonal',()=>{
 const input=new Float32Array([0,0,0,.5,.8,0,0,.5,5,0,0,.5,0,0,0,.1]);
 const a=broadphaseReference(input);
 assert.equal(a[0],10);assert.equal(a[1],0);assert.equal(a[2],0);assert.equal(a[3],0);
 assert.equal(compareBroadphase(a,a).pairs,2);
});
test('broadphase handles word boundaries and conservative tangency',()=>{
 const input=new Float32Array(33*4);
 for(let i=0;i<33;i++)input.set([i*10,0,0,.5],i*4);
 input.set([0,1,0,.5],32*4);
 const out=broadphaseReference(input);assert.equal(out.length,66);
 assert.equal(out[1],1);assert.equal(compareBroadphase(out,out).pairs,1);
 const broken=out.slice();broken[1]=0;assert.equal(compareBroadphase(broken,out).missing,1);
 broken[0]=4;assert.equal(compareBroadphase(broken,out).extra,1);
});
test('broadphase fixture remains bounded and unsupported devices keep CPU',async()=>{
 const input=makeBroadphaseFixture(2048,true);assert.equal(broadphaseReference(input).byteLength,524288);
 assert.throws(()=>makeBroadphaseFixture(2049));
 assert.equal((await probeBroadphaseGPU({gpu:null})).backend,'cpu');
 assert.equal((await probeBroadphaseGPU({gpu:{requestAdapter:async()=>null}})).status,'no-adapter');
});

test('compact broadphase produces sorted unique IDs and explicit overflow',()=>{
 const input=new Float32Array([0,0,0,.5,.1,0,0,.5,.2,0,0,.5]);
 const mask=broadphaseReference(input),out=compactBroadphase(mask,3);
 assert.deepEqual(Array.from(out.pairs),[0,1,0,2,1,2]);assert.equal(out.total,3);assert.equal(out.overflow,false);
 const limited=compactBroadphase(mask,3,2);assert.equal(limited.total,3);assert.equal(limited.overflow,true);assert.equal(limited.pairs.length,4);
 mask[0]|=1;assert.throws(()=>compactBroadphase(mask,3));
});
test('sphere narrowphase returns normal and depth and rejects false broadphase hits',()=>{
 const s=new Float32Array([0,0,0,.5,.75,0,0,.5,.8,.8,0,.5,0,0,0,.5,1,0,0,.5]);
 const pairs=new Uint32Array([0,1,0,2,0,3,0,4]),out=narrowphaseReference(s,pairs);
 assert.deepEqual(Array.from(out),[1,0,0,.25,0,0,0,0,1,0,0,1,0,0,0,0]);
 assert.equal(compareContacts(out,out).contacts,2);
 const corrupt=out.slice();corrupt[3]=0;assert.equal(compareContacts(corrupt,out).missing,1);assert.equal(compareContacts(corrupt,out).pass,false);
 assert.throws(()=>narrowphaseReference(s,new Uint32Array([1,0])));
});
test('compact narrowphase fixture remains bounded and unsupported GPU keeps CPU',async()=>{
 const s=makeBroadphaseFixture(2048,true),c=compactBroadphase(broadphaseReference(s),2048);
 assert.equal(c.overflow,false);assert.equal(c.total,31263);
 const out=narrowphaseReference(s,c.pairs),p=compareContacts(out,out);
 assert.ok(p.contacts>0&&p.contacts<c.total);assert.equal(p.pass,true);
 assert.equal((await probeNarrowphaseGPU({gpu:null})).backend,'cpu');
 assert.equal((await probeNarrowphaseGPU({gpu:{requestAdapter:async()=>null}})).status,'no-adapter');
});

test('Jacobi graph is symmetric and rejects duplicate or unsorted constraints',()=>{
 const graph=buildContactGraph(3,new Uint32Array([0,1,0,2,1,2]));
 assert.deepEqual(Array.from(graph.offsets),[0,2,4,6]);
 assert.deepEqual(Array.from(graph.neighbors),[1,2,0,2,0,1]);
 assert.equal(graph.relaxation,.5);
 assert.throws(()=>buildContactGraph(3,new Uint32Array([0,1,0,1])));
});
test('Jacobi unequal mass pair conserves momentum and removes penetration without adding energy',()=>{
 const b=new Float32Array([0,0,0,.5,2,0,0,1,.75,0,0,.5,-1,0,0,.5]),p=new Uint32Array([0,1]);
 const out=jacobiReference(b,buildContactGraph(2,p),1),before=solverMetrics(b,p),after=solverMetrics(out,p);
 assert.ok(after.penetration<1e-6);assert.ok(after.energy<=before.energy+1e-6);
 assert.ok(after.momentum.every((v,i)=>Math.abs(v-before.momentum[i])<1e-6));
 assert.ok(Math.abs(out[4]-out[12])<1e-6);
});
test('Jacobi preserves static bodies and reduces dense fixture penetration',async()=>{
 const b=new Float32Array([0,0,0,.5,0,0,0,0,.75,0,0,.5,-1,0,0,1]),p=new Uint32Array([0,1]);
 const out=jacobiReference(b,buildContactGraph(2,p),1);
 assert.deepEqual(Array.from(out.slice(0,8)),Array.from(b.slice(0,8)));
 assert.equal(out[8],1);assert.equal(out[12],0);
 const f=makeSolverFixture(512,true),a=solverMetrics(f.bodies,f.pairs),z=solverMetrics(jacobiReference(f.bodies,f.graph,4),f.pairs);
 assert.ok(z.penetration<a.penetration&&z.energy<=a.energy+1e-4);
 assert.ok(z.momentum.every((v,i)=>Math.abs(v-a.momentum[i])<1e-4));
 assert.equal((await probeSolverGPU({gpu:null})).backend,'cpu');
});

test('pair-local relaxation isolates unrelated high-degree components',()=>{
 const b=new Float32Array([0,0,0,.5,2,0,0,1,.75,0,0,.5,-1,0,0,.5,10,0,0,.5,0,0,0,1,12,0,0,.5,0,0,0,1,14,0,0,.5,0,0,0,1]);
 const pairs=new Uint32Array([0,1,2,3,2,4,3,4]),graph=buildContactGraph(5,pairs);
 const a=jacobiReference(b,graph,1,'global'),z=jacobiReference(b,graph,1);
 assert.ok(solverMetrics(z,pairs).penetration<1e-6);
 assert.ok(solverMetrics(a,pairs).penetration>.1);
});
test('pair-local improves dense fixture convergence and preserves momentum and energy bounds',()=>{
 for(const n of [48,512,2048]){
  const f=makeSolverFixture(n,true),initial=solverMetrics(f.bodies,f.pairs);
  const a=jacobiReference(f.bodies,f.graph,4,'global'),b=jacobiReference(f.bodies,f.graph,4);
  const old=solverMetrics(a,f.pairs),next=solverMetrics(b,f.pairs);
  assert.ok(next.penetration<old.penetration);
  assert.ok(next.energy<=initial.energy+1e-4);
  assert.ok(next.momentum.every((v,i)=>Math.abs(v-initial.momentum[i])<1e-4));
  const fullOld=auditSolverScene(a),fullNext=auditSolverScene(b);
  assert.equal(fullNext.overflow,false);assert.ok(fullNext.penetration<fullOld.penetration);
 }
});
test('scene audit catches contacts omitted by a fixed graph',()=>{
 const b=new Float32Array([0,0,0,.5,0,0,0,1,.75,0,0,.5,0,0,0,1]);
 assert.equal(solverMetrics(b,new Uint32Array()).penetration,0);
 assert.equal(auditSolverScene(b).penetration,.25);
});

test('angular impulse creates spin and conserves linear momentum in a glancing pair',()=>{
 const b=new Float32Array([0,0,0,.5,2,1,0,1,0,0,0,.5,.9,0,0,.5,-1,-1,0,.5,0,0,0,.5]),p=new Uint32Array([0,1]),graph=buildContactGraph(2,p);
 const out=angularJacobiReference(b,graph,1),a=angularSolverMetrics(b,p),z=angularSolverMetrics(out,p);
 assert.ok(Math.abs(out[10])>0&&Math.abs(out[22])>0);
 assert.ok(z.totalEnergy<a.totalEnergy);
 assert.ok(z.momentum.every((v,i)=>Math.abs(v-a.momentum[i])<1e-6));
 assert.ok(z.penetration<1e-6);
 b[11]=0;b[23]=0;assert.equal(angularJacobiReference(b,graph,1)[10],0);
});
test('angular solver retains static bodies and rejects invalid friction',()=>{
 const b=new Float32Array([0,0,0,.5,0,0,0,0,0,0,0,.5,.9,0,0,.5,-1,1,0,1,0,0,0,.5]),p=new Uint32Array([0,1]),graph=buildContactGraph(2,p);
 const out=angularJacobiReference(b,graph,1);
 assert.deepEqual(Array.from(out.slice(0,12)),Array.from(b.slice(0,12)));
 assert.ok(Math.abs(out[22])>0);
 b[11]=-1;assert.throws(()=>angularJacobiReference(b,graph,1));
});
test('angular Jacobi dense fixtures preserve energy bounds and momentum',async()=>{
 for(const count of [48,512,2048]){
  const f=makeAngularSolverFixture(count,true),a=angularSolverMetrics(f.bodies,f.pairs),z=angularSolverMetrics(angularJacobiReference(f.bodies,f.graph,4),f.pairs);
  assert.ok(z.penetration<a.penetration&&z.totalEnergy<=a.totalEnergy+1e-4&&z.rotationalEnergy>0);
  assert.ok(z.momentum.every((v,i)=>Math.abs(v-a.momentum[i])<1e-4));
 }
 assert.equal((await probeAngularSolverGPU({gpu:null})).backend,'cpu');
});

test('quaternion integrates known half-turn and remains normalized',()=>{
 let q=[0,0,0,1];for(let i=0;i<120;i++)q=integrateQuaternion(q,[0,0,Math.PI]);
 assert.ok(Math.abs(q[2]-1)<1e-9&&Math.abs(q[3])<1e-9);
 assert.ok(Math.abs(Math.hypot(...q)-1)<1e-12);
 assert.throws(()=>integrateQuaternion([0,0,0,0],[0,0,1]));
});
test('resident pipeline preserves static state and applies gravity to free bodies',()=>{
 const b=new Float32Array([0,0,0,.5,0,0,0,0,0,0,0,.5,0,0,0,1,5,3,0,.5,1,0,0,1,0,0,Math.PI,.5,0,0,0,1]);
 const out=residentPipelineReference(b,buildContactGraph(2,new Uint32Array()),4,3);
 assert.deepEqual(Array.from(out.slice(0,16)),Array.from(b.slice(0,16)));
 assert.ok(Math.abs(out[20]-1)<1e-6&&Math.abs(out[21]+9.81*4/120)<1e-6);
 assert.ok(Math.abs(out[30]-Math.sin(Math.PI*4/240))<1e-6);
});
test('resident pipeline runs dense multi-step fixtures without invalid orientation',async()=>{
 for(const n of [48,512,2048]){
  const f=makeResidentFixture(n),out=residentPipelineReference(f.bodies,f.graph,4,4),metrics=residentMetrics(out);
  assert.ok(metrics.finite&&metrics.maxQuaternionError<1e-6&&metrics.maxSpin>0);
  assert.ok(out.some((v,i)=>v!==f.bodies[i]));
 }
 assert.equal((await probeResidentGPU({gpu:null})).backend,'cpu');
});

test('dynamic graph symmetric bit rows and degrees span word boundaries',()=>{
 const b=makeResidentFixture(33,false).bodies;
 for(let i=0;i<33;i++){b[i*16]=i*10;b[i*16+1]=0;b[i*16+2]=0;b[i*16+3]=.5;}
 b[32*16]=.5;
 const g=dynamicGraphReference(b);
 assert.equal(g.pairs,1);assert.equal(g.masks[1],1);assert.equal(g.masks[64],1);
 assert.equal(g.degrees[0],1);assert.equal(g.degrees[32],1);
 assert.deepEqual(Array.from(g.neighbors),[32,0]);
 assert.ok(!DYNAMIC_SOLVER_WGSL.includes('offsets[')&&DYNAMIC_SOLVER_WGSL.includes('firstTrailingBit'));
});
test('dynamic pipeline detects a collision absent in the initial graph',()=>{
 const b=new Float32Array([0,3,0,.5,12,0,0,1,0,0,0,.5,0,0,0,1,1.15,3,0,.5,-12,0,0,1,0,0,0,.5,0,0,0,1]);
 const start=dynamicGraphReference(b);assert.equal(start.pairs,0);
 const fixed=residentPipelineReference(b,start,1,1),d=dynamicPipelineReference(b,1,1);
 assert.equal(d.maxPairs,1);assert.equal(d.graphBuilds,1);
 assert.ok(Math.abs(d.bodies[4])<1e-6&&Math.abs(d.bodies[20])<1e-6);
 assert.equal(fixed[4],12);assert.equal(fixed[20],-12);
});
test('dynamic contact graph does not truncate dense candidate lists',()=>{
 const b=makeResidentFixture(400,true).bodies;
 for(let i=0;i<400;i++){b[i*16]=0;b[i*16+1]=0;b[i*16+2]=0;}
 const g=dynamicGraphReference(b);
 assert.equal(g.pairs,79800);assert.equal(g.degrees[399],399);
 assert.equal(g.neighbors.length,159600);
});
test('dynamic resident steps keep finite normalized orientation',async()=>{
 for(const n of [48,512]){
  const f=makeResidentFixture(n),d=dynamicPipelineReference(f.bodies,2,2),metrics=residentMetrics(d.bodies);
  assert.equal(d.graphBuilds,4);assert.ok(d.maxPairs>0&&metrics.finite&&metrics.maxQuaternionError<1e-6);
 }
 assert.equal((await probeResidentGPU({gpu:null,dynamic:true})).backend,'cpu');
});

test('terrain prevents ground penetration and puts a resting sphere to sleep',()=>{
 const b=new Float32Array([0,1,0,.5,0,0,0,1,0,0,0,.5,0,0,0,1]);
 const out=terrainPipelineReference(b,120,1),metrics=terrainMetrics(out.bodies,out.rest);
 assert.equal(metrics.sleeping,1);assert.ok(metrics.maxGroundPenetration<1e-6);
 assert.ok(Math.abs(out.bodies[1]-gpuTerrainHeight(0,0)-.5)<1e-6);
 assert.equal(out.bodies[5],0);assert.equal(out.rest[3],30);
});
test('sleeping sphere wakes after a moving sphere contacts it',()=>{
 const h=gpuTerrainHeight(0,0)+.5;
 const b=new Float32Array([0,h,0,.5,0,0,0,1,0,0,0,.5,0,0,0,1,1.05,h,0,.5,-12,0,0,1,0,0,0,.5,0,0,0,1]);
 const rest=makeRestState(b);rest[3]=30;
 const out=terrainPipelineReference(b,1,1,rest);
 assert.equal(out.rest[3],0);assert.ok(out.bodies[4]<-1);
});
test('terrain fixtures remain finite with bounded ground penetration',async()=>{
 const f=makeResidentFixture(48),out=terrainPipelineReference(f.bodies,4,4),metrics=terrainMetrics(out.bodies,out.rest);
 assert.ok(metrics.finite&&metrics.maxQuaternionError<1e-6&&metrics.maxGroundPenetration<1e-6);
 assert.equal((await probeResidentGPU({gpu:null,terrain:true})).backend,'cpu');
});

test('CCD detects fast sphere crossing and conserves elastic momentum and energy',()=>{
 const b=makeCCDFixture(48),out=ccdReference(b);
 assert.equal(out.events,1);assert.equal(out.capped,false);
 assert.ok(out.bodies[0]<out.bodies[8]&&out.bodies[4]<0&&out.bodies[12]>0);
 assert.ok(Math.abs(out.bodies[4]+out.bodies[12])<1e-5);
 assert.ok(Math.abs(out.bodies[4]**2+out.bodies[12]**2-180000)<.1);
 assert.ok(Math.abs(sweptTOIReference(b.subarray(0,8),b.subarray(8,16),1/120)-.003)<1e-7);
});
test('CCD rejects miss and tangent and respects static collider',()=>{
 const b=makeCCDFixture(2);b[9]=2.3;
 assert.equal(ccdReference(b).events,0);
 b[9]=2.200001;assert.equal(ccdReference(b).events,0);
 b[9]=2;b[15]=0;
 const out=ccdReference(b);
 assert.equal(out.events,1);assert.equal(out.bodies[8],1);assert.ok(out.bodies[4]<0);
});
test('CCD event cap retains unsimulated time and supports repeated collisions',async()=>{
 const b=makeCCDFixture(2),out=ccdReference(b,1/120,1);
 assert.equal(out.events,1);assert.equal(out.capped,true);assert.ok(out.remaining>0);
 const continued=ccdReference(out.bodies,out.remaining,8);
 assert.equal(continued.capped,false);
 const full=ccdReference(b);
 assert.ok(Math.abs(continued.bodies[0]-full.bodies[0])<1e-6);
 assert.equal((await probeCCD_GPU({gpu:null})).backend,'cpu');
});

test('hash broadphase exactly matches brute force on sparse and dense fixtures',()=>{
 for(const n of [48,512,2048])for(const dense of [false,true]){
  const b=makeResidentFixture(n,dense).bodies,h=spatialGraphReference(b);
  assert.equal(compareSpatialGraph(h,dynamicGraphReference(b)).pass,true);
  assert.ok(h.aabbChecks<=n*(n-1));
 }
});
test('hash collisions, negative cells and variable radii never drop candidates',()=>{
 const b=makeResidentFixture(5,false).bodies;
 for(let i=0;i<5;i++){b[i*16]=-2+i*.45;b[i*16+1]=0;b[i*16+2]=0;b[i*16+3]=.1+i*.12;}
 const h=spatialGraphReference(b,1);
 assert.equal(compareSpatialGraph(h,dynamicGraphReference(b)).pass,true);
 assert.ok(h.pairs>0);
});
test('hash dense bucket is unbounded by candidate cap and missing GPU keeps CPU',async()=>{
 const b=makeResidentFixture(400,true).bodies;
 for(let i=0;i<400;i++){b[i*16]=0;b[i*16+1]=0;b[i*16+2]=0;}
 const h=spatialGraphReference(b,1);
 assert.equal(h.pairs,79800);assert.equal(h.degrees[399],399);
 assert.equal(compareSpatialGraph(h,dynamicGraphReference(b)).pass,true);
 assert.equal((await probeSpatialGPU({gpu:null})).backend,'cpu');
});

test('spatial solver CSR matches sorted brute graph exactly',()=>{
 for(const n of [48,512,2048])for(const dense of [false,true]){
  const b=makeResidentFixture(n,dense).bodies,h=spatialSolverGraph(b),a=dynamicGraphReference(b);
  assert.deepEqual(h.offsets,a.offsets);assert.deepEqual(h.neighbors,a.neighbors);
 }
});
test('resident spatial pipeline matches full brute-force state after multiple steps',()=>{
 for(const n of [48,512,2048]){
  const b=makeResidentFixture(n).bodies,a=dynamicPipelineReference(b,4,4),h=dynamicPipelineReference(b,4,4,spatialSolverGraph);
  assert.equal(h.graphBuilds,a.graphBuilds);assert.equal(h.maxPairs,a.maxPairs);
  assert.deepEqual(h.bodies,a.bodies);
 }
});
test('spatial terrain pipeline preserves sleep state and collision response',async()=>{
 const b=makeResidentFixture(48).bodies;
 for(let i=0;i<b.length;i+=16)b[i+1]=gpuTerrainHeight(b[i],b[i+2])+b[i+3]+.01;
 const rest=makeRestState(b),a=terrainPipelineReference(b,4,4,rest),h=terrainPipelineReference(b,4,4,rest,spatialSolverGraph);
 assert.deepEqual(h.bodies,a.bodies);assert.deepEqual(h.rest,a.rest);
 assert.equal((await probeResidentGPU({gpu:null,terrain:true,spatial:true})).backend,'cpu');
});

test('cape graph colors have disjoint endpoints and match production topology',()=>{
 const f=makeGPUCloth();assert.equal(f.state.length/8,357);assert.equal(f.edges.length,1954);
 let total=0;for(const color of f.colors){const used=new Set();for(const e of color){assert.ok(!used.has(e.a)&&!used.has(e.b));used.add(e.a);used.add(e.b);total++;}}
 assert.equal(total,f.edges.length);
});
test('colored cloth preserves shoulder anchors and back clearance under wind',()=>{
 for(const [cols,rows] of [[17,21],[33,41]]){
  const f=makeGPUCloth(cols,rows),out=clothReference(f,12,5,.6,[4,0,-3]),m=clothMetrics(f,out);
  assert.ok(m.finite&&m.anchorError===0&&m.maxBackPenetration<1e-6&&m.maxDisplacement>0&&m.maxStretch<1.5);
 }
});
test('cloth runs 120 steps without divergence and missing GPU retains CPU',async()=>{
 const f=makeGPUCloth(),out=clothReference(f,120,5,1),m=clothMetrics(f,out);
 assert.ok(m.finite&&m.anchorError===0&&m.maxStretch<2&&m.maxBackPenetration<1e-6);
 assert.throws(()=>makeGPUCloth(1,1));assert.equal((await probeClothGPU({gpu:null})).backend,'cpu');
});

test('XPBD tethered cloth lowers high-resolution stretch at equal pass count',()=>{
 const f=makeGPUCloth(33,41),old=clothMetrics(f,clothReference(f)),next=clothMetrics(f,clothReference(f,12,5,.6,[0,0,0],true));
 assert.ok(next.finite&&next.anchorError===0&&next.maxBackPenetration<1e-6);
 assert.ok(next.maxStretch<old.maxStretch);
});
test('nonlocal coincident vertices separate without moving fixed anchors',()=>{
 const f=makeGPUCloth(5,6),b=f.state.slice(),a=5*8,j=29*8;
 b.set(b.subarray(a,a+3),j);
 const out=clothSelfReference(f,b);
 assert.ok(Math.hypot(...[0,1,2].map(k=>out[a+k]-out[j+k]))>.014);
 assert.deepEqual(out.slice(0,5*8),b.slice(0,5*8));
});
test('XPBD tether projection and sustained cloth stability',async()=>{
 const f=makeGPUCloth(),b=f.state.slice(),i=340*8;
 b[i+1]-=2;clothTetherReference(f,b);
 assert.ok(Math.hypot(...[0,1,2].map(k=>b[i+k]-b[k]))<=f.tethers[340]*1.01+1e-6);
 const out=clothMetrics(f,clothReference(f,120,5,1,[0,0,0],true));
 assert.ok(out.finite&&out.anchorError===0&&out.maxStretch<1.5);
 assert.equal((await probeClothGPU({gpu:null,xpbd:true})).backend,'cpu');
});

test('cloth hash point separation matches brute force including collisions and negative cells',()=>{
 const f=makeGPUCloth(9,9),b=f.state.slice();
 for(let i=9;i<81;i++){b[i*8]=-(i%3)*.003;b[i*8+1]=1.1+(i%5)*.001;b[i*8+2]=-.3;}
 const expected=clothSelfReference(f,b),h=clothHashSeparation(f,b,1);
 assert.ok(h.contacts>0);assert.deepEqual(h.state,expected);
 assert.deepEqual(h.state.slice(0,9*8),b.slice(0,9*8));
});
test('hashed XPBD matches full brute force pipeline at both cape resolutions',()=>{
 for(const [c,r] of [[17,21],[33,41]]){
  const f=makeGPUCloth(c,r),a=clothReference(f,12,5,.6,[0,0,0],true),b=clothReference(f,12,5,.6,[0,0,0],true,true);
  assert.deepEqual(a,b);
  const h=clothHashSeparation(f,b);assert.ok(h.checks<h.bruteChecks/10);
 }
});
test('hashed self collision retains explicit unavailable fallback',async()=>{
 assert.equal((await probeClothGPU({gpu:null,hashed:true})).backend,'cpu');
});

test('GPU ragdoll mirrors 16-joint and 21 link/brace topology plus four span constraints',()=>{
 const f=makeGPURagdoll(2);
 assert.equal(f.state.length,256);assert.equal(f.constraints.length,25);
 assert.equal(f.constraints.filter(e=>e.minimum).length,4);
 assert.throws(()=>makeGPURagdoll(2049));
});
test('ragdoll CPU reference falls, preserves lengths and settles on terrain',()=>{
 const f=makeGPURagdoll(48),out=ragdollGPUReference(f,120),m=ragdollGPUMetrics(f,out);
 assert.ok(m.finite&&m.maxLengthError<.08&&m.maxSpanViolation<.04&&m.maxGroundPenetration<1e-5);
 assert.ok(m.grounded>0);
 assert.ok(out[1]<f.state[1]);
});
test('ragdoll batches remain independent and unavailable GPU keeps CPU',async()=>{
 const a=makeGPURagdoll(1),b=makeGPURagdoll(2);
 assert.deepEqual(ragdollGPUReference(a,30),ragdollGPUReference(b,30).slice(0,128));
 assert.equal((await probeRagdollGPU({gpu:null})).backend,'cpu');
});

test('ragdoll self pairs exclude linked and two-hop anatomy and rest overlaps',()=>{
 const f=makeGPURagdoll(1,true),links=f.constraints.filter(e=>e.minimum===0),pairs=f.constraints.filter(e=>e.minimum===2);
 assert.ok(pairs.length>0);
 const graph=Array.from({length:16},()=>new Set());
 for(const e of links){graph[e.a].add(e.b);graph[e.b].add(e.a);}
 for(const e of pairs){
  assert.ok(!graph[e.a].has(e.b)&&![...graph[e.a]].some(k=>graph[k].has(e.b)));
  assert.ok(e.len<=f.state[e.a*8+3]+f.state[e.b*8+3]+1e-7);
 }
 assert.ok(ragdollGPUMetrics(f,f.state).maxSelfOverlap<1e-6);
});
test('ragdoll collision projection resolves a forced nonlocal sphere overlap',()=>{
 const f=makeGPURagdoll(1,true),e=f.constraints.find(e=>e.minimum===2),a=e.a*8,b=e.b*8;
 // Isolate the minimum-distance projection from the bone constraints.
 f.constraints=[e];f.state.set(f.state.subarray(a,a+3),b);f.state.set(f.state.subarray(a+4,a+7),b+4);
 assert.ok(ragdollGPUMetrics(f,f.state).maxSelfOverlap>.04);
 const out=ragdollGPUReference(f,1);
 assert.ok(ragdollGPUMetrics(f,out).maxSelfOverlap<1e-6);
});
test('self-colliding ragdolls remain stable on terrain with bounded bone error',async()=>{
 const f=makeGPURagdoll(48,true),out=ragdollGPUReference(f,120),m=ragdollGPUMetrics(f,out);
 assert.ok(m.finite&&m.maxLengthError<.08&&m.maxSpanViolation<.04&&m.maxGroundPenetration<1e-5&&m.maxSelfOverlap<.02);
 assert.equal((await probeRagdollGPU({gpu:null,selfCollision:true})).backend,'cpu');
});

test('capsule closest point handles crossings, parallel segments and point degeneracy',()=>{
 const a=[-1,0,0],b=[1,0,0],c=[0,-1,0],d=[0,1,0];
 assert.equal(gpuClosestSegments(a,b,c,d).distance,0);
 assert.equal(gpuClosestSegments(a,b,[-1,1,0],[1,1,0]).distance,1);
 assert.equal(gpuClosestSegments(a,a,[0,0,0],[0,0,0]).distance,1);
 assert.ok(gpuCapsuleProject(a,b,c,d,.1)>.09);
 assert.ok(gpuClosestSegments(a,b,c,d).distance>.09999);
});
test('capsule topology excludes shared joints and initial penetration',()=>{
 const f=makeGPURagdoll(1,true,true);
 assert.ok(f.capsulePairs.length>0);
 for(const e of f.capsulePairs)assert.equal(new Set([e.a,e.b,e.c,e.d]).size,4);
 assert.ok(ragdollGPUMetrics(f,f.state).maxCapsuleOverlap<1e-6);
 assert.ok(RAGDOLL_CAPSULE_WGSL.includes('arrayLength(&capsules)'));
});
test('capsule ragdolls keep finite constraints on terrain',async()=>{
 const f=makeGPURagdoll(48,true,true),out=ragdollGPUReference(f,120),m=ragdollGPUMetrics(f,out);
 assert.ok(m.finite&&m.maxLengthError<.08&&m.maxSpanViolation<.04&&m.maxGroundPenetration<1e-5&&m.maxCapsuleOverlap<.02);
 assert.equal((await probeRagdollGPU({gpu:null,capsuleCollision:true})).backend,'cpu');
});

test('ragdoll prop proxy chooses nearest exit and leaves external points intact',()=>{
 const box={min:[0,0,0],max:[1,1,1]},p=[.02,.5,.5];
 const hit=gpuPropProject(p,.05,box);
 assert.equal(hit.axis,0);assert.equal(hit.sign,-1);assert.ok(Math.abs(p[0]+.05)<1e-7);
 assert.equal(gpuPropDepth(p,.05,box),null);
 assert.equal(gpuPropProject([2,2,2],.05,box),null);
});
test('ragdoll prop offset follows its independent scene tile',()=>{
 const box={min:[0,0,0],max:[1,1,1]},p=[4.02,.5,2.5];
 assert.equal(gpuPropProject(p,.05,box,[4,0,2]).axis,0);
 assert.ok(Math.abs(p[0]-3.95)<1e-6);
 assert.ok(RAGDOLL_PROP_WGSL.includes('arrayLength(&props)'));
});
test('ragdoll prop collision scene remains finite and bounded',async()=>{
 const f=makeGPURagdoll(48,true,true,true),out=ragdollGPUReference(f,120),m=ragdollGPUMetrics(f,out);
 assert.ok(m.finite&&m.maxLengthError<.08&&m.maxGroundPenetration<1e-5&&m.maxPropOverlap<.001);
 assert.equal((await probeRagdollGPU({gpu:null,propCollision:true})).backend,'cpu');
});

test('grounded ragdoll joint cannot exit a prop into the terrain',()=>{
 const r=.045,origin=[24,0,6],box={min:[.85,0,-.6],max:[1.05,3,.8]};
 const p=[24.847707748413086,0,5.874800205230713];p[1]=gpuTerrainHeight(p[0],p[2])+r;
 const h=gpuPropProject(p,r,box,origin,true);
 assert.ok(h&&!(h.axis===1&&h.sign===-1));assert.equal(gpuPropDepth(p,r,box,origin),null);
});
test('256 ragdolls satisfy all prop scene gates',()=>{
 const f=makeGPURagdoll(256,true,true,true),m=ragdollGPUMetrics(f,ragdollGPUReference(f,120));
 assert.ok(m.finite&&m.maxPropOverlap<.001&&m.maxGroundPenetration<1e-5&&m.maxLengthError<.08&&m.maxSpanViolation<.04&&m.maxSelfOverlap<.02&&m.maxCapsuleOverlap<.02);
});

test('soft body tetrahedra tile the cube with positive orientation',()=>{
 const f=makeGPUSoftBody(1);
 assert.equal(f.tets.length,6);assert.equal(f.edges.length,19);assert.ok(f.tets.every(t=>t.volume>0));
 assert.ok(Math.abs(f.restVolume-.216)<1e-7);
 assert.ok(Math.abs(softBodyGPUMetrics(f,f.state).maxVolumeError-.35)<1e-6);
});
test('volume projection restores compressed tetrahedron without moving its centroid',()=>{
 const p=[[0,0,0],[1,0,0],[0,.5,0],[0,0,1]],sum=()=>[0,1,2].map(k=>p.reduce((s,v)=>s+v[k],0));
 const before=sum();
 for(let i=0;i<10;i++)projectTetVolume(p,[0,1,2,3],1/6);
 assert.ok(Math.abs(signedTetVolume(...p)-1/6)<1e-6);
 assert.ok(sum().every((v,i)=>Math.abs(v-before[i])<1e-6));
});
test('volumetric bodies recover volume and settle without inverted tetrahedra',async()=>{
 const f=makeGPUSoftBody(48),out=softBodyGPUReference(f,120),m=softBodyGPUMetrics(f,out);
 assert.ok(m.finite&&m.inverted===0&&m.maxVolumeError<.05&&m.maxTetError<.1&&m.maxGroundPenetration<1e-5&&m.grounded>0);
 assert.equal((await probeSoftBodyGPU({gpu:null})).backend,'cpu');
});
test('soft body volume constraint improves compressed fixture recovery',()=>{
 const f=makeGPUSoftBody(1,.4),a=softBodyGPUMetrics(f,softBodyGPUReference(f,1,false)),b=softBodyGPUMetrics(f,softBodyGPUReference(f,1,true));
 assert.ok(b.maxVolumeError<a.maxVolumeError&&b.inverted===0);
});

test('soft sphere projection handles coincident centers and preserves external nodes',()=>{
 const p=[0,0,0],n=projectSoftSphere(p,[0,0,0],.5);
 assert.deepEqual(n,[1,0,0]);assert.deepEqual(p,[.5,0,0]);assert.equal(projectSoftSphere(p,[0,0,0],.5),null);
 assert.ok(SOFTBODY_IMPACT_WGSL.includes('binding(3)'));
});
test('soft body impact responds to rigid collider and recovers volume',()=>{
 const f=makeGPUSoftBody(1,.65,true),free={...f,collider:null};
 const a=softBodyGPUReference(f,24),b=softBodyGPUReference(free,24),m=softBodyGPUMetrics(f,a);
 assert.ok(a.some((v,i)=>Math.abs(v-b[i])>.01));
 assert.ok(m.finite&&m.inverted===0&&m.maxSphereOverlap<.001&&m.maxVolumeError<.05);
});
test('256 soft bodies remain stable with rigid sphere contacts',async()=>{
 const f=makeGPUSoftBody(256,.65,true),m=softBodyGPUMetrics(f,softBodyGPUReference(f,120));
 assert.ok(m.finite&&m.inverted===0&&m.maxVolumeError<.05&&m.maxTetError<.1&&m.maxSphereOverlap<.001&&m.maxGroundPenetration<1e-5);
 assert.equal((await probeSoftBodyGPU({gpu:null,impact:true})).backend,'cpu');
});

test('breakable bonds accumulate damage only above yield and never heal',()=>{
 const p=DESTRUCTION_MATERIALS.wood;
 assert.equal(bondDamage(0,.01,p),0);
 const d=bondDamage(0,.10,p);assert.ok(d>0&&d<1);
 assert.equal(bondDamage(d,0,p),d);assert.equal(bondDamage(1,0,p),1);
 assert.equal(bondDamage(0,.2,p),1);
 assert.ok(bondDamage(0,.1,DESTRUCTION_MATERIALS.stone)>bondDamage(0,.1,DESTRUCTION_MATERIALS.metal));
});
test('mild strain leaves all breakable bodies connected',()=>{
 const f=makeBreakableFixture(48,.01),m=destructionMetrics(f,destructionReference(f,120));
 assert.equal(m.broken,0);assert.equal(m.splitBodies,0);assert.ok(m.finite&&m.maxGroundPenetration<1e-5);
});
test('strong tensile load disconnects both faces without healing',async()=>{
 const f=makeBreakableFixture(48,.65),first=destructionReference(f,1),last=destructionReference({...f,state:first.state,damage:first.damage},119),m=destructionMetrics(f,last);
 assert.equal(m.broken,48*16);assert.equal(m.splitBodies,48);assert.equal(m.maxComponents,2);
 assert.ok(last.damage.every((v,i)=>v>=first.damage[i])&&m.finite&&m.maxGroundPenetration<1e-5);
 assert.equal((await probeDestructionGPU({gpu:null})).backend,'cpu');
});

test('fragment component IDs and mass proxy remain consistent for intact and split bodies',()=>{
 for(const load of [.01,.65]){
  const f=makeBreakableFixture(48,load),r=destructionReference(f,120),c=fragmentComponents(f,r);
  for(let i=0;i<48;i++){
   const l=c.labels.slice(i*8,i*8+8);assert.equal(new Set(l).size,load<.1?1:2);
   let mass=0;
   for(let k=0;k<8;k++)mass+=c.fragments[(i*8+k)*8+3];
   assert.equal(mass,8);
   for(let k=0;k<8;k++){const o=(i*8+l[k])*8,p=(i*8+k)*8;assert.ok(Math.hypot(...[0,1,2].map(j=>r.state[p+j]-c.fragments[o+j]))+r.state[p+3]<=c.fragments[o+7]+1e-5);}
  }
 }
});
test('fragment IDs handle isolated particles and transitive connectivity',()=>{
 const f=makeBreakableFixture(1),r={state:f.state,damage:new Float32Array(f.bonds.length).fill(1)};
 const a=fragmentComponents(f,r);assert.deepEqual(Array.from(a.labels),[0,1,2,3,4,5,6,7]);
 for(const [x,y] of [[0,7],[6,7],[2,6]])r.damage[f.bonds.findIndex(e=>e.a===x&&e.b===y)]=0;
 const b=fragmentComponents(f,r);assert.deepEqual(Array.from(b.labels),[0,1,0,3,4,5,0,0]);assert.equal(b.fragments[3],4);
});
test('fragment summary returns mean particle velocity and conservative radius',()=>{
 const f=makeBreakableFixture(1),r={state:f.state.slice(),damage:f.damage};
 for(let i=0;i<8;i++)r.state[i*8+4]-=1/120;
 const c=fragmentComponents(f,r);assert.ok(Math.abs(c.fragments[4]-1)<1e-5);assert.equal(c.fragments[3],8);assert.ok(c.fragments[7]>.5);
});

test('fragment rigid conversion preserves count mass and excludes empty slots',()=>{
 const f=new Float32Array([0,2,0,4,1,0,0,.5,0,0,0,0,0,0,0,0,.8,2,0,2,-1,0,0,.5]);
 const b=fragmentRigidState(f),g=fragmentActiveGraph(b);
 assert.equal(b[7],.25);assert.equal(b[39],.5);assert.equal(g.pairs,1);assert.equal(g.offsets[1],g.offsets[2]);
});
test('fragment contacts transfer momentum and generate friction spin',()=>{
 const f=new Float32Array([0,2,0,4,2,1,0,.5,.8,2,0,2,-2,0,0,.5]);
 const before=fragmentContactMetrics(fragmentRigidState(f)),b=fragmentCollisionReference(f),after=fragmentContactMetrics(b);
 assert.equal(before.contacts,1);assert.ok(after.maxDepth<1e-6&&after.maxSpin>0&&after.energy<=before.energy+1e-5);
 assert.ok(after.momentum.every((v,i)=>Math.abs(v-before.momentum[i])<1e-5));
 assert.ok(b[14]!==0||b[30]!==0);
});
test('post fracture sphere proxy solver accepts sparse identified fragments',async()=>{
 const f=makeBreakableFixture(48,.45),d=destructionReference(f,120),c=fragmentComponents(f,d),out=fragmentCollisionReference(c.fragments),a=fragmentContactMetrics(out);
 assert.ok(a.finite&&a.active===c.fragments.filter((v,i)=>i%8===3&&v>0).length);
 assert.equal((await probeDestructionGPU({gpu:null,collision:true})).backend,'cpu');
});

test('fragment feedback transfers linear and angular velocity without changing shape',()=>{
 const f=makeBreakableFixture(1,.65),r=destructionReference(f,1),c=fragmentComponents(f,r),b=fragmentRigidState(c.fragments);
 const slot=c.labels[0];b[slot*16]+=.2;b[slot*16+4]+=1;b[slot*16+10]=2;
 const out=fragmentFeedback(r.state,c.labels,c.fragments,b),m=fragmentFeedbackMetrics(f,r,c.labels,c.fragments,b,out);
 assert.ok(m.finite&&m.maxCenterXZError<1e-6&&m.maxVelocityError<1e-4&&m.maxInternalLengthError<1e-6);
 assert.ok(Math.abs(out[0]-r.state[0]-.2)<1e-6);
 const deltaX=(out[0]-out[4]-r.state[0]+r.state[4])*120;
 assert.ok(Math.abs(deltaX-(1-2*(r.state[1]-c.fragments[slot*8+1])))<1e-4);
});
test('fragment feedback is identity when no contact correction or terrain lift is needed',()=>{
 const f=makeBreakableFixture(1,.01),r=destructionReference(f,1),c=fragmentComponents(f,r);
 assert.deepEqual(fragmentFeedback(r.state,c.labels,c.fragments,fragmentRigidState(c.fragments)),r.state);
});
test('batch fracture feedback preserves internal distances and terrain clearance',()=>{
 const f=makeBreakableFixture(256,.45),r=destructionReference(f,120),c=fragmentComponents(f,r),b=fragmentCollisionReference(c.fragments),s=fragmentFeedback(r.state,c.labels,c.fragments,b),m=fragmentFeedbackMetrics(f,r,c.labels,c.fragments,b,s);
 assert.ok(m.finite&&m.maxCenterXZError<.001&&m.maxVelocityError<.005&&m.maxInternalLengthError<.001&&m.maxGroundPenetration<1e-5);
 assert.equal(s.length,r.state.length);
});
test('component terrain lift resolves downward displacement without deforming the fragment',()=>{
 const f=makeBreakableFixture(1,.65),r=destructionReference(f,120),c=fragmentComponents(f,r),b=fragmentRigidState(c.fragments);
 b[1]-=.2;
 const out=fragmentFeedback(r.state,c.labels,c.fragments,b),m=fragmentFeedbackMetrics(f,r,c.labels,c.fragments,b,out);
 assert.ok(m.maxTerrainLift>.1&&m.maxGroundPenetration<1e-6&&m.maxInternalLengthError<1e-6);
});

test('coupled fracture state is identical when substeps are split across batches',()=>{
 const f=makeBreakableFixture(4,.45),full=coupledDestructionReference(f,24),a=coupledDestructionReference(f,7),b=coupledDestructionReference({...f,state:a.corrected,damage:a.damage},17);
 assert.deepEqual(full.corrected,b.corrected);assert.deepEqual(full.damage,b.damage);assert.deepEqual(full.labels,b.labels);
});
test('coupled fracture preserves intact mild-load bodies and irreversible strong-load breaks',()=>{
 for(const load of [.01,.65]){
  const f=makeBreakableFixture(48,load),r=coupledDestructionReference(f,24),m=destructionMetrics(f,{state:r.corrected,damage:r.damage});
  assert.ok(m.finite&&m.maxGroundPenetration<1e-5);
  assert.equal(m.splitBodies,load<.1?0:48);assert.equal(m.broken,load<.1?0:48*16);
 }
});
test('coupled contacts change the trajectory and preserve particle count',async()=>{
 const f=makeBreakableFixture(4,.45),a=coupledDestructionReference(f,24),b=destructionReference(f,24);
 assert.ok(a.corrected.some((v,i)=>Math.abs(v-b.state[i])>.001));
 assert.equal(a.corrected.length,f.state.length);
 assert.equal((await probeDestructionGPU({gpu:null,coupled:true})).backend,'cpu');
});

test('WGSL regression: reserved pass and move identifiers are absent from affected shader sources',()=>{
 for(const shader of [CCD_WGSL,RAGDOLL_GPU_WGSL,RAGDOLL_CAPSULE_WGSL,RAGDOLL_PROP_WGSL,SOFTBODY_GPU_WGSL,SOFTBODY_IMPACT_WGSL,DESTRUCTION_GPU_WGSL,FRAGMENT_COMPONENT_WGSL]){
  assert.ok(!/\b(?:var|let|fn)\s+(?:move|pass)\b/.test(shader));
 }
 assert.ok(CCD_WGSL.includes('fn advanceContact('));
});

test('shared Float32 terrain approximation stays within 5 micrometers of analytic height',()=>{
 let max=0;
 for(let x=-128;x<=128;x+=1.7)for(let z=-128;z<=128;z+=2.3){
  const analytic=missionTerrainHeight(x,z);
  max=Math.max(max,Math.abs(gpuTerrainHeight(x,z)-analytic));
 }
 assert.ok(max<5e-6);
});

test('resident cloth reference preserves clock across submissions',()=>{
 const f=makeGPUCloth(),a=clothReference(f,3,5,.6,[0,0,0],true,true),b=clothReference({...f,state:a},3,5,.6,[0,0,0],true,true,3);
 assert.deepEqual(b,clothReference(f,6,5,.6,[0,0,0],true,true));
});
test('resident cloth unavailable adapter is explicit',async()=>{
 assert.equal(await createResidentClothGPU({gpu:null}),null);
 assert.equal((await probeResidentClothGPU({gpu:null})).status,'unavailable');
});

test('resident ragdoll unavailable adapter stays explicit',async()=>{
 assert.equal(await createResidentRagdollGPU(makeGPURagdoll(1,true,true,true),{gpu:null}),null);
 assert.equal((await probeResidentRagdollGPU({gpu:null})).status,'unavailable');
});

test('gameplay fragment packing preserves live IDs, inactive slots and sleep',async()=>{
 const a=[{id:19,p:[1,2,3],v:[0,0,0],radius:.4,invMass:2,drag:.55,sleepState:{quiet:.25,sleeping:true}}],p=packFragmentGPU(a,4);
 assert.equal(p.state[7],2);assert.equal(p.state[23],0);assert.equal(p.rest[3],30);assert.equal(fragmentActiveGraph(p.state).pairs,0);
 const b=unpackFragmentGPU(a,{bodies:p.state,rest:p.rest});assert.equal(b[0].id,19);assert.equal(b[0].sleepState.sleeping,true);
 assert.throws(()=>packFragmentGPU([...a,...a],4));
 assert.equal(await createFragmentGPUSession({gpu:null}),null);
 assert.equal((await probeGameplayFragmentsGPU({gpu:null})).status,'unavailable');
});

test('surface projection preserves rest vertices and caps four mode displacement',async()=>{
 const rest=[[0,0,0],[1,0,0]],m={dir:[0,1,0],x:.2,weights:[1,0]};
 const a=surfaceProjectionReference(rest,[m,m,m,m]);assert.ok(Math.abs(a[1]-.16)<1e-6);assert.deepEqual(Array.from(a.slice(4)),[1,0,0,0]);
 assert.throws(()=>packSurfaceModes(rest,[m,m,m,m,m]));
 assert.equal(await createSurfaceGPUSession(rest,{gpu:null}),null);assert.equal((await probeGameplaySurfaceGPU({gpu:null})).status,'unavailable');
});

test('flat closed fluid basin stays exactly at rest and rejects unstable timestep',()=>{
 const f=makeFluidGrid(16,16,0);assert.deepEqual(fluidReference(f,120),f.state);
 assert.throws(()=>fluidReference({...f,dt:1},1));
});
test('fluid waves conserve excess volume and respect impermeable walls',()=>{
 for(const n of [32,64]){
  const f=makeFluidGrid(n,n),before=fluidMetrics(f),after=fluidMetrics(f,fluidReference(f,240));
  assert.ok(after.finite&&after.minDepth>0&&after.boundaryFlux===0&&Math.abs(after.mass-before.mass)<1e-5&&after.energy<before.energy*1.1);
  assert.ok(after.maxSpeed>0&&after.maxWave<before.maxWave);
 }
});
test('fluid state continuation is identical and waves propagate outward',async()=>{
 const f=makeFluidGrid(32,32),first=fluidReference(f,13),second=fluidReference({...f,state:first},47),full=fluidReference(f,60);
 assert.deepEqual(second,full);
 assert.ok(full.some((v,i)=>i%4===0&&Math.abs(v-f.state[i])>.001));
 assert.equal((await probeFluidGPU({gpu:null})).status,'unavailable');
});

test('fluid footsteps conserve volume including at boundary and reject bad indices',()=>{
 const f=makeFluidGrid(32,32,0);assert.equal(fluidImpulse(f,f.state,0,0),true);assert.equal(fluidImpulse(f,f.state,32,0),false);
 assert.ok(Math.abs(fluidMetrics(f).mass)<1e-8);assert.ok(fluidMetrics(f).maxWave>0);
 const out=fluidReference(f,60);assert.ok(Math.abs(fluidMetrics(f,out).mass)<1e-7);
});
test('hybrid fluid replays a failed in-flight batch and retains queued ripples',async()=>{
 const f=makeFluidGrid(16,16,0);let reject,closed=0;
 const c=createHybridFluid(f,{clock:()=>0,open:async()=>({step:()=>new Promise((a,b)=>reject=b),dispose:()=>closed++})});
 const flush=()=>new Promise(r=>setTimeout(r,0));await flush();c.disturb(3,3);c.advance(.025);await flush();c.disturb(8,8);reject(Error('lost'));await flush();
 assert.equal(c.stats().backend,'cpu');assert.equal(c.stats().steps,3);assert.equal(closed,1);
 c.advance(.025);assert.equal(c.stats().steps,6);assert.ok(Math.abs(c.stats().mass)<1e-7);c.dispose();
});
test('fluid GPU absence is explicit',async()=>{
 assert.equal(await createFluidGPUSession(makeFluidGrid(8,8),{gpu:null}),null);assert.equal((await probeGameplayFluidGPU({gpu:null})).status,'unavailable');
});

test('fluid shader avoids reserved target identifier',()=>{
 assert.ok(!/\bvar<storage,read_write>\s+target\b/.test(FLUID_WGSL));
 assert.ok(FLUID_WGSL.includes('outputState[i]'));
});
test('shared device deduplicates concurrent requests and releases only after last lease',async()=>{
 let requests=0,destroyed=0;
 const gpu={requestAdapter:async()=>{requests++;return {requestDevice:async()=>({destroy(){destroyed++;}})};}};
 const m=createGameplayGPUManager(gpu),[a,b]=await Promise.all([m.acquire(),m.acquire()]);
 assert.equal(a.device,b.device);assert.equal(requests,1);assert.equal(m.stats().activeLeases,2);
 a.release();a.release();assert.equal(destroyed,0);assert.equal(b.isLost(),false);
 b.release();assert.equal(destroyed,1);assert.equal(m.stats().activeLeases,0);
 const c=await m.acquire();assert.equal(requests,2);c.release();assert.equal(destroyed,2);
 assert.equal(getGameplayGPUManager(gpu),getGameplayGPUManager(gpu));
});
test('shared manager isolates lost generation from replacement device',async()=>{
 let resolveLoss,created=0,destroyed=0;
 const gpu={requestAdapter:async()=>({requestDevice:async()=>({id:++created,lost:new Promise(r=>resolveLoss=r),destroy(){destroyed++;}})})};
 const m=createGameplayGPUManager(gpu),a=await m.acquire(),b=await m.acquire();
 resolveLoss({reason:'unknown'});await Promise.resolve();assert.equal(a.isLost(),true);assert.equal(b.isLost(),true);
 const c=await m.acquire();assert.equal(c.device.id,2);a.release();b.release();assert.equal(c.isLost(),false);assert.equal(destroyed,0);
 c.release();assert.equal(destroyed,1);assert.equal(m.stats().losses,1);assert.equal(m.stats().activeLeases,0);
});
test('shared device failure clears pending lease accounting and can retry',async()=>{
 let n=0;
 const m=createGameplayGPUManager({requestAdapter:async()=>{n++;if(n===1)throw Error('denied');return null;}});
 const result=await Promise.allSettled([m.acquire(),m.acquire()]);assert.ok(result.every(r=>r.status==='rejected'));assert.equal(m.stats().activeLeases,0);
 assert.equal(await m.acquire(),null);assert.equal(n,2);assert.equal(m.stats().activeLeases,0);
 assert.equal((await probeSharedGameplayGPU({gpu:null})).status,'unavailable');
});

test('physics scheduler orders simultaneous submissions, allows one oversized batch and ages waiting jobs',async()=>{
 const s=createPhysicsScheduler({clock:()=>0}),order=[];
 const flush=()=>new Promise(r=>setTimeout(r,0));
 const low=s.enqueue({},'fluid',800,()=>{order.push('water');});
 const high=s.enqueue({},'ragdoll',800,()=>{order.push('ragdoll');});
 s.beginFrame(1/60);await flush();assert.deepEqual(order,['ragdoll']);assert.equal(s.stats().queued,1);
 for(let i=0;i<12;i++)s.beginFrame(.05);
 const later=s.enqueue({},'ragdoll',800,()=>{order.push('later');});
 await flush();assert.deepEqual(order,['ragdoll','water']);assert.equal(s.stats().budgetDispatches,160);
 s.beginFrame(.05);await Promise.all([low,high,later]);assert.deepEqual(order,['ragdoll','water','later']);
});
test('physics scheduler rejects duplicate owners, cancels queued work and limits concurrency',async()=>{
 const s=createPhysicsScheduler({clock:()=>0}),owner={},other={},flush=()=>new Promise(r=>setTimeout(r,0));let finish,started=0;
 const first=s.enqueue(owner,'cloth',1,()=>{started++;return new Promise(r=>finish=r);});
 const second=s.enqueue(other,'fluid',1,()=>{started++;});
 const duplicate=await s.enqueue(owner,'cloth',1,()=>{}).then(()=>false,()=>true);assert.equal(duplicate,true);
 s.beginFrame(1/60);await flush();assert.equal(started,1);assert.equal(s.stats().active,'cloth');
 const cancelled=second.then(()=>false,()=>true);s.cancel(other);assert.equal(await cancelled,true);
 finish();await first;await flush();assert.equal(started,1);assert.equal(s.stats().cancelled,1);
});
test('gameplay buffer budget tracks shared leases and rejects over-allocation',async()=>{
 const m=createGameplayGPUManager({requestAdapter:async()=>({requestDevice:async()=>({destroy(){}})})},{bufferBudgetBytes:128});
 const [a,b]=await Promise.all([m.acquire(),m.acquire()]);
 a.reserve(64);b.reserve(32);assert.equal(m.stats().allocatedBufferBytes,96);
 assert.throws(()=>b.reserve(33));a.release();b.reserve(96);assert.equal(m.stats().peakAllocatedBufferBytes,128);
 b.release();assert.equal(m.stats().allocatedBufferBytes,0);
});

test('cosmetic LOD batches distant updates without changing elapsed solver time',()=>{
 for(const [distance,ms,expected] of [[0,16,60],[12,16,30],[30,16,20],[12,40,20]]){
  const l=createPhysicsLOD();let sum=0,calls=0;
  for(let i=0;i<60;i++){const n=l.sample(1/60,distance,ms);sum+=n;if(n)calls++;assert.ok(n<=.05);}
  assert.equal(calls,expected);assert.ok(Math.abs(sum-1)<1e-8);assert.equal(l.stats().droppedSeconds,0);
 }
});
test('cosmetic LOD hysteresis, forced interaction and bounded batches',()=>{
 const l=createPhysicsLOD();l.sample(.01,10);assert.equal(l.stats().level,'mid');
 l.sample(.01,8);assert.equal(l.stats().level,'mid');l.sample(.01,6);assert.equal(l.stats().level,'near');
 l.reset();assert.equal(l.sample(.01,30),0);assert.equal(l.sample(.01,30,16,true),.02);
 l.reset();for(let i=0;i<10;i++)assert.ok(l.sample(.1,30,40)<=.05);
});
test('scheduled gameplay GPU probe reports unavailable without adapter',async()=>{
 assert.equal((await probeScheduledGameplayGPU({gpu:null})).status,'unavailable');
});

test('scheduler permits immediate next batch after previous result resolves',async()=>{
 const s=createPhysicsScheduler({clock:()=>0}),owner={};s.beginFrame(1/60);
 const a=await s.enqueue(owner,'cloth',1,()=>1);const b=await s.enqueue(owner,'cloth',1,()=>2);
 assert.equal(a,1);assert.equal(b,2);assert.equal(s.stats().completed,2);assert.equal(s.stats().active,null);
});
test('stress latency percentiles use nearest rank and reject invalid measurements',()=>{
 const a=physicsLatencySummary([9,1,5,2,3]);
 assert.deepEqual(a,{count:5,meanMs:4,p50Ms:3,p95Ms:9,maxMs:9});
 assert.throws(()=>physicsLatencySummary([]));assert.throws(()=>physicsLatencySummary([NaN]));
});
test('unified stress requires a real browser adapter',async()=>{
 assert.equal((await probeUnifiedPhysicsStress({gpu:null})).status,'unavailable');
});


test('CPU and GPU heightfields include authored practice and arena floors',()=>{
 for(const [x,z,top] of [[0,37,.27],[0,88,.16],[0,42,.27],[0,101,.16]]){
  assert.equal(missionTerrainHeight(x,z),Math.max(top,missionBaseTerrainHeight(x,z)));
  assert.ok(Math.abs(gpuTerrainHeight(x,z)-missionTerrainHeight(x,z))<5e-6);
 }
 for(const [x,z] of [[10,33],[0,42.01],[0,101.01],[0,54]]){
  assert.equal(missionTerrainHeight(x,z),missionBaseTerrainHeight(x,z));
  assert.ok(Math.abs(gpuTerrainHeight(x,z)-missionTerrainHeight(x,z))<5e-6);
 }
});


test('armor GPU packing keeps unused slots isolated and rejects invalid proxies',async()=>{
 const {packArmorSpheres,broadphaseReference,compareBroadphase,probeArmorBroadphaseGPU}=await import('../assets/physics-webgpu.mjs');
 const data=packArmorSpheres([[0,0,0,.05],[.07,0,0,.05]],64),mask=broadphaseReference(data);
 assert.equal(compareBroadphase(mask,mask).pairs,1);
 assert.equal(compareBroadphase(broadphaseReference(packArmorSpheres([])),broadphaseReference(packArmorSpheres([]))).pairs,0);
 assert.throws(()=>packArmorSpheres([[0,0,0,-1]]));
 assert.throws(()=>packArmorSpheres([[0,0,0,.1],[0,0,0,.1]],1));
 assert.equal((await probeArmorBroadphaseGPU({gpu:null})).status,'unavailable');
});


test('armor contact table preserves upper triangle and excludes broadphase-only pairs',async()=>{
 const {packArmorSpheres,armorContactTableReference,probeArmorContactsGPU}=await import('../assets/physics-webgpu.mjs');
 const table=armorContactTableReference(packArmorSpheres([[0,0,0,.05],[.06,0,0,.05],[.09,.09,0,.05]],4));
 assert.equal(table.length,64);assert.ok(Math.abs(table[7]-.04)<1e-6);assert.equal(table[4],1);
 assert.equal(table[11],0);assert.equal(table[19],0);assert.equal(table[63],0);
 assert.equal((await probeArmorContactsGPU({gpu:null})).status,'unavailable');
});


test('armor impulse reference excludes same limb and clamps velocity changes',async()=>{
 const {packArmorSpheres,armorContactTableReference,packArmorMotion,armorImpulseReference,probeArmorImpulseGPU}=await import('../assets/physics-webgpu.mjs');
 const table=armorContactTableReference(packArmorSpheres([[0,0,0,.05],[.06,0,0,.05]],4));
 let motion=packArmorMotion([[1,1,0,1],[-1,0,0,2]],4,.1),out=armorImpulseReference(table,motion.data,motion.settings[0]);
 assert.ok(out[0]<0&&out[1]<0&&out[4]>0);assert.equal(out[3],1);assert.ok(Math.hypot(...out.subarray(0,3))<=1.50001);
 motion=packArmorMotion([[1,1,0,1],[-1,0,0,1]],4,.1);out=armorImpulseReference(table,motion.data,motion.settings[0]);assert.ok(out.every(x=>x===0));
 assert.equal((await probeArmorImpulseGPU({gpu:null})).status,'unavailable');
});


test('armor crowd reference scales independently through 200 characters',async()=>{
 const {makeArmorCrowdFixture,armorCrowdReference,probeArmorCrowdGPU}=await import('../assets/physics-webgpu.mjs');
 const single=armorCrowdReference(makeArmorCrowdFixture(1,2));
 for(const n of [10,50,100,200]){
  const f=makeArmorCrowdFixture(n,2),out=armorCrowdReference(f);
  assert.equal(out.length,n*64);assert.deepEqual(out.slice(0,64),single);
  assert.ok(out.every(Number.isFinite));
  for(let i=0;i<out.length;i+=4)assert.ok(Math.hypot(...out.subarray(i,i+3))<=1.50001);
  assert.ok(out.some((x,i)=>i%4===3&&x>0));
 }
 assert.throws(()=>makeArmorCrowdFixture(201));assert.equal((await probeArmorCrowdGPU({gpu:null})).status,'unavailable');
});


test('entry crowd has 200 stable NPC identities and real pose-driven collider snapshots',async()=>{
 const {makeCrowdActors,crowdActorPose,packCrowdActors,armorCrowdReference,createCrowdPhysicsSession}=await import('../assets/physics-webgpu.mjs');
 const actors=makeCrowdActors();assert.equal(new Set(actors.map(a=>a.id)).size,200);
 assert.ok(actors.every(a=>Math.abs(a.x)>5&&a.z>=23));
 const first=packCrowdActors(actors,0),second=packCrowdActors(actors,.2,first.spheres,.2);
 assert.equal(second.spheres.length,12800);assert.deepEqual(Array.from(first.spheres.slice(0,3)),crowdActorPose(actors[0],0)[0].center.map(Math.fround));
 assert.ok(second.motion.some((v,i)=>i%4!==3&&v!==0));
 assert.ok(armorCrowdReference(second).every(Number.isFinite));
 assert.equal(await createCrowdPhysicsSession(200,{gpu:null}),null);
});


test('crowd steering remains bounded and deterministic for 200 actors',async()=>{
 const {makeCrowdActors,makeCrowdNavigation,advanceCrowdNavigation}=await import('../assets/physics-webgpu.mjs');
 const a=makeCrowdNavigation(makeCrowdActors()),b=makeCrowdNavigation(makeCrowdActors());let s;
 for(let i=0;i<240;i++){
  s=advanceCrowdNavigation(a,.05,i*.05,{x:0,z:30});advanceCrowdNavigation(b,.05,i*.05,{x:0,z:30});
  assert.ok(s.maxSpeed<=1.250001&&s.checks<200*199);
  assert.equal(s.walking+s.waiting+s.yielding,200);
  assert.ok(a.every(p=>Math.abs(p.x)>=5.4-1e-8&&Math.abs(p.z-p.homeZ)<=1.500001));
 }
 assert.deepEqual(a,b);assert.ok(a.some(p=>Math.abs(p.z-p.homeZ)>.05));
 const pair=makeCrowdNavigation(makeCrowdActors(2));pair[1].homeX=pair[0].homeX;pair[1].x=pair[0].x+.15;pair[1].z=pair[0].z;
 const before=Math.abs(pair[0].x-pair[1].x);
 const result=advanceCrowdNavigation(pair,.05,0);assert.equal(result.yielding,2);assert.ok(Math.hypot(pair[0].x-pair[1].x,pair[0].z-pair[1].z)>before);
});


test('crowd A star avoids obstacles, respects budget and rejects blocked movement',async()=>{
 const {createCrowdNavGrid,placeCrowdOnGrid,makeCrowdActors,makeCrowdNavigation,advanceCrowdNavigation}=await import('../assets/physics-webgpu.mjs');
 const nav=createCrowdNavGrid([{minX:6.6,maxX:7.3,minZ:24,maxZ:25}],{z0:20,z1:30});
 const start=nav.id(6.25,22.25),goal=nav.id(6.25,27.25),route=nav.path(start,goal);
 assert.ok(route&&route.route.length>2);assert.ok(route.route.every(p=>nav.free(nav.id(...p))));
 assert.equal(nav.path(start,goal,0),null);assert.equal(nav.canMove(6.25,22.25,6.25,27.25),false);
 const actors=makeCrowdNavigation(makeCrowdActors(8));const placed=placeCrowdOnGrid(actors,nav);assert.equal(placed.placed,8);
 for(let i=0;i<100;i++){const s=advanceCrowdNavigation(actors,.05,i*.05,null,nav);assert.ok(s.planned<=8&&s.expanded<=4096);assert.ok(actors.every(a=>!a.navActive||nav.free(nav.id(a.x,a.z))));}
});
