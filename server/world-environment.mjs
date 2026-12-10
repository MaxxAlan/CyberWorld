const int=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
const seasons=['spring','summer','autumn','winter'];
const weatherBySeason={
 spring:['clear','clear','rain','rain','storm'],
 summer:['clear','heat','heat','rain','storm'],
 autumn:['clear','clear','rain','cold','storm'],
 winter:['clear','cold','cold','rain','storm']
};
function hash(n){n=Math.imul(n^(n>>>16),0x45d9f3b);n=Math.imul(n^(n>>>16),0x45d9f3b);return (n^(n>>>16))>>>0;}
export function environmentForDay(shard,day){
 if(!int(shard,1,119999)||!Number.isSafeInteger(day)||day<0)throw new RangeError('invalid environment address');
 const season=seasons[Math.floor((day%360)/90)];
 const roll=hash(hash(shard)^hash(day%4294967296)^hash(Math.floor(day/4294967296)));
 const weather=weatherBySeason[season][roll%5];
 // A three-day episode has a fixed deterministic hazard across its days.
 const episode=Math.floor(day/3);
 const hazard=hash(hash(shard)^hash(episode%4294967296)^hash(Math.floor(episode/4294967296))^0x5a17)%100;
 const event=hazard<3?'drought':hazard<5?'flood':hazard<7?'outbreak':'none';
 return {season,weather,event};
}
export function environmentEffects(state){
 if(!state||!seasons.includes(state.season)||!['clear','rain','heat','cold','storm'].includes(state.weather)||
 !['none','drought','flood','outbreak'].includes(state.event))throw new TypeError('invalid environment state');
 const cropDelta=(state.season==='winter'?-1:state.season==='autumn'?1:0)+(state.weather==='storm'?-1:0)+(state.event==='drought'||state.event==='flood'?-2:0);
 return {cropDelta,thirstExtra:(state.weather==='heat'?5:0)+(state.event==='drought'?4:0),
 waterPenalty:state.event==='drought'?2:state.event==='flood'?1:0,
 exposurePenalty:state.weather==='cold'||state.weather==='storm'?3:0,
 illnessRiskExtra:state.event==='outbreak'?30:0};
}
export async function readEnvironment(db,shard,day){
 const state=environmentForDay(shard,day);
 await db.query('INSERT INTO world_environment_day(shard,world_day,season,weather,event) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[shard,day,state.season,state.weather,state.event]);
 const {rows}=await db.query('SELECT season,weather,event FROM world_environment_day WHERE shard=$1 AND world_day=$2',[shard,day]);
 if(rows.length!==1)throw Error('ENVIRONMENT_UNAVAILABLE');
 return {state:rows[0],effects:environmentEffects(rows[0])};
}
