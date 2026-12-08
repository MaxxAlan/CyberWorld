import test from 'node:test';
import assert from 'node:assert/strict';
import {planResearch,prepareResearch} from '../server/world-research.mjs';
import {stepDynamicEconomy} from '../server/world-dynamic-economy.mjs';
import {stepSurvival} from '../server/world-survival.mjs';
import {createNPCEconomy} from '../server/world-economy.mjs';
const id=n=>'cw:npc:'+String(n).padStart(8,'0');
const row=(n,x={})=>({npc_id:id(n),occupation:'scribe',district:'commons',action:'work',coin:20,food:4,goods:6,material:20,hunger:0,health:100,energy:100,thirst:0,water:4,age_hours:25*8760,illness:0,born:false,literacy:60,experience:500,...x});
const tech=(technology,progress,unlocked_hour=null)=>({technology,progress,unlocked_hour});
test('research consumes real material and respects hall capacity and teacher workload',()=>{
 const input=Array.from({length:6},(_,i)=>row(201+i));
 const p=planResearch(input,[],24,{capacity:10,teachers:new Set([id(201)])});
 assert.equal(p.report.contributions.length,4);assert.equal(p.report.materialSpent,4);
 assert.equal(p.changed.progress,12);assert.equal(p.researchers.has(id(201)),false);
 assert.equal(input[1].material,20);
 assert.equal(planResearch(input,[],24,{capacity:0}).changed,null);
});
test('technology unlock is delayed until next hour and prerequisites are enforced',()=>{
 const p=planResearch([row(201)],[tech('crop-rotation',98)],24,{capacity:1});
 assert.equal(p.changed.progress,100);assert.equal(p.changed.unlocked_hour,24);
 assert.equal(p.report.unlockedNow,'crop-rotation');assert.equal(p.unlocked.has('crop-rotation'),false);
 const next=planResearch([row(201)],[p.changed],25,{capacity:1});
 assert.equal(next.unlocked.has('crop-rotation'),true);assert.equal(next.changed.technology,'water-management');
 assert.throws(()=>planResearch([],[tech('precision-crafting',1)],24),/TECHNOLOGY_PREREQUISITE/);
});
test('adult self-study bootstraps literacy without consuming personal reserve',()=>{
 const p=planResearch([row(201,{literacy:59,material:3}),row(202,{literacy:0,material:2}),row(203,{born:true,age_hours:1})],[],24,{capacity:4});
 assert.equal(p.rows[0].literacy,60);assert.equal(p.rows[0].material,2);
 assert.equal(p.report.study.length,1);assert.equal(p.report.materialSpent,1);
 assert.equal(p.changed,null);assert.equal(p.researchers.has(id(201)),true);
});
test('technology boosts farm, craft and well yields while research forgoes production',()=>{
 const rows=[row(201,{occupation:'farmer'}),row(202,{occupation:'smith'}),row(203)];
 const research={unlocked:new Set(['crop-rotation','water-management','precision-crafting']),researchers:new Set([id(203)])};
 const e=stepDynamicEconomy(rows,24,{research});
 assert.equal(e.ledger.producedFood,4);assert.equal(e.ledger.producedGoods,2);assert.equal(e.ledger.usedMaterial,2);
 const s=stepSurvival(row(201,{action:'prepare',water:0}),{allocation:{water:new Set([id(201)]),shelter:new Set()},research});
 assert.equal(s.collected,4);
});
test('technology write is monotonic and conflicts reject',async()=>{
 const calls=[];
 const db={async query(sql,params){calls.push({sql,params});return sql.startsWith('SELECT')?{rows:[]}:{rowCount:1};}};
 await prepareResearch(db,1,24,[row(201)],{capacity:1});
 assert.deepEqual(calls[1].params,[1,'crop-rotation',3,null,24]);
 assert.match(calls[1].sql,/last_hour<EXCLUDED.last_hour/);
 await assert.rejects(()=>prepareResearch({async query(sql){return sql.startsWith('SELECT')?{rows:[]}:{rowCount:0};}},1,24,[row(201)],{capacity:1}),/RESEARCH_WRITE_CONFLICT/);
});
function fixture({fail=false,replay=false}={}){
 const calls=[];
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('INSERT INTO world_economy_tick'))return {rowCount:replay?0:1};
  if(sql.startsWith('SELECT e.entity_id'))return {rows:[row(201)]};
  if(sql.startsWith('SELECT season'))return {rows:[{season:'spring',weather:'clear',event:'none'}]};
  if(sql.startsWith('SELECT kind,slot'))return {rows:[{kind:'hall',slot:1,built_day:1,condition:100,serviced_day:1}]};
  if(sql.startsWith('SELECT technology'))return {rows:[]};
  if(sql.startsWith('INSERT INTO world_shard_technology')||sql.startsWith('INSERT INTO world_npc_economy'))return {rowCount:1};
  if(sql.startsWith('INSERT INTO world_npc_skill'))return {rowCount:fail?0:1};
  return {rows:[]};
 },release(){}};
 return {engine:createNPCEconomy({connect:async()=>db},{dynamic:true,survival:true,life:true,multigen:true,infrastructure:true,environment:true,healthcare:true,education:true,research:true}),calls};
}
test('research material, progress and skills share hourly transaction and replay guard',async()=>{
 const f=fixture(),p=await f.engine.tickShard(1,1440);
 assert.equal(p.ledger.research.materialSpent,1);assert.equal(p.ledger.producedGoods,0);
 assert.equal(JSON.parse(f.calls.find(c=>c.sql.startsWith('INSERT INTO world_npc_economy')).params[0])[0].material,19);
 assert.equal(f.calls.at(-1).sql,'COMMIT');
 const bad=fixture({fail:true});await assert.rejects(()=>bad.engine.tickShard(1,1440),/EDUCATION_WRITE_CONFLICT/);
 assert.equal(bad.calls.at(-1).sql,'ROLLBACK');
 const replay=fixture({replay:true});await replay.engine.tickShard(1,1440);
 assert.ok(!replay.calls.some(c=>c.sql.includes('world_shard_technology')));
});
