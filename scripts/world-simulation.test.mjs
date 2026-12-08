import test from 'node:test';
import assert from 'node:assert/strict';
import {generateNPCShard,scheduledAction,createWorldSimulation,simulateActiveShards} from '../server/world-simulation.mjs';
test('deterministic disjoint 200 NPC shards and final address',()=>{
  const a=generateNPCShard(1),b=generateNPCShard(119999);
  assert.equal(a.length,200);assert.deepEqual(a,generateNPCShard(1));
  assert.equal(a[0].entity_id,'cw:npc:00000201');
  assert.equal(b.at(-1).entity_id,'cw:npc:24000000');
  assert.equal(new Set([...a,...b].map(n=>n.entity_id)).size,400);
  for(const s of [0,-1,120000,1.5])assert.throws(()=>generateNPCShard(s),RangeError);
});
test('daily actions, guard and offset, and invalid time',()=>{
  const p={occupation:'smith',scheduleOffset:0};
  assert.deepEqual([0,420,600,750,900,1200,1380,2040].map(m=>scheduledAction(p,m)),
    ['rest','prepare','work','meal','work','social','rest','work']);
  assert.equal(scheduledAction({occupation:'guard',scheduleOffset:0},600),'patrol');
  assert.equal(scheduledAction({occupation:'guard',scheduleOffset:0},1200),'watch');
  assert.equal(scheduledAction({...p,scheduleOffset:-30},370),'rest');
  assert.throws(()=>scheduledAction(p,-1),TypeError);
});
function fixture({broken=false,empty=false}={}){
  const calls=[];let releases=0;
  const pool={async connect(){return {async query(sql,params){
    calls.push({sql,params});
    if(sql.startsWith('SELECT'))return {rows:empty?[]:generateNPCShard(1)};
    if(sql.startsWith('INSERT')){
      if(broken)throw Error('write failure');
      return {rowCount:200};
    }
    return {rows:[]};
  },release(){releases++}}}};
  return {sim:createWorldSimulation(pool),calls,releases:()=>releases};
}
test('materialization inserts at most 200 and never overwrites existing rows',async()=>{
  const f=fixture();
  assert.deepEqual(await f.sim.materializeShard(1),{shard:1,inserted:200});
  assert.match(f.calls[1].sql,/ON CONFLICT\(entity_id\) DO NOTHING/);
  assert.equal(JSON.parse(f.calls[1].params[0]).length,200);
  assert.equal(f.calls.at(-1).sql,'COMMIT');assert.equal(f.releases(),1);
});
test('simulation writes only materialized generated rows and guards time regression',async()=>{
  const f=fixture();
  assert.deepEqual(await f.sim.tickShard(1,600),{shard:1,visited:200,updated:200});
  assert.match(f.calls[1].sql,/generator/);
  assert.match(f.calls[2].sql,/world_npc_state.world_minute<EXCLUDED.world_minute/);
  const states=JSON.parse(f.calls[2].params[0]);
  assert.ok(states.every(s=>s.world_minute===600&&typeof s.action==='string'));
});
test('empty shard performs no state write and failed batch rolls back',async()=>{
  const a=fixture({empty:true});
  assert.deepEqual(await a.sim.tickShard(1,600),{shard:1,visited:0,updated:0});
  assert.equal(a.calls.length,3);
  const b=fixture({broken:true});
  await assert.rejects(b.sim.tickShard(1,600),/write failure/);
  assert.equal(b.calls.at(-1).sql,'ROLLBACK');assert.equal(b.releases(),1);
});
test('active batches are bounded, unique and sequential',async()=>{
  const calls=[];let running=0;
  const sim={async tickShard(s,m){assert.equal(running++,0);await Promise.resolve();running--;calls.push([s,m]);return s;}};
  assert.deepEqual(await simulateActiveShards(sim,[1,2],42),[1,2]);
  assert.deepEqual(calls,[[1,42],[2,42]]);
  await assert.rejects(simulateActiveShards(sim,[1,1],42),RangeError);
  await assert.rejects(simulateActiveShards(sim,[1,2],42,{maxShards:1}),RangeError);
  await assert.rejects(simulateActiveShards(sim,[0],42),RangeError);
});
