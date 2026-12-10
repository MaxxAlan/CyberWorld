import test from 'node:test';
import assert from 'node:assert/strict';
import {marketPrices,stepDynamicEconomy} from '../server/world-dynamic-economy.mjs';
import {createNPCEconomy} from '../server/world-economy.mjs';
const row=(n,occupation,extra={})=>({npc_id:'cw:npc:'+String(n).padStart(8,'0'),occupation,action:'work',coin:20,food:4,goods:0,material:2,hunger:0,...extra});
test('scarce food raises price, abundant food lowers it, price bounded',()=>{
 const scarce=marketPrices([row(201,'guard',{food:0}),row(202,'guard',{food:0})]);
 const abundant=marketPrices([row(201,'farmer',{food:100}),row(202,'guard',{food:0})]);
 assert.ok(scarce.food.price>abundant.food.price);
 assert.ok(Object.values(scarce).every(p=>p.price>=1&&p.price<=12));
});
test('production uses materials and accounts for all resource flows',()=>{
 const next=stepDynamicEconomy([row(201,'herbalist'),row(202,'smith'),row(203,'farmer',{hunger:10})],10);
 const l=next.ledger;
 assert.equal(l.producedMaterial,3);assert.equal(l.usedMaterial,1);
 assert.equal(l.producedGoods,1);assert.equal(l.producedFood,3);assert.equal(l.consumedFood,1);
 assert.equal(l.after.coin,l.before.coin);
 assert.equal(l.after.material,l.before.material+2);
 assert.equal(l.after.goods,l.before.goods+1);
 assert.equal(l.after.food,l.before.food+2);
});
test('hungry NPC prioritizes food, no crafting without inputs',()=>{
 const next=stepDynamicEconomy([row(201,'smith',{material:0}),row(202,'smith',{food:0,hunger:90}),row(203,'farmer',{food:10})],10);
 assert.equal(next.ledger.producedGoods,0);
 assert.equal(next.trades[0].item,'food');assert.equal(next.trades[0].buyer,row(202,'smith').npc_id);
 assert.ok(next.rows.every(r=>r.coin>=0&&r.material>=0));
});
test('rotating market order is deterministic and bounded',()=>{
 const rows=[row(201,'farmer',{food:1000}),...Array.from({length:50},(_,i)=>row(202+i,'guard',{food:0}))];
 const first=stepDynamicEconomy(rows,0),later=stepDynamicEconomy(rows,10);
 assert.equal(first.trades.length,32);
 assert.equal(later.trades.length,32);
 assert.notEqual(first.trades[0].buyer,later.trades[0].buyer);
 assert.deepEqual(later,stepDynamicEconomy([...rows].reverse(),10));
 assert.equal(rows[1].food,0);
});
test('reject invalid inventories and duplicate identities',()=>{
 assert.throws(()=>stepDynamicEconomy([row(201,'guard',{material:-1})],0),TypeError);
 assert.throws(()=>stepDynamicEconomy([row(201,'guard'),row(201,'smith')],0),TypeError);
 assert.throws(()=>stepDynamicEconomy([],-1),RangeError);
});
function fixture({replay=false,broken=false}={}){
 const calls=[];let released=0;
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('INSERT INTO world_economy_tick'))return {rowCount:replay?0:1};
  if(sql.startsWith('SELECT e.entity_id'))return {rows:[row(201,'herbalist'),row(202,'smith')]};
  if(sql.startsWith('INSERT INTO world_npc_economy'))return {rowCount:2};
  if(sql.startsWith('INSERT INTO world_market_hour')&&broken)throw Error('ledger failed');
  return {rows:[]};
 },release(){released++}};
 return {engine:createNPCEconomy({connect:async()=>db},{dynamic:true}),calls,released:()=>released};
}
test('atomic hourly settlement persists materials and market report',async()=>{
 const f=fixture(),res=await f.engine.tickShard(1,600);
 assert.equal(res.updated,2);
 const write=f.calls.find(c=>c.sql.startsWith('INSERT INTO world_npc_economy'));
 assert.match(write.sql,/material=EXCLUDED.material/);
 assert.ok(JSON.parse(write.params[0]).every(r=>Number.isInteger(r.material)));
 const report=f.calls.find(c=>c.sql.startsWith('INSERT INTO world_market_hour'));
 assert.equal(JSON.parse(report.params[2]).ledger.after.material,6);
 assert.equal(f.calls.at(-1).sql,'COMMIT');assert.equal(f.released(),1);
});
test('report failure rolls back and replay skips entire settlement',async()=>{
 const f=fixture({broken:true});
 await assert.rejects(f.engine.tickShard(1,600),/ledger failed/);
 assert.equal(f.calls.at(-1).sql,'ROLLBACK');assert.equal(f.released(),1);
 const replay=fixture({replay:true});
 assert.equal((await replay.engine.tickShard(1,600)).updated,0);
 assert.ok(!replay.calls.some(c=>c.sql.startsWith('INSERT INTO world_market_hour')));
});
