import test from 'node:test';
import assert from 'node:assert/strict';
import {selectContacts,createNPCInteractionEngine,withNPCInteractions} from '../server/world-interaction.mjs';
const id=n=>'cw:npc:'+String(n).padStart(8,'0');
const row=(n,x,extra={})=>({entity_id:id(n),action:'social',intent:'routine',target_id:null,x,z:10,activity:'routine',...extra});
test('nearby social pairs are deterministic and distant actors excluded',()=>{
 const rows=[row(201,10),row(202,11),row(203,20)];
 assert.deepEqual(selectContacts(rows),[{first:id(201),second:id(202),distance:1,directed:false}]);
 assert.deepEqual(selectContacts(rows),selectContacts([...rows].reverse()));
 assert.throws(()=>selectContacts([rows[0],rows[0]]),TypeError);
});
test('directed contact outranks casual and unsafe targets excluded',()=>{
 const rows=[row(201,10,{action:'work',intent:'offer-help',activity:'contact-ready',target_id:id(202)}),
 row(202,11),row(203,11.2),row(204,10,{intent:'avoid',activity:'retreat'})];
 const pairs=selectContacts(rows);
 assert.equal(pairs[0].directed,true);
 assert.equal(pairs[0].second,id(202));
 assert.ok(!pairs.some(p=>p.first===id(204)||p.second===id(204)));
});
function fixture({rows=[row(201,10),row(202,11)],replay=false,cooldown=false,broken=false}={}){
 const calls=[];let released=0;
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('INSERT INTO world_contact_tick'))return {rowCount:replay?0:1};
  if(sql.startsWith('SELECT e.entity_id'))return {rows};
  if(sql.startsWith('INSERT INTO world_npc_contact'))return {rowCount:cooldown?0:1};
  if(sql.startsWith('INSERT INTO world_event'))return {rows:[{event_id:'00000000-0000-4000-8000-000000000001'}]};
  if(sql.startsWith('INSERT INTO world_social_reputation')&&broken)throw Error('write failed');
  if(sql.includes('SELECT $2,m.event_id'))return {rowCount:1};
  return {rows:[]};
 },release(){released++}};
 return {engine:createNPCInteractionEngine({connect:async()=>db}),calls,released:()=>released};
}
test('contact persists both memories, reputation and knowledge with limited direct sharing',async()=>{
 const f=fixture();
 assert.deepEqual(await f.engine.tickShard(1,600),{shard:1,visited:2,completed:1,shared:2});
 assert.match(f.calls[1].sql,/pg_advisory_xact_lock/);
 assert.equal(f.calls.find(c=>c.sql.startsWith('INSERT INTO world_npc_contact')).params[3],60);
 assert.equal(f.calls.filter(c=>c.sql.startsWith('INSERT INTO world_social_reputation')).length,1);
 assert.equal(f.calls.filter(c=>c.sql.includes('SELECT $2,m.event_id')).length,2);
 assert.ok(f.calls.filter(c=>c.sql.includes('SELECT $2,m.event_id')).every(c=>c.sql.includes("m.source='direct'")&&c.sql.includes('LIMIT 1')));
 assert.equal(f.calls.at(-1).sql,'COMMIT');assert.equal(f.released(),1);
});
test('tick replay and pair cooldown cannot repeat events',async()=>{
 for(const options of [{replay:true},{cooldown:true}]){
  const f=fixture(options);
  assert.equal((await f.engine.tickShard(1,600)).completed,0);
  assert.ok(!f.calls.some(c=>c.sql.startsWith('INSERT INTO world_event')));
 }
});
test('each participant is used once and contacts bounded to eight',async()=>{
 const f=fixture({rows:Array.from({length:20},(_,i)=>row(201+i,10))});
 const res=await f.engine.tickShard(1,600);
 assert.ok(res.completed<=8);
 const ids=f.calls.filter(c=>c.sql.startsWith('INSERT INTO world_npc_contact')).flatMap(c=>c.params.slice(0,2));
 assert.equal(ids.length,new Set(ids).size);
});
test('failed contact rolls back the tick watermark, invalid shard rejected',async()=>{
 const f=fixture({broken:true});
 await assert.rejects(f.engine.tickShard(1,600),/write failed/);
 assert.equal(f.calls.at(-1).sql,'ROLLBACK');assert.equal(f.released(),1);
 await assert.rejects(f.engine.tickShard(0,600),RangeError);
});
test('composition runs interaction only after motion',async()=>{
 const seen=[];
 const sim=withNPCInteractions({async tickShard(){seen.push('motion');return 1;}},{async tickShard(){seen.push('social');return 2;}});
 assert.deepEqual(await sim.tickShard(1,600),{motion:1,social:2});
 assert.deepEqual(seen,['motion','social']);
});
