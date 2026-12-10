import {parsePopulationAddress} from './world-population.mjs';
const MAX_TREASURY=1000000000;
const adult=r=>r.born!==true||r.age_hours>=18*8760;
const eligible=r=>adult(r)&&r.health>=60;
export function civicPolicy(population){
 if(!Number.isInteger(population)||population<0||population>200)throw new RangeError('invalid population');
 return {taxReserve:20,taxPercent:5,taxCap:5,aidReserve:10,aidMax:4,aidRecipients:12,termDays:30};
}
// A deterministic appointment, not an election simulation. Trust counts
// only come from the living resident snapshot.
export function planGovernance(input,council,day){
 if(!Array.isArray(input)||input.length>200||!Number.isSafeInteger(day)||day<0||
  !Number.isInteger(council?.treasury)||council.treasury<0||council.treasury>MAX_TREASURY||
  !Number.isSafeInteger(council.elected_day)||council.elected_day<0||council.elected_day>day)throw new RangeError('invalid council snapshot');
 const seen=new Set();
 const rows=input.map(r=>{
  if(!parsePopulationAddress(r.npc_id)||seen.has(r.npc_id)||!Number.isInteger(r.coin)||r.coin<0||r.coin>1000000||
   !Number.isInteger(r.health)||r.health<0||r.health>100||!Number.isInteger(r.hunger)||r.hunger<0||r.hunger>100||
   !Number.isInteger(r.food)||r.food<0||r.food>1000||!Number.isInteger(r.age_hours)||r.age_hours<0||r.age_hours>1051200||
   !Number.isInteger(r.trust)||r.trust<0||r.trust>200)throw new TypeError('invalid resident');
  seen.add(r.npc_id);return {...r};
 }).sort((a,b)=>a.npc_id.localeCompare(b.npc_id));
 const policy=civicPolicy(rows.length),next={...council};
 const candidates=rows.filter(eligible).sort((a,b)=>b.trust-a.trust||b.health-a.health||a.npc_id.localeCompare(b.npc_id));
 if(!candidates.some(r=>r.npc_id===next.steward_id)||day-next.elected_day>=policy.termDays){
  next.steward_id=candidates[0]?.npc_id??null;next.elected_day=day;
 }
 const taxes=[],aid=[];
 if(next.steward_id){
  for(const r of rows){
   if(!eligible(r)||r.hunger>=60)continue;
   const n=Math.min(policy.taxCap,Math.floor(Math.max(0,r.coin-policy.taxReserve)*policy.taxPercent/100),MAX_TREASURY-next.treasury);
   if(n>0){r.coin-=n;next.treasury+=n;taxes.push({npc_id:r.npc_id,coin:n});}
  }
  const needy=rows.filter(r=>r.food<2&&r.coin<policy.aidReserve).sort((a,b)=>b.hunger-a.hunger||a.coin-b.coin||a.npc_id.localeCompare(b.npc_id));
  for(const r of needy.slice(0,policy.aidRecipients)){
   const n=Math.min(policy.aidMax,policy.aidReserve-r.coin,next.treasury);
   if(n>0){next.treasury-=n;r.coin+=n;aid.push({npc_id:r.npc_id,coin:n});}
  }
 }
 const total=(rs,c)=>rs.reduce((s,r)=>s+r.coin,0)+c.treasury;
 if(total(input,council)!==total(rows,next))throw Error('GOVERNANCE_COIN_CONSERVATION');
 const original=new Map(input.map(r=>[r.npc_id,r.coin]));
 return {council:next,changes:rows.filter(r=>r.coin!==original.get(r.npc_id)).map(r=>({npc_id:r.npc_id,before:original.get(r.npc_id),coin:r.coin})),taxes,aid,policy};
}
export function createGovernanceEngine(pool){
 if(typeof pool?.connect!=='function')throw new TypeError('pool required');
 return {async tickShard(shard,minute){
  if(!Number.isInteger(shard)||shard<1||shard>=120000||!Number.isSafeInteger(minute)||minute<0)throw new RangeError('invalid tick');
  const day=Math.floor(minute/1440),db=await pool.connect();
  try{
   await db.query('BEGIN');
   await db.query('SELECT pg_advisory_xact_lock($1::integer,$2::integer)',[1616,shard]);
   await db.query('INSERT INTO world_council(shard) VALUES($1) ON CONFLICT DO NOTHING',[shard]);
   const tick=await db.query("INSERT INTO world_council_day(shard,world_day,report) SELECT $1,$2,'{}'::jsonb WHERE NOT EXISTS(SELECT 1 FROM world_council_day WHERE shard=$1 AND world_day>=$2) ON CONFLICT DO NOTHING",[shard,day]);
   if(!tick.rowCount){await db.query('COMMIT');return {shard,day,status:'unchanged'};}
   const {rows:[c]}=await db.query('SELECT steward_id,treasury,elected_day FROM world_council WHERE shard=$1 FOR UPDATE',[shard]);
   const {rows}=await db.query(`SELECT e.entity_id AS npc_id,a.coin,a.food,a.health,a.hunger,a.age_hours,(e.profile ? 'bornHour') AS born,
    (SELECT count(*)::integer FROM world_social_reputation r JOIN world_entity v ON v.entity_id=r.npc_id
      WHERE r.subject_id=e.entity_id AND r.score>=40 AND v.kind='npc' AND v.shard=$1 AND COALESCE(v.profile->>'lifeStatus','alive')<>'dead' AND v.entity_id<>e.entity_id) AS trust
    FROM world_entity e JOIN world_npc_economy a ON a.npc_id=e.entity_id
    WHERE e.kind='npc' AND e.shard=$1 AND e.profile->>'generator'='cw-generated-v1' AND COALESCE(e.profile->>'lifeStatus','alive')<>'dead'
    ORDER BY e.npc_ordinal LIMIT 200`,[shard]);
   const report=planGovernance(rows,{...c,elected_day:Number(c.elected_day)},day);
   if(report.changes.length){
    const written=await db.query(`UPDATE world_npc_economy a SET coin=c.coin,revision=a.revision+1 FROM jsonb_to_recordset($1::jsonb) AS c(npc_id text,before integer,coin integer)
     WHERE a.npc_id=c.npc_id AND a.coin=c.before`,[JSON.stringify(report.changes)]);
    if(written.rowCount!==report.changes.length)throw Error('GOVERNANCE_WRITE_CONFLICT');
   }
   await db.query('UPDATE world_council SET steward_id=$2,treasury=$3,elected_day=$4,revision=revision+1 WHERE shard=$1',[shard,report.council.steward_id,report.council.treasury,report.council.elected_day]);
   await db.query('UPDATE world_council_day SET report=$3::jsonb WHERE shard=$1 AND world_day=$2',[shard,day,JSON.stringify(report)]);
   await db.query('COMMIT');return {shard,day,status:'complete',steward:report.council.steward_id,treasury:report.council.treasury,taxes:report.taxes.length,aid:report.aid.length};
  }catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}finally{db.release();}
 }};
}
export function withGovernance(simulation,governance){return {async tickShard(shard,minute){
 const world=await simulation.tickShard(shard,minute);const council=await governance.tickShard(shard,minute);return {world,council};
}};}
