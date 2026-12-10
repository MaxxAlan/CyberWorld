import {TECHNOLOGIES} from './world-research.mjs';
import {diplomaticPairs} from './world-diplomacy.mjs';
import {activeTradeRoutes} from './world-trade-network.mjs';
const validShard=s=>Number.isInteger(s)&&s>=1&&s<120000;
const int=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max;
export const KNOWLEDGE_FEE=8;
export const KNOWLEDGE_POINTS=20;
// A paid, nonexclusive copy of knowledge. The recipient needs a literate
// adult scribe; this is institutional licensing, not an additional work shift.
export function planKnowledgeExchange(first,second,trust,hour){
 if(!validShard(first?.shard)||!validShard(second?.shard)||first.shard>=second.shard||!Number.isInteger(trust)||trust<-100||trust>100||!Number.isSafeInteger(hour)||hour<0)throw new RangeError('invalid exchange');
 const sides=[first,second].map(s=>{
  if(!int(s.treasury,1000000000)||typeof s.ready!=='boolean'||!Array.isArray(s.technologies)||s.technologies.length>3)throw new TypeError('invalid institution');
  const known=new Map();
  for(const row of s.technologies){
   const spec=TECHNOLOGIES.find(t=>t.id===row.technology),unlock=row.unlocked_hour==null?null:Number(row.unlocked_hour);
   if(!spec||known.has(row.technology)||!int(row.progress,spec.cost)||(unlock!==null)!==(row.progress===spec.cost)||
     (unlock!==null&&(!Number.isSafeInteger(unlock)||unlock<0||unlock>hour)))throw new TypeError('invalid technology');
   known.set(row.technology,{technology:row.technology,progress:row.progress,unlocked_hour:unlock});
  }
  for(const t of TECHNOLOGIES)if(known.has(t.id)&&t.requires){
   const prereq=known.get(t.requires);
   if(!prereq||prereq.unlocked_hour===null||prereq.unlocked_hour>=hour)throw Error('EXCHANGE_PREREQUISITE');
  }
  return {...s,known};
 });
 const transfers=[];
 if(trust>=10&&sides.every(s=>s.ready)){
  for(const [buyer,seller] of [[sides[0],sides[1]],[sides[1],sides[0]]]){
   if(buyer.treasury<KNOWLEDGE_FEE||seller.treasury>1000000000-KNOWLEDGE_FEE)continue;
   const available=(s,id)=>s.known.has(id)&&s.known.get(id).unlocked_hour!==null&&s.known.get(id).unlocked_hour<hour;
   const target=TECHNOLOGIES.find(t=>available(seller,t.id)&&buyer.known.get(t.id)?.unlocked_hour==null&&(!t.requires||available(buyer,t.requires)));
   if(!target)continue;
   const before=buyer.known.get(target.id)?.progress??0;
   const points=Math.min(KNOWLEDGE_POINTS,target.cost-before);
   if(points<=0)continue;
   const progress=before+points,unlocked_hour=progress===target.cost?hour:null;
   buyer.treasury-=KNOWLEDGE_FEE;seller.treasury+=KNOWLEDGE_FEE;
   buyer.known.set(target.id,{technology:target.id,progress,unlocked_hour});
   transfers.push({source:seller.shard,destination:buyer.shard,technology:target.id,before,progress,points,unlocked_hour,fee:KNOWLEDGE_FEE});
  }
 }
 if(sides.reduce((n,s)=>n+s.treasury,0)!==first.treasury+second.treasury)throw Error('KNOWLEDGE_CURRENCY_CONSERVATION');
 return {transfers,treasuries:sides.map((s,i)=>({shard:s.shard,before:[first,second][i].treasury,treasury:s.treasury}))};
}
export function createKnowledgeExchange(pool){
 if(typeof pool?.connect!=='function')throw new TypeError('pool required');
 return {async tickPair(first,second,minute){
  if(!validShard(first)||!validShard(second)||first>=second||!Number.isSafeInteger(minute)||minute<0)throw new RangeError('invalid exchange tick');
  const hour=Math.floor(minute/60),day=Math.floor(hour/24),db=await pool.connect();
  try{
   await db.query('BEGIN');
   for(const shard of [first,second])await db.query('SELECT pg_advisory_xact_lock($1::integer,$2::integer)',[1616,shard]);
   const {rows:[relation]}=await db.query('SELECT trust FROM world_diplomatic_relation WHERE first_shard=$1 AND second_shard=$2',[first,second]);
   if(!relation||relation.trust<10){await db.query('COMMIT');return {status:'no-pact',transfers:0};}
   const {rows:councils}=await db.query(`SELECT c.shard,c.treasury,
     EXISTS(SELECT 1 FROM world_entity e JOIN world_npc_economy a ON a.npc_id=e.entity_id
       JOIN world_npc_skill k ON k.npc_id=e.entity_id WHERE e.shard=c.shard AND e.kind='npc'
       AND e.profile->>'occupation'='scribe' AND k.profession='scribe' AND k.literacy>=60 AND k.experience>=100
       AND COALESCE(e.profile->>'lifeStatus','alive')<>'dead' AND (NOT(e.profile ? 'bornHour') OR a.age_hours>=157680)
       AND a.health>=60 AND a.illness<40 AND a.hunger<60) AS ready
     FROM world_council c JOIN world_economy_tick t ON t.shard=c.shard AND t.last_hour=$2
     WHERE c.shard=ANY($1::integer[]) ORDER BY c.shard FOR UPDATE OF c`,[[first,second],hour]);
   if(councils.length!==2){await db.query('COMMIT');return {status:'not-ready',transfers:0};}
   const tick=await db.query("INSERT INTO world_knowledge_exchange_day(first_shard,second_shard,world_day,world_hour,report) SELECT $1,$2,$3,$4,'{}'::jsonb WHERE NOT EXISTS(SELECT 1 FROM world_knowledge_exchange_day WHERE first_shard=$1 AND second_shard=$2 AND world_day>=$3) ON CONFLICT DO NOTHING",[first,second,day,hour]);
   if(!tick.rowCount){await db.query('COMMIT');return {status:'unchanged',transfers:0};}
   const sides=[];
   for(const c of councils){
    const {rows:technologies}=await db.query('SELECT technology,progress,unlocked_hour FROM world_shard_technology WHERE shard=$1 ORDER BY technology',[c.shard]);
    sides.push({...c,technologies});
   }
   const plan=planKnowledgeExchange(sides[0],sides[1],relation.trust,hour);
   for(const t of plan.transfers){
    const result=await db.query(`INSERT INTO world_shard_technology(shard,technology,progress,unlocked_hour,last_hour) VALUES($1,$2,$3,$4,$5)
     ON CONFLICT(shard,technology) DO UPDATE SET progress=EXCLUDED.progress,unlocked_hour=EXCLUDED.unlocked_hour,last_hour=EXCLUDED.last_hour
     WHERE world_shard_technology.last_hour<=EXCLUDED.last_hour AND world_shard_technology.unlocked_hour IS NULL AND world_shard_technology.progress=$6`,[t.destination,t.technology,t.progress,t.unlocked_hour,hour,t.before]);
    if(result.rowCount!==1)throw Error('KNOWLEDGE_PROGRESS_CONFLICT');
   }
   for(const t of plan.treasuries)if(t.before!==t.treasury){
    const result=await db.query('UPDATE world_council SET treasury=$2,revision=revision+1 WHERE shard=$1 AND treasury=$3',[t.shard,t.treasury,t.before]);
    if(result.rowCount!==1)throw Error('KNOWLEDGE_TREASURY_CONFLICT');
   }
   await db.query('UPDATE world_knowledge_exchange_day SET report=$4::jsonb WHERE first_shard=$1 AND second_shard=$2 AND world_day=$3',[first,second,day,JSON.stringify(plan)]);
   await db.query('COMMIT');return {status:'complete',transfers:plan.transfers.length};
  }catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}finally{db.release();}
 }};
}
export async function settleKnowledgeExchange(engine,shards,minute,routes=null){
 const pairs=routes===null?diplomaticPairs(shards):activeTradeRoutes(routes,shards).map(r=>[r.first,r.second]);
 const result=[];
 for(const [first,second] of pairs)result.push(await engine.tickPair(first,second,minute));
 return result;
}
