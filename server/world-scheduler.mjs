import {parsePopulationAddress} from './world-population.mjs';
const validMinute=m=>Number.isSafeInteger(m)&&m>=0;
const validShard=s=>Number.isInteger(s)&&s>0&&s<120000;
export function createPersistentClock(pool){
  if(typeof pool?.query!=='function')throw new TypeError('query pool required');
  return async function readMinute(){
    // Database clock is authoritative; GREATEST prevents backwards movement.
    const {rows}=await pool.query(
      'UPDATE world_clock SET world_minute=GREATEST(world_minute,origin_minute+GREATEST(0,floor(extract(epoch FROM (clock_timestamp()-origin_at))/5)::bigint)) WHERE singleton=true RETURNING world_minute');
    const minute=Number(rows[0]?.world_minute);
    if(rows.length!==1||!validMinute(minute))throw new Error('CLOCK_UNAVAILABLE');
    return minute;
  };
}
export function createShardScheduler({readMinute,simulation,shards,maxShards=16,afterTick=null}){
  if((afterTick!==null&&typeof afterTick!=='function')||typeof readMinute!=='function'||typeof simulation?.tickShard!=='function'||
    !Number.isInteger(maxShards)||maxShards<1||maxShards>64||
    !Array.isArray(shards)||!shards.length||shards.length>maxShards||
    !shards.every(validShard)||new Set(shards).size!==shards.length)throw new TypeError('invalid scheduler');
  const active=[...shards];
  let busy=false,lastMinute=-1;
  return {
    async runOnce(){
      if(busy)return {status:'busy'};
      busy=true;
      try{
        const minute=await readMinute();
        if(!validMinute(minute))throw new Error('CLOCK_UNAVAILABLE');
        if(minute<=lastMinute)return {status:'unchanged',minute:lastMinute};
        const results=[];
        for(const shard of active)results.push(await simulation.tickShard(shard,minute));
        const regional=afterTick?await afterTick(active,minute):null;
        // Only mark a minute complete after every shard succeeds.
        lastMinute=minute;
        return {status:'complete',minute,results,...(afterTick?{regional}:{})};
      }finally{busy=false;}
    }
  };
}
export function buildAcquaintanceEdges(rows){
  if(!Array.isArray(rows)||rows.length>200)throw new RangeError('invalid shard rows');
  const groups=new Map(),ids=new Set();
  for(const row of rows){
    const id=row.entity_id,district=row.profile?.district;
    if(typeof id!=='string'||!parsePopulationAddress(id)||ids.has(id)||
      typeof district!=='string'||!district)throw new TypeError('invalid NPC relation source');
    ids.add(id);
    if(!groups.has(district))groups.set(district,[]);
    groups.get(district).push(id);
  }
  const edges=new Map();
  for(const group of groups.values()){
    group.sort();
    if(group.length<2)continue;
    for(let i=0;i<group.length;i++){
      const a=group[i],b=group[(i+1)%group.length];
      for(const [from,to] of [[a,b],[b,a]])edges.set(from+':'+to,{from_id:from,to_id:to,predicate:'knows'});
    }
  }
  return [...edges.values()].sort((a,b)=>a.from_id.localeCompare(b.from_id)||a.to_id.localeCompare(b.to_id));
}
export async function materializeAcquaintances(pool,shard){
  if(!validShard(shard))throw new RangeError('invalid shard');
  const db=await pool.connect();
  try{
    await db.query('BEGIN');
    const {rows}=await db.query("SELECT entity_id,profile FROM world_entity WHERE kind='npc' AND shard=$1 AND profile->>'generator'='cw-generated-v1' AND COALESCE(profile->>'lifeStatus','alive')<>'dead' ORDER BY npc_ordinal LIMIT 200",[shard]);
    const edges=buildAcquaintanceEdges(rows);
    let inserted=0;
    if(edges.length){
      const result=await db.query(
        'INSERT INTO world_relation(from_id,to_id,predicate) SELECT from_id,to_id,predicate FROM jsonb_to_recordset($1::jsonb) AS r(from_id text,to_id text,predicate text) ON CONFLICT(from_id,predicate,to_id) DO NOTHING',
        [JSON.stringify(edges)]);
      inserted=result.rowCount;
    }
    await db.query('COMMIT');
    return {shard,edges:edges.length,inserted};
  }catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}
  finally{db.release();}
}
