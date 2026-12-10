import test from 'node:test';
import assert from 'node:assert/strict';
import {planEducation,persistEducation} from '../server/world-education.mjs';
import {planConstruction} from '../server/world-construction.mjs';
import {allocateInfrastructure} from '../server/world-infrastructure.mjs';
import {stepDynamicEconomy} from '../server/world-dynamic-economy.mjs';
import {createNPCEconomy} from '../server/world-economy.mjs';
const id=n=>'cw:npc:'+String(n).padStart(8,'0');
const row=(n,x={})=>({npc_id:id(n),occupation:'farmer',district:'fields',action:'work',coin:20,food:4,goods:6,material:20,hunger:0,health:100,energy:100,thirst:0,water:4,age_hours:25*8760,illness:0,born:false,literacy:0,experience:0,...x});
const child=n=>row(n,{born:true,age_hours:8*8760,action:'rest'});
test('school capacity and teacher load limit lessons to five pupils each',()=>{
 const rows=[row(201,{occupation:'scribe'}),...Array.from({length:8},(_,i)=>child(202+i))];
 const p=planEducation(rows,8,15);
 assert.equal(p.report.learners.length,5);
 assert.deepEqual(p.report.teachers,[id(201)]);
 assert.equal(p.rows[1].literacy,1);assert.equal(rows[1].literacy,0);
 assert.equal(planEducation(rows,20,15).report.learners.length,0);
 assert.equal(planEducation(rows,8,3).report.learners.length,3);
 assert.deepEqual(p.report,planEducation([...rows].reverse(),8,15).report);
});
test('children do not gain occupational experience and unhealthy pupils cannot attend',()=>{
 const rows=[row(201,{occupation:'scribe'}),{...child(202),hunger:70},{...child(203),age_hours:1},{...child(204),action:'work'},child(205)];
 const p=planEducation(rows,8,15);
 assert.deepEqual(p.report.learners.map(x=>x.npc_id),[id(205)]);
 assert.equal(p.rows.find(r=>r.npc_id===id(204)).experience,0);
 assert.equal(p.report.practice.length,1);
});
test('experience and literacy are capped, previous experience gates productivity',()=>{
 const p=planEducation([row(201,{experience:499,literacy:60}),row(202,{experience:10000}),row(203,{action:'rest',experience:500})],8,0);
 assert.equal(p.rows[0].experience,501);assert.equal(p.rows[1].experience,10000);
 assert.equal(p.bonus.has(id(201)),false);assert.equal(p.bonus.has(id(202)),true);assert.equal(p.bonus.has(id(203)),false);
 assert.throws(()=>planEducation([row(201),row(201)],8,0),TypeError);
});
test('schools use actual resources and condition-scaled capacity',()=>{
 const p=planConstruction([row(201),child(202)],[{kind:'well',slot:1},{kind:'house',slot:1}],{education:true});
 assert.equal(p.building.kind,'school');assert.deepEqual(p.spent,{material:12,goods:5});
 assert.equal(allocateInfrastructure([], [{kind:'school',condition:50}],8).capacity.school,7);
});
test('skilled production conserves crafting input and teachers forgo production',()=>{
 const rows=[row(201,{experience:500}),row(202,{occupation:'smith',experience:500}),row(203,{occupation:'scribe'}),child(204)];
 const p=planEducation(rows,8,15);
 const e=stepDynamicEconomy(p.rows,8,{education:{bonus:p.bonus,teachers:new Set(p.report.teachers)}});
 assert.equal(e.ledger.producedFood,4);assert.equal(e.ledger.producedGoods,2);assert.equal(e.ledger.usedMaterial,2);
});
test('skill persistence uses monotonic checked writes',async()=>{
 const p=planEducation([row(201)],8);
 const calls=[];
 await persistEducation({async query(sql,params){calls.push({sql,params});return {rowCount:1};}},p.rows,8);
 assert.match(calls[0].sql,/world_npc_skill.last_hour<EXCLUDED.last_hour/);
 assert.equal(JSON.parse(calls[0].params[0])[0].experience,1);
 await assert.rejects(()=>persistEducation({async query(){return {rowCount:0};}},p.rows,8),/EDUCATION_WRITE_CONFLICT/);
});
function fixture({fail=false,replay=false}={}){
 const calls=[];
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('INSERT INTO world_economy_tick'))return {rowCount:replay?0:1};
  if(sql.startsWith('SELECT e.entity_id'))return {rows:[row(201,{occupation:'scribe'}),child(202)]};
  if(sql.startsWith('SELECT season'))return {rows:[{season:'spring',weather:'clear',event:'none'}]};
  if(sql.startsWith('SELECT kind,slot'))return {rows:[{kind:'school',slot:1,built_day:0,condition:100,serviced_day:0}]};
  if(sql.startsWith('INSERT INTO world_npc_economy'))return {rowCount:2};
  if(sql.startsWith('INSERT INTO world_npc_skill'))return {rowCount:fail?0:2};
  return {rows:[]};
 },release(){}};
 return {engine:createNPCEconomy({connect:async()=>db},{dynamic:true,survival:true,life:true,multigen:true,infrastructure:true,environment:true,healthcare:true,education:true}),calls};
}
test('education is atomic with economy, recorded in ledger, and replay-safe',async()=>{
 const f=fixture(),p=await f.engine.tickShard(1,480);
 assert.equal(p.ledger.education.learners.length,1);
 assert.equal(p.ledger.producedGoods,0);
 assert.equal(f.calls.at(-1).sql,'COMMIT');
 const bad=fixture({fail:true});await assert.rejects(()=>bad.engine.tickShard(1,480),/EDUCATION_WRITE_CONFLICT/);
 assert.equal(bad.calls.at(-1).sql,'ROLLBACK');
 const replay=fixture({replay:true});await replay.engine.tickShard(1,480);
 assert.ok(!replay.calls.some(c=>c.sql.startsWith('INSERT INTO world_npc_skill')));
});
