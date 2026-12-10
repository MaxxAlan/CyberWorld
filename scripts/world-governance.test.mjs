import test from 'node:test';
import assert from 'node:assert/strict';
import {civicPolicy,planGovernance,createGovernanceEngine,withGovernance} from '../server/world-governance.mjs';
const row=(n,extra={})=>({npc_id:'cw:npc:'+String(n).padStart(8,'0'),coin:100,food:4,health:100,hunger:0,age_hours:25*8760,born:false,trust:0,...extra});
const council=(extra={})=>({steward_id:null,treasury:0,elected_day:0,...extra});
test('appointment prioritizes adult trusted residents and respects term',()=>{
 const input=[row(201,{trust:10}),row(202,{trust:20}),row(203,{trust:30,born:true,age_hours:1})];
 const p=planGovernance(input,council(),1);
 assert.equal(p.council.steward_id,row(202).npc_id);
 assert.equal(planGovernance(input,council({steward_id:row(201).npc_id}),10).council.steward_id,row(201).npc_id);
 assert.equal(planGovernance(input,council({steward_id:row(201).npc_id}),30).council.steward_id,row(202).npc_id);
});
test('taxes and relief conserve currency and exempt vulnerable residents',()=>{
 const input=[row(201),row(202,{coin:1,food:0,hunger:90}),row(203,{coin:100,born:true,age_hours:1})];
 const p=planGovernance(input,council(),1);
 assert.deepEqual(p.taxes,[{npc_id:row(201).npc_id,coin:4}]);
 assert.deepEqual(p.aid,[{npc_id:row(202).npc_id,coin:4}]);
 assert.equal(p.council.treasury,0);
 assert.deepEqual(p.changes,[{npc_id:row(201).npc_id,before:100,coin:96},{npc_id:row(202).npc_id,before:1,coin:5}]);
 assert.equal(input[0].coin,100);
 assert.deepEqual(p,planGovernance([...input].reverse(),council(),1));
});
test('no eligible steward means no taxation or spending',()=>{
 const p=planGovernance([row(201,{health:20})],council({treasury:10}),1);
 assert.equal(p.council.steward_id,null);assert.equal(p.council.treasury,10);assert.equal(p.changes.length,0);
});
test('relief budget and tax caps hold',()=>{
 const input=[row(201,{coin:1000}),...Array.from({length:20},(_,i)=>row(202+i,{coin:0,food:0,hunger:80}))];
 const p=planGovernance(input,council({treasury:100}),1);
 assert.equal(p.taxes[0].coin,5);assert.equal(p.aid.length,12);assert.equal(p.council.treasury,57);
 assert.throws(()=>civicPolicy(201),RangeError);
 assert.throws(()=>planGovernance([row(201),row(201)],council(),1),TypeError);
});
function fixture({replay=false,fail=false}={}){
 const calls=[];let releases=0;
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('INSERT INTO world_council_day'))return {rowCount:replay?0:1};
  if(sql.startsWith('SELECT steward_id'))return {rows:[council()]};
  if(sql.startsWith('SELECT e.entity_id'))return {rows:[row(201),row(202,{coin:0,food:0,hunger:80})]};
  if(sql.startsWith('UPDATE world_npc_economy'))return {rowCount:fail?0:2};
  return {rows:[]};
 },release(){releases++}};
 return {engine:createGovernanceEngine({connect:async()=>db}),calls,released:()=>releases};
}
test('daily council settlement persists transfers and report atomically',async()=>{
 const f=fixture(),r=await f.engine.tickShard(1,1440);
 assert.equal(r.treasury,0);assert.equal(r.taxes,1);assert.equal(r.aid,1);
 assert.match(f.calls[1].sql,/pg_advisory_xact_lock/);
 assert.match(f.calls[3].sql,/world_day>=\$2/);
 assert.equal(f.calls.at(-1).sql,'COMMIT');assert.equal(f.released(),1);
});
test('daily replay skips transfers and write conflicts rollback',async()=>{
 const replay=fixture({replay:true});
 assert.equal((await replay.engine.tickShard(1,1440)).status,'unchanged');
 assert.ok(!replay.calls.some(c=>c.sql.startsWith('UPDATE world_npc_economy')));
 const bad=fixture({fail:true});
 await assert.rejects(bad.engine.tickShard(1,1440),/GOVERNANCE_WRITE_CONFLICT/);
 assert.equal(bad.calls.at(-1).sql,'ROLLBACK');assert.equal(bad.released(),1);
});
test('governance runs after previous world phases',async()=>{
 const seen=[];const sim=withGovernance({async tickShard(){seen.push('world');return 1;}},{async tickShard(){seen.push('council');return 2;}});
 assert.deepEqual(await sim.tickShard(1,1440),{world:1,council:2});assert.deepEqual(seen,['world','council']);
});
