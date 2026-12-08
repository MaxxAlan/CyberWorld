import {parsePopulationAddress} from './world-population.mjs';
const jobs=new Set(['farmer','cook','herbalist','smith','carpenter','weaver','scribe','merchant','guard']);
const valid=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max;
const minor=r=>r.born===true&&r.age_hours<157680;
const healthy=r=>r.health>=60&&r.hunger<60&&r.thirst<60&&r.energy>=30&&r.illness<40;
export function planEducation(input,hour,capacity=0){
 if(!Array.isArray(input)||input.length>200||!Number.isSafeInteger(hour)||hour<0||!valid(capacity,60))throw new RangeError('invalid education snapshot');
 const seen=new Set();
 const rows=input.map(r=>{
  if(!parsePopulationAddress(r.npc_id)||seen.has(r.npc_id)||!jobs.has(r.occupation)||!valid(r.age_hours,1051200)||
   !['health','hunger','thirst','energy','illness'].every(k=>valid(r[k],100))||!valid(r.literacy,100)||!valid(r.experience,10000))throw new TypeError('invalid learner');
  seen.add(r.npc_id);return {...r};
 }).sort((a,b)=>a.npc_id.localeCompare(b.npc_id));
 const learners=[],practice=[],teachers=[];
 // Use the previous skill snapshot for mentoring and productivity.
 const bonus=new Set(rows.filter(r=>!minor(r)&&healthy(r)&&r.experience>=500&&r.action==='work').map(r=>r.npc_id));
 const daylight=hour%24>=8&&hour%24<16;
 const eligible=rows.filter(r=>healthy(r)&&!minor(r)&&r.occupation==='scribe'&&r.action==='work');
 const pupils=rows.filter(r=>minor(r)&&r.age_hours>=5*8760&&healthy(r)&&r.action==='rest'&&r.literacy<100)
  .sort((a,b)=>a.literacy-b.literacy||a.npc_id.localeCompare(b.npc_id));
 const count=daylight?Math.min(capacity,eligible.length*5,pupils.length):0;
 for(let i=0;i<count;i++){
  const p=pupils[i],teacher=eligible[Math.floor(i/5)];
  p.literacy=Math.min(100,p.literacy+1);
  learners.push({npc_id:p.npc_id,teacher_id:teacher.npc_id,literacy:p.literacy});
 }
 teachers.push(...new Set(learners.map(l=>l.teacher_id)));
 for(const r of rows){
  if(minor(r)||!healthy(r)||!['work','patrol','watch'].includes(r.action))continue;
  const gain=r.literacy>=60?2:1,old=r.experience;
  r.experience=Math.min(10000,r.experience+gain);
  if(r.experience!==old)practice.push({npc_id:r.npc_id,gain:r.experience-old});
 }
 return {rows,bonus,report:{capacity,learners,teachers,practice}};
}
export async function persistEducation(db,rows,hour){
 if(!rows.length)return;
 const values=rows.map(r=>({npc_id:r.npc_id,literacy:r.literacy,profession:r.occupation,experience:r.experience,last_hour:hour}));
 const result=await db.query(`INSERT INTO world_npc_skill(npc_id,literacy,profession,experience,last_hour)
  SELECT npc_id,literacy,profession,experience,last_hour FROM jsonb_to_recordset($1::jsonb)
  AS r(npc_id text,literacy integer,profession text,experience integer,last_hour bigint)
  ON CONFLICT(npc_id) DO UPDATE SET literacy=EXCLUDED.literacy,profession=EXCLUDED.profession,experience=EXCLUDED.experience,last_hour=EXCLUDED.last_hour
  WHERE world_npc_skill.last_hour<EXCLUDED.last_hour`,[JSON.stringify(values)]);
 if(result.rowCount!==values.length)throw Error('EDUCATION_WRITE_CONFLICT');
}
