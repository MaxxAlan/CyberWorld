import test from 'node:test';
import assert from 'node:assert/strict';
import {nextBirthSlot,eligiblePartner,chooseUnions,birthFunding,childProfile,createNPCFamily,withNPCFamily} from '../server/world-family.mjs';
import {settleLife} from '../server/world-life.mjs';
const id=n=>'cw:npc:'+String(n).padStart(8,'0');
const row=(n,extra={})=>({npc_id:id(n),age_hours:25*8760,health:100,hunger:0,thirst:0,illness:0,coin:20,food:4,water:4,founder:true,union_member:false,profile:{occupation:'farmer',district:'fields',faction:'residents'},...extra});
const pair=(a,b,score=50)=>({first_id:id(a),second_id:id(b),score,reverse_score:score});
test('only unused reserved slots are allocated; historical slots remain occupied',()=>{
 assert.equal(nextBirthSlot(1,[380,381]),382);
 assert.equal(nextBirthSlot(1,Array.from({length:20},(_,i)=>380+i)),null);
 assert.equal(nextBirthSlot(119999,[]),23999980);
 assert.throws(()=>nextBirthSlot(0,[]),RangeError);
});
test('adult healthy founders form exclusive mutual-trust unions',()=>{
 const rows=[row(201),row(202),row(203),row(204,{age_hours:17*8760}),row(205,{founder:false})];
 assert.equal(eligiblePartner(rows[3]),false);
 assert.deepEqual(chooseUnions(rows,[pair(201,202),pair(202,203,60),pair(201,204,90),pair(201,205,90)]),[pair(202,203,60)].map(({first_id,second_id})=>({first_id,second_id})));
 assert.equal(chooseUnions([row(201,{union_member:true}),row(202)],[pair(201,202)]).length,0);
});
test('birth funding conserves starting resources and refuses deprivation',()=>{
 const f=birthFunding(row(201),row(202));
 for(const k of ['coin','food','water'])assert.equal(f.child[k],f.perParent[k]*2);
 assert.equal(birthFunding(row(201,{food:1}),row(202)),null);
 assert.equal(birthFunding(row(201,{health:20}),row(202)),null);
});
test('newborn age zero is not reset to an adult',()=>{
 const newborn={...row(381),age_hours:0,born:true,goods:0,material:0,action:'rest'};
 assert.equal(settleLife([newborn],100).rows[0].age_hours,1);
 assert.equal(childProfile(380,row(201).profile,100).bornHour,100);
});
function fixture({replay=false,fail=false,full=false,existing=false}={}){
 const calls=[];let releases=0;
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('SELECT founder_limit'))return {rows:[{founder_limit:180}]};
  if(sql.startsWith('INSERT INTO world_family_tick'))return {rowCount:replay?0:1};
  if(sql.startsWith('SELECT e.entity_id'))return {rows:[row(201,{union_member:true}),row(202,{union_member:true})]};
  if(sql.startsWith('SELECT a.npc_id'))return {rows:[]};
  if(sql.startsWith('SELECT npc_ordinal'))return {rows:full?Array.from({length:200},(_,i)=>({npc_ordinal:200+i})): [{npc_ordinal:200},{npc_ordinal:201}]};
  if(sql.startsWith('SELECT u.first_id'))return {rows:[pair(201,202)]};
  if(sql.startsWith('UPDATE world_npc_economy'))return {rowCount:fail?1:2};
  if(sql.startsWith('SELECT entity_id'))return {rows:existing?[{entity_id:id(201)}]:[]};
  if(sql.startsWith('INSERT INTO world_entity')&&sql.includes('jsonb_to_recordset'))return {rowCount:180};
  return {rows:[]};
 },release(){releases++}};
 const family=createNPCFamily({connect:async()=>db},{generateShard:s=>Array.from({length:200},(_,i)=>({npc_ordinal:s*200+i}))});
 return {family,calls,released:()=>releases};
}
test('seed only empty shards and reserve twenty slots',async()=>{
 const f=fixture();
 assert.deepEqual(await f.family.seedShard(1),{shard:1,founders:180,reserved:20});
 assert.equal(JSON.parse(f.calls.find(c=>c.sql.includes('jsonb_to_recordset')).params[0]).length,180);
 const used=fixture({existing:true});await assert.rejects(used.family.seedShard(1),/FAMILY_SHARD_NOT_EMPTY/);
 assert.equal(used.calls.at(-1).sql,'ROLLBACK');
});
test('birth creates distinct identity, funds child and records ancestry atomically',async()=>{
 const f=fixture(),r=await f.family.tickShard(1,45*1440);
 assert.equal(r.births,1);
 assert.equal(f.calls.find(c=>c.sql.startsWith('INSERT INTO world_entity')).params[0],id(381));
 assert.ok(f.calls.some(c=>c.sql.startsWith('INSERT INTO world_family_birth')));
 assert.ok(f.calls.some(c=>c.sql.includes("'child-of'")));
 assert.equal(f.calls.at(-1).sql,'COMMIT');assert.equal(f.released(),1);
});
test('replay or exhausted namespace cannot create births; failed debit rolls back',async()=>{
 for(const config of [{replay:true},{full:true}]){
  const f=fixture(config);assert.equal((await f.family.tickShard(1,45*1440)).births,0);
  assert.ok(!f.calls.some(c=>c.sql.startsWith('INSERT INTO world_entity')));
 }
 const bad=fixture({fail:true});await assert.rejects(bad.family.tickShard(1,45*1440),/BIRTH_FUNDING_CONFLICT/);
 assert.equal(bad.calls.at(-1).sql,'ROLLBACK');assert.equal(bad.released(),1);
});
test('family phase follows life settlement',async()=>{
 const seen=[];const sim=withNPCFamily({async tickShard(){seen.push('life');return 1;}},{async tickShard(){seen.push('family');return 2;}});
 assert.deepEqual(await sim.tickShard(1,600),{world:1,population:2});assert.deepEqual(seen,['life','family']);
});
