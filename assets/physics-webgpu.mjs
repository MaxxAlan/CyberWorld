// Independent ballistic integration prototype. Contacts, CCD, constraints
// and gameplay remain authoritative on the CPU. Never auto-promote this probe.
export const GPU_DT=1/120;
export const INTEGRATE_WGSL=`
struct Body { p: vec4<f32>, v: vec4<f32> }
@group(0) @binding(0) var<storage,read_write> bodies: array<Body>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
 if (id.x >= arrayLength(&bodies)) { return; }
 var b = bodies[id.x];
 b.v.y -= 9.81 * (1.0 / 120.0);
 b.p = vec4<f32>(b.p.xyz + b.v.xyz * (1.0 / 120.0), b.p.w);
 bodies[id.x] = b;
}
`;
export function makeGPUFixture(count){
 if(!Number.isInteger(count)||count<1||count>65536)throw RangeError('invalid body count');
 const data=new Float32Array(count*8);
 for(let i=0;i<count;i++)data.set([Math.sin(i*.7)*8,1+(i%17)*.21,Math.cos(i*.4)*8,1,Math.cos(i)*3,Math.sin(i*.3)*2,Math.sin(i)*3,0],i*8);
 return data;
}
export function integrateGPUReference(input){
 if(!(input instanceof Float32Array)||input.length%8!==0)throw Error('invalid body layout');
 const out=input.slice(),dt=Math.fround(GPU_DT),g=Math.fround(Math.fround(9.81)*dt);
 for(let o=0;o<out.length;o+=8){
  out[o+5]=Math.fround(out[o+5]-g);
  for(let k=0;k<3;k++)out[o+k]=Math.fround(out[o+k]+Math.fround(out[o+4+k]*dt));
 }
 return out;
}
export function compareGPUResult(actual,expected,tolerance=2e-5){
 if(!(actual instanceof Float32Array)||actual.length!==expected.length||!Number.isFinite(tolerance)||tolerance<0)return {pass:false,maxError:null};
 let maxError=0;
 for(let i=0;i<actual.length;i++){
  if(!Number.isFinite(actual[i])||!Number.isFinite(expected[i]))return {pass:false,maxError:null};
  maxError=Math.max(maxError,Math.abs(actual[i]-expected[i]));
 }
 return {pass:maxError<=tolerance,maxError};
}
export function gpuCapability(gpu=globalThis.navigator?.gpu,secure=globalThis.isSecureContext){
 return {secure:secure===true,available:!!gpu&&typeof gpu.requestAdapter==='function'};
}
export async function probePhysicsGPU({gpu=globalThis.navigator?.gpu,now=()=>performance.now(),signal,counts=[48,1024,8192],samples=5}={}){
 const report={backend:'cpu',status:'unavailable',capability:gpuCapability(gpu),rows:[],scope:'ballistic integration only',precision:'float32'};
 if(!report.capability.available)return report;
 if(signal?.aborted)return {...report,status:'cancelled'};
 let device=null;
 try{
  const adapter=await gpu.requestAdapter();
  if(!adapter)return {...report,status:'no-adapter'};
  if(signal?.aborted)return {...report,status:'cancelled'};
  device=await adapter.requestDevice();
  if(signal?.aborted)return {...report,status:'cancelled'};
  const U=globalThis.GPUBufferUsage,M=globalThis.GPUMapMode;
  if(!U||!M)throw Error('WebGPU constants unavailable');
  const module=device.createShaderModule({code:INTEGRATE_WGSL});
  if(module.getCompilationInfo){
   const info=await module.getCompilationInfo();
   if(info.messages.some(m=>m.type==='error'))throw Error('WGSL compilation failed: '+info.messages.filter(m=>m.type==='error').map(m=>m.message).join('; '));
  }
  device.pushErrorScope('validation');
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}});
  const error=await device.popErrorScope();if(error)throw Error(error.message);
  for(const count of counts){
   if(signal?.aborted)return {...report,status:'cancelled'};
   const input=makeGPUFixture(count),size=input.byteLength;
   if(size>device.limits.maxStorageBufferBindingSize||Math.ceil(count/64)>device.limits.maxComputeWorkgroupsPerDimension)throw Error('device limits exceeded');
   const storage=device.createBuffer({size,usage:U.STORAGE|U.COPY_DST|U.COPY_SRC});
   let readback=null;
   try{
    readback=device.createBuffer({size,usage:U.COPY_DST|U.MAP_READ});
    const bind=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:storage}}]});
    const dispatch=async()=>{
     device.queue.writeBuffer(storage,0,input);
     const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass();
     pass.setPipeline(pipeline);pass.setBindGroup(0,bind);pass.dispatchWorkgroups(Math.ceil(count/64));pass.end();
     encoder.copyBufferToBuffer(storage,0,readback,0,size);device.queue.submit([encoder.finish()]);
     await readback.mapAsync(M.READ);
     try{return new Float32Array(readback.getMappedRange()).slice();}finally{readback.unmap();}
    };
    const expected=integrateGPUReference(input);
    let parity=compareGPUResult(await dispatch(),expected);
    const times=[],cpu=[];
    for(let i=0;i<Math.max(1,Math.min(20,samples));i++){
     if(signal?.aborted)return {...report,status:'cancelled'};
     let start=now();integrateGPUReference(input);cpu.push(now()-start);
     start=now();const actual=await dispatch();times.push(now()-start);
     const result=compareGPUResult(actual,expected);
     parity={pass:parity.pass&&result.pass,maxError:result.maxError===null||parity.maxError===null?null:Math.max(parity.maxError,result.maxError)};
    }
    const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
    report.rows.push({count,bytes:size,cpuMs:mean(cpu),gpuRoundTripMs:mean(times),...parity});
   }finally{readback?.destroy();storage.destroy();}
  }
  report.status=report.rows.every(r=>r.pass)?'verified':'parity-failed';
  return report;
 }catch(e){return {...report,status:signal?.aborted?'cancelled':'failed',error:String(e?.message??e)};}
 finally{device?.destroy();}
}
