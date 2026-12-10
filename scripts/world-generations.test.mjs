import test from 'node:test';
import assert from 'node:assert/strict';
import {ancestrySets,unrelated,birthBudget,provisionChildren,loadAncestry} from '../server/world-generations.mjs';
import {eligiblePartner,chooseUnions,birthFunding,createNPCFamily} from '../server/world-family.mjs';
const id=n=>'cw:npc:'+String(n).padStart(8,'0');
const a=id(201),b=id(202),c=id(203),d=id(204),e=id(205),f=id(206);
const edge=(child_id,parent_id)=>({child_id,parent_id});
const row=(npc_id,extra={})=>({npc_id,age_hours:25*8760,health:100,hunger:0,thirst:0,illness:0,coin:20,food:4,water:4,founder:true,union_member:false,profile:{occupation:'farmer',district:'fields',faction:'residents'},...extra});
test('kinship rejects parent-child, siblings and cousins within three generations',()=>{
 const graph=ancestrySets([a,b,c,d,e,f],[edge(a,b),edge(c,b),edge(d,a),edge(e,c)]);
 for(const [x,y] of [[a,b],[a,c],[d,e],[d,b]])assert.equal(unrelated(x,y,graph),false);
 assert.equal(unrelated(d,f,graph),true);
 assert.equal(unrelated(d,id(207),graph),false);
});
test('bounded ancestry rejects malformed parent sets and direct cycles',()=>{
 assert.throws(()=>ancestrySets([a],[edge(a,b),edge(a,c),edge(a,d)]),/INVALID_ANCESTRY/);
 assert.throws(()=>ancestrySets([a],[edge(a,b),edge(b,a)]),/ANCESTRY_CYCLE/);
 assert.throws(()=>ancestrySets([a],[],4),RangeError);
});
test('descendants become eligible only in advanced mode and adulthood',()=>{
 const descendant=row(a,{founder:false});
 assert.equal(eligiblePartner(descendant),false);
 assert.equal(eligiblePartner(descendant,{multigen:true}),true);
 assert.equal(eligiblePartner({...descendant,age_hours:17*8760},{multigen:true}),false);
 const graph=ancestrySets([a,b,c],[edge(a,b)]);
 const links=[{first_id:a,second_id:b,score:90,reverse_score:90},{first_id:a,second_id:c,score:50,reverse_score:50}];
 assert.deepEqual(chooseUnions([descendant,row(b),row(c)],links,{multigen:true,ancestry:graph}),[{first_id:a,second_id:c}]);
 assert.equal(birthFunding(descendant,row(c),{multigen:true}).child.coin,10);
});
test('care transfers actual parent assets and preserves reserves',()=>{
 const child=row(c,{born:true,age_hours:1,food:0,water:0,parent_ids:[b,a]});
 const input=[child,row(b,{food:3,water:3}),row(a,{food:4,water:4})];
 const next=provisionChildren(input);
 assert.equal(next.transfers.length,2);
 assert.equal(next.rows.find(r=>r.npc_id===c).food,1);
 assert.equal(next.rows.find(r=>r.npc_id===a).water,3);
 assert.equal(input[0].food,0);
 assert.equal(provisionChildren([child,row(a,{health:0}),row(b,{food:3,water:3})]).transfers.length,0);
});
test('birth budget respects vacancy and daily limit',()=>{
 assert.deepEqual([0,198,199,200].map(birthBudget),[2,2,1,0]);
 assert.throws(()=>birthBudget(201),RangeError);
});
test('ancestry loads historical parent records with bounded recursive query',async()=>{
 const graph=await loadAncestry({async query(sql,params){
  assert.match(sql,/WITH RECURSIVE/);assert.match(sql,/a.depth<3/);assert.deepEqual(params,[[a,b]]);
  return {rows:[edge(a,b)]};
 }},[a,b]);
 assert.equal(unrelated(a,b,graph),false);
});
test('advanced family settlement uses birth interval, ancestry and generation allocator',async()=>{
 const calls=[];
 const db={async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('SELECT founder_limit'))return {rows:[{founder_limit:180,reuse_slots:true}]};
  if(sql.startsWith('INSERT INTO world_family_tick'))return {rowCount:1};
  if(sql.startsWith('SELECT e.entity_id'))return {rows:[row(a,{founder:false,union_member:true}),row(b,{founder:false,union_member:true})]};
  if(sql.startsWith('SELECT a.npc_id')||sql.startsWith('WITH RECURSIVE'))return {rows:[]};
  if(sql.includes('generate_series'))return {rows:[{npc_ordinal:200,npc_generation:0,dead:false},{npc_ordinal:201,npc_generation:0,dead:false}]};
  if(sql.startsWith('SELECT u.first_id'))return {rows:[{first_id:a,second_id:b}]};
  if(sql.startsWith('UPDATE world_npc_economy'))return {rowCount:2};
  return {rows:[]};
 },release(){}};
 const family=createNPCFamily({connect:async()=>db},{generateShard:()=>[],multigen:true});
 assert.equal((await family.tickShard(1,400*1440)).births,1);
 const q=calls.find(c=>c.sql.startsWith('SELECT u.first_id'));
 assert.deepEqual(q.params.slice(2),[3,365]);
 assert.match(q.sql,/count\(\*\)/);
 assert.equal(calls.at(-1).sql,'COMMIT');
});
