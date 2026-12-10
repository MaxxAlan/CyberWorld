import {parsePopulationAddress} from './world-population.mjs';
const YEAR=8760;
const caps={coin:1000000,food:1000,goods:1000,material:1000,water:10};
const clamp=(n,max)=>Math.max(0,Math.min(max,n));
const valid=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max;
export function initialAge(npcId){
  if(!parsePopulationAddress(npcId))throw new TypeError('invalid NPC ID');
  return (18+(parsePopulationAddress(npcId).ordinal+1)%43)*YEAR;
}
function hash(n){
  n=Math.imul(n^(n>>>16),0x45d9f3b);n=Math.imul(n^(n>>>16),0x45d9f3b);
  return (n^(n>>>16))>>>0;
}
export function settleLife(input,hour,{effects=null}={}){
  if(!Array.isArray(input)||input.length>200||!Number.isSafeInteger(hour)||hour<0)throw new RangeError('invalid life batch');
  const byId=new Map();
  const rows=input.map(r=>{
    if(byId.has(r.npc_id)||!valid(r.age_hours,120*YEAR)||!valid(r.illness,100)||
       !valid(r.health,100)||!valid(r.hunger,100)||!valid(r.thirst,100)||
       !Object.entries(caps).every(([k,max])=>valid(r[k],max)))throw new TypeError('invalid life state');
    const row={...r};initialAge(row.npc_id);byId.set(row.npc_id,row);return row;
  }).sort((a,b)=>a.npc_id.localeCompare(b.npc_id));
  const total=k=>rows.reduce((n,r)=>n+r[k],0);
  const before=Object.fromEntries(Object.keys(caps).map(k=>[k,total(k)]));
  const deaths=[];
  for(const r of rows){
    r.age_hours=clamp((r.born===true?r.age_hours:(r.age_hours||initialAge(r.npc_id)))+1,120*YEAR);
    const roll=hash(((parsePopulationAddress(r.npc_id).ordinal+1)^hash(parsePopulationAddress(r.npc_id).generation))^hash(hour%4294967296))%1000;
    if(r.illness===0&&roll<((r.hunger>=60||r.thirst>=60?20:2)+(effects?.illnessRiskExtra??0)))r.illness=20;
    else if(r.illness>0)r.illness=clamp(r.illness+(r.action==='rest'&&r.hunger<40&&r.thirst<40?-10:3),100);
    if(r.illness>=60)r.health=clamp(r.health-5,100);
    const cause=r.age_hours>=100*YEAR?'age':r.health===0?r.illness>=60?'illness':'deprivation':null;
    if(cause){r.health=0;deaths.push({npc_id:r.npc_id,cause,heir_id:null,transferred:{}});}
  }
  const dead=new Set(deaths.map(d=>d.npc_id));
  // Only an explicitly designated living heir from the same settled shard.
  // Overflow stays in the deceased estate; no resource is destroyed.
  for(const d of deaths){
    const r=byId.get(d.npc_id),heir=byId.get(r.heir_id);
    if(!heir||heir===r||dead.has(heir.npc_id))continue;
    d.heir_id=heir.npc_id;
    for(const [k,max] of Object.entries(caps)){
      const amount=Math.min(r[k],max-heir[k]);r[k]-=amount;heir[k]+=amount;d.transferred[k]=amount;
    }
  }
  for(const k of Object.keys(caps))if(total(k)!==before[k])throw Error('ESTATE_CONSERVATION');
  return {rows,deaths};
}
