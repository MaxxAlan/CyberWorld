import {BUILDINGS} from './world-construction.mjs';
import {parsePopulationAddress} from './world-population.mjs';
const minor=r=>r.born===true&&r.age_hours<18*8760;
const int=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
export function serviceInfrastructure(input,buildings,day){
 if(!Array.isArray(input)||input.length>200||!Array.isArray(buildings)||buildings.length>72||!Number.isSafeInteger(day)||day<0)throw new RangeError('invalid infrastructure batch');
 const ids=new Set(),slots=new Set();
 const rows=input.map(r=>{
  if(!parsePopulationAddress(r.npc_id)||ids.has(r.npc_id)||!int(r.material,0,1000)||!int(r.health,0,100)||!int(r.age_hours,0,1051200))throw new TypeError('invalid resident');
  ids.add(r.npc_id);return {...r};
 }).sort((a,b)=>a.npc_id.localeCompare(b.npc_id));
 const assets=buildings.map(b=>{
  const built=Number(b.built_day),serviced=b.serviced_day==null?null:Number(b.serviced_day);
  const key=b.kind+':'+b.slot;
  if(!Object.hasOwn(BUILDINGS,b.kind)||!int(b.slot,1,BUILDINGS[b.kind].max)||slots.has(key)||!int(b.condition,0,100)||
    !Number.isSafeInteger(built)||built<0||built>day||(serviced!==null&&(!Number.isSafeInteger(serviced)||serviced<built||serviced>day)))throw new TypeError('invalid infrastructure');
  slots.add(key);return {...b,built_day:built,serviced_day:serviced};
 }).sort((a,b)=>a.kind.localeCompare(b.kind)||a.slot-b.slot);
 const contributors=rows.filter(r=>!minor(r)&&r.health>=60);
 const repairs=[],changed=[];
 for(const b of assets){
  if((b.serviced_day??b.built_day)>=day)continue;
  b.condition=Math.max(0,b.condition-2);
  if(b.condition<=70&&repairs.length<8){
   const worker=contributors.find(r=>r.material>2);
   if(worker){worker.material--;b.condition=Math.min(100,b.condition+20);repairs.push({npc_id:worker.npc_id,kind:b.kind,slot:b.slot,material:1});}
  }
  b.serviced_day=day;changed.push({...b});
 }
 const spent=input.reduce((s,r)=>s+r.material,0)-rows.reduce((s,r)=>s+r.material,0);
 if(spent!==repairs.length)throw Error('MAINTENANCE_CONSERVATION');
 return {rows,assets,changed,repairs,spent};
}
export function allocateInfrastructure(rows,assets,hour){
 if(!Number.isSafeInteger(hour)||hour<0)throw new RangeError('invalid hour');
 const capacity=Object.fromEntries(Object.keys(BUILDINGS).map(k=>[k,0]));
 for(const b of assets)if(b.condition>=40)capacity[b.kind]+=Math.floor(BUILDINGS[b.kind].capacity*b.condition/100);
 const ordered=[...rows].sort((a,b)=>a.npc_id.localeCompare(b.npc_id));
 const offset=ordered.length?hour%ordered.length:0;
 const rotated=[...ordered.slice(offset),...ordered.slice(0,offset)];
 const shelter=[...rotated].sort((a,b)=>Number(minor(b))-Number(minor(a))||a.health-b.health).slice(0,capacity.house);
 const water=rotated.filter(r=>r.action==='prepare').sort((a,b)=>b.thirst-a.thirst).slice(0,capacity.well);
 const farm=rotated.filter(r=>!minor(r)&&r.action==='work'&&['farmer','cook'].includes(r.occupation)).slice(0,capacity.farm);
 const workshop=rotated.filter(r=>!minor(r)&&r.action==='work'&&['smith','carpenter','weaver','scribe'].includes(r.occupation)).slice(0,capacity.workshop);
 return {capacity,shelter:new Set(shelter.map(r=>r.npc_id)),water:new Set(water.map(r=>r.npc_id)),farm:new Set(farm.map(r=>r.npc_id)),workshop:new Set(workshop.map(r=>r.npc_id))};
}
export async function prepareInfrastructure(db,shard,hour,rows){
 const {rows:buildings}=await db.query('SELECT kind,slot,built_day,condition,serviced_day FROM world_settlement_building WHERE shard=$1 ORDER BY kind,slot LIMIT 73',[shard]);
 const service=serviceInfrastructure(rows,buildings,Math.floor(hour/24));
 for(const b of service.changed){
  const written=await db.query('UPDATE world_settlement_building SET condition=$4,serviced_day=$5 WHERE shard=$1 AND kind=$2 AND slot=$3 AND (serviced_day IS NULL OR serviced_day<$5)',[shard,b.kind,b.slot,b.condition,b.serviced_day]);
  if(written.rowCount!==1)throw Error('MAINTENANCE_WRITE_CONFLICT');
 }
 const allocation=allocateInfrastructure(service.rows,service.assets,hour);
 return {rows:service.rows,allocation,report:{capacity:allocation.capacity,sheltered:allocation.shelter.size,waterAccess:allocation.water.size,
  farmAccess:allocation.farm.size,workshopAccess:allocation.workshop.size,repairs:service.repairs,materialSpent:service.spent}};
}
