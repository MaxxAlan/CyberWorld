// Read-only shard snapshot client. Local preview IDs must never be assigned
// to a server NPC merely because both appear in a village.
const roles=new Set(['guard','herbalist','smith','merchant','carpenter','farmer','scribe','cook','weaver','unknown']);
const kinds=new Set(['knows','partner','child-of','parent-of']);
export function validateShardKnowledge(data,shard){
 if(!Number.isInteger(shard)||shard<0||shard>=120000||data?.version!==1||data.shard!==shard||typeof data.truncated!=='boolean'||!Array.isArray(data.entities)||data.entities.length>200||!Array.isArray(data.relations)||data.relations.length>800)return null;
 const ids=new Set(),ordinals=new Set(),entities=[];
 for(const e of data.entities){
  if(!e||typeof e.id!=='string'||!Number.isInteger(e.ordinal)||Math.floor(e.ordinal/200)!==shard||!roles.has(e.occupation)||typeof e.revision!=='string'||!/^(0|[1-9][0-9]{0,18})$/.test(e.revision)||BigInt(e.revision)>9223372036854775807n)return null;
  const match=/^cw:npc:(?:g([1-9][0-9]{0,9})-)?([0-9]{8})$/.exec(e.id);
  if(!match||Number(match[2])-1!==e.ordinal||match[1]&&(e.ordinal<200||Number(match[1])>2147483647)||ids.has(e.id)||ordinals.has(e.ordinal))return null;
  ids.add(e.id);ordinals.add(e.ordinal);entities.push({id:e.id,ordinal:e.ordinal,revision:e.revision,occupation:e.occupation});
 }
 const seen=new Set(),relations=[];
 for(const r of data.relations){
  if(!r||!ids.has(r.from)||!ids.has(r.to)||r.from===r.to||!kinds.has(r.kind))return null;
  const key=JSON.stringify([r.from,r.to,r.kind]);if(seen.has(key))return null;seen.add(key);relations.push({from:r.from,to:r.to,kind:r.kind});
 }
 return {version:1,shard,entities,relations,truncated:data.truncated};
}
export async function fetchShardKnowledge(shard,token,{fetcher=fetch,signal}={}){
 if(!Number.isInteger(shard)||shard<0||shard>=120000||typeof token!=='string'||!/^[A-Za-z0-9_-]{43,128}$/.test(token))throw Error('INVALID_REQUEST');
 const response=await fetcher('/api/world/shards/'+shard+'/knowledge',{method:'GET',headers:{authorization:'Bearer '+token,accept:'application/json'},credentials:'omit',cache:'no-store',redirect:'error',signal});
 if(!response.ok)throw Error('HTTP_'+response.status);
 const reader=response.body?.getReader();if(!reader)throw Error('INVALID_RESPONSE');
 const decoder=new TextDecoder('utf-8',{fatal:true});let size=0,body='';
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>262144){await reader.cancel();throw Error('RESPONSE_TOO_LARGE');}body+=decoder.decode(value,{stream:true});}body+=decoder.decode();}finally{reader.releaseLock();}
 const validated=validateShardKnowledge(JSON.parse(body),shard);if(!validated)throw Error('INVALID_GRAPH');return validated;
}

// Deltas compare bounded snapshots, not a server change feed.
export function createShardKnowledgeCache(){
 let current=null,history=new Map();
 const generation=id=>Number(/^cw:npc:g([1-9][0-9]*)-/.exec(id)?.[1]??0);
 const edgeKey=r=>JSON.stringify([r.from,r.to,r.kind]);
 function apply(raw,shard){
  const next=validateShardKnowledge(raw,shard);if(!next)return {ok:false,reason:'invalid'};
  const before=current?.shard===shard?current:null,prior=before?history:new Map(),byID=new Map((before?.entities??[]).map(e=>[e.id,e]));
  for(const e of next.entities){
   const old=prior.get(e.ordinal);
   if(old&&old.id===e.id&&(BigInt(e.revision)<BigInt(old.revision)||e.revision===old.revision&&e.occupation!==old.occupation))return {ok:false,reason:'revision-conflict'};
   if(old&&old.id!==e.id&&generation(e.id)<=generation(old.id))return {ok:false,reason:'generation-regression'};
  }
  const ids=new Set(next.entities.map(e=>e.id)),oldEdges=new Set((before?.relations??[]).map(edgeKey)),newEdges=new Set(next.relations.map(edgeKey));
  const delta={added:next.entities.filter(e=>!byID.has(e.id)).map(e=>e.id),updated:next.entities.filter(e=>byID.has(e.id)&&byID.get(e.id).revision!==e.revision).map(e=>e.id),absent:(before?.entities??[]).filter(e=>!ids.has(e.id)).map(e=>e.id),edgesAdded:next.relations.filter(r=>!oldEdges.has(edgeKey(r))).length,edgesAbsent:(before?.relations??[]).filter(r=>!newEdges.has(edgeKey(r))).length,partial:next.truncated||!!before?.truncated};
  history=prior;for(const e of next.entities)history.set(e.ordinal,{...e});
  current=next;return {ok:true,delta};
 }
 return {apply,clear(){current=null;history.clear();},snapshot:()=>current?validateShardKnowledge(current,current.shard):null};
}
