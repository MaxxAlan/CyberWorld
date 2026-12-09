// Bounded, deterministic distance-based review interest selection.
// This only controls presentation and local preview simulation, never server state.
export const WORLD_LOD_PROFILES=Object.freeze({
 low:Object.freeze({near:12,far:30,nearCap:12,farCap:24}),
 medium:Object.freeze({near:18,far:44,nearCap:24,farCap:48}),
 high:Object.freeze({near:25,far:65,nearCap:48,farCap:100})
});
export function worldInterest(actors,focus,profile='medium',previous=null){
 const policy=WORLD_LOD_PROFILES[profile]??WORLD_LOD_PROFILES.medium;
 const focused=Number.isFinite(focus?.x)&&Number.isFinite(focus?.z);
 const near=[],far=[],hidden=[];
 const candidates=actors.map(a=>({actor:a,distance:focused?Math.hypot(a.x-focus.x,a.z-focus.z):0})).sort((a,b)=>a.distance-b.distance||a.actor.id.localeCompare(b.actor.id));
 for(const {actor,distance} of candidates){
  const old=previous?.get(actor.id),nearLimit=policy.near+(old==='near'?2:old==='far'?-2:0),farLimit=policy.far+(old==='far'||old==='near'?3:old==='hidden'?-3:0);
  if(distance<=nearLimit&&near.length<policy.nearCap)near.push(actor);
  else if(distance<=farLimit&&far.length<policy.farCap)far.push(actor);
  else hidden.push(actor);
 }
 return {near,far,hidden,levels:new Map([...near.map(a=>[a.id,'near']),...far.map(a=>[a.id,'far']),...hidden.map(a=>[a.id,'hidden'])])};
}
