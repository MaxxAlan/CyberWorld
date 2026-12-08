import {WALKABLE_PLATFORMS} from './rules.mjs';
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

// Dense broadphase reference: one bit per ordered (i,j) pair, upper
// triangle only. A conservative AABB test includes all sphere overlaps.
// This diagnostic is bounded to 2048 bodies; it is not a spatial hash.
export const BROADPHASE_WGSL=`
@group(0) @binding(0) var<storage,read> spheres: array<vec4<f32>>;
@group(0) @binding(1) var<storage,read_write> masks: array<u32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
 let n=arrayLength(&spheres);
 let words=(n+31u)/32u;
 let i=id.x/words;
 let word=id.x%words;
 if(i>=n){return;}
 let a=spheres[i];
 var mask=0u;
 for(var bit=0u;bit<32u;bit++){
  let j=word*32u+bit;
  if(j>i && j<n){
   let b=spheres[j];
   let r=a.w+b.w;
   if(all(abs(a.xyz-b.xyz)<=vec3<f32>(r))){mask|=1u<<bit;}
  }
 }
 masks[id.x]=mask;
}
`;
export function makeBroadphaseFixture(count,dense=false){
 if(!Number.isInteger(count)||count<1||count>2048)throw RangeError('invalid collider count');
 const data=new Float32Array(count*4),spread=dense?2:12;
 for(let i=0;i<count;i++)data.set([Math.sin(i*.713)*spread,Math.cos(i*1.17)*spread,Math.sin(i*.437)*spread,.12+(i%7)*.05],i*4);
 return data;
}
export function broadphaseReference(input){
 if(!(input instanceof Float32Array)||input.length%4||input.length<4||input.length>2048*4)throw Error('invalid sphere layout');
 const n=input.length/4,words=Math.ceil(n/32),out=new Uint32Array(n*words);
 for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
  const a=i*4,b=j*4,r=Math.fround(input[a+3]+input[b+3]);
  if(Math.abs(Math.fround(input[a]-input[b]))<=r&&Math.abs(Math.fround(input[a+1]-input[b+1]))<=r&&Math.abs(Math.fround(input[a+2]-input[b+2]))<=r)out[i*words+(j>>>5)]|=1<<(j&31);
 }
 return out;
}
export function compareBroadphase(actual,expected){
 if(!(actual instanceof Uint32Array)||!(expected instanceof Uint32Array)||actual.length!==expected.length)return {pass:false,missing:null,extra:null,pairs:null};
 const pop=v=>{v>>>=0;let n=0;while(v){v=(v&(v-1))>>>0;n++;}return n;};
 let missing=0,extra=0,pairs=0;
 for(let i=0;i<actual.length;i++){
  missing+=pop(expected[i]&~actual[i]);extra+=pop(actual[i]&~expected[i]);pairs+=pop(actual[i]);
 }
 return {pass:missing===0&&extra===0,missing,extra,pairs};
}
export async function probeBroadphaseGPU({gpu=globalThis.navigator?.gpu,now=()=>performance.now(),signal,counts=[48,512,2048],samples=5}={}){
 const report={backend:'cpu',status:'unavailable',capability:gpuCapability(gpu),rows:[],scope:'AABB candidate bitset only'};
 if(!report.capability.available)return report;
 if(signal?.aborted)return {...report,status:'cancelled'};
 let device=null;
 try{
  const adapter=await gpu.requestAdapter();if(!adapter)return {...report,status:'no-adapter'};
  if(signal?.aborted)return {...report,status:'cancelled'};
  device=await adapter.requestDevice();
  if(signal?.aborted)return {...report,status:'cancelled'};
  const U=globalThis.GPUBufferUsage,M=globalThis.GPUMapMode;if(!U||!M)throw Error('WebGPU constants unavailable');
  const module=device.createShaderModule({code:BROADPHASE_WGSL});
  if(module.getCompilationInfo){const info=await module.getCompilationInfo();if(info.messages.some(m=>m.type==='error'))throw Error('broadphase WGSL compilation failed');}
  device.pushErrorScope('validation');
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}});
  const error=await device.popErrorScope();if(error)throw Error(error.message);
  for(const count of counts)for(const dense of [false,true]){
   if(signal?.aborted)return {...report,status:'cancelled'};
   const input=makeBroadphaseFixture(count,dense),expected=broadphaseReference(input),size=expected.byteLength;
   const groups=Math.ceil(expected.length/64);
   if(Math.max(input.byteLength,size)>device.limits.maxStorageBufferBindingSize||groups>device.limits.maxComputeWorkgroupsPerDimension)throw Error('device limits exceeded');
   const buffers=[];
   const alloc=(size,usage)=>{const b=device.createBuffer({size,usage});buffers.push(b);return b;};
   try{
    const storage=alloc(input.byteLength,U.STORAGE|U.COPY_DST),output=alloc(size,U.STORAGE|U.COPY_SRC),readback=alloc(size,U.COPY_DST|U.MAP_READ);
    const bind=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:storage}},{binding:1,resource:{buffer:output}}]});
    const dispatch=async()=>{
     device.queue.writeBuffer(storage,0,input);
     const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass();pass.setPipeline(pipeline);pass.setBindGroup(0,bind);pass.dispatchWorkgroups(groups);pass.end();
     encoder.copyBufferToBuffer(output,0,readback,0,size);device.queue.submit([encoder.finish()]);
     await readback.mapAsync(M.READ);
     try{return new Uint32Array(readback.getMappedRange()).slice();}finally{readback.unmap();}
    };
    let parity=compareBroadphase(await dispatch(),expected),cpu=0,gpuTime=0;
    const n=Math.max(1,Math.min(20,Math.floor(samples)||1));
    for(let i=0;i<n;i++){
     if(signal?.aborted)return {...report,status:'cancelled'};
     let start=now();broadphaseReference(input);cpu+=now()-start;
     start=now();const actual=await dispatch();gpuTime+=now()-start;
     const cmp=compareBroadphase(actual,expected);if(!cmp.pass)parity=cmp;
    }
    report.rows.push({count,dense,uploadBytes:input.byteLength,readbackBytes:size,cpuMs:cpu/n,gpuRoundTripMs:gpuTime/n,...parity});
   }finally{for(const b of buffers)b.destroy();}
  }
  report.status=report.rows.every(r=>r.pass)?'verified':'parity-failed';return report;
 }catch(e){return {...report,status:signal?.aborted?'cancelled':'failed',error:String(e?.message??e)};}
 finally{device?.destroy();}
}

// Compact sphere contacts: one vec4 normal/depth per candidate.
// Zero depth means no penetrating contact. Pair IDs remain in the input.
export const NARROWPHASE_WGSL=`
@group(0) @binding(0) var<storage,read> spheres: array<vec4<f32>>;
@group(0) @binding(1) var<storage,read> pairs: array<vec2<u32>>;
@group(0) @binding(2) var<storage,read_write> contacts: array<vec4<f32>>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
 let k=id.x;
 if(k>=arrayLength(&pairs)){return;}
 let pair=pairs[k];
 let a=spheres[pair.x];
 let b=spheres[pair.y];
 let d=b.xyz-a.xyz;
 let r=a.w+b.w;
 let dist=length(d);
 var contact=vec4<f32>(0.0);
 if(dist<r){
  var n=vec3<f32>(1.0,0.0,0.0);
  if(dist>1e-8){n=d/dist;}
  contact=vec4<f32>(n,r-dist);
 }
 contacts[k]=contact;
}
`;
export function compactBroadphase(mask,count,capacity=65536){
 if(!Number.isInteger(count)||count<1||count>2048||!(mask instanceof Uint32Array)||mask.length!==count*Math.ceil(count/32)||!Number.isInteger(capacity)||capacity<0||capacity>65536)throw Error('invalid compact input');
 const words=Math.ceil(count/32),pairs=new Uint32Array(Math.min(capacity,count*(count-1)/2)*2);
 let total=0;
 for(let i=0;i<count;i++)for(let w=0;w<words;w++){
  let bits=mask[i*words+w];
  while(bits){
   const bit=31-Math.clz32(bits&-bits),j=w*32+bit;
   if(j<=i||j>=count)throw Error('invalid candidate index');
   if(total<capacity){pairs[total*2]=i;pairs[total*2+1]=j;}
   total++;bits=(bits&(bits-1))>>>0;
  }
 }
 return {pairs:pairs.slice(0,Math.min(total,capacity)*2),total,overflow:total>capacity};
}
export function narrowphaseReference(spheres,pairs){
 if(!(spheres instanceof Float32Array)||spheres.length%4||spheres.length>8192||!spheres.every(Number.isFinite)||!(pairs instanceof Uint32Array)||pairs.length%2||pairs.length>131072)throw Error('invalid contact input');
 const n=spheres.length/4,out=new Float32Array(pairs.length*2),f=Math.fround;
 for(let k=0;k<pairs.length;k+=2){
  const i=pairs[k],j=pairs[k+1];if(i>=j||j>=n)throw Error('invalid pair');
  const a=i*4,b=j*4,x=f(spheres[b]-spheres[a]),y=f(spheres[b+1]-spheres[a+1]),z=f(spheres[b+2]-spheres[a+2]);
  const r=f(spheres[a+3]+spheres[b+3]),len=f(Math.sqrt(f(f(f(x*x)+f(y*y))+f(z*z))));
  if(len>=r)continue;
  out.set(len>1e-8?[f(x/len),f(y/len),f(z/len),f(r-len)]:[1,0,0,f(r-len)],k*2);
 }
 return out;
}
export function compareContacts(actual,expected,tolerance=3e-5){
 const numeric=compareGPUResult(actual,expected,tolerance);
 if(!(actual instanceof Float32Array)||!(expected instanceof Float32Array)||actual.length!==expected.length||actual.length%4)return {...numeric,pass:false,missing:null,extra:null,contacts:null};
 let missing=0,extra=0,contacts=0;
 for(let i=3;i<actual.length;i+=4){
  if(actual[i]>0)contacts++;
  if(expected[i]>tolerance&&!(actual[i]>0))missing++;
  if(actual[i]>tolerance&&!(expected[i]>0))extra++;
 }
 return {...numeric,pass:numeric.pass&&missing===0&&extra===0,missing,extra,contacts};
}
export async function probeNarrowphaseGPU({gpu=globalThis.navigator?.gpu,now=()=>performance.now(),signal,counts=[48,512,2048],samples=5}={}){
 const report={backend:'cpu',status:'unavailable',capability:gpuCapability(gpu),rows:[],scope:'sphere contact normal and depth; CPU candidate generation'};
 if(!report.capability.available)return report;
 if(signal?.aborted)return {...report,status:'cancelled'};
 let device=null;
 try{
  const adapter=await gpu.requestAdapter();if(!adapter)return {...report,status:'no-adapter'};
  if(signal?.aborted)return {...report,status:'cancelled'};
  device=await adapter.requestDevice();
  if(signal?.aborted)return {...report,status:'cancelled'};
  const U=globalThis.GPUBufferUsage,M=globalThis.GPUMapMode;if(!U||!M)throw Error('WebGPU constants unavailable');
  const module=device.createShaderModule({code:NARROWPHASE_WGSL});
  if(module.getCompilationInfo){const info=await module.getCompilationInfo();if(info.messages.some(m=>m.type==='error'))throw Error('narrowphase WGSL compilation failed');}
  device.pushErrorScope('validation');
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}});
  const error=await device.popErrorScope();if(error)throw Error(error.message);
  for(const count of counts)for(const dense of [false,true]){
   if(signal?.aborted)return {...report,status:'cancelled'};
   const input=makeBroadphaseFixture(count,dense),compact=compactBroadphase(broadphaseReference(input),count);
   if(compact.overflow){report.rows.push({count,dense,pass:false,overflow:true,candidates:compact.total});continue;}
   const pairs=compact.pairs,expected=narrowphaseReference(input,pairs),size=expected.byteLength;
   if(!pairs.length){report.rows.push({count,dense,candidates:0,pass:true,contacts:0,skipped:true});continue;}
   const groups=Math.ceil(pairs.length/2/64);
   if(Math.max(input.byteLength,pairs.byteLength,size)>device.limits.maxStorageBufferBindingSize||groups>device.limits.maxComputeWorkgroupsPerDimension)throw Error('device limits exceeded');
   const buffers=[],alloc=(size,usage)=>{const b=device.createBuffer({size,usage});buffers.push(b);return b;};
   try{
    const spheres=alloc(input.byteLength,U.STORAGE|U.COPY_DST),candidate=alloc(pairs.byteLength,U.STORAGE|U.COPY_DST),output=alloc(size,U.STORAGE|U.COPY_SRC),readback=alloc(size,U.COPY_DST|U.MAP_READ);
    const bind=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[spheres,candidate,output].map((buffer,binding)=>({binding,resource:{buffer}}))});
    const dispatch=async()=>{
     device.queue.writeBuffer(spheres,0,input);device.queue.writeBuffer(candidate,0,pairs);
     const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass();pass.setPipeline(pipeline);pass.setBindGroup(0,bind);pass.dispatchWorkgroups(groups);pass.end();
     encoder.copyBufferToBuffer(output,0,readback,0,size);device.queue.submit([encoder.finish()]);
     await readback.mapAsync(M.READ);try{return new Float32Array(readback.getMappedRange()).slice();}finally{readback.unmap();}
    };
    let parity=compareContacts(await dispatch(),expected),cpu=0,gpuTime=0;
    const n=Math.max(1,Math.min(20,Math.floor(samples)||1));
    for(let i=0;i<n;i++){
     if(signal?.aborted)return {...report,status:'cancelled'};
     let start=now();narrowphaseReference(input,pairs);cpu+=now()-start;
     start=now();const actual=await dispatch();gpuTime+=now()-start;
     const cmp=compareContacts(actual,expected);if(!cmp.pass)parity=cmp;
    }
    report.rows.push({count,dense,candidates:pairs.length/2,uploadBytes:input.byteLength+pairs.byteLength,readbackBytes:size,cpuMs:cpu/n,gpuRoundTripMs:gpuTime/n,...parity});
   }finally{for(const b of buffers)b.destroy();}
  }
  report.status=report.rows.length&&report.rows.every(r=>r.pass)&&report.rows.some(r=>!r.skipped)?'verified':'parity-failed';return report;
 }catch(e){return {...report,status:signal?.aborted?'cancelled':'failed',error:String(e?.message??e)};}
 finally{device?.destroy();}
}

// Jacobi sphere solver: read immutable input, write one body per invocation.
// Symmetric CSR adjacency and pair-local relaxation keep pair impulses
// equal and opposite. Fixed candidate graph, inelastic normal impulses only.
export const SOLVER_WGSL=`
struct Body { p: vec4<f32>, v: vec4<f32> }
struct Config { relaxation: f32, localWeights: f32, pad1: f32, pad2: f32 }
@group(0) @binding(0) var<storage,read> bodies: array<Body>;
@group(0) @binding(1) var<storage,read> offsets: array<u32>;
@group(0) @binding(2) var<storage,read> neighbors: array<u32>;
@group(0) @binding(3) var<storage,read_write> next: array<Body>;
@group(0) @binding(4) var<uniform> config: Config;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
 let i=id.x;
 if(i>=arrayLength(&bodies)){return;}
 var a=bodies[i];
 var dp=vec3<f32>(0.0);
 var dv=vec3<f32>(0.0);
 if(a.v.w>0.0){
  for(var k=offsets[i];k<offsets[i+1u];k++){
   let j=neighbors[k];
   let b=bodies[j];
   let d=b.p.xyz-a.p.xyz;
   let dist=length(d);
   let depth=a.p.w+b.p.w-dist;
   if(depth<=0.0){continue;}
   var n=vec3<f32>(1.0,0.0,0.0);
   if(i>j){n=-n;}
   if(dist>1e-8){n=d/dist;}
   let degree=max(offsets[i+1u]-offsets[i],offsets[j+1u]-offsets[j]);
   let relaxation=select(config.relaxation,1.0/f32(max(1u,degree)),config.localWeights>0.5);
   let weight=a.v.w/(a.v.w+b.v.w)*relaxation;
   dp-=n*depth*weight;
   let approach=min(0.0,dot(b.v.xyz-a.v.xyz,n));
   dv+=n*approach*weight;
  }
 }
 a.p=vec4<f32>(a.p.xyz+dp,a.p.w);
 a.v=vec4<f32>(a.v.xyz+dv,a.v.w);
 next[i]=a;
}
`;
export function buildContactGraph(count,pairs){
 if(!Number.isInteger(count)||count<1||count>2048||!(pairs instanceof Uint32Array)||pairs.length%2||pairs.length>131072)throw Error('invalid graph input');
 const degree=new Uint32Array(count);let prev=-1;
 for(let k=0;k<pairs.length;k+=2){
  const i=pairs[k],j=pairs[k+1],key=i*count+j;
  if(i>=j||j>=count||key<=prev)throw Error('pairs must be unique and sorted');
  prev=key;degree[i]++;degree[j]++;
 }
 const offsets=new Uint32Array(count+1);
 for(let i=0;i<count;i++)offsets[i+1]=offsets[i]+degree[i];
 const cursor=offsets.slice(),neighbors=new Uint32Array(pairs.length);
 for(let k=0;k<pairs.length;k+=2){
  const i=pairs[k],j=pairs[k+1];neighbors[cursor[i]++]=j;neighbors[cursor[j]++]=i;
 }
 const maxDegree=Math.max(1,...degree);
 return {offsets,neighbors,maxDegree,relaxation:Math.fround(1/maxDegree)};
}
export function makeSolverFixture(count,dense){
 const s=makeBroadphaseFixture(count,dense),b=new Float32Array(count*8);
 for(let i=0;i<count;i++)b.set([...s.subarray(i*4,i*4+4),Math.sin(i)*2,Math.cos(i*.7),Math.sin(i*.4),.5+(i%5)*.25],i*8);
 const c=compactBroadphase(broadphaseReference(s),count);
 if(c.overflow)throw Error('candidate overflow');
 return {bodies:b,pairs:c.pairs,graph:buildContactGraph(count,c.pairs)};
}
export function jacobiReference(input,graph,iterations=4,mode='local'){
 if(!(input instanceof Float32Array)||input.length%8||input.length/8+1!==graph.offsets.length||!input.every(Number.isFinite)||!Number.isInteger(iterations)||iterations<1||iterations>16)throw Error('invalid solver input');
 if(!['local','global'].includes(mode))throw Error('invalid relaxation mode');
 let old=input.slice(),next=old.slice();
 for(let pass=0;pass<iterations;pass++){
  for(let i=0;i<old.length/8;i++){
   const a=i*8,w=old[a+7],dp=[0,0,0],dv=[0,0,0];
   if(w>0)for(let k=graph.offsets[i];k<graph.offsets[i+1];k++){
    const j=graph.neighbors[k],b=j*8,d=[old[b]-old[a],old[b+1]-old[a+1],old[b+2]-old[a+2]];
    const len=Math.hypot(...d),depth=old[a+3]+old[b+3]-len;
    if(depth<=0)continue;
    const n=len>1e-8?d.map(x=>x/len):[i<j?1:-1,0,0];
    const degree=Math.max(1,graph.offsets[i+1]-graph.offsets[i],graph.offsets[j+1]-graph.offsets[j]);
    const relaxation=mode==='local'?Math.fround(1/degree):graph.relaxation;
    const factor=w/(w+old[b+7])*relaxation;
    const approach=Math.min(0,n.reduce((s,x,l)=>s+x*(old[b+4+l]-old[a+4+l]),0));
    for(let l=0;l<3;l++){dp[l]-=n[l]*depth*factor;dv[l]+=n[l]*approach*factor;}
   }
   for(let l=0;l<3;l++){next[a+l]=old[a+l]+dp[l];next[a+4+l]=old[a+4+l]+dv[l];}
   next[a+3]=old[a+3];next[a+7]=w;
  }
  [old,next]=[next,old];
 }
 return old;
}
export function solverMetrics(bodies,pairs){
 const momentum=[0,0,0];let energy=0,penetration=0,maxDepth=0;
 for(let i=0;i<bodies.length;i+=8){
  const w=bodies[i+7];if(w<=0)continue;
  for(let k=0;k<3;k++){const v=bodies[i+4+k];momentum[k]+=v/w;energy+=v*v/(2*w);}
 }
 for(let k=0;k<pairs.length;k+=2){
  const a=pairs[k]*8,b=pairs[k+1]*8,d=Math.max(0,bodies[a+3]+bodies[b+3]-Math.hypot(bodies[a]-bodies[b],bodies[a+1]-bodies[b+1],bodies[a+2]-bodies[b+2]));
  penetration+=d;maxDepth=Math.max(maxDepth,d);
 }
 return {momentum,energy,penetration,maxDepth};
}
export async function probeSolverGPU({gpu=globalThis.navigator?.gpu,now=()=>performance.now(),signal,counts=[48,512,2048],samples=5,iterations=4}={}){
 const report={backend:'cpu',status:'unavailable',capability:gpuCapability(gpu),scope:'fixed candidate sphere Jacobi; no friction, restitution, CCD or terrain',rows:[]};
 if(!report.capability.available)return report;
 if(signal?.aborted)return {...report,status:'cancelled'};
 let device=null;
 try{
  const adapter=await gpu.requestAdapter();if(!adapter)return {...report,status:'no-adapter'};
  if(signal?.aborted)return {...report,status:'cancelled'};
  device=await adapter.requestDevice();
  if(signal?.aborted)return {...report,status:'cancelled'};
  const U=globalThis.GPUBufferUsage,M=globalThis.GPUMapMode;if(!U||!M)throw Error('WebGPU constants unavailable');
  const module=device.createShaderModule({code:SOLVER_WGSL});
  if(module.getCompilationInfo){const info=await module.getCompilationInfo();if(info.messages.some(m=>m.type==='error'))throw Error('solver WGSL compilation failed');}
  device.pushErrorScope('validation');
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}});
  const error=await device.popErrorScope();if(error)throw Error(error.message);
  for(const count of counts)for(const dense of [false,true]){
   if(signal?.aborted)return {...report,status:'cancelled'};
   const {bodies,pairs,graph}=makeSolverFixture(count,dense),expected=jacobiReference(bodies,graph,iterations),globalReference=jacobiReference(bodies,graph,iterations,'global');
   if(!pairs.length){report.rows.push({count,dense,pass:true,skipped:true});continue;}
   const size=bodies.byteLength,groups=Math.ceil(count/64),buffers=[];
   if(Math.max(size,graph.offsets.byteLength,graph.neighbors.byteLength)>device.limits.maxStorageBufferBindingSize||groups>device.limits.maxComputeWorkgroupsPerDimension)throw Error('device limits exceeded');
   const alloc=(size,usage)=>{const b=device.createBuffer({size,usage});buffers.push(b);return b;};
   try{
    const a=alloc(size,U.STORAGE|U.COPY_DST|U.COPY_SRC),b=alloc(size,U.STORAGE|U.COPY_SRC);
    const offsets=alloc(graph.offsets.byteLength,U.STORAGE|U.COPY_DST),neighbors=alloc(graph.neighbors.byteLength,U.STORAGE|U.COPY_DST),config=alloc(16,U.UNIFORM|U.COPY_DST),readback=alloc(size,U.COPY_DST|U.MAP_READ);
    device.queue.writeBuffer(offsets,0,graph.offsets);device.queue.writeBuffer(neighbors,0,graph.neighbors);device.queue.writeBuffer(config,0,new Float32Array([graph.relaxation,1,0,0]));
    const bind=(src,dst)=>device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[src,offsets,neighbors,dst,config].map((buffer,binding)=>({binding,resource:{buffer}}))});
    const binds=[bind(a,b),bind(b,a)];
    const dispatch=async()=>{
     device.queue.writeBuffer(a,0,bodies);
     const encoder=device.createCommandEncoder();
     for(let i=0;i<iterations;i++){const pass=encoder.beginComputePass();pass.setPipeline(pipeline);pass.setBindGroup(0,binds[i%2]);pass.dispatchWorkgroups(groups);pass.end();}
     encoder.copyBufferToBuffer(iterations%2?b:a,0,readback,0,size);device.queue.submit([encoder.finish()]);
     await readback.mapAsync(M.READ);try{return new Float32Array(readback.getMappedRange()).slice();}finally{readback.unmap();}
    };
    let parity=compareGPUResult(await dispatch(),expected,2e-4),cpu=0,gpuTime=0;
    const n=Math.max(1,Math.min(20,Math.floor(samples)||1));
    for(let i=0;i<n;i++){
     if(signal?.aborted)return {...report,status:'cancelled'};
     let start=now();jacobiReference(bodies,graph,iterations);cpu+=now()-start;
     start=now();const actual=await dispatch();gpuTime+=now()-start;
     const cmp=compareGPUResult(actual,expected,2e-4);if(!cmp.pass)parity=cmp;
    }
    report.rows.push({count,dense,iterations,pairs:pairs.length/2,maxDegree:graph.maxDegree,cpuMs:cpu/n,gpuRoundTripMs:gpuTime/n,initial:solverMetrics(bodies,pairs),globalReference:solverMetrics(globalReference,pairs),reference:solverMetrics(expected,pairs),sceneAudit:auditSolverScene(expected),relaxation:'pair-local',...parity});
   }finally{for(const b of buffers)b.destroy();}
  }
  report.status=report.rows.length&&report.rows.every(r=>r.pass)&&report.rows.some(r=>!r.skipped)?'verified':'parity-failed';return report;
 }catch(e){return {...report,status:signal?.aborted?'cancelled':'failed',error:String(e?.message??e)};}
 finally{device?.destroy();}
}

// Audit contacts that may emerge after a fixed-graph solve. Do not confuse
// the graph's residual with the total penetration of the resulting scene.
export function auditSolverScene(bodies){
 if(!(bodies instanceof Float32Array)||bodies.length%8||bodies.length<8||bodies.length>2048*8)throw Error('invalid scene');
 const n=bodies.length/8,s=new Float32Array(n*4);
 for(let i=0;i<n;i++)s.set(bodies.subarray(i*8,i*8+4),i*4);
 const c=compactBroadphase(broadphaseReference(s),n);
 if(c.overflow)return {overflow:true,candidates:c.total};
 const metrics=solverMetrics(bodies,c.pairs);
 return {overflow:false,candidates:c.total,...metrics};
}

// Angular Jacobi diagnostic. Body stride: position/radius, velocity/inverse
// mass, angular velocity/friction. Spherical inertia, shared contact point,
// inelastic normal impulse, Coulomb friction, no orientation integration.
export const ANGULAR_SOLVER_WGSL=`
struct Body { p: vec4<f32>, v: vec4<f32>, w: vec4<f32> }
@group(0) @binding(0) var<storage,read> bodies: array<Body>;
@group(0) @binding(1) var<storage,read> offsets: array<u32>;
@group(0) @binding(2) var<storage,read> neighbors: array<u32>;
@group(0) @binding(3) var<storage,read_write> next: array<Body>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
 let i=id.x;
 if(i>=arrayLength(&bodies)){return;}
 var a=bodies[i];
 var dp=vec3<f32>(0.0);
 var dv=vec3<f32>(0.0);
 var dw=vec3<f32>(0.0);
 if(a.v.w>0.0){
  let ia=2.5*a.v.w/max(1e-6,a.p.w*a.p.w);
  for(var k=offsets[i];k<offsets[i+1u];k++){
   let j=neighbors[k];
   let b=bodies[j];
   let d=b.p.xyz-a.p.xyz;
   let dist=length(d);
   let depth=a.p.w+b.p.w-dist;
   if(depth<=0.0){continue;}
   var n=vec3<f32>(1.0,0.0,0.0);
   if(i>j){n=-n;}
   if(dist>1e-8){n=d/dist;}
   let degree=max(offsets[i+1u]-offsets[i],offsets[j+1u]-offsets[j]);
   let relax=1.0/f32(max(1u,degree));
   let mass=a.v.w+b.v.w;
   dp-=n*depth*(a.v.w/mass)*relax;
   // Midpoint between opposing surfaces is shared by both bodies.
   let la=0.5*(dist+a.p.w-b.p.w);
   let lb=dist-la;
   let ra=n*la;
   let rb=-n*lb;
   let ib=2.5*b.v.w/max(1e-6,b.p.w*b.p.w);
   let rel=b.v.xyz+cross(b.w.xyz,rb)-a.v.xyz-cross(a.w.xyz,ra);
   let vn=dot(rel,n);
   let jn=max(0.0,-vn)/mass;
   let tangent=rel-n*vn;
   let speed=length(tangent);
   var impulse=-n*jn;
   if(speed>1e-8 && jn>0.0){
    let jt=min(speed/(mass+ia*la*la+ib*lb*lb),min(a.w.w,b.w.w)*jn);
    impulse+=tangent*(jt/speed);
   }
   impulse*=relax;
   dv+=impulse*a.v.w;
   dw+=cross(ra,impulse)*ia;
  }
 }
 a.p=vec4<f32>(a.p.xyz+dp,a.p.w);
 a.v=vec4<f32>(a.v.xyz+dv,a.v.w);
 a.w=vec4<f32>(a.w.xyz+dw,a.w.w);
 next[i]=a;
}
`;
const dot3=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross3=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const scale3=(a,s)=>a.map(v=>v*s);
export function angularJacobiReference(input,graph,iterations=4){
 if(!(input instanceof Float32Array)||input.length%12||input.length/12+1!==graph.offsets.length||!input.every(Number.isFinite)||!Number.isInteger(iterations)||iterations<1||iterations>16)throw Error('invalid angular solver input');
 for(let i=0;i<input.length;i+=12)if(input[i+3]<=0||input[i+7]<0||input[i+11]<0||input[i+11]>1)throw Error('invalid body properties');
 let old=input.slice(),next=old.slice();
 for(let pass=0;pass<iterations;pass++){
  for(let i=0;i<old.length/12;i++){
   const a=i*12,wa=old[a+7],ia=2.5*wa/Math.max(1e-6,old[a+3]**2),dp=[0,0,0],dv=[0,0,0],dw=[0,0,0];
   if(wa>0)for(let k=graph.offsets[i];k<graph.offsets[i+1];k++){
    const j=graph.neighbors[k],b=j*12,wb=old[b+7],mass=wa+wb;
    const d=[old[b]-old[a],old[b+1]-old[a+1],old[b+2]-old[a+2]],len=Math.hypot(...d),depth=old[a+3]+old[b+3]-len;
    if(depth<=0)continue;
    const n=len>1e-8?scale3(d,1/len):[i<j?1:-1,0,0],relax=1/Math.max(1,graph.offsets[i+1]-graph.offsets[i],graph.offsets[j+1]-graph.offsets[j]);
    const la=.5*(len+old[a+3]-old[b+3]),lb=len-la,ra=scale3(n,la),rb=scale3(n,-lb),ib=2.5*wb/Math.max(1e-6,old[b+3]**2);
    const ca=cross3(old.subarray(a+8,a+11),ra),cb=cross3(old.subarray(b+8,b+11),rb);
    const rel=n.map((_,l)=>old[b+4+l]+cb[l]-old[a+4+l]-ca[l]),vn=dot3(rel,n),jn=Math.max(0,-vn)/mass;
    const tangent=rel.map((v,l)=>v-n[l]*vn),speed=Math.hypot(...tangent);
    const jt=speed>1e-8&&jn>0?Math.min(speed/(mass+ia*la*la+ib*lb*lb),Math.min(old[a+11],old[b+11])*jn):0;
    const impulse=n.map((v,l)=>(-v*jn+(jt?tangent[l]*jt/speed:0))*relax),torque=cross3(ra,impulse);
    for(let l=0;l<3;l++){dp[l]-=n[l]*depth*wa/mass*relax;dv[l]+=impulse[l]*wa;dw[l]+=torque[l]*ia;}
   }
   next.set(old.subarray(a,a+12),a);
   for(let l=0;l<3;l++){next[a+l]+=dp[l];next[a+4+l]+=dv[l];next[a+8+l]+=dw[l];}
  }
  [old,next]=[next,old];
 }
 return old;
}
export function makeAngularSolverFixture(count,dense,friction=.45){
 const f=makeSolverFixture(count,dense),bodies=new Float32Array(count*12);
 for(let i=0;i<count;i++){bodies.set(f.bodies.subarray(i*8,i*8+8),i*12);bodies.set([0,0,0,friction],i*12+8);}
 return {...f,bodies};
}
export function angularSolverMetrics(bodies,pairs){
 const linear=new Float32Array(bodies.length/12*8);let rotationalEnergy=0,maxSpin=0;
 for(let i=0;i<bodies.length;i+=12){
  linear.set(bodies.subarray(i,i+8),i/12*8);
  const w=bodies[i+7],spin=Math.hypot(...bodies.subarray(i+8,i+11));maxSpin=Math.max(maxSpin,spin);
  if(w>0)rotationalEnergy+=.2*bodies[i+3]**2/w*spin**2;
 }
 const metrics=solverMetrics(linear,pairs);
 return {...metrics,rotationalEnergy,totalEnergy:metrics.energy+rotationalEnergy,maxSpin};
}
export async function probeAngularSolverGPU({gpu=globalThis.navigator?.gpu,now=()=>performance.now(),signal,counts=[48,512,2048],samples=5,iterations=4}={}){
 const report={backend:'cpu',status:'unavailable',capability:gpuCapability(gpu),scope:'sphere normal and angular friction impulses; fixed graph; no orientation, CCD or terrain',rows:[]};
 if(!report.capability.available)return report;
 if(signal?.aborted)return {...report,status:'cancelled'};
 let device=null;
 try{
  const adapter=await gpu.requestAdapter();if(!adapter)return {...report,status:'no-adapter'};
  if(signal?.aborted)return {...report,status:'cancelled'};
  device=await adapter.requestDevice();
  if(signal?.aborted)return {...report,status:'cancelled'};
  const U=globalThis.GPUBufferUsage,M=globalThis.GPUMapMode;if(!U||!M)throw Error('WebGPU constants unavailable');
  const module=device.createShaderModule({code:ANGULAR_SOLVER_WGSL});
  if(module.getCompilationInfo){const info=await module.getCompilationInfo();if(info.messages.some(m=>m.type==='error'))throw Error('angular WGSL compilation failed');}
  device.pushErrorScope('validation');
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}});
  const error=await device.popErrorScope();if(error)throw Error(error.message);
  for(const count of counts){
   if(signal?.aborted)return {...report,status:'cancelled'};
   const {bodies,pairs,graph}=makeAngularSolverFixture(count,true),expected=angularJacobiReference(bodies,graph,iterations);
   if(!pairs.length){report.rows.push({count,pass:true,skipped:true});continue;}
   const size=bodies.byteLength,groups=Math.ceil(count/64),buffers=[];
   if(Math.max(size,graph.offsets.byteLength,graph.neighbors.byteLength)>device.limits.maxStorageBufferBindingSize||groups>device.limits.maxComputeWorkgroupsPerDimension)throw Error('device limits exceeded');
   const alloc=(size,usage)=>{const b=device.createBuffer({size,usage});buffers.push(b);return b;};
   try{
    const a=alloc(size,U.STORAGE|U.COPY_DST|U.COPY_SRC),b=alloc(size,U.STORAGE|U.COPY_SRC),offsets=alloc(graph.offsets.byteLength,U.STORAGE|U.COPY_DST),neighbors=alloc(graph.neighbors.byteLength,U.STORAGE|U.COPY_DST),readback=alloc(size,U.COPY_DST|U.MAP_READ);
    device.queue.writeBuffer(offsets,0,graph.offsets);device.queue.writeBuffer(neighbors,0,graph.neighbors);
    const bind=(src,dst)=>device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[src,offsets,neighbors,dst].map((buffer,binding)=>({binding,resource:{buffer}}))});
    const binds=[bind(a,b),bind(b,a)];
    const dispatch=async()=>{
     device.queue.writeBuffer(a,0,bodies);const encoder=device.createCommandEncoder();
     for(let i=0;i<iterations;i++){const pass=encoder.beginComputePass();pass.setPipeline(pipeline);pass.setBindGroup(0,binds[i%2]);pass.dispatchWorkgroups(groups);pass.end();}
     encoder.copyBufferToBuffer(iterations%2?b:a,0,readback,0,size);device.queue.submit([encoder.finish()]);
     await readback.mapAsync(M.READ);try{return new Float32Array(readback.getMappedRange()).slice();}finally{readback.unmap();}
    };
    let parity=compareGPUResult(await dispatch(),expected,3e-4),cpu=0,gpuTime=0;
    const n=Math.max(1,Math.min(20,Math.floor(samples)||1));
    for(let i=0;i<n;i++){
     if(signal?.aborted)return {...report,status:'cancelled'};
     let start=now();angularJacobiReference(bodies,graph,iterations);cpu+=now()-start;
     start=now();const actual=await dispatch();gpuTime+=now()-start;
     const cmp=compareGPUResult(actual,expected,3e-4);if(!cmp.pass)parity=cmp;
    }
    report.rows.push({count,iterations,pairs:pairs.length/2,cpuMs:cpu/n,gpuRoundTripMs:gpuTime/n,initial:angularSolverMetrics(bodies,pairs),reference:angularSolverMetrics(expected,pairs),...parity});
   }finally{for(const b of buffers)b.destroy();}
  }
  report.status=report.rows.length&&report.rows.every(r=>r.pass)&&report.rows.some(r=>!r.skipped)?'verified':'parity-failed';return report;
 }catch(e){return {...report,status:signal?.aborted?'cancelled':'failed',error:String(e?.message??e)};}
 finally{device?.destroy();}
}

// Resident fixed-graph pipeline: gravity/translation, angular contacts,
// orientation, repeated without CPU readback between steps. No terrain/CCD.
export const PIPELINE_SOLVER_WGSL=ANGULAR_SOLVER_WGSL.replace(
 'w: vec4<f32> }','w: vec4<f32>, q: vec4<f32> }');
export const PIPELINE_INTEGRATE_WGSL=`
struct Body { p: vec4<f32>, v: vec4<f32>, w: vec4<f32>, q: vec4<f32> }
@group(0) @binding(0) var<storage,read_write> bodies: array<Body>;
@compute @workgroup_size(64)
fn translate(@builtin(global_invocation_id) id: vec3<u32>) {
 if(id.x>=arrayLength(&bodies)){return;}
 var a=bodies[id.x];
 if(a.v.w>0.0){
  a.v.y-=9.81/120.0;
  a.p=vec4<f32>(a.p.xyz+a.v.xyz/120.0,a.p.w);
 }
 bodies[id.x]=a;
}
@compute @workgroup_size(64)
fn orient(@builtin(global_invocation_id) id: vec3<u32>) {
 if(id.x>=arrayLength(&bodies)){return;}
 var a=bodies[id.x];
 if(a.v.w>0.0){
  let speed=length(a.w.xyz);
  var r=vec4<f32>(0.0,0.0,0.0,1.0);
  if(speed>1e-8){r=vec4<f32>(a.w.xyz*(sin(speed/240.0)/speed),cos(speed/240.0));}
  let q=a.q;
  a.q=normalize(vec4<f32>(r.w*q.xyz+q.w*r.xyz+cross(r.xyz,q.xyz),r.w*q.w-dot(r.xyz,q.xyz)));
 }
 bodies[id.x]=a;
}
`;
export function integrateQuaternion(q,omega,dt=GPU_DT){
 if(q.length!==4||omega.length!==3||![...q,...omega,dt].every(Number.isFinite)||dt<0||Math.hypot(...q)<1e-8)throw Error('invalid quaternion input');
 const speed=Math.hypot(...omega),h=speed*dt*.5,r=speed>1e-8?scale3(omega,Math.sin(h)/speed):[0,0,0],c=Math.cos(h),v=q.slice(0,3),cross=cross3(r,v);
 const out=[...v.map((x,i)=>c*x+q[3]*r[i]+cross[i]),c*q[3]-dot3(r,v)],len=Math.hypot(...out);
 return out.map(x=>x/len);
}
export function makeResidentFixture(count,dense=true){
 const f=makeAngularSolverFixture(count,dense),bodies=new Float32Array(count*16);
 for(let i=0;i<count;i++){bodies.set(f.bodies.subarray(i*12,i*12+12),i*16);bodies.set([0,0,0,1],i*16+12);}
 return {...f,bodies};
}
export function residentPipelineReference(input,graph,steps=4,iterations=4){
 if(!(input instanceof Float32Array)||input.length%16||input.length/16+1!==graph.offsets.length||!input.every(Number.isFinite)||!Number.isInteger(steps)||steps<1||steps>16||!Number.isInteger(iterations)||iterations<1||iterations>16)throw Error('invalid pipeline input');
 const out=input.slice(),angular=new Float32Array(out.length/16*12);
 for(let step=0;step<steps;step++){
  for(let i=0;i<out.length;i+=16){
   if(out[i+7]>0){out[i+5]-=9.81*GPU_DT;for(let k=0;k<3;k++)out[i+k]+=out[i+4+k]*GPU_DT;}
   angular.set(out.subarray(i,i+12),i/16*12);
  }
  const solved=angularJacobiReference(angular,graph,iterations);
  for(let i=0;i<out.length;i+=16){
   out.set(solved.subarray(i/16*12,i/16*12+12),i);
   if(out[i+7]>0)out.set(integrateQuaternion(Array.from(out.subarray(i+12,i+16)),Array.from(out.subarray(i+8,i+11))),i+12);
  }
 }
 return out;
}
export function residentMetrics(input){
 let maxQuaternionError=0,maxSpin=0;
 for(let i=0;i<input.length;i+=16){
  maxQuaternionError=Math.max(maxQuaternionError,Math.abs(Math.hypot(...input.subarray(i+12,i+16))-1));
  maxSpin=Math.max(maxSpin,Math.hypot(...input.subarray(i+8,i+11)));
 }
 return {maxQuaternionError,maxSpin,finite:input.every(Number.isFinite)};
}
export async function probeResidentGPU({gpu=globalThis.navigator?.gpu,now=()=>performance.now(),signal,counts=[48,512,2048],samples=3,steps=4,iterations=4,dynamic=false,terrain=false,spatial=false}={}){
 if(terrain||spatial)dynamic=true;
 const report={backend:'cpu',status:'unavailable',capability:gpuCapability(gpu),scope:spatial?'resident hashed contact graph, angular solver and orientation'+(terrain?', heightfield and sleep':'')+'; no CCD':terrain?'resident dynamic graph, heightfield, sleeping, angular solver; no CCD':dynamic?'resident dynamic AABB graph, gravity, angular solver, orientation; no terrain or CCD':'resident fixed-graph gravity, angular solver, orientation; no dynamic broadphase, terrain or CCD',rows:[]};
 if(!report.capability.available)return report;
 if(signal?.aborted)return {...report,status:'cancelled'};
 let device=null;
 try{
  const adapter=await gpu.requestAdapter();if(!adapter)return {...report,status:'no-adapter'};
  if(signal?.aborted)return {...report,status:'cancelled'};
  device=await adapter.requestDevice();
  if(signal?.aborted)return {...report,status:'cancelled'};
  const U=globalThis.GPUBufferUsage,M=globalThis.GPUMapMode;if(!U||!M)throw Error('WebGPU constants unavailable');
  const compile=async(code,entryPoint)=>{
   const module=device.createShaderModule({code});
   if(module.getCompilationInfo){const info=await module.getCompilationInfo();if(info.messages.some(m=>m.type==='error'))throw Error('WGSL compilation failed: '+entryPoint);}
   return device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint}});
  };
  const graphPipeline=dynamic&&!spatial?await compile(DYNAMIC_GRAPH_WGSL,'main'):null;
  const hashClear=spatial?await compile(SPATIAL_GRAPH_WGSL,'clear'):null,hashInsert=spatial?await compile(SPATIAL_GRAPH_WGSL,'insert'):null,hashQuery=spatial?await compile(SPATIAL_GRAPH_WGSL,'query'):null;
  const solve=await compile(dynamic?DYNAMIC_SOLVER_WGSL:PIPELINE_SOLVER_WGSL,'main'),translate=await compile(terrain?TERRAIN_WGSL:PIPELINE_INTEGRATE_WGSL,terrain?'advance':'translate'),orient=await compile(PIPELINE_INTEGRATE_WGSL,'orient'),settle=terrain?await compile(TERRAIN_WGSL,'settle'):null;
  for(const count of counts){
   if(signal?.aborted)return {...report,status:'cancelled'};
   const {bodies,graph,pairs}=makeResidentFixture(count);
   if(terrain)for(let i=0;i<count;i++){const o=i*16;bodies[o+1]=gpuTerrainHeight(bodies[o],bodies[o+2])+bodies[o+3]+(i%4)*.1;}
   const reference=()=>terrain?terrainPipelineReference(bodies,steps,iterations):{bodies:dynamic?dynamicPipelineReference(bodies,steps,iterations).bodies:residentPipelineReference(bodies,graph,steps,iterations)};
   const expected=reference();
   const hashedReference=()=>terrain?terrainPipelineReference(bodies,steps,iterations,makeRestState(bodies),spatialSolverGraph):{bodies:dynamicPipelineReference(bodies,steps,iterations,spatialSolverGraph).bodies};
   const hash=spatial?spatialConfig(bodies):null;
   if(spatial){const h=hashedReference();if(!compareGPUResult(h.bodies,expected.bodies,0).pass||(terrain&&!compareGPUResult(h.rest,expected.rest,0).pass))throw Error('resident CPU spatial parity failed');}
   const size=bodies.byteLength,groups=Math.ceil(count/64),buffers=[];
   const graphBytes=dynamic?count*Math.ceil(count/32)*4:graph.offsets.byteLength,neighborBytes=dynamic?count*4:Math.max(4,graph.neighbors.byteLength);
   if(Math.max(size,graphBytes,neighborBytes,(hash?.buckets??0)*4)>device.limits.maxStorageBufferBindingSize||Math.max(groups,Math.ceil((hash?.buckets??0)/64))>device.limits.maxComputeWorkgroupsPerDimension)throw Error('device limits exceeded');
   const alloc=(size,usage)=>{const b=device.createBuffer({size,usage});buffers.push(b);return b;};
   try{
    const a=alloc(size,U.STORAGE|U.COPY_DST|U.COPY_SRC),b=alloc(size,U.STORAGE|U.COPY_SRC),offsets=alloc(graphBytes,U.STORAGE|U.COPY_DST),neighbors=alloc(neighborBytes,U.STORAGE|U.COPY_DST),readback=alloc(size,U.COPY_DST|U.MAP_READ);
    if(!dynamic){device.queue.writeBuffer(offsets,0,graph.offsets);if(graph.neighbors.length)device.queue.writeBuffer(neighbors,0,graph.neighbors);}
    const restData=terrain?makeRestState(bodies):null,restBuffer=terrain?alloc(restData.byteLength,U.STORAGE|U.COPY_DST|U.COPY_SRC):null,restRead=terrain?alloc(restData.byteLength,U.COPY_DST|U.MAP_READ):null;
    const bind=(p,bs)=>device.createBindGroup({layout:p.getBindGroupLayout(0),entries:bs.map((buffer,binding)=>({binding,resource:{buffer}}))});
    const bindSparse=(p,bs)=>device.createBindGroup({layout:p.getBindGroupLayout(0),entries:bs.map(([binding,buffer])=>({binding,resource:{buffer}}))});
    const heads=spatial?alloc(hash.buckets*4,U.STORAGE):null,links=spatial?alloc(count*4,U.STORAGE):null,hashConfig=spatial?alloc(16,U.UNIFORM|U.COPY_DST):null;
    if(spatial)device.queue.writeBuffer(hashConfig,0,new Float32Array([hash.cellSize,0,0,0]));
    const hc=spatial?bindSparse(hashClear,[[3,heads]]):null,hi=spatial?[a,b].map(src=>bindSparse(hashInsert,[[0,src],[3,heads],[4,links],[5,hashConfig]])):null,hq=spatial?[a,b].map(src=>bind(hashQuery,[src,offsets,neighbors,heads,links,hashConfig])):null;
    const sb=[bind(solve,[a,offsets,neighbors,b]),bind(solve,[b,offsets,neighbors,a])],tb=[bind(translate,terrain?[a,restBuffer]:[a]),bind(translate,terrain?[b,restBuffer]:[b])],qb=[bind(orient,[a]),bind(orient,[b])],gb=dynamic&&!spatial?[bind(graphPipeline,[a,offsets,neighbors]),bind(graphPipeline,[b,offsets,neighbors])]:null,fb=terrain?[bind(settle,[a,restBuffer]),bind(settle,[b,restBuffer])]:null;
    const dispatch=async()=>{
     device.queue.writeBuffer(a,0,bodies);if(terrain)device.queue.writeBuffer(restBuffer,0,restData);const encoder=device.createCommandEncoder();let slot=0;
     const pass=(pipeline,bind,n=groups)=>{const p=encoder.beginComputePass();p.setPipeline(pipeline);p.setBindGroup(0,bind);p.dispatchWorkgroups(n);p.end();};
     for(let step=0;step<steps;step++){
      pass(translate,tb[slot]);
      for(let i=0;i<iterations;i++){
       if(spatial){pass(hashClear,hc,Math.ceil(hash.buckets/64));pass(hashInsert,hi[slot]);pass(hashQuery,hq[slot]);}
       else if(dynamic)pass(graphPipeline,gb[slot]);
       pass(solve,sb[slot]);slot=1-slot;
      }
      if(terrain)pass(settle,fb[slot]);pass(orient,qb[slot]);
     }
     encoder.copyBufferToBuffer(slot?b:a,0,readback,0,size);if(terrain)encoder.copyBufferToBuffer(restBuffer,0,restRead,0,restData.byteLength);device.queue.submit([encoder.finish()]);
     await readback.mapAsync(M.READ);let data;try{data=new Float32Array(readback.getMappedRange()).slice();}finally{readback.unmap();}
     let rest=null;if(terrain){await restRead.mapAsync(M.READ);try{rest=new Float32Array(restRead.getMappedRange()).slice();}finally{restRead.unmap();}}
     return {bodies:data,rest};
    };
    const check=actual=>{const cmp=compareGPUResult(actual.bodies,expected.bodies,8e-4);if(terrain){const rc=compareGPUResult(actual.rest,expected.rest,8e-4);cmp.pass=cmp.pass&&rc.pass;cmp.restError=rc.maxError;}return cmp;};
    let parity=check(await dispatch()),cpu=0,gpuTime=0,metrics=null;
    const n=Math.max(1,Math.min(20,Math.floor(samples)||1));
    for(let i=0;i<n;i++){
     if(signal?.aborted)return {...report,status:'cancelled'};
     let start=now();if(spatial)hashedReference();else reference();cpu+=now()-start;
     start=now();const actual=await dispatch();gpuTime+=now()-start;
     const cmp=check(actual);if(!cmp.pass)parity=cmp;
     metrics=terrain?terrainMetrics(actual.bodies,actual.rest):residentMetrics(actual.bodies);if(!metrics.finite||metrics.maxQuaternionError>1e-5)parity={...parity,pass:false};
    }
    report.rows.push({count,steps,iterations,pairs:pairs.length/2,dynamic,spatial,graphBytes:graphBytes+neighborBytes+(spatial?hash.buckets*4+count*4+16:0),terrain,dispatches:steps*(iterations*(spatial?4:dynamic?2:1)+2+(terrain?1:0)),stateUploadBytes:size+(restData?.byteLength??0),stateReadbackBytes:size+(restData?.byteLength??0),cpuMs:cpu/n,gpuRoundTripMs:gpuTime/n,metrics,...parity});
   }finally{for(const b of buffers)b.destroy();}
  }
  report.status=report.rows.length&&report.rows.every(r=>r.pass)?'verified':'parity-failed';return report;
 }catch(e){return {...report,status:signal?.aborted?'cancelled':'failed',error:String(e?.message??e)};}
 finally{device?.destroy();}
}

// Dynamic symmetric adjacency. One invocation owns a complete row and its
// degree; subsequent passes only read the finished snapshot. No atomics,
// capped lists, or CPU readback. Quadratic storage/work is bounded to 2048.
export const DYNAMIC_GRAPH_WGSL=`
struct Body { p: vec4<f32>, v: vec4<f32>, w: vec4<f32>, q: vec4<f32> }
@group(0) @binding(0) var<storage,read> bodies: array<Body>;
@group(0) @binding(1) var<storage,read_write> masks: array<u32>;
@group(0) @binding(2) var<storage,read_write> degrees: array<u32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>){
 let i=id.x;
 let n=arrayLength(&bodies);
 if(i>=n){return;}
 let words=(n+31u)/32u;
 let a=bodies[i].p;
 var degree=0u;
 for(var w=0u;w<words;w++){
  var mask=0u;
  for(var bit=0u;bit<32u;bit++){
   let j=w*32u+bit;
   if(j!=i && j<n){
    let b=bodies[j].p;
    if(all(abs(a.xyz-b.xyz)<=vec3<f32>(a.w+b.w))){mask|=1u<<bit;}
   }
  }
  masks[i*words+w]=mask;
  degree+=countOneBits(mask);
 }
 degrees[i]=degree;
}
`;
export const DYNAMIC_SOLVER_WGSL=PIPELINE_SOLVER_WGSL
 .replace('offsets: array<u32>','masks: array<u32>')
 .replace('neighbors: array<u32>','degrees: array<u32>')
 .replace('for(var k=offsets[i];k<offsets[i+1u];k++){\n   let j=neighbors[k];',
 `let words=(arrayLength(&bodies)+31u)/32u;
  for(var word=0u;word<words;word++){
   var bits=masks[i*words+word];
   while(bits!=0u){
   let bit=firstTrailingBit(bits);
   let j=word*32u+bit;
   bits=bits&(bits-1u);`)
 .replace('max(offsets[i+1u]-offsets[i],offsets[j+1u]-offsets[j])','max(degrees[i],degrees[j])')
 .replace('dw+=cross(ra,impulse)*ia;\n  }','dw+=cross(ra,impulse)*ia;\n   }\n  }');
export function dynamicGraphReference(bodies){
 if(!(bodies instanceof Float32Array)||bodies.length%16||bodies.length<16||bodies.length>2048*16||!bodies.every(Number.isFinite))throw Error('invalid dynamic scene');
 const count=bodies.length/16,words=Math.ceil(count/32),masks=new Uint32Array(count*words),degrees=new Uint32Array(count),f=Math.fround;
 // CSR is built directly for the CPU reference, with no compact-list cap.
 const lists=Array.from({length:count},()=>[]);
 for(let i=0;i<count;i++){
  const a=i*16;if(bodies[a+3]<=0)throw Error('invalid radius');
  for(let j=i+1;j<count;j++){
   const b=j*16,r=f(bodies[a+3]+bodies[b+3]);
   if(Math.abs(f(bodies[a]-bodies[b]))>r||Math.abs(f(bodies[a+1]-bodies[b+1]))>r||Math.abs(f(bodies[a+2]-bodies[b+2]))>r)continue;
   masks[i*words+(j>>>5)]|=1<<(j&31);masks[j*words+(i>>>5)]|=1<<(i&31);
   lists[i].push(j);lists[j].push(i);degrees[i]++;degrees[j]++;
  }
 }
 const offsets=new Uint32Array(count+1);
 for(let i=0;i<count;i++)offsets[i+1]=offsets[i]+degrees[i];
 const neighbors=new Uint32Array(offsets[count]);for(let i=0;i<count;i++)neighbors.set(lists[i],offsets[i]);
 return {masks,degrees,offsets,neighbors,pairs:neighbors.length/2};
}
export function dynamicPipelineReference(input,steps=4,iterations=4,graphBuilder=dynamicGraphReference){
 if(!(input instanceof Float32Array)||input.length%16||input.length<16||input.length>2048*16||!input.every(Number.isFinite)||!Number.isInteger(steps)||steps<1||steps>16||!Number.isInteger(iterations)||iterations<1||iterations>16)throw Error('invalid dynamic pipeline input');
 const out=input.slice(),angular=new Float32Array(out.length/16*12);let graphBuilds=0,maxPairs=0;
 for(let step=0;step<steps;step++){
  for(let i=0;i<out.length;i+=16)if(out[i+7]>0){out[i+5]-=9.81*GPU_DT;for(let k=0;k<3;k++)out[i+k]+=out[i+4+k]*GPU_DT;}
  for(let iter=0;iter<iterations;iter++){
   const graph=graphBuilder(out);graphBuilds++;maxPairs=Math.max(maxPairs,graph.pairs);
   for(let i=0;i<out.length;i+=16)angular.set(out.subarray(i,i+12),i/16*12);
   const solved=angularJacobiReference(angular,graph,1);
   for(let i=0;i<out.length;i+=16)out.set(solved.subarray(i/16*12,i/16*12+12),i);
  }
  for(let i=0;i<out.length;i+=16)if(out[i+7]>0)out.set(integrateQuaternion(Array.from(out.subarray(i+12,i+16)),Array.from(out.subarray(i+8,i+11))),i+12);
 }
 return {bodies:out,graphBuilds,maxPairs};
}

// Heightfield support uses the same analytic height as Entry Mission.
// Vertical projection is an approximation, not a swept terrain contact.
// Sleep only skips free integration; sleeping bodies still participate
// in the symmetric contact solver and can be woken by its impulses.
// Shared diagnostic height function: avoid vendor-dependent native trig.
const tf=Math.fround,ta=(a,b)=>tf(tf(a)+tf(b)),ts=(a,b)=>tf(tf(a)-tf(b)),tm=(a,b)=>tf(tf(a)*tf(b)),td=(a,b)=>tf(tf(a)/tf(b));
function terrainSin(x){
 const pi=tf(Math.PI),tau=tf(2*Math.PI);
 let r=ts(x,tm(Math.floor(ta(td(x,tau),.5)),tau));
 if(r>tf(Math.PI/2))r=ts(pi,r);
 else if(r< -tf(Math.PI/2))r=ts(-pi,r);
 const q=tm(r,r);
 let p=tf(-1/39916800);
 p=ta(1/362880,tm(q,p));p=ta(-1/5040,tm(q,p));p=ta(1/120,tm(q,p));p=ta(-1/6,tm(q,p));p=ta(1,tm(q,p));
 return tm(r,p);
}
const platformWGSL=WALKABLE_PLATFORMS.map(p=>`  if((x-${p.x.toFixed(2)})*(x-${p.x.toFixed(2)})+(z-${p.z.toFixed(2)})*(z-${p.z.toFixed(2)})<=${(p.radius*p.radius).toFixed(2)}){h=max(h,${p.top.toFixed(2)});}`).join('\n');
const TERRAIN_MATH_WGSL=`
fn terrainSin(x:f32)->f32{
 let pi=3.141592653589793f;let tau=6.283185307179586f;
 var r=x-floor(x/tau+0.5)*tau;
 if(r>1.5707963267948966){r=pi-r;}
 else if(r< -1.5707963267948966){r=-pi-r;}
 let q=r*r;
 var p:f32=-1.0/39916800.0;
 p=1.0/362880.0+q*p;
 p=-1.0/5040.0+q*p;
 p=1.0/120.0+q*p;
 p=-1.0/6.0+q*p;
 p=1.0+q*p;
 return r*p;
}
fn missionHeight(x:f32,z:f32)->f32{
 var h=0.10*terrainSin(z*0.17+x*0.11)+0.09*terrainSin(x*0.4+z*0.08+1.5707963267948966)+0.02;
${platformWGSL}
 return h;
}
`;
export const TERRAIN_WGSL=`${TERRAIN_MATH_WGSL}

struct Body { p: vec4<f32>, v: vec4<f32>, w: vec4<f32>, q: vec4<f32> }
@group(0) @binding(0) var<storage,read_write> bodies: array<Body>;
@group(0) @binding(1) var<storage,read_write> rest: array<vec4<f32>>;
fn height(x:f32,z:f32)->f32 {
 return missionHeight(x,z);
}
@compute @workgroup_size(64)
fn advance(@builtin(global_invocation_id) id:vec3<u32>){
 let i=id.x;
 if(i>=arrayLength(&bodies)){return;}
 var a=bodies[i];
 if(a.v.w>0.0 && rest[i].w<30.0){
  a.v.y-=9.81/120.0;
  a.p=vec4<f32>(a.p.xyz+a.v.xyz/120.0,a.p.w);
 }
 bodies[i]=a;
}
@compute @workgroup_size(64)
fn settle(@builtin(global_invocation_id) id:vec3<u32>){
 let i=id.x;
 if(i>=arrayLength(&bodies)){return;}
 var a=bodies[i];
 if(a.v.w<=0.0){return;}
 let prev=rest[i];
 let floor=height(a.p.x,a.p.z)+a.p.w;
 let grounded=a.p.y<=floor+0.0001;
 if(a.p.y<floor){a.p.y=floor;}
 if(grounded){
  if(a.v.y<0.0){a.v.y=select(0.0,-a.v.y*0.2,a.v.y< -0.5);}
  let damping=1.0-min(0.08,a.w.w*0.08);
  a.v.x*=damping;a.v.z*=damping;
  a.w=vec4<f32>(a.w.xyz*damping,a.w.w);
 }
 var quiet=0.0;
 let moved=length(a.p.xyz-prev.xyz)>0.0001;
 if(grounded && length(a.v.xyz)<0.075 && length(a.w.xyz)<0.2 && !(prev.w>=30.0 && moved)){
  quiet=min(30.0,prev.w+1.0);
 }
 if(quiet>=30.0){a.v=vec4<f32>(0.0,0.0,0.0,a.v.w);a.w=vec4<f32>(0.0,0.0,0.0,a.w.w);}
 rest[i]=vec4<f32>(a.p.xyz,quiet);
 bodies[i]=a;
}
`;
export function gpuTerrainHeight(x,z){
 let height=ta(ta(tm(.10,terrainSin(ta(tm(z,.17),tm(x,.11)))),tm(.09,terrainSin(ta(ta(tm(x,.4),tm(z,.08)),Math.PI/2)))),.02);
 for(const p of WALKABLE_PLATFORMS){
  const dx=ts(x,p.x),dz=ts(z,p.z);
  if(ta(tm(dx,dx),tm(dz,dz))<=tf(p.radius*p.radius))height=Math.max(height,tf(p.top));
 }
 return height;
}
export function makeRestState(bodies){
 const rest=new Float32Array(bodies.length/16*4);
 for(let i=0;i<bodies.length/16;i++)rest.set(bodies.subarray(i*16,i*16+3),i*4);
 return rest;
}
export function terrainSettleReference(bodies,rest){
 for(let i=0;i<bodies.length/16;i++){
  const a=i*16,r=i*4;
  if(bodies[a+7]<=0)continue;
  const floor=gpuTerrainHeight(bodies[a],bodies[a+2])+bodies[a+3],grounded=bodies[a+1]<=floor+.0001;
  if(bodies[a+1]<floor)bodies[a+1]=floor;
  if(grounded){
   if(bodies[a+5]<0)bodies[a+5]=bodies[a+5]<-.5?-bodies[a+5]*.2:0;
   const damping=1-Math.min(.08,bodies[a+11]*.08);
   bodies[a+4]*=damping;bodies[a+6]*=damping;
   for(let k=8;k<11;k++)bodies[a+k]*=damping;
  }
  const moved=Math.hypot(bodies[a]-rest[r],bodies[a+1]-rest[r+1],bodies[a+2]-rest[r+2])>.0001;
  const quiet=grounded&&Math.hypot(...bodies.subarray(a+4,a+7))<.075&&Math.hypot(...bodies.subarray(a+8,a+11))<.2&&!(rest[r+3]>=30&&moved)?Math.min(30,rest[r+3]+1):0;
  if(quiet>=30){bodies.fill(0,a+4,a+7);bodies.fill(0,a+8,a+11);}
  rest.set([bodies[a],bodies[a+1],bodies[a+2],quiet],r);
 }
}
export function terrainPipelineReference(input,steps=4,iterations=4,initialRest=makeRestState(input),graphBuilder=dynamicGraphReference){
 if(!(input instanceof Float32Array)||input.length%16||input.length<16||input.length>2048*16||!input.every(Number.isFinite)||!(initialRest instanceof Float32Array)||initialRest.length!==input.length/4||!initialRest.every(Number.isFinite)||!Number.isInteger(steps)||steps<1||steps>120||!Number.isInteger(iterations)||iterations<1||iterations>16)throw Error('invalid terrain pipeline input');
 const out=input.slice(),rest=initialRest.slice(),angular=new Float32Array(out.length/16*12);
 for(let step=0;step<steps;step++){
  for(let i=0;i<out.length;i+=16)if(out[i+7]>0&&rest[i/4+3]<30){out[i+5]-=9.81*GPU_DT;for(let k=0;k<3;k++)out[i+k]+=out[i+4+k]*GPU_DT;}
  for(let iter=0;iter<iterations;iter++){
   const graph=graphBuilder(out);
   for(let i=0;i<out.length;i+=16)angular.set(out.subarray(i,i+12),i/16*12);
   const solved=angularJacobiReference(angular,graph,1);
   for(let i=0;i<out.length;i+=16)out.set(solved.subarray(i/16*12,i/16*12+12),i);
  }
  terrainSettleReference(out,rest);
  for(let i=0;i<out.length;i+=16)if(out[i+7]>0)out.set(integrateQuaternion(Array.from(out.subarray(i+12,i+16)),Array.from(out.subarray(i+8,i+11))),i+12);
 }
 return {bodies:out,rest};
}
export function terrainMetrics(bodies,rest){
 let sleeping=0,maxGroundPenetration=0;
 for(let i=0;i<bodies.length;i+=16){
  if(bodies[i+7]<=0)continue;
  if(rest[i/4+3]>=30)sleeping++;
  maxGroundPenetration=Math.max(maxGroundPenetration,gpuTerrainHeight(bodies[i],bodies[i+2])+bodies[i+3]-bodies[i+1]);
 }
 return {sleeping,maxGroundPenetration,...residentMetrics(bodies)};
}

// Chronological swept-sphere diagnostic. Parallel row minima, deterministic
// global reduction, then one writer per body. No angular/terrain impulses.
// If the event budget is exhausted, retain unsimulated time instead of
// blindly advancing through unprocessed collisions.
export const CCD_WGSL=`
struct Body { p: vec4<f32>, v: vec4<f32> }
@group(0) @binding(0) var<storage,read> bodies: array<Body>;
@group(0) @binding(1) var<storage,read_write> rowHits: array<vec4<f32>>;
@group(0) @binding(2) var<storage,read_write> control: array<vec4<f32>>;
@group(0) @binding(3) var<storage,read_write> output: array<Body>;
fn velocity(b:Body)->vec3<f32>{
 return select(vec3<f32>(0.0),b.v.xyz,b.v.w>0.0);
}
fn toi(a:Body,b:Body,dt:f32)->f32{
 let p=b.p.xyz-a.p.xyz;
 let v=velocity(b)-velocity(a);
 let r=a.p.w+b.p.w;
 let c=dot(p,p)-r*r;
 let pv=dot(p,v);
 let vv=dot(v,v);
 if(dt<=0.0 || vv<1e-12 || pv>=0.0 || c< -1e-6){return -1.0;}
 if(c<=0.0){return 0.0;}
 let disc=pv*pv-vv*c;
 if(disc<=1e-7*vv*r*r){return -1.0;}
 let time=c/(-pv+sqrt(disc));
 if(time>dt || time<0.0 || pv+vv*time>= -1e-8){return -1.0;}
 return time;
}
@compute @workgroup_size(64)
fn find(@builtin(global_invocation_id) id:vec3<u32>){
 let i=id.x;
 let n=arrayLength(&bodies);
 if(i>=n){return;}
 let dt=control[0].x;
 var hit=vec4<f32>(dt,f32(i),0.0,0.0);
 if(dt>0.0){
  for(var j=i+1u;j<n;j++){
   let time=toi(bodies[i],bodies[j],dt);
   if(time>=0.0 && (hit.w==0.0 || time<hit.x)){hit=vec4<f32>(time,f32(i),f32(j),1.0);}
  }
 }
 rowHits[i]=hit;
}
@compute @workgroup_size(1)
fn reduce(){
 let dt=control[0].x;
 var hit=vec4<f32>(dt,0.0,0.0,0.0);
 for(var i=0u;i<arrayLength(&rowHits);i++){
  let row=rowHits[i];
  if(row.w>0.0 && (hit.w==0.0 || row.x<hit.x)){hit=row;}
 }
 control[1]=hit;
 control[0]=vec4<f32>(max(0.0,dt-hit.x),control[0].y+hit.w,0.0,0.0);
}
@compute @workgroup_size(64)
fn advanceContact(@builtin(global_invocation_id) id:vec3<u32>){
 let i=id.x;
 if(i>=arrayLength(&bodies)){return;}
 var a=bodies[i];
 let hit=control[1];
 if(a.v.w>0.0){
  a.p=vec4<f32>(a.p.xyz+a.v.xyz*hit.x,a.p.w);
  let l=u32(hit.y);let r=u32(hit.z);
  if(hit.w>0.0 && (i==l || i==r)){
   let left=bodies[l];let right=bodies[r];
   let d=right.p.xyz-left.p.xyz+(velocity(right)-velocity(left))*hit.x;
   let n=normalize(d);
   let vn=dot(velocity(right)-velocity(left),n);
   let impulse=max(0.0,-2.0*vn)/(left.v.w+right.v.w);
   let sign=select(1.0,-1.0,i==l);
   a.v=vec4<f32>(a.v.xyz+n*(sign*impulse*a.v.w),a.v.w);
  }
 }
 output[i]=a;
}
`;
export function sweptTOIReference(a,b,dt){
 const p=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],v=[0,1,2].map(k=>(b[7]>0?b[k+4]:0)-(a[7]>0?a[k+4]:0)),r=a[3]+b[3];
 const c=dot3(p,p)-r*r,pv=dot3(p,v),vv=dot3(v,v);
 if(dt<=0||vv<1e-12||pv>=0||c< -1e-6)return null;
 if(c<=0)return 0;
 const disc=pv*pv-vv*c;
 if(disc<=1e-7*vv*r*r)return null;
 const time=c/(-pv+Math.sqrt(disc));
 return time<0||time>dt||pv+vv*time>=-1e-8?null:time;
}
export function ccdReference(input,dt=GPU_DT,budget=8){
 if(!(input instanceof Float32Array)||input.length%8||input.length<8||input.length>2048*8||!input.every(Number.isFinite)||!Number.isFinite(dt)||dt<0||dt>.05||!Number.isInteger(budget)||budget<1||budget>32)throw Error('invalid CCD input');
 for(let i=0;i<input.length;i+=8)if(input[i+3]<=0||input[i+7]<0)throw Error('invalid CCD body');
 const out=input.slice(),n=out.length/8;
 let remaining=dt,events=0;
 for(let iter=0;iter<budget&&remaining>0;iter++){
  let time=remaining,left=-1,right=-1;
  for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
   const hit=sweptTOIReference(out.subarray(i*8,i*8+8),out.subarray(j*8,j*8+8),remaining);
   if(hit!==null&&(left<0||hit<time)){time=hit;left=i;right=j;}
  }
  let normal=null,impulse=0;
  if(left>=0){
   const a=left*8,b=right*8,d=[0,1,2].map(k=>out[b+k]-out[a+k]),v=[0,1,2].map(k=>(out[b+7]>0?out[b+4+k]:0)-(out[a+7]>0?out[a+4+k]:0));
   const contact=d.map((x,k)=>x+v[k]*time);
   normal=scale3(contact,1/Math.hypot(...contact));
   impulse=Math.max(0,-2*dot3(v,normal))/(out[a+7]+out[b+7]);
  }
  for(let i=0;i<n;i++){const o=i*8;if(out[o+7]<=0)continue;for(let k=0;k<3;k++)out[o+k]+=out[o+4+k]*time;}
  if(left>=0){
   for(const [i,sign] of [[left,-1],[right,1]])if(out[i*8+7]>0)for(let k=0;k<3;k++)out[i*8+4+k]+=sign*normal[k]*impulse*out[i*8+7];
   events++;
  }
  remaining=Math.max(0,remaining-time);
 }
 return {bodies:out,remaining,events,capped:remaining>1e-9};
}
export function makeCCDFixture(count=48){
 if(!Number.isInteger(count)||count<2||count>2048)throw Error('invalid CCD count');
 const out=new Float32Array(count*8);
 for(let i=0;i<count;i++)out.set([i===0?-1:i===1?1:10+(i-2)*2,2,0,.1,i===0?300:i===1?-300:0,0,0,1],i*8);
 return out;
}
export async function probeCCD_GPU({gpu=globalThis.navigator?.gpu,now=()=>performance.now(),signal,counts=[48,512,2048],samples=3,budget=8}={}){
 const report={backend:'cpu',status:'unavailable',capability:gpuCapability(gpu),scope:'chronological elastic swept spheres, bounded event budget; no terrain or angular CCD',rows:[]};
 if(!report.capability.available)return report;
 if(signal?.aborted)return {...report,status:'cancelled'};
 let device=null;
 try{
  const adapter=await gpu.requestAdapter();if(!adapter)return {...report,status:'no-adapter'};
  if(signal?.aborted)return {...report,status:'cancelled'};
  device=await adapter.requestDevice();
  if(signal?.aborted)return {...report,status:'cancelled'};
  const U=globalThis.GPUBufferUsage,M=globalThis.GPUMapMode;if(!U||!M)throw Error('WebGPU constants unavailable');
  const module=device.createShaderModule({code:CCD_WGSL});
  if(module.getCompilationInfo){const info=await module.getCompilationInfo();if(info.messages.some(x=>x.type==='error'))throw Error('CCD WGSL compilation failed');}
  const compile=entryPoint=>device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint}});
  const find=await compile('find'),reduce=await compile('reduce'),move=await compile('advanceContact');
  for(const count of counts){
   if(signal?.aborted)return {...report,status:'cancelled'};
   const input=makeCCDFixture(count),expected=ccdReference(input,GPU_DT,budget),size=input.byteLength,groups=Math.ceil(count/64),buffers=[];
   if(Math.max(size,count*16)>device.limits.maxStorageBufferBindingSize||groups>device.limits.maxComputeWorkgroupsPerDimension)throw Error('device limits exceeded');
   const alloc=(size,usage)=>{const b=device.createBuffer({size,usage});buffers.push(b);return b;};
   try{
    const a=alloc(size,U.STORAGE|U.COPY_DST|U.COPY_SRC),b=alloc(size,U.STORAGE|U.COPY_SRC),hits=alloc(count*16,U.STORAGE),control=alloc(32,U.STORAGE|U.COPY_DST|U.COPY_SRC),read=alloc(size+32,U.COPY_DST|U.MAP_READ);
    const bind=(p,entries)=>device.createBindGroup({layout:p.getBindGroupLayout(0),entries:entries.map(([binding,buffer])=>({binding,resource:{buffer}}))});
    const f=[bind(find,[[0,a],[1,hits],[2,control]]),bind(find,[[0,b],[1,hits],[2,control]])],r=bind(reduce,[[1,hits],[2,control]]),mv=[bind(move,[[0,a],[2,control],[3,b]]),bind(move,[[0,b],[2,control],[3,a]])];
    const dispatch=async()=>{
     device.queue.writeBuffer(a,0,input);device.queue.writeBuffer(control,0,new Float32Array([GPU_DT,0,0,0,0,0,0,0]));
     const encoder=device.createCommandEncoder();let slot=0;
     const pass=(p,bg,n)=>{const c=encoder.beginComputePass();c.setPipeline(p);c.setBindGroup(0,bg);c.dispatchWorkgroups(n);c.end();};
     for(let i=0;i<budget;i++){pass(find,f[slot],groups);pass(reduce,r,1);pass(move,mv[slot],groups);slot=1-slot;}
     encoder.copyBufferToBuffer(slot?b:a,0,read,0,size);encoder.copyBufferToBuffer(control,0,read,size,32);device.queue.submit([encoder.finish()]);
     await read.mapAsync(M.READ);try{const data=new Float32Array(read.getMappedRange());return {bodies:data.slice(0,size/4),remaining:data[size/4],events:data[size/4+1]};}finally{read.unmap();}
    };
    const check=actual=>{const cmp=compareGPUResult(actual.bodies,expected.bodies,1e-3);return {...cmp,pass:cmp.pass&&actual.events===expected.events&&Math.abs(actual.remaining-expected.remaining)<1e-6,events:actual.events,remaining:actual.remaining};};
    let parity=check(await dispatch()),cpu=0,gpuTime=0;
    const n=Math.max(1,Math.min(20,Math.floor(samples)||1));
    for(let i=0;i<n;i++){
     if(signal?.aborted)return {...report,status:'cancelled'};
     let start=now();ccdReference(input,GPU_DT,budget);cpu+=now()-start;
     start=now();const result=check(await dispatch());gpuTime+=now()-start;if(!result.pass)parity=result;
    }
    report.rows.push({count,budget,dispatches:budget*3,cpuMs:cpu/n,gpuRoundTripMs:gpuTime/n,...parity});
   }finally{for(const b of buffers)b.destroy();}
  }
  report.status=report.rows.length&&report.rows.every(r=>r.pass)?'verified':'parity-failed';return report;
 }catch(e){return {...report,status:signal?.aborted?'cancelled':'failed',error:String(e?.message??e)};}
 finally{device?.destroy();}
}

// Hash cells hold every body exactly once, with a linked list per bucket.
// Hash collisions are filtered by the actual cell coordinate. A cell
// width larger than the largest diameter permits a 27-cell neighborhood.
// Output remains a symmetric bitset for compatibility with the solver.
export const SPATIAL_GRAPH_WGSL=`
struct Body { p: vec4<f32>, v: vec4<f32>, w: vec4<f32>, q: vec4<f32> }
struct Config { cellSize:f32, pad0:f32, pad1:f32, pad2:f32 }
@group(0) @binding(0) var<storage,read> bodies: array<Body>;
@group(0) @binding(1) var<storage,read_write> masks: array<u32>;
@group(0) @binding(2) var<storage,read_write> degrees: array<u32>;
@group(0) @binding(3) var<storage,read_write> heads: array<atomic<u32>>;
@group(0) @binding(4) var<storage,read_write> links: array<u32>;
@group(0) @binding(5) var<uniform> config: Config;
fn cell(p:vec3<f32>)->vec3<i32>{return vec3<i32>(floor(p/config.cellSize));}
fn bucketFor(c:vec3<i32>)->u32{
 let u=bitcast<vec3<u32>>(c);
 return ((u.x*73856093u)^(u.y*19349663u)^(u.z*83492791u))%arrayLength(&heads);
}
@compute @workgroup_size(64)
fn clear(@builtin(global_invocation_id) id:vec3<u32>){
 if(id.x<arrayLength(&heads)){atomicStore(&heads[id.x],0u);}
}
@compute @workgroup_size(64)
fn insert(@builtin(global_invocation_id) id:vec3<u32>){
 let i=id.x;
 if(i>=arrayLength(&bodies)){return;}
 let h=bucketFor(cell(bodies[i].p.xyz));
 links[i]=atomicExchange(&heads[h],i+1u);
}
@compute @workgroup_size(64)
fn query(@builtin(global_invocation_id) id:vec3<u32>){
 let i=id.x;
 let n=arrayLength(&bodies);
 if(i>=n){return;}
 let words=(n+31u)/32u;
 for(var w=0u;w<words;w++){masks[i*words+w]=0u;}
 let a=bodies[i].p;let c=cell(a.xyz);
 var degree=0u;
 for(var x=-1;x<=1;x++){
  for(var y=-1;y<=1;y++){
   for(var z=-1;z<=1;z++){
    let cellKey=c+vec3<i32>(x,y,z);
    var link=atomicLoad(&heads[bucketFor(cellKey)]);
    while(link!=0u){
     let j=link-1u;link=links[j];
     if(i==j){continue;}
     let b=bodies[j].p;
     if(all(cell(b.xyz)==cellKey) && all(abs(a.xyz-b.xyz)<=vec3<f32>(a.w+b.w))){
      masks[i*words+j/32u]|=1u<<(j%32u);degree++;
     }
    }
   }
  }
 }
 degrees[i]=degree;
}
`;
export function spatialConfig(bodies){
 if(!(bodies instanceof Float32Array)||bodies.length%16||bodies.length<16||bodies.length>2048*16||!bodies.every(Number.isFinite))throw Error('invalid spatial scene');
 let maxRadius=0;
 for(let i=0;i<bodies.length;i+=16){if(bodies[i+3]<=0)throw Error('invalid radius');maxRadius=Math.max(maxRadius,bodies[i+3]);}
 const cellSize=Math.fround(maxRadius*2.01+1e-6);
 if(!Number.isFinite(cellSize)||cellSize<=0)throw Error('invalid cell size');
 for(let i=0;i<bodies.length;i+=16)for(let k=0;k<3;k++)if(Math.abs(bodies[i+k]/cellSize)>1e6)throw Error('cell coordinate out of range');
 return {cellSize,buckets:Math.max(64,2**Math.ceil(Math.log2(bodies.length/16*4)))};
}
export function spatialGraphReference(bodies,bucketOverride){
 const {cellSize,buckets:defaultBuckets}=spatialConfig(bodies),n=bodies.length/16,words=Math.ceil(n/32),buckets=bucketOverride??defaultBuckets;
 if(!Number.isInteger(buckets)||buckets<1||buckets>8192)throw Error('invalid hash buckets');
 const heads=new Uint32Array(buckets),links=new Uint32Array(n),cells=new Int32Array(n*3),masks=new Uint32Array(n*words),degrees=new Uint32Array(n),f=Math.fround;
 const bucket=(x,y,z)=>((Math.imul(x,73856093)^Math.imul(y,19349663)^Math.imul(z,83492791))>>>0)%buckets;
 for(let i=0;i<n;i++){
  const c=i*3,p=i*16;
  for(let k=0;k<3;k++)cells[c+k]=Math.floor(f(bodies[p+k]/cellSize));
  const h=bucket(cells[c],cells[c+1],cells[c+2]);links[i]=heads[h];heads[h]=i+1;
 }
 let visits=0,aabbChecks=0;
 for(let i=0;i<n;i++){
  const c=i*3,a=i*16;
  for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){
   const tx=cells[c]+x,ty=cells[c+1]+y,tz=cells[c+2]+z;
   for(let l=heads[bucket(tx,ty,tz)];l;l=links[l-1]){
    visits++;const j=l-1,b=j*16,jc=j*3;
    if(i===j||cells[jc]!==tx||cells[jc+1]!==ty||cells[jc+2]!==tz)continue;
    aabbChecks++;
    const r=f(bodies[a+3]+bodies[b+3]);
    if(Math.abs(f(bodies[a]-bodies[b]))<=r&&Math.abs(f(bodies[a+1]-bodies[b+1]))<=r&&Math.abs(f(bodies[a+2]-bodies[b+2]))<=r){masks[i*words+(j>>>5)]|=1<<(j&31);degrees[i]++;}
   }
  }
 }
 return {masks,degrees,cellSize,buckets,visits,aabbChecks,pairs:degrees.reduce((s,v)=>s+v,0)/2};
}
export function compareSpatialGraph(actual,expected){
 const masks=compareBroadphase(actual.masks,expected.masks);
 const degreeParity=actual.degrees.length===expected.degrees.length&&actual.degrees.every((v,i)=>v===expected.degrees[i]);
 return {...masks,pairs:masks.pairs===null?null:masks.pairs/2,degreeParity,pass:masks.pass&&degreeParity};
}
export async function probeSpatialGPU({gpu=globalThis.navigator?.gpu,now=()=>performance.now(),signal,counts=[48,512,2048],samples=3}={}){
 const report={backend:'cpu',status:'unavailable',capability:gpuCapability(gpu),scope:'hashed grid AABB graph parity; symmetric dense output',rows:[]};
 if(!report.capability.available)return report;
 if(signal?.aborted)return {...report,status:'cancelled'};
 let device=null;
 try{
  const adapter=await gpu.requestAdapter();if(!adapter)return {...report,status:'no-adapter'};
  if(signal?.aborted)return {...report,status:'cancelled'};
  device=await adapter.requestDevice();if(signal?.aborted)return {...report,status:'cancelled'};
  const U=globalThis.GPUBufferUsage,M=globalThis.GPUMapMode;if(!U||!M)throw Error('WebGPU constants unavailable');
  const module=device.createShaderModule({code:SPATIAL_GRAPH_WGSL});
  if(module.getCompilationInfo){const info=await module.getCompilationInfo();if(info.messages.some(m=>m.type==='error'))throw Error('spatial WGSL compilation failed');}
  const compile=entryPoint=>device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint}});
  const clear=await compile('clear'),insert=await compile('insert'),query=await compile('query');
  for(const count of counts)for(const dense of [false,true]){
   if(signal?.aborted)return {...report,status:'cancelled'};
   const {bodies}=makeResidentFixture(count,dense),ref=spatialGraphReference(bodies),expected=dynamicGraphReference(bodies),size=ref.masks.byteLength,degreeBytes=ref.degrees.byteLength,groups=Math.ceil(count/64),buffers=[];
   if(!compareSpatialGraph(ref,expected).pass)throw Error('CPU spatial parity failed');
   if(Math.max(bodies.byteLength,size,ref.buckets*4)>device.limits.maxStorageBufferBindingSize||Math.max(groups,Math.ceil(ref.buckets/64))>device.limits.maxComputeWorkgroupsPerDimension)throw Error('device limits exceeded');
   const alloc=(size,usage)=>{const b=device.createBuffer({size,usage});buffers.push(b);return b;};
   try{
    const input=alloc(bodies.byteLength,U.STORAGE|U.COPY_DST),masks=alloc(size,U.STORAGE|U.COPY_SRC),degrees=alloc(degreeBytes,U.STORAGE|U.COPY_SRC),heads=alloc(ref.buckets*4,U.STORAGE),links=alloc(degreeBytes,U.STORAGE),config=alloc(16,U.UNIFORM|U.COPY_DST),read=alloc(size+degreeBytes,U.COPY_DST|U.MAP_READ);
    device.queue.writeBuffer(config,0,new Float32Array([ref.cellSize,0,0,0]));
    const bind=(p,entries)=>device.createBindGroup({layout:p.getBindGroupLayout(0),entries:entries.map(([binding,buffer])=>({binding,resource:{buffer}}))});
    const cb=bind(clear,[[3,heads]]),ib=bind(insert,[[0,input],[3,heads],[4,links],[5,config]]),qb=bind(query,[[0,input],[1,masks],[2,degrees],[3,heads],[4,links],[5,config]]);
    const dispatch=async()=>{
     device.queue.writeBuffer(input,0,bodies);const encoder=device.createCommandEncoder();
     const pass=(p,b,n)=>{const c=encoder.beginComputePass();c.setPipeline(p);c.setBindGroup(0,b);c.dispatchWorkgroups(n);c.end();};
     pass(clear,cb,Math.ceil(ref.buckets/64));pass(insert,ib,groups);pass(query,qb,groups);
     encoder.copyBufferToBuffer(masks,0,read,0,size);encoder.copyBufferToBuffer(degrees,0,read,size,degreeBytes);device.queue.submit([encoder.finish()]);
     await read.mapAsync(M.READ);try{const data=new Uint32Array(read.getMappedRange());return {masks:data.slice(0,size/4),degrees:data.slice(size/4)};}finally{read.unmap();}
    };
    let parity=compareSpatialGraph(await dispatch(),expected),cpu=0,brute=0,gpuTime=0;
    const n=Math.max(1,Math.min(20,Math.floor(samples)||1));
    for(let i=0;i<n;i++){
     if(signal?.aborted)return {...report,status:'cancelled'};
     let start=now();spatialGraphReference(bodies);cpu+=now()-start;
     start=now();dynamicGraphReference(bodies);brute+=now()-start;
     start=now();const actual=await dispatch();gpuTime+=now()-start;
     const cmp=compareSpatialGraph(actual,expected);if(!cmp.pass)parity=cmp;
    }
    report.rows.push({count,dense,buckets:ref.buckets,cellSize:ref.cellSize,visits:ref.visits,aabbChecks:ref.aabbChecks,bruteChecks:count*(count-1),cpuHashMs:cpu/n,cpuBruteMs:brute/n,gpuRoundTripMs:gpuTime/n,...parity});
   }finally{for(const b of buffers)b.destroy();}
  }
  report.status=report.rows.length&&report.rows.every(r=>r.pass)?'verified':'parity-failed';return report;
 }catch(e){return {...report,status:signal?.aborted?'cancelled':'failed',error:String(e?.message??e)};}
 finally{device?.destroy();}
}

// CSR adapter preserves the same neighbor order as the brute-force
// reference, so contact accumulation can be compared bit for bit.
export function spatialSolverGraph(bodies){
 const h=spatialGraphReference(bodies),n=bodies.length/16,words=Math.ceil(n/32);
 const offsets=new Uint32Array(n+1);
 for(let i=0;i<n;i++)offsets[i+1]=offsets[i]+h.degrees[i];
 const neighbors=new Uint32Array(offsets[n]);
 for(let i=0;i<n;i++){
  let k=offsets[i];
  for(let w=0;w<words;w++){
   let bits=h.masks[i*words+w];
   while(bits){const bit=31-Math.clz32(bits&-bits);neighbors[k++]=w*32+bit;bits=(bits&(bits-1))>>>0;}
  }
 }
 return {...h,offsets,neighbors};
}

// Cape lattice mirrors the production CPU cape's rest geometry and links.
// Greedy edge coloring gives disjoint endpoints within a compute dispatch.
// Different colors run in separate passes, so no concurrent vertex writes.
export function makeGPUCloth(cols=17,rows=21){
 if(!Number.isInteger(cols)||!Number.isInteger(rows)||cols<2||rows<2||cols*rows>4096)throw Error('invalid cloth grid');
 const count=cols*rows,state=new Float32Array(count*8),edges=[],colors=[],used=Array.from({length:count},()=>new Set());
 for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
  const u=i/(cols-1)*2-1,v=j/(rows-1),p=[u*(.285+.18*v),1.284-.83*v+.08*u*u*v,-.21-.20*v];
  state.set([...p,j===0?0:1,...p,v],(j*cols+i)*8);
 }
 const add=(a,b,stiff)=>{
  const len=Math.fround(Math.hypot(...[0,1,2].map(k=>state[a*8+k]-state[b*8+k])));
  let c=0;while(used[a].has(c)||used[b].has(c))c++;
  used[a].add(c);used[b].add(c);if(!colors[c])colors[c]=[];
  const e={a,b,len,stiff:Math.fround(stiff)};edges.push(e);colors[c].push(e);
 };
 for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
  const k=j*cols+i;
  if(i+1<cols)add(k,k+1,1);
  if(j+1<rows)add(k,k+cols,1);
  if(i+1<cols&&j+1<rows){add(k,k+cols+1,.65);add(k+1,k+cols,.65);}
  if(i+2<cols)add(k,k+2,.18);
  if(j+2<rows)add(k,k+cols*2,.18);
 }
 const tethers=new Float32Array(count);
 for(let j=1;j<rows;j++)for(let i=0;i<cols;i++){
  const k=j*cols+i,a=k*8,b=(k-cols)*8;
  tethers[k]=tethers[k-cols]+Math.hypot(...[0,1,2].map(l=>state[a+l]-state[b+l]));
 }
 return {cols,rows,state,edges,colors,tethers};
}
export const CLOTH_WGSL=`
struct Node { p:vec4<f32>, prior:vec4<f32> }
struct Edge { a:u32,b:u32,len:f32,stiff:f32 }
struct Config { drive:f32, ax:f32, az:f32, pad:f32 }
@group(0) @binding(0) var<storage,read_write> nodes:array<Node>;
@group(0) @binding(1) var<storage,read> edges:array<Edge>;
@group(0) @binding(2) var<storage,read_write> clock:array<u32>;
@group(0) @binding(3) var<uniform> config:Config;
@compute @workgroup_size(64)
fn advance(@builtin(global_invocation_id) id:vec3<u32>){
 let i=id.x;
 if(i>=arrayLength(&nodes)){return;}
 var a=nodes[i];
 if(a.p.w==0.0){return;}
 let time=f32(clock[0]+1u)/120.0;
 let wind=-config.drive*5.5+sin(time*4.2+f32(i)*0.12)*1.3*a.prior.w;
 let force=vec3<f32>(-config.ax*0.7,-9.81,wind-config.az*0.7);
 let pos=a.p.xyz+(a.p.xyz-a.prior.xyz)*0.975+force/(120.0*120.0);
 a.prior=vec4<f32>(a.p.xyz,a.prior.w);
 a.p=vec4<f32>(pos,a.p.w);nodes[i]=a;
}
@compute @workgroup_size(1)
fn tick(){clock[0]+=1u;}
@compute @workgroup_size(64)
fn constrain(@builtin(global_invocation_id) id:vec3<u32>){
 if(id.x>=arrayLength(&edges)){return;}
 let e=edges[id.x];var a=nodes[e.a];var b=nodes[e.b];
 let d=b.p.xyz-a.p.xyz;let dist=length(d);let mass=a.p.w+b.p.w;
 if(dist<1e-8||mass==0.0){return;}
 let delta=d*((dist-e.len)/dist*e.stiff/mass);
 a.p=vec4<f32>(a.p.xyz+delta*a.p.w,a.p.w);
 b.p=vec4<f32>(b.p.xyz-delta*b.p.w,b.p.w);
 nodes[e.a]=a;nodes[e.b]=b;
}
@compute @workgroup_size(64)
fn clearance(@builtin(global_invocation_id) id:vec3<u32>){
 if(id.x>=arrayLength(&nodes)){return;}
 var a=nodes[id.x];if(a.p.w>0.0){a.p.z=min(a.p.z,-0.17);nodes[id.x]=a;}
}
`;
export function clothReference(fixture,steps=12,passes=5,drive=.6,acceleration=[0,0,0],xpbd=false,hashed=false,startStep=0){
 if(!Number.isInteger(steps)||steps<1||steps>120||!Number.isInteger(passes)||passes<1||passes>12||![drive,...acceleration].every(Number.isFinite)||drive<0||drive>1)throw Error('invalid cloth controls');
 const a=fixture.state.slice(),n=a.length/8;
 for(let step=1;step<=steps;step++){
  const multipliers=new Map();
  for(let i=0;i<n;i++){
   const o=i*8;if(!a[o+3])continue;
   const force=[-acceleration[0]*.7,-9.81,-drive*5.5+Math.sin((startStep+step)/120*4.2+i*.12)*1.3*a[o+7]-acceleration[2]*.7];
   for(let k=0;k<3;k++){const p=a[o+k];a[o+k]=p+(p-a[o+4+k])*.975+force[k]/14400;a[o+4+k]=p;}
  }
  for(let p=0;p<passes;p++){
   for(const color of fixture.colors)for(const e of color){
    const i=e.a*8,j=e.b*8,wa=a[i+3],wb=a[j+3],d=[0,1,2].map(k=>a[j+k]-a[i+k]),len=Math.hypot(...d);
    if(len<1e-8||wa+wb===0)continue;
    let s=(len-e.len)/len*e.stiff/(wa+wb);
    if(xpbd){const alpha=clothCompliance(e.stiff)*14400,old=multipliers.get(e)??0,delta=(len-e.len-alpha*old)/(wa+wb+alpha);multipliers.set(e,Math.fround(old+delta));s=delta/len;}
    for(let k=0;k<3;k++){a[i+k]+=d[k]*s*wa;a[j+k]-=d[k]*s*wb;}
   }
   if(xpbd){clothTetherReference(fixture,a);a.set(hashed?clothHashSeparation(fixture,a).state:clothSelfReference(fixture,a));}
   for(let i=0;i<n;i++)if(a[i*8+3])a[i*8+2]=Math.min(-.17,a[i*8+2]);
  }
 }
 return a;
}
export function clothMetrics(fixture,state){
 let maxStretch=1,anchorError=0,maxBackPenetration=0,maxDisplacement=0;
 for(const e of fixture.edges)if(e.stiff===1)maxStretch=Math.max(maxStretch,Math.hypot(...[0,1,2].map(k=>state[e.a*8+k]-state[e.b*8+k]))/e.len);
 for(let i=0;i<state.length;i+=8){
  const d=Math.hypot(...[0,1,2].map(k=>state[i+k]-fixture.state[i+k]));
  maxDisplacement=Math.max(maxDisplacement,d);
  if(!state[i+3])anchorError=Math.max(anchorError,d);else maxBackPenetration=Math.max(maxBackPenetration,state[i+2]+.17);
 }
 return {finite:state.every(Number.isFinite),maxStretch,anchorError,maxBackPenetration,maxDisplacement};
}
export async function probeClothGPU({gpu=globalThis.navigator?.gpu,now=()=>performance.now(),signal,grids=[[17,21],[33,41]],steps=12,passes=5,samples=3,xpbd=false,hashed=false}={}){
 if(hashed)xpbd=true;
 const report={backend:'cpu',status:'unavailable',capability:gpuCapability(gpu),scope:hashed?'colored XPBD cape, tethers and hashed point separation':xpbd?'colored XPBD cape, tethers and nonlocal point separation':'colored PBD cape; fixed anchors and back-plane proxy, no self collision',rows:[]};
 if(!report.capability.available)return report;
 if(signal?.aborted)return {...report,status:'cancelled'};
 let device=null;
 try{
  const adapter=await gpu.requestAdapter();if(!adapter)return {...report,status:'no-adapter'};
  if(signal?.aborted)return {...report,status:'cancelled'};
  device=await adapter.requestDevice();if(signal?.aborted)return {...report,status:'cancelled'};
  const U=globalThis.GPUBufferUsage,M=globalThis.GPUMapMode;if(!U||!M)throw Error('WebGPU constants unavailable');
  const module=device.createShaderModule({code:hashed?HASH_CLOTH_WGSL:xpbd?XPBD_CLOTH_WGSL:CLOTH_WGSL});
  if(module.getCompilationInfo){const info=await module.getCompilationInfo();if(info.messages.some(m=>m.type==='error'))throw Error('cloth WGSL compilation failed: '+info.messages.filter(m=>m.type==='error').map(m=>m.message).join('; '));}
  const compile=entryPoint=>device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint}});
  const advance=await compile('advance'),tick=await compile('tick'),constrain=await compile(xpbd?'xpbd':'constrain'),clearance=await compile('clearance'),tether=xpbd?await compile('tether'):null,separate=xpbd?await compile(hashed?'separateHash':'separate'):null;
  const clearHash=hashed?await compile('clearHash'):null,insertHash=hashed?await compile('insertHash'):null;
  for(const [cols,rows] of grids){
   if(signal?.aborted)return {...report,status:'cancelled'};
   const fixture=makeGPUCloth(cols,rows),expected=clothReference(fixture,steps,passes,.6,[0,0,0],xpbd),size=fixture.state.byteLength,buffers=[],groups=Math.ceil(cols*rows/64);
   const alloc=(size,usage)=>{const b=device.createBuffer({size,usage});buffers.push(b);return b;};
   try{
    const state=alloc(size,U.STORAGE|U.COPY_DST|U.COPY_SRC),clock=alloc(4,U.STORAGE|U.COPY_DST),config=alloc(16,U.UNIFORM|U.COPY_DST),read=alloc(size,U.COPY_DST|U.MAP_READ);
    device.queue.writeBuffer(config,0,new Float32Array([.6,0,0,cols]));
    const bind=(p,entries)=>device.createBindGroup({layout:p.getBindGroupLayout(0),entries:entries.map(([binding,buffer])=>({binding,resource:{buffer}}))});
    const ab=bind(advance,[[0,state],[2,clock],[3,config]]),tb=bind(tick,[[2,clock]]),cb=bind(clearance,[[0,state]]);
    const scratch=xpbd?alloc(size,U.STORAGE|U.COPY_SRC):null,tethers=xpbd?alloc(fixture.tethers.byteLength,U.STORAGE|U.COPY_DST):null;
    if(xpbd)device.queue.writeBuffer(tethers,0,fixture.tethers);
    const buckets=hashed?Math.max(64,2**Math.ceil(Math.log2(cols*rows*4))):0;
    const heads=hashed?alloc(buckets*4,U.STORAGE):null,links=hashed?alloc(cols*rows*4,U.STORAGE):null;
    const clearBind=hashed?bind(clearHash,[[7,heads]]):null,insertBind=hashed?bind(insertHash,[[0,state],[3,config],[7,heads],[8,links]]):null;
    const tetherBind=xpbd?bind(tether,[[0,state],[3,config],[6,tethers]]):null,selfBind=xpbd?bind(separate,hashed?[[0,state],[3,config],[5,scratch],[7,heads],[8,links]]:[[0,state],[3,config],[5,scratch]]):null;
    const colorBinds=fixture.colors.map(color=>{
     const data=new ArrayBuffer(color.length*16),v=new DataView(data);
     color.forEach((e,i)=>{const o=i*16;v.setUint32(o,e.a,true);v.setUint32(o+4,e.b,true);v.setFloat32(o+8,e.len,true);v.setFloat32(o+12,e.stiff,true);});
     const buffer=alloc(data.byteLength,U.STORAGE|U.COPY_DST);device.queue.writeBuffer(buffer,0,data);
     const lambda=xpbd?alloc(color.length*4,U.STORAGE|U.COPY_DST):null;
     return {bind:bind(constrain,xpbd?[[0,state],[1,buffer],[4,lambda]]:[[0,state],[1,buffer]]),groups:Math.ceil(color.length/64),lambda};
    });
    const dispatch=async()=>{
     device.queue.writeBuffer(state,0,fixture.state);device.queue.writeBuffer(clock,0,new Uint32Array([0]));
     const encoder=device.createCommandEncoder();
     const pass=(p,b,n)=>{const c=encoder.beginComputePass();c.setPipeline(p);c.setBindGroup(0,b);c.dispatchWorkgroups(n);c.end();};
     for(let s=0;s<steps;s++){
      if(xpbd)for(const color of colorBinds)encoder.clearBuffer(color.lambda);
      pass(advance,ab,groups);pass(tick,tb,1);
      for(let k=0;k<passes;k++){for(const color of colorBinds)pass(constrain,color.bind,color.groups);if(xpbd){pass(tether,tetherBind,groups);if(hashed){pass(clearHash,clearBind,Math.ceil(buckets/64));pass(insertHash,insertBind,groups);}pass(separate,selfBind,groups);encoder.copyBufferToBuffer(scratch,0,state,0,size);}pass(clearance,cb,groups);}
     }
     encoder.copyBufferToBuffer(state,0,read,0,size);device.queue.submit([encoder.finish()]);
     await read.mapAsync(M.READ);try{return new Float32Array(read.getMappedRange()).slice();}finally{read.unmap();}
    };
    let parity=compareGPUResult(await dispatch(),expected,1e-3),cpu=0,gpuTime=0,metrics=null;
    const n=Math.max(1,Math.min(10,Math.floor(samples)||1));
    for(let i=0;i<n;i++){
     if(signal?.aborted)return {...report,status:'cancelled'};
     let start=now();clothReference(fixture,steps,passes,.6,[0,0,0],xpbd,hashed);cpu+=now()-start;
     start=now();const actual=await dispatch();gpuTime+=now()-start;
     const cmp=compareGPUResult(actual,expected,1e-3);if(!cmp.pass)parity=cmp;
     metrics=clothMetrics(fixture,actual);if(!metrics.finite||metrics.anchorError>1e-6||metrics.maxBackPenetration>1e-6)parity={...parity,pass:false};
    }
    report.rows.push({cols,rows,vertices:cols*rows,constraints:fixture.edges.length,colors:fixture.colors.length,steps,passes,xpbd,hashed,dispatches:steps*(2+passes*(fixture.colors.length+(hashed?5:xpbd?3:1))),cpuMs:cpu/n,gpuRoundTripMs:gpuTime/n,metrics,...parity});
   }finally{for(const b of buffers)b.destroy();}
  }
  report.status=report.rows.length&&report.rows.every(r=>r.pass)?'verified':'parity-failed';return report;
 }catch(e){return {...report,status:signal?.aborted?'cancelled':'failed',error:String(e?.message??e)};}
 finally{device?.destroy();}
}

// XPBD uses compliant distance constraints with per-substep multipliers.
// Tethers bound long-range stretch; nonlocal vertex separation is only a
// point proxy, not full vertex-triangle/edge-edge cloth collision.
export const clothCompliance=stiff=>stiff===1?1e-9:stiff>.5?2e-6:2e-5;
export function clothTetherReference(fixture,state){
 for(let i=fixture.cols;i<state.length/8;i++){
  const o=i*8,a=(i%fixture.cols)*8,d=[0,1,2].map(k=>state[o+k]-state[a+k]),len=Math.hypot(...d),limit=fixture.tethers[i]*1.01;
  if(len>limit)for(let k=0;k<3;k++)state[o+k]=state[a+k]+d[k]*limit/len;
 }
}
export function clothSelfReference(fixture,state){
 const out=state.slice(),n=state.length/8,cols=fixture.cols,thickness=Math.min(.015,.25/(cols-1),.4/(fixture.rows-1));
 for(let i=0;i<n;i++){
  const a=i*8;if(!state[a+3])continue;
  const dp=[0,0,0];let hits=0;
  for(let j=0;j<n;j++){
   if(Math.abs(i%cols-j%cols)<=2&&Math.abs(Math.floor(i/cols)-Math.floor(j/cols))<=2)continue;
   const b=j*8,dx=state[a]-state[b],dy=state[a+1]-state[b+1],dz=state[a+2]-state[b+2],d2=dx*dx+dy*dy+dz*dz;
   if(d2>=thickness*thickness)continue;
   const len=Math.sqrt(d2),s=(thickness-len)/(1+state[b+3]);
   if(len>1e-8){dp[0]+=dx/len*s;dp[1]+=dy/len*s;dp[2]+=dz/len*s;}
   else dp[0]+=(i<j?-1:1)*s;
   hits++;
  }
  if(hits)for(let k=0;k<3;k++)out[a+k]+=dp[k]/hits;
 }
 return out;
}
export const XPBD_CLOTH_WGSL=CLOTH_WGSL+`
@group(0) @binding(4) var<storage,read_write> multipliers:array<f32>;
@group(0) @binding(5) var<storage,read_write> scratch:array<Node>;
@group(0) @binding(6) var<storage,read> tethers:array<f32>;
@compute @workgroup_size(64)
fn xpbd(@builtin(global_invocation_id) id:vec3<u32>){
 let i=id.x;
 if(i>=arrayLength(&edges)){return;}
 let e=edges[i];var a=nodes[e.a];var b=nodes[e.b];
 let d=b.p.xyz-a.p.xyz;let len=length(d);let mass=a.p.w+b.p.w;
 if(len<1e-8||mass==0.0){return;}
 let compliance=select(select(2e-5,2e-6,e.stiff>0.5),1e-9,e.stiff==1.0);
 let alpha=compliance*14400.0;
 let dl=(len-e.len-alpha*multipliers[i])/(mass+alpha);
 multipliers[i]+=dl;
 let delta=d*(dl/len);
 a.p=vec4<f32>(a.p.xyz+delta*a.p.w,a.p.w);
 b.p=vec4<f32>(b.p.xyz-delta*b.p.w,b.p.w);
 nodes[e.a]=a;nodes[e.b]=b;
}
@compute @workgroup_size(64)
fn tether(@builtin(global_invocation_id) id:vec3<u32>){
 let i=id.x;let cols=u32(config.pad);
 if(i>=arrayLength(&nodes)||i<cols){return;}
 var a=nodes[i];let anchor=nodes[i%cols].p.xyz;
 let d=a.p.xyz-anchor;let len=length(d);let limit=tethers[i]*1.01;
 if(len>limit){a.p=vec4<f32>(anchor+d*(limit/len),a.p.w);nodes[i]=a;}
}
@compute @workgroup_size(64)
fn separate(@builtin(global_invocation_id) id:vec3<u32>){
 let i=id.x;let count=arrayLength(&nodes);
 if(i>=count){return;}
 let cols=u32(config.pad);let rows=count/cols;
 let thickness=min(0.015,min(0.25/f32(cols-1u),0.4/f32(rows-1u)));
 var a=nodes[i];var dp=vec3<f32>(0.0);var hits=0u;
 if(a.p.w>0.0){
  for(var j=0u;j<count;j++){
   if(abs(i32(i%cols)-i32(j%cols))<=2 && abs(i32(i/cols)-i32(j/cols))<=2){continue;}
   let b=nodes[j];let d=a.p.xyz-b.p.xyz;let d2=dot(d,d);
   if(d2>=thickness*thickness){continue;}
   let len=sqrt(d2);let s=(thickness-len)/(1.0+b.p.w);
   var dir=vec3<f32>(select(1.0,-1.0,i<j),0.0,0.0);
   if(len>1e-8){dir=d/len;}
   dp+=dir*s;hits++;
  }
  if(hits>0u){a.p=vec4<f32>(a.p.xyz+dp/f32(hits),a.p.w);}
 }
 scratch[i]=a;
}
`;

// Hashed nonlocal point collision: one vertex per bucket-chain entry,
// exact cell filtering, sorted CPU candidate traversal for reference parity.
export function clothHashSeparation(fixture,state,bucketOverride){
 const n=state.length/8,cols=fixture.cols,thickness=Math.min(.015,.25/(cols-1),.4/(fixture.rows-1)),cellSize=thickness*2;
 if(n!==cols*fixture.rows||!state.every(Number.isFinite))throw Error('invalid cloth state');
 const buckets=bucketOverride??Math.max(64,2**Math.ceil(Math.log2(n*4)));
 if(!Number.isInteger(buckets)||buckets<1||buckets>16384)throw Error('invalid bucket count');
 const heads=new Uint32Array(buckets),links=new Uint32Array(n),cells=new Int32Array(n*3);
 const hash=(x,y,z)=>((Math.imul(x,73856093)^Math.imul(y,19349663)^Math.imul(z,83492791))>>>0)%buckets;
 for(let i=0;i<n;i++){
  for(let k=0;k<3;k++){const c=Math.floor(state[i*8+k]/cellSize);if(Math.abs(c)>1e6)throw Error('cloth cell out of range');cells[i*3+k]=c;}
  const c=i*3,h=hash(cells[c],cells[c+1],cells[c+2]);links[i]=heads[h];heads[h]=i+1;
 }
 const out=state.slice();let visits=0,checks=0,contacts=0,bruteChecks=0;
 for(let i=0;i<n;i++){
  const a=i*8,c=i*3;if(!state[a+3])continue;
  bruteChecks+=n;
  const candidates=[];
  for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){
   const tx=cells[c]+x,ty=cells[c+1]+y,tz=cells[c+2]+z;
   for(let l=heads[hash(tx,ty,tz)];l;l=links[l-1]){
    visits++;const j=l-1,jc=j*3;
    if(cells[jc]!==tx||cells[jc+1]!==ty||cells[jc+2]!==tz)continue;
    if(Math.abs(i%cols-j%cols)<=2&&Math.abs(Math.floor(i/cols)-Math.floor(j/cols))<=2)continue;
    candidates.push(j);
   }
  }
  candidates.sort((a,b)=>a-b);
  const dp=[0,0,0];let hits=0;
  for(const j of candidates){
   checks++;const b=j*8,dx=state[a]-state[b],dy=state[a+1]-state[b+1],dz=state[a+2]-state[b+2],d2=dx*dx+dy*dy+dz*dz;
   if(d2>=thickness*thickness)continue;
   const len=Math.sqrt(d2),s=(thickness-len)/(1+state[b+3]);
   if(len>1e-8){dp[0]+=dx/len*s;dp[1]+=dy/len*s;dp[2]+=dz/len*s;}else dp[0]+=(i<j?-1:1)*s;
   hits++;contacts++;
  }
  if(hits)for(let k=0;k<3;k++)out[a+k]+=dp[k]/hits;
 }
 return {state:out,visits,checks,contacts,bruteChecks,buckets};
}
export const HASH_CLOTH_WGSL=XPBD_CLOTH_WGSL+`
@group(0) @binding(7) var<storage,read_write> heads:array<atomic<u32>>;
@group(0) @binding(8) var<storage,read_write> links:array<u32>;
fn thickness()->f32 {
 let cols=u32(config.pad);let rows=arrayLength(&nodes)/cols;
 return min(0.015,min(0.25/f32(cols-1u),0.4/f32(rows-1u)));
}
fn cell(p:vec3<f32>)->vec3<i32>{return vec3<i32>(floor(p/(2.0*thickness())));}
fn bucket(c:vec3<i32>)->u32{
 let u=bitcast<vec3<u32>>(c);
 return ((u.x*73856093u)^(u.y*19349663u)^(u.z*83492791u))%arrayLength(&heads);
}
@compute @workgroup_size(64)
fn clearHash(@builtin(global_invocation_id) id:vec3<u32>){
 if(id.x<arrayLength(&heads)){atomicStore(&heads[id.x],0u);}
}
@compute @workgroup_size(64)
fn insertHash(@builtin(global_invocation_id) id:vec3<u32>){
 let i=id.x;if(i>=arrayLength(&nodes)){return;}
 links[i]=atomicExchange(&heads[bucket(cell(nodes[i].p.xyz))],i+1u);
}
@compute @workgroup_size(64)
fn separateHash(@builtin(global_invocation_id) id:vec3<u32>){
 let i=id.x;let count=arrayLength(&nodes);if(i>=count){return;}
 let cols=u32(config.pad);let thick=thickness();
 var a=nodes[i];var dp=vec3<f32>(0.0);var hits=0u;
 if(a.p.w>0.0){
  let c=cell(a.p.xyz);
  for(var x=-1;x<=1;x++){
   for(var y=-1;y<=1;y++){
    for(var z=-1;z<=1;z++){
     let cellKey=c+vec3<i32>(x,y,z);
     var link=atomicLoad(&heads[bucket(cellKey)]);
     while(link!=0u){
      let j=link-1u;link=links[j];
      if(abs(i32(i%cols)-i32(j%cols))<=2 && abs(i32(i/cols)-i32(j/cols))<=2){continue;}
      let b=nodes[j];if(any(cell(b.p.xyz)!=cellKey)){continue;}
      let d=a.p.xyz-b.p.xyz;let d2=dot(d,d);
      if(d2>=thick*thick){continue;}
      let len=sqrt(d2);let s=(thick-len)/(1.0+b.p.w);
      var dir=vec3<f32>(select(1.0,-1.0,i<j),0.0,0.0);
      if(len>1e-8){dir=d/len;}
      dp+=dir*s;hits++;
     }
    }
   }
  }
  if(hits>0u){a.p=vec4<f32>(a.p.xyz+dp/f32(hits),a.p.w);}
 }
 scratch[i]=a;
}
`;

// One invocation owns an entire 16-joint ragdoll. This makes ordered
// constraint projection race-free without synchronization inside a rig.
// Parallelism is across independent ragdolls, not across joints.
const ragLinks=[[0,1],[1,2],[2,3],[1,4],[4,5],[5,6],[1,7],[7,8],[8,9],[0,10],[10,11],[11,12],[0,13],[13,14],[14,15],[4,7],[10,13],[0,4],[0,7],[1,10],[1,13]];
const ragHinges=[[4,5,6,25],[7,8,9,25],[10,11,12,20],[13,14,15,20]];
export function makeGPURagdoll(count=48,selfCollision=false,capsuleCollision=false,propCollision=false){
 if(!Number.isInteger(count)||count<1||count>2048)throw Error('invalid ragdoll count');
 const pose=[[0,.98,0],[0,1.30,0],[0,1.49,0],[0,1.64,0],[-.24,1.31,0],[-.46,1.13,.03],[-.62,.96,.09],[.24,1.31,0],[.46,1.13,.03],[.62,.96,.09],[-.13,.92,0],[-.15,.52,.05],[-.16,.12,.12],[.13,.92,0],[.15,.52,.05],[.16,.12,.12]];
 const state=new Float32Array(count*16*8);
 const length=(i,j)=>Math.hypot(...pose[i].map((v,k)=>v-pose[j][k]));
 const constraints=ragLinks.map(([a,b])=>({a,b,len:Math.fround(length(a,b)),minimum:0}));
 for(const [a,b,c,angle] of ragHinges){
  const l=length(a,b),r=length(b,c);
  constraints.push({a,b:c,len:Math.fround(Math.sqrt(l*l+r*r-2*l*r*Math.cos(angle*Math.PI/180))),minimum:1});
 }
 const radius=i=>i===3?.09:i===0||i===1?.08:.045;
 if(selfCollision){
  const graph=Array.from({length:16},()=>new Set());
  for(const [a,b] of ragLinks){graph[a].add(b);graph[b].add(a);}
  for(let a=0;a<16;a++)for(let b=a+1;b<16;b++){
   if(graph[a].has(b)||[...graph[a]].some(k=>graph[k].has(b)))continue;
   const len=Math.fround(Math.min(radius(a)+radius(b),length(a,b)));
   if(len>1e-6)constraints.push({a,b,len,minimum:2});
  }
 }
 for(let rig=0;rig<count;rig++)for(let i=0;i<16;i++){
  const p=pose[i].map((v,k)=>v+(k===0?(rig%32)*2:k===1?1+(rig%3)*.1:Math.floor(rig/32)*2));
  const v=[1.2+(rig%5)*.1,0,.5],r=radius(i);
  state.set([...p,r,...p.map((x,k)=>x-v[k]*GPU_DT),0],(rig*16+i)*8);
 }
 const capsulePairs=[];
 if(capsuleCollision){
  const segments=ragLinks.slice(0,15).filter(([a,b])=>a>=4&&b>=4||a===0&&b===1||a===1&&b===2);
  for(let i=0;i<segments.length;i++)for(let j=i+1;j<segments.length;j++){
   const [a,b]=segments[i],[c,d]=segments[j];
   if(new Set([a,b,c,d]).size!==4)continue;
   const min=Math.min((a<=1?.085:.042)+(c<=1?.085:.042),gpuClosestSegments(pose[a],pose[b],pose[c],pose[d]).distance);
   if(min>.005)capsulePairs.push({a,b,c,d,len:Math.fround(min)});
  }
 }
 const boxes=propCollision?[{min:[.85,0,-.6],max:[1.05,3,.8]},{min:[-.45,0,.65],max:[.45,.5,.85]}]:[];
 return {count,state,constraints,selfCollision,capsulePairs,boxes};
}
export const RAGDOLL_GPU_WGSL=`${TERRAIN_MATH_WGSL}

struct Joint { p:vec4<f32>, prior:vec4<f32> }
struct Constraint { a:u32,b:u32,len:f32,minimum:u32 }
@group(0) @binding(0) var<storage,read_write> joints:array<Joint>;
@group(0) @binding(1) var<storage,read> constraints:array<Constraint>;
fn height(x:f32,z:f32)->f32 {
 return missionHeight(x,z);
}
@compute @workgroup_size(64)
fn advance(@builtin(global_invocation_id) id:vec3<u32>){
 let base=id.x*16u;
 if(base>=arrayLength(&joints)){return;}
 var p:array<vec3<f32>,16>;
 var old:array<vec3<f32>,16>;
 var radius:array<f32,16>;
 var touching:array<bool,16>;
 for(var i=0u;i<16u;i++){
  let j=joints[base+i];
  p[i]=j.p.xyz+(j.p.xyz-j.prior.xyz)*0.985+vec3<f32>(0.0,-9.81/14400.0,0.0);
  old[i]=j.p.xyz;radius[i]=j.p.w;touching[i]=false;
 }
 for(var iteration=0u;iteration<10u;iteration++){
  for(var k=0u;k<arrayLength(&constraints);k++){
   let e=constraints[k];let d=p[e.b]-p[e.a];let len=length(d);
   if(e.minimum>0u && len>=e.len){continue;}
   if(len<1e-8){
    if(e.minimum>0u){p[e.a].x-=e.len*0.5;p[e.b].x+=e.len*0.5;}
    continue;
   }
   let delta=d*((len-e.len)/(2.0*len));
   p[e.a]+=delta;p[e.b]-=delta;
  }
  for(var i=0u;i<16u;i++){
   let floorY=height(p[i].x,p[i].z)+radius[i];
   if(p[i].y<floorY){p[i].y=floorY;touching[i]=true;}
  }
 }
 for(var i=0u;i<16u;i++){
  if(touching[i]){old[i].y=p[i].y;old[i].x+=(p[i].x-old[i].x)*0.42;old[i].z+=(p[i].z-old[i].z)*0.42;}
  joints[base+i]=Joint(vec4<f32>(p[i],radius[i]),vec4<f32>(old[i],0.0));
 }
}
`;
export function ragdollGPUReference(fixture,steps=120){
 if(!Number.isInteger(steps)||steps<1||steps>240)throw Error('invalid ragdoll steps');
 const out=fixture.state.slice(),f=Math.fround;
 for(let step=0;step<steps;step++)for(let rig=0;rig<fixture.count;rig++){
  const base=rig*128,p=[],old=[],touching=new Uint8Array(16),propSigns=Array.from({length:16},()=>[0,0,0]),origin=ragOrigin(rig);
  for(let i=0;i<16;i++){
   const o=base+i*8,v=Array.from(out.subarray(o,o+3));
   old.push(v);p.push(v.map((x,k)=>ta(ta(x,tm(ts(x,out[o+4+k]),.985)),k===1?td(-9.81,14400):0)));
  }
  for(let pass=0;pass<10;pass++){
   for(const e of fixture.constraints){
    const a=p[e.a],b=p[e.b],d=b.map((x,k)=>ts(x,a[k])),len=tf(Math.sqrt(ta(ta(tm(d[0],d[0]),tm(d[1],d[1])),tm(d[2],d[2]))));
    if(e.minimum&&len>=e.len)continue;
    if(len<1e-8){if(e.minimum){a[0]=f(a[0]-e.len*.5);b[0]=f(b[0]+e.len*.5);}continue;}
    for(let k=0;k<3;k++){const delta=tm(d[k],td(ts(len,e.len),tm(2,len)));a[k]=ta(a[k],delta);b[k]=ts(b[k],delta);}
   }
   for(const e of fixture.capsulePairs??[])gpuCapsuleProject(p[e.a],p[e.b],p[e.c],p[e.d],e.len);
   for(let i=0;i<16;i++)for(const box of fixture.boxes??[]){const h=gpuPropProject(p[i],out[base+i*8+3],box,origin,true);if(h)propSigns[i][h.axis]=h.sign;}
   for(let i=0;i<16;i++){const v=p[i],floor=ta(gpuTerrainHeight(v[0],v[2]),out[base+i*8+3]);if(v[1]<floor){v[1]=f(floor);touching[i]=1;}}
  }
  for(let i=0;i<16;i++){
   const o=base+i*8;
   if(touching[i]){old[i][1]=p[i][1];for(const k of [0,2])old[i][k]=ta(old[i][k],tm(ts(p[i][k],old[i][k]),.42));}
   for(let k=0;k<3;k++)if((p[i][k]-old[i][k])*propSigns[i][k]<0)old[i][k]=p[i][k];
   out.set(p[i],o);out.set(old[i],o+4);
  }
 }
 return out;
}
export function ragdollGPUMetrics(fixture,state){
 let maxLengthError=0,maxSpanViolation=0,maxGroundPenetration=0,maxSelfOverlap=0,selfOverlaps=0,maxCapsuleOverlap=0,maxPropOverlap=0,grounded=0;
 for(let rig=0;rig<fixture.count;rig++){
  const base=rig*128;
  for(const e of fixture.constraints){
   const a=base+e.a*8,b=base+e.b*8,d=Math.hypot(...[0,1,2].map(k=>state[a+k]-state[b+k]));
   if(e.minimum===2){maxSelfOverlap=Math.max(maxSelfOverlap,e.len-d);if(e.len-d>1e-5)selfOverlaps++;}
   else if(e.minimum===1)maxSpanViolation=Math.max(maxSpanViolation,e.len-d);
   else maxLengthError=Math.max(maxLengthError,Math.abs(e.len-d));
  }
  for(const e of fixture.capsulePairs??[]){const p=i=>Array.from(state.subarray(base+i*8,base+i*8+3));maxCapsuleOverlap=Math.max(maxCapsuleOverlap,e.len-gpuClosestSegments(p(e.a),p(e.b),p(e.c),p(e.d)).distance);}
  for(let i=0;i<16;i++){
   const o=base+i*8,d=gpuTerrainHeight(state[o],state[o+2])+state[o+3]-state[o+1];
   maxGroundPenetration=Math.max(maxGroundPenetration,d);if(d>=-1e-4)grounded++;
   for(const box of fixture.boxes??[]){const h=gpuPropDepth(Array.from(state.subarray(o,o+3)),state[o+3],box,ragOrigin(rig));if(h)maxPropOverlap=Math.max(maxPropOverlap,h.depth);}
  }
 }
 return {finite:state.every(Number.isFinite),maxLengthError,maxSpanViolation,maxGroundPenetration,maxSelfOverlap,selfOverlaps,maxCapsuleOverlap,maxPropOverlap,grounded};
}
export async function probeRagdollGPU({gpu=globalThis.navigator?.gpu,now=()=>performance.now(),signal,counts=[1,48,256],steps=120,samples=2,selfCollision=false,capsuleCollision=false,propCollision=false}={}){
 if(propCollision){capsuleCollision=true;selfCollision=true;}
 const report={backend:'cpu',status:'unavailable',capability:gpuCapability(gpu),scope:'independent 16-joint rigs; distance constraints, minimum hinge spans and heightfield'+(selfCollision?', nonlocal joint spheres':'')+(capsuleCollision?', segment capsules':'')+(propCollision?', static expanded AABB proxies':'')+'; no inter-rig collisions',rows:[]};
 if(!report.capability.available)return report;
 if(signal?.aborted)return {...report,status:'cancelled'};
 let device=null;
 try{
  const adapter=await gpu.requestAdapter();if(!adapter)return {...report,status:'no-adapter'};
  if(signal?.aborted)return {...report,status:'cancelled'};
  device=await adapter.requestDevice();if(signal?.aborted)return {...report,status:'cancelled'};
  const U=globalThis.GPUBufferUsage,M=globalThis.GPUMapMode;if(!U||!M)throw Error('WebGPU constants unavailable');
  const module=device.createShaderModule({code:propCollision?RAGDOLL_PROP_WGSL:capsuleCollision?RAGDOLL_CAPSULE_WGSL:RAGDOLL_GPU_WGSL});
  if(module.getCompilationInfo){const info=await module.getCompilationInfo();if(info.messages.some(m=>m.type==='error'))throw Error('ragdoll WGSL compilation failed: '+info.messages.filter(m=>m.type==='error').map(m=>m.message).join('; '));}
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'advance'}});
  for(const count of counts){
   if(signal?.aborted)return {...report,status:'cancelled'};
   const fixture=makeGPURagdoll(count,selfCollision,capsuleCollision,propCollision),expected=ragdollGPUReference(fixture,steps),size=fixture.state.byteLength,buffers=[];
   if(size>device.limits.maxStorageBufferBindingSize||Math.ceil(count/64)>device.limits.maxComputeWorkgroupsPerDimension)throw Error('device limits exceeded');
   const alloc=(size,usage)=>{const b=device.createBuffer({size,usage});buffers.push(b);return b;};
   try{
    const state=alloc(size,U.STORAGE|U.COPY_DST|U.COPY_SRC),data=new ArrayBuffer(fixture.constraints.length*16),v=new DataView(data);
    fixture.constraints.forEach((e,i)=>{const o=i*16;v.setUint32(o,e.a,true);v.setUint32(o+4,e.b,true);v.setFloat32(o+8,e.len,true);v.setUint32(o+12,e.minimum,true);});
    const constraints=alloc(data.byteLength,U.STORAGE|U.COPY_DST),read=alloc(size,U.COPY_DST|U.MAP_READ);
    device.queue.writeBuffer(constraints,0,data);
    const bindings=[state,constraints];
    if(capsuleCollision){const data=new ArrayBuffer(fixture.capsulePairs.length*32),v=new DataView(data);fixture.capsulePairs.forEach((e,i)=>{const o=i*32;[e.a,e.b,e.c,e.d].forEach((x,k)=>v.setUint32(o+k*4,x,true));v.setFloat32(o+16,e.len,true);});const buffer=alloc(data.byteLength,U.STORAGE|U.COPY_DST);device.queue.writeBuffer(buffer,0,data);bindings.push(buffer);}
    if(propCollision){const data=new Float32Array(fixture.boxes.length*8);fixture.boxes.forEach((box,i)=>data.set([...box.min,0,...box.max,0],i*8));const buffer=alloc(data.byteLength,U.STORAGE|U.COPY_DST);device.queue.writeBuffer(buffer,0,data);bindings.push(buffer);}
    const bind=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:bindings.map((buffer,binding)=>({binding,resource:{buffer}}))});
    const dispatch=async()=>{
     device.queue.writeBuffer(state,0,fixture.state);const encoder=device.createCommandEncoder();
     for(let i=0;i<steps;i++){const p=encoder.beginComputePass();p.setPipeline(pipeline);p.setBindGroup(0,bind);p.dispatchWorkgroups(Math.ceil(count/64));p.end();}
     encoder.copyBufferToBuffer(state,0,read,0,size);device.queue.submit([encoder.finish()]);
     await read.mapAsync(M.READ);try{return new Float32Array(read.getMappedRange()).slice();}finally{read.unmap();}
    };
    let parity=compareGPUResult(await dispatch(),expected,.025),cpu=0,gpuTime=0,metrics=null;
    const n=Math.max(1,Math.min(5,Math.floor(samples)||1));
    for(let i=0;i<n;i++){
     if(signal?.aborted)return {...report,status:'cancelled'};
     let start=now();ragdollGPUReference(fixture,steps);cpu+=now()-start;
     start=now();const actual=await dispatch();gpuTime+=now()-start;
     const cmp=compareGPUResult(actual,expected,.025);if(!cmp.pass)parity=cmp;
     metrics=ragdollGPUMetrics(fixture,actual);
     if(!metrics.finite||metrics.maxGroundPenetration>1e-5||metrics.maxLengthError>.08||metrics.maxSpanViolation>.04||metrics.maxSelfOverlap>.02||metrics.maxCapsuleOverlap>.02||metrics.maxPropOverlap>.001)parity={...parity,pass:false};
    }
    report.rows.push({count,joints:count*16,constraints:count*fixture.constraints.length,selfPairs:fixture.constraints.filter(e=>e.minimum===2).length,capsulePairs:fixture.capsulePairs.length,props:fixture.boxes.length,steps,dispatches:steps,cpuMs:cpu/n,gpuRoundTripMs:gpuTime/n,metrics,...parity});
   }finally{for(const b of buffers)b.destroy();}
  }
  report.status=report.rows.length&&report.rows.every(r=>r.pass)?'verified':'parity-failed';return report;
 }catch(e){return {...report,status:signal?.aborted?'cancelled':'failed',error:String(e?.message??e)};}
 finally{device?.destroy();}
}

// Finite-segment closest points, including degenerate and parallel segments.
export function gpuClosestSegments(a,b,c,d){
 const u=b.map((v,k)=>v-a[k]),v=d.map((x,k)=>x-c[k]),w=a.map((x,k)=>x-c[k]);
 const A=dot3(u,u),B=dot3(u,v),C=dot3(v,v),D=dot3(u,w),E=dot3(v,w),clamp=x=>Math.max(0,Math.min(1,x));
 let s=0,t=0;
 if(A<1e-12&&C<1e-12){}
 else if(A<1e-12)t=clamp(E/C);
 else if(C<1e-12)s=clamp(-D/A);
 else{
  const den=A*C-B*B;s=den>1e-12?clamp((B*E-C*D)/den):0;t=(B*s+E)/C;
  if(t<0){t=0;s=clamp(-D/A);}else if(t>1){t=1;s=clamp((B-D)/A);}
 }
 const p=a.map((x,k)=>x+s*u[k]),q=c.map((x,k)=>x+t*v[k]);
 return {s,t,p,q,distance:Math.hypot(...q.map((x,k)=>x-p[k]))};
}
export function gpuCapsuleProject(a,b,c,d,minimum){
 const h=gpuClosestSegments(a,b,c,d),depth=minimum-h.distance;
 if(depth<=0)return 0;
 let n=h.q.map((x,k)=>x-h.p[k]);
 if(h.distance<1e-8){
  const u=b.map((x,k)=>x-a[k]),v=d.map((x,k)=>x-c[k]);n=cross3(u,v);
  if(Math.hypot(...n)<1e-8)n=cross3(u,Math.abs(u[0])<Math.abs(u[1])?[1,0,0]:[0,1,0]);
 }
 const len=Math.hypot(...n);n=len>1e-8?n.map(x=>x/len):[0,0,1];
 const weights=[1-h.s,h.s,1-h.t,h.t],den=weights.reduce((s,x)=>s+x*x,0);
 [a,b,c,d].forEach((p,i)=>{for(let k=0;k<3;k++)p[k]=Math.fround(p[k]+(i<2?-1:1)*n[k]*depth*weights[i]/den);});
 return depth;
}
export const RAGDOLL_CAPSULE_WGSL=RAGDOLL_GPU_WGSL.replace('@compute @workgroup_size(64)',`
struct CapsulePair { ids:vec4<u32>, limits:vec4<f32> }
@group(0) @binding(2) var<storage,read> capsules:array<CapsulePair>;
fn closest(a:vec3<f32>,b:vec3<f32>,c:vec3<f32>,d:vec3<f32>)->vec2<f32>{
 let u=b-a;let v=d-c;let w=a-c;
 let aa=dot(u,u);let bb=dot(u,v);let cc=dot(v,v);let dd=dot(u,w);let ee=dot(v,w);
 var s=0.0;var t=0.0;
 if(aa<1e-12 && cc<1e-12){}
 else if(aa<1e-12){t=clamp(ee/cc,0.0,1.0);}
 else if(cc<1e-12){s=clamp(-dd/aa,0.0,1.0);}
 else{
  let den=aa*cc-bb*bb;
  if(den>1e-12){s=clamp((bb*ee-cc*dd)/den,0.0,1.0);}
  t=(bb*s+ee)/cc;
  if(t<0.0){t=0.0;s=clamp(-dd/aa,0.0,1.0);}
  else if(t>1.0){t=1.0;s=clamp((bb-dd)/aa,0.0,1.0);}
 }
 return vec2<f32>(s,t);
}
@compute @workgroup_size(64)`).replace('  for(var i=0u;i<16u;i++){\n   let floorY=',`
  for(var k=0u;k<arrayLength(&capsules);k++){
   let e=capsules[k];let a=e.ids.x;let b=e.ids.y;let c=e.ids.z;let d=e.ids.w;
   let u=p[b]-p[a];let v=p[d]-p[c];let st=closest(p[a],p[b],p[c],p[d]);
   var n=p[c]+v*st.y-p[a]-u*st.x;
   let dist=length(n);let depth=e.limits.x-dist;
   if(depth<=0.0){continue;}
   if(dist<1e-8){
    n=cross(u,v);
    if(length(n)<1e-8){n=cross(u,select(vec3<f32>(0.0,1.0,0.0),vec3<f32>(1.0,0.0,0.0),abs(u.x)<abs(u.y)));}
   }
   let nl=length(n);
   if(nl>1e-8){n/=nl;}else{n=vec3<f32>(0.0,0.0,1.0);}
   let weights=vec4<f32>(1.0-st.x,st.x,1.0-st.y,st.y);
   let delta=n*depth/dot(weights,weights);
   p[a]-=delta*weights.x;p[b]-=delta*weights.y;p[c]+=delta*weights.z;p[d]+=delta*weights.w;
  }
  for(var i=0u;i<16u;i++){
   let floorY=`);

export function gpuPropDepth(p,r,box,origin=[0,0,0]){
 const lo=box.min.map((v,k)=>Math.fround(Math.fround(Math.fround(v)+origin[k])-r)),hi=box.max.map((v,k)=>Math.fround(Math.fround(Math.fround(v)+origin[k])+r));
 let depth=Infinity,axis=0,sign=-1;
 for(let k=0;k<3;k++){
  if(p[k]<=lo[k]||p[k]>=hi[k])return null;
  const a=p[k]-lo[k],b=hi[k]-p[k];
  if(a<depth){depth=a;axis=k;sign=-1;}
  if(b<depth){depth=b;axis=k;sign=1;}
 }
 return {depth,axis,sign,value:sign<0?lo[axis]:hi[axis]};
}
export function gpuPropProject(p,r,box,origin=[0,0,0],respectTerrain=false){
 let hit=gpuPropDepth(p,r,box,origin);
 if(hit&&respectTerrain&&hit.axis===1&&hit.sign===-1&&hit.value<gpuTerrainHeight(p[0],p[2])+r){
  const lo=box.min.map((v,k)=>Math.fround(Math.fround(Math.fround(v)+origin[k])-r)),hi=box.max.map((v,k)=>Math.fround(Math.fround(Math.fround(v)+origin[k])+r));
  hit=null;
  for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){
   if(axis===1&&sign===-1)continue;
   const value=sign<0?lo[axis]:hi[axis],depth=Math.abs(p[axis]-value);
   if(!hit||depth<hit.depth)hit={axis,sign,value,depth};
  }
 }
 if(hit)p[hit.axis]=hit.value;
 return hit;
}
const ragOrigin=rig=>[(rig%32)*2,0,Math.floor(rig/32)*2];
export const RAGDOLL_PROP_WGSL=RAGDOLL_CAPSULE_WGSL
 .replace('fn closest(', `struct PropBox { lo:vec4<f32>, hi:vec4<f32> }
@group(0) @binding(3) var<storage,read> props:array<PropBox>;
fn closest(`)
 .replace('var touching:array<bool,16>;', 'var touching:array<bool,16>;\n var propSigns:array<vec3<f32>,16>;\n let origin=vec3<f32>(f32(id.x%32u)*2.0,0.0,f32(id.x/32u)*2.0);')
 .replace('touching[i]=false;', 'touching[i]=false;propSigns[i]=vec3<f32>(0.0);')
 .replace('   let floorY=height(p[i].x,p[i].z)+radius[i];',`
   for(var k=0u;k<arrayLength(&props);k++){
    let lo=props[k].lo.xyz+origin-vec3<f32>(radius[i]);
    let hi=props[k].hi.xyz+origin+vec3<f32>(radius[i]);
    if(any(p[i]<=lo)||any(p[i]>=hi)){continue;}
    var axis=0u;var sign=-1.0;var depth=1e30;
    for(var j=0u;j<3u;j++){
     let low=p[i][j]-lo[j];let high=hi[j]-p[i][j];
     if(low<depth && !(j==1u && lo.y<height(p[i].x,p[i].z)+radius[i])){depth=low;axis=j;sign=-1.0;}
     if(high<depth){depth=high;axis=j;sign=1.0;}
    }
    p[i][axis]=select(lo[axis],hi[axis],sign>0.0);
    propSigns[i][axis]=sign;
   }
   let floorY=height(p[i].x,p[i].z)+radius[i];`)
 .replace('  joints[base+i]=Joint',`
  for(var k=0u;k<3u;k++){if((p[i][k]-old[i][k])*propSigns[i][k]<0.0){old[i][k]=p[i][k];}}
  joints[base+i]=Joint`);

// Volumetric PBD diagnostic. Six consistently oriented tetrahedra partition
// a cube. Each invocation owns all eight nodes of one independent body.
// No inter-body collision, fracture, plasticity or mesh skinning.
export const SOFT_TETS=[[0,1,3,7],[0,3,2,7],[0,2,6,7],[0,6,4,7],[0,4,5,7],[0,5,1,7]];
const softSub=(a,b)=>a.map((x,k)=>x-b[k]);
export function signedTetVolume(a,b,c,d){return dot3(softSub(b,a),cross3(softSub(c,a),softSub(d,a)))/6;}
export function projectTetVolume(p,ids,rest,stiffness=.8){
 const [a,b,c,d]=ids.map(i=>p[i]),u=softSub(b,a),v=softSub(c,a),w=softSub(d,a);
 const g1=cross3(v,w).map(x=>x/6),g2=cross3(w,u).map(x=>x/6),g3=cross3(u,v).map(x=>x/6),g0=g1.map((x,k)=>-x-g2[k]-g3[k]),grad=[g0,g1,g2,g3];
 const den=grad.reduce((s,v)=>s+dot3(v,v),0);
 if(den<1e-12)return false;
 const scale=-(dot3(u,cross3(v,w))/6-rest)*stiffness/den;
 for(let i=0;i<4;i++)for(let k=0;k<3;k++)p[ids[i]][k]=Math.fround(p[ids[i]][k]+grad[i][k]*scale);
 return true;
}
export function makeGPUSoftBody(count=48,compression=.65,impact=false){
 if(!Number.isInteger(count)||count<1||count>2048||!Number.isFinite(compression)||compression<=0||compression>1)throw Error('invalid soft body fixture');
 const rest=Array.from({length:8},(_,i)=>[(i&1)*.6,((i>>1)&1)*.6,((i>>2)&1)*.6]);
 const seen=new Set(),edges=[];
 for(const ids of SOFT_TETS)for(let i=0;i<4;i++)for(let j=i+1;j<4;j++){
  const a=Math.min(ids[i],ids[j]),b=Math.max(ids[i],ids[j]),key=a*8+b;
  if(!seen.has(key)){seen.add(key);edges.push({a,b,len:Math.fround(Math.hypot(...softSub(rest[a],rest[b])))});}
 }
 const tets=SOFT_TETS.map(ids=>({ids,volume:Math.fround(signedTetVolume(...ids.map(i=>rest[i])))}));
 const state=new Float32Array(count*8*8);
 for(let i=0;i<count;i++)for(let j=0;j<8;j++){
  const p=[rest[j][0]+(i%32)*2,1+rest[j][1]*compression,rest[j][2]+Math.floor(i/32)*2];
  state.set([...p,.025,...p,0],(i*8+j)*8);
 }
 if(impact)for(let i=0;i<count;i++)for(let j=0;j<8;j++){const o=(i*8+j)*8;state[o+4]-=2.5*GPU_DT;}
 const collider=impact?{center:[1.12,1.15,.30],radius:.40}:null;
 return {count,state,edges,tets,collider,restVolume:tets.reduce((s,t)=>s+t.volume,0)};
}
export function softBodyGPUReference(fixture,steps=120,volume=true){
 if(!Number.isInteger(steps)||steps<1||steps>240)throw Error('invalid soft body steps');
 const out=fixture.state.slice(),f=Math.fround;
 for(let step=0;step<steps;step++)for(let body=0;body<fixture.count;body++){
  const base=body*64,p=[],old=[],touch=new Uint8Array(8),normals=Array(8).fill(null),center=fixture.collider?.center.map((x,k)=>Math.fround(x+(k===0?(body%32)*2:k===2?Math.floor(body/32)*2:0)));
  for(let i=0;i<8;i++){
   const o=base+i*8,v=Array.from(out.subarray(o,o+3));old.push(v);
   p.push(v.map((x,k)=>f(x+(x-out[o+4+k])*.98+(k===1?-9.81/14400:0))));
  }
  for(let pass=0;pass<8;pass++){
   for(const e of fixture.edges){
    const a=p[e.a],b=p[e.b],d=softSub(b,a),len=Math.hypot(...d);
    if(len<1e-8)continue;
    const s=(len-e.len)*.35/len;
    for(let k=0;k<3;k++){a[k]=f(a[k]+d[k]*s);b[k]=f(b[k]-d[k]*s);}
   }
   if(volume)for(const e of fixture.tets)projectTetVolume(p,e.ids,e.volume);
   if(center)for(let i=0;i<8;i++){const n=projectSoftSphere(p[i],center,fixture.collider.radius+out[base+i*8+3]);if(n)normals[i]=n;}
   for(let i=0;i<8;i++){const v=p[i],floor=gpuTerrainHeight(v[0],v[2])+out[base+i*8+3];if(v[1]<floor){v[1]=f(floor);touch[i]=1;}}
  }
  for(let i=0;i<8;i++){
   const o=base+i*8;
   if(touch[i]){old[i][1]=p[i][1];for(const k of [0,2])old[i][k]+=(p[i][k]-old[i][k])*.35;}
   if(normals[i]){const n=normals[i],v=softSub(p[i],old[i]),vn=dot3(v,n);if(vn<0)for(let k=0;k<3;k++)old[i][k]+=n[k]*vn;}
   out.set(p[i],o);out.set(old[i],o+4);
  }
 }
 return out;
}
export function softBodyGPUMetrics(fixture,state){
 let maxVolumeError=0,maxTetError=0,inverted=0,maxEdgeError=0,maxGroundPenetration=0,maxSphereOverlap=0,grounded=0;
 for(let i=0;i<fixture.count;i++){
  const p=j=>Array.from(state.subarray((i*8+j)*8,(i*8+j)*8+3));let volume=0;
  for(const t of fixture.tets){const v=signedTetVolume(...t.ids.map(p));volume+=v;if(v<=0)inverted++;maxTetError=Math.max(maxTetError,Math.abs(v/t.volume-1));}
  maxVolumeError=Math.max(maxVolumeError,Math.abs(volume/fixture.restVolume-1));
  for(const e of fixture.edges)maxEdgeError=Math.max(maxEdgeError,Math.abs(Math.hypot(...softSub(p(e.a),p(e.b)))-e.len));
  for(let j=0;j<8;j++){const v=p(j),d=gpuTerrainHeight(v[0],v[2])+state[(i*8+j)*8+3]-v[1];maxGroundPenetration=Math.max(maxGroundPenetration,d);if(d>=-1e-4)grounded++;if(fixture.collider){const c=fixture.collider.center.map((x,k)=>x+(k===0?(i%32)*2:k===2?Math.floor(i/32)*2:0));maxSphereOverlap=Math.max(maxSphereOverlap,fixture.collider.radius+state[(i*8+j)*8+3]-Math.hypot(...softSub(v,c)));}}
 }
 return {finite:state.every(Number.isFinite),maxVolumeError,maxTetError,inverted,maxEdgeError,maxGroundPenetration,maxSphereOverlap,grounded};
}
export const SOFTBODY_GPU_WGSL=`${TERRAIN_MATH_WGSL}

struct Node { p:vec4<f32>, prior:vec4<f32> }
struct Edge { a:u32,b:u32,len:f32,pad:f32 }
struct Tet { ids:vec4<u32>, rest:vec4<f32> }
@group(0) @binding(0) var<storage,read_write> nodes:array<Node>;
@group(0) @binding(1) var<storage,read> edges:array<Edge>;
@group(0) @binding(2) var<storage,read> tets:array<Tet>;
fn height(x:f32,z:f32)->f32{return missionHeight(x,z);}
@compute @workgroup_size(64)
fn advance(@builtin(global_invocation_id) id:vec3<u32>){
 let base=id.x*8u;if(base>=arrayLength(&nodes)){return;}
 var p:array<vec3<f32>,8>;var old:array<vec3<f32>,8>;var radius:array<f32,8>;var touch:array<bool,8>;
 for(var i=0u;i<8u;i++){
  let j=nodes[base+i];old[i]=j.p.xyz;radius[i]=j.p.w;touch[i]=false;
  p[i]=j.p.xyz+(j.p.xyz-j.prior.xyz)*0.98+vec3<f32>(0.0,-9.81/14400.0,0.0);
 }
 for(var iteration=0u;iteration<8u;iteration++){
  for(var i=0u;i<arrayLength(&edges);i++){
   let e=edges[i];let d=p[e.b]-p[e.a];let len=length(d);
   if(len>1e-8){let delta=d*((len-e.len)*0.35/len);p[e.a]+=delta;p[e.b]-=delta;}
  }
  for(var i=0u;i<arrayLength(&tets);i++){
   let e=tets[i];let a=e.ids.x;let b=e.ids.y;let c=e.ids.z;let d=e.ids.w;
   let u=p[b]-p[a];let v=p[c]-p[a];let w=p[d]-p[a];
   let g1=cross(v,w)/6.0;let g2=cross(w,u)/6.0;let g3=cross(u,v)/6.0;let g0=-g1-g2-g3;
   let den=dot(g0,g0)+dot(g1,g1)+dot(g2,g2)+dot(g3,g3);
   if(den>1e-12){
    let scale=-(dot(u,cross(v,w))/6.0-e.rest.x)*0.8/den;
    p[a]+=g0*scale;p[b]+=g1*scale;p[c]+=g2*scale;p[d]+=g3*scale;
   }
  }
  for(var i=0u;i<8u;i++){
   let floorY=height(p[i].x,p[i].z)+radius[i];
   if(p[i].y<floorY){p[i].y=floorY;touch[i]=true;}
  }
 }
 for(var i=0u;i<8u;i++){
  if(touch[i]){old[i].y=p[i].y;old[i].x+=(p[i].x-old[i].x)*0.35;old[i].z+=(p[i].z-old[i].z)*0.35;}
  nodes[base+i]=Node(vec4<f32>(p[i],radius[i]),vec4<f32>(old[i],0.0));
 }
}
`;
export async function probeSoftBodyGPU({gpu=globalThis.navigator?.gpu,now=()=>performance.now(),signal,counts=[1,48,256],steps=120,samples=2,impact=false}={}){
 const report={backend:'cpu',status:'unavailable',capability:gpuCapability(gpu),scope:'independent tetrahedral PBD cubes, volume and edge projection, heightfield'+(impact?', static rigid sphere contacts':'')+'; no two-way coupling or skinning',rows:[]};
 if(!report.capability.available)return report;
 if(signal?.aborted)return {...report,status:'cancelled'};
 let device=null;
 try{
  const adapter=await gpu.requestAdapter();if(!adapter)return {...report,status:'no-adapter'};
  if(signal?.aborted)return {...report,status:'cancelled'};
  device=await adapter.requestDevice();if(signal?.aborted)return {...report,status:'cancelled'};
  const U=globalThis.GPUBufferUsage,M=globalThis.GPUMapMode;if(!U||!M)throw Error('WebGPU constants unavailable');
  const module=device.createShaderModule({code:impact?SOFTBODY_IMPACT_WGSL:SOFTBODY_GPU_WGSL});
  if(module.getCompilationInfo){const info=await module.getCompilationInfo();if(info.messages.some(m=>m.type==='error'))throw Error(info.messages.filter(m=>m.type==='error').map(m=>m.message).join('; '));}
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'advance'}});
  for(const count of counts){
   if(signal?.aborted)return {...report,status:'cancelled'};
   const f=makeGPUSoftBody(count,.65,impact),expected=softBodyGPUReference(f,steps),size=f.state.byteLength,buffers=[];
   if(size>device.limits.maxStorageBufferBindingSize||Math.ceil(count/64)>device.limits.maxComputeWorkgroupsPerDimension)throw Error('device limits exceeded');
   const alloc=(size,usage)=>{const b=device.createBuffer({size,usage});buffers.push(b);return b;};
   try{
    const state=alloc(size,U.STORAGE|U.COPY_DST|U.COPY_SRC),read=alloc(size,U.COPY_DST|U.MAP_READ);
    const ed=new ArrayBuffer(f.edges.length*16),ev=new DataView(ed);
    f.edges.forEach((e,i)=>{ev.setUint32(i*16,e.a,true);ev.setUint32(i*16+4,e.b,true);ev.setFloat32(i*16+8,e.len,true);});
    const td=new ArrayBuffer(f.tets.length*32),tv=new DataView(td);
    f.tets.forEach((t,i)=>{t.ids.forEach((j,k)=>tv.setUint32(i*32+k*4,j,true));tv.setFloat32(i*32+16,t.volume,true);});
    const edges=alloc(ed.byteLength,U.STORAGE|U.COPY_DST),tets=alloc(td.byteLength,U.STORAGE|U.COPY_DST);
    device.queue.writeBuffer(edges,0,ed);device.queue.writeBuffer(tets,0,td);
    const bindings=[state,edges,tets];if(impact){const sphere=alloc(16,U.UNIFORM|U.COPY_DST);device.queue.writeBuffer(sphere,0,new Float32Array([...f.collider.center,f.collider.radius]));bindings.push(sphere);}
    const bind=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:bindings.map((buffer,binding)=>({binding,resource:{buffer}}))});
    const dispatch=async()=>{
     device.queue.writeBuffer(state,0,f.state);const encoder=device.createCommandEncoder();
     for(let i=0;i<steps;i++){const p=encoder.beginComputePass();p.setPipeline(pipeline);p.setBindGroup(0,bind);p.dispatchWorkgroups(Math.ceil(count/64));p.end();}
     encoder.copyBufferToBuffer(state,0,read,0,size);device.queue.submit([encoder.finish()]);
     await read.mapAsync(M.READ);try{return new Float32Array(read.getMappedRange()).slice();}finally{read.unmap();}
    };
    let cpu=0,gpuTime=0,metrics=null,parity={pass:true,maxError:0};
    const n=Math.max(1,Math.min(5,Math.floor(samples)||1));
    for(let i=0;i<n;i++){
     if(signal?.aborted)return {...report,status:'cancelled'};
     let start=now();softBodyGPUReference(f,steps);cpu+=now()-start;
     start=now();const actual=await dispatch();gpuTime+=now()-start;
     const cmp=compareGPUResult(actual,expected,.025);parity={pass:parity.pass&&cmp.pass,maxError:Math.max(parity.maxError,cmp.maxError)};
     metrics=softBodyGPUMetrics(f,actual);
     if(!metrics.finite||metrics.inverted||metrics.maxVolumeError>.05||metrics.maxTetError>.1||metrics.maxGroundPenetration>1e-5||metrics.maxSphereOverlap>.001)parity.pass=false;
    }
    report.rows.push({count,nodes:count*8,tetrahedra:count*6,edges:count*f.edges.length,impact,steps,cpuMs:cpu/n,gpuRoundTripMs:gpuTime/n,metrics,...parity});
   }finally{for(const b of buffers)b.destroy();}
  }
  report.status=report.rows.length&&report.rows.every(r=>r.pass)?'verified':'parity-failed';return report;
 }catch(e){return {...report,status:signal?.aborted?'cancelled':'failed',error:String(e?.message??e)};}
 finally{device?.destroy();}
}

export function projectSoftSphere(p,center,radius){
 const delta=softSub(p,center),len=Math.hypot(...delta);
 if(len>=radius)return null;
 const n=len>1e-8?delta.map(x=>x/len):[1,0,0];
 for(let k=0;k<3;k++)p[k]=Math.fround(center[k]+n[k]*radius);
 return n;
}
export const SOFTBODY_IMPACT_WGSL=SOFTBODY_GPU_WGSL
 .replace('fn height(', '@group(0) @binding(3) var<uniform> sphere:vec4<f32>;\nfn height(')
 .replace('var touch:array<bool,8>;', 'var touch:array<bool,8>;var normals:array<vec3<f32>,8>;let center=sphere.xyz+vec3<f32>(f32(id.x%32u)*2.0,0.0,f32(id.x/32u)*2.0);')
 .replace('touch[i]=false;', 'touch[i]=false;normals[i]=vec3<f32>(0.0);')
 .replace('   let floorY=height(p[i].x,p[i].z)+radius[i];',`
   let d=p[i]-center;let len=length(d);let minimum=sphere.w+radius[i];
   if(len<minimum){var n=vec3<f32>(1.0,0.0,0.0);if(len>1e-8){n=d/len;}p[i]=center+n*minimum;normals[i]=n;}
   let floorY=height(p[i].x,p[i].z)+radius[i];`)
 .replace('  nodes[base+i]=Node',`
  let vn=dot(p[i]-old[i],normals[i]);if(vn<0.0){old[i]+=normals[i]*vn;}
  nodes[base+i]=Node`);

// Breakable particle bonds. Damage is driven by tensile strain, not a
// calibrated stress tensor. Broken bonds never re-enter the solver.
// Components are diagnosed after readback; no mesh cutting is claimed.
export const DESTRUCTION_MATERIALS=Object.freeze({
 straw:Object.freeze({yield:.06,fracture:.22,rate:12,stiff:.45}),
 wood:Object.freeze({yield:.035,fracture:.16,rate:9,stiff:.7}),
 stone:Object.freeze({yield:.015,fracture:.075,rate:18,stiff:.95}),
 metal:Object.freeze({yield:.10,fracture:.32,rate:6,stiff:.85})
});
export function makeBreakableFixture(count=48,load=.30,kind='wood'){
 if(!Number.isInteger(count)||count<1||count>2048||!Number.isFinite(load)||load<0||load>1||!Object.hasOwn(DESTRUCTION_MATERIALS,kind))throw Error('invalid destruction fixture');
 const profile=DESTRUCTION_MATERIALS[kind],state=new Float32Array(count*8*8),bonds=[];
 const rest=Array.from({length:8},(_,i)=>[(i&1)*.6,((i>>1)&1)*.6,((i>>2)&1)*.6]);
 // Two four-node faces, tied across a single breakable interface.
 for(let a=0;a<8;a++)for(let b=a+1;b<8;b++){
  const across=(a&1)!==(b&1);
  bonds.push({a,b,len:Math.fround(Math.hypot(...softSub(rest[a],rest[b]))),across});
 }
 for(let body=0;body<count;body++)for(let i=0;i<8;i++){
  const p=rest[i].map((x,k)=>x+(k===0?(body%32)*2+(i&1)*load*.6:k===1?1:Math.floor(body/32)*2));
  state.set([...p,.025,...p,0],(body*8+i)*8);
 }
 return {count,state,bonds,kind,profile,load,damage:new Float32Array(count*bonds.length)};
}
export function bondDamage(previous,strain,profile,dt=GPU_DT){
 if(previous>=1)return 1;
 if(strain>=profile.fracture)return 1;
 return Math.min(1,previous+Math.max(0,strain-profile.yield)*profile.rate*dt);
}
export function destructionReference(fixture,steps=120){
 if(!Number.isInteger(steps)||steps<1||steps>240)throw Error('invalid destruction steps');
 const out=fixture.state.slice(),damage=fixture.damage.slice(),f=Math.fround,nb=fixture.bonds.length,profile=fixture.profile;
 for(let step=0;step<steps;step++)for(let body=0;body<fixture.count;body++){
  const base=body*64,p=[],old=[],touch=new Uint8Array(8);
  for(let i=0;i<8;i++){
   const o=base+i*8,v=Array.from(out.subarray(o,o+3));old.push(v);
   p.push(v.map((x,k)=>f(x+(x-out[o+4+k])*.985+(k===1?-9.81/14400:0))));
  }
  // Assess the unprojected tensile load once per substep, not per iteration.
  for(let j=0;j<nb;j++){
   const e=fixture.bonds[j],i=body*nb+j;
   if(e.across)damage[i]=f(bondDamage(damage[i],Math.max(0,Math.hypot(...softSub(p[e.b],p[e.a]))/e.len-1),profile));
  }
  for(let pass=0;pass<8;pass++){
   for(let j=0;j<nb;j++){
    const e=fixture.bonds[j],d=damage[body*nb+j];if(d>=1)continue;
    const a=p[e.a],b=p[e.b],delta=softSub(b,a),len=Math.hypot(...delta);if(len<1e-8)continue;
    const scale=(len-e.len)*profile.stiff*(1-d)/(2*len);
    for(let k=0;k<3;k++){a[k]=f(a[k]+delta[k]*scale);b[k]=f(b[k]-delta[k]*scale);}
   }
   for(let i=0;i<8;i++){const v=p[i],floor=gpuTerrainHeight(v[0],v[2])+out[base+i*8+3];if(v[1]<floor){v[1]=f(floor);touch[i]=1;}}
  }
  for(let i=0;i<8;i++){
   const o=base+i*8;if(touch[i]){old[i][1]=p[i][1];for(const k of [0,2])old[i][k]+=(p[i][k]-old[i][k])*.35;}
   out.set(p[i],o);out.set(old[i],o+4);
  }
 }
 return {state:out,damage};
}
export function destructionMetrics(fixture,result){
 let broken=0,splitBodies=0,maxComponents=0,maxGroundPenetration=0,maxDamage=0,maxIntactStrain=0;
 const nb=fixture.bonds.length;
 for(let body=0;body<fixture.count;body++){
  const parents=Array.from({length:8},(_,i)=>i),root=i=>{while(parents[i]!==i)i=parents[i];return i;};
  for(let j=0;j<nb;j++){
   const e=fixture.bonds[j],d=result.damage[body*nb+j];maxDamage=Math.max(maxDamage,d);
   if(d>=1){broken++;continue;}parents[root(e.a)]=root(e.b);
   const a=(body*8+e.a)*8,b=(body*8+e.b)*8;
   maxIntactStrain=Math.max(maxIntactStrain,Math.abs(Math.hypot(...[0,1,2].map(k=>result.state[a+k]-result.state[b+k]))/e.len-1));
  }
  const components=new Set(parents.map((_,i)=>root(i))).size;
  if(components>1)splitBodies++;maxComponents=Math.max(maxComponents,components);
  for(let i=0;i<8;i++){const o=(body*8+i)*8;maxGroundPenetration=Math.max(maxGroundPenetration,gpuTerrainHeight(result.state[o],result.state[o+2])+result.state[o+3]-result.state[o+1]);}
 }
 return {finite:result.state.every(Number.isFinite)&&result.damage.every(x=>Number.isFinite(x)&&x>=0&&x<=1),broken,splitBodies,maxComponents,maxGroundPenetration,maxDamage,maxIntactStrain};
}
export const DESTRUCTION_GPU_WGSL=`${TERRAIN_MATH_WGSL}

struct Node { p:vec4<f32>, prior:vec4<f32> }
struct Bond { a:u32,b:u32,len:f32,across:u32 }
@group(0) @binding(0) var<storage,read_write> nodes:array<Node>;
@group(0) @binding(1) var<storage,read> bonds:array<Bond>;
@group(0) @binding(2) var<storage,read_write> damage:array<f32>;
@group(0) @binding(3) var<uniform> material:vec4<f32>;
fn height(x:f32,z:f32)->f32{return missionHeight(x,z);}
@compute @workgroup_size(64)
fn advance(@builtin(global_invocation_id) id:vec3<u32>){
 let base=id.x*8u;if(base>=arrayLength(&nodes)){return;}
 let nb=arrayLength(&bonds);let db=id.x*nb;
 var p:array<vec3<f32>,8>;var old:array<vec3<f32>,8>;var radius:array<f32,8>;var touch:array<bool,8>;
 for(var i=0u;i<8u;i++){
  let j=nodes[base+i];old[i]=j.p.xyz;radius[i]=j.p.w;touch[i]=false;
  p[i]=j.p.xyz+(j.p.xyz-j.prior.xyz)*0.985+vec3<f32>(0.0,-9.81/14400.0,0.0);
 }
 for(var j=0u;j<nb;j++){
  let e=bonds[j];
  if(e.across==0u||damage[db+j]>=1.0){continue;}
  let strain=max(0.0,length(p[e.b]-p[e.a])/e.len-1.0);
  if(strain>=material.y){damage[db+j]=1.0;}
  else{damage[db+j]=min(1.0,damage[db+j]+max(0.0,strain-material.x)*material.z/120.0);}
 }
 for(var iteration=0u;iteration<8u;iteration++){
  for(var j=0u;j<nb;j++){
   let e=bonds[j];let h=damage[db+j];if(h>=1.0){continue;}
   let d=p[e.b]-p[e.a];let len=length(d);
   if(len>1e-8){let delta=d*((len-e.len)*material.w*(1.0-h)/(2.0*len));p[e.a]+=delta;p[e.b]-=delta;}
  }
  for(var i=0u;i<8u;i++){let floorY=height(p[i].x,p[i].z)+radius[i];if(p[i].y<floorY){p[i].y=floorY;touch[i]=true;}}
 }
 for(var i=0u;i<8u;i++){
  if(touch[i]){old[i].y=p[i].y;old[i].x+=(p[i].x-old[i].x)*0.35;old[i].z+=(p[i].z-old[i].z)*0.35;}
  nodes[base+i]=Node(vec4<f32>(p[i],radius[i]),vec4<f32>(old[i],0.0));
 }
}
`;
export async function probeDestructionGPU({gpu=globalThis.navigator?.gpu,now=()=>performance.now(),signal,counts=[1,48,256],steps=120,samples=2,collision=false,coupled=false}={}){
 if(coupled)collision=true;
 const report={backend:'cpu',status:'unavailable',capability:gpuCapability(gpu),scope:coupled?'coupled fracture, fragment contacts and particle feedback each substep; sphere proxies only':collision?'breakable bonds, post-fracture rigid sphere contacts and particle feedback; no coupled time integration or mesh cutting':'breakable bonds, strain damage and independent particle fragments; no runtime mesh cutting or inter-fragment contact',rows:[]};
 if(!report.capability.available)return report;
 if(signal?.aborted)return {...report,status:'cancelled'};
 let device=null;
 try{
  const adapter=await gpu.requestAdapter();if(!adapter)return {...report,status:'no-adapter'};
  if(signal?.aborted)return {...report,status:'cancelled'};
  device=await adapter.requestDevice();if(signal?.aborted)return {...report,status:'cancelled'};
  const U=globalThis.GPUBufferUsage,M=globalThis.GPUMapMode;if(!U||!M)throw Error('WebGPU constants unavailable');
  const module=device.createShaderModule({code:FRAGMENT_COMPONENT_WGSL});
  if(module.getCompilationInfo){const info=await module.getCompilationInfo();if(info.messages.some(m=>m.type==='error'))throw Error(info.messages.filter(m=>m.type==='error').map(m=>m.message).join('; '));}
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'advance'}}),identify=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'identify'}});
  const compile=async(code,entryPoint='main')=>{
   const module=device.createShaderModule({code});
   if(module.getCompilationInfo){const info=await module.getCompilationInfo();if(info.messages.some(m=>m.type==='error'))throw Error('fragment WGSL compilation failed: '+entryPoint);}
   return device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint}});
  };
  const convert=collision?await compile(FRAGMENT_CONVERT_WGSL):null,graph=collision?await compile(FRAGMENT_GRAPH_WGSL):null,solve=collision?await compile(DYNAMIC_SOLVER_WGSL):null,orient=collision?await compile(PIPELINE_INTEGRATE_WGSL,'orient'):null,feedback=collision?await compile(FRAGMENT_FEEDBACK_WGSL):null;
  for(const count of counts)for(const load of (collision?[.01,.45,.65]:[.01,.65])){
   if(signal?.aborted)return {...report,status:'cancelled'};
   const f=makeBreakableFixture(count,load),reference=()=>coupled?coupledDestructionReference(f,steps):destructionReference(f,steps),expected=reference(),size=f.state.byteLength,ds=f.damage.byteLength,ls=count*8*4,fs=count*8*32,slots=count*8,bs=collision?slots*64:0,gs=collision?slots*Math.ceil(slots/32)*4:0,buffers=[];
   if(collision&&slots>2048)throw Error('fragment contact capacity exceeded');
   if(Math.max(size,ds,ls,fs,bs,gs)>device.limits.maxStorageBufferBindingSize||Math.ceil(count/64)>device.limits.maxComputeWorkgroupsPerDimension)throw Error('device limits exceeded');
   const alloc=(size,usage)=>{const b=device.createBuffer({size,usage});buffers.push(b);return b;};
   try{
    const state=alloc(size,U.STORAGE|U.COPY_DST|U.COPY_SRC),damage=alloc(ds,U.STORAGE|U.COPY_DST|U.COPY_SRC),labels=alloc(ls,U.STORAGE|U.COPY_SRC),fragments=alloc(fs,U.STORAGE|U.COPY_SRC),read=alloc(size+ds+ls+fs+bs+(collision?size:0),U.COPY_DST|U.MAP_READ),data=new ArrayBuffer(f.bonds.length*16),v=new DataView(data);
    f.bonds.forEach((e,i)=>{const o=i*16;v.setUint32(o,e.a,true);v.setUint32(o+4,e.b,true);v.setFloat32(o+8,e.len,true);v.setUint32(o+12,Number(e.across),true);});
    const bonds=alloc(data.byteLength,U.STORAGE|U.COPY_DST),material=alloc(16,U.UNIFORM|U.COPY_DST);
    device.queue.writeBuffer(bonds,0,data);device.queue.writeBuffer(material,0,new Float32Array([f.profile.yield,f.profile.fracture,f.profile.rate,f.profile.stiff]));
    const bind=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[state,bonds,damage,material].map((buffer,binding)=>({binding,resource:{buffer}}))});
    const componentBind=device.createBindGroup({layout:identify.getBindGroupLayout(0),entries:[[0,state],[1,bonds],[2,damage],[4,labels],[5,fragments]].map(([binding,buffer])=>({binding,resource:{buffer}}))});
    const bindRigid=(p,bs)=>device.createBindGroup({layout:p.getBindGroupLayout(0),entries:bs.map((buffer,binding)=>({binding,resource:{buffer}}))});
    const a=collision?alloc(bs,U.STORAGE|U.COPY_SRC):null,b=collision?alloc(bs,U.STORAGE|U.COPY_SRC):null,masks=collision?alloc(gs,U.STORAGE):null,degrees=collision?alloc(slots*4,U.STORAGE):null;
    const cv=collision?bindRigid(convert,[fragments,a]):null,gb=collision?[bindRigid(graph,[a,masks,degrees]),bindRigid(graph,[b,masks,degrees])]:null,sb=collision?[bindRigid(solve,[a,masks,degrees,b]),bindRigid(solve,[b,masks,degrees,a])]:null,qb=collision?bindRigid(orient,[a]):null;
    const corrected=collision?alloc(size,U.STORAGE|U.COPY_SRC):null,fb=collision?bindRigid(feedback,[state,labels,fragments,a,corrected]):null;
    const dispatch=async()=>{
     device.queue.writeBuffer(state,0,f.state);device.queue.writeBuffer(damage,0,f.damage);const encoder=device.createCommandEncoder();
     const pass=(p,b,n)=>{const c=encoder.beginComputePass();c.setPipeline(p);c.setBindGroup(0,b);c.dispatchWorkgroups(Math.ceil(n/64));c.end();};
     const identifyAndContact=()=>{
      pass(identify,componentBind,count);
      if(collision){pass(convert,cv,slots);for(let i=0;i<4;i++){pass(graph,gb[i%2],slots);pass(solve,sb[i%2],slots);}pass(orient,qb,slots);pass(feedback,fb,slots);}
     };
     for(let i=0;i<steps;i++){
      pass(pipeline,bind,count);
      if(coupled){identifyAndContact();if(i+1<steps)encoder.copyBufferToBuffer(corrected,0,state,0,size);}
     }
     if(!coupled)identifyAndContact();
     if(collision){encoder.copyBufferToBuffer(a,0,read,size+ds+ls+fs,bs);encoder.copyBufferToBuffer(corrected,0,read,size+ds+ls+fs+bs,size);}
     encoder.copyBufferToBuffer(state,0,read,0,size);encoder.copyBufferToBuffer(damage,0,read,size,ds);encoder.copyBufferToBuffer(labels,0,read,size+ds,ls);encoder.copyBufferToBuffer(fragments,0,read,size+ds+ls,fs);device.queue.submit([encoder.finish()]);
     await read.mapAsync(M.READ);try{const raw=read.getMappedRange(),a=new Float32Array(raw);return {state:a.slice(0,size/4),damage:a.slice(size/4,(size+ds)/4),labels:new Uint32Array(raw,size+ds,ls/4).slice(),fragments:a.slice((size+ds+ls)/4,(size+ds+ls+fs)/4),rigid:collision?a.slice((size+ds+ls+fs)/4,(size+ds+ls+fs+bs)/4):null,corrected:collision?a.slice((size+ds+ls+fs+bs)/4):null};}finally{read.unmap();}
    };
    let cpu=0,gpuTime=0,metrics=null,parity={pass:true,maxError:0,damageError:0};
    const n=Math.max(1,Math.min(5,Math.floor(samples)||1));
    const em=destructionMetrics(f,expected);
    for(let i=0;i<n;i++){
     if(signal?.aborted)return {...report,status:'cancelled'};
     let start=now();reference();cpu+=now()-start;
     start=now();const actual=await dispatch();gpuTime+=now()-start;
     const cmp=compareGPUResult(actual.state,expected.state,.025),dc=compareGPUResult(actual.damage,expected.damage,.001);
     metrics=destructionMetrics(f,actual);
     const components=fragmentComponents(f,actual),fc=compareGPUResult(actual.fragments,components.fragments,.001),labelParity=actual.labels.every((v,i)=>v===components.labels[i]);
     if(coupled){const finalParity=compareGPUResult(actual.corrected,expected.corrected,.025);parity.pass=parity.pass&&finalParity.pass;metrics.coupledFinal=destructionMetrics(f,{state:actual.corrected,damage:actual.damage});parity.pass=parity.pass&&metrics.coupledFinal.finite&&metrics.coupledFinal.maxGroundPenetration<1e-5;}
     metrics.fragments=actual.fragments.filter((v,i)=>i%8===3&&v>0).length;
     if(collision){const expectedRigid=fragmentCollisionReference(actual.fragments),rc=compareGPUResult(actual.rigid,expectedRigid,.002);metrics.rigidBefore=fragmentContactMetrics(fragmentRigidState(actual.fragments));metrics.rigidAfter=fragmentContactMetrics(actual.rigid);const expectedFeedback=fragmentFeedback(actual.state,actual.labels,actual.fragments,actual.rigid),fp=compareGPUResult(actual.corrected,expectedFeedback,.001);metrics.feedback=fragmentFeedbackMetrics(f,actual,actual.labels,actual.fragments,actual.rigid,actual.corrected);parity.pass=parity.pass&&rc.pass&&metrics.rigidAfter.finite&&fp.pass&&metrics.feedback.finite&&metrics.feedback.maxCenterXZError<.001&&metrics.feedback.maxVelocityError<.005&&metrics.feedback.maxInternalLengthError<.001&&metrics.feedback.maxGroundPenetration<1e-5;}
     parity={pass:parity.pass&&cmp.pass&&dc.pass&&fc.pass&&labelParity&&metrics.finite&&metrics.broken===em.broken&&metrics.splitBodies===em.splitBodies&&metrics.maxGroundPenetration<1e-5,maxError:Math.max(parity.maxError,cmp.maxError),damageError:Math.max(parity.damageError,dc.maxError),fragmentError:Math.max(parity.fragmentError??0,fc.maxError),labelParity:(parity.labelParity??true)&&labelParity};
    }
    report.rows.push({count,load,bonds:count*f.bonds.length,steps,fragmentSlots:count*8,dispatches:coupled?steps*13:steps+1+(collision?11:0),coupled,collision,cpuMs:cpu/n,gpuRoundTripMs:gpuTime/n,metrics,...parity});
   }finally{for(const b of buffers)b.destroy();}
  }
  report.status=report.rows.length&&report.rows.every(r=>r.pass)?'verified':'parity-failed';return report;
 }catch(e){return {...report,status:signal?.aborted?'cancelled':'failed',error:String(e?.message??e)};}
 finally{device?.destroy();}
}

// Deterministic component IDs: the smallest local node index is the root.
// Eight fixed slots per body avoid capacity overflow and atomic allocation.
// Each occupied slot carries centroid, node count, mean velocity and radius.
export function fragmentComponents(fixture,result){
 const labels=new Uint32Array(fixture.count*8),fragments=new Float32Array(fixture.count*8*8),nb=fixture.bonds.length;
 if(result.damage.length!==fixture.count*nb||result.state.length!==fixture.count*64)throw Error('invalid fragment state');
 for(let body=0;body<fixture.count;body++){
  const l=Array.from({length:8},(_,i)=>i);
  for(let pass=0;pass<7;pass++)for(let k=0;k<nb;k++){
   if(result.damage[body*nb+k]>=1)continue;
   const e=fixture.bonds[k],v=Math.min(l[e.a],l[e.b]);l[e.a]=l[e.b]=v;
  }
  labels.set(l,body*8);
  for(let root=0;root<8;root++){
   const o=(body*8+root)*8,ids=l.map((v,i)=>v===root?i:-1).filter(i=>i>=0);
   if(!ids.length)continue;
   for(const i of ids){const a=(body*8+i)*8;for(let k=0;k<3;k++){fragments[o+k]+=result.state[a+k]/ids.length;fragments[o+4+k]+=(result.state[a+k]-result.state[a+4+k])*120/ids.length;}}
   fragments[o+3]=ids.length;
   for(const i of ids){const a=(body*8+i)*8;fragments[o+7]=Math.max(fragments[o+7],Math.hypot(...[0,1,2].map(k=>result.state[a+k]-fragments[o+k]))+result.state[a+3]);}
  }
 }
 return {labels,fragments};
}
export const FRAGMENT_COMPONENT_WGSL=DESTRUCTION_GPU_WGSL+`
struct Fragment { center:vec4<f32>, velocity:vec4<f32> }
@group(0) @binding(4) var<storage,read_write> labels:array<u32>;
@group(0) @binding(5) var<storage,read_write> fragments:array<Fragment>;
@compute @workgroup_size(64)
fn identify(@builtin(global_invocation_id) id:vec3<u32>){
 let base=id.x*8u;if(base>=arrayLength(&nodes)){return;}
 let nb=arrayLength(&bonds);var l:array<u32,8>;
 for(var i=0u;i<8u;i++){l[i]=i;}
 for(var iteration=0u;iteration<7u;iteration++){
  for(var j=0u;j<nb;j++){
   if(damage[id.x*nb+j]>=1.0){continue;}
   let e=bonds[j];let v=min(l[e.a],l[e.b]);l[e.a]=v;l[e.b]=v;
  }
 }
 for(var i=0u;i<8u;i++){labels[base+i]=l[i];}
 for(var root=0u;root<8u;root++){
  var center=vec3<f32>(0.0);var velocity=vec3<f32>(0.0);var count=0.0;var radius=0.0;
  for(var i=0u;i<8u;i++){if(l[i]==root){count+=1.0;}}
  if(count>0.0){
   for(var i=0u;i<8u;i++){
    if(l[i]!=root){continue;}
    let j=nodes[base+i];center+=j.p.xyz/count;velocity+=(j.p.xyz-j.prior.xyz)*120.0/count;
   }
   for(var i=0u;i<8u;i++){
    if(l[i]!=root){continue;}
    let j=nodes[base+i];radius=max(radius,length(j.p.xyz-center)+j.p.w);
   }
  }
  fragments[base+root]=Fragment(vec4<f32>(center,count),vec4<f32>(velocity,radius));
 }
}
`;

// Convert fixed fragment slots into spherical rigid proxies. Equal particle
// mass is assumed; inactive slots are excluded from contact graph creation.
// This is a post-fracture diagnostic, not a feedback step into the particles.
export function fragmentRigidState(fragments,friction=.45){
 if(!(fragments instanceof Float32Array)||fragments.length%8||fragments.length<8||fragments.length>2048*8||!fragments.every(Number.isFinite)||!Number.isFinite(friction)||friction<0||friction>1)throw Error('invalid fragment proxies');
 const out=new Float32Array(fragments.length*2);
 for(let i=0;i<fragments.length/8;i++){
  const a=i*8,b=i*16,n=fragments[a+3],r=fragments[a+7];
  if(n<0||r<0||n>0&&r<=0)throw Error('invalid fragment properties');
  if(n>0){out.set(fragments.subarray(a,a+3),b);out[b+3]=r;out.set(fragments.subarray(a+4,a+7),b+4);out[b+7]=1/n;out[b+11]=friction;}
  else out[b+3]=.001;
  out[b+15]=1;
 }
 return out;
}
export function fragmentActiveGraph(bodies){
 const n=bodies.length/16,lists=Array.from({length:n},()=>[]),f=Math.fround;
 for(let i=0;i<n;i++){
  const a=i*16;if(bodies[a+7]<=0)continue;
  for(let j=i+1;j<n;j++){
   const b=j*16;if(bodies[b+7]<=0)continue;
   const r=f(bodies[a+3]+bodies[b+3]);
   if([0,1,2].some(k=>Math.abs(f(bodies[a+k]-bodies[b+k]))>r))continue;
   lists[i].push(j);lists[j].push(i);
  }
 }
 const offsets=new Uint32Array(n+1);
 for(let i=0;i<n;i++)offsets[i+1]=offsets[i]+lists[i].length;
 const neighbors=new Uint32Array(offsets[n]);for(let i=0;i<n;i++)neighbors.set(lists[i],offsets[i]);
 return {offsets,neighbors,pairs:neighbors.length/2};
}
export function fragmentContactMetrics(bodies){
 const graph=fragmentActiveGraph(bodies),momentum=[0,0,0];let maxDepth=0,contacts=0,maxSpin=0,active=0,energy=0;
 for(let i=0;i<bodies.length/16;i++){
  const a=i*16,w=bodies[a+7];if(w<=0)continue;active++;
  const v=bodies.subarray(a+4,a+7),spin=Math.hypot(...bodies.subarray(a+8,a+11));
  for(let k=0;k<3;k++)momentum[k]+=v[k]/w;
  energy+=(.5*dot3(v,v)+.2*bodies[a+3]**2*spin**2)/w;maxSpin=Math.max(maxSpin,spin);
  for(let k=graph.offsets[i];k<graph.offsets[i+1];k++){
   const j=graph.neighbors[k];if(j<=i)continue;const b=j*16;
   const depth=bodies[a+3]+bodies[b+3]-Math.hypot(...[0,1,2].map(l=>bodies[a+l]-bodies[b+l]));
   if(depth>1e-6){contacts++;maxDepth=Math.max(maxDepth,depth);}
  }
 }
 return {active,contacts,maxDepth,maxSpin,momentum,energy,finite:bodies.every(Number.isFinite)};
}
export function fragmentCollisionReference(fragments,iterations=4){
 if(!Number.isInteger(iterations)||iterations<1||iterations>16)throw Error('invalid fragment iterations');
 const out=fragmentRigidState(fragments),angular=new Float32Array(out.length/16*12);
 for(let i=0;i<iterations;i++){
  const graph=fragmentActiveGraph(out);
  for(let j=0;j<out.length;j+=16)angular.set(out.subarray(j,j+12),j/16*12);
  const next=angularJacobiReference(angular,graph,1);
  for(let j=0;j<out.length;j+=16)out.set(next.subarray(j/16*12,j/16*12+12),j);
 }
 for(let j=0;j<out.length;j+=16)if(out[j+7]>0)out.set(integrateQuaternion(Array.from(out.subarray(j+12,j+16)),Array.from(out.subarray(j+8,j+11))),j+12);
 return out;
}
export const FRAGMENT_CONVERT_WGSL=`
struct Fragment { center:vec4<f32>, velocity:vec4<f32> }
struct Body { p:vec4<f32>,v:vec4<f32>,w:vec4<f32>,q:vec4<f32> }
@group(0) @binding(0) var<storage,read> fragments:array<Fragment>;
@group(0) @binding(1) var<storage,read_write> bodies:array<Body>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id:vec3<u32>){
 let i=id.x;if(i>=arrayLength(&fragments)){return;}
 let f=fragments[i];
 var a=Body(vec4<f32>(0.0,0.0,0.0,0.001),vec4<f32>(0.0),vec4<f32>(0.0),vec4<f32>(0.0,0.0,0.0,1.0));
 if(f.center.w>0.0){a.p=vec4<f32>(f.center.xyz,f.velocity.w);a.v=vec4<f32>(f.velocity.xyz,1.0/f.center.w);a.w.w=0.45;}
 bodies[i]=a;
}
`;
export const FRAGMENT_GRAPH_WGSL=DYNAMIC_GRAPH_WGSL.replace('if(j!=i && j<n){','if(j!=i && j<n && bodies[i].v.w>0.0 && bodies[j].v.w>0.0){');

// Transfer contact corrections into particle positions and Verlet history.
// Preserve local shape; angular velocity contributes to particle velocity,
// not an extra rotation at the same instant. Terrain correction translates
// the whole component, so it does not introduce internal distortion.
export function fragmentFeedback(state,labels,fragments,rigid){
 if(!(state instanceof Float32Array)||state.length%64||!(labels instanceof Uint32Array)||labels.length!==state.length/8||fragments.length!==state.length||rigid.length!==state.length*2||![state,fragments,rigid].every(a=>a.every(Number.isFinite)))throw Error('invalid feedback layout');
 const out=state.slice(),lift=new Float32Array(labels.length);
 for(let i=0;i<labels.length;i++){
  const root=labels[i],slot=Math.floor(i/8)*8+root,a=i*8,b=slot*8,c=slot*16;
  if(root>=8||fragments[b+3]<=0||rigid[c+7]<=0)throw Error('invalid fragment label');
  const r=[0,1,2].map(k=>state[a+k]-fragments[b+k]),angular=cross3(rigid.subarray(c+8,c+11),r);
  for(let k=0;k<3;k++){
   const dp=rigid[c+k]-fragments[b+k],dv=rigid[c+4+k]-fragments[b+4+k]+angular[k];
   out[a+k]=state[a+k]+dp;out[a+4+k]=state[a+4+k]+dp-dv*GPU_DT;
  }
  lift[slot]=Math.max(lift[slot],gpuTerrainHeight(out[a],out[a+2])+out[a+3]-out[a+1]);
 }
 for(let i=0;i<labels.length;i++){
  const a=i*8,h=lift[Math.floor(i/8)*8+labels[i]];
  if(h>0){out[a+1]+=h;out[a+5]+=h;}
 }
 return out;
}
export const FRAGMENT_FEEDBACK_WGSL=`${TERRAIN_MATH_WGSL}

struct Node { p:vec4<f32>,prior:vec4<f32> }
struct Fragment { center:vec4<f32>,velocity:vec4<f32> }
struct Body { p:vec4<f32>,v:vec4<f32>,w:vec4<f32>,q:vec4<f32> }
@group(0) @binding(0) var<storage,read> nodes:array<Node>;
@group(0) @binding(1) var<storage,read> labels:array<u32>;
@group(0) @binding(2) var<storage,read> fragments:array<Fragment>;
@group(0) @binding(3) var<storage,read> rigid:array<Body>;
@group(0) @binding(4) var<storage,read_write> corrected:array<Node>;
fn height(x:f32,z:f32)->f32{return missionHeight(x,z);}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id:vec3<u32>){
 let i=id.x;if(i>=arrayLength(&nodes)){return;}
 let n=nodes[i];let base=i/8u*8u;let root=labels[i];let slot=base+root;
 let f=fragments[slot];let b=rigid[slot];
 let dp=b.p.xyz-f.center.xyz;
 let dv=b.v.xyz-f.velocity.xyz+cross(b.w.xyz,n.p.xyz-f.center.xyz);
 var lift=0.0;
 for(var j=0u;j<8u;j++){
  if(labels[base+j]!=root){continue;}
  let p=nodes[base+j].p;let pos=p.xyz+dp;
  lift=max(lift,height(pos.x,pos.z)+p.w-pos.y);
 }
 let shift=dp+vec3<f32>(0.0,lift,0.0);
 corrected[i]=Node(vec4<f32>(n.p.xyz+shift,n.p.w),vec4<f32>(n.prior.xyz+shift-dv/120.0,n.prior.w));
}
`;
export function fragmentFeedbackMetrics(fixture,original,labels,fragments,rigid,corrected){
 const after=fragmentComponents(fixture,{state:corrected,damage:original.damage});
 let maxCenterXZError=0,maxTerrainLift=0,maxVelocityError=0,maxInternalLengthError=0,maxGroundPenetration=0;
 for(let i=0;i<labels.length;i++){
  const a=i*8,slot=Math.floor(i/8)*8+labels[i],b=slot*8,c=slot*16;
  maxCenterXZError=Math.max(maxCenterXZError,Math.hypot(after.fragments[b]-rigid[c],after.fragments[b+2]-rigid[c+2]));
  maxTerrainLift=Math.max(maxTerrainLift,Math.abs(after.fragments[b+1]-rigid[c+1]));
  maxVelocityError=Math.max(maxVelocityError,Math.hypot(...[0,1,2].map(k=>after.fragments[b+4+k]-rigid[c+4+k])));
  maxGroundPenetration=Math.max(maxGroundPenetration,gpuTerrainHeight(corrected[a],corrected[a+2])+corrected[a+3]-corrected[a+1]);
  for(let j=Math.floor(i/8)*8;j<i;j++)if(labels[j]===labels[i]){
   const before=Math.hypot(...[0,1,2].map(k=>original.state[a+k]-original.state[j*8+k]));
   const now=Math.hypot(...[0,1,2].map(k=>corrected[a+k]-corrected[j*8+k]));
   maxInternalLengthError=Math.max(maxInternalLengthError,Math.abs(now-before));
  }
 }
 return {finite:corrected.every(Number.isFinite),maxCenterXZError,maxTerrainLift,maxVelocityError,maxInternalLengthError,maxGroundPenetration};
}

// Coupled time stepping feeds corrected particles and irreversible damage
// into the next substep. Keep the final pre-feedback snapshot for auditing.
export function coupledDestructionReference(fixture,steps=24){
 if(!Number.isInteger(steps)||steps<1||steps>240||fixture.count*8>2048)throw Error('invalid coupled destruction workload');
 let state=fixture.state.slice(),damage=fixture.damage.slice(),raw=null,components=null,rigid=null;
 for(let i=0;i<steps;i++){
  raw=destructionReference({...fixture,state,damage},1);
  components=fragmentComponents(fixture,raw);
  rigid=fragmentCollisionReference(components.fragments);
  state=fragmentFeedback(raw.state,components.labels,components.fragments,rigid);
  damage=raw.damage;
 }
 return {state:raw.state,damage,...components,rigid,corrected:state};
}

// Resident cloth buffers and pipelines persist between submissions.
// Exactly one readback may be in flight.
export async function createResidentClothGPU({gpu=globalThis.navigator?.gpu,manager=getGameplayGPUManager(gpu),cols=17,rows=21,passes=5}={}){
 if(!gpuCapability(gpu).available)return null;
 if(!Number.isInteger(passes)||passes<1||passes>12)throw Error('invalid cloth passes');
 const fixture=makeGPUCloth(cols,rows),size=fixture.state.byteLength,groups=Math.ceil(cols*rows/64),buffers=[],xpbd=true,hashed=true;
 let device=null,lease=null,disposed=false,busy=false,stepsDone=0;
 const dispose=()=>{if(disposed)return;disposed=true;for(const b of buffers)b.destroy();lease?.release();};
 try{
  lease=await manager?.acquire();if(!lease)return null;
  device=lease.device;
  const U=globalThis.GPUBufferUsage,M=globalThis.GPUMapMode;if(!U||!M)throw Error('WebGPU constants unavailable');
  const module=device.createShaderModule({code:hashed?HASH_CLOTH_WGSL:xpbd?XPBD_CLOTH_WGSL:CLOTH_WGSL});
  if(module.getCompilationInfo){const info=await module.getCompilationInfo();if(info.messages.some(m=>m.type==='error'))throw Error('cloth WGSL compilation failed: '+info.messages.filter(m=>m.type==='error').map(m=>m.message).join('; '));}
  const compile=entryPoint=>device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint}});
  const advance=await compile('advance'),tick=await compile('tick'),constrain=await compile(xpbd?'xpbd':'constrain'),clearance=await compile('clearance'),tether=xpbd?await compile('tether'):null,separate=xpbd?await compile(hashed?'separateHash':'separate'):null;
  const clearHash=hashed?await compile('clearHash'):null,insertHash=hashed?await compile('insertHash'):null;

  const alloc=(size,usage)=>{lease.reserve(size);const b=device.createBuffer({size,usage});buffers.push(b);return b;};
    const state=alloc(size,U.STORAGE|U.COPY_DST|U.COPY_SRC),clock=alloc(4,U.STORAGE|U.COPY_DST),config=alloc(16,U.UNIFORM|U.COPY_DST),read=alloc(size,U.COPY_DST|U.MAP_READ);
    device.queue.writeBuffer(config,0,new Float32Array([.6,0,0,cols]));
    const bind=(p,entries)=>device.createBindGroup({layout:p.getBindGroupLayout(0),entries:entries.map(([binding,buffer])=>({binding,resource:{buffer}}))});
    const ab=bind(advance,[[0,state],[2,clock],[3,config]]),tb=bind(tick,[[2,clock]]),cb=bind(clearance,[[0,state]]);
    const scratch=xpbd?alloc(size,U.STORAGE|U.COPY_SRC):null,tethers=xpbd?alloc(fixture.tethers.byteLength,U.STORAGE|U.COPY_DST):null;
    if(xpbd)device.queue.writeBuffer(tethers,0,fixture.tethers);
    const buckets=hashed?Math.max(64,2**Math.ceil(Math.log2(cols*rows*4))):0;
    const heads=hashed?alloc(buckets*4,U.STORAGE):null,links=hashed?alloc(cols*rows*4,U.STORAGE):null;
    const clearBind=hashed?bind(clearHash,[[7,heads]]):null,insertBind=hashed?bind(insertHash,[[0,state],[3,config],[7,heads],[8,links]]):null;
    const tetherBind=xpbd?bind(tether,[[0,state],[3,config],[6,tethers]]):null,selfBind=xpbd?bind(separate,hashed?[[0,state],[3,config],[5,scratch],[7,heads],[8,links]]:[[0,state],[3,config],[5,scratch]]):null;
    const colorBinds=fixture.colors.map(color=>{
     const data=new ArrayBuffer(color.length*16),v=new DataView(data);
     color.forEach((e,i)=>{const o=i*16;v.setUint32(o,e.a,true);v.setUint32(o+4,e.b,true);v.setFloat32(o+8,e.len,true);v.setFloat32(o+12,e.stiff,true);});
     const buffer=alloc(data.byteLength,U.STORAGE|U.COPY_DST);device.queue.writeBuffer(buffer,0,data);
     const lambda=xpbd?alloc(color.length*4,U.STORAGE|U.COPY_DST):null;
     return {bind:bind(constrain,xpbd?[[0,state],[1,buffer],[4,lambda]]:[[0,state],[1,buffer]]),groups:Math.ceil(color.length/64),lambda};
    });

  device.queue.writeBuffer(state,0,fixture.state);device.queue.writeBuffer(clock,0,new Uint32Array([0]));
  async function step(steps,drive=0,acceleration=[0,0,0],seed=null){
   if(disposed||lease.isLost()||busy)throw Error('cloth session unavailable or busy');
   if(!Number.isInteger(steps)||steps<1||steps>6||!Number.isFinite(drive)||drive<0||drive>1||acceleration.length!==3||!acceleration.every(Number.isFinite))throw Error('invalid cloth step');
   if(seed&&(!(seed.state instanceof Float32Array)||seed.state.length!==fixture.state.length||!seed.state.every(Number.isFinite)||!Number.isInteger(seed.steps)||seed.steps<0||seed.steps>0xffffff00))throw Error('invalid cloth seed');
   busy=true;
   try{
    if(seed){device.queue.writeBuffer(state,0,seed.state);device.queue.writeBuffer(clock,0,new Uint32Array([seed.steps]));stepsDone=seed.steps;}
    device.queue.writeBuffer(config,0,new Float32Array([drive,acceleration[0],acceleration[2],cols]));
     const encoder=device.createCommandEncoder();
     const pass=(p,b,n)=>{const c=encoder.beginComputePass();c.setPipeline(p);c.setBindGroup(0,b);c.dispatchWorkgroups(n);c.end();};
     for(let s=0;s<steps;s++){
      if(xpbd)for(const color of colorBinds)encoder.clearBuffer(color.lambda);
      pass(advance,ab,groups);pass(tick,tb,1);
      for(let k=0;k<passes;k++){for(const color of colorBinds)pass(constrain,color.bind,color.groups);if(xpbd){pass(tether,tetherBind,groups);if(hashed){pass(clearHash,clearBind,Math.ceil(buckets/64));pass(insertHash,insertBind,groups);}pass(separate,selfBind,groups);encoder.copyBufferToBuffer(scratch,0,state,0,size);}pass(clearance,cb,groups);}
     }

    encoder.copyBufferToBuffer(state,0,read,0,size);device.queue.submit([encoder.finish()]);
    await read.mapAsync(M.READ);let actual;
    try{actual=new Float32Array(read.getMappedRange()).slice();}finally{read.unmap();}
    const metrics=clothMetrics(fixture,actual);
    if(disposed||lease.isLost()||!metrics.finite||metrics.anchorError>1e-6||metrics.maxBackPenetration>1e-6||metrics.maxStretch>1.5)throw Error('resident cloth safety gate failed');
    stepsDone+=steps;return {state:actual,steps:stepsDone,metrics};
   }finally{busy=false;}
  }
  return {step:(...args)=>lease.run('cloth',Math.max(1,(Number.isInteger(args[0])&&args[0]>=1&&args[0]<=6?args[0]:1)*(2+passes*(fixture.colors.length+5))),()=>step(...args)),dispose,fixture};
 }catch(e){dispose();throw e;}
}
export async function probeResidentClothGPU({gpu=globalThis.navigator?.gpu}={}){
 const report={backend:'cpu',status:'unavailable',rows:[]};let session;
 try{
  session=await createResidentClothGPU({gpu});if(!session)return report;
  const f=session.fixture,first=await session.step(3,.6),second=await session.step(3,.6),expected=clothReference(f,6,5,.6,[0,0,0],true,true);
  const parity=compareGPUResult(second.state,expected,.001);
  const reset=await session.step(3,.6,[0,0,0],{state:f.state,steps:0});
  const resetParity=compareGPUResult(reset.state,first.state,.001);
  const changed=await session.step(2,1,[4,0,-3]),changedExpected=clothReference({...f,state:reset.state},2,5,1,[4,0,-3],true,true,3);
  const driveParity=compareGPUResult(changed.state,changedExpected,.001);
  const pass=parity.pass&&resetParity.pass&&driveParity.pass&&second.steps===6&&reset.steps===3&&changed.steps===5;
  return {...report,status:pass?'verified':'parity-failed',rows:[{pass,parity,resetParity,driveParity,metrics:changed.metrics}]};
 }catch(e){return {...report,status:'failed',error:String(e?.message??e)};}
 finally{session?.dispose();}
}

// A single spawned ragdoll owns its real pose, constraints and world-space
// static colliders. The caller can retire it when scene colliders change.
export async function createResidentRagdollGPU(fixture,{gpu=globalThis.navigator?.gpu,manager=getGameplayGPUManager(gpu)}={}){
 if(!gpuCapability(gpu).available)return null;
 if(fixture.count!==1||fixture.state.length!==128||!fixture.state.every(Number.isFinite)||!fixture.constraints.length)throw Error('invalid resident ragdoll');
 const propCollision=fixture.boxes.length>0,capsuleCollision=fixture.capsulePairs.length>0||propCollision;
 const buffers=[],size=fixture.state.byteLength;
 let device=null,lease=null,disposed=false,busy=false,stepsDone=0;
 function dispose(){if(disposed)return;disposed=true;for(const b of buffers)b.destroy();lease?.release();}
 try{
  lease=await manager?.acquire();if(!lease)return null;
  device=lease.device;
  const U=globalThis.GPUBufferUsage,M=globalThis.GPUMapMode;
  if(!U||!M)throw Error('WebGPU constants unavailable');
  const module=device.createShaderModule({code:propCollision?RAGDOLL_PROP_WGSL:capsuleCollision?RAGDOLL_CAPSULE_WGSL:RAGDOLL_GPU_WGSL});
  if(module.getCompilationInfo){const info=await module.getCompilationInfo();if(info.messages.some(m=>m.type==='error'))throw Error(info.messages.filter(m=>m.type==='error').map(m=>m.message).join('; '));}
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'advance'}});
  const alloc=(size,usage)=>{lease.reserve(size);const b=device.createBuffer({size,usage});buffers.push(b);return b;};
  const state=alloc(size,U.STORAGE|U.COPY_DST|U.COPY_SRC),read=alloc(size,U.COPY_DST|U.MAP_READ);
  const data=new ArrayBuffer(fixture.constraints.length*16),v=new DataView(data);
  fixture.constraints.forEach((e,i)=>{const o=i*16;v.setUint32(o,e.a,true);v.setUint32(o+4,e.b,true);v.setFloat32(o+8,e.len,true);v.setUint32(o+12,e.minimum,true);});
  const constraints=alloc(data.byteLength,U.STORAGE|U.COPY_DST);device.queue.writeBuffer(constraints,0,data);
  const bindings=[state,constraints];
  if(capsuleCollision){
   const pairs=fixture.capsulePairs,data=new ArrayBuffer(Math.max(1,pairs.length)*32),v=new DataView(data);
   pairs.forEach((e,i)=>{const o=i*32;[e.a,e.b,e.c,e.d].forEach((x,k)=>v.setUint32(o+k*4,x,true));v.setFloat32(o+16,e.len,true);});
   const buffer=alloc(data.byteLength,U.STORAGE|U.COPY_DST);device.queue.writeBuffer(buffer,0,data);bindings.push(buffer);
  }
  if(propCollision){const data=new Float32Array(fixture.boxes.length*8);fixture.boxes.forEach((box,i)=>data.set([...box.min,0,...box.max,0],i*8));const buffer=alloc(data.byteLength,U.STORAGE|U.COPY_DST);device.queue.writeBuffer(buffer,0,data);bindings.push(buffer);}
  const bind=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:bindings.map((buffer,binding)=>({binding,resource:{buffer}}))});
  device.queue.writeBuffer(state,0,fixture.state);
  async function step(steps,seed=null){
   if(disposed||busy||lease.isLost())throw Error('ragdoll session unavailable or busy');
   if(!Number.isInteger(steps)||steps<1||steps>6)throw Error('invalid ragdoll steps');
   if(seed&&(!(seed.state instanceof Float32Array)||seed.state.length!==128||!seed.state.every(Number.isFinite)||!Number.isSafeInteger(seed.steps)||seed.steps<0))throw Error('invalid ragdoll seed');
   busy=true;
   try{
    if(seed){device.queue.writeBuffer(state,0,seed.state);stepsDone=seed.steps;}
    const encoder=device.createCommandEncoder();
    for(let i=0;i<steps;i++){const p=encoder.beginComputePass();p.setPipeline(pipeline);p.setBindGroup(0,bind);p.dispatchWorkgroups(1);p.end();}
    encoder.copyBufferToBuffer(state,0,read,0,size);device.queue.submit([encoder.finish()]);
    await read.mapAsync(M.READ);let actual;
    try{actual=new Float32Array(read.getMappedRange()).slice();}finally{read.unmap();}
    const metrics=ragdollGPUMetrics(fixture,actual);
    if(disposed||lease.isLost()||!metrics.finite||metrics.maxGroundPenetration>1e-5||metrics.maxLengthError>.08||metrics.maxSpanViolation>.04||metrics.maxSelfOverlap>.02||metrics.maxCapsuleOverlap>.02||metrics.maxPropOverlap>.001)throw Error('resident ragdoll safety gate failed');
    stepsDone+=steps;return {state:actual,steps:stepsDone,metrics};
   }finally{busy=false;}
  }
  return {step:(...args)=>lease.run('ragdoll',Number.isInteger(args[0])&&args[0]>=1&&args[0]<=6?args[0]:1,()=>step(...args)),dispose};
 }catch(e){dispose();throw e;}
}
export async function probeResidentRagdollGPU({gpu=globalThis.navigator?.gpu}={}){
 const report={backend:'cpu',status:'unavailable',rows:[]};let session;
 try{
  const f=makeGPURagdoll(1,true,true,true);
  // Translate both the rig and colliders to a non-origin gameplay position.
  for(let i=0;i<16;i++){f.state[i*8]+=12;f.state[i*8+4]+=12;f.state[i*8+2]+=20;f.state[i*8+6]+=20;}
  f.boxes=f.boxes.map(b=>({min:b.min.map((x,k)=>x+[12,0,20][k]),max:b.max.map((x,k)=>x+[12,0,20][k])}));
  session=await createResidentRagdollGPU(f,{gpu});if(!session)return report;
  const first=await session.step(3),second=await session.step(3),expected=ragdollGPUReference(f,6),parity=compareGPUResult(second.state,expected,.025);
  const reset=await session.step(3,{state:f.state,steps:0}),resetParity=compareGPUResult(reset.state,first.state,.001);
  const pass=parity.pass&&resetParity.pass&&second.steps===6&&reset.steps===3;
  return {...report,status:pass?'verified':'parity-failed',rows:[{pass,parity,resetParity,metrics:second.metrics}]};
 }catch(e){return {...report,status:'failed',error:String(e?.message??e)};}
 finally{session?.dispose();}
}

// Actual render-fragment bodies, packed by stable ID at each submission.
// Empty slots are excluded from the contact graph and integration.
export function packFragmentGPU(bodies,capacity=48){
 if(!Number.isInteger(capacity)||capacity<1||capacity>96||bodies.length>capacity)throw Error('invalid fragment capacity');
 const state=new Float32Array(capacity*16),rest=new Float32Array(capacity*4),ids=new Set();
 for(let i=0;i<capacity;i++){
  const o=i*16;state[o+3]=.001;state[o+15]=1;
  if(i>=bodies.length)continue;
  const b=bodies[i],q=b.angular?.q??[0,0,0,1],omega=b.angular?.omega??[0,0,0];
  if(!Number.isSafeInteger(b.id)||ids.has(b.id)||b.p.length!==3||b.v.length!==3||q.length!==4||omega.length!==3||![...b.p,...b.v,b.radius,b.invMass,b.drag,...q,...omega].every(Number.isFinite)||b.radius<=0||b.invMass<=0||Math.abs(Math.hypot(...q)-1)>.001)throw Error('invalid fragment body');
  ids.add(b.id);
  state.set([...b.p,b.radius,...b.v,b.invMass,...omega,Math.max(0,Math.min(1,1-b.drag)),...q],o);
  rest.set([...b.p,b.sleepState?.sleeping?30:Math.max(0,Math.min(29,Math.round((b.sleepState?.quiet??0)*120)))],i*4);
 }
 return {state,rest};
}
export function unpackFragmentGPU(bodies,result){
 if(!result.bodies.every(Number.isFinite)||!result.rest.every(Number.isFinite)||result.bodies.length/16< bodies.length||result.rest.length!==result.bodies.length/4)throw Error('invalid fragment GPU output');
 return bodies.map((b,i)=>{
  const o=i*16,quiet=result.rest[i*4+3];
  if(Math.abs(Math.hypot(...result.bodies.subarray(o+12,o+16))-1)>1e-5||quiet<0||quiet>30)throw Error('invalid fragment orientation or sleep');
  return {...b,p:Array.from(result.bodies.subarray(o,o+3)),v:Array.from(result.bodies.subarray(o+4,o+7)),angular:{omega:Array.from(result.bodies.subarray(o+8,o+11)),q:Array.from(result.bodies.subarray(o+12,o+16))},sleepState:{quiet:quiet/120,sleeping:quiet>=30}};
 });
}
export async function createFragmentGPUSession({gpu=globalThis.navigator?.gpu,manager=getGameplayGPUManager(gpu),capacity=48}={}){
 if(!gpuCapability(gpu).available)return null;
 if(!Number.isInteger(capacity)||capacity<1||capacity>96)throw Error('invalid fragment capacity');
 let device=null,lease=null,disposed=false,busy=false;const buffers=[];
 const dispose=()=>{if(disposed)return;disposed=true;for(const b of buffers)b.destroy();lease?.release();};
 try{
  lease=await manager?.acquire();if(!lease)return null;
  device=lease.device;
  const U=globalThis.GPUBufferUsage,M=globalThis.GPUMapMode;if(!U||!M)throw Error('WebGPU constants unavailable');
  const compile=async(code,entryPoint)=>{
   const module=device.createShaderModule({code});
   if(module.getCompilationInfo){const info=await module.getCompilationInfo();if(info.messages.some(m=>m.type==='error'))throw Error('fragment WGSL compilation failed: '+entryPoint);}
   return device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint}});
  };
  const graph=await compile(FRAGMENT_GRAPH_WGSL,'main'),solve=await compile(DYNAMIC_SOLVER_WGSL,'main'),translate=await compile(TERRAIN_WGSL,'advance'),settle=await compile(TERRAIN_WGSL,'settle'),orient=await compile(PIPELINE_INTEGRATE_WGSL,'orient');
  const size=capacity*64,rs=capacity*16,groups=Math.ceil(capacity/64);
  const alloc=(size,usage)=>{lease.reserve(size);const b=device.createBuffer({size,usage});buffers.push(b);return b;};
  const a=alloc(size,U.STORAGE|U.COPY_DST|U.COPY_SRC),b=alloc(size,U.STORAGE|U.COPY_SRC),masks=alloc(capacity*Math.ceil(capacity/32)*4,U.STORAGE),degrees=alloc(capacity*4,U.STORAGE),rest=alloc(rs,U.STORAGE|U.COPY_DST|U.COPY_SRC),read=alloc(size+rs,U.COPY_DST|U.MAP_READ);
  const bind=(p,bs)=>device.createBindGroup({layout:p.getBindGroupLayout(0),entries:bs.map((buffer,binding)=>({binding,resource:{buffer}}))});
  const gb=[bind(graph,[a,masks,degrees]),bind(graph,[b,masks,degrees])],sb=[bind(solve,[a,masks,degrees,b]),bind(solve,[b,masks,degrees,a])],tb=[bind(translate,[a,rest]),bind(translate,[b,rest])],fb=[bind(settle,[a,rest]),bind(settle,[b,rest])],qb=[bind(orient,[a]),bind(orient,[b])];
  async function step(bodies,steps){
   if(disposed||lease.isLost()||busy)throw Error('fragment GPU session unavailable or busy');
   if(!Number.isInteger(steps)||steps<1||steps>6)throw Error('invalid fragment steps');
   const packed=packFragmentGPU(bodies,capacity);busy=true;
   try{
    device.queue.writeBuffer(a,0,packed.state);device.queue.writeBuffer(rest,0,packed.rest);
    const encoder=device.createCommandEncoder();let slot=0;
    const pass=(pipeline,bind)=>{const p=encoder.beginComputePass();p.setPipeline(pipeline);p.setBindGroup(0,bind);p.dispatchWorkgroups(groups);p.end();};
    for(let i=0;i<steps;i++){
     pass(translate,tb[slot]);for(let j=0;j<4;j++){pass(graph,gb[slot]);pass(solve,sb[slot]);slot=1-slot;}
     pass(settle,fb[slot]);pass(orient,qb[slot]);
    }
    encoder.copyBufferToBuffer(slot?b:a,0,read,0,size);encoder.copyBufferToBuffer(rest,0,read,size,rs);device.queue.submit([encoder.finish()]);
    await read.mapAsync(M.READ);let data;
    try{data=new Float32Array(read.getMappedRange()).slice();}finally{read.unmap();}
    const result={bodies:data.slice(0,size/4),rest:data.slice(size/4)},metrics=terrainMetrics(result.bodies,result.rest);
    if(disposed||lease.isLost()||!metrics.finite||!result.rest.every(Number.isFinite)||metrics.maxQuaternionError>1e-5||metrics.maxGroundPenetration>1e-5)throw Error('fragment GPU safety gate failed');
    const live=unpackFragmentGPU(bodies,result),contacts=fragmentContactMetrics(result.bodies);
    return {bodies:live,raw:result,stats:{backend:'gpu',pairs:fragmentActiveGraph(result.bodies).pairs,contacts:contacts.contacts,ground:live.filter(x=>x.p[1]<=gpuTerrainHeight(x.p[0],x.p[2])+x.radius+.0001).length,...metrics}};
   }finally{busy=false;}
  }
  return {step:(...args)=>lease.run('fragments',(Number.isInteger(args[1])&&args[1]>=1&&args[1]<=6?args[1]:1)*11,()=>step(...args)),dispose};
 }catch(e){dispose();throw e;}
}
export async function probeGameplayFragmentsGPU({gpu=globalThis.navigator?.gpu}={}){
 const report={backend:'cpu',status:'unavailable',rows:[]};let session;
 try{
  session=await createFragmentGPUSession({gpu,capacity:48});if(!session)return report;
  const bodies=[{id:17,p:[12,.6,20],v:[1,0,.5],radius:.3,invMass:2,drag:.55},{id:29,p:[12.4,.6,20],v:[-1,0,0],radius:.3,invMass:1,drag:.68}];
  const first=await session.step(bodies,3),packed=packFragmentGPU(bodies),expected=terrainPipelineReference(packed.state,3,4,packed.rest,fragmentActiveGraph),parity=compareGPUResult(first.raw.bodies,expected.bodies,.001),restParity=compareGPUResult(first.raw.rest,expected.rest,.001);
  // Remove one live mesh and add another while reusing the same buffers.
  const changed=[first.bodies[1],{...bodies[0],id:41,p:[14,.8,20]}],second=await session.step(changed,2),next=packFragmentGPU(changed),expected2=terrainPipelineReference(next.state,2,4,next.rest,fragmentActiveGraph),ch=compareGPUResult(second.raw.bodies,expected2.bodies,.001);
  const pass=parity.pass&&restParity.pass&&ch.pass&&second.bodies.map(b=>b.id).join(',')==='29,41';
  return {...report,status:pass?'verified':'parity-failed',rows:[{pass,parity,restParity,changedParity:ch,metrics:second.stats}]};
 }catch(e){return {...report,status:'failed',error:String(e?.message??e)};}
 finally{session?.dispose();}
}

// Surface displacement projection: four CPU-managed elastic modes, one GPU
// invocation per mesh vertex. Not the tetrahedral volume solver.
export function packSurfaceModes(rest,modes){
 if(!Array.isArray(rest)||rest.length<1||rest.length>65536||!rest.every(p=>p.length===3&&p.every(Number.isFinite))||modes.length>4)throw Error('invalid elastic surface');
 const weights=new Float32Array(rest.length*4),amplitudes=new Float32Array(16);
 modes.forEach((m,j)=>{
  if(m.dir.length!==3||m.weights.length!==rest.length||![...m.dir,m.x].every(Number.isFinite)||!m.weights.every(w=>Number.isFinite(w)&&w>=0&&w<=1))throw Error('invalid surface mode');
  amplitudes.set([...m.dir,m.x],j*4);for(let i=0;i<rest.length;i++)weights[i*4+j]=m.weights[i];
 });
 return {weights,amplitudes};
}
export function surfaceProjectionReference(rest,modes){
 const {weights,amplitudes}=packSurfaceModes(rest,modes),out=new Float32Array(rest.length*4);
 for(let i=0;i<rest.length;i++){
  const d=[0,0,0];for(let j=0;j<4;j++)for(let k=0;k<3;k++)d[k]+=amplitudes[j*4+k]*amplitudes[j*4+3]*weights[i*4+j];
  const scale=Math.min(1,.16/(Math.hypot(...d)||1));
  out.set([...rest[i].map((x,k)=>x+d[k]*scale),0],i*4);
 }
 return out;
}
export const SURFACE_PROJECTION_WGSL=`
struct Modes { values:array<vec4<f32>,4> }
@group(0) @binding(0) var<storage,read> rest:array<vec4<f32>>;
@group(0) @binding(1) var<storage,read> weights:array<vec4<f32>>;
@group(0) @binding(2) var<uniform> modes:Modes;
@group(0) @binding(3) var<storage,read_write> output:array<vec4<f32>>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id:vec3<u32>){
 let i=id.x;if(i>=arrayLength(&rest)){return;}
 var d=vec3<f32>(0.0);
 for(var j=0u;j<4u;j++){let m=modes.values[j];d+=m.xyz*(m.w*weights[i][j]);}
 let len=length(d);if(len>0.16){d*=0.16/len;}
 output[i]=vec4<f32>(rest[i].xyz+d,0.0);
}
`;
export async function createSurfaceGPUSession(rest,{gpu=globalThis.navigator?.gpu,manager=getGameplayGPUManager(gpu)}={}){
 if(!gpuCapability(gpu).available)return null;
 packSurfaceModes(rest,[]);
 const size=rest.length*16,buffers=[];let device=null,lease=null,disposed=false,busy=false;
 const dispose=()=>{if(disposed)return;disposed=true;for(const b of buffers)b.destroy();lease?.release();};
 try{
  lease=await manager?.acquire();if(!lease)return null;
  device=lease.device;
  const U=globalThis.GPUBufferUsage,M=globalThis.GPUMapMode;if(!U||!M)throw Error('WebGPU constants unavailable');
  if(size>device.limits.maxStorageBufferBindingSize||Math.ceil(rest.length/64)>device.limits.maxComputeWorkgroupsPerDimension)throw Error('surface device limits exceeded');
  const module=device.createShaderModule({code:SURFACE_PROJECTION_WGSL});
  if(module.getCompilationInfo){const info=await module.getCompilationInfo();if(info.messages.some(m=>m.type==='error'))throw Error('surface WGSL compilation failed');}
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}});
  const alloc=(size,usage)=>{lease.reserve(size);const b=device.createBuffer({size,usage});buffers.push(b);return b;};
  const base=alloc(size,U.STORAGE|U.COPY_DST),weights=alloc(size,U.STORAGE|U.COPY_DST),modes=alloc(64,U.UNIFORM|U.COPY_DST),out=alloc(size,U.STORAGE|U.COPY_SRC),read=alloc(size,U.COPY_DST|U.MAP_READ);
  const data=new Float32Array(rest.length*4);rest.forEach((p,i)=>data.set(p,i*4));device.queue.writeBuffer(base,0,data);
  const bind=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[base,weights,modes,out].map((buffer,binding)=>({binding,resource:{buffer}}))});
  async function project(input){
   if(disposed||lease.isLost()||busy)throw Error('surface GPU unavailable or busy');
   const packed=packSurfaceModes(rest,input);busy=true;
   try{
    device.queue.writeBuffer(weights,0,packed.weights);device.queue.writeBuffer(modes,0,packed.amplitudes);
    const encoder=device.createCommandEncoder(),p=encoder.beginComputePass();p.setPipeline(pipeline);p.setBindGroup(0,bind);p.dispatchWorkgroups(Math.ceil(rest.length/64));p.end();
    encoder.copyBufferToBuffer(out,0,read,0,size);device.queue.submit([encoder.finish()]);
    await read.mapAsync(M.READ);let state;try{state=new Float32Array(read.getMappedRange()).slice();}finally{read.unmap();}
    if(disposed||lease.isLost()||!state.every(Number.isFinite)||rest.some((p,i)=>Math.hypot(...p.map((x,k)=>state[i*4+k]-x))>.16001))throw Error('surface GPU safety gate failed');
    return state;
   }finally{busy=false;}
  }
  return {project:(...args)=>lease.run('surface',Math.max(1,Math.ceil(rest.length/64)),()=>project(...args)),dispose};
 }catch(e){dispose();throw e;}
}
export async function probeGameplaySurfaceGPU({gpu=globalThis.navigator?.gpu}={}){
 const report={backend:'cpu',status:'unavailable',rows:[]};let session;
 try{
  const rest=Array.from({length:357},(_,i)=>[(i%17)*.02,Math.floor(i/17)*.03,0]),weights=rest.map((_,i)=>i/356);
  session=await createSurfaceGPUSession(rest,{gpu});if(!session)return report;
  const cases=[[{dir:[1,0,0],x:.3,weights}],[{dir:[1,0,0],x:.1,weights},{dir:[0,-1,0],x:.2,weights}],[]];
  const rows=[];
  for(const modes of cases){const actual=await session.project(modes),parity=compareGPUResult(actual,surfaceProjectionReference(rest,modes),1e-5);rows.push({...parity,vertices:rest.length,modes:modes.length});}
  return {...report,status:rows.every(r=>r.pass)?'verified':'parity-failed',rows};
 }catch(e){return {...report,status:'failed',error:String(e?.message??e)};}
 finally{session?.dispose();}
}

// Linear shallow-water waves on a closed rectangular basin, with staggered
// face velocities and conservative flux divergence. Small perturbations only:
// no wet/dry fronts, breaking waves, turbulence or three-dimensional flow.
export function makeFluidGrid(cols=64,rows=64,amplitude=.05){
 if(!Number.isInteger(cols)||!Number.isInteger(rows)||cols<4||rows<4||cols>256||rows>256||!Number.isFinite(amplitude)||amplitude<0||amplitude>.1)throw Error('invalid fluid grid');
 const dx=.2,depth=.6,gravity=9.81,dt=GPU_DT,damping=.998,state=new Float32Array(cols*rows*4);
 for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
  const r2=((x-(cols-1)/2)**2+(y-(rows-1)/2)**2)/9;
  state[(y*cols+x)*4]=amplitude*Math.exp(-r2);
 }
 return {cols,rows,dx,depth,gravity,dt,damping,state};
}
function validateFluid(f,steps){
 if(!Number.isInteger(f.cols)||!Number.isInteger(f.rows)||f.cols<4||f.rows<4||f.cols>256||f.rows>256||!(f.state instanceof Float32Array)||f.state.length!==f.cols*f.rows*4||!f.state.every(Number.isFinite)||!Number.isInteger(steps)||steps<1||steps>240||![f.dx,f.depth,f.gravity,f.dt,f.damping].every(Number.isFinite)||f.dx<=0||f.depth<=0||f.gravity<=0||f.dt<=0||f.damping<0||f.damping>1||Math.sqrt(2*f.gravity*f.depth)*f.dt/f.dx>=1)throw Error('invalid fluid state or CFL');
}
export function fluidReference(f,steps=120){
 validateFluid(f,steps);
 let a=f.state.slice(),b=new Float32Array(a.length);
 const {cols,rows}=f,pressure=f.gravity*f.dt/f.dx,flux=f.depth*f.dt/f.dx;
 for(let step=0;step<steps;step++){
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
   const i=(y*cols+x)*4,h=a[i];
   b[i]=h;b[i+1]=x+1<cols?(a[i+1]-pressure*(a[i+4]-h))*f.damping:0;
   b[i+2]=y+1<rows?(a[i+2]-pressure*(a[i+cols*4]-h))*f.damping:0;b[i+3]=0;
  }
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
   const i=(y*cols+x)*4,left=x?b[i-3]:0,down=y?b[i-cols*4+2]:0;
   a[i]=b[i]-flux*(b[i+1]-left+b[i+2]-down);a[i+1]=b[i+1];a[i+2]=b[i+2];a[i+3]=0;
  }
 }
 return a;
}
export function fluidMetrics(f,state=f.state){
 let mass=0,energy=0,maxWave=0,maxSpeed=0,minDepth=Infinity,boundaryFlux=0;
 for(let y=0;y<f.rows;y++)for(let x=0;x<f.cols;x++){
  const i=(y*f.cols+x)*4,h=state[i],u=state[i+1],v=state[i+2];
  mass+=h*f.dx*f.dx;energy+=(f.gravity*h*h+f.depth*(u*u+v*v))*.5*f.dx*f.dx;
  maxWave=Math.max(maxWave,Math.abs(h));maxSpeed=Math.max(maxSpeed,Math.hypot(u,v));minDepth=Math.min(minDepth,f.depth+h);
  if(x===f.cols-1)boundaryFlux=Math.max(boundaryFlux,Math.abs(u));
  if(y===f.rows-1)boundaryFlux=Math.max(boundaryFlux,Math.abs(v));
 }
 return {finite:state.every(Number.isFinite),mass,energy,maxWave,maxSpeed,minDepth,boundaryFlux};
}
export const FLUID_WGSL=`
struct Config { cols:u32,rows:u32,pressure:f32,flux:f32,damping:f32,pad0:f32,pad1:f32,pad2:f32 }
@group(0) @binding(0) var<storage,read> source:array<vec4<f32>>;
@group(0) @binding(1) var<storage,read_write> outputState:array<vec4<f32>>;
@group(0) @binding(2) var<uniform> cfg:Config;
@compute @workgroup_size(64)
fn velocity(@builtin(global_invocation_id) id:vec3<u32>){
 let i=id.x;if(i>=arrayLength(&source)){return;}
 let x=i%cfg.cols;let y=i/cfg.cols;let a=source[i];var u=0.0;var v=0.0;
 if(x+1u<cfg.cols){u=(a.y-cfg.pressure*(source[i+1u].x-a.x))*cfg.damping;}
 if(y+1u<cfg.rows){v=(a.z-cfg.pressure*(source[i+cfg.cols].x-a.x))*cfg.damping;}
 outputState[i]=vec4<f32>(a.x,u,v,0.0);
}
@compute @workgroup_size(64)
fn heightUpdate(@builtin(global_invocation_id) id:vec3<u32>){
 let i=id.x;if(i>=arrayLength(&source)){return;}
 let x=i%cfg.cols;let y=i/cfg.cols;let a=source[i];var left=0.0;var down=0.0;
 if(x>0u){left=source[i-1u].y;}
 if(y>0u){down=source[i-cfg.cols].z;}
 outputState[i]=vec4<f32>(a.x-cfg.flux*(a.y-left+a.z-down),a.y,a.z,0.0);
}
`;
export async function probeFluidGPU({gpu=globalThis.navigator?.gpu,grids=[[32,32],[64,64]],steps=120,signal}={}){
 const report={backend:'cpu',status:'unavailable',scope:'linear shallow-water closed basin; no wet/dry fronts or 3D flow',rows:[]};
 if(!gpuCapability(gpu).available)return report;
 if(signal?.aborted)return {...report,status:'cancelled'};
 let device=null;
 try{
  const adapter=await gpu.requestAdapter();if(!adapter)return {...report,status:'no-adapter'};
  device=await adapter.requestDevice();
  const U=globalThis.GPUBufferUsage,M=globalThis.GPUMapMode;if(!U||!M)throw Error('WebGPU constants unavailable');
  const module=device.createShaderModule({code:FLUID_WGSL});
  if(module.getCompilationInfo){const info=await module.getCompilationInfo();if(info.messages.some(m=>m.type==='error'))throw Error(info.messages.filter(m=>m.type==='error').map(m=>m.message).join('; '));}
  const compile=entryPoint=>device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint}});
  const velocity=await compile('velocity'),height=await compile('heightUpdate');
  for(const [cols,rows] of grids){
   if(signal?.aborted)return {...report,status:'cancelled'};
   const f=makeFluidGrid(cols,rows),expected=fluidReference(f,steps),size=f.state.byteLength,groups=Math.ceil(cols*rows/64),buffers=[];
   if(size>device.limits.maxStorageBufferBindingSize||groups>device.limits.maxComputeWorkgroupsPerDimension)throw Error('fluid device limits exceeded');
   const alloc=(size,usage)=>{const b=device.createBuffer({size,usage});buffers.push(b);return b;};
   try{
    const a=alloc(size,U.STORAGE|U.COPY_DST|U.COPY_SRC),b=alloc(size,U.STORAGE),config=alloc(32,U.UNIFORM|U.COPY_DST),read=alloc(size,U.COPY_DST|U.MAP_READ);
    const data=new ArrayBuffer(32),view=new DataView(data);
    view.setUint32(0,cols,true);view.setUint32(4,rows,true);view.setFloat32(8,f.gravity*f.dt/f.dx,true);view.setFloat32(12,f.depth*f.dt/f.dx,true);view.setFloat32(16,f.damping,true);
    device.queue.writeBuffer(a,0,f.state);device.queue.writeBuffer(config,0,data);
    const bind=(p,bs)=>device.createBindGroup({layout:p.getBindGroupLayout(0),entries:bs.map((buffer,binding)=>({binding,resource:{buffer}}))});
    const vb=bind(velocity,[a,b,config]),hb=bind(height,[b,a,config]);
    const encoder=device.createCommandEncoder();
    const pass=(p,b)=>{const c=encoder.beginComputePass();c.setPipeline(p);c.setBindGroup(0,b);c.dispatchWorkgroups(groups);c.end();};
    for(let i=0;i<steps;i++){pass(velocity,vb);pass(height,hb);}
    encoder.copyBufferToBuffer(a,0,read,0,size);device.queue.submit([encoder.finish()]);
    await read.mapAsync(M.READ);let actual;try{actual=new Float32Array(read.getMappedRange()).slice();}finally{read.unmap();}
    const parity=compareGPUResult(actual,expected,1e-5),before=fluidMetrics(f),after=fluidMetrics(f,actual),massError=Math.abs(after.mass-before.mass);
    const passGate=parity.pass&&after.finite&&after.minDepth>0&&after.boundaryFlux===0&&massError<1e-5&&after.energy<=before.energy*1.1;
    report.rows.push({cols,rows,cells:cols*rows,steps,dispatches:steps*2,massError,before,after,...parity,pass:passGate});
   }finally{for(const b of buffers)b.destroy();}
  }
  report.status=report.rows.length&&report.rows.every(r=>r.pass)?'verified':'parity-failed';return report;
 }catch(e){return {...report,status:signal?.aborted?'cancelled':'failed',error:String(e?.message??e)};}
 finally{device?.destroy();}
}

// Zero-volume-change local ripple: lift at a contact cell, depress its
// four neighbors. Boundary cells use only existing neighbors.
export function fluidImpulse(f,state,x,y,strength=.012){
 if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=f.cols||y>=f.rows||!Number.isFinite(strength)||strength<0||strength>.02||state.length!==f.cols*f.rows*4)return false;
 const i=(y*f.cols+x)*4,neighbors=[];
 if(x>0)neighbors.push(i-4);if(x+1<f.cols)neighbors.push(i+4);
 if(y>0)neighbors.push(i-f.cols*4);if(y+1<f.rows)neighbors.push(i+f.cols*4);
 if(Math.abs(state[i]+strength)>.1||neighbors.some(j=>Math.abs(state[j]-strength/neighbors.length)>.1))return false;
 state[i]+=strength;for(const j of neighbors)state[j]-=strength/neighbors.length;
 return true;
}
export async function createFluidGPUSession(f,{gpu=globalThis.navigator?.gpu,manager=getGameplayGPUManager(gpu)}={}){
 if(!gpuCapability(gpu).available)return null;
 validateFluid(f,1);
 let device=null,lease=null,disposed=false,busy=false;const buffers=[];
 const dispose=()=>{if(disposed)return;disposed=true;for(const b of buffers)b.destroy();lease?.release();};
 try{
  lease=await manager?.acquire();if(!lease)return null;
  device=lease.device;
  const U=globalThis.GPUBufferUsage,M=globalThis.GPUMapMode;if(!U||!M)throw Error('WebGPU constants unavailable');
  const module=device.createShaderModule({code:FLUID_WGSL});
  if(module.getCompilationInfo){const info=await module.getCompilationInfo();if(info.messages.some(m=>m.type==='error'))throw Error('fluid WGSL compilation failed');}
  const compile=entryPoint=>device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint}});
  const velocity=await compile('velocity'),height=await compile('heightUpdate'),size=f.state.byteLength,groups=Math.ceil(f.cols*f.rows/64);
  if(size>device.limits.maxStorageBufferBindingSize||groups>device.limits.maxComputeWorkgroupsPerDimension)throw Error('fluid device limits exceeded');
  const alloc=(size,usage)=>{lease.reserve(size);const b=device.createBuffer({size,usage});buffers.push(b);return b;};
  const a=alloc(size,U.STORAGE|U.COPY_DST|U.COPY_SRC),b=alloc(size,U.STORAGE),config=alloc(32,U.UNIFORM|U.COPY_DST),read=alloc(size,U.COPY_DST|U.MAP_READ);
  const data=new ArrayBuffer(32),v=new DataView(data);
  v.setUint32(0,f.cols,true);v.setUint32(4,f.rows,true);v.setFloat32(8,f.gravity*f.dt/f.dx,true);v.setFloat32(12,f.depth*f.dt/f.dx,true);v.setFloat32(16,f.damping,true);
  device.queue.writeBuffer(config,0,data);
  const bind=(p,bs)=>device.createBindGroup({layout:p.getBindGroupLayout(0),entries:bs.map((buffer,binding)=>({binding,resource:{buffer}}))});
  const vb=bind(velocity,[a,b,config]),hb=bind(height,[b,a,config]);
  async function step(state,steps){
   if(disposed||busy||lease.isLost())throw Error('fluid session unavailable or busy');
   validateFluid({...f,state},steps);if(steps>6)throw Error('fluid batch too large');
   busy=true;
   try{
    device.queue.writeBuffer(a,0,state);const encoder=device.createCommandEncoder();
    const pass=(p,b)=>{const c=encoder.beginComputePass();c.setPipeline(p);c.setBindGroup(0,b);c.dispatchWorkgroups(groups);c.end();};
    for(let i=0;i<steps;i++){pass(velocity,vb);pass(height,hb);}
    encoder.copyBufferToBuffer(a,0,read,0,size);device.queue.submit([encoder.finish()]);
    await read.mapAsync(M.READ);let actual;try{actual=new Float32Array(read.getMappedRange()).slice();}finally{read.unmap();}
    const before=fluidMetrics(f,state),after=fluidMetrics(f,actual);
    if(disposed||lease.isLost()||!after.finite||after.minDepth<=0||after.boundaryFlux!==0||after.maxWave>.2||Math.abs(after.mass-before.mass)>1e-5||after.energy>before.energy*1.15+1e-9)throw Error('fluid safety gate failed');
    return actual;
   }finally{busy=false;}
  }
  return {step:(...args)=>lease.run('fluid',(Number.isInteger(args[1])&&args[1]>=1&&args[1]<=6?args[1]:1)*2,()=>step(...args)),dispose};
 }catch(e){dispose();throw e;}
}
export async function probeGameplayFluidGPU({gpu=globalThis.navigator?.gpu}={}){
 const report={backend:'cpu',status:'unavailable',rows:[]};let s;
 try{
  const f=makeFluidGrid(32,32,0);s=await createFluidGPUSession(f,{gpu});if(!s)return report;
  const input=f.state.slice();fluidImpulse(f,input,1,2);const first=await s.step(input,3);
  fluidImpulse(f,first,15,16,.008);const second=await s.step(first,6),expected=fluidReference({...f,state:first},6),parity=compareGPUResult(second,expected,1e-5),metrics=fluidMetrics(f,second);
  const pass=parity.pass&&metrics.finite&&metrics.boundaryFlux===0&&Math.abs(metrics.mass)<1e-5&&metrics.maxWave>0;
  return {...report,status:pass?'verified':'parity-failed',rows:[{pass,parity,metrics}]};
 }catch(e){return {...report,status:'failed',error:String(e?.message??e)};}
 finally{s?.dispose();}
}
// Single-flight simulation driver; queued ripples are applied only to a
// new snapshot, never to the in-flight seed. CPU replays failed batches.
export function createHybridFluid(f,{open=createFluidGPUSession,clock=()=>globalThis.performance?.now()??Date.now()}={}){
 let state=f.state.slice(),session=null,backend='initializing',pending=null,disposed=false,reason=null,acc=0,steps=0,dropped=0,revision=0,impulses=[];
 function fallback(e){reason=String(e?.message??e);backend='cpu';session?.dispose();session=null;if(pending){state=fluidReference({...f,state:pending.state},pending.steps);steps+=pending.steps;revision++;pending=null;}}
 Promise.resolve().then(()=>open(f)).then(s=>{if(disposed||backend!=='initializing'){s?.dispose();return;}if(!s){fallback('WebGPU unavailable');return;}session=s;backend='gpu';},e=>{if(!disposed)fallback(e);});
 function disturb(x,y,strength=.012){
  if(disposed||impulses.length>=8||!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=f.cols||y>=f.rows||!Number.isFinite(strength)||strength<0||strength>.02)return false;
  impulses.push([x,y,strength]);return true;
 }
 function advance(dt){
  if(disposed)return;
  if(pending&&clock()-pending.start>250)fallback('fluid readback timeout');
  const total=acc+Math.max(0,Math.min(.05,Number.isFinite(dt)?dt:0));dropped+=Math.max(0,total-.05);acc=Math.min(.05,total);
  if(pending)return;
  const n=Math.min(6,Math.floor((acc+1e-10)/f.dt));if(!n)return;
  acc=Math.max(0,acc-n*f.dt);
  const seed=state.slice();for(const args of impulses)fluidImpulse(f,seed,...args);impulses=[];
  if(backend!=='gpu'){state=fluidReference({...f,state:seed},n);steps+=n;revision++;return;}
  const job={state:seed,steps:n,start:clock()},active=session;pending=job;
  Promise.resolve().then(()=>active.step(seed,n)).then(result=>{
   if(disposed||pending!==job)return;
   state=result;steps+=n;revision++;pending=null;
  },e=>{if(!disposed&&pending===job)fallback(e);});
 }
 return {advance,disturb,state:()=>state,revision:()=>revision,stats:()=>({backend,reason,pending:!!pending,steps,droppedSeconds:dropped,...fluidMetrics(f,state)}),dispose(){if(disposed)return;disposed=true;pending=null;impulses=[];session?.dispose();session=null;backend='disposed';}};
}

// Share one device among overlapping gameplay sessions. Each session owns
// its own buffers. A lost generation never poisons a replacement device.

// Frame-budgeted single-flight admission. Dispatch counts are work proxies,
// not measured GPU execution time. Age raises priority to avoid starvation.
export function createPhysicsScheduler({clock=()=>globalThis.performance?.now()??Date.now(),maxQueued=16}={}){
 let frame=0,averageMs=1000/60,budget=720,remaining=0,admitted=0,active=null,queue=[],sequence=0,submitted=0,completed=0,failed=0,cancelled=0,peakQueued=0,totalWaitMs=0,totalRunMs=0,scheduled=false;
 const priorities={ragdoll:5,cloth:4,fragments:3,surface:2,armor:2,fluid:1};
 const boosts=new Map();
 function defer(){if(scheduled)return;scheduled=true;Promise.resolve().then(()=>{scheduled=false;pump();});}
 function rank(job){return (priorities[job.kind]??0)+(boosts.get(job.kind)??0)+Math.max(0,frame-job.frame)*.5;}
 function pump(){
  if(active||!queue.length||frame===0)return;
  const ordered=[...queue].sort((a,b)=>rank(b)-rank(a)||a.id-b.id);
  const top=ordered[0];
  // Allow one oversized job per frame; never permanently exclude cloth.
  const job=admitted===0?top:ordered.find(j=>j.cost<=remaining);
  if(!job)return;
  queue.splice(queue.indexOf(job),1);remaining=Math.max(0,remaining-job.cost);admitted++;
  active=job;totalWaitMs+=Math.max(0,clock()-job.queuedAt);const start=clock();
  const finish=()=>{totalRunMs+=Math.max(0,clock()-start);active=null;defer();};
  // Retire ownership before resolving: a consumer may immediately submit its next batch.
  Promise.resolve().then(job.run).then(result=>{completed++;finish();job.resolve(result);},error=>{failed++;finish();job.reject(error);});
 }
 function enqueue(owner,kind,cost,run){
  if(!Number.isSafeInteger(cost)||cost<1||typeof run!=='function')return Promise.reject(Error('invalid physics work'));
  if(queue.length>=maxQueued)return Promise.reject(Error('physics queue full'));
  if(active?.owner===owner||queue.some(j=>j.owner===owner))return Promise.reject(Error('physics owner already pending'));
  return new Promise((resolve,reject)=>{queue.push({owner,kind,cost,run,resolve,reject,id:++sequence,frame,queuedAt:clock()});submitted++;peakQueued=Math.max(peakQueued,queue.length);defer();});
 }
 function beginFrame(dt){
  const ms=Math.max(0,Math.min(100,Number.isFinite(dt)?dt*1000:1000/60));
  if(ms>0)averageMs=averageMs*.85+ms*.15;
  frame++;budget=averageMs>33.3?160:averageMs>22?360:720;remaining=budget;admitted=0;defer();
 }
 function cancel(owner){
  const removed=queue.filter(j=>j.owner===owner);queue=queue.filter(j=>j.owner!==owner);
  for(const j of removed){cancelled++;j.reject(Error('physics session released'));}
 }
 function setBoost(kind,boost){if(Object.hasOwn(priorities,kind)&&Number.isFinite(boost))boosts.set(kind,Math.max(-2,Math.min(2,boost)));}
 return {enqueue,beginFrame,cancel,setBoost,stats:()=>({frame,averageFrameMs:averageMs,budgetDispatches:budget,remainingDispatches:remaining,queued:queue.length,active:active?.kind??null,submitted,completed,failed,cancelled,peakQueued,meanWaitMs:completed+failed?totalWaitMs/(completed+failed):0,meanRunMs:completed+failed?totalRunMs/(completed+failed):0})};
}
export function createGameplayGPUManager(gpu=globalThis.navigator?.gpu,{bufferBudgetBytes=32*1024*1024}={}){
 if(!Number.isSafeInteger(bufferBudgetBytes)||bufferBudgetBytes<1)throw Error('invalid GPU buffer budget');
 let scheduler=null,allocatedBytes=0,peakAllocatedBytes=0;
 let current=null,requests=0,created=0,destroyed=0,losses=0,activeLeases=0;
 function retire(entry){
  if(current===entry)current=null;
  if(entry.retired)return;
  entry.retired=true;
  if(entry.device&&!entry.lost){entry.device.destroy();destroyed++;}
 }
 async function acquire(){
  if(!gpuCapability(gpu).available)return null;
  if(!current){
   const entry={refs:0,device:null,lost:false,retired:false,promise:null};
   current=entry;requests++;
   entry.promise=Promise.resolve().then(async()=>{
    const adapter=await gpu.requestAdapter();if(!adapter)return null;
    const device=await adapter.requestDevice();entry.device=device;created++;
    device.lost?.then(()=>{
     if(entry.retired)return;
     entry.lost=true;losses++;if(current===entry)current=null;
    });
    return device;
   });
  }
  const entry=current;entry.refs++;activeLeases++;
  let released=false,reserved=0;const owner={};
  function release(){if(released)return;released=true;scheduler?.cancel(owner);allocatedBytes-=reserved;reserved=0;entry.refs--;activeLeases--;if(entry.refs===0)retire(entry);}
  function reserve(bytes){if(released||entry.lost||!Number.isSafeInteger(bytes)||bytes<1||allocatedBytes+bytes>bufferBudgetBytes)throw Error('gameplay GPU buffer budget exceeded or lease unavailable');reserved+=bytes;allocatedBytes+=bytes;peakAllocatedBytes=Math.max(peakAllocatedBytes,allocatedBytes);}
  function run(kind,cost,work){const execute=()=>{if(released||entry.lost||entry.retired)throw Error('gameplay GPU lease unavailable');return work();};return scheduler?scheduler.enqueue(owner,kind,cost,execute):Promise.resolve().then(execute);}
  try{
   const device=await entry.promise;
   if(!device||entry.lost||entry.retired){release();return null;}
   return {device,release,reserve,run,isLost:()=>released||entry.lost||entry.retired};
  }catch(e){release();throw e;}
 }
 return {acquire,enableScheduling(){scheduler??=createPhysicsScheduler();},beginFrame(dt){scheduler?.beginFrame(dt);},setBoost(kind,boost){scheduler?.setBoost(kind,boost);},stats:()=>({requests,created,destroyed,losses,activeLeases,currentLeases:current?.refs??0,ready:!!current?.device&&!current.lost&&!current.retired,allocatedBufferBytes:allocatedBytes,peakAllocatedBufferBytes:peakAllocatedBytes,bufferBudgetBytes,scheduler:scheduler?.stats()??null})};
}
const gameplayGPUManagers=new WeakMap();
export function getGameplayGPUManager(gpu=globalThis.navigator?.gpu){
 if(!gpuCapability(gpu).available)return null;
 let manager=gameplayGPUManagers.get(gpu);
 if(!manager){manager=createGameplayGPUManager(gpu);gameplayGPUManagers.set(gpu,manager);}
 return manager;
}
export function gameplayGPUStats(gpu=globalThis.navigator?.gpu){
 return gpuCapability(gpu).available?gameplayGPUManagers.get(gpu)?.stats()??null:null;
}
export async function probeSharedGameplayGPU({gpu=globalThis.navigator?.gpu}={}){
 const report={backend:'cpu',status:'unavailable',rows:[]};
 const manager=createGameplayGPUManager(gpu);let surface=null,fluid=null;
 try{
  const f=makeFluidGrid(16,16,0),rest=[[0,0,0],[1,0,0]],modes=[{dir:[0,1,0],x:.03,weights:[1,0]}];
  // allSettled ensures that even a partially failed initialization is released.
  const sessions=await Promise.allSettled([createSurfaceGPUSession(rest,{gpu,manager}),createFluidGPUSession(f,{gpu,manager})]);
  if(sessions[0].status==='fulfilled')surface=sessions[0].value;
  if(sessions[1].status==='fulfilled')fluid=sessions[1].value;
  if(sessions.some(x=>x.status==='rejected'))throw Error('shared session initialization failed');
  if(!surface||!fluid)return report;
  const before=manager.stats(),input=f.state.slice();fluidImpulse(f,input,3,3);
  const [projected,wave]=await Promise.all([surface.project(modes),fluid.step(input,3)]);
  const p=compareGPUResult(projected,surfaceProjectionReference(rest,modes),1e-5);
  const w=compareGPUResult(wave,fluidReference({...f,state:input},3),1e-5);
  surface.dispose();surface=null;const mid=manager.stats();
  const next=await fluid.step(wave,3),continuation=compareGPUResult(next,fluidReference({...f,state:wave},3),1e-5);
  fluid.dispose();fluid=null;const end=manager.stats();
  const pass=p.pass&&w.pass&&continuation.pass&&before.created===1&&before.activeLeases===2&&mid.destroyed===0&&mid.activeLeases===1&&end.destroyed===1&&end.activeLeases===0;
  return {...report,status:pass?'verified':'parity-failed',rows:[{pass,before,mid,end,surface:p,fluid:w,continuation}]};
 }catch(e){return {...report,status:'failed',error:String(e?.message??e)};}
 finally{surface?.dispose();fluid?.dispose();}
}

// Cosmetic cadence controller: fixed solver steps are unchanged. Near
// updates are per frame; distant updates are batched, never enlarged.
export function createPhysicsLOD({near=8,far=20}={}){
 if(!Number.isFinite(near)||!Number.isFinite(far)||near<1||far<=near+2)throw Error('invalid LOD distances');
 let level='near',elapsed=0,updates=0,deferred=0,dropped=0;
 function sample(dt,distance,averageMs=1000/60,force=false){
  const d=Number.isFinite(distance)?Math.max(0,distance):Infinity;
  // Two-metre hysteresis avoids repeated tier switching near thresholds.
  if(level==='near'&&d>near+1)level=d>far+1?'far':'mid';
  else if(level==='mid'){if(d<near-1)level='near';else if(d>far+1)level='far';}
  else if(level==='far'&&d<far-1)level=d<near-1?'near':'mid';
  const input=Math.max(0,Math.min(.05,Number.isFinite(dt)?dt:0)),total=elapsed+input;
  dropped+=Math.max(0,total-.1);elapsed=Math.min(.1,total);
  const interval=level==='near'?0:level==='mid'&&averageMs<=22?1/30:1/20;
  if(!force&&elapsed+1e-10<interval){deferred++;return 0;}
  const batch=Math.min(.05,elapsed);elapsed=Math.max(0,elapsed-batch);
  if(batch>0)updates++;return batch;
 }
 function reset(){level='near';elapsed=0;updates=0;deferred=0;dropped=0;}
 return {sample,reset,stats:()=>({level,updates,deferred,queuedSeconds:elapsed,droppedSeconds:dropped})};
}
export async function probeScheduledGameplayGPU({gpu=globalThis.navigator?.gpu}={}){
 const report={backend:'cpu',status:'unavailable',rows:[]};
 const manager=createGameplayGPUManager(gpu);let fluid=null,surface=null;
 try{
  const f=makeFluidGrid(16,16,0),rest=[[0,0,0],[1,0,0]],modes=[{dir:[0,1,0],x:.03,weights:[1,0]}];
  const sessions=await Promise.allSettled([createFluidGPUSession(f,{gpu,manager}),createSurfaceGPUSession(rest,{gpu,manager})]);
  if(sessions[0].status==='fulfilled')fluid=sessions[0].value;
  if(sessions[1].status==='fulfilled')surface=sessions[1].value;
  if(sessions.some(x=>x.status==='rejected'))throw Error('scheduled initialization failed');
  if(!fluid||!surface)return report;
  manager.enableScheduling();
  const input=f.state.slice();fluidImpulse(f,input,3,3);
  const order=[];
  const a=fluid.step(input,3).then(v=>{order.push('fluid');return v;});
  const b=surface.project(modes).then(v=>{order.push('surface');return v;});
  manager.beginFrame(1/60);
  const [wave,projected]=await Promise.all([a,b]);
  const p=compareGPUResult(projected,surfaceProjectionReference(rest,modes),1e-5),w=compareGPUResult(wave,fluidReference({...f,state:input},3),1e-5);
  const before=manager.stats();surface.dispose();surface=null;fluid.dispose();fluid=null;const after=manager.stats();
  const pass=p.pass&&w.pass&&order.join(',')==='surface,fluid'&&before.scheduler.completed===2&&before.created===1&&after.allocatedBufferBytes===0&&after.activeLeases===0;
  return {...report,status:pass?'verified':'parity-failed',rows:[{pass,order,before,after,surface:p,fluid:w}]};
 }catch(e){return {...report,status:'failed',error:String(e?.message??e)};}
 finally{surface?.dispose();fluid?.dispose();}
}

// Five-module contention test with persistent sessions and evolving inputs.
// Timings are end-to-end batch latencies, including queue wait and readback.
export function physicsLatencySummary(samples){
 if(!Array.isArray(samples)||!samples.length||!samples.every(v=>Number.isFinite(v)&&v>=0))throw Error('invalid latency samples');
 const sorted=[...samples].sort((a,b)=>a-b),at=p=>sorted[Math.max(0,Math.ceil(p*sorted.length)-1)];
 return {count:sorted.length,meanMs:sorted.reduce((a,b)=>a+b,0)/sorted.length,p50Ms:at(.5),p95Ms:at(.95),maxMs:sorted.at(-1)};
}
export async function probeUnifiedPhysicsStress({gpu=globalThis.navigator?.gpu,rounds=12,signal,now=()=>performance.now()}={}){
 const report={backend:'cpu',status:'unavailable',scope:'five gameplay sessions; synthetic frame pacing; no renderer or physical-GPU FPS measurement',rows:[]};
 if(!gpuCapability(gpu).available)return report;
 if(!Number.isInteger(rounds)||rounds<1||rounds>30)throw Error('invalid stress rounds');
 const manager=createGameplayGPUManager(gpu),sessions=[];
 let timer=null;
 try{
  if(signal?.aborted)return {...report,status:'cancelled'};
  const fluidFixture=makeFluidGrid(32,32,0),ragFixture=makeGPURagdoll(1,true,true,true),rest=Array.from({length:357},(_,i)=>[(i%17)*.02,Math.floor(i/17)*.03,0]),weights=rest.map((_,i)=>i/356);
  const init=now(),opened=await Promise.allSettled([
   createResidentClothGPU({gpu,manager}),
   createResidentRagdollGPU(ragFixture,{gpu,manager}),
   createFragmentGPUSession({gpu,manager,capacity:48}),
   createSurfaceGPUSession(rest,{gpu,manager}),
   createFluidGPUSession(fluidFixture,{gpu,manager})
  ]);
  for(const item of opened)if(item.status==='fulfilled'&&item.value)sessions.push(item.value);
  if(opened.some(x=>x.status==='rejected'))throw Error(opened.filter(x=>x.status==='rejected').map(x=>String(x.reason)).join('; '));
  if(sessions.length!==5)return report;
  const [cloth,ragdoll,fragments,surface,fluid]=sessions,initMs=now()-init;
  let clothState=cloth.fixture.state,ragState=ragFixture.state,water=fluidFixture.state.slice(),bodies=Array.from({length:48},(_,i)=>({id:i+1,p:[(i%8)*.7,.7+Math.floor(i/8)*.1,Math.floor(i/8)*.7],v:[.2,0,.1],radius:.25,invMass:1,drag:.65}));
  const timings=Object.fromEntries(['cloth','ragdoll','fragments','surface','fluid'].map(k=>[k,[]])),maxErrors={cloth:0,ragdoll:0,fragments:0,surface:0,fluid:0},budgets=new Set();
  let comparisons=0,failures=0,simSteps=0;
  const check=(kind,a,b,tolerance)=>{const p=compareGPUResult(a,b,tolerance);comparisons++;if(!p.pass)failures++;maxErrors[kind]=p.maxError===null?Infinity:Math.max(maxErrors[kind],p.maxError);};
  const timed=(kind,run)=>{const start=now();return run().then(x=>{timings[kind].push(Math.max(0,now()-start));return x;});};
  manager.enableScheduling();
  const start=now();
  // Drive synthetic frames while browser GPU promises are pending. Use a
  // separate abort deadline so an admission or device regression cannot hang CI.
  let frameDt=1/60;
  const tick=()=>{manager.beginFrame(frameDt);budgets.add(manager.stats().scheduler.budgetDispatches);};
  timer=setInterval(tick,16);
  const work=(async()=>{
   for(let round=0;round<rounds;round++){
    if(signal?.aborted)throw Error('stress cancelled');
    const n=2,drive=round%2?.7:.3,accel=[round%2?2:-2,0,1],modes=[{dir:[0,1,0],x:.04+round*.002,weights}];
    frameDt=round<Math.ceil(rounds/3)?1/60:round<Math.ceil(rounds*2/3)?.03:.05;
    fluidImpulse(fluidFixture,water,3+round%12,8,.008);
    const packed=packFragmentGPU(bodies,48);
    const expected={cloth:clothReference({...cloth.fixture,state:clothState},n,5,drive,accel,true,true,simSteps),ragdoll:ragdollGPUReference({...ragFixture,state:ragState},n),fragments:terrainPipelineReference(packed.state,n,4,packed.rest,fragmentActiveGraph),surface:surfaceProjectionReference(rest,modes),fluid:fluidReference({...fluidFixture,state:water},n)};
    const jobs=[timed('fluid',()=>fluid.step(water,n)),timed('surface',()=>surface.project(modes)),timed('fragments',()=>fragments.step(bodies,n)),timed('cloth',()=>cloth.step(n,drive,accel)),timed('ragdoll',()=>ragdoll.step(n))];
    tick();
    const results=await Promise.allSettled(jobs);
    if(results.some(x=>x.status==='rejected'))throw Error(results.filter(x=>x.status==='rejected').map(x=>String(x.reason)).join('; '));
    const [w,s,b,c,r]=results.map(x=>x.value);
    check('fluid',w,expected.fluid,1e-5);check('surface',s,expected.surface,1e-5);check('fragments',b.raw.bodies,expected.fragments.bodies,.001);check('fragments',b.raw.rest,expected.fragments.rest,.001);check('cloth',c.state,expected.cloth,.001);check('ragdoll',r.state,expected.ragdoll,.025);
    water=w;bodies=b.bodies;clothState=c.state;ragState=r.state;simSteps+=n;
    if(c.steps!==simSteps||r.steps!==simSteps||bodies.length!==48||bodies.some((b,i)=>b.id!==i+1))failures++;
   }
  })();
  let deadline;
  try{await Promise.race([work,new Promise((_,reject)=>{deadline=setTimeout(()=>reject(Error('unified stress timeout')),60000);})]);}finally{clearTimeout(deadline);}
  clearInterval(timer);timer=null;
  const before=manager.stats(),elapsedMs=now()-start;
  for(const s of sessions.splice(0))s.dispose();
  const after=manager.stats(),latency=Object.fromEntries(Object.entries(timings).map(([k,v])=>[k,physicsLatencySummary(v)]));
  const pass=failures===0&&comparisons===rounds*6&&before.created===1&&before.activeLeases===5&&before.scheduler.completed===rounds*5&&before.scheduler.failed===0&&before.scheduler.queued===0&&after.activeLeases===0&&after.allocatedBufferBytes===0&&after.destroyed===1;
  return {...report,status:pass?'verified':'parity-failed',rows:[{pass,rounds,comparisons,failures,simSteps,initMs,elapsedMs,latency,maxErrors,budgets:[...budgets],before,after}]};
 }catch(e){return {...report,status:signal?.aborted?'cancelled':'failed',error:String(e?.message??e),manager:manager.stats()};}
 finally{if(timer!==null)clearInterval(timer);for(const s of sessions)s.dispose();}
}

// Resident armor broadphase: exact-size snapshots packed into a fixed
// capacity, with inactive slots far apart. CPU remains authoritative.
export function packArmorSpheres(spheres,capacity=64){
 if(!Number.isInteger(capacity)||capacity<1||capacity>256||spheres.length>capacity)throw Error('armor capacity exceeded');
 const data=new Float32Array(capacity*4);
 for(let i=0;i<capacity;i++){
  const p=spheres[i]??[10000+i*10,10000,10000,0];
  if(p.length!==4||!p.every(Number.isFinite)||p[3]<0||p[3]>1||p.slice(0,3).some(v=>Math.abs(v)>100)) {
   if(i<spheres.length)throw Error('invalid armor proxy');
  }
  data.set(p,i*4);
 }
 return data;
}
// Fixed-size contact table consumes the resident broadphase mask without
// CPU compaction or an intervening readback. Upper triangle only.
export const ARMOR_CONTACT_WGSL=`
@group(0) @binding(0) var<storage,read> spheres: array<vec4<f32>>;
@group(0) @binding(1) var<storage,read> masks: array<u32>;
@group(0) @binding(2) var<storage,read_write> contacts: array<vec4<f32>>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
 let n=arrayLength(&spheres);
 if(id.x>=n*n){return;}
 let i=id.x/n;
 let j=id.x%n;
 var c=vec4<f32>(0.0);
 if(j>i){
  let words=(n+31u)/32u;
  if((masks[i*words+j/32u] & (1u<<(j%32u)))!=0u){
   let a=spheres[i];
   let b=spheres[j];
   let delta=b.xyz-a.xyz;
   let dist=length(delta);
   let r=a.w+b.w;
   if(dist<r){
    var normal=vec3<f32>(1.0,0.0,0.0);
    if(dist>1e-8){normal=delta/dist;}
    c=vec4<f32>(normal,r-dist);
   }
  }
 }
 contacts[id.x]=c;
}
`;
export function armorContactTableReference(data){
 const n=data.length/4;
 const {pairs}=compactBroadphase(broadphaseReference(data),n,n*(n-1)/2);
 const values=narrowphaseReference(data,pairs),out=new Float32Array(n*n*4);
 for(let k=0;k<pairs.length;k+=2)out.set(values.subarray(k*2,k*2+4),(pairs[k]*n+pairs[k+1])*4);
 return out;
}
// One invocation per part: gather bounded contact velocity changes from
// a frozen velocity snapshot, avoiding atomics and write races.
export const ARMOR_IMPULSE_WGSL=`
@group(0) @binding(0) var<storage,read> contacts: array<vec4<f32>>;
@group(0) @binding(1) var<storage,read> motion: array<vec4<f32>>;
@group(0) @binding(2) var<uniform> settings: vec4<f32>;
@group(0) @binding(3) var<storage,read_write> result: array<vec4<f32>>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
 let i=id.x;
 let n=arrayLength(&motion);
 if(i>=n){return;}
 let a=motion[i];
 var delta=vec3<f32>(0.0);
 var count=0.0;
 if(a.w>0.0){
  for(var j=0u;j<n;j++){
   let b=motion[j];
   if(i==j || b.w<=0.0 || a.w==b.w){continue;}
   let c=contacts[min(i,j)*n+max(i,j)];
   if(c.w<=0.008){continue;}
   let normal=select(c.xyz,-c.xyz,i<j);
   let v=a.xyz-b.xyz;
   let vn=dot(v,normal);
   let impulse=clamp(-1.1*vn+0.2*min(c.w,0.025)/settings.x,0.0,1.5);
   let tangent=v-normal*vn;
   let speed=length(tangent);
   let friction=min(speed,0.35*impulse);
   delta+=normal*impulse;
   if(speed>1e-8){delta-=tangent*(friction/speed);}
   count+=1.0;
  }
 }
 let speed=length(delta);
 if(speed>1.5){delta*=1.5/speed;}
 result[i]=vec4<f32>(delta,count);
}
`;
export function packArmorMotion(motion,capacity,dt){
 if(!Array.isArray(motion)||motion.length>capacity)throw Error('invalid armor motion');
 const data=new Float32Array(capacity*4);
 for(let i=0;i<motion.length;i++){
  const p=motion[i];
  if(p.length!==4||!p.every(Number.isFinite)||!Number.isInteger(p[3])||p[3]<1||p[3]>256||p.slice(0,3).some(v=>Math.abs(v)>1000))throw Error('invalid armor velocity or group');
  data.set(p,i*4);
 }
 return {data,settings:new Float32Array([Math.max(1/120,Math.min(.25,Number.isFinite(dt)?dt:1/60)),0,0,0])};
}
export function armorImpulseReference(table,motion,dt){
 const n=motion.length/4,out=new Float32Array(n*4),h=Math.max(1/120,Math.min(.25,dt));
 if(table.length!==n*n*4)throw Error('invalid armor contact table');
 for(let i=0;i<n;i++){
  if(!motion[i*4+3])continue;
  let delta=[0,0,0],count=0;
  for(let j=0;j<n;j++){
   if(i===j||!motion[j*4+3]||motion[i*4+3]===motion[j*4+3])continue;
   const k=(Math.min(i,j)*n+Math.max(i,j))*4,depth=table[k+3];
   if(depth<=.008)continue;
   const normal=Array.from(table.subarray(k,k+3),x=>i<j?-x:x);
   const v=normal.map((_,k)=>motion[i*4+k]-motion[j*4+k]);
   const vn=v.reduce((s,x,k)=>s+x*normal[k],0),impulse=Math.max(0,Math.min(1.5,-1.1*vn+.2*Math.min(depth,.025)/h));
   const tangent=v.map((x,k)=>x-normal[k]*vn),speed=Math.hypot(...tangent),friction=Math.min(speed,.35*impulse);
   delta=delta.map((x,k)=>x+normal[k]*impulse-(speed>1e-8?tangent[k]*friction/speed:0));count++;
  }
  const speed=Math.hypot(...delta);if(speed>1.5)delta=delta.map(x=>x*1.5/speed);
  out.set([...delta,count],i*4);
 }
 return out;
}
export async function createArmorBroadphaseGPU({gpu=globalThis.navigator?.gpu,manager=getGameplayGPUManager(gpu),capacity=64,contacts=false,solver=false}={}){
 if(solver&&!contacts)throw Error('armor solver requires contacts');
 if(!gpuCapability(gpu).available)return null;
 packArmorSpheres([],capacity);
 let lease=null,disposed=false,busy=false;const buffers=[];
 const dispose=()=>{if(disposed)return;disposed=true;for(const b of buffers)b.destroy();lease?.release();};
 try{
  lease=await manager?.acquire();if(!lease)return null;
  const device=lease.device,U=globalThis.GPUBufferUsage,M=globalThis.GPUMapMode;
  const words=Math.ceil(capacity/32),size=capacity*words*4,groups=Math.ceil(capacity*words/64),contactBytes=contacts?capacity*capacity*16:0,contactGroups=contacts?Math.ceil(capacity*capacity/64):0,solverBytes=solver?capacity*16:0,solverGroups=solver?Math.ceil(capacity/64):0;
  if(!U||!M||Math.max(size,capacity*16,contactBytes)>device.limits.maxStorageBufferBindingSize||Math.max(groups,contactGroups)>device.limits.maxComputeWorkgroupsPerDimension)throw Error('armor GPU limits exceeded');
  const module=device.createShaderModule({code:BROADPHASE_WGSL});
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}});
  const alloc=(size,usage)=>{lease.reserve(size);const b=device.createBuffer({size,usage});buffers.push(b);return b;};
  const input=alloc(capacity*16,U.STORAGE|U.COPY_DST),output=alloc(size,U.STORAGE|U.COPY_SRC),read=alloc(size+contactBytes+solverBytes,U.COPY_DST|U.MAP_READ);
  const bind=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[input,output].map((buffer,binding)=>({binding,resource:{buffer}}))});
  let narrow=null,narrowBind=null,contactBuffer=null;
  if(contacts){
   const shader=device.createShaderModule({code:ARMOR_CONTACT_WGSL});
   narrow=await device.createComputePipelineAsync({layout:'auto',compute:{module:shader,entryPoint:'main'}});
   contactBuffer=alloc(contactBytes,U.STORAGE|U.COPY_SRC);
   narrowBind=device.createBindGroup({layout:narrow.getBindGroupLayout(0),entries:[input,output,contactBuffer].map((buffer,binding)=>({binding,resource:{buffer}}))});
  }
  let solvePipeline=null,solveBind=null,motionBuffer=null,settingsBuffer=null,solvedBuffer=null;
  if(solver){
   const shader=device.createShaderModule({code:ARMOR_IMPULSE_WGSL});
   solvePipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module:shader,entryPoint:'main'}});
   motionBuffer=alloc(solverBytes,U.STORAGE|U.COPY_DST);settingsBuffer=alloc(16,U.UNIFORM|U.COPY_DST);solvedBuffer=alloc(solverBytes,U.STORAGE|U.COPY_SRC);
   solveBind=device.createBindGroup({layout:solvePipeline.getBindGroupLayout(0),entries:[contactBuffer,motionBuffer,settingsBuffer,solvedBuffer].map((buffer,binding)=>({binding,resource:{buffer}}))});
  }
  async function execute(data,motion){
   if(disposed||lease.isLost()||busy)throw Error('armor GPU unavailable');
   busy=true;
   try{
    device.queue.writeBuffer(input,0,data);
    if(solver){device.queue.writeBuffer(motionBuffer,0,motion.data);device.queue.writeBuffer(settingsBuffer,0,motion.settings);}
    const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass();
    pass.setPipeline(pipeline);pass.setBindGroup(0,bind);pass.dispatchWorkgroups(groups);pass.end();
    if(narrow){const p=encoder.beginComputePass();p.setPipeline(narrow);p.setBindGroup(0,narrowBind);p.dispatchWorkgroups(contactGroups);p.end();encoder.copyBufferToBuffer(contactBuffer,0,read,size,contactBytes);}
    if(solvePipeline){const p=encoder.beginComputePass();p.setPipeline(solvePipeline);p.setBindGroup(0,solveBind);p.dispatchWorkgroups(solverGroups);p.end();encoder.copyBufferToBuffer(solvedBuffer,0,read,size+contactBytes,solverBytes);}
    encoder.copyBufferToBuffer(output,0,read,0,size);device.queue.submit([encoder.finish()]);
    await read.mapAsync(M.READ);let mask,table,solved;try{const mapped=read.getMappedRange();mask=new Uint32Array(mapped,0,size/4).slice();if(contacts)table=new Float32Array(mapped,size,contactBytes/4).slice();if(solver)solved=new Float32Array(mapped,size+contactBytes,solverBytes/4).slice();}finally{read.unmap();}
    if(disposed||lease.isLost())throw Error('armor GPU lost');
    return contacts?{mask,table,solved}:mask;
   }finally{busy=false;}
  }
  return {audit:(spheres,velocities=[],dt=1/60)=>{const data=packArmorSpheres(spheres,capacity);if(solver&&velocities.length!==spheres.length)throw Error('armor motion count mismatch');const motion=solver?packArmorMotion(velocities,capacity,dt):null;return lease.run('armor',groups+contactGroups+solverGroups,()=>execute(data,motion));},dispose};
 }catch(e){dispose();throw e;}
}
export async function probeArmorBroadphaseGPU({gpu=globalThis.navigator?.gpu}={}){
 const report={backend:'cpu',status:'unavailable',rows:[]};let session;
 try{
  session=await createArmorBroadphaseGPU({gpu});if(!session)return report;
  for(const spheres of [[],[[0,0,0,.05],[.07,0,0,.05],[.3,0,0,.04]],Array.from({length:64},(_,i)=>[(i%8)*.04,Math.floor(i/8)*.04,0,.035])]){
   const result=compareBroadphase(await session.audit(spheres),broadphaseReference(packArmorSpheres(spheres)));
   report.rows.push({...result,count:spheres.length});
  }
  return {...report,status:report.rows.every(r=>r.pass)?'verified':'parity-failed'};
 }catch(e){return {...report,status:'failed',error:String(e?.message??e)};}
 finally{session?.dispose();}
}

export async function probeArmorContactsGPU({gpu=globalThis.navigator?.gpu}={}){
 const report={backend:'cpu',status:'unavailable',rows:[]};let session;
 try{
  session=await createArmorBroadphaseGPU({gpu,contacts:true});if(!session)return report;
  for(const spheres of [[],[[0,0,0,.05],[0,0,0,.03],[.07,0,0,.05],[.08,.08,0,.05]],Array.from({length:64},(_,i)=>[(i%8)*.04,Math.floor(i/8)*.04,0,.035])]){
   const data=packArmorSpheres(spheres),actual=await session.audit(spheres);
   const broad=compareBroadphase(actual.mask,broadphaseReference(data)),narrow=compareContacts(actual.table,armorContactTableReference(data));
   report.rows.push({pass:broad.pass&&narrow.pass,count:spheres.length,broad,narrow});
  }
  return {...report,status:report.rows.every(r=>r.pass)?'verified':'parity-failed'};
 }catch(e){return {...report,status:'failed',error:String(e?.message??e)};}
 finally{session?.dispose();}
}

export async function probeArmorImpulseGPU({gpu=globalThis.navigator?.gpu}={}){
 const report={backend:'cpu',status:'unavailable',rows:[]};let session;
 try{
  session=await createArmorBroadphaseGPU({gpu,contacts:true,solver:true});if(!session)return report;
  const fixtures=[[],[[0,0,0,.05],[.06,0,0,.05],[.04,.04,0,.05]],Array.from({length:64},(_,i)=>[(i%8)*.04,Math.floor(i/8)*.04,0,.035])];
  for(const spheres of fixtures){
   const motion=spheres.map((_,i)=>[Math.sin(i)*.4,Math.cos(i)*.6,0,1+i%4]),dt=.2;
   const actual=await session.audit(spheres,motion,dt),data=packArmorSpheres(spheres),packed=packArmorMotion(motion,64,dt),table=armorContactTableReference(data);
   const parity=compareGPUResult(actual.solved,armorImpulseReference(table,packed.data,packed.settings[0]),2e-4);
   const bounded=Array.from({length:64},(_,i)=>Math.hypot(...actual.solved.subarray(i*4,i*4+3))).every(x=>x<=1.50001);
   report.rows.push({pass:parity.pass&&bounded,count:spheres.length,maxError:parity.maxError,bounded,contacts:Array.from({length:64},(_,i)=>actual.solved[i*4+3]).reduce((a,b)=>a+b,0)});
  }
  return {...report,status:report.rows.every(r=>r.pass)&&report.rows.some(r=>r.contacts>0)?'verified':'parity-failed'};
 }catch(e){return {...report,status:'failed',error:String(e?.message??e)};}
 finally{session?.dispose();}
}

// Batched independent avatar-local armor proxies. No cross-avatar contacts.
// Fuse the sphere tests and impulse gather instead of storing dense tables.
export const ARMOR_CROWD_WGSL=`
@group(0) @binding(0) var<storage,read> spheres: array<vec4<f32>>;
@group(0) @binding(1) var<storage,read> motion: array<vec4<f32>>;
@group(0) @binding(2) var<uniform> settings: vec4<f32>;
@group(0) @binding(3) var<storage,read_write> result: array<vec4<f32>>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
 let i=id.x;
 if(i>=arrayLength(&spheres)){return;}
 let base=(i/16u)*16u;
 let a=spheres[i];
 let av=motion[i];
 var delta=vec3<f32>(0.0);
 var count=0.0;
 for(var j=base;j<base+16u;j++){
  let bv=motion[j];
  if(j==i || av.w<=0.0 || bv.w<=0.0 || av.w==bv.w){continue;}
  let b=spheres[j];
  let diff=a.xyz-b.xyz;
  let dist=length(diff);
  let depth=a.w+b.w-dist;
  if(depth<=0.008){continue;}
  var normal=select(vec3<f32>(1.0,0.0,0.0),vec3<f32>(-1.0,0.0,0.0),i<j);
  if(dist>1e-8){normal=diff/dist;}
  let v=av.xyz-bv.xyz;
  let vn=dot(v,normal);
  let impulse=clamp(-1.1*vn+0.2*min(depth,0.025)/settings.x,0.0,1.5);
  let tangent=v-normal*vn;
  let speed=length(tangent);
  let friction=min(speed,0.35*impulse);
  delta+=normal*impulse;
  if(speed>1e-8){delta-=tangent*(friction/speed);}
  count+=1.0;
 }
 let speed=length(delta);
 if(speed>1.5){delta*=1.5/speed;}
 result[i]=vec4<f32>(delta,count);
}
`;
export function makeArmorCrowdFixture(characters,frame=0){
 if(!Number.isInteger(characters)||characters<1||characters>200||!Number.isInteger(frame)||frame<0||frame>1000)throw Error('invalid armor crowd fixture');
 const spheres=new Float32Array(characters*16*4),motion=new Float32Array(spheres.length);
 for(let c=0;c<characters;c++)for(let i=0;i<16;i++){
  const k=(c*16+i)*4,phase=c*.31+frame*.13+i*.4;
  spheres.set([(i%4)*.037+Math.sin(phase)*.004,1+Math.floor(i/4)*.041,Math.cos(phase)*.007,.038],k);
  motion.set([Math.sin(phase)*.6,Math.cos(phase)*.4,Math.sin(phase*.7)*.2,1+i%4],k);
 }
 return {characters,spheres,motion,dt:Math.fround(.2)};
}
export function armorCrowdReference(f){
 if(!Number.isInteger(f.characters)||f.characters<1||f.characters>200||f.spheres.length!==f.characters*64||f.motion.length!==f.spheres.length||!Number.isFinite(f.dt)||f.dt<=0)throw Error('invalid crowd state');
 const out=new Float32Array(f.spheres.length);
 for(let c=0;c<f.characters;c++){
  const k=c*64,s=f.spheres.subarray(k,k+64),m=f.motion.subarray(k,k+64);
  out.set(armorImpulseReference(armorContactTableReference(s),m,f.dt),k);
 }
 return out;
}
export async function probeArmorCrowdGPU({gpu=globalThis.navigator?.gpu,characters=[10,50,100,200],rounds=3,now=()=>performance.now()}={}){
 const report={backend:'cpu',status:'unavailable',scope:'synthetic independent avatar-local armor proxies; no animation, renderer, or cross-NPC contacts',rows:[]};
 if(!gpuCapability(gpu).available)return report;
 if(!Number.isInteger(rounds)||rounds<1||rounds>10||!Array.isArray(characters)||!characters.length||characters.some(n=>!Number.isInteger(n)||n<1||n>200))throw Error('invalid crowd benchmark');
 const manager=createGameplayGPUManager(gpu);let lease=null;
 try{
  lease=await manager.acquire();if(!lease)return report;
  const device=lease.device,U=globalThis.GPUBufferUsage,M=globalThis.GPUMapMode;
  const module=device.createShaderModule({code:ARMOR_CROWD_WGSL});
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}});
  // A single set of resident buffers is allocated per benchmark size.
  // Reserve the maximum simultaneously resident capacity once.
  const max=Math.max(...characters)*16*16;
  lease.reserve(max*4+16);
  for(const count of characters){
   const bytes=count*16*16,groups=Math.ceil(count*16/64),buffers=[];
   if(bytes>device.limits.maxStorageBufferBindingSize||groups>device.limits.maxComputeWorkgroupsPerDimension)throw Error('crowd GPU limits exceeded');
   const alloc=(size,usage)=>{const b=device.createBuffer({size,usage});buffers.push(b);return b;};
   try{
    const s=alloc(bytes,U.STORAGE|U.COPY_DST),m=alloc(bytes,U.STORAGE|U.COPY_DST),settings=alloc(16,U.UNIFORM|U.COPY_DST),out=alloc(bytes,U.STORAGE|U.COPY_SRC),read=alloc(bytes,U.MAP_READ|U.COPY_DST);
    const bind=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[s,m,settings,out].map((buffer,binding)=>({binding,resource:{buffer}}))});
    async function dispatch(f){
     device.queue.writeBuffer(s,0,f.spheres);device.queue.writeBuffer(m,0,f.motion);device.queue.writeBuffer(settings,0,new Float32Array([f.dt,0,0,0]));
     const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass();pass.setPipeline(pipeline);pass.setBindGroup(0,bind);pass.dispatchWorkgroups(groups);pass.end();
     encoder.copyBufferToBuffer(out,0,read,0,bytes);device.queue.submit([encoder.finish()]);
     await read.mapAsync(M.READ);try{return new Float32Array(read.getMappedRange()).slice();}finally{read.unmap();}
    }
    await dispatch(makeArmorCrowdFixture(count)); // warmup excluded
    const cpu=[],gpuTimes=[];let parity=true,maxError=0,bounded=true,contacts=0;
    for(let r=0;r<rounds;r++){
     const fixture=makeArmorCrowdFixture(count,r+1);
     let start=now();const expected=armorCrowdReference(fixture);cpu.push(now()-start);
     start=now();const actual=await dispatch(fixture);gpuTimes.push(now()-start);
     const comparison=compareGPUResult(actual,expected,2e-4);parity&&=comparison.pass;maxError=comparison.maxError===null?Infinity:Math.max(maxError,comparison.maxError);
     for(let k=0;k<actual.length;k+=4){bounded&&=Math.hypot(actual[k],actual[k+1],actual[k+2])<=1.50001;contacts+=actual[k+3];}
    }
    report.rows.push({pass:parity&&bounded&&contacts>0,characters:count,proxies:count*16,bufferBytes:bytes*4+16,contacts,maxError:Number.isFinite(maxError)?maxError:null,cpu:physicsLatencySummary(cpu),gpuRoundTrip:physicsLatencySummary(gpuTimes)});
   }finally{for(const b of buffers)b.destroy();}
  }
  return {...report,status:report.rows.every(r=>r.pass)?'verified':'parity-failed',reservedBytes:manager.stats().peakAllocatedBufferBytes};
 }catch(e){return {...report,status:'failed',error:String(e?.message??e)};}
 finally{lease?.release();}
}

// Sixteen animated visual parts per NPC. The exact same local centres
// feed the instance transforms and the independent armor proxy batch.
const CROWD_PARTS=[
 [0,1.37,0,.20,.25,.12,5],[0,1.10,0,.17,.16,.11,5],[0,1.68,0,.105,.13,.10,5],[0,1.56,0,.06,.07,.06,5],
 [-.23,1.43,0,.09,.10,.09,1],[-.29,1.24,0,.07,.15,.07,1],[-.31,1.04,0,.065,.12,.065,1],
 [.23,1.43,0,.09,.10,.09,2],[.29,1.24,0,.07,.15,.07,2],[.31,1.04,0,.065,.12,.065,2],
 [-.10,.80,0,.09,.21,.085,3],[-.10,.40,0,.07,.19,.07,3],[-.10,.10,.045,.085,.09,.13,3],
 [.10,.80,0,.09,.21,.085,4],[.10,.40,0,.07,.19,.07,4],[.10,.10,.045,.085,.09,.13,4]
];
export function makeCrowdActors(count=200){
 if(!Number.isInteger(count)||count<1||count>200)throw Error('invalid NPC count');
 return Array.from({length:count},(_,i)=>({id:'entry-npc-'+String(i+1).padStart(3,'0'),x:(i%2?1:-1)*(5.8+Math.floor(i/2)%4*1.45),z:23+Math.floor(i/8)*4.5,phase:i*1.618,role:i%5===0?'guard':'resident'}));
}
// Local patrol / wait / yield steering in bounded side corridors.
// Jacobi-style neighbor reads: every actor sees the same initial snapshot.
// This is not navmesh pathfinding or a guarantee of collision-free scenery.
export function makeCrowdNavigation(actors){
 return actors.map(a=>({...a,homeX:a.x,homeZ:a.z,vx:0,vz:0,yaw:a.x>0?-Math.PI/2:Math.PI/2,behavior:'wait'}));
}
// Four-connected occupancy grid with clearance, deterministic A*, and a
// conservative movement guard. Coordinates are avatar ground-plane metres.
export function createCrowdNavGrid(boxes,{cell=.5,x0=-12,x1=12,z0=20,z1=139,clearance=.35}={}){
 const width=Math.ceil((x1-x0)/cell),height=Math.ceil((z1-z0)/cell);
 if(!Number.isFinite(cell)||cell<=0||width<1||height<1||width*height>40000)throw Error('invalid navigation grid');
 const blocked=new Uint8Array(width*height);
 const id=(x,z)=>{const i=Math.floor((x-x0)/cell),j=Math.floor((z-z0)/cell);return i>=0&&i<width&&j>=0&&j<height?j*width+i:-1;};
 const center=k=>[x0+(k%width+.5)*cell,z0+(Math.floor(k/width)+.5)*cell];
 for(let k=0;k<blocked.length;k++){
  const [x,z]=center(k),margin=clearance+cell*.5;
  if(Math.abs(x)-cell*.5<5.4||Math.abs(x)+cell*.5>11||boxes.some(b=>x>=b.minX-margin&&x<=b.maxX+margin&&z>=b.minZ-margin&&z<=b.maxZ+margin))blocked[k]=1;
 }
 const free=k=>k>=0&&k<blocked.length&&!blocked[k];
 const canMove=(x,z,nx,nz)=>{const samples=Math.max(1,Math.ceil(Math.hypot(nx-x,nz-z)/(cell*.25)));for(let i=0;i<=samples;i++){const f=i/samples;if(!free(id(x+(nx-x)*f,z+(nz-z)*f)))return false;}return true;};
 function nearest(x,z,maxDistance=3){
  let best=-1,dist=maxDistance;
  for(let k=0;k<blocked.length;k++)if(free(k)){const [a,b]=center(k),r=Math.hypot(a-x,b-z);if(r<dist){best=k;dist=r;}}
  return best;
 }
 function path(start,goal,budget=1024){
  if(!free(start)||!free(goal))return null;
  const heuristic=k=>Math.abs(k%width-goal%width)+Math.abs(Math.floor(k/width)-Math.floor(goal/width));
  const open=new Map([[start,0]]),came=new Map(),cost=new Map([[start,0]]);
  let expanded=0;
  while(open.size&&expanded<budget){
   let current=-1,best=Infinity;
   for(const [k,c] of open){const score=c+heuristic(k);if(score<best||score===best&&k<current){best=score;current=k;}}
   if(current===goal){const route=[current];while(came.has(route[0]))route.unshift(came.get(route[0]));return {route:route.map(center),expanded};}
   open.delete(current);expanded++;
   const x=current%width,z=Math.floor(current/width);
   for(const [nx,nz] of [[x-1,z],[x+1,z],[x,z-1],[x,z+1]]){
    if(nx<0||nx>=width||nz<0||nz>=height)continue;
    const k=nz*width+nx,c=cost.get(current)+1;
    if(!free(k)||c>=(cost.get(k)??Infinity))continue;
    cost.set(k,c);came.set(k,current);open.set(k,c);
   }
  }
  return null;
 }
 return {id,center,free,nearest,path,canMove,cells:blocked.length,blockedCells:blocked.reduce((a,b)=>a+b,0),obstacles:boxes.length};
}
export function placeCrowdOnGrid(actors,nav){
 let placed=0,unplaced=0;const used=new Set();
 for(const a of actors){
  let k=nav.id(a.x,a.z);
  if(!nav.free(k)||used.has(k)){
   let best=-1,dist=4;
   for(let j=0;j<nav.cells;j++)if(nav.free(j)&&!used.has(j)){const [x,z]=nav.center(j),r=Math.hypot(x-a.x,z-a.z);if(Math.sign(x)===Math.sign(a.x)&&r<dist){best=j;dist=r;}}
   k=best;
  }
  if(nav.free(k)){used.add(k);[a.x,a.z]=nav.center(k);a.homeX=a.x;a.homeZ=a.z;a.navActive=true;placed++;}
  else{a.navActive=false;unplaced++;}
  a.path=[];a.pathGoal=-1;a.replanAt=0;
 }
 return {placed,unplaced};
}
export function advanceCrowdNavigation(actors,dt,time,player=null,nav=null){
 const h=Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0)),cellSize=1.4,grid=new Map(),key=(x,z)=>Math.floor(x/cellSize)+','+Math.floor(z/cellSize);
 const prev=actors.map(a=>({...a}));
 for(const a of prev){const k=key(a.x,a.z);if(!grid.has(k))grid.set(k,[]);grid.get(k).push(a);}
 let checks=0,yielding=0,walking=0,waiting=0,blocked=0,maxSpeed=0,minSeparation=Infinity,planned=0,noPath=0,expanded=0,obstacleStops=0;
 for(let i=0;i<actors.length;i++){
  const a=prev[i],out=actors[i],side=Math.sign(a.homeX)||1;
  const phase=time*.55+a.phase,patrol=a.decision?a.decision.moving:a.role==='guard'||Math.sin(phase)>.15;
  let gx=a.homeX+Math.sin(phase)*.24,gz=a.homeZ+Math.sin(phase*.82)* (a.role==='guard'?1.25:.65);
  if(a.decision)[gx,gz]=a.decision.target;
  if(nav){
   if(!a.navActive){waiting++;continue;}
   const goal=nav.id(gx,gz),start=nav.id(a.x,a.z);
   if(time>=a.replanAt&&planned<8){
    const target=nav.free(goal)?goal:nav.nearest(gx,gz,1.5);
    const result=nav.path(start,target,512);planned++;out.replanAt=time+1.2+(i%13)*.035;
    out.path=result?result.route.slice(1):[];out.pathGoal=target;
    if(result)expanded+=result.expanded;else noPath++;
   }
   while(out.path.length&&Math.hypot(out.path[0][0]-a.x,out.path[0][1]-a.z)<.18)out.path=out.path.slice(1);
   if(out.path.length)[gx,gz]=out.path[0];else if(!nav.canMove(a.x,a.z,gx,gz)){gx=a.x;gz=a.z;}
  }
  let vx=patrol?(gx-a.x)*1.6:0,vz=patrol?(gz-a.z)*1.6:0,yieldingNow=false;
  const cx=Math.floor(a.x/cellSize),cz=Math.floor(a.z/cellSize);
  for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++)for(const b of grid.get((cx+dx)+','+(cz+dz))??[]){
   if(a.id===b.id)continue;checks++;
   let x=a.x-b.x,z=a.z-b.z,dist=Math.hypot(x,z);
   if(dist<1.1){
    if(dist<1e-6){x=a.id<b.id?-1:1;z=0;dist=1e-6;}
    const f=(1.1-dist)*2.6/Math.max(dist,1e-6);vx+=x*f;vz+=z*f;yieldingNow=true;
   }
  }
  if(player&&Number.isFinite(player.x)&&Number.isFinite(player.z)){
   const dx=a.x-player.x,dz=a.z-player.z,r=Math.hypot(dx,dz);
   if(r<1.6){vx+=(r>1e-6?dx/r:side)*(1.6-r)*3;vz+=(r>1e-6?dz/r:0)*(1.6-r)*3;yieldingNow=true;}
  }
  const max=a.role==='guard'?1.25:.8,speed=Math.hypot(vx,vz);
  if(speed>max){vx*=max/speed;vz*=max/speed;}
  const blend=1-Math.exp(-10*h);
  vx=a.vx+(vx-a.vx)*blend;vz=a.vz+(vz-a.vz)*blend;
  // Keep the playable central lane free and do not roam beyond the
  // actor's authored patrol patch.
  let x=side*Math.max(5.4,Math.min(11,side*(a.x+vx*h))),z=Math.max(a.homeZ-(nav?3:1.5),Math.min(a.homeZ+(nav?3:1.5),a.z+vz*h));
  if(nav&&!nav.canMove(a.x,a.z,x,z)){obstacleStops++;if(nav.canMove(a.x,a.z,x,a.z))z=a.z;else if(nav.canMove(a.x,a.z,a.x,z))x=a.x;else{x=a.x;z=a.z;}}
  if(Math.abs(x-(a.x+vx*h))>1e-8||Math.abs(z-(a.z+vz*h))>1e-8)blocked++;
  out.x=x;out.z=z;out.vx=h>0?(x-a.x)/h:0;out.vz=h>0?(z-a.z)/h:0;
  const actual=Math.hypot(out.vx,out.vz);maxSpeed=Math.max(maxSpeed,actual);
  if(actual>.035){const desired=Math.atan2(out.vx,out.vz);out.yaw=a.yaw+Math.atan2(Math.sin(desired-a.yaw),Math.cos(desired-a.yaw))*Math.min(1,h*8);}
  out.behavior=yieldingNow?'yield':actual>.035?'patrol':'wait';
  if(yieldingNow)yielding++;else if(actual>.035)walking++;else waiting++;
 }
 // Count nearest neighbors in the updated spatial grid, not a full N^2 scan.
 const next=new Map();for(const a of actors){const k=key(a.x,a.z);if(!next.has(k))next.set(k,[]);next.get(k).push(a);}
 for(const a of actors){const cx=Math.floor(a.x/cellSize),cz=Math.floor(a.z/cellSize);for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++)for(const b of next.get((cx+dx)+','+(cz+dz))??[])if(a.id!==b.id)minSeparation=Math.min(minSeparation,Math.hypot(a.x-b.x,a.z-b.z));}
 return {checks,yielding,walking,waiting,blocked,maxSpeed,minSeparation:Number.isFinite(minSeparation)?minSeparation:null,planned,noPath,expanded,obstacleStops};
}
export function crowdActorPose(actor,time){
 const speed=Number.isFinite(actor.vx)&&Number.isFinite(actor.vz)?Math.hypot(actor.vx,actor.vz):null;
 const phase=actor.phase+time*(speed===null?2:2+speed*5),walk=speed===null?(actor.role==='guard'?.08:.025):Math.min(.11,speed*.085);
 return CROWD_PARTS.map(([x,y,z,sx,sy,sz,group],i)=>{
  const swing=group===1||group===4?1:group===2||group===3?-1:0;
  return {center:[x,y+Math.sin(phase)*.012,z+swing*walk*Math.sin(phase)],scale:[sx,sy,sz],radius:Math.min(.13,Math.max(sx,sz)),group,part:i};
 });
}
export function packCrowdActors(actors,time,previous=null,dt=.2){
 const spheres=new Float32Array(actors.length*64),motion=new Float32Array(spheres.length);
 const h=Math.max(1/120,Math.min(.25,dt));
 actors.forEach((actor,c)=>crowdActorPose(actor,time).forEach((p,i)=>{
  const k=(c*16+i)*4;spheres.set([...p.center,p.radius],k);
  motion.set([...p.center.map((v,j)=>previous?(v-previous[k+j])/h:0),p.group],k);
 }));
 return {characters:actors.length,spheres,motion,dt:Math.fround(h)};
}
export async function createCrowdPhysicsSession(characters,{gpu=globalThis.navigator?.gpu,manager=getGameplayGPUManager(gpu)}={}){
 if(!gpuCapability(gpu).available)return null;
 makeCrowdActors(characters);
 let lease=null,disposed=false,busy=false;const buffers=[];
 const dispose=()=>{if(disposed)return;disposed=true;for(const b of buffers)b.destroy();lease?.release();};
 try{
  lease=await manager.acquire();if(!lease)return null;
  const device=lease.device,U=globalThis.GPUBufferUsage,M=globalThis.GPUMapMode,bytes=characters*256,groups=Math.ceil(characters*16/64);
  if(bytes>device.limits.maxStorageBufferBindingSize||groups>device.limits.maxComputeWorkgroupsPerDimension)throw Error('crowd GPU limits exceeded');
  const module=device.createShaderModule({code:ARMOR_CROWD_WGSL}),pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}});
  const alloc=(size,usage)=>{lease.reserve(size);const b=device.createBuffer({size,usage});buffers.push(b);return b;};
  const s=alloc(bytes,U.STORAGE|U.COPY_DST),m=alloc(bytes,U.STORAGE|U.COPY_DST),settings=alloc(16,U.UNIFORM|U.COPY_DST),out=alloc(bytes,U.STORAGE|U.COPY_SRC),read=alloc(bytes,U.MAP_READ|U.COPY_DST);
  const bind=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[s,m,settings,out].map((buffer,binding)=>({binding,resource:{buffer}}))});
  async function execute(f){
   if(disposed||lease.isLost()||busy||f.characters!==characters||f.spheres.byteLength!==bytes||f.motion.byteLength!==bytes)throw Error('crowd session unavailable');
   busy=true;
   try{
    device.queue.writeBuffer(s,0,f.spheres);device.queue.writeBuffer(m,0,f.motion);device.queue.writeBuffer(settings,0,new Float32Array([f.dt,0,0,0]));
    const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass();pass.setPipeline(pipeline);pass.setBindGroup(0,bind);pass.dispatchWorkgroups(groups);pass.end();
    encoder.copyBufferToBuffer(out,0,read,0,bytes);device.queue.submit([encoder.finish()]);
    await read.mapAsync(M.READ);let result;try{result=new Float32Array(read.getMappedRange()).slice();}finally{read.unmap();}
    if(disposed||lease.isLost()||!result.every(Number.isFinite))throw Error('crowd GPU invalid');return result;
   }finally{busy=false;}
  }
  return {step:f=>lease.run('armor',groups,()=>execute(f)),dispose};
 }catch(e){dispose();throw e;}
}
