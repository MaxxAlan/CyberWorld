import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {createSessionStore,verifyStoredQuest} from '../server/world-session.mjs';
import {buildWorldService} from '../server/world-service.mjs';
const playerId='cw:player:p1';
const expiry=new Date(Date.now()+60000);
test('session issuance hashes random bearer and validates TTL',async()=>{
  let params;
  const store=createSessionStore({query:async(sql,p)=>{params=p;return {rows:[{expires_at:expiry}]}}});
  const session=await store.issue(playerId,60);
  assert.match(session.token,/^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(params,[createHash('sha256').update(session.token).digest('hex'),playerId,60]);
  assert.equal(session.expiresAt,expiry.getTime());
  await assert.rejects(store.issue(playerId,1),TypeError);
});
test('session lookup and revoke reject malformed hashes',async()=>{
  let n=0;
  const store=createSessionStore({query:async()=>{n++;return {rows:[{player_id:playerId,expires_at:expiry}],rowCount:1}}});
  assert.equal(await store.lookup('bad'),null);
  assert.equal(await store.revoke('bad'),false);
  assert.equal(n,0);
  assert.equal((await store.lookup('a'.repeat(64))).playerId,playerId);
  assert.equal(await store.revoke('a'.repeat(64)),true);
});
test('quest readiness comes from locked server row',async()=>{
  const keys={playerId,issuerId:'cw:npc:00000001',questId:'q1'};
  const db={query:async(sql,params)=>{
    assert.match(sql,/FOR UPDATE/);
    assert.deepEqual(params,Object.values(keys));
    return {rows:[{ready_minute:'42'}]};
  }};
  assert.equal(await verifyStoredQuest(db,keys),42);
  assert.equal(await verifyStoredQuest({query:async()=>({rows:[]})},keys),null);
});
test('loopback HTTP service authenticates and loads shard with repository transaction',async t=>{
  const bearer='a'.repeat(43);
  const sql=[];
  const pool={
    async query(q,p){
      assert.equal(p[0],createHash('sha256').update(bearer).digest('hex'));
      return {rows:[{player_id:playerId,expires_at:expiry}]};
    },
    async connect(){return {async query(q,p){
      sql.push(q);
      return {rows:q.startsWith('SELECT')?[{entity_id:'cw:npc:00000001',npc_ordinal:0,revision:'0'}]:[]};
    },release(){}}}
  };
  const {server}=buildWorldService(pool);
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  const url='http://127.0.0.1:'+server.address().port+'/api/world/shards/0';
  assert.equal((await fetch(url)).status,401);
  const res=await fetch(url,{headers:{authorization:'Bearer '+bearer}});
  assert.equal(res.status,200);
  assert.deepEqual(await res.json(),{shard:0,entities:[{id:'cw:npc:00000001',ordinal:0,revision:'0'}]});
  assert.equal(sql[0],'BEGIN');assert.equal(sql.at(-1),'COMMIT');
});
