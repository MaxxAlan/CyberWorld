import test from 'node:test';
import assert from 'node:assert/strict';
import {CASES,evaluateProbe,runWebGPUQA,isHardwareAdapter} from './webgpu_qa.mjs';
test('QA never treats unavailable, empty or skipped-only probes as passing',()=>{
 for(const r of [null,{status:'unavailable',rows:[{pass:true}]},{status:'verified',rows:[]},{status:'verified',rows:[{pass:true,skipped:true}]},{status:'verified',rows:[{pass:false}]}])assert.equal(evaluateProbe(r),false);
 assert.equal(evaluateProbe({status:'verified',rows:[{pass:true}]}),true);
});
test('QA reports missing adapter as blocked',async()=>{
 assert.equal((await runWebGPUQA({},{gpu:null})).status,'blocked');
 assert.equal((await runWebGPUQA({},{gpu:{requestAdapter:async()=>null}})).status,'blocked');
});
test('QA runs all shader and probe cases and fails on validation errors',async()=>{
 let destroyed=0;
 const gpu={requestAdapter:async()=>({info:{vendor:'mock'},requestDevice:async()=>({createShaderModule:({code})=>({getCompilationInfo:async()=>({messages:code==='bad'?[{type:'error',message:'mock error'}]:[]})}),destroy(){destroyed++;}})})};
 const physics={TEST_WGSL:'good'};
 for(const [,fn] of CASES)physics[fn]=async()=>({status:'verified',rows:[{pass:true}]});
 const pass=await runWebGPUQA(physics,{gpu});assert.equal(pass.status,'verified');assert.equal(pass.cases.length,CASES.length);
 physics.BAD_WGSL='bad';
 const fail=await runWebGPUQA(physics,{gpu});assert.equal(fail.status,'failed');assert.equal(fail.shaders.filter(r=>!r.pass).length,1);assert.equal(destroyed,2);
 delete physics.BAD_WGSL;
 physics.probeCCD_GPU=async()=>({status:'unavailable',rows:[]});
 assert.equal((await runWebGPUQA(physics,{gpu})).status,'failed');
});

test('hardware acceptance rejects fallback, software and unknown adapters',()=>{
 assert.equal(isHardwareAdapter(null),false);
 assert.equal(isHardwareAdapter({vendor:'NVIDIA'}),false);
 assert.equal(isHardwareAdapter({vendor:'google',architecture:'swiftshader',isFallbackAdapter:false}),false);
 assert.equal(isHardwareAdapter({isFallbackAdapter:true}),false);
 assert.equal(isHardwareAdapter({vendor:'NVIDIA',architecture:'turing',isFallbackAdapter:false}),true);
});
test('hardware mode blocks fallback adapter before requesting a device',async()=>{
 const gpu={requestAdapter:async()=>({info:{vendor:'google',architecture:'swiftshader',isFallbackAdapter:true},requestDevice:async()=>{throw Error('must not run');}})};
 const r=await runWebGPUQA({},{gpu,requireHardware:true});
 assert.equal(r.status,'blocked');assert.equal(r.shaders.length,0);assert.equal(r.cases.length,0);
});
test('hardware mode checks adapter selection independently for each probe',async()=>{
 let calls=0;
 const gpu={requestAdapter:async()=>++calls===1?{info:{vendor:'NVIDIA',isFallbackAdapter:false},requestDevice:async()=>({createShaderModule:()=>({getCompilationInfo:async()=>({messages:[]})}),destroy(){}})}:{info:{isFallbackAdapter:true}}};
 const physics={TEST_WGSL:'good'};
 for(const [,fn] of CASES)physics[fn]=async({gpu})=>{await gpu.requestAdapter();return {status:'verified',rows:[{pass:true}]};};
 const r=await runWebGPUQA(physics,{gpu,requireHardware:true});
 assert.equal(r.status,'failed');assert.equal(r.cases.every(c=>!c.pass),true);assert.equal(calls,CASES.length+1);
});
