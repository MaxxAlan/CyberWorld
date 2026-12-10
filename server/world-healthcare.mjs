import {parsePopulationAddress} from './world-population.mjs';
const int=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
const adult=r=>r.born!==true||r.age_hours>=157680;
function hash(n){n=Math.imul(n^(n>>>16),0x45d9f3b);n=Math.imul(n^(n>>>16),0x45d9f3b);return (n^(n>>>16))>>>0;}
export function settleHealthcare(input,hour,{clinicCapacity=0,outbreak=false}={}){
 if(!Array.isArray(input)||input.length>200||!Number.isSafeInteger(hour)||hour<0||!int(clinicCapacity,0,40))throw new RangeError('invalid healthcare snapshot');
 const seen=new Set();
 const rows=input.map(r=>{
  if(!parsePopulationAddress(r.npc_id)||seen.has(r.npc_id)||!int(r.illness,0,100)||!int(r.health,0,100)||!int(r.material,0,1000)||!int(r.age_hours,0,1051200)||!int(r.hunger,0,100)||typeof r.district!=='string'||!r.district)throw new TypeError('invalid patient');
  seen.add(r.npc_id);return {...r};
 }).sort((a,b)=>a.npc_id.localeCompare(b.npc_id));
 const before=rows.reduce((s,r)=>s+r.material,0);
 // Exposure is a district-level approximation using an immutable initial
 // cohort. Newly infected residents cannot spread illness in the same hour.
 const infectious=new Map();
 for(const r of rows)if(r.health>0&&r.illness>=40&&r.action!=='rest')infectious.set(r.district,(infectious.get(r.district)||0)+1);
 const infections=[];
 for(const r of rows){
  if(r.health===0||r.illness!==0)continue;
  const contacts=infectious.get(r.district)||0;
  const risk=Math.min(150,contacts*(outbreak?12:5));
  const a=parsePopulationAddress(r.npc_id);
  const roll=hash(hash(a.ordinal)^hash(a.generation)^hash(hour%4294967296)^hash(Math.floor(hour/4294967296)))%1000;
  if(roll<risk){r.illness=20;infections.push(r.npc_id);}
 }
 const medics=rows.filter(r=>adult(r)&&r.occupation==='herbalist'&&r.health>=60&&r.illness<40&&r.hunger<60&&r.action==='work');
 const patients=rows.filter(r=>r.health>0&&r.illness>=20).sort((a,b)=>b.illness-a.illness||a.health-b.health||Number(adult(a))-Number(adult(b))||a.npc_id.localeCompare(b.npc_id));
 const treatments=[],used=new Map();
 for(const p of patients){
  if(treatments.length>=clinicCapacity)break;
  const medic=medics.find(m=>m!==p&&m.material>2&&(used.get(m.npc_id)||0)<2);
  if(!medic)continue;
  const previous=p.illness;
  medic.material--;p.illness=Math.max(0,p.illness-25);
  used.set(medic.npc_id,(used.get(medic.npc_id)||0)+1);
  treatments.push({patient_id:p.npc_id,medic_id:medic.npc_id,material:1,illnessBefore:previous,illnessAfter:p.illness});
 }
 const spent=before-rows.reduce((s,r)=>s+r.material,0);
 if(spent!==treatments.length)throw Error('HEALTHCARE_CONSERVATION');
 return {rows,report:{clinicCapacity,infectious:[...infectious.values()].reduce((a,b)=>a+b,0),infections,treatments,materialSpent:spent}};
}
