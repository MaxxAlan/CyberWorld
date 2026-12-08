import {parsePopulationAddress} from './world-population.mjs';
const shardOK=s=>Number.isInteger(s)&&s>=1&&s<120000;
const minuteOK=m=>Number.isSafeInteger(m)&&m>=0;
export const WAREHOUSE_CAPACITY=1000000000;
export function shipmentManifest(trades,first,second,minute,travelMinutes){
 if(!shardOK(first)||!shardOK(second)||first>=second||!minuteOK(minute)||
  !Number.isInteger(travelMinutes)||travelMinutes<1||travelMinutes>10080||!minuteOK(minute+travelMinutes)||
  !Array.isArray(trades)||trades.length>16)throw new RangeError('invalid shipment');
 const counts=new Map();
 for(const t of trades){
  if(t.food!==1||!((t.buyer_shard===first&&t.seller_shard===second)||(t.buyer_shard===second&&t.seller_shard===first)))throw new TypeError('invalid cargo');
  counts.set(t.buyer_shard,(counts.get(t.buyer_shard)||0)+1);
 }
 return [...counts].sort((a,b)=>a[0]-b[0]).map(([destination,quantity])=>({first_shard:first,second_shard:second,dispatch_day:Math.floor(minute/1440),destination,quantity,dispatched_minute:minute,arrival_minute:minute+travelMinutes}));
}
export function distributeWarehouse(food,rows,shard){
 if(!Number.isSafeInteger(food)||food<0||food>WAREHOUSE_CAPACITY||!Array.isArray(rows)||rows.length>200||!shardOK(shard))throw new RangeError('invalid warehouse');
 const ids=new Set();
 for(const r of rows){
  if(parsePopulationAddress(r.npc_id)?.shard!==shard||ids.has(r.npc_id)||!Number.isInteger(r.food)||r.food<0||r.food>1000||!Number.isInteger(r.hunger)||r.hunger<0||r.hunger>100)throw new TypeError('invalid recipient');
  ids.add(r.npc_id);
 }
 const changes=[];
 for(const r of rows.filter(r=>r.food<2&&r.hunger>=60).sort((a,b)=>b.hunger-a.hunger||a.npc_id.localeCompare(b.npc_id))){
  if(food===0||changes.length>=16)break;
  food--;changes.push({npc_id:r.npc_id,before:r.food,food:r.food+1});
 }
 return {food,changes};
}
export function createLogisticsEngine(pool,{reserveManaged=false}={}){
 if(typeof pool?.connect!=='function')throw new TypeError('pool required');
 return {async tickShard(shard,minute){
  if(!shardOK(shard)||!minuteOK(minute))throw new RangeError('invalid logistics tick');
  const db=await pool.connect();
  try{
   await db.query('BEGIN');
   await db.query('SELECT pg_advisory_xact_lock($1::integer,$2::integer)',[1616,shard]);
   const council=await db.query('SELECT shard FROM world_council WHERE shard=$1',[shard]);
   if(!council.rows.length){await db.query('COMMIT');return {shard,status:'not-ready'};}
   const tick=await db.query(`INSERT INTO world_warehouse_tick(shard,last_minute) VALUES($1,$2)
    ON CONFLICT(shard) DO UPDATE SET last_minute=EXCLUDED.last_minute WHERE world_warehouse_tick.last_minute<EXCLUDED.last_minute`,[shard,minute]);
   if(!tick.rowCount){await db.query('COMMIT');return {shard,status:'unchanged'};}
   await db.query('INSERT INTO world_food_warehouse(shard) VALUES($1) ON CONFLICT DO NOTHING',[shard]);
   const {rows:[warehouse]}=await db.query('SELECT food FROM world_food_warehouse WHERE shard=$1 FOR UPDATE',[shard]);
   const before=Number(warehouse.food);
   if(!Number.isSafeInteger(before)||before<0||before>WAREHOUSE_CAPACITY)throw Error('INVALID_WAREHOUSE');
   const {rows:due}=await db.query(`SELECT first_shard,second_shard,dispatch_day,quantity FROM world_logistics_shipment
    WHERE destination=$1 AND delivered_minute IS NULL AND arrival_minute<=$2
    ORDER BY arrival_minute,first_shard,second_shard,dispatch_day LIMIT 64 FOR UPDATE`,[shard,minute]);
   let arrived=0,shipments=0;
   for(const cargo of due){
    if(!Number.isInteger(cargo.quantity)||cargo.quantity<1||cargo.quantity>16)throw Error('INVALID_CARGO');
    if(before+arrived+cargo.quantity>WAREHOUSE_CAPACITY)break;
    const changed=await db.query(`UPDATE world_logistics_shipment SET delivered_minute=$5
     WHERE first_shard=$1 AND second_shard=$2 AND dispatch_day=$3 AND destination=$4 AND delivered_minute IS NULL AND arrival_minute<=$5`,
     [cargo.first_shard,cargo.second_shard,cargo.dispatch_day,shard,minute]);
    if(changed.rowCount!==1)throw Error('SHIPMENT_DELIVERY_CONFLICT');
    arrived+=cargo.quantity;shipments++;
   }
   const {rows}=!reserveManaged&&before+arrived?await db.query(`SELECT e.entity_id AS npc_id,a.food,a.hunger FROM world_entity e JOIN world_npc_economy a ON a.npc_id=e.entity_id
    WHERE e.shard=$1 AND e.kind='npc' AND COALESCE(e.profile->>'lifeStatus','alive')<>'dead' AND a.food<2 AND a.hunger>=60
    ORDER BY a.hunger DESC,e.entity_id LIMIT 200`,[shard]):{rows:[]};
   const plan=distributeWarehouse(before+arrived,rows,shard);
   if(plan.changes.length){
    const changed=await db.query(`UPDATE world_npc_economy a SET food=c.food,revision=a.revision+1
     FROM jsonb_to_recordset($1::jsonb) AS c(npc_id text,before integer,food integer)
     WHERE a.npc_id=c.npc_id AND a.food=c.before`,[JSON.stringify(plan.changes)]);
    if(changed.rowCount!==plan.changes.length)throw Error('WAREHOUSE_DISTRIBUTION_CONFLICT');
   }
   if(plan.food!==before+arrived-plan.changes.length)throw Error('WAREHOUSE_CONSERVATION');
   if(arrived||plan.changes.length){
    const changed=await db.query('UPDATE world_food_warehouse SET food=$2 WHERE shard=$1 AND food=$3',[shard,plan.food,before]);
    if(changed.rowCount!==1)throw Error('WAREHOUSE_WRITE_CONFLICT');
    await db.query('INSERT INTO world_warehouse_report(shard,world_minute,report) VALUES($1,$2,$3::jsonb)',[shard,minute,JSON.stringify({before,arrived,shipments,distributed:plan.changes,after:plan.food})]);
   }
   await db.query('COMMIT');return {shard,status:'complete',arrived,distributed:plan.changes.length,food:plan.food};
  }catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}finally{db.release();}
 }};
}
export async function settleLogistics(engine,shards,minute){
 if(!Array.isArray(shards)||shards.length>64||!shards.every(shardOK)||new Set(shards).size!==shards.length)throw new RangeError('invalid active shards');
 const result=[];
 for(const shard of [...shards].sort((a,b)=>a-b))result.push(await engine.tickShard(shard,minute));
 return result;
}
