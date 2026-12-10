import {prioritizeNeeds} from './world-survival.mjs';
import {worldNPCAddress,WORLD_SHARD_SIZE,WORLD_SHARD_COUNT} from '../assets/rules.mjs';
const occupations=['herbalist','smith','merchant','carpenter','farmer','scribe','cook','weaver'];
const districts=['market','fields','workshops','residences','watchpost','commons'];
const validShard=s=>Number.isInteger(s)&&s>0&&s<WORLD_SHARD_COUNT;
const validMinute=m=>Number.isSafeInteger(m)&&m>=0;
function hash(n){
  n=Math.imul(n^(n>>>16),0x45d9f3b);
  n=Math.imul(n^(n>>>16),0x45d9f3b);
  return (n^(n>>>16))>>>0;
}
// Shard zero is reserved for the authored Entry Mission import.
export function generateNPCShard(shard){
  if(!validShard(shard)) throw new RangeError('invalid generated shard');
  return Array.from({length:WORLD_SHARD_SIZE},(_,slot)=>{
    const ordinal=shard*WORLD_SHARD_SIZE+slot;
    const {id}=worldNPCAddress(ordinal);
    const h=hash(ordinal+1),guard=h%10===0;
    return {entity_id:id,npc_ordinal:ordinal,profile:{
      generator:'cw-generated-v1',name:'Resident '+String(ordinal+1).padStart(8,'0'),
      occupation:guard?'guard':occupations[(h>>>8)%occupations.length],
      district:districts[(h>>>16)%districts.length],
      faction:guard?'watch':'residents',goal:guard?'protect-settlement':'maintain-livelihood',
      scheduleOffset:(h%61)-30
    }};
  });
}
export function scheduledAction(profile,minute){
  if(!validMinute(minute)||!profile||!Number.isInteger(profile.scheduleOffset)||
      Math.abs(profile.scheduleOffset)>30||
      !['guard',...occupations].includes(profile.occupation)) throw new TypeError('invalid NPC schedule');
  const day=((minute%1440+profile.scheduleOffset)%1440+1440)%1440;
  if(day<360||day>=1320)return 'rest';
  if(profile.occupation==='guard')return day<1080?'patrol':'watch';
  return day<480?'prepare':day<720?'work':day<780?'meal':day<1080?'work':'social';
}
async function transaction(pool,work){
  const db=await pool.connect();
  try{
    await db.query('BEGIN');
    const result=await work(db);
    await db.query('COMMIT');
    return result;
  }catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}
  finally{db.release();}
}
export function createWorldSimulation(pool,{survival=false}={}){
  if(typeof pool?.connect!=='function')throw new TypeError('database pool required');
  return {
    async materializeShard(shard){
      const rows=generateNPCShard(shard);
      return transaction(pool,async db=>{
        const result=await db.query(
          "INSERT INTO world_entity(entity_id,kind,npc_ordinal,profile) SELECT entity_id,'npc',npc_ordinal,profile FROM jsonb_to_recordset($1::jsonb) AS r(entity_id text,npc_ordinal integer,profile jsonb) ON CONFLICT(entity_id) DO NOTHING",
          [JSON.stringify(rows)]);
        return {shard,inserted:result.rowCount};
      });
    },
    async tickShard(shard,minute){
      if(!validShard(shard)||!validMinute(minute))throw new RangeError('invalid shard or minute');
      return transaction(pool,async db=>{
        const {rows}=await db.query(
          survival?"SELECT e.entity_id,e.profile,COALESCE(a.health,100) AS health,COALESCE(a.energy,100) AS energy,COALESCE(a.thirst,0) AS thirst,COALESCE(a.water,4) AS water,COALESCE(a.hunger,0) AS hunger, COALESCE((to_jsonb(a)->>'age_hours')::integer,0) AS age_hours FROM world_entity e LEFT JOIN world_npc_economy a ON a.npc_id=e.entity_id WHERE e.kind='npc' AND e.shard=$1 AND e.profile->>'generator'='cw-generated-v1' AND COALESCE(e.profile->>'lifeStatus','alive')<>'dead' ORDER BY e.npc_ordinal LIMIT 200":"SELECT entity_id,profile FROM world_entity WHERE kind='npc' AND shard=$1 AND profile->>'generator'='cw-generated-v1' AND COALESCE(profile->>'lifeStatus','alive')<>'dead' ORDER BY npc_ordinal LIMIT 200",[shard]);
        const states=rows.map(row=>({entity_id:row.entity_id,world_minute:minute,action:survival?prioritizeNeeds(Object.hasOwn(row.profile,'bornHour')&&row.age_hours<18*8760?'rest':scheduledAction(row.profile,minute),row):scheduledAction(row.profile,minute)}));
        if(!states.length)return {shard,visited:0,updated:0};
        const result=await db.query(
          'INSERT INTO world_npc_state(entity_id,world_minute,action) SELECT entity_id,world_minute,action FROM jsonb_to_recordset($1::jsonb) AS r(entity_id text,world_minute bigint,action text) ON CONFLICT(entity_id) DO UPDATE SET world_minute=EXCLUDED.world_minute,action=EXCLUDED.action,revision=world_npc_state.revision+1 WHERE world_npc_state.world_minute<EXCLUDED.world_minute',
          [JSON.stringify(states)]);
        return {shard,visited:states.length,updated:result.rowCount};
      });
    }
  };
}
// Bounded sequential pass; no unbounded promise fanout or full-world scan.
// The caller supplies active shard IDs and a trusted world clock.
export async function simulateActiveShards(simulation,shards,minute,{maxShards=16}={}){
  if(!Array.isArray(shards)||!Number.isInteger(maxShards)||maxShards<1||maxShards>64||
    shards.length>maxShards||!shards.every(validShard)||new Set(shards).size!==shards.length||
    !validMinute(minute))throw new RangeError('invalid active shard batch');
  const results=[];
  for(const shard of shards)results.push(await simulation.tickShard(shard,minute));
  return results;
}
