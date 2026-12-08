import test from 'node:test';
import assert from 'node:assert/strict';
import {makeGPUFixture,integrateGPUReference,compareGPUResult,gpuCapability,probePhysicsGPU} from '../assets/physics-webgpu.mjs';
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
