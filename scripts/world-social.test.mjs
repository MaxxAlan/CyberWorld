import test from 'node:test';
import assert from 'node:assert/strict';
import {validateSocialEvent,socialDisposition,chooseWitnesses,createWorldSocial} from '../server/world-social.mjs';
const npcId='cw:npc:00000201',subjectId='cw:player:p1';
const event={npcId,subjectId,eventId:'00000000-0000-4000-8000-000000000001',minute:600,action:'help'};
const neighbor='cw:npc:00000202';
test('validate trusted event and disposition thresholds',()=>{
  assert.equal(validateSocialEvent(event),8);
  assert.equal(validateSocialEvent({...event,action:'attack'}),-15);
  assert.throws(()=>validateSocialEvent({...event,action:'constructor'}),TypeError);
  assert.throws(()=>validateSocialEvent({...event,subjectId:npcId}),TypeError);
  assert.deepEqual([-100,-10,0,10,40,100].map(socialDisposition),['hostile','wary','neutral','friendly','trusted','trusted']);
});
test('witness selection is unique, sorted and bounded',()=>{
  const list=[207,206,205,204,203,202,202,201].map(x=>'cw:npc:'+String(x).padStart(8,'0'));
  assert.deepEqual(chooseWitnesses(npcId,subjectId,list),[202,203,204,205].map(x=>'cw:npc:'+String(x).padStart(8,'0')));
});
function fixture({duplicate=false,conflict=false,broken=false}={}){
  const calls=[];let released=0;
  const db={async query(sql,params){
    calls.push({sql,params});
    if(sql.startsWith('SELECT r.to_id'))return {rows:[{to_id:neighbor}]};
    if(sql.includes('FOR UPDATE'))return {rows:[{entity_id:npcId,kind:'npc'},{entity_id:neighbor,kind:'npc'},{entity_id:subjectId,kind:'player'}]};
    if(sql.startsWith('INSERT INTO world_event'))return {rowCount:duplicate?0:1};
    if(sql.startsWith('SELECT subject_id'))return {rows:[{subject_id:npcId,actor_id:subjectId,kind:'social',world_minute:'600',payload:{action:conflict?'trade':'help'}}]};
    if(broken&&sql.startsWith('INSERT INTO world_social_reputation'))throw Error('write failed');
    return {rows:[]};
  },release(){released++}};
  return {social:createWorldSocial({connect:async()=>db}),calls,released:()=>released};
}
test('direct event creates bounded witness memories and one reputation update',async()=>{
  const f=fixture();
  assert.deepEqual(await f.social.record(event),{recorded:true,heard:1});
  const memory=f.calls.find(x=>x.sql.startsWith('INSERT INTO world_social_memory'));
  assert.deepEqual(memory.params[0],[npcId,neighbor]);
  const reputation=f.calls.filter(x=>x.sql.startsWith('INSERT INTO world_social_reputation'));
  assert.equal(reputation.length,1);assert.deepEqual(reputation[0].params,[npcId,subjectId,8]);
  assert.equal(f.calls.filter(x=>x.sql.startsWith('DELETE')).length,2);
  assert.equal(f.calls.at(-1).sql,'COMMIT');assert.equal(f.released(),1);
});
test('duplicate event does not repeat reputation or propagation',async()=>{
  const f=fixture({duplicate:true});
  assert.deepEqual(await f.social.record(event),{recorded:false,heard:0});
  assert.ok(!f.calls.some(x=>x.sql.startsWith('INSERT INTO world_social_')));
});
test('conflicting event UUID and failed write roll back',async()=>{
  for(const config of [{duplicate:true,conflict:true},{broken:true}]){
    const f=fixture(config);
    await assert.rejects(f.social.record(event));
    assert.equal(f.calls.at(-1).sql,'ROLLBACK');assert.equal(f.released(),1);
  }
});
