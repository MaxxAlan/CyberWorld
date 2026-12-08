import {parsePopulationAddress} from './world-population.mjs';
import {environmentEffects} from './world-environment.mjs';
const int=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
const adult=r=>r.born!==true||r.age_hours>=157680;
export function planDisasterResponse(input,state,{food,treasury},hour){
 if(!Array.isArray(input)||input.length>200||!Number.isSafeInteger(hour)||hour<0||!int(food,0,1000000000)||!int(treasury,0,1000000000))throw new RangeError('invalid relief snapshot');
 environmentEffects(state);
 const seen=new Set();
 const rows=input.map(r=>{
  if(!parsePopulationAddress(r.npc_id)||seen.has(r.npc_id)||!int(r.food,0,1000)||!int(r.coin,0,1000000)||!int(r.hunger,0,100)||!int(r.health,0,100)||!int(r.age_hours,0,1051200))throw new TypeError('invalid relief resident');
  seen.add(r.npc_id);return {...r};
 }).sort((a,b)=>a.npc_id.localeCompare(b.npc_id));
 const before={food,treasury};
 const emergency=state.event!=='none'||state.weather==='storm';
 const target=rows.length*(emergency?4:2);
 const purchases=[],relief=[];
 // Keep reserves during normal times, release them during emergencies.
 // Every purchased food unit is debited from the supplier's actual stock.
 if(hour%24===0&&food<target){
  for(const r of rows.filter(r=>adult(r)&&r.health>=60&&r.hunger<40)){
   if(purchases.length>=16||treasury<2||food>=target)break;
   if(r.food<=8||r.coin>999998)continue;
   r.food--;r.coin+=2;treasury-=2;food++;
   purchases.push({npc_id:r.npc_id,food:1,coin:2});
  }
 }
 const hungry=rows.filter(r=>r.food<2&&r.hunger>=(emergency?40:80))
  .sort((a,b)=>b.hunger-a.hunger||Number(adult(a))-Number(adult(b))||a.npc_id.localeCompare(b.npc_id));
 for(const r of hungry){
  if(relief.length>= (emergency?16:4)||food===0)break;
  // Healthy periods retain a buffer, except severe hunger.
  if(!emergency&&food<=Math.floor(target/2)&&r.hunger<90)continue;
  r.food++;food--;relief.push({npc_id:r.npc_id,food:1});
 }
 const sum=(rs,key)=>rs.reduce((n,r)=>n+r[key],0);
 if(sum(input,'food')+before.food!==sum(rows,'food')+food||sum(input,'coin')+before.treasury!==sum(rows,'coin')+treasury)throw Error('DISASTER_CONSERVATION');
 const original=new Map(input.map(r=>[r.npc_id,r]));
 return {emergency,target,before,after:{food,treasury},purchases,relief,changes:rows.filter(r=>r.food!==original.get(r.npc_id).food||r.coin!==original.get(r.npc_id).coin).map(r=>({npc_id:r.npc_id,before_food:original.get(r.npc_id).food,before_coin:original.get(r.npc_id).coin,food:r.food,coin:r.coin}))};
}
export function createDisasterEngine(pool){
 if(typeof pool?.connect!=='function')throw new TypeError('pool required');
 return {async tickShard(shard,minute){
  if(!int(shard,1,119999)||!Number.isSafeInteger(minute)||minute<0)throw new RangeError('invalid relief tick');
  const hour=Math.floor(minute/60),day=Math.floor(hour/24),db=await pool.connect();
  try{
   await db.query('BEGIN');
   await db.query('SELECT pg_advisory_xact_lock($1::integer,$2::integer)',[1616,shard]);
   const {rows:[c]}=await db.query('SELECT treasury FROM world_council WHERE shard=$1 FOR UPDATE',[shard]);
   const {rows:[state]}=await db.query('SELECT season,weather,event FROM world_environment_day WHERE shard=$1 AND world_day=$2',[shard,day]);
   if(!c||!state){await db.query('COMMIT');return {shard,status:'not-ready'};}
   const tick=await db.query("INSERT INTO world_disaster_hour(shard,world_hour,report) SELECT $1,$2,'{}'::jsonb WHERE NOT EXISTS(SELECT 1 FROM world_disaster_hour WHERE shard=$1 AND world_hour>=$2) ON CONFLICT DO NOTHING",[shard,hour]);
   if(!tick.rowCount){await db.query('COMMIT');return {shard,status:'unchanged'};}
   await db.query('INSERT INTO world_food_warehouse(shard) VALUES($1) ON CONFLICT DO NOTHING',[shard]);
   const {rows:[w]}=await db.query('SELECT food FROM world_food_warehouse WHERE shard=$1 FOR UPDATE',[shard]);
   const {rows}=await db.query(`SELECT e.entity_id AS npc_id,a.coin,a.food,a.health,a.hunger,a.age_hours,(e.profile ? 'bornHour') AS born
    FROM world_entity e JOIN world_npc_economy a ON a.npc_id=e.entity_id
    WHERE e.shard=$1 AND e.kind='npc' AND e.profile->>'generator'='cw-generated-v1' AND COALESCE(e.profile->>'lifeStatus','alive')<>'dead'
    ORDER BY e.npc_ordinal LIMIT 200`,[shard]);
   const plan=planDisasterResponse(rows,state,{food:Number(w.food),treasury:c.treasury},hour);
   if(plan.changes.length){
    const changed=await db.query(`UPDATE world_npc_economy a SET food=c.food,coin=c.coin,revision=a.revision+1
     FROM jsonb_to_recordset($1::jsonb) AS c(npc_id text,before_food integer,before_coin integer,food integer,coin integer)
     WHERE a.npc_id=c.npc_id AND a.food=c.before_food AND a.coin=c.before_coin`,[JSON.stringify(plan.changes)]);
    if(changed.rowCount!==plan.changes.length)throw Error('DISASTER_BALANCE_CONFLICT');
   }
   if(plan.after.food!==plan.before.food){
    const changed=await db.query('UPDATE world_food_warehouse SET food=$2 WHERE shard=$1 AND food=$3',[shard,plan.after.food,plan.before.food]);
    if(changed.rowCount!==1)throw Error('DISASTER_WAREHOUSE_CONFLICT');
   }
   if(plan.after.treasury!==plan.before.treasury){
    const changed=await db.query('UPDATE world_council SET treasury=$2,revision=revision+1 WHERE shard=$1 AND treasury=$3',[shard,plan.after.treasury,plan.before.treasury]);
    if(changed.rowCount!==1)throw Error('DISASTER_TREASURY_CONFLICT');
   }
   await db.query('UPDATE world_disaster_hour SET report=$3::jsonb WHERE shard=$1 AND world_hour=$2',[shard,hour,JSON.stringify(plan)]);
   await db.query('COMMIT');return {shard,status:'complete',emergency:plan.emergency,purchased:plan.purchases.length,relieved:plan.relief.length};
  }catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}finally{db.release();}
 }};
}
export function withDisasterResponse(simulation,response){return {async tickShard(shard,minute){
 const world=await simulation.tickShard(shard,minute);const relief=await response.tickShard(shard,minute);return {world,relief};
}};}
