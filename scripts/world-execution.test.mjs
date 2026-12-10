import test from 'node:test';
import assert from 'node:assert/strict';
import {npcHome,stepNPC,createNPCExecutionEngine,withNPCExecution} from '../server/world-execution.mjs';
const base={ordinal:200,action:'work',intent:'routine',minute:600};
const a='cw:npc:00000201',b='cw:npc:00000202';
test('homes are unique within shard and bounded',()=>{
  const homes=Array.from({length:200},(_,i)=>npcHome(i+200));
  assert.equal(new Set(homes.map(p=>p.x+':'+p.z)).size,200);
  assert.ok(homes.every(p=>p.x>=0&&p.x<=40&&p.z>=0&&p.z<=40));
  assert.deepEqual(npcHome(200),npcHome(400));
  assert.throws(()=>npcHome(24000000),RangeError);
});
test('routine movement is bounded and deterministic',()=>{
  const p=npcHome(200),next=stepNPC(base);
  assert.equal(next.activity,'travel');
  assert.ok(Math.abs(Math.hypot(next.x-p.x,next.z-p.z)-2)<1e-8);
  assert.deepEqual(stepNPC(base),next);
  const rest=stepNPC({...base,action:'rest',position:p});
  assert.deepEqual(rest,{...p,activity:'routine'});
});
test('social contact requires fresh target and proximity',()=>{
  const position={x:10,z:10};
  assert.deepEqual(stepNPC({...base,intent:'offer-help',position}),{...position,activity:'wait-target'});
  assert.equal(stepNPC({...base,intent:'socialize',position,target:{x:11,z:10}}).activity,'contact-ready');
  assert.deepEqual(stepNPC({...base,intent:'offer-help',position,target:{x:20,z:10}}),{x:12,z:10,activity:'approach'});
});
test('retreat, alert and investigation do not execute combat',()=>{
  const position={x:10,z:10};
  assert.deepEqual(stepNPC({...base,intent:'avoid',position,target:{x:11,z:10}}),{x:8,z:10,activity:'retreat'});
  assert.deepEqual(stepNPC({...base,intent:'alert-guard',position}),{...position,activity:'alert'});
  assert.equal(stepNPC({...base,intent:'investigate',position,target:{x:20,z:10}}).activity,'investigate');
  assert.equal(stepNPC({...base,intent:'avoid',position:{x:0,z:0},target:{x:1,z:0}}).x,0);
});
const row=(overrides={})=>({entity_id:a,npc_ordinal:200,action:'work',intent:'offer-help',target_id:b,x:10,z:10,motion_minute:'599',...overrides});
function fixture(rows,broken=false){
  const calls=[];let releases=0;
  const db={async query(sql,params){
    calls.push({sql,params});
    if(sql.startsWith('SELECT e.entity_id'))return {rows};
    if(sql.startsWith('INSERT')){if(broken)throw Error('failed');return {rowCount:JSON.parse(params[0]).length};}
    return {rows:[]};
  },release(){releases++}};
  return {engine:createNPCExecutionEngine({connect:async()=>db}),calls,released:()=>releases};
}
test('shard execution uses previous snapshot, bounded query and monotonic write',async()=>{
  const f=fixture([row(),row({entity_id:b,npc_ordinal:201,intent:'routine',target_id:null,x:11,z:10})]);
  assert.deepEqual(await f.engine.tickShard(1,600),{shard:1,visited:2,updated:2});
  assert.match(f.calls[1].sql,/pg_advisory_xact_lock/);
  assert.match(f.calls[2].sql,/LIMIT 200/);
  assert.match(f.calls[3].sql,/world_npc_motion.world_minute<EXCLUDED.world_minute/);
  assert.equal(JSON.parse(f.calls[3].params[0])[0].activity,'contact-ready');
  assert.equal(f.calls.at(-1).sql,'COMMIT');assert.equal(f.released(),1);
});
test('retries skip existing motion and stale targets do not cause contact',async()=>{
  const done=fixture([row({motion_minute:'600'})]);
  assert.deepEqual(await done.engine.tickShard(1,600),{shard:1,visited:1,updated:0});
  const stale=fixture([row(),row({entity_id:b,npc_ordinal:201,motion_minute:'590',intent:'routine'})]);
  await stale.engine.tickShard(1,600);
  assert.equal(JSON.parse(stale.calls[3].params[0])[0].activity,'wait-target');
});
test('failed execution rolls back and scheduler preserves decision order',async()=>{
  const f=fixture([row()],true);
  await assert.rejects(f.engine.tickShard(1,600),/failed/);
  assert.equal(f.calls.at(-1).sql,'ROLLBACK');assert.equal(f.released(),1);
  const calls=[];
  const wrap=withNPCExecution({async tickShard(){calls.push('decision');return 1;}},{async tickShard(){calls.push('motion');return 2;}});
  assert.deepEqual(await wrap.tickShard(1,600),{decision:1,motion:2});
  assert.deepEqual(calls,['decision','motion']);
});
