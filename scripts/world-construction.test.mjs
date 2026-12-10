import test from 'node:test';
import assert from 'node:assert/strict';
import {BUILDINGS,settlementNeeds,planConstruction,createConstructionEngine,withConstruction} from '../server/world-construction.mjs';
const row=(n,extra={})=>({npc_id:'cw:npc:'+String(n).padStart(8,'0'),occupation:'farmer',born:false,age_hours:25*8760,health:100,material:10,goods:5,...extra});
test('settlement measures housing, water and occupational capacity',()=>{
 const needs=settlementNeeds([row(201),row(202,{occupation:'smith'}),row(203,{born:true,age_hours:1})],[{kind:'house',slot:1}]);
 assert.equal(needs.house.deficit,0);assert.equal(needs.well.deficit,3);
 assert.equal(needs.farm.deficit,1);assert.equal(needs.workshop.deficit,1);
 assert.throws(()=>settlementNeeds([row(201),row(201)],[]),TypeError);
 assert.throws(()=>settlementNeeds([],[{kind:'well',slot:9}]),TypeError);
});
test('construction prioritizes water and accounts for the precise cost',()=>{
 const input=[row(201),row(202)];
 const p=planConstruction(input,[]);
 assert.deepEqual(p.building,{kind:'well',slot:1});
 assert.deepEqual(p.spent,{material:5,goods:2});
 assert.equal(p.after.well.deficit,0);assert.equal(input[0].material,10);
 assert.deepEqual(p,planConstruction([...input].reverse(),[]));
});
test('minors and sick residents do not fund construction; reserves preserved',()=>{
 const input=[row(201,{material:3,goods:2}),row(202,{born:true,age_hours:1}),row(203,{health:50})];
 assert.equal(planConstruction(input,[]).building,null);
 const funded=planConstruction([row(201,{material:7,goods:3})],[]);
 assert.deepEqual(funded.contributions,[{npc_id:row(201).npc_id,material:5,goods:2}]);
});
test('existing buildings suppress redundant work and allocate unique slots',()=>{
 const input=Array.from({length:26},(_,i)=>row(201+i));
 assert.deepEqual(planConstruction(input,[{kind:'well',slot:1}]).building,{kind:'well',slot:2});
 const complete=Object.entries(BUILDINGS).flatMap(([kind,v])=>Array.from({length:Math.ceil(26/v.capacity)},(_,i)=>({kind,slot:i+1})));
 assert.equal(planConstruction(input,complete).building,null);
});
function fixture({replay=false,fail=false}={}){
 const calls=[];let releases=0;
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('INSERT INTO world_construction_day'))return {rowCount:replay?0:1};
  if(sql.startsWith('SELECT e.entity_id'))return {rows:[row(201),row(202)]};
  if(sql.startsWith('SELECT kind,slot'))return {rows:[]};
  if(sql.startsWith('UPDATE world_npc_economy'))return {rowCount:fail?0:1};
  return {rows:[]};
 },release(){releases++}};
 return {engine:createConstructionEngine({connect:async()=>db}),calls,released:()=>releases};
}
test('construction debits inventories and persists building/report in one transaction',async()=>{
 const f=fixture(),r=await f.engine.tickShard(1,1440);
 assert.deepEqual(r.built,{kind:'well',slot:1});
 assert.match(f.calls[1].sql,/pg_advisory_xact_lock/);
 assert.match(f.calls[2].sql,/world_day>=\$2/);
 assert.deepEqual(f.calls.find(c=>c.sql.startsWith('INSERT INTO world_settlement_building')).params,[1,'well',1,1]);
 assert.equal(f.calls.at(-1).sql,'COMMIT');assert.equal(f.released(),1);
});
test('replays and conflicts never create extra infrastructure',async()=>{
 const replay=fixture({replay:true});
 assert.equal((await replay.engine.tickShard(1,1440)).built,null);
 assert.ok(!replay.calls.some(c=>c.sql.startsWith('UPDATE world_npc_economy')));
 const bad=fixture({fail:true});
 await assert.rejects(bad.engine.tickShard(1,1440),/CONSTRUCTION_WRITE_CONFLICT/);
 assert.equal(bad.calls.at(-1).sql,'ROLLBACK');assert.equal(bad.released(),1);
});
test('construction runs after community phase',async()=>{
 const seen=[];const sim=withConstruction({async tickShard(){seen.push('community');return 1;}},{async tickShard(){seen.push('construction');return 2;}});
 assert.deepEqual(await sim.tickShard(1,1440),{world:1,infrastructure:2});assert.deepEqual(seen,['community','construction']);
});

test('independent resource contributors need reserves only for assets they contribute',async()=>{
 const rows=[row(201,{material:7,goods:0}),row(202,{material:0,goods:3})];
 const p=planConstruction(rows,[]);
 assert.deepEqual(p.contributions,[{npc_id:row(201).npc_id,material:5,goods:0},{npc_id:row(202).npc_id,material:0,goods:2}]);
 const db={async query(sql,params){
  if(sql.startsWith('INSERT INTO world_construction_day'))return {rowCount:1};
  if(sql.startsWith('SELECT e.entity_id'))return {rows};
  if(sql.startsWith('SELECT kind,slot'))return {rows:[]};
  if(sql.startsWith('UPDATE world_npc_economy')){
   assert.match(sql,/\(c.material=0 OR a.material>=c.material\+2\)/);
   assert.match(sql,/\(c.goods=0 OR a.goods>=c.goods\+1\)/);
   return {rowCount:JSON.parse(params[0]).filter(c=>{
    const a=rows.find(r=>r.npc_id===c.npc_id);
    return (c.material===0||a.material>=c.material+2)&&(c.goods===0||a.goods>=c.goods+1);
   }).length};
  }
  return {rows:[]};
 },release(){}};
 assert.deepEqual((await createConstructionEngine({connect:async()=>db}).tickShard(1,1440)).built,{kind:'well',slot:1});
});
