// Browser WebGPU acceptance: software adapters are valid for correctness,
// but must never be reported as discrete-GPU performance.
export const CASES=[
 ['integration','probePhysicsGPU',{}],
 ['broadphase','probeBroadphaseGPU',{}],
 ['narrowphase','probeNarrowphaseGPU',{}],
 ['contact-solver','probeSolverGPU',{}],
 ['angular-solver','probeAngularSolverGPU',{}],
 ['resident-fixed','probeResidentGPU',{}],
 ['resident-dynamic','probeResidentGPU',{dynamic:true}],
 ['resident-terrain','probeResidentGPU',{terrain:true}],
 ['resident-spatial-terrain','probeResidentGPU',{terrain:true,spatial:true}],
 ['ccd','probeCCD_GPU',{}],
 ['spatial','probeSpatialGPU',{}],
 ['cloth','probeClothGPU',{grids:[[17,21]],steps:12}],
 ['cloth-xpbd','probeClothGPU',{grids:[[17,21]],steps:12,xpbd:true}],
 ['cloth-hash','probeClothGPU',{grids:[[17,21]],steps:12,hashed:true}],
 ['cloth-resident','probeResidentClothGPU',{}],
 ['ragdoll','probeRagdollGPU',{steps:120}],
 ['ragdoll-self','probeRagdollGPU',{steps:120,selfCollision:true}],
 ['ragdoll-capsule','probeRagdollGPU',{steps:120,selfCollision:true,capsuleCollision:true}],
 ['ragdoll-props','probeRagdollGPU',{steps:120,propCollision:true}],
 ['ragdoll-resident','probeResidentRagdollGPU',{}],
 ['soft-body','probeSoftBodyGPU',{steps:120}],
 ['soft-impact','probeSoftBodyGPU',{steps:120,impact:true}],
 ['destruction','probeDestructionGPU',{steps:24}],
 ['fragment-contact','probeDestructionGPU',{steps:24,collision:true}],
 ['coupled-destruction','probeDestructionGPU',{steps:24,coupled:true}],
 ['gameplay-fragments','probeGameplayFragmentsGPU',{}],
 ['gameplay-surface','probeGameplaySurfaceGPU',{}],
 ['fluid-shallow-water','probeFluidGPU',{}],
 ['gameplay-fluid','probeGameplayFluidGPU',{}],
 ['armor-broadphase-resident','probeArmorBroadphaseGPU',{}],
 ['armor-contact-resident','probeArmorContactsGPU',{}],
 ['armor-impulse-resident','probeArmorImpulseGPU',{}],
 ['armor-crowd-batch','probeArmorCrowdGPU',{characters:[10,50,100,200],rounds:3}],
 ['shared-gameplay-device','probeSharedGameplayGPU',{}],
 ['scheduled-gameplay-device','probeScheduledGameplayGPU',{}],
 ['unified-physics-stress','probeUnifiedPhysicsStress',{rounds:12}]
];
export function evaluateProbe(result){
 return result?.status==='verified'&&Array.isArray(result.rows)&&result.rows.length>0&&result.rows.every(r=>r.pass===true)&&result.rows.some(r=>!r.skipped);
}
export function isHardwareAdapter(info){
 if(!info||info.isFallbackAdapter!==false)return false;
 return !/swiftshader|llvmpipe|lavapipe|software|warp|basic render/i.test([info.vendor,info.architecture,info.device,info.description].join(' '));
}
export async function runWebGPUQA(physics,{gpu=globalThis.navigator?.gpu,notify=()=>{},requireHardware=false}={}){
 const out={status:'blocked',adapter:null,requireHardware,shaders:[],cases:[]};
 if(!gpu?.requestAdapter){out.reason='WebGPU API unavailable';return out;}
 let adapter,device;
 try{
  adapter=await gpu.requestAdapter();
  if(!adapter){out.reason='No WebGPU adapter';return out;}
  const i=adapter.info;
  out.adapter=i?{vendor:i.vendor,architecture:i.architecture,device:i.device,description:i.description,isFallbackAdapter:i.isFallbackAdapter??null}:null;
  if(requireHardware&&!isHardwareAdapter(i)){out.reason='Hardware adapter required; fallback or unknown adapter rejected';return out;}
  device=await adapter.requestDevice();
  for(const [name,code] of Object.entries(physics).filter(([k,v])=>k.endsWith('_WGSL')&&typeof v==='string')){
   let row;
   try{
    const module=device.createShaderModule({code});
    if(typeof module.getCompilationInfo!=='function')throw Error('Shader compilation diagnostics unavailable');
    const info=await module.getCompilationInfo();
    const messages=Array.from(info.messages,m=>({type:m.type,line:m.lineNum,column:m.linePos,message:m.message}));
    row={name,pass:!messages.some(m=>m.type==='error'),messages};
   }catch(e){row={name,pass:false,error:String(e?.message??e)};}
   out.shaders.push(row);notify({stage:'shader',name,pass:row.pass,...(!row.pass?{messages:row.messages??[],error:row.error}: {})});
  }
 }catch(e){out.reason=String(e?.message??e);return out;}
 finally{device?.destroy();}
 const checkedGPU=requireHardware?{requestAdapter:async(...args)=>{
  const a=await gpu.requestAdapter(...args);
  if(!a||!isHardwareAdapter(a.info))throw Error('Hardware adapter required for each probe');
  return a;
 }}:gpu;
 for(const [name,fn,options] of CASES){
  let row;
  try{
   const result=await physics[fn]({gpu:checkedGPU,counts:[48],samples:1,...options});
   row={name,pass:evaluateProbe(result),result};
  }catch(e){row={name,pass:false,error:String(e?.message??e)};}
  out.cases.push(row);notify({stage:'probe',name,pass:row.pass,status:row.result?.status,...(!row.pass?{error:row.error??row.result?.error,rows:row.result?.rows}:name==='armor-crowd-batch'?{rows:row.result.rows}: {})});
 }
 out.status=out.shaders.length>0&&out.shaders.every(r=>r.pass)&&out.cases.length===CASES.length&&out.cases.every(r=>r.pass)?'verified':'failed';
 return out;
}
