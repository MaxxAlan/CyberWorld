const safeMinute=m=>Number.isSafeInteger(m)&&m>=0;
const routine=()=>({intent:'routine',reason:'schedule',target_id:null});
export function decideNPC({npcId,occupation,action,minute,memories}){
  if(!safeMinute(minute)||!Array.isArray(memories)||memories.length>8)throw new TypeError('invalid decision context');
  const ranked=[];
  for(const memory of memories){
    const age=minute-Number(memory.world_minute),score=memory.score;
    if(!safeMinute(age)||age>1440||typeof memory.subject_id!=='string'||memory.subject_id===npcId||
      !Number.isInteger(score)||score< -100||score>100)continue;
    const target_id=memory.subject_id;
    if(memory.source==='direct'&&memory.action==='attack'&&age<=120&&score<=-10)
      ranked.push({priority:100,age,target_id,intent:occupation==='guard'?'alert-guard':'avoid',reason:'direct-threat'});
    else if(memory.source==='heard'&&memory.action==='attack'&&age<=60&&occupation==='guard')
      ranked.push({priority:70,age,target_id,intent:'investigate',reason:'heard-threat'});
    else if(action!=='rest'&&action!=='meal'&&action!=='prepare'&&memory.source==='direct'&&score>=40)
      ranked.push({priority:50,age,target_id,intent:'offer-help',reason:'direct-trust'});
    else if(action==='social'&&memory.knows===true&&score>=0&&memory.source==='direct')
      ranked.push({priority:20,age,target_id,intent:'socialize',reason:'acquaintance'});
  }
  ranked.sort((a,b)=>b.priority-a.priority||a.age-b.age||a.target_id.localeCompare(b.target_id));
  if(!ranked.length)return routine();
  const {intent,reason,target_id}=ranked[0];
  return {intent,reason,target_id};
}
// Called after a successful schedule tick. Separate transaction and intent
// table ensure the scheduled action remains intact. Only same-minute states
// are considered, and a delayed writer cannot overwrite newer intents.
export function createNPCDecisionEngine(pool){
  if(typeof pool?.connect!=='function')throw new TypeError('database pool required');
  return {
    async tickShard(shard,minute){
      if(!Number.isInteger(shard)||shard<1||shard>=120000||!safeMinute(minute))throw new RangeError('invalid tick');
      const db=await pool.connect();
      try{
        await db.query('BEGIN');
        const {rows}=await db.query(
          `SELECT e.entity_id,e.profile->>'occupation' AS occupation,s.action,
          COALESCE(m.memories,'[]'::jsonb) AS memories
          FROM world_entity e JOIN world_npc_state s ON s.entity_id=e.entity_id
          LEFT JOIN LATERAL (
            SELECT jsonb_agg(to_jsonb(x) ORDER BY x.world_minute DESC,x.event_id DESC) AS memories
            FROM (
              SELECT sm.subject_id,sm.world_minute,sm.event_id,sm.source,ev.payload->>'action' AS action,
                COALESCE(rep.score,0) AS score,
                EXISTS(SELECT 1 FROM world_relation r WHERE r.from_id=e.entity_id AND r.to_id=sm.subject_id AND r.predicate='knows') AS knows
              FROM world_social_memory sm JOIN world_event ev ON ev.event_id=sm.event_id
              LEFT JOIN world_social_reputation rep ON rep.npc_id=e.entity_id AND rep.subject_id=sm.subject_id
              WHERE sm.npc_id=e.entity_id AND sm.world_minute BETWEEN GREATEST(0,$2::bigint-1440) AND $2::bigint
              ORDER BY sm.world_minute DESC,sm.event_id DESC LIMIT 8
            ) x
          ) m ON true
          WHERE e.kind='npc' AND e.shard=$1 AND e.profile->>'generator'='cw-generated-v1' AND COALESCE(e.profile->>'lifeStatus','alive')<>'dead'
            AND s.world_minute=$2 ORDER BY e.npc_ordinal LIMIT 200`,[shard,minute]);
        const intents=rows.map(row=>({npc_id:row.entity_id,world_minute:minute,...decideNPC({
          npcId:row.entity_id,occupation:row.occupation,action:row.action,minute,memories:row.memories})}));
        let updated=0;
        if(intents.length){
          const result=await db.query(
            `INSERT INTO world_npc_intent(npc_id,target_id,world_minute,intent,reason)
            SELECT npc_id,target_id,world_minute,intent,reason FROM jsonb_to_recordset($1::jsonb)
            AS r(npc_id text,target_id text,world_minute bigint,intent text,reason text)
            ON CONFLICT(npc_id) DO UPDATE SET target_id=EXCLUDED.target_id,world_minute=EXCLUDED.world_minute,
            intent=EXCLUDED.intent,reason=EXCLUDED.reason WHERE world_npc_intent.world_minute<EXCLUDED.world_minute`,[JSON.stringify(intents)]);
          updated=result.rowCount;
        }
        await db.query('COMMIT');
        return {shard,visited:rows.length,updated};
      }catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}
      finally{db.release();}
    }
  };
}
export function withNPCDecisions(simulation,decisions){
  return {async tickShard(shard,minute){
    const schedule=await simulation.tickShard(shard,minute);
    const intent=await decisions.tickShard(shard,minute);
    return {schedule,intent};
  }};
}
