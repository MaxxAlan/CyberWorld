import {parsePopulationAddress} from './world-population.mjs';
export const BUILDINGS=Object.freeze({
 house:Object.freeze({material:8,goods:3,capacity:6,max:34}),
 farm:Object.freeze({material:6,goods:2,capacity:20,max:10}),
 workshop:Object.freeze({material:10,goods:4,capacity:20,max:10}),
 well:Object.freeze({material:5,goods:2,capacity:25,max:8}),
 hall:Object.freeze({material:12,goods:6,capacity:100,max:2}),
 clinic:Object.freeze({material:10,goods:5,capacity:10,max:4}),
 school:Object.freeze({material:12,goods:5,capacity:15,max:4})
});
const kinds=Object.keys(BUILDINGS);
const minor=r=>r.born===true&&r.age_hours<18*8760;
export function settlementNeeds(rows,buildings,{healthcare=false,education=false}={}){
 if(!Array.isArray(rows)||rows.length>200||!Array.isArray(buildings)||buildings.length>72)throw new RangeError('invalid settlement snapshot');
 const count=Object.fromEntries(kinds.map(k=>[k,0])),slots=new Set(),ids=new Set();
 for(const b of buildings){
  if(!Object.hasOwn(BUILDINGS,b.kind)||!Number.isInteger(b.slot)||b.slot<1||b.slot>BUILDINGS[b.kind].max||slots.has(b.kind+':'+b.slot))throw new TypeError('invalid building');
  slots.add(b.kind+':'+b.slot);count[b.kind]++;
 }
 for(const r of rows){
  if(!parsePopulationAddress(r.npc_id)||ids.has(r.npc_id)||!Number.isInteger(r.age_hours)||r.age_hours<0||r.age_hours>1051200||
    !['material','goods'].every(k=>Number.isInteger(r[k])&&r[k]>=0&&r[k]<=1000)||
    !Number.isInteger(r.health)||r.health<0||r.health>100)throw new TypeError('invalid resident');
  ids.add(r.npc_id);
 }
 const residents=rows.length,adults=rows.filter(r=>!minor(r));
 const farmers=adults.filter(r=>['farmer','cook'].includes(r.occupation)).length;
 const crafts=adults.filter(r=>['smith','carpenter','weaver','scribe'].includes(r.occupation)).length;
 const demand={house:residents,farm:farmers,workshop:crafts,well:residents,hall:residents,clinic:healthcare?Math.min(40,Math.ceil(residents/5)):0,school:education?Math.min(60,rows.filter(r=>minor(r)&&r.age_hours>=5*8760).length):0};
 return Object.fromEntries(kinds.map(k=>[k,{count:count[k],capacity:count[k]*BUILDINGS[k].capacity,
  demand:demand[k],deficit:Math.max(0,demand[k]-count[k]*BUILDINGS[k].capacity)}]));
}
// At most one completed construction per observed day. Contributions are
// deterministic and preserve each adult's reserves; no money is minted.
export function planConstruction(input,buildings,{healthcare=false,education=false}={}){
 const before=settlementNeeds(input,buildings,{healthcare,education}),rows=input.map(r=>({...r})).sort((a,b)=>a.npc_id.localeCompare(b.npc_id));
 const workers=rows.filter(r=>!minor(r)&&r.health>=60);
 const priority=['well','house',...(healthcare?['clinic']:[]),...(education?['school']:[]),'farm','workshop','hall'];
 for(const kind of priority){
  const spec=BUILDINGS[kind];
  if(before[kind].deficit===0||before[kind].count>=spec.max)continue;
  if(workers.reduce((s,r)=>s+Math.max(0,r.material-2),0)<spec.material||
     workers.reduce((s,r)=>s+Math.max(0,r.goods-1),0)<spec.goods)continue;
  const contributions=new Map();
  for(const [key,reserve] of [['material',2],['goods',1]]){
   let remaining=spec[key];
   for(const r of workers){
    const n=Math.min(remaining,Math.max(0,r[key]-reserve));if(!n)continue;
    const entry=contributions.get(r.npc_id)||{npc_id:r.npc_id,material:0,goods:0};
    entry[key]+=n;contributions.set(r.npc_id,entry);r[key]-=n;remaining-=n;
    if(!remaining)break;
   }
   if(remaining)throw Error('CONSTRUCTION_FUNDING');
  }
  const used=new Set(buildings.filter(b=>b.kind===kind).map(b=>b.slot));
  let slot=1;while(used.has(slot))slot++;
  const building={kind,slot};
  const spent=Object.fromEntries(['material','goods'].map(k=>[k,input.reduce((s,r)=>s+r[k],0)-rows.reduce((s,r)=>s+r[k],0)]));
  if(spent.material!==spec.material||spent.goods!==spec.goods)throw Error('CONSTRUCTION_CONSERVATION');
  return {building,contributions:[...contributions.values()],spent,before,after:settlementNeeds(rows,[...buildings,building],{healthcare,education})};
 }
 return {building:null,contributions:[],spent:{material:0,goods:0},before,after:before};
}
export function createConstructionEngine(pool,{healthcare=false,education=false}={}){
 if(typeof pool?.connect!=='function')throw new TypeError('pool required');
 return {async tickShard(shard,minute){
  if(!Number.isInteger(shard)||shard<1||shard>=120000||!Number.isSafeInteger(minute)||minute<0)throw new RangeError('invalid tick');
  const day=Math.floor(minute/1440),db=await pool.connect();
  try{
   await db.query('BEGIN');
   await db.query('SELECT pg_advisory_xact_lock($1::integer,$2::integer)',[1616,shard]);
   const tick=await db.query("INSERT INTO world_construction_day(shard,world_day,report) SELECT $1,$2,'{}'::jsonb WHERE NOT EXISTS(SELECT 1 FROM world_construction_day WHERE shard=$1 AND world_day>=$2) ON CONFLICT DO NOTHING",[shard,day]);
   if(!tick.rowCount){await db.query('COMMIT');return {shard,day,built:null,status:'unchanged'};}
   const {rows}=await db.query(`SELECT e.entity_id AS npc_id,e.profile->>'occupation' AS occupation,(e.profile ? 'bornHour') AS born,
    a.age_hours,a.health,a.material,a.goods FROM world_entity e JOIN world_npc_economy a ON a.npc_id=e.entity_id
    WHERE e.kind='npc' AND e.shard=$1 AND e.profile->>'generator'='cw-generated-v1' AND COALESCE(e.profile->>'lifeStatus','alive')<>'dead'
    ORDER BY e.npc_ordinal LIMIT 200`,[shard]);
   const {rows:buildings}=await db.query('SELECT kind,slot FROM world_settlement_building WHERE shard=$1 ORDER BY kind,slot LIMIT 73',[shard]);
   const report=planConstruction(rows,buildings,{healthcare,education});
   if(report.building){
    const debit=await db.query(`UPDATE world_npc_economy a SET material=a.material-c.material,goods=a.goods-c.goods,revision=a.revision+1
      FROM jsonb_to_recordset($1::jsonb) AS c(npc_id text,material integer,goods integer)
      WHERE a.npc_id=c.npc_id AND (c.material=0 OR a.material>=c.material+2) AND (c.goods=0 OR a.goods>=c.goods+1)`,[JSON.stringify(report.contributions)]);
    if(debit.rowCount!==report.contributions.length)throw Error('CONSTRUCTION_WRITE_CONFLICT');
    await db.query('INSERT INTO world_settlement_building(shard,kind,slot,built_day) VALUES($1,$2,$3,$4)',[shard,report.building.kind,report.building.slot,day]);
   }
   await db.query('UPDATE world_construction_day SET report=$3::jsonb WHERE shard=$1 AND world_day=$2',[shard,day,JSON.stringify(report)]);
   await db.query('COMMIT');return {shard,day,built:report.building,status:'complete'};
  }catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}finally{db.release();}
 }};
}
export function withConstruction(simulation,construction){return {async tickShard(shard,minute){
 const world=await simulation.tickShard(shard,minute);const infrastructure=await construction.tickShard(shard,minute);return {world,infrastructure};
}};}
