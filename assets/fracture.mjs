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
export function createFractureReview(T,scene,capacity=48){
 const fragments=[];let emitted=0,triangles=0;
 const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
 function remove(i){const f=fragments[i];scene.remove(f.mesh);f.mesh.geometry.dispose();fragments.splice(i,1);}
 function spawn(o,profile){
  if(reduced||!o?.geometry?.attributes.position)return 0;
  o.updateWorldMatrix(true,false);
  const g=o.geometry,p=g.attributes.position;
  const vertices=Array.from({length:p.count},(_,i)=>new T.Vector3().fromBufferAttribute(p,i).applyMatrix4(o.matrixWorld).toArray());
  const indices=g.index?Array.from(g.index.array):vertices.map((_,i)=>i);
  const parts=partitionTriangles(vertices,indices);
  const sourceNormal=g.attributes.normal,sourceUV=g.attributes.uv,normalMatrix=new T.Matrix3().getNormalMatrix(o.matrixWorld);
  const origin=o.getWorldPosition(new T.Vector3());
  for(const part of parts){
   if(fragments.length>=capacity)remove(0);
   const pos=[],norm=[],uv=[];
   for(const i of part.indices){
    pos.push(...vertices[i].map((v,k)=>v-part.center[k]));
    if(sourceNormal)norm.push(...new T.Vector3().fromBufferAttribute(sourceNormal,i).applyNormalMatrix(normalMatrix).toArray());
    if(sourceUV)uv.push(sourceUV.getX(i),sourceUV.getY(i));
   }
   const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3));
   if(sourceNormal)geometry.setAttribute('normal',new T.Float32BufferAttribute(norm,3));else geometry.computeVertexNormals();
   if(sourceUV)geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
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
 return {spawn,step,reset,dispose:reset,stats:()=>({active:fragments.length,capacity,emitted,triangles})};
}
