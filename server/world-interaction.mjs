import {parsePopulationAddress} from './world-population.mjs';

export const CONTACT_COOLDOWN=60;
export const MAX_CONTACTS=8;
const validMinute=m=>Number.isSafeInteger(m)&&m>=0;
const validPos=p=>Number.isFinite(p.x)&&Number.isFinite(p.z)&&p.x>=0&&p.x<=40&&p.z>=0&&p.z<=40;
// Candidates are drawn from one current shard snapshot, not inferred player positions.
export function selectContacts(rows){
  if(!Array.isArray(rows)||rows.length>200)throw new RangeError('invalid contact snapshot');
  const ids=new Set();
  for(const row of rows){
    if(!parsePopulationAddress(row.entity_id)||ids.has(row.entity_id)||!validPos(row))throw new TypeError('invalid NPC position');
    ids.add(row.entity_id);
  }
  const sorted=[...rows].sort((a,b)=>a.entity_id.localeCompare(b.entity_id));
  const safe=row=>!['avoid','alert-guard','investigate'].includes(row.intent)&&!['retreat','alert','investigate','wait-target'].includes(row.activity);
  const candidates=[];
  for(let i=0;i<sorted.length;i++)for(let j=i+1;j<sorted.length;j++){
    const a=sorted[i],b=sorted[j];
    if(!safe(a)||!safe(b))continue;
    const directed=(a.activity==='contact-ready'&&a.target_id===b.entity_id)||(b.activity==='contact-ready'&&b.target_id===a.entity_id);
    const casual=a.action==='social'&&b.action==='social'&&a.intent==='routine'&&b.intent==='routine';
    if(!directed&&!casual)continue;
    const distance=Math.hypot(a.x-b.x,a.z-b.z);
    if(distance<=1.5)candidates.push({first:a.entity_id,second:b.entity_id,distance,directed});
  }
  return candidates.sort((a,b)=>Number(b.directed)-Number(a.directed)||a.distance-b.distance||a.first.localeCompare(b.first)||a.second.localeCompare(b.second));
}
export function createNPCInteractionEngine(pool){
  if(typeof pool?.connect!=='function')throw new TypeError('database pool required');
  return {async tickShard(shard,minute){
    if(!Number.isInteger(shard)||shard<1||shard>=120000||!validMinute(minute))throw new RangeError('invalid tick');
    const db=await pool.connect();
    try{
      await db.query('BEGIN');
      // Same lock as V1.14: no concurrent motion update during contact validation.
      await db.query('SELECT pg_advisory_xact_lock($1::integer,$2::integer)',[1414,shard]);
      const tick=await db.query(`INSERT INTO world_contact_tick(shard,last_minute) VALUES($1,$2)
        ON CONFLICT(shard) DO UPDATE SET last_minute=EXCLUDED.last_minute
        WHERE world_contact_tick.last_minute<EXCLUDED.last_minute`,[shard,minute]);
      if(!tick.rowCount){
        await db.query('COMMIT');
        return {shard,visited:0,completed:0,shared:0};
      }
      const {rows}=await db.query(`SELECT e.entity_id,s.action,i.intent,i.target_id,m.x,m.z,m.activity
        FROM world_entity e JOIN world_npc_state s ON s.entity_id=e.entity_id
        JOIN world_npc_intent i ON i.npc_id=e.entity_id JOIN world_npc_motion m ON m.npc_id=e.entity_id
        WHERE e.kind='npc' AND e.shard=$1 AND e.profile->>'generator'='cw-generated-v1' AND COALESCE(e.profile->>'lifeStatus','alive')<>'dead'
        AND s.world_minute=$2 AND i.world_minute=$2 AND m.world_minute=$2
        ORDER BY e.npc_ordinal LIMIT 200`,[shard,minute]);
      const candidates=selectContacts(rows),used=new Set();
      // Bound attempts as well as completed contacts, including cooled-down pairs.
      const batch=candidates.slice(0,32);
      const lockIds=[...new Set(batch.flatMap(p=>[p.first,p.second]))].sort();
      if(lockIds.length)await db.query('SELECT entity_id FROM world_entity WHERE entity_id=ANY($1::text[]) ORDER BY entity_id FOR UPDATE',[lockIds]);
      let completed=0,shared=0;
      for(const {first,second} of batch){
        if(completed>=MAX_CONTACTS)break;
        if(used.has(first)||used.has(second))continue;
        const pair=await db.query(`INSERT INTO world_npc_contact(first_id,second_id,last_minute) VALUES($1,$2,$3)
          ON CONFLICT(first_id,second_id) DO UPDATE SET last_minute=EXCLUDED.last_minute
          WHERE world_npc_contact.last_minute<=EXCLUDED.last_minute-$4::bigint RETURNING last_minute`,[first,second,minute,CONTACT_COOLDOWN]);
        if(!pair.rowCount)continue;
        // Conversation is a neutral greeting, not completed help, trade, or combat.
        const {rows:events}=await db.query("INSERT INTO world_event(event_id,subject_id,actor_id,kind,world_minute,payload) VALUES(gen_random_uuid(),$1,$2,'social',$3,'{\"action\":\"greet\"}'::jsonb) RETURNING event_id",[first,second,minute]);
        const eventId=events[0].event_id;
        await db.query("INSERT INTO world_social_memory(npc_id,event_id,subject_id,world_minute,source) VALUES($1,$3,$2,$4,'direct'),($2,$3,$1,$4,'direct')",[first,second,eventId,minute]);
        await db.query("INSERT INTO world_relation(from_id,to_id,predicate) VALUES($1,$2,'knows'),($2,$1,'knows') ON CONFLICT(from_id,predicate,to_id) DO NOTHING",[first,second]);
        await db.query(`INSERT INTO world_social_reputation(npc_id,subject_id,score) VALUES($1,$2,1),($2,$1,1)
          ON CONFLICT(npc_id,subject_id) DO UPDATE SET score=LEAST(100,world_social_reputation.score+1)`,[first,second]);
        // Each participant may pass one direct, recent non-greeting memory.
        // Preserve the original event and subject; hearsay never changes score or retransmits.
        for(const [speaker,listener] of [[first,second],[second,first]]){
          const result=await db.query(`INSERT INTO world_social_memory(npc_id,event_id,subject_id,world_minute,source)
            SELECT $2,m.event_id,m.subject_id,m.world_minute,'heard'
            FROM world_social_memory m JOIN world_event e ON e.event_id=m.event_id
            WHERE m.npc_id=$1 AND m.source='direct' AND m.subject_id<>$2
              AND m.world_minute BETWEEN GREATEST(0,$3::bigint-1440) AND $3::bigint
              AND e.kind='social' AND e.payload->>'action' IN ('help','trade','insult','attack')
              AND NOT EXISTS(SELECT 1 FROM world_social_memory old WHERE old.npc_id=$2 AND old.event_id=m.event_id)
            ORDER BY m.world_minute DESC,m.event_id DESC LIMIT 1 ON CONFLICT(npc_id,event_id) DO NOTHING`,[speaker,listener,minute]);
          shared+=result.rowCount;
        }
        for(const id of [first,second])await db.query(
          'DELETE FROM world_social_memory WHERE npc_id=$1 AND event_id IN (SELECT event_id FROM world_social_memory WHERE npc_id=$1 ORDER BY world_minute DESC,event_id DESC OFFSET 64)',[id]);
        used.add(first);used.add(second);completed++;
      }
      await db.query('COMMIT');
      return {shard,visited:rows.length,completed,shared};
    }catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}
    finally{db.release();}
  }};
}
export function withNPCInteractions(simulation,interaction){
  return {async tickShard(shard,minute){
    const motion=await simulation.tickShard(shard,minute);
    const social=await interaction.tickShard(shard,minute);
    return {motion,social};
  }};
}
