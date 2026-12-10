import test from 'node:test';
import assert from 'node:assert/strict';
import {diplomaticStatus,diplomaticPairs,planDiplomacy,createDiplomacyEngine,settleDiplomacy} from '../server/world-diplomacy.mjs';
import {createShardScheduler} from '../server/world-scheduler.mjs';
const id=n=>'cw:npc:'+String(n).padStart(8,'0');
const row=(n,extra={})=>({npc_id:id(n),coin:20,food:4,hunger:0,health:100,age_hours:25*8760,born:false,...extra});
const side=(shard,rows,treasury=20)=>({shard,rows,treasury,steward_id:rows[0].npc_id});
const first=()=>side(1,[row(201),row(202,{food:0,hunger:90})]);
const second=()=>side(2,[row(401,{food:10})]);
test('configured adjacency, bounded pair selection and trust tiers',()=>{
 assert.deepEqual(diplomaticPairs([5,2,1,4]),[[1,2],[4,5]]);
 assert.throws(()=>diplomaticPairs([1,1]),RangeError);
 assert.deepEqual([-20,0,10,40].map(diplomaticStatus),['strained','neutral','trade-pact','alliance']);
});
test('relief trade conserves food and coins including treasury',()=>{
 const a=first(),b=second(),p=planDiplomacy(a,b,9);
 assert.equal(p.status,'trade-pact');assert.equal(p.trust,10);
 assert.equal(p.trades.length,1);assert.equal(p.trades[0].recipient_id,id(202));
 assert.deepEqual(p.before,p.after);assert.equal(p.treasuries[0].treasury,18);
 assert.equal(p.changes.find(r=>r.npc_id===id(401)).coin,22);
 assert.equal(a.rows[1].food,0);
});
test('trade respects reserves, officials, hostile relations and daily cap',()=>{
 const a=side(1,[row(201),...Array.from({length:10},(_,i)=>row(202+i,{food:0,hunger:90}))]);
 assert.equal(planDiplomacy(a,second(),0).trades.length,4);
 assert.equal(planDiplomacy(a,second(),-20).trades.length,0);
 assert.equal(planDiplomacy({...a,treasury:1},second(),0).trades.length,0);
 assert.equal(planDiplomacy(a,side(2,[row(401,{food:5})]),0).trades.length,0);
 assert.equal(planDiplomacy(a,{...second(),steward_id:null},0).trades.length,0);
});
function fixture({replay=false,fail=false,notReady=false}={}){
 const calls=[];let released=0;
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('SELECT c.shard'))return {rows:(notReady?[first()]:[first(),second()]).map(({rows,...c})=>c)};
  if(sql.startsWith('SELECT trust'))return {rows:replay?[{trust:1,last_day:'1'}]:[]};
  if(sql.startsWith('SELECT e.entity_id'))return {rows:params[0]===1?first().rows:second().rows};
  if(sql.startsWith('UPDATE world_npc_economy'))return {rowCount:fail?0:2};
  if(sql.startsWith('UPDATE world_council')||sql.startsWith('INSERT INTO world_diplomatic_relation'))return {rowCount:1};
  return {rows:[]};
 },release(){released++}};
 return {engine:createDiplomacyEngine({connect:async()=>db}),calls,released:()=>released};
}
test('pair settlement locks both shards in order and commits trade and relation',async()=>{
 const f=fixture(),r=await f.engine.tickPair(1,2,1440);
 assert.equal(r.trades,1);assert.equal(r.trust,1);
 assert.deepEqual(f.calls.filter(c=>c.sql.includes('pg_advisory_xact_lock')).map(c=>c.params),[[1616,1],[1616,2]]);
 assert.equal(f.calls.at(-1).sql,'COMMIT');assert.equal(f.released(),1);
});
test('unready or replayed pairs do not debit and conflict rolls back',async()=>{
 for(const options of [{replay:true},{notReady:true}]){
  const f=fixture(options);await f.engine.tickPair(1,2,1440);
  assert.ok(!f.calls.some(c=>c.sql.startsWith('UPDATE world_npc_economy')));
 }
 const bad=fixture({fail:true});await assert.rejects(bad.engine.tickPair(1,2,1440),/DIPLOMACY_BALANCE_CONFLICT/);
 assert.equal(bad.calls.at(-1).sql,'ROLLBACK');assert.equal(bad.released(),1);
});
test('regional settlement runs after all local phases',async()=>{
 const seen=[];
 const scheduler=createShardScheduler({readMinute:async()=>1440,shards:[2,1],
  simulation:{async tickShard(s){seen.push(s);return s;}},
  afterTick:(shards,minute)=>settleDiplomacy({async tickPair(a,b,m){seen.push([a,b,m]);return 1;}},shards,minute)});
 const result=await scheduler.runOnce();
 assert.deepEqual(seen,[2,1,[1,2,1440]]);assert.deepEqual(result.regional,[1]);
 assert.equal((await scheduler.runOnce()).status,'unchanged');
});
test('failed regional phase does not advance scheduler watermark',async()=>{
 let attempt=0;
 const scheduler=createShardScheduler({readMinute:async()=>1440,shards:[1],simulation:{async tickShard(){return 1;}},
  afterTick:async()=>{if(++attempt===1)throw Error('regional failed');return [];}});
 await assert.rejects(scheduler.runOnce(),/regional failed/);
 assert.equal((await scheduler.runOnce()).status,'complete');
});
