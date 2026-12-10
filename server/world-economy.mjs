import {prepareResearch} from './world-research.mjs';
import {planEducation,persistEducation} from './world-education.mjs';
import {settleHealthcare} from './world-healthcare.mjs';
import {readEnvironment} from './world-environment.mjs';
import {prepareInfrastructure} from './world-infrastructure.mjs';
import {provisionChildren} from './world-generations.mjs';
import {parsePopulationAddress} from './world-population.mjs';
import {settleLife} from './world-life.mjs';
import {settleSurvival} from './world-survival.mjs';
import {stepDynamicEconomy} from './world-dynamic-economy.mjs';
const validMinute=m=>Number.isSafeInteger(m)&&m>=0;

const bounded=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max;
export const FOOD_PRICE=2;
export const GOODS_PRICE=3;
export const MAX_TRADES=32;
export function initialEconomy(){return {coin:20,food:4,goods:0,hunger:0};}
const sum=(rows,k)=>rows.reduce((n,r)=>n+r[k],0);
// One economic hour; no replay of missed hours. Initial endowment and
// occupational production are explicit sources; consumption is a sink.
export function stepEconomy(input){
  if(!Array.isArray(input)||input.length>200)throw new RangeError('invalid shard batch');
  const seen=new Set();
  const rows=input.map(row=>{
    if(!parsePopulationAddress(row.npc_id)||seen.has(row.npc_id)||
      !bounded(row.coin,1000000)||!bounded(row.food,1000)||!bounded(row.goods,1000)||!bounded(row.hunger,100))
      throw new TypeError('invalid economy row');
    seen.add(row.npc_id);return {...row};
  }).sort((a,b)=>a.npc_id.localeCompare(b.npc_id));
  const before={coin:sum(rows,'coin'),food:sum(rows,'food'),goods:sum(rows,'goods')};
  let producedFood=0,producedGoods=0,consumedFood=0;
  const trades=[];
  for(const row of rows){
    if(row.action==='work'){
      if(row.occupation==='farmer'||row.occupation==='cook'){
        const n=Math.min(3,1000-row.food);row.food+=n;producedFood+=n;
      }else if(['smith','carpenter','weaver','herbalist','scribe'].includes(row.occupation)){
        const n=Math.min(2,1000-row.goods);row.goods+=n;producedGoods+=n;
      }
    }
    row.hunger=Math.min(100,row.hunger+5);
    if(row.hunger>=15&&row.food>0){row.food--;row.hunger=Math.max(0,row.hunger-15);consumedFood++;}
  }
  // A fixed-price shard-wide abstract market, not proximity-based trading.
  // Every transfer preserves total coin and the traded item count.
  for(const buyer of rows){
    if(trades.length>=MAX_TRADES)break;
    const item=buyer.food<2?'food':buyer.occupation==='merchant'&&buyer.goods<2?'goods':null;
    if(!item)continue;
    const price=item==='food'?FOOD_PRICE:GOODS_PRICE;
    if(buyer.coin<price)continue;
    const seller=rows.find(s=>s.npc_id!==buyer.npc_id&&s[item]>(item==='food'?3:1)&&s.coin<=1000000-price);
    if(!seller)continue;
    seller[item]--;buyer[item]++;seller.coin+=price;buyer.coin-=price;
    trades.push({buyer:buyer.npc_id,seller:seller.npc_id,item,quantity:1,price});
  }
  const after={coin:sum(rows,'coin'),food:sum(rows,'food'),goods:sum(rows,'goods')};
  if(after.coin!==before.coin||after.food!==before.food+producedFood-consumedFood||
     after.goods!==before.goods+producedGoods)throw Error('ECONOMY_CONSERVATION');
  return {rows,trades,ledger:{before,after,producedFood,producedGoods,consumedFood}};
}
export function createNPCEconomy(pool,{dynamic=false,survival=false,life=false,multigen=false,infrastructure=false,environment=false,healthcare=false,education=false,research=false}={}){
  if(research&&!education)throw new TypeError('Research requires education');
  if(education&&!healthcare)throw new TypeError('Education requires healthcare');
  if(healthcare&&!environment)throw new TypeError('Healthcare requires environment');
  if(environment&&!infrastructure)throw new TypeError('Environment requires active infrastructure');
  if(infrastructure&&!multigen)throw new TypeError('Infrastructure requires multigeneration');
  if(multigen&&!life)throw new TypeError('Multigeneration requires life cycle');
  if(life&&!survival)throw new TypeError('Life cycle requires survival');
  if(survival&&!dynamic)throw new TypeError('Survival requires dynamic economy');
  if(typeof pool?.connect!=='function')throw new TypeError('database pool required');
  return {async tickShard(shard,minute){
    if(!Number.isInteger(shard)||shard<1||shard>=120000||!validMinute(minute))throw new RangeError('invalid tick');
    const hour=Math.floor(minute/60),db=await pool.connect();
    try{
      await db.query('BEGIN');
      await db.query('SELECT pg_advisory_xact_lock($1::integer,$2::integer)',[1616,shard]);
      const tick=await db.query(`INSERT INTO world_economy_tick(shard,last_hour) VALUES($1,$2)
        ON CONFLICT(shard) DO UPDATE SET last_hour=EXCLUDED.last_hour
        WHERE world_economy_tick.last_hour<EXCLUDED.last_hour`,[shard,hour]);
      if(!tick.rowCount){await db.query('COMMIT');return {shard,hour,updated:0,trades:0};}
      const {rows}=await db.query(`SELECT e.entity_id AS npc_id,e.profile->>'occupation' AS occupation,s.action${healthcare?", e.profile->>'district' AS district":""},
        COALESCE(a.coin,20) AS coin,COALESCE(a.food,4) AS food,COALESCE(a.goods,0) AS goods,COALESCE(a.hunger,0) AS hunger${dynamic?', COALESCE(a.material,2) AS material':''}${survival?', COALESCE(a.health,100) AS health, COALESCE(a.energy,100) AS energy, COALESCE(a.thirst,0) AS thirst, COALESCE(a.water,4) AS water':''}${life?", COALESCE(a.age_hours,0) AS age_hours, (e.profile ? 'bornHour') AS born, COALESCE(a.illness,0) AS illness, (SELECT r.to_id FROM world_relation r JOIN world_entity h ON h.entity_id=r.to_id WHERE r.from_id=e.entity_id AND r.predicate='heir' AND h.kind='npc' AND h.shard=e.shard ORDER BY r.to_id LIMIT 1) AS heir_id":""}${education?", COALESCE(k.literacy,0) AS literacy, CASE WHEN k.profession=e.profile->>'occupation' THEN k.experience ELSE 0 END AS experience":""}${multigen?", ARRAY(SELECT r.to_id FROM world_relation r WHERE r.from_id=e.entity_id AND r.predicate='child-of' ORDER BY r.to_id LIMIT 2) AS parent_ids":""}
        FROM world_entity e JOIN world_npc_state s ON s.entity_id=e.entity_id
        LEFT JOIN world_npc_economy a ON a.npc_id=e.entity_id
        ${education?'LEFT JOIN world_npc_skill k ON k.npc_id=e.entity_id':''}
        WHERE e.kind='npc' AND e.shard=$1 AND e.profile->>'generator'='cw-generated-v1' AND COALESCE(e.profile->>'lifeStatus','alive')<>'dead'
        AND s.world_minute=$2 AND (a.last_hour IS NULL OR a.last_hour<$3)
        ORDER BY e.npc_ordinal LIMIT 200`,[shard,minute,hour]);
      const climate=environment?await readEnvironment(db,shard,Math.floor(hour/24)):null;
      const infra=infrastructure?await prepareInfrastructure(db,shard,hour,rows):null;
      const prepared=infra?infra.rows:rows;
      const care=multigen?provisionChildren(prepared):null;
      const students=education?planEducation(care?care.rows:prepared,hour,infra.allocation.capacity.school):null;
      const innovation=research?await prepareResearch(db,shard,hour,students.rows,{capacity:infra.allocation.capacity.hall,teachers:new Set(students.report.teachers)}):null;
      const next=dynamic?stepDynamicEconomy(innovation?innovation.rows:students?students.rows:care?care.rows:prepared,hour,{allocation:infra?.allocation,effects:climate?.effects,education:students?{bonus:students.bonus,teachers:new Set(students.report.teachers)}:null,research:innovation}):stepEconomy(prepared);
      if(innovation)next.ledger.research=innovation.report;
      if(students)next.ledger.education=students.report;
      if(climate)next.ledger.environment=climate;
      if(infra)next.ledger.infrastructure=infra.report;
      if(care)next.ledger.care=care.transfers;
      if(survival){const settled=settleSurvival(next.rows,{allocation:infra?.allocation,effects:climate?.effects,research:innovation});next.rows=settled.rows;next.ledger.survival=settled.ledger;}
      if(healthcare){const medical=settleHealthcare(next.rows,hour,{clinicCapacity:infra.allocation.capacity.clinic,outbreak:climate.state.event==='outbreak'});next.rows=medical.rows;next.ledger.healthcare=medical.report;}
      const deaths=life?settleLife(next.rows,hour,{effects:climate?.effects}):null;
      if(deaths){next.rows=deaths.rows;next.ledger.deaths=deaths.deaths;}
      let updated=0;
      if(next.rows.length){
        const values=next.rows.map(({npc_id,coin,food,goods,hunger,material,health,energy,thirst,water,age_hours,illness})=>({npc_id,coin,food,goods,hunger,last_hour:hour,...(dynamic?{material}:{}),...(survival?{health,energy,thirst,water}:{}),...(life?{age_hours,illness}:{})}));
        const result=await db.query(`INSERT INTO world_npc_economy(npc_id,coin,food,goods,hunger,last_hour${dynamic?',material':''}${survival?',health,energy,thirst,water':''}${life?',age_hours,illness':''})
          SELECT npc_id,coin,food,goods,hunger,last_hour${dynamic?',material':''}${survival?',health,energy,thirst,water':''}${life?',age_hours,illness':''} FROM jsonb_to_recordset($1::jsonb)
          AS r(npc_id text,coin integer,food integer,goods integer,hunger integer,last_hour bigint${dynamic?',material integer':''}${survival?',health integer,energy integer,thirst integer,water integer':''}${life?',age_hours integer,illness integer':''})
          ON CONFLICT(npc_id) DO UPDATE SET coin=EXCLUDED.coin,food=EXCLUDED.food,goods=EXCLUDED.goods,
          hunger=EXCLUDED.hunger,last_hour=EXCLUDED.last_hour${dynamic?',material=EXCLUDED.material':''}${survival?',health=EXCLUDED.health,energy=EXCLUDED.energy,thirst=EXCLUDED.thirst,water=EXCLUDED.water':''}${life?',age_hours=EXCLUDED.age_hours,illness=EXCLUDED.illness':''},revision=world_npc_economy.revision+1
          WHERE world_npc_economy.last_hour<EXCLUDED.last_hour`,[JSON.stringify(values)]);
        updated=result.rowCount;
        if(updated!==values.length)throw Error('ECONOMY_WRITE_CONFLICT');
      }
      if(deaths?.deaths.length){
        const ids=deaths.deaths.map(d=>d.npc_id);
        await db.query(`INSERT INTO world_npc_death(npc_id,world_hour,cause,heir_id,transferred)
          SELECT npc_id,$2,cause,heir_id,transferred FROM jsonb_to_recordset($1::jsonb)
          AS r(npc_id text,cause text,heir_id text,transferred jsonb)`,[JSON.stringify(deaths.deaths),hour]);
        const retired=await db.query("UPDATE world_entity SET profile=jsonb_set(profile,'{lifeStatus}',to_jsonb('dead'::text)),revision=revision+1 WHERE entity_id=ANY($1::text[]) AND COALESCE(profile->>'lifeStatus','alive')<>'dead'",[ids]);
        if(retired.rowCount!==ids.length)throw Error('LIFE_WRITE_CONFLICT');
      }
      if(education)await persistEducation(db,next.rows,hour);
      if(dynamic)await db.query('INSERT INTO world_market_hour(shard,world_hour,report) VALUES($1,$2,$3::jsonb)',
        [shard,hour,JSON.stringify({prices:next.prices,ledger:next.ledger,trades:next.trades})]);
      await db.query('COMMIT');
      return {shard,hour,updated,trades:next.trades.length,ledger:next.ledger,...(dynamic?{prices:next.prices}:{})};
    }catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}
    finally{db.release();}
  }};
}
export function withNPCEconomy(simulation,economy){
  return {async tickShard(shard,minute){
    const world=await simulation.tickShard(shard,minute);
    const market=await economy.tickShard(shard,minute);
    return {world,market};
  }};
}
