import test from 'node:test';
import assert from 'node:assert/strict';
import {initialAge,settleLife} from '../server/world-life.mjs';
import {createNPCEconomy} from '../server/world-economy.mjs';
const id=n=>'cw:npc:'+String(n).padStart(8,'0');
const row=(n,extra={})=>({npc_id:id(n),occupation:'guard',action:'rest',coin:20,food:4,goods:0,material:2,water:4,health:100,hunger:0,thirst:0,energy:100,age_hours:0,illness:0,...extra});
test('deterministic adult age and observed-hour ageing',()=>{
 const r=settleLife([row(201)],10).rows[0];
 assert.equal(r.age_hours,initialAge(id(201))+1);
 assert.deepEqual(settleLife([row(201)],10),settleLife([row(201)],10));
 assert.ok(initialAge(id(201))>=18*8760);
});
test('illness improves under rest and severe illness damages health',()=>{
 const r=settleLife([row(201,{illness:50}),row(202,{illness:80,action:'work'})],10).rows;
 assert.equal(r[0].illness,40);assert.equal(r[1].health,95);
});
test('age and deprivation cause distinct permanent death records',()=>{
 const r=settleLife([row(201,{age_hours:100*8760-1}),row(202,{health:0})],10);
 assert.deepEqual(r.deaths.map(x=>x.cause),['age','deprivation']);
 assert.ok(r.rows.every(x=>x.health===0));
});
test('inheritance is bounded, conserved and does not modify inputs',()=>{
 const input=[row(201,{health:0,heir_id:id(202),coin:20}),row(202,{coin:999990})];
 const r=settleLife(input,10);
 assert.equal(r.rows[0].coin,10);assert.equal(r.rows[1].coin,1000000);
 assert.equal(r.deaths[0].heir_id,id(202));assert.equal(r.deaths[0].transferred.coin,10);
 assert.equal(input[0].coin,20);
 for(const k of ['coin','food','goods','material','water'])assert.equal(r.rows.reduce((s,x)=>s+x[k],0),input.reduce((s,x)=>s+x[k],0));
});
test('dead or unavailable heirs cannot receive an estate',()=>{
 const r=settleLife([row(201,{health:0,heir_id:id(202)}),row(202,{health:0,heir_id:id(300)})],10);
 assert.ok(r.deaths.every(x=>x.heir_id===null));
 assert.ok(r.rows.every(x=>x.coin===20));
 assert.throws(()=>settleLife([row(201),row(201)],10),TypeError);
});
function fixture({replay=false,fail=false}={}){
 const calls=[];let released=0;
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('INSERT INTO world_economy_tick'))return {rowCount:replay?0:1};
  if(sql.startsWith('SELECT e.entity_id'))return {rows:[row(201,{age_hours:100*8760-1,heir_id:id(202)}),row(202)]};
  if(sql.startsWith('INSERT INTO world_npc_economy'))return {rowCount:2};
  if(sql.startsWith('UPDATE world_entity'))return {rowCount:fail?0:1};
  return {rows:[]};
 },release(){released++}};
 return {engine:createNPCEconomy({connect:async()=>db},{dynamic:true,survival:true,life:true}),calls,released:()=>released};
}
test('atomic retirement persists death, assets and age; replay skips writes',async()=>{
 const f=fixture(),res=await f.engine.tickShard(1,600);
 assert.equal(res.ledger.deaths.length,1);
 assert.match(f.calls.find(c=>c.sql.startsWith('SELECT e.entity_id')).sql,/lifeStatus/);
 assert.match(f.calls.find(c=>c.sql.startsWith('INSERT INTO world_npc_economy')).sql,/age_hours=EXCLUDED.age_hours/);
 assert.equal(JSON.parse(f.calls.find(c=>c.sql.startsWith('INSERT INTO world_npc_death')).params[0])[0].heir_id,id(202));
 assert.equal(f.calls.at(-1).sql,'COMMIT');assert.equal(f.released(),1);
 const replay=fixture({replay:true});assert.equal((await replay.engine.tickShard(1,600)).updated,0);
 assert.ok(!replay.calls.some(c=>c.sql.startsWith('INSERT INTO world_npc_death')));
});
test('retirement conflict rolls back all economic changes',async()=>{
 const f=fixture({fail:true});
 await assert.rejects(f.engine.tickShard(1,600),/LIFE_WRITE_CONFLICT/);
 assert.equal(f.calls.at(-1).sql,'ROLLBACK');assert.equal(f.released(),1);
});
