import test from 'node:test';
import assert from 'node:assert/strict';
import {planKnowledgeExchange,createKnowledgeExchange,settleKnowledgeExchange} from '../server/world-knowledge-exchange.mjs';
const tech=(technology,progress,unlocked_hour=null)=>({technology,progress,unlocked_hour});
const side=(shard,technologies=[],x={})=>({shard,treasury:40,ready:true,technologies,...x});
const donor=()=>side(2,[tech('crop-rotation',100,12),tech('water-management',150,20)]);
test('licensed knowledge transfers progress and preserves total treasury',()=>{
 const a=side(1,[tech('crop-rotation',90)]),b=donor();
 const p=planKnowledgeExchange(a,b,20,48);
 assert.deepEqual(p.transfers,[{source:2,destination:1,technology:'crop-rotation',before:90,progress:100,points:10,unlocked_hour:48,fee:8}]);
 assert.deepEqual(p.treasuries.map(x=>x.treasury),[32,48]);
 assert.equal(a.technologies[0].progress,90);
});
test('pact, readiness, affordability and treasury limits gate transfer',()=>{
 for(const [a,b,trust] of [[side(1),donor(),9],[side(1,[],{ready:false}),donor(),20],[side(1,[],{treasury:7}),donor(),20],[side(1),{...donor(),treasury:1000000000},20]]){
  assert.equal(planKnowledgeExchange(a,b,trust,48).transfers.length,0);
 }
});
test('knowledge cannot skip prerequisites or use a discovery in the same hour',()=>{
 const p=planKnowledgeExchange(side(1),donor(),20,48);
 assert.equal(p.transfers[0].technology,'crop-rotation');assert.equal(p.transfers[0].progress,20);
 const next=planKnowledgeExchange(side(1,[tech('crop-rotation',100,48)]),donor(),20,48);
 assert.equal(next.transfers.length,0);
 const later=planKnowledgeExchange(side(1,[tech('crop-rotation',100,48)]),donor(),20,49);
 assert.equal(later.transfers[0].technology,'water-management');
 assert.equal(planKnowledgeExchange(side(1),side(2,[tech('crop-rotation',100,48)]),20,48).transfers.length,0);
 assert.throws(()=>planKnowledgeExchange(side(1,[tech('precision-crafting',1)]),donor(),20,48),/EXCHANGE_PREREQUISITE/);
});
function fixture({replay=false,fail=false,notReady=false,trust=20}={}){
 const calls=[];let released=0;
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('SELECT trust'))return {rows:[{trust}]};
  if(sql.startsWith('SELECT c.shard'))return {rows:(notReady?[side(1)]:[side(1),donor()]).map(({technologies,...s})=>s)};
  if(sql.startsWith('INSERT INTO world_knowledge_exchange_day'))return {rowCount:replay?0:1};
  if(sql.startsWith('SELECT technology'))return {rows:params[0]===1?[]:donor().technologies};
  if(sql.startsWith('INSERT INTO world_shard_technology'))return {rowCount:1};
  if(sql.startsWith('UPDATE world_council'))return {rowCount:fail?0:1};
  return {rows:[]};
 },release(){released++}};
 return {engine:createKnowledgeExchange({connect:async()=>db}),calls,released:()=>released};
}
test('exchange locks both shards and persists paid progress in one transaction',async()=>{
 const f=fixture(),p=await f.engine.tickPair(1,2,2880);
 assert.equal(p.transfers,1);
 assert.deepEqual(f.calls.filter(c=>c.sql.includes('pg_advisory_xact_lock')).map(c=>c.params),[[1616,1],[1616,2]]);
 assert.deepEqual(f.calls.find(c=>c.sql.startsWith('INSERT INTO world_shard_technology')).params,[1,'crop-rotation',20,null,48,0]);
 assert.match(f.calls.find(c=>c.sql.startsWith('SELECT c.shard')).sql,/t.last_hour=\$2/);
 assert.equal(f.calls.at(-1).sql,'COMMIT');assert.equal(f.released(),1);
});
test('replay, missing readiness and no pact skip payment; conflicts roll back',async()=>{
 for(const opts of [{replay:true},{notReady:true},{trust:0}]){
  const f=fixture(opts);await f.engine.tickPair(1,2,2880);
  assert.ok(!f.calls.some(c=>c.sql.startsWith('INSERT INTO world_shard_technology')));
 }
 const bad=fixture({fail:true});await assert.rejects(()=>bad.engine.tickPair(1,2,2880),/KNOWLEDGE_TREASURY_CONFLICT/);
 assert.equal(bad.calls.at(-1).sql,'ROLLBACK');assert.equal(bad.released(),1);
});
test('knowledge exchange follows configured active trade routes',async()=>{
 const calls=[],engine={async tickPair(...args){calls.push(args);return 1;}};
 await settleKnowledgeExchange(engine,[8,1,2],2880,[{first:1,second:8,capacity:4,fee:1}]);
 assert.deepEqual(calls,[[1,8,2880]]);
 calls.length=0;await settleKnowledgeExchange(engine,[8,1,2],2880);
 assert.deepEqual(calls,[[1,2,2880]]);
});
