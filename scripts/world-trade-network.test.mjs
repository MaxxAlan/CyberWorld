import test from 'node:test';
import assert from 'node:assert/strict';
import {validateTradeRoutes,parseTradeRoutes,activeTradeRoutes,settleTradeNetwork} from '../server/world-trade-network.mjs';
import {planDiplomacy,createDiplomacyEngine} from '../server/world-diplomacy.mjs';
const route={first:1,second:8,capacity:6,fee:2};
const id=n=>'cw:npc:'+String(n).padStart(8,'0');
const row=(n,extra={})=>({npc_id:id(n),coin:20,food:4,hunger:0,health:100,age_hours:25*8760,born:false,...extra});
const side=(shard,rows,treasury=40)=>({shard,rows,treasury,steward_id:rows[0].npc_id});
const first=()=>side(1,[row(201),...Array.from({length:10},(_,i)=>row(202+i,{food:0,hunger:90}))]);
const second=()=>side(8,[row(1601,{food:100})]);
test('route registry rejects duplicates, invalid fees and reversed endpoints',()=>{
 assert.deepEqual(parseTradeRoutes(JSON.stringify([route])),[route]);
 for(const invalid of [[route,route],[{...route,fee:6}],[{...route,capacity:0}],[{...route,first:9}],[{...route,unknown:true}]])
  assert.throws(()=>validateTradeRoutes(invalid),TypeError);
});
test('only routes whose endpoints are active run, in deterministic order',async()=>{
 const other={first:1,second:3,capacity:2,fee:0};
 assert.deepEqual(activeTradeRoutes([route,other],[8,1]),[route]);
 const calls=[];
 await settleTradeNetwork({async tickPair(...args){calls.push(args);return 1;}},[route,other],[8,3,1],1440);
 assert.deepEqual(calls,[[1,3,1440,{route:other}],[1,8,1440,{route}]]);
});
test('non-neighbor route capacity and fees conserve total money and food',()=>{
 const p=planDiplomacy(first(),second(),0,{route});
 assert.equal(p.trades.length,6);assert.deepEqual(p.before,p.after);
 assert.equal(p.treasuries[0].treasury,16);assert.equal(p.treasuries[1].treasury,52);
 assert.equal(p.trades[0].totalCost,4);assert.equal(p.changes.find(r=>r.npc_id===id(1601)).coin,32);
 assert.equal(p.trust,6);
});
test('fees respect affordability and treasury limit; strained routes do not trade',()=>{
 assert.equal(planDiplomacy({...first(),treasury:3},second(),0,{route}).trades.length,0);
 assert.equal(planDiplomacy(first(),{...second(),treasury:1000000000},0,{route}).trades.length,0);
 assert.equal(planDiplomacy(first(),second(),-20,{route}).trades.length,0);
 assert.throws(()=>planDiplomacy(first(),second(),0,{route:{...route,second:9}}),TypeError);
});
function fixture({replay=false,fail=false}={}){
 const calls=[];let released=0;
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('SELECT c.shard'))return {rows:[first(),second()].map(({rows,...c})=>c)};
  if(sql.startsWith('SELECT trust'))return {rows:replay?[{trust:6,last_day:'1'}]:[]};
  if(sql.startsWith('SELECT e.entity_id'))return {rows:params[0]===1?first().rows:second().rows};
  if(sql.startsWith('UPDATE world_npc_economy'))return {rowCount:7};
  if(sql.startsWith('UPDATE world_council'))return {rowCount:fail?0:1};
  if(sql.startsWith('INSERT INTO world_diplomatic_relation'))return {rowCount:1};
  return {rows:[]};
 },release(){released++}};
 return {engine:createDiplomacyEngine({connect:async()=>db}),calls,released:()=>released};
}
test('explicit route settles under ordered locks and records fees with relation',async()=>{
 const f=fixture(),result=await f.engine.tickPair(1,8,1440,{route});
 assert.equal(result.trades,6);
 assert.deepEqual(f.calls.filter(c=>c.sql.includes('pg_advisory_xact_lock')).map(c=>c.params),[[1616,1],[1616,8]]);
 const report=JSON.parse(f.calls.find(c=>c.sql.startsWith('INSERT INTO world_diplomatic_day')).params[3]);
 assert.deepEqual(report.route,route);assert.equal(report.trades[0].routeFee,2);
 assert.equal(f.calls.at(-1).sql,'COMMIT');
});
test('legacy adjacency guard, shared replay watermark and rollback',async()=>{
 const f=fixture();await assert.rejects(()=>f.engine.tickPair(1,8,1440),RangeError);
 const replay=fixture({replay:true});assert.equal((await replay.engine.tickPair(1,8,1440,{route})).status,'unchanged');
 assert.ok(!replay.calls.some(c=>c.sql.startsWith('UPDATE world_npc_economy')));
 const bad=fixture({fail:true});await assert.rejects(()=>bad.engine.tickPair(1,8,1440,{route}),/DIPLOMACY_TREASURY_CONFLICT/);
 assert.equal(bad.calls.at(-1).sql,'ROLLBACK');assert.equal(bad.released(),1);
});
