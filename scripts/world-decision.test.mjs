import test from 'node:test';
import assert from 'node:assert/strict';
import {decideNPC,createNPCDecisionEngine,withNPCDecisions} from '../server/world-decision.mjs';
const npcId='cw:npc:00000201',a='cw:player:a',b='cw:npc:00000202';
const base={npcId,occupation:'smith',action:'work',minute:600,memories:[]};
const memory=(overrides={})=>({subject_id:a,world_minute:590,score:45,source:'direct',action:'help',knows:false,...overrides});
const decide=(memories,overrides={})=>decideNPC({...base,memories,...overrides});
test('direct threat takes priority over trust and distinguishes guards',()=>{
  const memories=[memory(),memory({subject_id:b,action:'attack',score:-20})];
  assert.deepEqual(decide(memories),{intent:'avoid',reason:'direct-threat',target_id:b});
  assert.equal(decide(memories,{occupation:'guard'}).intent,'alert-guard');
});
test('hearsay prompts guard investigation but not hostility in civilians',()=>{
  const heard=[memory({action:'attack',source:'heard',score:0})];
  assert.equal(decide(heard).intent,'routine');
  assert.equal(decide(heard,{occupation:'guard'}).intent,'investigate');
});
test('trust, acquaintance and rest use context',()=>{
  assert.equal(decide([memory()]).intent,'offer-help');
  assert.equal(decide([memory()],{action:'rest'}).intent,'routine');
  assert.equal(decide([memory({score:2,knows:true})],{action:'social'}).intent,'socialize');
});
test('stale, future and self memories ignored; tie break stable',()=>{
  assert.equal(decide([memory({world_minute:601}),memory({subject_id:npcId})]).intent,'routine');
  assert.equal(decide([memory({action:'attack',score:-20,world_minute:100})]).intent,'routine');
  const pair=[memory(),memory({subject_id:b})];
  assert.deepEqual(decide(pair),decide([...pair].reverse()));
  assert.throws(()=>decide(Array.from({length:9},()=>memory())),TypeError);
});
function fixture({empty=false,broken=false}={}){
  const calls=[];let released=0;
  const db={async query(sql,params){
    calls.push({sql,params});
    if(sql.startsWith('SELECT'))return {rows:empty?[]:[{entity_id:npcId,occupation:'smith',action:'work',memories:[memory()]}]};
    if(sql.startsWith('INSERT')){if(broken)throw Error('failed');return {rowCount:1};}
    return {rows:[]};
  },release(){released++}};
  return {engine:createNPCDecisionEngine({connect:async()=>db}),calls,released:()=>released};
}
test('bounded DB context and monotonic persisted intent',async()=>{
  const f=fixture();
  assert.deepEqual(await f.engine.tickShard(1,600),{shard:1,visited:1,updated:1});
  assert.match(f.calls[1].sql,/LIMIT 8/);assert.match(f.calls[1].sql,/LIMIT 200/);
  assert.match(f.calls[2].sql,/world_npc_intent.world_minute<EXCLUDED.world_minute/);
  assert.deepEqual(JSON.parse(f.calls[2].params[0]),[{npc_id:npcId,world_minute:600,intent:'offer-help',reason:'direct-trust',target_id:a}]);
  assert.equal(f.calls.at(-1).sql,'COMMIT');assert.equal(f.released(),1);
});
test('empty, invalid and failed ticks do not leak transactions',async()=>{
  const empty=fixture({empty:true});
  assert.deepEqual(await empty.engine.tickShard(1,600),{shard:1,visited:0,updated:0});
  assert.equal(empty.calls.length,3);
  await assert.rejects(empty.engine.tickShard(0,600),RangeError);
  const failed=fixture({broken:true});
  await assert.rejects(failed.engine.tickShard(1,600),/failed/);
  assert.equal(failed.calls.at(-1).sql,'ROLLBACK');assert.equal(failed.released(),1);
});
test('scheduler composes schedule then intent, skips intent on schedule failure',async()=>{
  const calls=[];
  const sim={async tickShard(s,m){calls.push(['schedule',s,m]);return 1;}};
  const engine={async tickShard(s,m){calls.push(['intent',s,m]);return 2;}};
  assert.deepEqual(await withNPCDecisions(sim,engine).tickShard(1,600),{schedule:1,intent:2});
  assert.deepEqual(calls,[['schedule',1,600],['intent',1,600]]);
  await assert.rejects(withNPCDecisions({async tickShard(){throw Error('failed');}},engine).tickShard(1,601));
  assert.equal(calls.length,2);
});
