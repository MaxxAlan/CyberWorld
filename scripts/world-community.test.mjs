import test from 'node:test';
import assert from 'node:assert/strict';
import {communitySnapshot,planDistrictMoves,rankRegionalDestinations,createCommunityEngine,withCommunity} from '../server/world-community.mjs';
const row=(n,extra={})=>({npc_id:'cw:npc:'+String(n).padStart(8,'0'),district:'commons',occupation:'farmer',food:4,goods:0,material:2,hunger:0,health:100,age_hours:25*8760,born:false,family_bound:false,last_move_day:null,...extra});
test('community metrics aggregate inventory and children by district',()=>{
 const g=communitySnapshot([row(201,{district:'fields'}),row(202,{district:'fields',born:true,age_hours:1,hunger:80})]);
 assert.equal(g.fields.residents,2);assert.equal(g.fields.food,8);assert.equal(g.fields.workers,1);assert.equal(g.fields.children,1);assert.equal(g.fields.hungry,1);
 assert.throws(()=>communitySnapshot([row(201),row(201)]),TypeError);
});
test('migration favors better conditions and conserves residents and resources',()=>{
 const input=Array.from({length:15},(_,i)=>row(201+i));
 const r=planDistrictMoves(input,50);
 assert.equal(r.moves.length,4);assert.equal(r.moves[0].to,'fields');
 assert.equal(r.after.fields.residents,4);assert.equal(r.after.commons.residents,11);
 assert.equal(r.after.fields.food+r.after.commons.food,60);
 assert.equal(input[0].district,'commons');
 assert.deepEqual(r,planDistrictMoves([...input].reverse(),50));
});
test('family members, minors, sick residents and cooldown residents cannot migrate',()=>{
 const r=planDistrictMoves([row(201,{family_bound:true}),row(202,{born:true,age_hours:1}),row(203,{health:30}),row(204,{last_move_day:'45'})],50);
 assert.equal(r.moves.length,0);
});
test('regional recommendations exclude full and invalid shards',()=>{
 assert.deepEqual(rankRegionalDestinations({shard:1},[{shard:2,living:190,foodPerResident:2},{shard:3,living:170,foodPerResident:3},{shard:4,living:200,foodPerResident:100},{shard:0,living:0,foodPerResident:4}]).map(x=>x.shard),[3,2]);
});
function fixture({replay=false,fail=false}={}){
 const calls=[];let released=0;
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('INSERT INTO world_community_day'))return {rowCount:replay?0:1};
  if(sql.startsWith('SELECT e.entity_id'))return {rows:Array.from({length:15},(_,i)=>row(201+i))};
  if(sql.startsWith('UPDATE world_entity'))return {rowCount:fail?0:1};
  return {rows:[]};
 },release(){released++}};
 return {engine:createCommunityEngine({connect:async()=>db}),calls,released:()=>released};
}
test('daily migration commits profile, movement history and report together',async()=>{
 const f=fixture(),r=await f.engine.tickShard(1,50*1440);
 assert.equal(r.moved,4);
 assert.match(f.calls[1].sql,/pg_advisory_xact_lock/);
 assert.match(f.calls[2].sql,/world_day>=\$2/);
 assert.equal(f.calls.filter(c=>c.sql.startsWith('INSERT INTO world_residence_move')).length,4);
 assert.equal(JSON.parse(f.calls.find(c=>c.sql.startsWith('UPDATE world_community_day')).params[2]).moves.length,4);
 assert.equal(f.calls.at(-1).sql,'COMMIT');assert.equal(f.released(),1);
});
test('replay skips relocation and conflict rolls back',async()=>{
 const f=fixture({replay:true});
 assert.equal((await f.engine.tickShard(1,50*1440)).moved,0);
 assert.ok(!f.calls.some(c=>c.sql.startsWith('UPDATE world_entity')));
 const bad=fixture({fail:true});
 await assert.rejects(bad.engine.tickShard(1,50*1440),/RESIDENCE_WRITE_CONFLICT/);
 assert.equal(bad.calls.at(-1).sql,'ROLLBACK');assert.equal(bad.released(),1);
});
test('community phase runs after family',async()=>{
 const calls=[];const s=withCommunity({async tickShard(){calls.push('family');return 1;}},{async tickShard(){calls.push('community');return 2;}});
 assert.deepEqual(await s.tickShard(1,100),{world:1,settlement:2});assert.deepEqual(calls,['family','community']);
});
