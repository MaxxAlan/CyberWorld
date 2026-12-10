// Shared terrain contract and single-flight worker transport.
import {missionWalkHeight} from './rules.mjs';
export const missionBaseTerrainHeight=(x,z)=>.10*Math.sin(z*.17+x*.11)+.09*Math.cos(x*.4+z*.08)+.02;
export const missionTerrainHeight=(x,z)=>missionWalkHeight(x,z,missionBaseTerrainHeight);
function copyBody(b){
 return {...b,p:[...b.p],v:[...b.v],...(b.angular?{angular:{omega:[...b.angular.omega],q:[...b.angular.q]}}:{}),...(b.sleepState?{sleepState:{...b.sleepState}}:{})};
}
// Float64 preserves the solver's JS Number precision. Each transfer owns
// its buffer; the pending fallback snapshot is never detached.
export const BODY_STRIDE=21;
export function packPhysicsBodies(bodies){
 const data=new Float64Array(bodies.length*BODY_STRIDE);
 for(let i=0;i<bodies.length;i++){
  const b=bodies[i],o=i*BODY_STRIDE;
  data.set([b.id,...b.p,...b.v,b.radius,b.invMass,b.bounce,b.drag,b.angular?1:0,...(b.angular?.omega??[0,0,0]),...(b.angular?.q??[0,0,0,1]),b.sleepState?(b.sleepState.sleeping?2:1):0,b.sleepState?.quiet??0],o);
 }
 return data.buffer;
}
export function unpackPhysicsBodies(buffer){
 if(!(buffer instanceof ArrayBuffer)||buffer.byteLength%(BODY_STRIDE*8)!==0||buffer.byteLength>96*BODY_STRIDE*8)throw Error('invalid physics buffer');
 const data=new Float64Array(buffer),bodies=[];
 for(let o=0;o<data.length;o+=BODY_STRIDE){
  const a=data.subarray(o,o+BODY_STRIDE);
  if(!a.every(Number.isFinite)||!Number.isSafeInteger(a[0])||a[7]<=0||a[8]<0||![0,1].includes(a[11])||![0,1,2].includes(a[19]))throw Error('invalid physics body');
  const b={id:a[0],p:Array.from(a.slice(1,4)),v:Array.from(a.slice(4,7)),radius:a[7],invMass:a[8],bounce:a[9],drag:a[10]};
  if(a[11])b.angular={omega:Array.from(a.slice(12,15)),q:Array.from(a.slice(15,19))};
  if(a[19])b.sleepState={sleeping:a[19]===2,quiet:a[20]};
  bodies.push(b);
 }
 return bodies;
}
function validReply(reply,job){
 return reply?.id===job.id&&Array.isArray(reply.bodies)&&reply.bodies.length===job.bodies.length&&reply.stats&&reply.bodies.every((b,i)=>{
  const a=job.bodies[i];
  return b.id===a.id&&Array.isArray(b.p)&&b.p.length===3&&Array.isArray(b.v)&&b.v.length===3&&[...b.p,...b.v].every(Number.isFinite)&&(!a.angular||(b.angular?.omega?.length===3&&b.angular?.q?.length===4&&[...b.angular.omega,...b.angular.q].every(Number.isFinite)))&&(!a.sleepState||(typeof b.sleepState?.sleeping==='boolean'&&Number.isFinite(b.sleepState.quiet)));
 });
}
export function createPhysicsWorkerBridge(makeWorker,solve,now=()=>performance.now(),timeout=100,transfer=false){
 let worker=null,pending=null,result=null,disabled=false,fault=null,sequence=0,submitted=0,completed=0,fallbacks=0,bytesSent=0,bytesReceived=0;
 function stop(){if(worker){const w=worker;worker=null;w.terminate();}}
 function fail(reason){disabled=true;fault=reason;stop();}
 function submit(bodies,dt,options){
  if(disabled||pending)return false;
  if(!worker){
   try{
    const w=makeWorker();worker=w;
    w.onmessage=e=>{
     if(worker!==w||!pending||e.data?.id!==pending.job.id)return;
     try{
      const reply=transfer?{id:e.data.id,bodies:unpackPhysicsBodies(e.data.buffer),stats:e.data.stats}:e.data;
      if(!validReply(reply,pending.job))throw Error('invalid reply');
      if(transfer)bytesReceived+=e.data.buffer.byteLength;
      result=reply;
     }catch{fail('invalid reply');}
    };
    w.onerror=()=>{if(worker===w)fail('worker error');};
    w.onmessageerror=()=>{if(worker===w)fail('message error');};
   }catch{fail('worker unavailable');return false;}
  }
  const job={id:++sequence,bodies:bodies.map(copyBody),dt,options:{...options,observer:options.observer?[...options.observer]:undefined}};
  pending={job,start:now()};submitted++;
  try{
   if(transfer){const buffer=packPhysicsBodies(job.bodies);bytesSent+=buffer.byteLength;worker.postMessage({id:job.id,dt,options:job.options,buffer},[buffer]);}
   else worker.postMessage(job);
  }catch{fail('postMessage failed');}
  return true;
 }
 function poll(){
  if(!pending)return null;
  if(!result&&!disabled&&now()-pending.start>=timeout)fail('worker timeout');
  if(!result&&!disabled)return null;
  const job=pending.job;
  let reply=result;
  if(!reply){reply=solve(job);fallbacks++;}else completed++;
  pending=null;result=null;return reply;
 }
 function reset(){stop();pending=null;result=null;}
 return {submit,poll,reset,dispose(){reset();disabled=true;},busy:()=>!!pending,stats:()=>({enabled:!disabled,busy:!!pending,submitted,completed,fallbacks,fault,transfer,bytesSent,bytesReceived})};
}
export function browserPhysicsWorker(){
 return new Worker(new URL('./physics-worker.mjs',import.meta.url),{type:'module'});
}
