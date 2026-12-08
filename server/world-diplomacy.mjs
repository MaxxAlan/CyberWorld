import {shipmentManifest} from './world-logistics.mjs';
import {validateTradeRoutes} from './world-trade-network.mjs';
import {parsePopulationAddress} from './world-population.mjs';
const validShard=s=>Number.isInteger(s)&&s>=1&&s<120000;
const int=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
export const FOOD_TRADE_PRICE=2;
export const MAX_FOOD_TRANSFER=4;
export function diplomaticStatus(trust){
 if(!int(trust,-100,100))throw new RangeError('invalid trust');
 return trust>=40?'alliance':trust>=10?'trade-pact':trust<=-20?'strained':'neutral';
}
// Only configured neighboring shard IDs, not inferred physical geography.
export function diplomaticPairs(shards){
 if(!Array.isArray(shards)||shards.length>64||!shards.every(validShard)||new Set(shards).size!==shards.length)throw new RangeError('invalid active shards');
 const set=new Set(shards);
 return [...set].sort((a,b)=>a-b).filter(s=>set.has(s+1)).map(s=>[s,s+1]);
}
export function planDiplomacy(first,second,trust,{route=null,delayed=false}={}){
 if(!validShard(first?.shard)||!validShard(second?.shard)||first.shard>=second.shard)throw new TypeError('invalid pair');
 diplomaticStatus(trust);
 if(route){route=validateTradeRoutes([route])[0];if(route.first!==first.shard||route.second!==second.shard)throw new TypeError('route pair mismatch');}
 const capacity=route?.capacity??MAX_FOOD_TRANSFER,fee=route?.fee??0,price=FOOD_TRADE_PRICE+fee;
 const seen=new Set();
 const sides=[first,second].map(s=>{
  if(!int(s.treasury,0,1000000000)||!Array.isArray(s.rows)||s.rows.length>200)throw new TypeError('invalid community');
  const rows=s.rows.map(r=>{
   if(parsePopulationAddress(r.npc_id)?.shard!==s.shard||seen.has(r.npc_id)||!int(r.coin,0,1000000)||!int(r.food,0,1000)||!int(r.hunger,0,100)||
     !int(r.health,0,100)||!int(r.age_hours,0,1051200))throw new TypeError('invalid trader');
   seen.add(r.npc_id);return {...r};
  }).sort((a,b)=>a.npc_id.localeCompare(b.npc_id));
  return {...s,rows};
 });
 const total=(ss,k)=>ss.reduce((sum,s)=>sum+s.rows.reduce((n,r)=>n+r[k],0)+(k==='coin'?s.treasury:0),0);
 const before={coin:total(sides,'coin'),food:total(sides,'food')};
 const trades=[];
 const eligible=s=>s.rows.some(r=>r.npc_id===s.steward_id&&r.health>=60&&(r.born!==true||r.age_hours>=18*8760));
 if(eligible(sides[0])&&eligible(sides[1])&&trust>-20){
  // Council buys food from a neighboring adult with surplus; food goes
  // directly to a resident in need. There is no fictional treasury inventory.
  for(const [buyer,seller] of [[sides[0],sides[1]],[sides[1],sides[0]]]){
   const needy=buyer.rows.filter(r=>r.food<2&&r.hunger>=60).sort((a,b)=>b.hunger-a.hunger||a.npc_id.localeCompare(b.npc_id));
   for(const recipient of needy){
    if(trades.length>=capacity||buyer.treasury<price||seller.treasury>1000000000-fee)break;
    const supplier=seller.rows.find(r=>r.food>5&&r.hunger<60&&r.health>=60&&(r.born!==true||r.age_hours>=18*8760)&&r.coin<=1000000-FOOD_TRADE_PRICE);
    if(!supplier)break;
    supplier.food--;supplier.coin+=FOOD_TRADE_PRICE;buyer.treasury-=price;seller.treasury+=fee;if(!delayed)recipient.food++;
    trades.push({buyer_shard:buyer.shard,seller_shard:seller.shard,supplier_id:supplier.npc_id,recipient_id:recipient.npc_id,food:1,coin:FOOD_TRADE_PRICE,...(route?{routeFee:fee,totalCost:price}:{})});
   }
  }
 }
 const after={coin:total(sides,'coin'),food:total(sides,'food')};
 if(before.coin!==after.coin||before.food!==after.food+(delayed?trades.length:0))throw Error('DIPLOMACY_CONSERVATION');
 const nextTrust=Math.min(100,trust+trades.length);
 const original=new Map([first,second].flatMap(s=>s.rows.map(r=>[r.npc_id,r])));
 const changes=sides.flatMap(s=>s.rows.filter(r=>r.coin!==original.get(r.npc_id).coin||r.food!==original.get(r.npc_id).food).map(r=>({npc_id:r.npc_id,before_coin:original.get(r.npc_id).coin,before_food:original.get(r.npc_id).food,coin:r.coin,food:r.food})));
 return {trust:nextTrust,status:diplomaticStatus(nextTrust),trades,changes,treasuries:sides.map(s=>({shard:s.shard,treasury:s.treasury})),before,after,...(delayed?{inTransit:trades.length}:{}),...(route?{route}:{})};
}
export function createDiplomacyEngine(pool,{travelMinutes=null}={}){
 if(travelMinutes!==null&&(!Number.isInteger(travelMinutes)||travelMinutes<1||travelMinutes>10080))throw new RangeError('invalid travel duration');
 if(typeof pool?.connect!=='function')throw new TypeError('pool required');
 return {async tickPair(first,second,minute,{route=null}={}){
  if(!validShard(first)||!validShard(second)||first>=second||(!route&&first+1!==second)||!Number.isSafeInteger(minute)||minute<0)throw new RangeError('invalid diplomatic tick');
  if(route){route=validateTradeRoutes([route])[0];if(route.first!==first||route.second!==second)throw new TypeError('route pair mismatch');}
  const day=Math.floor(minute/1440),db=await pool.connect();
  try{
   await db.query('BEGIN');
   for(const shard of [first,second])await db.query('SELECT pg_advisory_xact_lock($1::integer,$2::integer)',[1616,shard]);
   const {rows:councils}=await db.query(`SELECT c.shard,c.steward_id,c.treasury FROM world_council c
    JOIN world_council_day d ON d.shard=c.shard AND d.world_day=$2
    WHERE c.shard=ANY($1::integer[]) ORDER BY c.shard FOR UPDATE OF c`,[[first,second],day]);
   if(councils.length!==2){await db.query('COMMIT');return {first,second,status:'not-ready'};}
   const {rows:previous}=await db.query('SELECT trust,last_day FROM world_diplomatic_relation WHERE first_shard=$1 AND second_shard=$2',[first,second]);
   if(previous.length&&Number(previous[0].last_day)>=day){await db.query('COMMIT');return {first,second,status:'unchanged'};}
   const sides=[];
   for(const c of councils){
    const {rows}=await db.query(`SELECT e.entity_id AS npc_id,a.coin,a.food,a.hunger,a.health,a.age_hours,(e.profile ? 'bornHour') AS born
     FROM world_entity e JOIN world_npc_economy a ON a.npc_id=e.entity_id
     WHERE e.kind='npc' AND e.shard=$1 AND e.profile->>'generator'='cw-generated-v1' AND COALESCE(e.profile->>'lifeStatus','alive')<>'dead'
     ORDER BY e.npc_ordinal LIMIT 200`,[c.shard]);
    sides.push({...c,rows});
   }
   const plan=planDiplomacy(sides[0],sides[1],previous[0]?.trust??0,{route,delayed:travelMinutes!==null});
   const cargo=travelMinutes===null?[]:shipmentManifest(plan.trades,first,second,minute,travelMinutes);
   if(plan.changes.length){
    const changed=await db.query(`UPDATE world_npc_economy a SET coin=c.coin,food=c.food,revision=a.revision+1
      FROM jsonb_to_recordset($1::jsonb) AS c(npc_id text,before_coin integer,before_food integer,coin integer,food integer)
      WHERE a.npc_id=c.npc_id AND a.coin=c.before_coin AND a.food=c.before_food`,[JSON.stringify(plan.changes)]);
    if(changed.rowCount!==plan.changes.length)throw Error('DIPLOMACY_BALANCE_CONFLICT');
   }
   for(const t of plan.treasuries){
    const written=await db.query('UPDATE world_council SET treasury=$2,revision=revision+1 WHERE shard=$1',[t.shard,t.treasury]);
    if(written.rowCount!==1)throw Error('DIPLOMACY_TREASURY_CONFLICT');
   }
   const written=await db.query(`INSERT INTO world_diplomatic_relation(first_shard,second_shard,trust,last_day) VALUES($1,$2,$3,$4)
    ON CONFLICT(first_shard,second_shard) DO UPDATE SET trust=EXCLUDED.trust,last_day=EXCLUDED.last_day
    WHERE world_diplomatic_relation.last_day<EXCLUDED.last_day`,[first,second,plan.trust,day]);
   if(written.rowCount!==1)throw Error('DIPLOMACY_REPLAY_CONFLICT');
   await db.query('INSERT INTO world_diplomatic_day(first_shard,second_shard,world_day,report) VALUES($1,$2,$3,$4::jsonb)',[first,second,day,JSON.stringify(plan)]);
   for(const c of cargo){
    const inserted=await db.query('INSERT INTO world_logistics_shipment(first_shard,second_shard,dispatch_day,destination,quantity,dispatched_minute,arrival_minute) VALUES($1,$2,$3,$4,$5,$6,$7)',
     [c.first_shard,c.second_shard,c.dispatch_day,c.destination,c.quantity,c.dispatched_minute,c.arrival_minute]);
    if(inserted.rowCount!==1)throw Error('SHIPMENT_DISPATCH_CONFLICT');
   }
   await db.query('COMMIT');return {first,second,status:plan.status,trades:plan.trades.length,trust:plan.trust,...(travelMinutes!==null?{cargo:cargo.length}: {})};
  }catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}finally{db.release();}
 }};
}
export async function settleDiplomacy(engine,shards,minute){
 const results=[];
 for(const [first,second] of diplomaticPairs(shards))results.push(await engine.tickPair(first,second,minute));
 return results;
}
