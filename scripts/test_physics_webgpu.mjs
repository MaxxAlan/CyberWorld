import test from 'node:test';
import assert from 'node:assert/strict';
import {makeGPUFixture,integrateGPUReference,compareGPUResult,gpuCapability,probePhysicsGPU,makeBroadphaseFixture,broadphaseReference,compareBroadphase,probeBroadphaseGPU} from '../assets/physics-webgpu.mjs';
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
