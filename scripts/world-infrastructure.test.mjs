import test from 'node:test';
import assert from 'node:assert/strict';
import {serviceInfrastructure,allocateInfrastructure,prepareInfrastructure} from '../server/world-infrastructure.mjs';
import {stepDynamicEconomy} from '../server/world-dynamic-economy.mjs';
import {stepSurvival} from '../server/world-survival.mjs';
import {createNPCEconomy} from '../server/world-economy.mjs';
const row=(n,extra={})=>({npc_id:'cw:npc:'+String(n).padStart(8,'0'),occupation:'farmer',action:'work',coin:20,food:4,goods:0,material:5,hunger:0,health:100,energy:50,thirst:0,water:0,age_hours:25*8760,illness:0,born:false,...extra});
const building=(kind,extra={})=>({kind,slot:1,built_day:0,condition:100,serviced_day:null,...extra});
test('daily wear and repairs consume material once while retaining reserves',()=>{
 const input=[row(201,{material:3})],assets=[building('well',{condition:70})];
 const p=serviceInfrastructure(input,assets,1);
 assert.equal(p.assets[0].condition,88);assert.equal(p.rows[0].material,2);assert.equal(p.spent,1);
 assert.equal(input[0].material,3);
 const again=serviceInfrastructure(p.rows,p.assets,1);
 assert.equal(again.spent,0);assert.equal(again.changed.length,0);
 assert.equal(serviceInfrastructure(p.rows,p.assets,2).assets[0].condition,86);
});
test('insufficient materials, children and sick adults cannot fund repairs',()=>{
 const p=serviceInfrastructure([row(201,{material:2}),row(202,{born:true,age_hours:1}),row(203,{health:20})],[building('well',{condition:39})],1);
 assert.equal(p.spent,0);assert.equal(p.assets[0].condition,37);
 assert.equal(allocateInfrastructure(p.rows,p.assets,24).capacity.well,0);
});
test('service capacity is bounded, prioritizes children and urgent water needs',()=>{
 const input=Array.from({length:30},(_,i)=>row(201+i,{action:'prepare',thirst:i}));
 input[29].born=true;input[29].age_hours=1;
 const a=allocateInfrastructure(input,[building('well',{condition:50}),building('house')],1);
 assert.equal(a.water.size,12);assert.equal(a.shelter.size,6);
 assert.ok(a.water.has(input[29].npc_id));assert.ok(a.shelter.has(input[29].npc_id));
});
test('farm and workshop improve output while preserving material accounting',()=>{
 const rows=[row(201),row(202,{occupation:'smith'})];
 const a=allocateInfrastructure(rows,[building('farm'),building('workshop')],24);
 const p=stepDynamicEconomy(rows,24,{allocation:a});
 assert.equal(p.ledger.producedFood,4);assert.equal(p.ledger.producedGoods,2);assert.equal(p.ledger.usedMaterial,2);
 const normal=stepDynamicEconomy(rows,24);
 assert.equal(normal.ledger.producedFood,3);assert.equal(normal.ledger.producedGoods,1);
});
test('shelter improves recovery and well access improves collection',()=>{
 const a=allocateInfrastructure([row(201,{action:'prepare'}),row(202,{action:'rest'})],[building('well'),building('house')],24);
 assert.equal(stepSurvival(row(201,{action:'prepare'}),{allocation:a}).collected,3);
 assert.equal(stepSurvival(row(203,{action:'prepare'}),{allocation:a}).collected,1);
 assert.equal(stepSurvival(row(202,{action:'rest'}),{allocation:a}).state.energy,68);
 assert.equal(stepSurvival(row(203,{action:'rest'}),{allocation:a}).state.energy,60);
});
test('repair budget capped at eight buildings per day',()=>{
 const assets=Array.from({length:12},(_,i)=>building('house',{slot:i+1,condition:70}));
 const p=serviceInfrastructure([row(201,{material:100})],assets,1);
 assert.equal(p.repairs.length,8);assert.equal(p.spent,8);assert.equal(p.changed.length,12);
});
function fixture({replay=false,fail=false}={}){
 const calls=[];let releases=0;
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('INSERT INTO world_economy_tick'))return {rowCount:replay?0:1};
  if(sql.startsWith('SELECT e.entity_id'))return {rows:[row(201)]};
  if(sql.startsWith('SELECT kind,slot'))return {rows:[building('farm',{condition:70})]};
  if(sql.startsWith('UPDATE world_settlement_building'))return {rowCount:1};
  if(sql.startsWith('INSERT INTO world_npc_economy'))return {rowCount:fail?0:1};
  return {rows:[]};
 },release(){releases++}};
 return {engine:createNPCEconomy({connect:async()=>db},{dynamic:true,survival:true,life:true,multigen:true,infrastructure:true}),calls,released:()=>releases};
}
test('maintenance, production and survival share an atomic hourly settlement',async()=>{
 const f=fixture(),r=await f.engine.tickShard(1,1440);
 assert.equal(r.ledger.infrastructure.materialSpent,1);
 assert.equal(r.ledger.producedFood,4);
 assert.equal(JSON.parse(f.calls.find(c=>c.sql.startsWith('INSERT INTO world_npc_economy')).params[0])[0].material,4);
 assert.equal(f.calls.at(-1).sql,'COMMIT');assert.equal(f.released(),1);
 const bad=fixture({fail:true});await assert.rejects(bad.engine.tickShard(1,1440),/ECONOMY_WRITE_CONFLICT/);
 assert.equal(bad.calls.at(-1).sql,'ROLLBACK');
 const replay=fixture({replay:true});await replay.engine.tickShard(1,1440);
 assert.ok(!replay.calls.some(c=>c.sql.startsWith('UPDATE world_settlement_building')));
});
