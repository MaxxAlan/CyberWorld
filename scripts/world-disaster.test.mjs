import test from 'node:test';
import assert from 'node:assert/strict';
import {planDisasterResponse,createDisasterEngine,withDisasterResponse} from '../server/world-disaster.mjs';
import {createLogisticsEngine} from '../server/world-logistics.mjs';
const row=(n,extra={})=>({npc_id:'cw:npc:'+String(n).padStart(8,'0'),coin:20,food:4,health:100,hunger:0,age_hours:25*8760,born:false,...extra});
const normal={season:'spring',weather:'clear',event:'none'},crisis={season:'summer',weather:'heat',event:'drought'};
test('normal reserve purchase conserves food and currency',()=>{
 const input=[row(201,{food:12}),row(202,{food:0,hunger:60})];
 const p=planDisasterResponse(input,normal,{food:0,treasury:10},24);
 assert.equal(p.target,4);assert.equal(p.purchases.length,1);assert.equal(p.relief.length,0);
 assert.deepEqual(p.after,{food:1,treasury:8});
 assert.deepEqual(p.changes,[{npc_id:row(201).npc_id,before_food:12,before_coin:20,food:11,coin:22}]);
 assert.equal(input[0].food,12);
});
test('emergency relief prioritizes severe hunger and vulnerable children',()=>{
 const input=[row(201,{food:0,hunger:70}),row(202,{food:0,hunger:70,born:true,age_hours:1}),row(203,{food:0,hunger:90})];
 const p=planDisasterResponse(input,crisis,{food:2,treasury:0},25);
 assert.equal(p.emergency,true);assert.equal(p.target,12);
 assert.deepEqual(p.relief.map(x=>x.npc_id),[row(203).npc_id,row(202).npc_id]);
 assert.equal(p.after.food,0);
 assert.deepEqual(p,planDisasterResponse([...input].reverse(),crisis,{food:2,treasury:0},25));
});
test('normal times retain reserve except extreme hunger; no purchase from vulnerable residents',()=>{
 const input=[row(201,{food:0,hunger:80}),row(202,{food:0,hunger:95}),row(203,{food:20,born:true,age_hours:1}),row(204,{food:20,health:30})];
 const p=planDisasterResponse(input,normal,{food:2,treasury:20},24);
 assert.equal(p.purchases.length,0);assert.deepEqual(p.relief,[{npc_id:row(202).npc_id,food:1}]);
 assert.equal(p.after.food,1);
});
test('bounded purchases and emergency distributions never overdraw public accounts',()=>{
 const donors=Array.from({length:20},(_,i)=>row(201+i,{food:20}));
 const needy=Array.from({length:20},(_,i)=>row(241+i,{food:0,hunger:95}));
 const p=planDisasterResponse([...donors,...needy],crisis,{food:0,treasury:100},24);
 assert.equal(p.purchases.length,16);assert.equal(p.relief.length,16);assert.deepEqual(p.after,{food:0,treasury:68});
 const q=planDisasterResponse(donors,crisis,{food:0,treasury:1},24);assert.equal(q.purchases.length,0);
 assert.throws(()=>planDisasterResponse([row(201),row(201)],normal,{food:0,treasury:0},0),TypeError);
});
function fixture({replay=false,fail=false,notReady=false}={}){
 const calls=[];let released=0;
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('SELECT treasury'))return {rows:[{treasury:10}]};
  if(sql.startsWith('SELECT season'))return {rows:notReady?[]:[crisis]};
  if(sql.startsWith('INSERT INTO world_disaster_hour'))return {rowCount:replay?0:1};
  if(sql.startsWith('SELECT food'))return {rows:[{food:'2'}]};
  if(sql.startsWith('SELECT e.entity_id'))return {rows:[row(201,{food:0,hunger:90})]};
  if(sql.startsWith('UPDATE world_npc_economy'))return {rowCount:fail?0:1};
  if(sql.startsWith('UPDATE world_food_warehouse'))return {rowCount:1};
  return {rows:[]};
 },release(){released++}};
 return {engine:createDisasterEngine({connect:async()=>db}),calls,released:()=>released};
}
test('relief persists checked balance updates and hourly report atomically',async()=>{
 const f=fixture(),p=await f.engine.tickShard(1,1500);
 assert.equal(p.relieved,1);assert.equal(p.emergency,true);
 assert.deepEqual(f.calls.find(c=>c.sql.startsWith('UPDATE world_food_warehouse')).params,[1,1,2]);
 assert.match(f.calls.find(c=>c.sql.startsWith('INSERT INTO world_disaster_hour')).sql,/world_hour>=\$2/);
 assert.equal(f.calls.at(-1).sql,'COMMIT');assert.equal(f.released(),1);
});
test('replay, missing climate and conflicts cannot double distribute',async()=>{
 for(const opts of [{replay:true},{notReady:true}]){
  const f=fixture(opts);await f.engine.tickShard(1,1500);
  assert.ok(!f.calls.some(c=>c.sql.startsWith('UPDATE world_npc_economy')));
 }
 const bad=fixture({fail:true});await assert.rejects(()=>bad.engine.tickShard(1,1500),/DISASTER_BALANCE_CONFLICT/);
 assert.equal(bad.calls.at(-1).sql,'ROLLBACK');assert.equal(bad.released(),1);
});
test('managed warehouses receive shipments without bypassing ration policy',async()=>{
 const calls=[];
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('SELECT shard FROM'))return {rows:[{shard:1}]};
  if(sql.startsWith('INSERT INTO world_warehouse_tick'))return {rowCount:1};
  if(sql.startsWith('SELECT food FROM'))return {rows:[{food:'2'}]};
  if(sql.startsWith('SELECT first_shard'))return {rows:[{first_shard:1,second_shard:2,dispatch_day:'0',quantity:3}]};
  if(sql.startsWith('UPDATE world_logistics_shipment')||sql.startsWith('UPDATE world_food_warehouse'))return {rowCount:1};
  return {rows:[]};
 },release(){}};
 const result=await createLogisticsEngine({connect:async()=>db},{reserveManaged:true}).tickShard(1,1500);
 assert.equal(result.food,5);assert.equal(result.distributed,0);
 assert.ok(!calls.some(c=>c.sql.startsWith('SELECT e.entity_id')));
});
test('disaster phase runs after local governance',async()=>{
 const seen=[];const sim=withDisasterResponse({async tickShard(){seen.push('world');return 1;}},{async tickShard(){seen.push('relief');return 2;}});
 assert.deepEqual(await sim.tickShard(1,1500),{world:1,relief:2});assert.deepEqual(seen,['world','relief']);
});
