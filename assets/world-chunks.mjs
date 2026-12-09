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
  const staged=new Map();
  try{for(const id of desired)if(!live.has(id)){const resource=load(index.get(id));staged.set(id,resource);loads++;}}
  catch{for(const resource of staged.values()){release(resource);releases++;}return false;}
  for(const [id,resource] of live)if(!desired.has(id)){release(resource);live.delete(id);releases++;}
  for(const [id,resource] of staged)live.set(id,resource);
  return true;
 }
 function dispose(){if(disposed)return;for(const resource of live.values()){release(resource);releases++;}live.clear();disposed=true;}
 return {update,dispose,ids:()=>new Set(live.keys()),stats:()=>({resident:live.size,total:chunks.length,loads,releases,disposed})};
}

// Preserve every original boundary sample at both LODs. Coarse cells use a
// center fan with additional boundary midpoints, avoiding T-junctions with
// adjacent fine chunks. Normals sample the shared full-resolution height grid.
export function villageTerrainMesh(layout,chunk,detail='fine'){
 if(layout?.kind!=='village'||!chunk||!['fine','coarse'].includes(detail))return null;
 const {grid,spacing,heights}=layout.terrain,b=layout.bounds,n=WORLD_CHUNK_CELLS,vertices=[],normals=[],indices=[],lookup=new Map();
 const sample=(x,z)=>heights[Math.max(0,Math.min(grid-1,z))*grid+Math.max(0,Math.min(grid-1,x))];
 function vertex(x,z){
  const key=x+':'+z;if(lookup.has(key))return lookup.get(key);
  const gx=chunk.x*n+x,gz=chunk.z*n+z,id=vertices.length/3;
  vertices.push(b.minX+gx*spacing,sample(gx,gz),b.minZ+gz*spacing);
  const dx=(sample(gx+1,gz)-sample(gx-1,gz))/(spacing*(gx===0||gx===grid-1?1:2)),dz=(sample(gx,gz+1)-sample(gx,gz-1))/(spacing*(gz===0||gz===grid-1?1:2)),length=Math.hypot(dx,1,dz);
  normals.push(-dx/length,1/length,-dz/length);lookup.set(key,id);return id;
 }
 if(detail==='fine'){
  for(let z=0;z<n;z++)for(let x=0;x<n;x++){const a=vertex(x,z),b=vertex(x,z+1),c=vertex(x+1,z),d=vertex(x+1,z+1);indices.push(a,b,c,c,b,d);}
 }else{
  for(let z=0;z<n;z+=2)for(let x=0;x<n;x+=2){
   const ring=[[x,z]];if(x===0)ring.push([x,z+1]);ring.push([x,z+2]);if(z+2===n)ring.push([x+1,z+2]);ring.push([x+2,z+2]);if(x+2===n)ring.push([x+2,z+1]);ring.push([x+2,z]);if(z===0)ring.push([x+1,z]);
   const center=vertex(x+1,z+1),ids=ring.map(p=>vertex(...p));
   for(let i=0;i<ids.length;i++)indices.push(center,ids[i],ids[(i+1)%ids.length]);
  }
 }
 return {vertices,normals,indices,triangles:indices.length/3};
}
export function mergeVillageTerrain(layout,chunks,detail='coarse',read=chunk=>villageTerrainMesh(layout,chunk,detail)){
 const vertices=[],normals=[],indices=[];
 for(const chunk of chunks){const mesh=read(chunk);if(!mesh)return null;const offset=vertices.length/3;vertices.push(...mesh.vertices);normals.push(...mesh.normals);for(const i of mesh.indices)indices.push(i+offset);}
 return {vertices,normals,indices,triangles:indices.length/3};
}

// Lease-local, lazy CPU mesh cache. At most two entries per owned chunk.
// Buffers are read-only by convention; callers must not modify their contents.
export function createVillageTerrainCache(layout,chunks){
 const owned=new Map(chunks.map(chunk=>[chunk.id,chunk])),entries=new Map();
 let hits=0,misses=0,bytes=0,disposed=false;
 function read(chunk,detail='fine'){
  if(disposed||owned.get(chunk?.id)!==chunk||!['fine','coarse'].includes(detail))return null;
  const key=chunk.id+':'+detail;
  if(entries.has(key)){hits++;return entries.get(key);}
  const mesh=villageTerrainMesh(layout,chunk,detail);if(!mesh)return null;
  const data=Object.freeze({vertices:new Float32Array(mesh.vertices),normals:new Float32Array(mesh.normals),indices:new Uint16Array(mesh.indices),triangles:mesh.triangles});
  entries.set(key,data);misses++;bytes+=data.vertices.byteLength+data.normals.byteLength+data.indices.byteLength;return data;
 }
 return {read,merge(chunks,detail='coarse'){if(disposed)return null;return mergeVillageTerrain(layout,chunks,detail,chunk=>read(chunk,detail));},stats:()=>({entries:entries.size,maxEntries:owned.size*2,hits,misses,bytes,disposed}),dispose(){if(disposed)return;disposed=true;entries.clear();owned.clear();bytes=0;}};
}

// Detached, lease-local fine-chunk resources. Retain only the most recent two
// by default; eviction destroys GPU resources through the supplied callback.
export function createIdleChunkPool(destroy,capacity=2){
 if(!Number.isInteger(capacity)||capacity<0)throw new RangeError('Invalid idle chunk capacity');
 const idle=new Map();let hits=0,misses=0,evictions=0,disposed=false;
 function take(id){if(disposed)return null;if(!idle.has(id)){misses++;return null;}const resource=idle.get(id);idle.delete(id);hits++;return resource;}
 function put(id,resource){
  if(disposed||capacity===0){destroy(resource);return;}
  if(idle.has(id)){if(idle.get(id)===resource)return;destroy(idle.get(id));idle.delete(id);}
  idle.set(id,resource);
  while(idle.size>capacity){const [old,value]=idle.entries().next().value;idle.delete(old);destroy(value);evictions++;}
 }
 function dispose(){if(disposed)return;disposed=true;for(const resource of idle.values())destroy(resource);idle.clear();}
 return {take,put,dispose,stats:()=>({idle:idle.size,capacity,hits,misses,evictions,disposed})};
}
