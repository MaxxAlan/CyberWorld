const bounded=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max;
const clamp=v=>Math.max(0,Math.min(100,v));
export function initialSurvival(){return {health:100,energy:100,thirst:0,water:4};}
function validate(row){
  if(!row||!['health','energy','thirst','hunger'].every(k=>bounded(row[k],100))||!bounded(row.water,10))
    throw new TypeError('invalid survival state');
}
// Existing schedule vocabulary is retained to preserve motion compatibility.
// A severe immediate threat can still supersede the routine at decision time.
export function prioritizeNeeds(action,state){
  validate(state);
  if(state.thirst>=60&&state.water===0)return 'prepare';
  if(state.health<=20||state.energy<=20)return 'rest';
  if(state.hunger>=60)return 'meal';
  if(state.thirst>=60)return 'prepare';
  return action;
}
// One observed economy hour, using hunger already settled by the market.
// Water collection is an abstract public-well source, not a physical map action.
export function stepSurvival(row,{allocation=null,effects=null,research=null}={}){
  validate(row);
  const active=['work','patrol','watch','social'].includes(row.action);
  const resting=row.action==='rest';
  let {health,energy,thirst,water}=row;
  const beforeWater=water;
  thirst=clamp(thirst+(active?10:6)+(effects?.thirstExtra??0));
  let collected=0,drank=0;
  if(row.action==='prepare'){
    collected=Math.min(Math.max(0,(!allocation||allocation.water.has(row.npc_id)?3:1)-(effects?.waterPenalty??0)+(allocation?.water.has(row.npc_id)&&research?.unlocked.has('water-management')?1:0)),10-water);water+=collected;
  }
  if(thirst>=15&&water>0){water--;thirst=clamp(thirst-20);drank=1;}
  energy=clamp(energy+(resting?(!allocation||allocation.shelter.has(row.npc_id)?18:10):active?-8:-3));
  if(thirst>=80||row.hunger>=80||energy===0)health=clamp(health-8);
  else if(resting&&thirst<40&&row.hunger<40&&energy>=40)health=clamp(health+(!allocation||allocation.shelter.has(row.npc_id)?4:1));
  if(active&&allocation&&!allocation.shelter.has(row.npc_id))health=clamp(health-(effects?.exposurePenalty??0));
  if(water!==beforeWater+collected-drank)throw Error('WATER_CONSERVATION');
  return {state:{...row,health,energy,thirst,water},collected,drank};
}
export function settleSurvival(rows,options={}){
  const ledger={beforeWater:0,afterWater:0,collected:0,drank:0};
  const next=rows.map(row=>{
    const result=stepSurvival(row,options);
    ledger.beforeWater+=row.water;ledger.afterWater+=result.state.water;
    ledger.collected+=result.collected;ledger.drank+=result.drank;
    return result.state;
  });
  if(ledger.afterWater!==ledger.beforeWater+ledger.collected-ledger.drank)throw Error('WATER_CONSERVATION');
  return {rows:next,ledger};
}
