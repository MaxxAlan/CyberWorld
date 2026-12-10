import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {createPhysicsWorkerBridge,missionTerrainHeight,packPhysicsBodies,unpackPhysicsBodies,BODY_STRIDE} from '../assets/physics-worker-client.mjs';
import {advanceFragments,fragmentAngularState,fragmentSleepState} from '../assets/fracture.mjs';
const make=()=>Array.from({length:48},(_,i)=>({id:i,p:[(i%8)*.3,1+Math.floor(i/8)*.29,Math.sin(i)*.15],v:[Math.sin(i)*2,0,Math.cos(i)],radius:.17,invMass:1,bounce:.3,drag:.7,angular:fragmentAngularState(),sleepState:fragmentSleepState()}));
const options={optimized:true,sleep:true,angular:true,ccd:true,observer:[0,0,0]};
const solve=job=>({id:job.id,bodies:job.bodies,stats:advanceFragments(job.bodies,job.dt,missionTerrainHeight,job.options)});
function fake(){
 const w={terminated:false,job:null,postMessage(j){this.job=structuredClone(j);},terminate(){this.terminated=true;}};
 return w;
}
test('worker bridge admits one job and rejects stale replies after reset',()=>{
 let w;const bridge=createPhysicsWorkerBridge(()=>w=fake(),solve,()=>0);
 const bodies=make();assert.equal(bridge.submit(bodies,1/60,options),true);
 assert.equal(bridge.submit(bodies,1/60,options),false);
 const first=w,stale=solve(first.job);bridge.reset();assert.equal(first.terminated,true);
 bridge.submit(bodies,1/60,options);first.onmessage({data:stale});
 assert.equal(bridge.poll(),null);
 w.onmessage({data:solve(w.job)});
 assert.deepEqual(bridge.poll().bodies,solve({id:0,bodies:make(),dt:1/60,options}).bodies);
 bridge.dispose();
});
test('timeout and invalid result replay the saved snapshot exactly once',()=>{
 let w,clock=0;
 const bridge=createPhysicsWorkerBridge(()=>w=fake(),solve,()=>clock,100);
 const bodies=make(),expected=solve({id:0,bodies:make(),dt:1/60,options});
 bridge.submit(bodies,1/60,options);bodies[0].p[0]=999;
 clock=101;assert.deepEqual(bridge.poll().bodies,expected.bodies);
 assert.equal(bridge.poll(),null);assert.equal(bridge.stats().fallbacks,1);
 assert.equal(bridge.submit(bodies,1/60,options),false);assert.equal(w.terminated,true);
 const b=createPhysicsWorkerBridge(()=>w=fake(),solve,()=>0);
 b.submit(make(),1/60,options);w.onmessage({data:{id:w.job.id,bodies:[],stats:{}}});
 assert.deepEqual(b.poll().bodies,expected.bodies);assert.equal(b.stats().fault,'invalid reply');
});
test('worker module produces the same simulation as main thread over 60 frames',async()=>{
 const url=new URL('../assets/physics-worker.mjs',import.meta.url).href;
 const source="import {parentPort} from 'node:worker_threads';globalThis.postMessage=(m,t)=>parentPort.postMessage(m,t);await import("+JSON.stringify(url)+");parentPort.on('message',data=>globalThis.onmessage({data}));";
 const w=new Worker(new URL('data:text/javascript,'+encodeURIComponent(source)),{type:'module'});
 try{
  let actual=make(),expected=make();
  for(let i=0;i<60;i++){
   const job={id:i,bodies:actual,dt:1/60,options};
   const reply=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('worker timeout')),5000);w.once('message',m=>{clearTimeout(timer);resolve(m);});w.once('error',e=>{clearTimeout(timer);reject(e);});w.postMessage(job);});
   w.removeAllListeners('error');
   const ref=solve({id:i,bodies:expected,dt:1/60,options});
   assert.deepEqual(reply,ref);actual=reply.bodies;expected=ref.bodies;
  }
 }finally{await w.terminate();}
});

test('transferable buffer preserves complete body state and rejects corrupted packets',()=>{
 const bodies=make(),buffer=packPhysicsBodies(bodies);
 assert.equal(buffer.byteLength,48*BODY_STRIDE*8);
 assert.deepEqual(unpackPhysicsBodies(buffer),bodies);
 assert.throws(()=>unpackPhysicsBodies(new ArrayBuffer(7)));
 const corrupt=packPhysicsBodies(bodies);new Float64Array(corrupt)[1]=NaN;
 assert.throws(()=>unpackPhysicsBodies(corrupt));
});
test('binary bridge timeout keeps an independent fallback snapshot',()=>{
 let w,clock=0;
 const bridge=createPhysicsWorkerBridge(()=>w={postMessage(job,transfer){this.job=structuredClone(job,{transfer});},terminate(){}},solve,()=>clock,100,true);
 const bodies=make(),expected=solve({id:0,bodies:make(),dt:1/60,options});
 bridge.submit(bodies,1/60,options);assert.equal(w.job.buffer.byteLength,8064);
 bodies[0].p[0]=999;clock=101;
 assert.deepEqual(bridge.poll().bodies,expected.bodies);
 assert.equal(bridge.stats().fallbacks,1);
});
test('binary worker round trip matches object solver over 60 frames',async()=>{
 const url=new URL('../assets/physics-worker.mjs',import.meta.url).href;
 const source="import {parentPort} from 'node:worker_threads';globalThis.postMessage=(m,t)=>parentPort.postMessage(m,t);await import("+JSON.stringify(url)+");parentPort.on('message',data=>globalThis.onmessage({data}));";
 const w=new Worker(new URL('data:text/javascript,'+encodeURIComponent(source)),{type:'module'});
 try{
  let actual=make(),expected=make();
  for(let i=0;i<60;i++){
   const buffer=packPhysicsBodies(actual);
   const reply=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('worker timeout')),5000);w.once('message',m=>{clearTimeout(timer);resolve(m);});w.once('error',e=>{clearTimeout(timer);reject(e);});w.postMessage({id:i,buffer,dt:1/60,options},[buffer]);assert.equal(buffer.byteLength,0);});
   w.removeAllListeners('error');
   const ref=solve({id:i,bodies:expected,dt:1/60,options});
   actual=unpackPhysicsBodies(reply.buffer);expected=ref.bodies;
   assert.deepEqual(actual,expected);assert.deepEqual(reply.stats,ref.stats);
  }
 }finally{await w.terminate();}
});
