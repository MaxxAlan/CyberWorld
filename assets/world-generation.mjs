import {worldMap,worldMapNeighbors} from './world-map.mjs';
// Deterministic, bounded layout data. No dependency on frame rate, browser
// randomness, external services or population shard assignment.
export const WORLD_LAYOUT_VERSION=1;
export const WORLD_BIOMES=Object.freeze(['jade-valley','pine-highland','river-terrace','mist-forest','amber-steppe','snow-ridge']);
export function worldLayoutSeed(id){
 let h=2166136261;for(const ch of 'cyberworld-layout-v1:'+id){h=Math.imul(h^ch.charCodeAt(0),16777619)>>>0;}return h;
}
function rng(seed){let s=seed>>>0;return ()=>{s=(s+0x6d2b79f5)>>>0;let x=s;x=Math.imul(x^x>>>15,x|1);x^=x+Math.imul(x^x>>>7,x|61);return ((x^x>>>14)>>>0)/4294967296;};}
const round=n=>Math.round(n*1000)/1000;
export function villageHeight(seed,x,z){
 const a=(seed%6283)*.001,b=((seed>>>12)%6283)*.001;
 const edge=Math.min(1,Math.max(0,(Math.max(Math.abs(x),Math.abs(z))-12)/24));
 return round(edge*(1.6*Math.sin(x*.061+a)+1.1*Math.cos(z*.078+b)+.55*Math.sin((x+z)*.12+a)));
}
function village(node,seed,random){
 const bounds={minX:-48,maxX:48,minZ:-48,maxZ:48},grid=33,heights=[];
 for(let iz=0;iz<grid;iz++)for(let ix=0;ix<grid;ix++)heights.push(villageHeight(seed,-48+ix*3,-48+iz*3));
 const roads=[{id:'main',width:6,points:[[0,-46],[0,0],[0,46]]},{id:'market',width:5,points:[[-46,0],[0,0],[46,0]]}];
 const plots=[],kinds=['house','house','workshop','storehouse','clinic','market'];
 for(let q=0;q<4;q++){
  const sx=q%2?1:-1,sz=q>=2?1:-1;
  for(let i=0;i<6;i++){
   const x=sx*(10+(i%2)*14),z=sz*(9+Math.floor(i/2)*12),width=round(5+random()*3),depth=round(5+random()*3);
   plots.push({id:'plot-'+q+'-'+i,kind:kinds[(i+q)%kinds.length],x,z,width,depth,height:round(3+random()*2),y:villageHeight(seed,x,z),yaw:sx>0?-Math.PI/2:Math.PI/2});
  }
 }
 const portals=worldMapNeighbors(node.id).map(edge=>{
  const target=worldMap(edge.to),p=target.kind==='cave'?[44,0]:target.kind==='entry'||target.id<node.id?[0,-44]:[0,44];
  return {id:edge.id,to:edge.to,x:p[0],z:p[1],y:villageHeight(seed,...p),status:edge.status,previewTravel:edge.kind!=='white-gate'};
 });
 return {kind:'village',bounds,terrain:{grid,spacing:3,heights},roads,plots,portals,spawn:{x:0,z:-36,y:villageHeight(seed,0,-36)},biome:WORLD_BIOMES[Number(node.region.slice(-2))-1]};
}
function cave(node,seed,random){
 const bounds={minX:-32,maxX:32,minZ:0,maxZ:108};
 const rooms=[{id:'entrance',x:0,z:8,radius:6,ceiling:5,kind:'entrance'}];
 for(let i=1;i<=4;i++)rooms.push({id:'chamber-'+i,x:round((random()-.5)*20),z:8+i*22,radius:round(6+random()*3),ceiling:round(5+random()*4),kind:i===4?'sanctum':i%2?'encounter':'resource'});
 const tunnels=rooms.slice(1).map((room,i)=>({id:'tunnel-'+i,from:rooms[i].id,to:room.id,width:round(3.5+random()*1.5),points:[[rooms[i].x,rooms[i].z],[room.x,room.z]]}));
 const portals=worldMapNeighbors(node.id).map(edge=>({id:edge.id,to:edge.to,x:0,z:3,y:0,status:edge.status,previewTravel:true}));
 return {kind:'cave',bounds,rooms,tunnels,portals,spawn:{x:0,z:8,y:0},biome:WORLD_BIOMES[Number(node.region.slice(-2))-1],floor:0};
}
export function generateWorldLayout(id,{entryComplete=false}={}){
 const node=worldMap(id);if(!node||node.kind==='entry')return null;
 const seed=worldLayoutSeed(id),random=rng(seed);
 const layout={version:WORLD_LAYOUT_VERSION,id,seed,status:'layout-only',...node.kind==='village'?village(node,seed,random):cave(node,seed,random)};
 if(entryComplete===true)for(const p of layout.portals)if(p.to==='entry')p.previewTravel=true;
 return layout;
}
export function worldLayoutSummary(layout){
 if(!layout)return null;
 return {kind:layout.kind,seed:layout.seed,biome:layout.biome,terrainSamples:layout.terrain?.heights.length??0,roads:layout.roads?.length??0,plots:layout.plots?.length??0,rooms:layout.rooms?.length??0,tunnels:layout.tunnels?.length??0,portals:layout.portals.length};
}
