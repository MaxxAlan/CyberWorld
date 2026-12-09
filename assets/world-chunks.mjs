// Chunk ownership is deterministic and independent of render frame rate.
// Terrain data remains CPU-resident for collision, including unloaded chunks.
export const WORLD_CHUNK_CELLS=8;
export const WORLD_CHUNK_CAPS=Object.freeze({low:9,medium:12,high:16});
export function villageChunks(layout){
 if(layout?.kind!=='village'||layout.terrain.grid!==33)return [];
 const b=layout.bounds,spacing=layout.terrain.spacing,span=WORLD_CHUNK_CELLS*spacing,chunks=[];
 for(let z=0;z<4;z++)for(let x=0;x<4;x++){
  const minX=b.minX+x*span,minZ=b.minZ+z*span,maxX=minX+span,maxZ=minZ+span;
  chunks.push({id:x+':'+z,x,z,minX,minZ,maxX,maxZ,plots:layout.plots.filter(p=>p.x>=minX&&p.x<maxX&&p.z>=minZ&&p.z<maxZ)});
 }
 return chunks;
}
export function selectVillageChunks(chunks,focus=null,profile='medium',previous=new Set()){
 if(!Number.isFinite(focus?.x)||!Number.isFinite(focus?.z))return chunks.map(c=>c.id);
 const cap=WORLD_CHUNK_CAPS[profile]??WORLD_CHUNK_CAPS.medium;
 return chunks.map(c=>{
  const dx=Math.max(c.minX-focus.x,0,focus.x-c.maxX),dz=Math.max(c.minZ-focus.z,0,focus.z-c.maxZ);
  const distance=Math.hypot(dx,dz),center=Math.hypot((c.minX+c.maxX)/2-focus.x,(c.minZ+c.maxZ)/2-focus.z);
  return {id:c.id,distance,center,score:distance===0?-100:distance-(previous.has(c.id)?3:0)};
 }).sort((a,b)=>a.score-b.score||a.center-b.center||a.id.localeCompare(b.id)).slice(0,cap).map(c=>c.id);
}
export function createChunkCache(chunks,load,release){
 const live=new Map(),index=new Map(chunks.map(c=>[c.id,c]));let loads=0,releases=0,disposed=false;
 function update(ids){
  if(disposed)return false;
  const desired=new Set(ids);if([...desired].some(id=>!index.has(id)))return false;
  for(const [id,resource] of live)if(!desired.has(id)){release(resource);live.delete(id);releases++;}
  for(const id of desired)if(!live.has(id)){const resource=load(index.get(id));live.set(id,resource);loads++;}
  return true;
 }
 function dispose(){if(disposed)return;for(const resource of live.values()){release(resource);releases++;}live.clear();disposed=true;}
 return {update,dispose,ids:()=>new Set(live.keys()),stats:()=>({resident:live.size,total:chunks.length,loads,releases,disposed})};
}
