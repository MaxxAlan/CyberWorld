import {parsePopulationAddress} from './world-population.mjs';
export const TECHNOLOGIES=Object.freeze([
 Object.freeze({id:'crop-rotation',cost:100,requires:null}),
 Object.freeze({id:'water-management',cost:150,requires:'crop-rotation'}),
 Object.freeze({id:'precision-crafting',cost:200,requires:'water-management'})
]);
const valid=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max;
export function planResearch(input,records,hour,{capacity=0,teachers=new Set()}={}){
 if(!Array.isArray(input)||input.length>200||!Array.isArray(records)||records.length>3||!Number.isSafeInteger(hour)||hour<0||!valid(capacity,200))throw new RangeError('invalid research snapshot');
 const states=new Map();
 for(const r of records){
  const spec=TECHNOLOGIES.find(t=>t.id===r.technology);
  if(!spec||states.has(r.technology)||!valid(r.progress,spec.cost)||((r.unlocked_hour!=null)!==(r.progress===spec.cost))||
   (r.unlocked_hour!=null&&(!Number.isSafeInteger(Number(r.unlocked_hour))||Number(r.unlocked_hour)<0||Number(r.unlocked_hour)>=hour)))throw new TypeError('invalid technology state');
  states.set(r.technology,{technology:r.technology,progress:r.progress,unlocked_hour:r.unlocked_hour==null?null:Number(r.unlocked_hour)});
 }
 const unlocked=new Set([...states.values()].filter(r=>r.unlocked_hour!==null).map(r=>r.technology));
 for(const t of TECHNOLOGIES)if(states.has(t.id)&&t.requires&&!unlocked.has(t.requires))throw Error('TECHNOLOGY_PREREQUISITE');
 const seen=new Set();
 const rows=input.map(r=>{
  if(!parsePopulationAddress(r.npc_id)||seen.has(r.npc_id)||!valid(r.material,1000)||!valid(r.experience,10000)||!valid(r.literacy,100)||!valid(r.age_hours,1051200)||!['health','hunger','thirst','energy','illness'].every(k=>valid(r[k],100)))throw new TypeError('invalid researcher');
  seen.add(r.npc_id);return {...r};
 }).sort((a,b)=>a.npc_id.localeCompare(b.npc_id));
 const target=TECHNOLOGIES.find(t=>!unlocked.has(t.id)&&(!t.requires||unlocked.has(t.requires)));
 const contributions=[],study=[];
 const available=r=>!(r.born===true&&r.age_hours<157680)&&r.occupation==='scribe'&&r.action==='work'&&!teachers.has(r.npc_id)&&r.experience>=100&&r.health>=60&&r.hunger<60&&r.thirst<60&&r.energy>=30&&r.illness<40&&r.material>2;
 let changed=null;
 if(target){
  const state=states.get(target.id)||{technology:target.id,progress:0,unlocked_hour:null};
  for(const r of rows){
   if(contributions.length>=Math.min(4,capacity)||state.progress>=target.cost)break;
   if(!available(r)||r.literacy<60)continue;
   const gain=Math.min(target.cost-state.progress,r.experience>=500?3:2);
   r.material--;state.progress+=gain;contributions.push({npc_id:r.npc_id,material:1,points:gain});
  }
  if(contributions.length){if(state.progress===target.cost)state.unlocked_hour=hour;changed=state;}
 }
 // Founders start with zero literacy. Experienced scribes can study
 // independently instead of working, so research need not await descendants.
 if(target)for(const r of rows){
  if(contributions.length+study.length>=Math.min(4,capacity))break;
  if(!available(r)||r.literacy>=60)continue;
  const gain=Math.min(2,60-r.literacy);r.material--;r.literacy+=gain;
  study.push({npc_id:r.npc_id,material:1,literacyGain:gain});
 }
 const spent=input.reduce((s,r)=>s+r.material,0)-rows.reduce((s,r)=>s+r.material,0);
 if(spent!==contributions.length+study.length)throw Error('RESEARCH_CONSERVATION');
 return {rows,unlocked,researchers:new Set([...contributions,...study].map(c=>c.npc_id)),changed,report:{active:[...unlocked].sort(),target:target?.id??null,contributions,study,materialSpent:spent,unlockedNow:changed?.unlocked_hour===hour?changed.technology:null}};
}
export async function prepareResearch(db,shard,hour,rows,options){
 const {rows:records}=await db.query('SELECT technology,progress,unlocked_hour FROM world_shard_technology WHERE shard=$1 ORDER BY technology',[shard]);
 const plan=planResearch(rows,records,hour,options);
 if(plan.changed){
  const c=plan.changed;
  const result=await db.query(`INSERT INTO world_shard_technology(shard,technology,progress,unlocked_hour,last_hour) VALUES($1,$2,$3,$4,$5)
   ON CONFLICT(shard,technology) DO UPDATE SET progress=EXCLUDED.progress,unlocked_hour=EXCLUDED.unlocked_hour,last_hour=EXCLUDED.last_hour
   WHERE world_shard_technology.last_hour<EXCLUDED.last_hour AND world_shard_technology.unlocked_hour IS NULL`,[shard,c.technology,c.progress,c.unlocked_hour,hour]);
  if(result.rowCount!==1)throw Error('RESEARCH_WRITE_CONFLICT');
 }
 return plan;
}
