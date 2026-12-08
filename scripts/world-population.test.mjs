import test from 'node:test';
import assert from 'node:assert/strict';
import {generationAddress,parsePopulationAddress,nextPopulationSlot,summarizePopulation,readPopulationSlots,MAX_GENERATION} from '../server/world-population.mjs';
import {createNPCFamily} from '../server/world-family.mjs';
import {settleLife} from '../server/world-life.mjs';
import {stepDynamicEconomy} from '../server/world-dynamic-economy.mjs';
const id=n=>'cw:npc:'+String(n).padStart(8,'0');
const slot=(n,g=0,dead=false)=>({npc_ordinal:n,npc_generation:g,dead});
test('legacy and generation identities share a slot without reusing ID',()=>{
 const a=generationAddress(200),b=generationAddress(200,1);
 assert.equal(a.id,id(201));assert.equal(b.id,'cw:npc:g1-00000201');
 assert.deepEqual(parsePopulationAddress(b.id),b);
 assert.deepEqual(parsePopulationAddress(a.id),a);
 assert.equal(b.shard,1);
 for(const bad of ['cw:npc:g0-00000201','cw:npc:g1-00000001','cw:npc:24000001','cw:npc:00000000','cw:npc:g2147483648-00000201'])assert.equal(parsePopulationAddress(bad),null);
});
test('live cap and monotonic reuse protect historical identity',()=>{
 const full=Array.from({length:200},(_,i)=>slot(200+i));
 assert.equal(nextPopulationSlot(1,full),null);
 full[17]=slot(217,3,true);
 assert.deepEqual(nextPopulationSlot(1,full),generationAddress(217,4));
 full[17]=slot(217,MAX_GENERATION,true);assert.equal(nextPopulationSlot(1,full),null);
 assert.throws(()=>nextPopulationSlot(1,[slot(200),slot(200,1)]),TypeError);
});
test('population summary distinguishes vacant from historical slots',()=>{
 assert.deepEqual(summarizePopulation(1,[slot(200,5),slot(201,1,true)]),{shard:1,living:1,retiredSlots:1,unallocated:198,vacant:199,capacity:200});
});
test('slot reads use a bounded latest-generation lookup',async()=>{
 const db={async query(sql,params){assert.match(sql,/generate_series/);assert.match(sql,/ORDER BY npc_generation DESC LIMIT 1/);assert.deepEqual(params,[1]);return {rows:[slot(200,3,true)]};}};
 assert.deepEqual(await readPopulationSlots(db,1),[slot(200,3,true)]);
});
const row=(n)=>({npc_id:id(n),age_hours:25*8760,health:100,hunger:0,thirst:0,illness:0,coin:20,food:4,water:4,founder:true,union_member:true,profile:{occupation:'farmer',district:'fields',faction:'residents'}});
function fixture({fail=false}={}){
 const calls=[];
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('SELECT founder_limit'))return {rows:[{founder_limit:180,reuse_slots:true}]};
  if(sql.startsWith('INSERT INTO world_family_tick'))return {rowCount:1};
  if(sql.startsWith('SELECT e.entity_id'))return {rows:[row(202),row(203)]};
  if(sql.startsWith('SELECT a.npc_id'))return {rows:[]};
  if(sql.includes('generate_series'))return {rows:[slot(200,3,true),slot(201),slot(202)]};
  if(sql.startsWith('SELECT u.first_id'))return {rows:[{first_id:id(202),second_id:id(203)}]};
  if(sql.startsWith('UPDATE world_npc_economy'))return {rowCount:fail?1:2};
  return {rows:[]};
 },release(){}};
 return {family:createNPCFamily({connect:async()=>db},{generateShard:()=>[]}),calls};
}
test('family birth uses next generation and keeps old identity untouched',async()=>{
 const f=fixture(),r=await f.family.tickShard(1,45*1440);
 assert.equal(r.births,1);
 const write=f.calls.find(c=>c.sql.startsWith('INSERT INTO world_entity'));
 assert.equal(write.params[0],'cw:npc:g4-00000201');assert.equal(write.params[3],4);
 assert.equal(f.calls.at(-1).sql,'COMMIT');
 const bad=fixture({fail:true});await assert.rejects(bad.family.tickShard(1,45*1440),/BIRTH_FUNDING_CONFLICT/);
 assert.equal(bad.calls.at(-1).sql,'ROLLBACK');
});
test('generation IDs survive economy and age settlement',()=>{
 const r={...row(201),npc_id:'cw:npc:g4-00000201',age_hours:0,born:true,goods:0,material:0,energy:100,action:'rest',occupation:'farmer'};
 const next=stepDynamicEconomy([r],10);
 assert.equal(next.rows[0].npc_id,r.npc_id);
 assert.equal(settleLife(next.rows,10).rows[0].age_hours,1);
});
