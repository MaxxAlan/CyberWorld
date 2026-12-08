export const POPULATION_CAPACITY=24000000;
export const SLOT_COUNT=200;
export const MAX_GENERATION=2147483647;
export function generationAddress(ordinal,generation=0){
  if(!Number.isInteger(ordinal)||ordinal<0||ordinal>=POPULATION_CAPACITY||!Number.isInteger(generation)||generation<0||generation>MAX_GENERATION||
    (ordinal<200&&generation>0))throw new RangeError('invalid population address');
  const slot=String(ordinal+1).padStart(8,'0');
  return {id:'cw:npc:'+(generation?'g'+generation+'-':'')+slot,ordinal,generation,shard:Math.floor(ordinal/200)};
}
export function parsePopulationAddress(value){
  if(typeof value!=='string')return null;
  const m=/^cw:npc:(?:g([1-9][0-9]{0,9})-)?([0-9]{8})$/.exec(value);
  if(!m)return null;
  try{return generationAddress(Number(m[2])-1,m[1]?Number(m[1]):0);}catch{return null;}
}
export function nextPopulationSlot(shard,latest){
  if(!Number.isInteger(shard)||shard<1||shard>=120000||!Array.isArray(latest)||latest.length>200)throw new RangeError('invalid population shard');
  const bySlot=new Map();
  for(const r of latest){
    generationAddress(r.npc_ordinal,r.npc_generation);
    if(Math.floor(r.npc_ordinal/200)!==shard||bySlot.has(r.npc_ordinal)||typeof r.dead!=='boolean')throw new TypeError('invalid slot snapshot');
    bySlot.set(r.npc_ordinal,r);
  }
  for(let ordinal=shard*200;ordinal<(shard+1)*200;ordinal++){
    const r=bySlot.get(ordinal);
    if(!r)return generationAddress(ordinal,0);
    if(r.dead&&r.npc_generation<MAX_GENERATION)return generationAddress(ordinal,r.npc_generation+1);
  }
  return null;
}
export function summarizePopulation(shard,latest){
  // Validates the latest-per-slot view before counting it.
  nextPopulationSlot(shard,latest);
  const living=latest.filter(r=>!r.dead).length,retiredSlots=latest.filter(r=>r.dead).length;
  return {shard,living,retiredSlots,unallocated:200-latest.length,vacant:200-living,capacity:200};
}
export async function readPopulationSlots(db,shard){
  const {rows}=await db.query(`SELECT s.ordinal AS npc_ordinal,h.npc_generation,h.dead FROM generate_series($1::integer*200,$1::integer*200+199) AS s(ordinal)
    JOIN LATERAL (SELECT npc_generation,COALESCE(profile->>'lifeStatus','alive')='dead' AS dead
      FROM world_entity WHERE kind='npc' AND npc_ordinal=s.ordinal ORDER BY npc_generation DESC LIMIT 1) h ON true ORDER BY s.ordinal`,[shard]);
  return rows;
}
