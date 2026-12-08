import {parsePopulationAddress} from './world-population.mjs';
export const MAX_CASES=8;
const adult=r=>r.born!==true||r.age_hours>=18*8760;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function planJustice(input,events,stewardId,minute){
 if(!Array.isArray(input)||input.length>200||!Array.isArray(events)||events.length>MAX_CASES||
  !Number.isSafeInteger(minute)||minute<0)throw new RangeError('invalid justice snapshot');
 const residents=new Map();
 for(const r of input){
  if(!parsePopulationAddress(r.npc_id)||residents.has(r.npc_id)||!Number.isInteger(r.coin)||r.coin<0||r.coin>1000000||
   !Number.isInteger(r.health)||r.health<0||r.health>100||!Number.isInteger(r.age_hours)||r.age_hours<0||r.age_hours>1051200)throw new TypeError('invalid resident');
  residents.set(r.npc_id,{...r});
 }
 const steward=residents.get(stewardId),guards=[...residents.values()].filter(r=>adult(r)&&r.health>=60&&r.occupation==='guard').sort((a,b)=>a.npc_id.localeCompare(b.npc_id));
 const cases=[],seen=new Set();
 for(const e of [...events].sort((a,b)=>Number(a.world_minute)-Number(b.world_minute)||a.event_id.localeCompare(b.event_id))){
  if(!uuid.test(e.event_id)||seen.has(e.event_id)||!parsePopulationAddress(e.victim_id)||!parsePopulationAddress(e.offender_id)||
   e.victim_id===e.offender_id||!Number.isSafeInteger(Number(e.world_minute))||Number(e.world_minute)<0||Number(e.world_minute)>minute||
   typeof e.direct!=='boolean')throw new TypeError('invalid case evidence');
  seen.add(e.event_id);
  const victim=residents.get(e.victim_id),offender=residents.get(e.offender_id);
  // Require an independent guard and steward. Lack of officials defers,
  // rather than dismisses or penalizes the accused.
  const guard=guards.find(g=>g.npc_id!==e.victim_id&&g.npc_id!==e.offender_id&&g.npc_id!==stewardId);
  if(!steward||!adult(steward)||steward.health<60||stewardId===e.victim_id||stewardId===e.offender_id||!guard)continue;
  let reason=!e.direct?'no-direct-evidence':!victim?'victim-unavailable':!offender?'offender-unavailable':!adult(offender)?'minor-offender':'verified-attack';
  let compensation=0;
  if(reason==='verified-attack'){
   compensation=Math.min(10,Math.max(0,offender.coin-5),1000000-victim.coin);
   offender.coin-=compensation;victim.coin+=compensation;
  }
  cases.push({event_id:e.event_id,victim_id:e.victim_id,offender_id:e.offender_id,guard_id:guard.npc_id,steward_id:stewardId,
   verdict:reason==='verified-attack'?'liable':'dismissed',reason,compensation});
 }
 const changes=input.filter(r=>residents.get(r.npc_id).coin!==r.coin).map(r=>({npc_id:r.npc_id,before:r.coin,coin:residents.get(r.npc_id).coin})).sort((a,b)=>a.npc_id.localeCompare(b.npc_id));
 if(input.reduce((s,r)=>s+r.coin,0)!==[...residents.values()].reduce((s,r)=>s+r.coin,0))throw Error('JUSTICE_CONSERVATION');
 return {cases,changes};
}
export function createJusticeEngine(pool){
 if(typeof pool?.connect!=='function')throw new TypeError('pool required');
 return {async tickShard(shard,minute){
  if(!Number.isInteger(shard)||shard<1||shard>=120000||!Number.isSafeInteger(minute)||minute<0)throw new RangeError('invalid tick');
  const db=await pool.connect();
  try{
   await db.query('BEGIN');
   await db.query('SELECT pg_advisory_xact_lock($1::integer,$2::integer)',[1616,shard]);
   const {rows:[c]}=await db.query('SELECT steward_id FROM world_council WHERE shard=$1',[shard]);
   if(!c?.steward_id){await db.query('COMMIT');return {shard,decided:0,status:'no-steward'};}
   const {rows}=await db.query(`SELECT e.entity_id AS npc_id,e.profile->>'occupation' AS occupation,
    (e.profile ? 'bornHour') AS born,a.age_hours,a.health,a.coin FROM world_entity e JOIN world_npc_economy a ON a.npc_id=e.entity_id
    WHERE e.kind='npc' AND e.shard=$1 AND e.profile->>'generator'='cw-generated-v1' AND COALESCE(e.profile->>'lifeStatus','alive')<>'dead'
    ORDER BY e.npc_ordinal LIMIT 200`,[shard]);
   const {rows:events}=await db.query(`SELECT w.event_id,w.subject_id AS victim_id,w.actor_id AS offender_id,w.world_minute,
    EXISTS(SELECT 1 FROM world_social_memory m WHERE m.event_id=w.event_id AND m.npc_id=w.subject_id
     AND m.subject_id=w.actor_id AND m.source='direct') AS direct
    FROM world_event w JOIN world_entity v ON v.entity_id=w.subject_id JOIN world_entity o ON o.entity_id=w.actor_id
    WHERE v.kind='npc' AND o.kind='npc' AND v.shard=$1 AND o.shard=$1 AND v.entity_id<>o.entity_id
     AND w.kind='social' AND w.payload->>'action'='attack' AND w.world_minute<=$2
     AND NOT EXISTS(SELECT 1 FROM world_justice_case j WHERE j.event_id=w.event_id)
     AND w.subject_id<>$3 AND w.actor_id<>$3
     AND EXISTS(SELECT 1 FROM world_entity g JOIN world_npc_economy a ON a.npc_id=g.entity_id
       WHERE g.shard=$1 AND g.kind='npc' AND g.profile->>'occupation'='guard' AND COALESCE(g.profile->>'lifeStatus','alive')<>'dead'
       AND (NOT (g.profile ? 'bornHour') OR a.age_hours>=157680) AND a.health>=60 AND g.entity_id NOT IN(w.subject_id,w.actor_id,$3))
    ORDER BY w.world_minute,w.event_id LIMIT 8`,[shard,minute,c.steward_id]);
   const plan=planJustice(rows,events,c.steward_id,minute);
   if(plan.changes.length){
    const changed=await db.query(`UPDATE world_npc_economy a SET coin=c.coin,revision=a.revision+1
      FROM jsonb_to_recordset($1::jsonb) AS c(npc_id text,before integer,coin integer)
      WHERE a.npc_id=c.npc_id AND a.coin=c.before`,[JSON.stringify(plan.changes)]);
    if(changed.rowCount!==plan.changes.length)throw Error('JUSTICE_BALANCE_CONFLICT');
   }
   for(const j of plan.cases){
    const inserted=await db.query(`INSERT INTO world_justice_case(event_id,shard,victim_id,offender_id,guard_id,steward_id,decided_minute,verdict,reason,compensation)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING`,[j.event_id,shard,j.victim_id,j.offender_id,j.guard_id,j.steward_id,minute,j.verdict,j.reason,j.compensation]);
    if(inserted.rowCount!==1)throw Error('JUSTICE_CASE_CONFLICT');
   }
   await db.query('COMMIT');return {shard,decided:plan.cases.length,compensation:plan.cases.reduce((s,j)=>s+j.compensation,0),status:'complete'};
  }catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}finally{db.release();}
 }};
}
export function withJustice(simulation,justice){return {async tickShard(shard,minute){
 const world=await simulation.tickShard(shard,minute);const justiceResult=await justice.tickShard(shard,minute);return {world,justice:justiceResult};
}};}
