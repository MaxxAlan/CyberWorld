import test from 'node:test';
import assert from 'node:assert/strict';
import {createPersistentClock,createShardScheduler,buildAcquaintanceEdges,materializeAcquaintances} from '../server/world-scheduler.mjs';
const npc=(n,district)=>({entity_id:'cw:npc:'+String(n).padStart(8,'0'),profile:{district}});
test('persistent clock uses database monotonic update',async()=>{
  const read=createPersistentClock({async query(sql){assert.match(sql,/GREATEST\(world_minute/);return {rows:[{world_minute:'600'}]};}});
  assert.equal(await read(),600);
  await assert.rejects(createPersistentClock({query:async()=>({rows:[]})})(),/CLOCK_UNAVAILABLE/);
});
test('scheduler handles configured shards sequentially, skips repeated minute',async()=>{
  let minute=600;const seen=[];
  const scheduler=createShardScheduler({readMinute:async()=>minute,shards:[1,2],
    simulation:{async tickShard(s,m){seen.push([s,m]);return s;}}});
  assert.deepEqual(await scheduler.runOnce(),{status:'complete',minute:600,results:[1,2]});
  assert.equal((await scheduler.runOnce()).status,'unchanged');
  minute=599;assert.equal((await scheduler.runOnce()).status,'unchanged');
  minute=601;await scheduler.runOnce();
  assert.deepEqual(seen,[[1,600],[2,600],[1,601],[2,601]]);
});
test('overlapping runs do not start another tick',async()=>{
  let release;
  const pending=new Promise(resolve=>{release=resolve});
  const scheduler=createShardScheduler({readMinute:()=>pending,shards:[1],
    simulation:{tickShard:async()=>1}});
  const first=scheduler.runOnce();
  assert.deepEqual(await scheduler.runOnce(),{status:'busy'});
  release(480);assert.equal((await first).status,'complete');
});
test('failed partial batch is retryable and configuration bounded',async()=>{
  let fail=true;const seen=[];
  const config={readMinute:async()=>480,shards:[1,2],simulation:{async tickShard(s){
    seen.push(s);if(s===2&&fail)throw Error('write failed');return s;
  }}};
  const scheduler=createShardScheduler(config);
  await assert.rejects(scheduler.runOnce(),/write failed/);
  fail=false;assert.equal((await scheduler.runOnce()).status,'complete');
  assert.deepEqual(seen,[1,2,1,2]);
  for(const shards of [[0],[1,1],[],[120000]])assert.throws(()=>createShardScheduler({...config,shards}),TypeError);
});
test('acquaintances are deterministic, symmetric, district-local, and bounded',()=>{
  const rows=[npc(201,'a'),npc(202,'a'),npc(203,'a'),npc(204,'b'),npc(205,'b'),npc(206,'c')];
  const edges=buildAcquaintanceEdges(rows);
  assert.equal(edges.length,8);
  assert.deepEqual(edges,buildAcquaintanceEdges([...rows].reverse()));
  for(const e of edges){
    assert.notEqual(e.from_id,e.to_id);
    assert.equal(rows.find(r=>r.entity_id===e.from_id).profile.district,rows.find(r=>r.entity_id===e.to_id).profile.district);
    assert.ok(edges.some(x=>x.from_id===e.to_id&&x.to_id===e.from_id));
  }
  assert.equal(new Set(edges.map(e=>e.from_id+e.to_id)).size,edges.length);
  assert.throws(()=>buildAcquaintanceEdges([rows[0],rows[0]]),TypeError);
});
test('relation writes are idempotent and transactional with rollback on failure',async()=>{
  const calls=[];let released=0,broken=false;
  const pool={async connect(){return {async query(sql,params){
    calls.push({sql,params});
    if(sql.startsWith('SELECT'))return {rows:[npc(201,'a'),npc(202,'a')]};
    if(sql.startsWith('INSERT')){if(broken)throw Error('insert failed');return {rowCount:2};}
    return {rows:[]};
  },release(){released++}}}};
  assert.deepEqual(await materializeAcquaintances(pool,1),{shard:1,edges:2,inserted:2});
  assert.match(calls[2].sql,/ON CONFLICT/);
  assert.equal(calls.at(-1).sql,'COMMIT');
  broken=true;await assert.rejects(materializeAcquaintances(pool,1),/insert failed/);
  assert.equal(calls.at(-1).sql,'ROLLBACK');assert.equal(released,2);
});
