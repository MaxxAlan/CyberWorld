// Deterministic surface fracture: assign complete triangles to spatial bins.
 // This preserves the original outer surface but does not create interior cut faces.
export function partitionTriangles(vertices,indices,bins=2){
 if(!Array.isArray(vertices)||!vertices.length||!vertices.every(p=>p.length===3&&p.every(Number.isFinite))||!Array.isArray(indices)||indices.length%3||!indices.every(i=>Number.isInteger(i)&&i>=0&&i<vertices.length))return [];
 bins=Math.max(1,Math.min(3,Math.floor(Number.isFinite(bins)?bins:2)));
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
 for(const p of vertices)for(let k=0;k<3;k++){min[k]=Math.min(min[k],p[k]);max[k]=Math.max(max[k],p[k]);}
 const buckets=new Map();
 for(let i=0;i<indices.length;i+=3){
  const tri=indices.slice(i,i+3),center=[0,1,2].map(k=>tri.reduce((s,j)=>s+vertices[j][k],0)/3);
  const key=center.map((v,k)=>Math.min(bins-1,Math.max(0,Math.floor((v-min[k])/(max[k]-min[k]||1)*bins)))).join(':');
  if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(i/3);
 }
 return [...buckets.values()].map(triangles=>{
  const ids=triangles.flatMap(i=>indices.slice(i*3,i*3+3));
  const unique=[...new Set(ids)],center=[0,1,2].map(k=>unique.reduce((s,j)=>s+vertices[j][k],0)/unique.length);
  return {triangles,indices:ids,center};
 });
}
// Convex closed surface split along one axis. Input must be outward-wound.
// A quantized edge audit rejects open or non-manifold output; arbitrary
// concave meshes, holes and multiple cap loops are outside this prototype.
const diff=(a,b)=>a.map((v,k)=>v-b[k]);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const key=p=>p.map(v=>Math.round(v*1e7)).join(':');
export function auditClosed(tris){
 const edges=new Map();let volume=0;
 for(const [a,b,c] of tris){
  if(Math.hypot(...cross(diff(b,a),diff(c,a)))<1e-10)continue;
  const n=cross(b,c);volume+=(a[0]*n[0]+a[1]*n[1]+a[2]*n[2])/6;
  for(const [p,q] of [[a,b],[b,c],[c,a]]){
   const u=key(p),v=key(q);if(u===v)continue;
   const k=u<v?u+'|'+v:v+'|'+u,s=edges.get(k)??[0,0];
   s[0]++;s[1]+=u<v?1:-1;edges.set(k,s);
  }
 }
 return {closed:edges.size>0&&[...edges.values()].every(([n,b])=>n===2&&b===0),volume,edges:edges.size};
}
export function splitConvex(vertices,indices,axis=0,fraction=.47){
 if(![0,1,2].includes(axis)||!Number.isFinite(fraction)||fraction<=0||fraction>=1||!Array.isArray(vertices)||!vertices.length||!vertices.every(p=>p.length===3&&p.every(Number.isFinite))||!Array.isArray(indices)||indices.length%3||!indices.every(i=>Number.isInteger(i)&&i>=0&&i<vertices.length))return null;
 const values=vertices.map(p=>p[axis]),lo=Math.min(...values),hi=Math.max(...values);
 if(hi-lo<1e-6)return null;
 let plane=lo+(hi-lo)*fraction;
 // Avoid slicing through a source vertex, including duplicated UV seams.
 if(values.some(v=>Math.abs(v-plane)<1e-7))plane+=(hi-lo)*.000137;
 if(values.some(v=>Math.abs(v-plane)<1e-7)||plane>=hi)return null;
 const source=[];for(let i=0;i<indices.length;i+=3){const tri=indices.slice(i,i+3).map(j=>vertices[j]);if(Math.hypot(...cross(diff(tri[1],tri[0]),diff(tri[2],tri[0])))>=1e-10)source.push(tri);}
 const original=auditClosed(source);if(!original.closed||original.volume<=1e-9)return null;
 const halves=[[],[]],boundary=new Map();
 for(const tri of source){
  for(let side=0;side<2;side++){
   const sign=side===0?1:-1,poly=[];
   for(let i=0;i<3;i++){
    const a=tri[i],b=tri[(i+1)%3],da=(a[axis]-plane)*sign,db=(b[axis]-plane)*sign;
    if(da>=0)poly.push(a);
    if((da>=0)!==(db>=0)){
     const u=da/(da-db),p=a.map((v,k)=>v+(b[k]-v)*u);p[axis]=plane;poly.push(p);boundary.set(key(p),p);
    }
   }
   for(let i=1;i+1<poly.length;i++)halves[side].push([poly[0],poly[i],poly[i+1]]);
  }
 }
 const ring=[...boundary.values()];if(ring.length<3)return null;
 const center=[0,1,2].map(k=>ring.reduce((s,p)=>s+p[k],0)/ring.length);
 const u=(axis+1)%3,v=(axis+2)%3;
 ring.sort((a,b)=>Math.atan2(a[v]-center[v],a[u]-center[u])-Math.atan2(b[v]-center[v],b[u]-center[u]));
 for(let i=0;i<ring.length;i++){
  const a=ring[i],b=ring[(i+1)%ring.length];
  halves[0].push([center,b,a]);halves[1].push([center,a,b]);
 }
 const audits=halves.map(auditClosed);
 if(audits.some(a=>!a.closed||a.volume<=1e-9)||Math.abs(audits[0].volume+audits[1].volume-original.volume)>Math.max(1e-8,original.volume*1e-6))return null;
 return {halves,audits,originalVolume:original.volume,capTriangles:ring.length*2};
}
export function createFractureReview(T,scene,capacity=48,volumetric=false){
 const fragments=[];let emitted=0,triangles=0,closedSplits=0,fallbacks=0;
 const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
 function remove(i){const f=fragments[i];scene.remove(f.mesh);f.mesh.geometry.dispose();fragments.splice(i,1);}
 function spawn(o,profile){
  if(reduced||!o?.geometry?.attributes.position)return 0;
  o.updateWorldMatrix(true,false);
  const g=o.geometry,p=g.attributes.position;
  const vertices=Array.from({length:p.count},(_,i)=>new T.Vector3().fromBufferAttribute(p,i).applyMatrix4(o.matrixWorld).toArray());
  const indices=g.index?Array.from(g.index.array):vertices.map((_,i)=>i);
  // Training anchor ellipsoids are convex. Other parts retain surface fallback.
  const split=volumetric&&['Drill dummy | torso','Practice target | straw effigy','Practice target | body'].includes(o.name)?splitConvex(vertices,indices):null;
  if(volumetric){if(split)closedSplits++;else fallbacks++;}
  const parts=split?split.halves.map(tris=>{
   const flat=tris.flat(),center=[0,1,2].map(k=>flat.reduce((s,p)=>s+p[k],0)/flat.length);
   return {flat,center,triangles:tris};
  }):partitionTriangles(vertices,indices);
  const sourceNormal=g.attributes.normal,sourceUV=g.attributes.uv,normalMatrix=new T.Matrix3().getNormalMatrix(o.matrixWorld);
  const origin=o.getWorldPosition(new T.Vector3());
  for(const part of parts){
   if(fragments.length>=capacity)remove(0);
   const pos=[],norm=[],uv=[];
   if(part.flat){for(const p of part.flat)pos.push(...p.map((v,k)=>v-part.center[k]));}
   else for(const i of part.indices){
    pos.push(...vertices[i].map((v,k)=>v-part.center[k]));
    if(sourceNormal)norm.push(...new T.Vector3().fromBufferAttribute(sourceNormal,i).applyNormalMatrix(normalMatrix).toArray());
    if(sourceUV)uv.push(sourceUV.getX(i),sourceUV.getY(i));
   }
   const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3));
   if(!part.flat&&sourceNormal)geometry.setAttribute('normal',new T.Float32BufferAttribute(norm,3));else geometry.computeVertexNormals();
   if(!part.flat&&sourceUV)geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
   if(part.flat){const coords=[];for(const p of part.flat)coords.push(p[0]-part.center[0],p[1]-part.center[1]);geometry.setAttribute('uv',new T.Float32BufferAttribute(coords,2));}
   const mesh=new T.Mesh(geometry,Array.isArray(o.material)?o.material[0]:o.material);
   mesh.position.fromArray(part.center);scene.add(mesh);
   const dir=mesh.position.clone().sub(origin);dir.y=0;
   if(dir.lengthSq()<1e-8)dir.set(1,0,0);dir.normalize();
   const v=dir.multiplyScalar(profile.spread).add(new T.Vector3(0,profile.lift,0));
   fragments.push({mesh,v,age:0,profile,spin:dir.x*2+1});emitted++;triangles+=part.triangles.length;
  }
  return parts.length;
 }
 function step(dt,terrain){
  dt=Math.max(0,Math.min(.05,Number.isFinite(dt)?dt:0));
  for(let i=fragments.length-1;i>=0;i--){
   const f=fragments[i];f.age+=dt;if(f.age>=f.profile.life){remove(i);continue;}
   f.v.y-=9.81*dt;f.mesh.position.addScaledVector(f.v,dt);
   const floor=terrain(f.mesh.position.x,f.mesh.position.z)+.08;
   if(f.mesh.position.y<floor){f.mesh.position.y=floor;f.v.y=Math.abs(f.v.y)*f.profile.bounce;f.v.x*=f.profile.drag;f.v.z*=f.profile.drag;}
   f.mesh.rotation.x+=dt*f.spin;f.mesh.rotation.z+=dt*.8;
   f.mesh.scale.setScalar(Math.min(1,(f.profile.life-f.age)*3));
  }
 }
 function reset(){while(fragments.length)remove(fragments.length-1);}
 return {spawn,step,reset,dispose:reset,stats:()=>({active:fragments.length,capacity,emitted,triangles,closedSplits,fallbacks})};
}
