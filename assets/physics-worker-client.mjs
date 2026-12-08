// Shared terrain contract and single-flight worker transport.
export const missionTerrainHeight=(x,z)=>.10*Math.sin(z*.17+x*.11)+.09*Math.cos(x*.4+z*.08)+.02;
function copyBody(b){
 return {...b,p:[...b.p],v:[...b.v],...(b.angular?{angular:{omega:[...b.angular.omega],q:[...b.angular.q]}}:{}),...(b.sleepState?{sleepState:{...b.sleepState}}:{})};
}
function validReply(reply,job){
 return reply?.id===job.id&&Array.isArray(reply.bodies)&&reply.bodies.length===job.bodies.length&&reply.stats&&reply.bodies.every((b,i)=>{
  const a=job.bodies[i];
  return b.id===a.id&&Array.isArray(b.p)&&b.p.length===3&&Array.isArray(b.v)&&b.v.length===3&&[...b.p,...b.v].every(Number.isFinite)&&(!a.angular||(b.angular?.omega?.length===3&&b.angular?.q?.length===4&&[...b.angular.omega,...b.angular.q].every(Number.isFinite)))&&(!a.sleepState||(typeof b.sleepState?.sleeping==='boolean'&&Number.isFinite(b.sleepState.quiet)));
 });
}
export function createPhysicsWorkerBridge(makeWorker,solve,now=()=>performance.now(),timeout=100){
 let worker=null,pending=null,result=null,disabled=false,fault=null,sequence=0,submitted=0,completed=0,fallbacks=0;
 function stop(){if(worker){const w=worker;worker=null;w.terminate();}}
 function fail(reason){disabled=true;fault=reason;stop();}
 function submit(bodies,dt,options){
  if(disabled||pending)return false;
  if(!worker){
   try{
    const w=makeWorker();worker=w;
    w.onmessage=e=>{if(worker!==w||!pending||e.data?.id!==pending.job.id)return;if(validReply(e.data,pending.job))result=e.data;else fail('invalid reply');};
    w.onerror=()=>{if(worker===w)fail('worker error');};
    w.onmessageerror=()=>{if(worker===w)fail('message error');};
   }catch{fail('worker unavailable');return false;}
  }
  const job={id:++sequence,bodies:bodies.map(copyBody),dt,options:{...options,observer:options.observer?[...options.observer]:undefined}};
  pending={job,start:now()};submitted++;
  try{worker.postMessage(job);}catch{fail('postMessage failed');}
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
 return {submit,poll,reset,dispose(){reset();disabled=true;},busy:()=>!!pending,stats:()=>({enabled:!disabled,busy:!!pending,submitted,completed,fallbacks,fault})};
}
export function browserPhysicsWorker(){
 return new Worker(new URL('./physics-worker.mjs',import.meta.url),{type:'module'});
}
