import test from 'node:test';
import assert from 'node:assert/strict';
import {environmentForDay,environmentEffects,readEnvironment} from '../server/world-environment.mjs';
import {stepDynamicEconomy} from '../server/world-dynamic-economy.mjs';
import {stepSurvival} from '../server/world-survival.mjs';
import {settleLife} from '../server/world-life.mjs';
import {createNPCEconomy} from '../server/world-economy.mjs';
const row=(n,extra={})=>({npc_id:'cw:npc:'+String(n).padStart(8,'0'),occupation:'farmer',action:'work',coin:20,food:4,goods:0,material:5,hunger:0,health:100,energy:100,thirst:0,water:0,age_hours:25*8760,illness:0,born:false,...extra});
const effects=environmentEffects({season:'winter',weather:'storm',event:'drought'});
test('seasons cycle and hazards are deterministic for each three-day episode',()=>{
 assert.deepEqual([0,90,180,270,360].map(d=>environmentForDay(1,d).season),['spring','summer','autumn','winter','spring']);
 for(let d=0;d<300;d+=3){
  assert.deepEqual(environmentForDay(1,d),environmentForDay(1,d));
  assert.equal(environmentForDay(1,d).event,environmentForDay(1,d+2).event);
 }
 assert.throws(()=>environmentForDay(0,1),RangeError);
 assert.throws(()=>environmentEffects({season:'unknown'}),TypeError);
});
test('daily environment reads stored authoritative state',async()=>{
 const calls=[];
 const stored={season:'summer',weather:'heat',event:'drought'};
 const result=await readEnvironment({async query(sql,params){calls.push({sql,params});return {rows:[stored]};}},1,100);
 assert.deepEqual(result.state,stored);assert.equal(result.effects.thirstExtra,9);
 assert.match(calls[0].sql,/ON CONFLICT DO NOTHING/);
 assert.deepEqual(calls[1].params,[1,100]);
});
test('severe events reduce agricultural output without negative resource production',()=>{
 const rows=[row(201),row(202,{occupation:'cook'})];
 const p=stepDynamicEconomy(rows,24,{effects});
 assert.equal(p.ledger.producedFood,3);
 assert.equal(p.ledger.after.food,p.ledger.before.food+p.ledger.producedFood-p.ledger.consumedFood);
 assert.equal(stepDynamicEconomy(rows,24).ledger.producedFood,6);
});
test('water scarcity and exposure are bounded by infrastructure',()=>{
 const a={water:new Set(),shelter:new Set()};
 const p=stepSurvival(row(201,{action:'prepare'}),{allocation:a,effects});
 assert.equal(p.collected,0);assert.equal(p.state.thirst,10);
 const exposed=stepSurvival(row(201),{allocation:a,effects});
 assert.equal(exposed.state.health,97);
 a.shelter.add(row(201).npc_id);a.water.add(row(201).npc_id);
 assert.equal(stepSurvival(row(201),{allocation:a,effects}).state.health,100);
 assert.equal(stepSurvival(row(201,{action:'prepare'}),{allocation:a,effects}).collected,1);
});
test('outbreak increases illness risk on deterministic cohort',()=>{
 const rows=Array.from({length:200},(_,i)=>row(201+i));
 const base=settleLife(rows,24);
 const epidemic=settleLife(rows,24,{effects:environmentEffects({season:'spring',weather:'clear',event:'outbreak'})});
 assert.ok(epidemic.rows.filter(r=>r.illness>0).length>base.rows.filter(r=>r.illness>0).length);
 assert.deepEqual(epidemic,settleLife(rows,24,{effects:environmentEffects({season:'spring',weather:'clear',event:'outbreak'})}));
});
function fixture({fail=false,replay=false}={}){
 const calls=[];let released=0;
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('INSERT INTO world_economy_tick'))return {rowCount:replay?0:1};
  if(sql.startsWith('SELECT e.entity_id'))return {rows:[row(201)]};
  if(sql.startsWith('SELECT season'))return {rows:[{season:'winter',weather:'storm',event:'drought'}]};
  if(sql.startsWith('SELECT kind,slot'))return {rows:[]};
  if(sql.startsWith('INSERT INTO world_npc_economy'))return {rowCount:fail?0:1};
  return {rows:[]};
 },release(){released++}};
 return {engine:createNPCEconomy({connect:async()=>db},{dynamic:true,survival:true,life:true,multigen:true,infrastructure:true,environment:true}),calls,released:()=>released};
}
test('hourly settlement persists environment and applies its effects atomically',async()=>{
 const f=fixture(),r=await f.engine.tickShard(1,1440);
 assert.equal(r.ledger.producedFood,0);assert.equal(r.ledger.environment.state.event,'drought');
 assert.ok(f.calls.some(c=>c.sql.startsWith('INSERT INTO world_environment_day')));
 assert.equal(JSON.parse(f.calls.find(c=>c.sql.startsWith('INSERT INTO world_market_hour')).params[2]).ledger.environment.state.weather,'storm');
 assert.equal(f.calls.at(-1).sql,'COMMIT');assert.equal(f.released(),1);
});
test('environment writes rollback with economy failure and replay skips effects',async()=>{
 const f=fixture({fail:true});await assert.rejects(()=>f.engine.tickShard(1,1440),/ECONOMY_WRITE_CONFLICT/);
 assert.equal(f.calls.at(-1).sql,'ROLLBACK');
 const replay=fixture({replay:true});await replay.engine.tickShard(1,1440);
 assert.ok(!replay.calls.some(c=>c.sql.includes('world_environment_day')));
});
