import test from 'node:test';
import assert from 'node:assert/strict';
import {settleHealthcare} from '../server/world-healthcare.mjs';
import {BUILDINGS,planConstruction} from '../server/world-construction.mjs';
import {allocateInfrastructure} from '../server/world-infrastructure.mjs';
import {createNPCEconomy} from '../server/world-economy.mjs';
const row=(n,extra={})=>({npc_id:'cw:npc:'+String(n).padStart(8,'0'),occupation:'farmer',district:'fields',action:'work',coin:20,food:4,goods:0,material:8,hunger:0,health:100,energy:100,thirst:0,water:4,age_hours:25*8760,illness:0,born:false,...extra});
test('clinic treatment consumes exactly one material per patient and preserves reserves',()=>{
 const rows=[row(201,{occupation:'herbalist',material:3}),row(202,{illness:70}),row(203,{illness:40})];
 const p=settleHealthcare(rows,24,{clinicCapacity:10});
 assert.equal(p.report.treatments.length,1);assert.equal(p.report.materialSpent,1);
 assert.equal(p.rows[0].material,2);assert.equal(p.rows[1].illness,45);assert.equal(rows[0].material,3);
});
test('clinic capacity and two-patient medic workload are enforced',()=>{
 const rows=[row(201,{occupation:'herbalist'}),row(202,{illness:80}),row(203,{illness:70}),row(204,{illness:60})];
 assert.equal(settleHealthcare(rows,24,{clinicCapacity:0}).report.treatments.length,0);
 assert.equal(settleHealthcare(rows,24,{clinicCapacity:1}).report.treatments.length,1);
 assert.equal(settleHealthcare(rows,24,{clinicCapacity:10}).report.treatments.length,2);
 assert.equal(settleHealthcare(rows.map(r=>r.npc_id===rows[0].npc_id?{...r,born:true,age_hours:1}:r),24,{clinicCapacity:10}).report.treatments.length,0);
});
test('transmission is deterministic, district-local and uses initial infectious cohort',()=>{
 const rows=Array.from({length:200},(_,i)=>row(201+i,{illness:i<30?50:0,district:i<150?'fields':'market'}));
 const p=settleHealthcare(rows,24,{outbreak:true});
 assert.equal(p.report.infectious,30);assert.ok(p.report.infections.length>0);
 assert.ok(p.report.infections.every(id=>rows.find(r=>r.npc_id===id).district==='fields'));
 assert.deepEqual(p,settleHealthcare([...rows].reverse(),24,{outbreak:true}));
 const resting=rows.map(r=>({...r,action:'rest'}));
 assert.equal(settleHealthcare(resting,24,{outbreak:true}).report.infections.length,0);
});
test('invalid patients and capacity are rejected',()=>{
 assert.throws(()=>settleHealthcare([row(201),row(201)],24),TypeError);
 assert.throws(()=>settleHealthcare([row(201)],24,{clinicCapacity:41}),RangeError);
});
test('clinics are optional resource-funded construction with condition-based capacity',()=>{
 const rows=[row(201,{goods:6,material:12})];
 const existing=[{kind:'well',slot:1},{kind:'house',slot:1}];
 const p=planConstruction(rows,existing,{healthcare:true});
 assert.equal(p.building.kind,'clinic');assert.equal(p.spent.material,10);assert.equal(p.spent.goods,5);
 const allocation=allocateInfrastructure(rows,[{kind:'clinic',condition:50}],24);
 assert.equal(allocation.capacity.clinic,5);
 assert.equal(BUILDINGS.clinic.max,4);
});
function fixture({fail=false,replay=false}={}){
 const calls=[];let released=0;
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('INSERT INTO world_economy_tick'))return {rowCount:replay?0:1};
  if(sql.startsWith('SELECT e.entity_id'))return {rows:[row(201,{occupation:'herbalist'}),row(202,{illness:70})]};
  if(sql.startsWith('SELECT season'))return {rows:[{season:'spring',weather:'clear',event:'none'}]};
  if(sql.startsWith('SELECT kind,slot'))return {rows:[{kind:'clinic',slot:1,built_day:1,condition:100,serviced_day:1}]};
  if(sql.startsWith('INSERT INTO world_npc_economy'))return {rowCount:fail?0:2};
  return {rows:[]};
 },release(){released++}};
 return {engine:createNPCEconomy({connect:async()=>db},{dynamic:true,survival:true,life:true,multigen:true,infrastructure:true,environment:true,healthcare:true}),calls,released:()=>released};
}
test('healthcare settles before mortality and records treatment in market ledger',async()=>{
 const f=fixture(),r=await f.engine.tickShard(1,1440);
 assert.equal(r.ledger.healthcare.treatments.length,1);
 const write=JSON.parse(f.calls.find(c=>c.sql.startsWith('INSERT INTO world_npc_economy')).params[0]);
 assert.equal(write.find(x=>x.npc_id===row(202).npc_id).illness,48);
 assert.equal(f.calls.at(-1).sql,'COMMIT');assert.equal(f.released(),1);
});
test('healthcare rolls back with balance write failure and skips replay',async()=>{
 const f=fixture({fail:true});await assert.rejects(()=>f.engine.tickShard(1,1440),/ECONOMY_WRITE_CONFLICT/);
 assert.equal(f.calls.at(-1).sql,'ROLLBACK');
 const replay=fixture({replay:true});await replay.engine.tickShard(1,1440);
 assert.ok(!replay.calls.some(c=>c.sql.startsWith('SELECT e.entity_id')));
});
