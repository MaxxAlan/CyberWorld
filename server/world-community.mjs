import {parsePopulationAddress} from './world-population.mjs';
export const DISTRICTS=Object.freeze(['market','fields','workshops','residences','watchpost','commons']);
const jobs={market:['merchant','cook'],fields:['farmer','herbalist'],workshops:['smith','carpenter','weaver'],residences:[],watchpost:['guard'],commons:['scribe']};
export const DISTRICT_CAPACITY=40;
export const MAX_MOVES=4;
const validDay=d=>Number.isSafeInteger(d)&&d>=0;
const minor=r=>r.born===true&&r.age_hours<18*8760;
export function communitySnapshot(rows){
 if(!Array.isArray(rows)||rows.length>200)throw new RangeError('invalid community batch');
 const seen=new Set(),groups=Object.fromEntries(DISTRICTS.map(d=>[d,{district:d,residents:0,food:0,goods:0,material:0,workers:0,hungry:0,children:0}]));
 for(const r of rows){
  if(!parsePopulationAddress(r.npc_id)||seen.has(r.npc_id)||!DISTRICTS.includes(r.district)||
    !['food','goods','material'].every(k=>Number.isInteger(r[k])&&r[k]>=0&&r[k]<=1000)||
    !Number.isInteger(r.hunger)||r.hunger<0||r.hunger>100||
    !Number.isInteger(r.age_hours)||r.age_hours<0||r.age_hours>1051200)throw new TypeError('invalid community resident');
  seen.add(r.npc_id);const g=groups[r.district];g.residents++;g.food+=r.food;g.goods+=r.goods;g.material+=r.material;
  if(minor(r))g.children++;else if(jobs[r.district].includes(r.occupation))g.workers++;
  if(r.hunger>=60)g.hungry++;
 }
 return groups;
}
const utility=(r,g)=>Math.floor(g.food/Math.max(1,g.residents))*2+ (jobs[g.district].includes(r.occupation)?12:0)-g.residents;
export function planDistrictMoves(input,day){
 if(!validDay(day))throw new RangeError('invalid day');
 communitySnapshot(input);
 const rows=input.map(r=>({...r})),initial=communitySnapshot(rows),groups=communitySnapshot(rows),moves=[];
 const ordered=rows.filter(r=>!minor(r)&&r.health>=50&&r.family_bound!==true&&
  (r.last_move_day==null||validDay(Number(r.last_move_day))&&day-Number(r.last_move_day)>=30))
  .sort((a,b)=>b.hunger-a.hunger||a.npc_id.localeCompare(b.npc_id));
 for(const r of ordered){
  if(moves.length>=MAX_MOVES)break;
  const old=groups[r.district];
  const choices=DISTRICTS.filter(d=>d!==r.district&&groups[d].residents<DISTRICT_CAPACITY)
   .sort((a,b)=>utility(r,groups[b])-utility(r,groups[a])||a.localeCompare(b));
  const dest=groups[choices[0]];
  if(!dest||utility(r,dest)-utility(r,old)<8)continue;
  moves.push({npc_id:r.npc_id,from:r.district,to:dest.district});
  r.district=dest.district;
  Object.assign(groups,communitySnapshot(rows));
 }
 const after=communitySnapshot(rows);
 for(const k of ['residents','food','goods','material','children']){
  const sum=g=>Object.values(g).reduce((n,r)=>n+r[k],0);
  if(sum(initial)!==sum(after))throw Error('COMMUNITY_CONSERVATION');
 }
 return {moves,before:initial,after};
}
// Read-only regional recommendation: residence is still bound to identity shard
// in existing simulation. Do not execute cross-shard relocation here.
export function rankRegionalDestinations(origin,candidates){
 if(!Number.isInteger(origin?.shard)||origin.shard<1||origin.shard>=120000||!Array.isArray(candidates)||candidates.length>64)throw new RangeError('invalid regional snapshot');
 return candidates.filter(c=>Number.isInteger(c.shard)&&c.shard>=1&&c.shard<120000&&c.shard!==origin.shard&&Number.isInteger(c.living)&&c.living>=0&&c.living<200&&Number.isFinite(c.foodPerResident)&&c.foodPerResident>=0)
  .map(c=>({shard:c.shard,vacancies:200-c.living,score:Math.floor(c.foodPerResident*4)+(200-c.living)}))
  .sort((a,b)=>b.score-a.score||a.shard-b.shard);
}
export function createCommunityEngine(pool){
 if(typeof pool?.connect!=='function')throw new TypeError('pool required');
 return {async tickShard(shard,minute){
  if(!Number.isInteger(shard)||shard<1||shard>=120000||!Number.isSafeInteger(minute)||minute<0)throw new RangeError('invalid tick');
  const day=Math.floor(minute/1440),db=await pool.connect();
  try{
   await db.query('BEGIN');
   await db.query('SELECT pg_advisory_xact_lock($1::integer,$2::integer)',[1616,shard]);
   const tick=await db.query("INSERT INTO world_community_day(shard,world_day,report) SELECT $1,$2,'{}'::jsonb WHERE NOT EXISTS(SELECT 1 FROM world_community_day WHERE shard=$1 AND world_day>=$2) ON CONFLICT DO NOTHING",[shard,day]);
   if(!tick.rowCount){await db.query('COMMIT');return {shard,day,moved:0,status:'unchanged'};}
   const {rows}=await db.query(`SELECT e.entity_id AS npc_id,e.profile->>'district' AS district,e.profile->>'occupation' AS occupation,
    a.food,a.goods,a.material,a.hunger,a.health,a.age_hours,(e.profile ? 'bornHour') AS born,
    (EXISTS(SELECT 1 FROM world_family_member m WHERE m.npc_id=e.entity_id) OR EXISTS(SELECT 1 FROM world_relation r WHERE r.from_id=e.entity_id AND r.predicate IN ('parent-of','child-of'))) AS family_bound,
    (SELECT max(m.world_day) FROM world_residence_move m WHERE m.npc_id=e.entity_id) AS last_move_day
    FROM world_entity e JOIN world_npc_economy a ON a.npc_id=e.entity_id
    WHERE e.kind='npc' AND e.shard=$1 AND e.profile->>'generator'='cw-generated-v1' AND COALESCE(e.profile->>'lifeStatus','alive')<>'dead'
    ORDER BY e.npc_ordinal LIMIT 200`,[shard]);
   const report=planDistrictMoves(rows,day);
   for(const move of report.moves){
    const changed=await db.query("UPDATE world_entity SET profile=jsonb_set(profile,'{district}',to_jsonb($3::text)),revision=revision+1 WHERE entity_id=$1 AND profile->>'district'=$2 AND COALESCE(profile->>'lifeStatus','alive')<>'dead'",[move.npc_id,move.from,move.to]);
    if(changed.rowCount!==1)throw Error('RESIDENCE_WRITE_CONFLICT');
    await db.query('INSERT INTO world_residence_move(npc_id,world_day,from_district,to_district) VALUES($1,$2,$3,$4)',[move.npc_id,day,move.from,move.to]);
   }
   await db.query('UPDATE world_community_day SET report=$3::jsonb WHERE shard=$1 AND world_day=$2',[shard,day,JSON.stringify(report)]);
   await db.query('COMMIT');return {shard,day,moved:report.moves.length,status:'complete'};
  }catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}finally{db.release();}
 }};
}
export function withCommunity(simulation,community){return {async tickShard(shard,minute){
 const world=await simulation.tickShard(shard,minute);const settlement=await community.tickShard(shard,minute);return {world,settlement};
}};}
