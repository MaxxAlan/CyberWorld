import test from 'node:test';
import assert from 'node:assert/strict';
import {planJustice,createJusticeEngine,withJustice} from '../server/world-justice.mjs';
const id=n=>'cw:npc:'+String(n).padStart(8,'0');
const row=(n,extra={})=>({npc_id:id(n),coin:20,health:100,age_hours:25*8760,born:false,occupation:'farmer',...extra});
const event=(n,extra={})=>({event_id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),victim_id:id(201),offender_id:id(202),world_minute:500,direct:true,...extra});
const residents=()=>[row(201),row(202),row(203,{occupation:'guard'}),row(204)];
test('verified attack transfers bounded restitution with independent officials',()=>{
 const input=residents(),p=planJustice(input,[event(1)],id(204),600);
 assert.equal(p.cases[0].verdict,'liable');assert.equal(p.cases[0].compensation,10);
 assert.equal(p.cases[0].guard_id,id(203));
 assert.deepEqual(p.changes,[{npc_id:id(201),before:20,coin:30},{npc_id:id(202),before:20,coin:10}]);
 assert.equal(input[0].coin,20);
});
test('hearsay and minor offenders do not incur financial punishment',()=>{
 for(const [rows,e,reason] of [[residents(),event(1,{direct:false}),'no-direct-evidence'],
  [residents().map(r=>r.npc_id===id(202)?{...r,born:true,age_hours:100}:r),event(2),'minor-offender']]){
  const p=planJustice(rows,[e],id(204),600);
  assert.equal(p.cases[0].reason,reason);assert.equal(p.cases[0].verdict,'dismissed');assert.equal(p.changes.length,0);
 }
});
test('missing or conflicted officials defer rather than punish',()=>{
 assert.equal(planJustice(residents(),[event(1)],id(201),600).cases.length,0);
 assert.equal(planJustice(residents().filter(r=>r.npc_id!==id(203)),[event(1)],id(204),600).cases.length,0);
});
test('multiple cases cannot overdraw balances or exceed recipient cap',()=>{
 const rows=residents().map(r=>r.npc_id===id(201)?{...r,coin:999994}:r);
 const p=planJustice(rows,[event(2),event(1)],id(204),600);
 assert.deepEqual(p.cases.map(c=>c.compensation),[6,0]);
 assert.equal(p.changes[0].coin,1000000);assert.equal(p.changes[1].coin,14);
 assert.throws(()=>planJustice(rows,[event(1),event(1)],id(204),600),TypeError);
 assert.throws(()=>planJustice(rows,[event(1,{world_minute:601})],id(204),600),TypeError);
});
function fixture({replay=false,fail=false}={}){
 const calls=[];let released=0;
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('SELECT steward_id'))return {rows:[{steward_id:id(204)}]};
  if(sql.startsWith('SELECT e.entity_id'))return {rows:residents()};
  if(sql.startsWith('SELECT w.event_id'))return {rows:replay?[]:[event(1)]};
  if(sql.startsWith('UPDATE world_npc_economy'))return {rowCount:2};
  if(sql.startsWith('INSERT INTO world_justice_case'))return {rowCount:fail?0:1};
  return {rows:[]};
 },release(){released++}};
 return {engine:createJusticeEngine({connect:async()=>db}),calls,released:()=>released};
}
test('case settlement filters trusted direct memory and commits restitution atomically',async()=>{
 const f=fixture(),r=await f.engine.tickShard(1,600);
 assert.equal(r.decided,1);assert.equal(r.compensation,10);
 const q=f.calls.find(c=>c.sql.startsWith('SELECT w.event_id'));
 assert.match(q.sql,/m.source='direct'/);assert.match(q.sql,/NOT EXISTS\(SELECT 1 FROM world_justice_case/);
 assert.equal(f.calls.at(-1).sql,'COMMIT');assert.equal(f.released(),1);
});
test('replay skips payment and duplicate case insertion rolls back',async()=>{
 const f=fixture({replay:true});assert.equal((await f.engine.tickShard(1,600)).decided,0);
 assert.ok(!f.calls.some(c=>c.sql.startsWith('UPDATE world_npc_economy')));
 const bad=fixture({fail:true});await assert.rejects(bad.engine.tickShard(1,600),/JUSTICE_CASE_CONFLICT/);
 assert.equal(bad.calls.at(-1).sql,'ROLLBACK');assert.equal(bad.released(),1);
});
test('justice phase follows civic settlement',async()=>{
 const seen=[];const sim=withJustice({async tickShard(){seen.push('civic');return 1;}},{async tickShard(){seen.push('justice');return 2;}});
 assert.deepEqual(await sim.tickShard(1,600),{world:1,justice:2});assert.deepEqual(seen,['civic','justice']);
});
