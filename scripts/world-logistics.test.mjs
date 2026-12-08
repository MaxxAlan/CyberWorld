import test from 'node:test';
import assert from 'node:assert/strict';
import {shipmentManifest,distributeWarehouse,createLogisticsEngine,settleLogistics} from '../server/world-logistics.mjs';
import {planDiplomacy,createDiplomacyEngine} from '../server/world-diplomacy.mjs';
const id=n=>'cw:npc:'+String(n).padStart(8,'0');
const row=(n,extra={})=>({npc_id:id(n),coin:20,food:4,hunger:0,health:100,age_hours:25*8760,born:false,...extra});
const first=()=>({shard:1,steward_id:id(201),treasury:20,rows:[row(201),row(202,{food:0,hunger:90})]});
const second=()=>({shard:2,steward_id:id(401),treasury:20,rows:[row(401,{food:10})]});
test('delayed trade removes food from supplier without crediting recipient prematurely',()=>{
 const p=planDiplomacy(first(),second(),0,{delayed:true});
 assert.equal(p.inTransit,1);assert.equal(p.before.food,p.after.food+1);
 assert.equal(p.before.coin,p.after.coin);
 assert.equal(p.changes.length,1);assert.equal(p.changes[0].npc_id,id(401));
 const immediate=planDiplomacy(first(),second(),0);assert.equal(immediate.before.food,immediate.after.food);
});
test('shipment manifest aggregates direction and enforces arrival time',()=>{
 const manifest=shipmentManifest([{buyer_shard:1,seller_shard:2,food:1},{buyer_shard:1,seller_shard:2,food:1},{buyer_shard:2,seller_shard:1,food:1}],1,2,1440,60);
 assert.deepEqual(manifest.map(x=>[x.destination,x.quantity,x.arrival_minute]),[[1,2,1500],[2,1,1500]]);
 assert.throws(()=>shipmentManifest([{buyer_shard:1,seller_shard:3,food:1}],1,2,1440,60),TypeError);
 assert.throws(()=>shipmentManifest([],1,2,1440,0),RangeError);
});
test('warehouse prioritizes hungry residents, retains surplus and bounds distribution',()=>{
 const rows=[row(201,{hunger:70,food:0}),row(202,{hunger:95,food:0})];
 assert.deepEqual(distributeWarehouse(1,rows,1),{food:0,changes:[{npc_id:id(202),before:0,food:1}]});
 assert.equal(distributeWarehouse(10,[],1).food,10);
 assert.equal(distributeWarehouse(100,Array.from({length:30},(_,i)=>row(201+i,{food:0,hunger:80})),1).changes.length,16);
 assert.throws(()=>distributeWarehouse(10,[row(401)],1),TypeError);
});
function fixture({replay=false,fail=false,noRecipients=false}={}){
 const calls=[];let released=0;
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('SELECT shard FROM'))return {rows:[{shard:1}]};
  if(sql.startsWith('INSERT INTO world_warehouse_tick'))return {rowCount:replay?0:1};
  if(sql.startsWith('SELECT food FROM'))return {rows:[{food:'3'}]};
  if(sql.startsWith('SELECT first_shard'))return {rows:[{first_shard:1,second_shard:2,dispatch_day:'1',quantity:2}]};
  if(sql.startsWith('UPDATE world_logistics_shipment'))return {rowCount:1};
  if(sql.startsWith('SELECT e.entity_id'))return {rows:noRecipients?[]:[row(202,{food:0,hunger:90})]};
  if(sql.startsWith('UPDATE world_npc_economy'))return {rowCount:fail?0:1};
  if(sql.startsWith('UPDATE world_food_warehouse'))return {rowCount:1};
  return {rows:[]};
 },release(){released++}};
 return {engine:createLogisticsEngine({connect:async()=>db}),calls,released:()=>released};
}
test('arrival and distribution settle atomically; unclaimed food stays in warehouse',async()=>{
 const f=fixture(),p=await f.engine.tickShard(1,1500);
 assert.equal(p.arrived,2);assert.equal(p.distributed,1);assert.equal(p.food,4);
 assert.match(f.calls.find(c=>c.sql.startsWith('SELECT first_shard')).sql,/arrival_minute<=\$2/);
 assert.equal(f.calls.at(-1).sql,'COMMIT');assert.equal(f.released(),1);
 assert.equal((await fixture({noRecipients:true}).engine.tickShard(1,1500)).food,5);
});
test('replay does not receive cargo again and failure rolls back delivery',async()=>{
 const f=fixture({replay:true});assert.equal((await f.engine.tickShard(1,1500)).status,'unchanged');
 assert.ok(!f.calls.some(c=>c.sql.startsWith('UPDATE world_logistics_shipment')));
 const bad=fixture({fail:true});await assert.rejects(()=>bad.engine.tickShard(1,1500),/WAREHOUSE_DISTRIBUTION_CONFLICT/);
 assert.equal(bad.calls.at(-1).sql,'ROLLBACK');assert.equal(bad.released(),1);
});
test('dispatch persists shipment with payment and existing bilateral watermark',async()=>{
 const calls=[];
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('SELECT c.shard'))return {rows:[first(),second()].map(({rows,...c})=>c)};
  if(sql.startsWith('SELECT trust'))return {rows:[]};
  if(sql.startsWith('SELECT e.entity_id'))return {rows:params[0]===1?first().rows:second().rows};
  if(sql.startsWith('UPDATE world_npc_economy')||sql.startsWith('UPDATE world_council')||sql.startsWith('INSERT INTO world_diplomatic_relation')||sql.startsWith('INSERT INTO world_logistics_shipment'))return {rowCount:1};
  return {rows:[]};
 },release(){}};
 const engine=createDiplomacyEngine({connect:async()=>db},{travelMinutes:60});
 const p=await engine.tickPair(1,2,1440);
 assert.equal(p.cargo,1);
 assert.deepEqual(calls.find(c=>c.sql.startsWith('INSERT INTO world_logistics_shipment')).params,[1,2,1,1,1,1440,1500]);
 assert.equal(calls.at(-1).sql,'COMMIT');
});
test('arrivals run by active destination independently of route configuration',async()=>{
 const seen=[];
 await settleLogistics({async tickShard(s,m){seen.push([s,m]);return s;}},[2,1],1500);
 assert.deepEqual(seen,[[1,1500],[2,1500]]);
});
