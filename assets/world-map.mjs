// World topology registry, independent of NPC population allocation.
// IDs are stable planning addresses; "planned" never denotes loaded terrain.
export const WORLD_REGIONS=Object.freeze(Array.from({length:6},(_,i)=>Object.freeze({id:'region-'+String(i+1).padStart(2,'0'),index:i+1})));
const regionID=i=>WORLD_REGIONS[Math.floor(i/5)].id;
const nodeID=(kind,i)=>kind+'-'+String(i+1).padStart(2,'0');
export const WORLD_MAPS=Object.freeze([
 Object.freeze({id:'entry',kind:'entry',region:null,status:'playable',scene:'play.html'}),
 ...Array.from({length:30},(_,i)=>Object.freeze({id:nodeID('village',i),kind:'village',region:regionID(i),status:'planned',scene:null})),
 ...Array.from({length:30},(_,i)=>Object.freeze({id:nodeID('cave',i),kind:'cave',region:regionID(i),status:'planned',scene:null}))
]);
const links=[];
function connect(a,b,kind){links.push(Object.freeze({id:a+'--'+b,a,b,kind,status:'planned'}));}
connect('entry','village-01','white-gate');
for(let i=0;i<30;i++){
 connect(nodeID('village',i),nodeID('cave',i),'cave-entrance');
 if(i<29)connect(nodeID('village',i),nodeID('village',i+1),i%5===4?'regional-road':'road');
}
export const WORLD_LINKS=Object.freeze(links);
const index=new Map(WORLD_MAPS.map(m=>[m.id,m]));
export function worldMap(id){const map=index.get(id);return map?{...map}:null;}
export function worldMapNeighbors(id){if(!index.has(id))return [];return WORLD_LINKS.filter(l=>l.a===id||l.b===id).map(l=>({...l,to:l.a===id?l.b:l.a}));}
export function worldMapRoute(from,to,{planning=false}={}){
 if(!index.has(from)||!index.has(to)||!planning&&(index.get(from).status!=='playable'||index.get(to).status!=='playable'))return null;
 const queue=[from],parent=new Map([[from,null]]);
 for(let i=0;i<queue.length;i++){
  const current=queue[i];if(current===to){const route=[];for(let id=to;id!==null;id=parent.get(id))route.push(id);return route.reverse();}
  for(const edge of worldMapNeighbors(current)){
   if(parent.has(edge.to)||!planning&&(edge.status!=='open'||index.get(edge.to).status!=='playable'))continue;
   parent.set(edge.to,current);queue.push(edge.to);
  }
 }
 return null;
}
export function worldPortalAccess(from,to,entryComplete=false){
 const source=index.get(from),target=index.get(to),edge=worldMapNeighbors(from).find(l=>l.to===to);
 if(!source||!target||!edge)return {ok:false,reason:'not-connected'};
 if(source.status!=='playable'||target.status!=='playable'||edge.status!=='open')return {ok:false,reason:'not-built'};
 if(edge.kind==='white-gate'&&!entryComplete)return {ok:false,reason:'entry-incomplete'};
 return {ok:true,scene:target.scene};
}
export function worldMapStats(){return {regions:WORLD_REGIONS.length,villages:WORLD_MAPS.filter(m=>m.kind==='village').length,caves:WORLD_MAPS.filter(m=>m.kind==='cave').length,playable:WORLD_MAPS.filter(m=>m.status==='playable').length,planned:WORLD_MAPS.filter(m=>m.status==='planned').length,connections:WORLD_LINKS.length,openConnections:WORLD_LINKS.filter(l=>l.status==='open').length};}
