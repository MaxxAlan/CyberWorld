import test from 'node:test';
import assert from 'node:assert/strict';
import {initialSurvival,prioritizeNeeds,stepSurvival,settleSurvival} from '../server/world-survival.mjs';
import {createNPCEconomy} from '../server/world-economy.mjs';
import {createWorldSimulation,generateNPCShard} from '../server/world-simulation.mjs';
import {decideNPC} from '../server/world-decision.mjs';
const state=(extra={})=>({...initialSurvival(),hunger:0,action:'work',...extra});
test('critical needs override schedules deterministically',()=>{
 assert.equal(prioritizeNeeds('work',state({thirst:80,water:0,health:10})),'prepare');
 assert.equal(prioritizeNeeds('work',state({energy:10})),'rest');
 assert.equal(prioritizeNeeds('work',state({hunger:70})),'meal');
 assert.equal(prioritizeNeeds('work',state()),'work');
});
test('water collection and drinking conserve explicitly counted water',()=>{
 const r=stepSurvival(state({thirst:80,water:0,action:'prepare'}));
 assert.equal(r.collected,3);assert.equal(r.drank,1);assert.equal(r.state.water,2);
 assert.equal(r.state.thirst,66);
 const batch=settleSurvival([state({thirst:80,water:0,action:'prepare'}),state({thirst:20})]);
 assert.equal(batch.ledger.afterWater,batch.ledger.beforeWater+batch.ledger.collected-batch.ledger.drank);
});
test('exertion depletes energy, deprivation damages health and rest recovers',()=>{
 assert.equal(stepSurvival(state()).state.energy,92);
 assert.equal(stepSurvival(state({energy:0,water:0,thirst:95})).state.health,92);
 const rest=stepSurvival(state({action:'rest',health:50,energy:60}));
 assert.equal(rest.state.energy,78);assert.equal(rest.state.health,54);
 assert.equal(stepSurvival(state({health:0,thirst:100,water:0})).state.health,0);
 assert.throws(()=>stepSurvival(state({water:-1})),TypeError);
});
test('preparation is protected from discretionary social intent',()=>{
 const r=decideNPC({npcId:'cw:npc:00000201',occupation:'smith',action:'prepare',minute:600,memories:[{source:'direct',score:60,world_minute:590,subject_id:'cw:player:a',action:'help'}]});
 assert.equal(r.intent,'routine');
});
function fixture({replay=false,broken=false}={}){
 const calls=[];let released=0;
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('INSERT INTO world_economy_tick'))return {rowCount:replay?0:1};
  if(sql.startsWith('SELECT e.entity_id'))return {rows:[{npc_id:'cw:npc:00000201',coin:20,food:4,goods:0,material:2,occupation:'smith',...state({action:'prepare',water:0,thirst:80})}]};
  if(sql.startsWith('INSERT INTO world_npc_economy'))return {rowCount:1};
  if(sql.startsWith('INSERT INTO world_market_hour')&&broken)throw Error('ledger failed');
  return {rows:[]};
 },release(){released++}};
 return {engine:createNPCEconomy({connect:async()=>db},{dynamic:true,survival:true}),calls,released:()=>released};
}
test('survival settles atomically with hourly economy and rejects replay',async()=>{
 const f=fixture(),r=await f.engine.tickShard(1,600);
 const write=f.calls.find(c=>c.sql.startsWith('INSERT INTO world_npc_economy'));
 assert.match(write.sql,/water=EXCLUDED.water/);
 assert.equal(JSON.parse(write.params[0])[0].water,2);
 assert.equal(r.ledger.survival.drank,1);
 assert.equal(f.calls.at(-1).sql,'COMMIT');assert.equal(f.released(),1);
 const replay=fixture({replay:true});
 assert.equal((await replay.engine.tickShard(1,600)).updated,0);
 assert.ok(!replay.calls.some(c=>c.sql.startsWith('INSERT INTO world_npc_economy')));
});
test('ledger failure rolls back all survival and economy state',async()=>{
 const f=fixture({broken:true});
 await assert.rejects(f.engine.tickShard(1,600),/ledger failed/);
 assert.equal(f.calls.at(-1).sql,'ROLLBACK');assert.equal(f.released(),1);
 assert.throws(()=>createNPCEconomy({}, {survival:true}),TypeError);
});
test('schedule reads persisted needs and writes a recovery action',async()=>{
 const calls=[];
 const row={...generateNPCShard(1)[0],...state({energy:5})};
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('SELECT e.entity_id'))return {rows:[row]};
  if(sql.startsWith('INSERT'))return {rowCount:1};
  return {rows:[]};
 },release(){}};
 const sim=createWorldSimulation({connect:async()=>db},{survival:true});
 await sim.tickShard(1,600);
 const write=calls.find(c=>c.sql.startsWith('INSERT'));
 assert.equal(JSON.parse(write.params[0])[0].action,'rest');
 assert.match(calls[1].sql,/world_npc_economy/);
});
