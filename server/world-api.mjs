import {parsePopulationAddress} from './world-population.mjs';
// V1.08. Fetch-compatible server handler, independent of HTTP framework.
import { randomUUID, createHash } from 'node:crypto';
const player = /^cw:player:[A-Za-z0-9_-]{1,96}$/;

const quest = /^[A-Za-z0-9_-]{1,96}$/;
const limit = 8192;
const reply = (status, body, headers={}) => new Response(JSON.stringify(body), {
  status, headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store',
    'x-content-type-options':'nosniff',...headers}
});
const error = (code) => Object.assign(new Error(code), {code});
// Adapter for server-owned, expiring opaque sessions. Lookup receives SHA-256 hex,
// never the raw bearer token. No session creation or password handling here.
export function createSessionAuthenticator(lookup, clock=Date.now) {
  if(typeof lookup !== 'function') throw new TypeError('session lookup required');
  return async (request) => {
    const match = /^Bearer ([A-Za-z0-9_-]{43,128})$/i.exec(request.headers.get('authorization') || '');
    if(!match) return null;
    const digest = createHash('sha256').update(match[1]).digest('hex');
    const session = await lookup(digest);
    if(!session || session.revoked || !Number.isFinite(session.expiresAt) ||
       session.expiresAt <= clock() || !player.test(session.playerId || '')) return null;
    return Object.freeze({playerId:session.playerId});
  };
}
// Shared default policy: no profile mutation through a player session.
export function playerWorldPolicy(principal, operation, target) {
  if(!principal || !player.test(principal.playerId || '')) return false;
  if(operation === 'read-shard') return Number.isInteger(target) && target >= 0 && target < 120000;
  return operation === 'claim-quest' && principal.playerId === target;
}
async function readBody(request) {
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || ''))
    throw error('BAD_CONTENT_TYPE');
  const declared = request.headers.get('content-length');
  if(declared !== null && (!/^\d+$/.test(declared) || Number(declared) > limit)) throw error('BODY_TOO_LARGE');
  if(!request.body) throw error('BAD_BODY');
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8',{fatal:true});
  let size=0, text='';
  try {
    while(true) {
      const {done,value}=await reader.read();
      if(done) break;
      size+=value.byteLength;
      if(size>limit) { await reader.cancel(); throw error('BODY_TOO_LARGE'); }
      text+=decoder.decode(value,{stream:true});
    }
    text+=decoder.decode();
    const data=JSON.parse(text);
    if(!data || typeof data!=='object' || Array.isArray(data)) throw error('BAD_BODY');
    return data;
  } catch(e) {
    if(e.code==='BODY_TOO_LARGE') throw e;
    throw error('BAD_BODY');
  } finally { reader.releaseLock(); }
}
const statusFor = {BAD_CONTENT_TYPE:415,BODY_TOO_LARGE:413,BAD_BODY:400,BAD_SHARD:400,
  BAD_CLAIM:400,BAD_PLAYER:403,BAD_ISSUER:404,FORBIDDEN:403,QUEST_NOT_READY:409,REVISION_CONFLICT:409};
export function createWorldAPI({repository, authenticate, onError=()=>{}}={}) {
  if(typeof repository?.loadShard!=='function' || typeof repository?.claimQuest!=='function' ||
      typeof authenticate!=='function') throw new TypeError('repository and authentication required');
  return async function handle(request) {
    try {
      const url=new URL(request.url);
      const shard=/^\/api\/world\/shards\/(0|[1-9]\d{0,5})(\/knowledge)?$/.exec(url.pathname);
      const claim=url.pathname==='/api/world/quests/claim';
      if(!shard && !claim) return reply(404,{error:'NOT_FOUND'});
      const method=shard?'GET':'POST';
      if(request.method!==method) return reply(405,{error:'METHOD_NOT_ALLOWED'},{allow:method});
      const principal=await authenticate(request);
      if(!principal || !player.test(principal.playerId || ''))
        return reply(401,{error:'UNAUTHENTICATED'},{'www-authenticate':'Bearer'});
      if(shard) {
        const number=Number(shard[1]);
        if(number>=120000) throw error('BAD_SHARD');
        if(shard[2]){
          if(typeof repository.loadShardKnowledge!=='function')return reply(503,{error:'KNOWLEDGE_UNAVAILABLE'});
          const graph=await repository.loadShardKnowledge(principal,number);
          const occupations=new Set(['guard','herbalist','smith','merchant','carpenter','farmer','scribe','cook','weaver']);
          const entities=graph.entities.slice(0,200).map(row=>({id:row.id,ordinal:row.ordinal,revision:String(row.revision),occupation:occupations.has(row.occupation)?row.occupation:'unknown'}));
          const ids=new Set(entities.map(e=>e.id));
          const relations=graph.relations.filter(r=>ids.has(r.from)&&ids.has(r.to)&&r.from!==r.to&&['knows','partner','child-of','parent-of'].includes(r.kind)).slice(0,800).map(r=>({from:r.from,to:r.to,kind:r.kind}));
          return reply(200,{version:1,shard:number,entities,relations,truncated:graph.truncated===true});
        }
        const rows=await repository.loadShard(principal,number);
        // This public projection is intentionally minimal; never expose raw profile JSON.
        return reply(200,{shard:number,entities:rows.map(row=>({
          id:row.entity_id,ordinal:row.npc_ordinal,revision:String(row.revision)
        }))});
      }
      const data=await readBody(request);
      if(Object.keys(data).some(k=>!['issuerId','questId'].includes(k)) ||
        typeof data.issuerId!=='string' || !parsePopulationAddress(data.issuerId) ||
        typeof data.questId!=='string' || !quest.test(data.questId)) throw error('BAD_CLAIM');
      const result=await repository.claimQuest(principal,{
        playerId:principal.playerId,issuerId:data.issuerId,questId:data.questId,eventId:randomUUID()
      });
      return reply(result.claimed?201:200,result);
    } catch(e) {
      const status=Object.hasOwn(statusFor,e.code)?statusFor[e.code]:500;
      if(status===500) { try { onError(e); } catch {} }
      return reply(status,{error:status===500?'INTERNAL_ERROR':e.code});
    }
  };
}
