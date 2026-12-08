import test from 'node:test';
import assert from 'node:assert/strict';
import {initialEconomy,stepEconomy,createNPCEconomy,withNPCEconomy} from '../server/world-economy.mjs';
const row=(n,occupation,extra={})=>({npc_id:'cw:npc:'+String(n).padStart(8,'0'),occupation,action:'work',...initialEconomy(),...extra});
test('production and consumption are accounted for independently of trade',()=>{
 const result=stepEconomy([row(201,'farmer',{hunger:10}),row(202,'smith',{hunger:10})]);
 assert.equal(result.ledger.producedFood,3);
 assert.equal(result.ledger.producedGoods,2);
 assert.equal(result.ledger.consumedFood,2);
 assert.equal(result.ledger.after.food,result.ledger.before.food+1);
 assert.equal(result.ledger.after.goods,2);
 assert.equal(result.ledger.after.coin,result.ledger.before.coin);
});
test('food and goods trades conserve currency and inventory',()=>{
 const rows=[row(201,'farmer',{food:8}),row(202,'smith',{goods:8}),row(203,'merchant',{food:0}),row(204,'merchant',{food:4})];
 const result=stepEconomy(rows);
 assert.equal(result.trades.length,2);
 assert.equal(result.trades[0].item,'food');
 assert.equal(result.trades[1].item,'goods');
 assert.equal(result.ledger.before.coin,result.ledger.after.coin);
 assert.equal(result.rows.find(r=>r.npc_id===rows[2].npc_id).coin,18);
 assert.equal(result.rows.find(r=>r.npc_id===rows[3].npc_id).coin,17);
 assert.deepEqual(result,stepEconomy([...rows].reverse()));
 assert.equal(rows[2].coin,20);
});
test('hunger rises without food, no negative balance or overflow',()=>{
 const result=stepEconomy([row(201,'guard',{food:0,coin:0,hunger:98}),row(202,'farmer',{food:999,coin:1000000})]);
 assert.equal(result.rows[0].hunger,100);
 assert.equal(result.rows[0].coin,0);
 assert.equal(result.rows[1].food,1000);
 assert.throws(()=>stepEconomy([row(201,'guard',{food:-1})]),TypeError);
 assert.throws(()=>stepEconomy([row(201,'guard'),row(201,'guard')]),TypeError);
});
test('market transfers capped at 32 each hour',()=>{
 const result=stepEconomy([row(201,'farmer',{food:1000}),...Array.from({length:60},(_,i)=>row(202+i,'guard',{food:0}))]);
 assert.equal(result.trades.length,32);
 assert.equal(result.ledger.before.coin,result.ledger.after.coin);
});
function fixture({replay=false,broken=false,conflict=false}={}){
 const calls=[];let released=0;
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('INSERT INTO world_economy_tick'))return {rowCount:replay?0:1};
  if(sql.startsWith('SELECT e.entity_id'))return {rows:[row(201,'farmer'),row(202,'smith')]};
  if(sql.startsWith('INSERT INTO world_npc_economy')){
   if(broken)throw Error('write failed');
   return {rowCount:conflict?1:JSON.parse(params[0]).length};
  }
  return {rows:[]};
 },release(){released++}};
 return {engine:createNPCEconomy({connect:async()=>db}),calls,released:()=>released};
}
test('hourly persistence, advisory lock and replay watermark',async()=>{
 const f=fixture(),res=await f.engine.tickShard(1,659);
 assert.equal(res.hour,10);assert.equal(res.updated,2);
 assert.match(f.calls[1].sql,/pg_advisory_xact_lock/);
 assert.equal(f.calls.find(x=>x.sql.startsWith('INSERT INTO world_economy_tick')).params[1],10);
 assert.equal(f.calls.at(-1).sql,'COMMIT');assert.equal(f.released(),1);
 const replay=fixture({replay:true});
 assert.equal((await replay.engine.tickShard(1,659)).updated,0);
 assert.ok(!replay.calls.some(x=>x.sql.startsWith('INSERT INTO world_npc_economy')));
});
test('failed or partial write rolls back entire hour',async()=>{
 for(const opts of [{broken:true},{conflict:true}]){
  const f=fixture(opts);
  await assert.rejects(f.engine.tickShard(1,600));
  assert.equal(f.calls.at(-1).sql,'ROLLBACK');assert.equal(f.released(),1);
 }
});
test('scheduler executes economy after world tick',async()=>{
 const seen=[];
 const sim=withNPCEconomy({async tickShard(){seen.push('world');return 1;}},{async tickShard(){seen.push('market');return 2;}});
 assert.deepEqual(await sim.tickShard(1,600),{world:1,market:2});
 assert.deepEqual(seen,['world','market']);
});
