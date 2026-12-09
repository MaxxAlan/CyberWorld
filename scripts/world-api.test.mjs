import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createWorldAPI,createSessionAuthenticator,playerWorldPolicy} from '../server/world-api.mjs';
const playerId='cw:player:p1', issuerId='cw:npc:00000001';
const base='https://world.example/api/world/';
const token='a'.repeat(43);
const session={playerId,expiresAt:2000};
function setup({authenticated=true,claimed=true,code}={}) {
  const calls=[];
  const api=createWorldAPI({
    authenticate:async()=>authenticated?{playerId}:null,
    repository:{
      async loadShard(p,s){calls.push([p,s]);return [{entity_id:issuerId,npc_ordinal:0,revision:'2',profile:{secret:'hidden'}}]},
      async claimQuest(p,c){calls.push([p,c]);if(code)throw Object.assign(Error('private details'),{code});return {claimed,eventId:c.eventId}}
    }
  });
  return {api,calls};
}
const request=(path,opts)=>new Request(base+path,opts);
const post=(data)=>request('quests/claim',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
test('opaque token lookup uses digest and rejects expiry and revocation',async()=>{
  const req=request('shards/0',{headers:{authorization:'Bearer '+token}});
  let record=session;
  const auth=createSessionAuthenticator(async hash=>{
    assert.equal(hash,createHash('sha256').update(token).digest('hex'));return record;
  },()=>1000);
  assert.deepEqual(await auth(req),{playerId});
  record={...session,expiresAt:1000};assert.equal(await auth(req),null);
  record={...session,revoked:true};assert.equal(await auth(req),null);
  assert.equal(await auth(request('shards/0')),null);
});
test('player policy allows only own claim and bounded reads',()=>{
  const p={playerId};
  assert.equal(playerWorldPolicy(p,'claim-quest',playerId),true);
  assert.equal(playerWorldPolicy(p,'claim-quest','cw:player:p2'),false);
  assert.equal(playerWorldPolicy(p,'update-profile',issuerId),false);
  assert.equal(playerWorldPolicy(p,'read-shard',119999),true);
  assert.equal(playerWorldPolicy(p,'read-shard',120000),false);
});
test('unauthenticated request never reaches repository',async()=>{
  const f=setup({authenticated:false});
  assert.equal((await f.api(request('shards/0'))).status,401);
  assert.equal((await f.api(post({issuerId,questId:'q1'}))).status,401);
  assert.equal(f.calls.length,0);
});
test('shard projection omits private profiles and preserves revisions',async()=>{
  const f=setup();
  const res=await f.api(request('shards/0'));
  assert.equal(res.status,200);
  assert.equal(res.headers.get('cache-control'),'no-store');
  assert.deepEqual(await res.json(),{shard:0,entities:[{id:issuerId,ordinal:0,revision:'2'}]});
  assert.equal((await f.api(request('shards/120000'))).status,400);
});
test('claim derives player identity and event ID on server',async()=>{
  const f=setup();
  assert.equal((await f.api(post({issuerId,questId:'q1'}))).status,201);
  assert.equal(f.calls[0][1].playerId,playerId);
  assert.match(f.calls[0][1].eventId,/^[0-9a-f-]{36}$/);
  assert.equal((await f.api(post({issuerId,questId:'q1',playerId:'cw:player:p2'}))).status,400);
  assert.equal((await f.api(post({issuerId,questId:'q1',eventId:'spoof'}))).status,400);
  assert.equal(f.calls.length,1);
});
test('duplicate claim is a successful idempotent response',async()=>{
  const f=setup({claimed:false});
  const res=await f.api(post({issuerId,questId:'q1'}));
  assert.equal(res.status,200);assert.equal((await res.json()).claimed,false);
});
test('body bounds, malformed JSON, content type and issuer range',async()=>{
  const f=setup();
  assert.equal((await f.api(post({issuerId,questId:'x'.repeat(9000)}))).status,413);
  assert.equal((await f.api(request('quests/claim',{method:'POST',headers:{'content-type':'application/json'},body:'{'}))).status,400);
  assert.equal((await f.api(request('quests/claim',{method:'POST',body:'x'}))).status,415);
  assert.equal((await f.api(post({issuerId:'cw:npc:24000001',questId:'q1'}))).status,400);
  assert.equal(f.calls.length,0);
});
test('methods and unknown endpoints fail closed',async()=>{
  const f=setup();
  assert.equal((await f.api(request('quests/claim'))).status,405);
  assert.equal((await f.api(request('unknown'))).status,404);
});
test('known errors map to status and unexpected details are hidden',async()=>{
  for(const [code,status] of [['QUEST_NOT_READY',409],['FORBIDDEN',403],['DB_FAILURE',500]]){
    const f=setup({code});
    const res=await f.api(post({issuerId,questId:'q1'}));
    assert.equal(res.status,status);
    assert.deepEqual(await res.json(),{error:status===500?'INTERNAL_ERROR':code});
  }
});

test('knowledge endpoint is authenticated and projects only bounded NPC graph fields',async()=>{
 const calls=[],repo={loadShard:async()=>[],claimQuest:async()=>({}),loadShardKnowledge:async(p,s)=>{calls.push([p,s]);return {entities:[{id:issuerId,ordinal:0,revision:'2',occupation:'guard',private:'hidden'},{id:'cw:npc:00000002',ordinal:1,revision:'3',occupation:'not-public'}],relations:[{from:issuerId,to:'cw:npc:00000002',kind:'knows',private:'hidden'},{from:issuerId,to:playerId,kind:'knows'}],truncated:false};}};
 let allowed=false;const api=createWorldAPI({repository:repo,authenticate:async()=>allowed?{playerId}:null});
 assert.equal((await api(request('shards/0/knowledge'))).status,401);assert.equal(calls.length,0);allowed=true;
 const response=await api(request('shards/0/knowledge'));assert.equal(response.status,200);const body=await response.json();
 assert.equal(body.entities[0].private,undefined);assert.equal(body.entities[1].occupation,'unknown');assert.equal(body.relations.length,1);assert.equal(body.relations[0].private,undefined);
 const {validateShardKnowledge}=await import('../assets/world-sync.mjs');assert.ok(validateShardKnowledge(body,0));assert.equal(validateShardKnowledge(body,1),null);
 assert.equal((await api(request('shards/120000/knowledge'))).status,400);
 const bad=structuredClone(body);bad.entities[1].ordinal=0;assert.equal(validateShardKnowledge(bad,0),null);
});
test('knowledge client sends only same-origin GET and validates server response',async()=>{
 const {fetchShardKnowledge}=await import('../assets/world-sync.mjs');
 const body={version:1,shard:0,entities:[{id:issuerId,ordinal:0,revision:'2',occupation:'guard'}],relations:[],truncated:false};
 const result=await fetchShardKnowledge(0,token,{fetcher:async(url,options)=>{assert.equal(url,'/api/world/shards/0/knowledge');assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');assert.equal(options.headers.authorization,'Bearer '+token);return Response.json(body);}});
 assert.deepEqual(result,body);await assert.rejects(fetchShardKnowledge(0,'invalid'),/INVALID_REQUEST/);
});
