import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorldRepository} from '../server/world-repository.mjs';
const playerId='cw:player:p1', issuerId='cw:npc:00000001';
const claim={playerId,issuerId,questId:'q1',eventId:'00000000-0000-4000-8000-000000000001'};
function fixture({ready=true,permit=true,prior=false,conflict=false,broken=false}={}) {
  const calls=[];
  let released=0;
  const db={async query(sql,params){
    calls.push({sql,params});
    if(sql.includes('FOR UPDATE')) return {rows:[{entity_id:playerId}]};
    if(sql.includes("kind='npc'") && sql.includes('entity_id=$1')) return {rows:[{entity_id:issuerId}]};
    if(sql.startsWith('SELECT event_id')) return {rows:prior?[{event_id:claim.eventId}]:[]};
    if(sql.startsWith('UPDATE')) return {rows:conflict?[]:[{revision:'2'}]};
    if(sql.startsWith('INSERT INTO world_quest_claim') && broken) throw Error('database error');
    return {rows:[]};
  },release(){released++}};
  const repo=createWorldRepository({connect:async()=>db},{
    authorize:async()=>permit,verifyQuest:async()=>ready?42:null
  });
  return {repo,calls,released:()=>released};
}
test('rejects missing trusted hooks',()=>assert.throws(()=>createWorldRepository({connect(){}})));
test('rejects invalid shard and unauthorized claim without connection',async()=>{
  const f=fixture({permit:false});
  await assert.rejects(f.repo.loadShard('p',120000),{code:'BAD_SHARD'});
  await assert.rejects(f.repo.claimQuest('p',claim),{code:'FORBIDDEN'});
  assert.equal(f.calls.length,0);
});
test('loads last shard with bounded ordered query',async()=>{
  const f=fixture();
  assert.deepEqual(await f.repo.loadShard('p',119999),[]);
  assert.match(f.calls[1].sql,/ORDER BY npc_ordinal LIMIT 200/);
  assert.deepEqual(f.calls[1].params,[119999]);
  assert.equal(f.released(),1);
});
test('profile uses revision compare-and-swap and rolls back on conflict',async()=>{
  const f=fixture({conflict:true});
  await assert.rejects(f.repo.updateProfile('p',issuerId,1,{name:'NPC'}),{code:'REVISION_CONFLICT'});
  assert.match(f.calls[1].sql,/revision=\$2/);
  assert.equal(f.calls.at(-1).sql,'ROLLBACK');
  assert.equal(f.released(),1);
});
test('profile returns database revision',async()=>{
  const f=fixture();
  assert.equal(await f.repo.updateProfile('p',issuerId,1,{name:'NPC'}),'2');
  assert.equal(f.calls.at(-1).sql,'COMMIT');
});
test('claim locks player and inserts event and claim before commit',async()=>{
  const f=fixture();
  assert.deepEqual(await f.repo.claimQuest('p',claim),{claimed:true,eventId:claim.eventId});
  assert.match(f.calls[1].sql,/FOR UPDATE/);
  assert.match(f.calls[4].sql,/INSERT INTO world_event/);
  assert.match(f.calls[5].sql,/INSERT INTO world_quest_claim/);
  assert.equal(f.calls[6].sql,'COMMIT');
  assert.equal(f.released(),1);
});
test('retry returns previous event without another insert',async()=>{
  const f=fixture({prior:true});
  assert.deepEqual(await f.repo.claimQuest('p',claim),{claimed:false,eventId:claim.eventId});
  assert.equal(f.calls.filter(x=>x.sql.startsWith('INSERT')).length,0);
});
test('unverified quest cannot produce an event',async()=>{
  const f=fixture({ready:false});
  await assert.rejects(f.repo.claimQuest('p',claim),{code:'QUEST_NOT_READY'});
  assert.equal(f.calls.filter(x=>x.sql.startsWith('INSERT')).length,0);
  assert.equal(f.calls.at(-1).sql,'ROLLBACK');
});
test('failed claim insert rolls back event transaction and releases client',async()=>{
  const f=fixture({broken:true});
  await assert.rejects(f.repo.claimQuest('p',claim),/database error/);
  assert.equal(f.calls.at(-1).sql,'ROLLBACK');
  assert.equal(f.released(),1);
});
