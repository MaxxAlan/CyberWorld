import {generateWorldLayout} from './world-generation.mjs';
import {worldSurfaceHeight,worldSegmentDistance} from './world-navigation.mjs';
import {villageChunks,selectVillageChunks,createChunkCache,createVillageTerrainCache,createIdleChunkPool} from './world-chunks.mjs';
// A layout is loaded on demand. The caller owns the scene and this lease.
export function worldRenderBudget(layout){
 if(!layout)return null;
 return {terrainVertices:layout.terrain?.grid**2||0,buildings:layout.plots?.length??0,rooms:layout.rooms?.length??0,tunnels:layout.tunnels?.length??0,portals:layout.portals.length};
}
// The owned scene topology changes only on successful streaming or disposal.
// Avoid walking the scene graph for every diagnostic snapshot.
export function createWorldRenderCounter(root){
 let cached=null;
 return {invalidate(){cached=null;},read(){if(cached===null){let draws=0,instances=0;root.traverse(o=>{if(o.isMesh){draws++;instances+=o.isInstancedMesh?o.count:1;}});cached={draws,instances};}return {...cached};}};
}

export function stageWorldReview(id,createWorld,createResidents){
 const world=createWorld(id);if(!world)throw Error('Invalid map');
 try{return {world,residents:createResidents(world.layout)};}
 catch(error){world.dispose();throw error;}
}
export function createWorldScene(T,scene,id,options={}){
 const layout=generateWorldLayout(id,options);if(!layout)return null;
 const root=new T.Group();root.name='World layout preview: '+id;scene.add(root);
 const geometries=new Set(),materials=new Set();
 let chunkCache=null,idlePool=null,terrainCache=null;
 try{
 const own=g=>(geometries.add(g),g),mat=(color,roughness=.85)=>{const m=new T.MeshStandardMaterial({color,roughness});materials.add(m);return m;};
 const palette={
 'jade-valley':[0x577450,0x665340,0x9c8062,0x3d544b],
 'pine-highland':[0x465c47,0x574c43,0x8e8878,0x41504a],
 'river-terrace':[0x69806b,0x74634e,0xa68c6d,0x425c65],
 'mist-forest':[0x45635a,0x5e5546,0x8d9c8c,0x3b5151],
 'amber-steppe':[0x98835d,0x87684b,0xb69a75,0x69533d],
 'snow-ridge':[0xb3c0c2,0x777c7f,0x9aa0a2,0x4f6673]
 }[layout.biome];
 const ground=mat(palette[0]),road=mat(palette[1]),wall=mat(palette[2]),roof=mat(palette[3]),wood=mat(0x55463a),stone=mat(0x6d7168),rune=mat(0xb69a63,.5),rock=mat(0x615a54),floor=mat(0x82766a);
 const cube=own(new T.BoxGeometry(1,1,1)),cylinder=own(new T.CylinderGeometry(1,1,1,20)),roofGeometry=own(new T.CylinderGeometry(0,1,1,4,1));
 const temp=new T.Object3D();let farGroup=null,farGeometry=null,farKey='',farTriangles=0;const chunkList=villageChunks(layout);terrainCache=layout.kind==='village'?createVillageTerrainCache(layout,chunkList):null;
 function batch(name,geometry,material,parts,parent=root){
  if(!parts.length)return;
  const mesh=new T.InstancedMesh(geometry,material,parts.length);mesh.name=name;
  for(let i=0;i<parts.length;i++){const p=parts[i];temp.position.set(p.x,p.y,p.z);temp.rotation.set(0,p.yaw??0,0);temp.scale.set(p.sx,p.sy,p.sz);temp.updateMatrix();mesh.setMatrixAt(i,temp.matrix);}
  mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();parent.add(mesh);return mesh;
 }
 const box=(x,y,z,sx,sy,sz,yaw=0)=>({x,y,z,sx,sy,sz,yaw});
 const height=(x,z)=>worldSurfaceHeight(layout,x,z);
 function terrainGeometry(data){const g=own(new T.BufferGeometry());const attr=(v)=>v instanceof Float32Array?new T.BufferAttribute(v,3):new T.Float32BufferAttribute(v,3);g.setAttribute('position',attr(data.vertices));g.setAttribute('normal',attr(data.normals));g.setIndex(data.indices instanceof Uint16Array?new T.BufferAttribute(data.indices,1):data.indices);return g;}
 function releaseFar(){if(farGroup){root.remove(farGroup);farGroup.traverse(o=>{if(o.isInstancedMesh)o.dispose?.();});farGroup.clear();farGeometry?.dispose();geometries.delete(farGeometry);farGroup=null;farGeometry=null;}farTriangles=0;farKey='';}
 function updateFar(ids){const active=new Set(ids),far=chunkList.filter(c=>!active.has(c.id)),key=far.map(c=>c.id).join('|');if(key===farKey)return;releaseFar();farKey=key;if(!far.length)return;
  const data=terrainCache.merge(far),group=new T.Group();group.name='Combined distant village terrain';farGroup=group;root.add(group);farGeometry=terrainGeometry(data);farTriangles=data.triangles;group.add(new T.Mesh(farGeometry,ground));
  const proxies=far.flatMap(c=>c.plots).map(p=>box(p.x,p.y+p.height/2,p.z,p.width,p.height,p.depth));batch('Distant building silhouettes',cube,wall,proxies,group);
 }
 function strip(points,width){
  const vertices=[],indices=[];
  for(let i=1;i<points.length;i++){
   const a=points[i-1],b=points[i],dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz);if(length<.01)continue;
   const nx=-dz/length*width/2,nz=dx/length*width/2,steps=Math.max(1,Math.ceil(length/2));
   for(let j=0;j<=steps;j++){const f=j/steps,x=a[0]+dx*f,z=a[1]+dz*f,k=vertices.length/3;for(const side of [-1,1]){const px=x+nx*side,pz=z+nz*side;vertices.push(px,height(px,pz)+.12,pz);}if(j>0)indices.push(k-2,k,k-1,k-1,k,k+1);}
  }
  const g=own(new T.BufferGeometry());g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));g.setIndex(indices);g.computeVertexNormals();return g;
 }
 if(layout.kind==='village'){
  road.side=T.DoubleSide;
  // Keep the small road network, portal anchors and collision data resident.
  for(const p of layout.roads)root.add(new T.Mesh(strip(p.points,p.width),road));
  function loadChunk(chunk){
   const reused=idlePool.take(chunk.id);if(reused){root.add(reused.group);return reused;}
   const group=new T.Group();group.name='Village chunk '+chunk.id;let g=null;
   try{
   const data=terrainCache.read(chunk,'fine');g=terrainGeometry(data);group.add(new T.Mesh(g,ground));
   const bodies=[],roofs=[],bases=[],doors=[];
   for(const p of chunk.plots){
    const base=Math.min(...[-1,1].flatMap(sx=>[-1,1].map(sz=>height(p.x+sx*p.width/2,p.z+sz*p.depth/2))))-.1;
    const foundation=Math.max(.25,p.y-base+.25);
    bases.push(box(p.x,base+foundation/2,p.z,p.width+.35,foundation,p.depth+.35));
    bodies.push(box(p.x,p.y+.15+p.height/2,p.z,p.width,p.height,p.depth));
    roofs.push(box(p.x,p.y+.15+p.height+.8,p.z,(p.width+.8)/Math.SQRT2,1.6,(p.depth+.8)/Math.SQRT2,Math.PI/4));
    const side=Math.sign(p.x);doors.push(box(p.x-side*(p.width/2+.03),p.y+1.15,p.z,.12,2,1.2));
   }
   batch('Foundations',cube,stone,bases,group);batch('Building walls',cube,wall,bodies,group);batch('Hipped roof proxies',roofGeometry,roof,roofs,group);batch('Doors',cube,wood,doors,group);
   root.add(group);return {id:chunk.id,group,geometry:g};
   }catch(error){group.traverse(o=>{if(o.isInstancedMesh)o.dispose?.();});group.clear();if(g){g.dispose();geometries.delete(g);}throw error;}
  }
  function destroyChunk(resource){resource.group.traverse(o=>{if(o.isInstancedMesh)o.dispose?.();});resource.group.clear();resource.geometry.dispose();geometries.delete(resource.geometry);}
  idlePool=createIdleChunkPool(destroyChunk);
  function releaseChunk(resource){root.remove(resource.group);idlePool.put(resource.id,resource);}
  chunkCache=createChunkCache(chunkList,loadChunk,releaseChunk);if(!chunkCache.update(selectVillageChunks(chunkList)))throw Error('Initial village chunk load failed');
 }else{
  floor.side=T.DoubleSide;
  for(const tunnel of layout.tunnels)root.add(new T.Mesh(strip(tunnel.points,tunnel.width),floor));
  const chambers=[],outcrops=[];
  for(const room of layout.rooms){
   chambers.push(box(room.x,-.1,room.z,room.radius,.2,room.radius));
   // Open cutaway, not an enclosed cave mesh: leave entrances unobstructed in review.
   for(let i=0;i<12;i++){const a=i/12*Math.PI*2,x=room.x+Math.cos(a)*(room.radius+1.2),z=room.z+Math.sin(a)*(room.radius+1.2);if(layout.tunnels.some(t=>t.points.slice(1).some((b,i)=>worldSegmentDistance(x,z,t.points[i],b)<t.width/2+1.2)))continue;outcrops.push(box(x,room.ceiling*.23,z,1.1,room.ceiling*.46,1.1,a));}
  }
  batch('Chamber floors',cylinder,floor,chambers);batch('Rock rim proxies',cube,rock,outcrops);
 }
 const piers=[],lintels=[];
 for(const p of layout.portals){for(const dx of [-1.7,1.7])piers.push(box(p.x+dx,p.y+1.6,p.z,.55,3.2,.55));lintels.push(box(p.x,p.y+3.3,p.z,4,.5,.65));}
 batch('Portal piers',cube,stone,piers);batch('Portal lintels',cube,rune,lintels);
 batch('Closed portal barriers',cube,wood,layout.portals.filter(p=>!p.previewTravel).map(p=>box(p.x,p.y+1.45,p.z,4.5,2.9,.8)));
 batch('Preview travel thresholds',cube,rune,layout.portals.filter(p=>p.previewTravel).map(p=>box(p.x,p.y+.15,p.z,4.5,.3,.8)));
 batch('Spawn marker',cylinder,rune,[box(layout.spawn.x,layout.spawn.y+.2,layout.spawn.z,.7,.4,.7)]);
 const counter=createWorldRenderCounter(root);
 let disposed=false;
 return {root,layout,stream(focus=null,profile='medium'){if(disposed||!chunkCache)return false;const ids=selectVillageChunks(chunkList,focus,profile,chunkCache.ids()),before=chunkCache.stats();if(!chunkCache.update(ids))return false;const after=chunkCache.stats();if(before.loads!==after.loads||before.releases!==after.releases){counter.invalidate();updateFar(ids);}return true;},stats(){const chunks=chunkCache?.stats()??null;return {...worldRenderBudget(layout),...counter.read(),geometries:geometries.size,materials:materials.size,chunks,idleChunks:idlePool?.stats()??null,terrainCache:terrainCache?.stats()??null,terrainLOD:chunks?{fine:chunks.resident,coarse:chunkList.length-chunks.resident,fineTriangles:chunks.resident*128,coarseTriangles:farTriangles}:null,disposed};},dispose(){if(disposed)return;disposed=true;counter.invalidate();releaseFar();chunkCache?.dispose();idlePool?.dispose();terrainCache?.dispose();scene.remove(root);root.traverse(o=>{if(o.isInstancedMesh)o.dispose?.();});root.clear();for(const g of geometries)g.dispose();for(const m of materials)m.dispose();geometries.clear();materials.clear();}};
 }catch(error){
  chunkCache?.dispose();idlePool?.dispose();terrainCache?.dispose();scene.remove(root);
  root.traverse(o=>{if(o.isInstancedMesh)o.dispose?.();});root.clear();
  for(const g of geometries)g.dispose();for(const m of materials)m.dispose();
  geometries.clear();materials.clear();throw error;
 }
}

// The village roads end at closed gates. Only the local departure/arrival
// half of an order is shown; the inter-map segment remains abstract.
const cargoGoods=['food','wood','ore','medicine'];
export function villageCargoPoses(layout,orders,hour){
 if(layout?.kind!=='village'||!Array.isArray(orders)||!Number.isFinite(hour))return [];
 const result=[],seen=new Set();
 for(const o of orders){
  if(!o||!cargoGoods.includes(o.good)||!Number.isFinite(o.depart)||!Number.isFinite(o.arrival)||o.arrival<=o.depart||hour<o.depart||hour>=o.arrival)continue;
  const outgoing=o.seller===layout.id;if(!outgoing&&o.buyer!==layout.id)continue;
  const other=outgoing?o.buyer:o.seller,portal=layout.portals.find(p=>p.id===o.road&&p.to===other&&p.x===0&&Math.abs(p.z)===44);
  if(!portal)continue;
  const progress=(hour-o.depart)/(o.arrival-o.depart);
  if(outgoing?progress>=.5:progress<.5)continue;
  const key=o.road+':'+o.good;if(seen.has(key))continue;seen.add(key);
  const f=outgoing?progress*2:(progress-.5)*2,side=Math.sign(portal.z),slot=cargoGoods.indexOf(o.good),near=3+slot*2.7,far=39-slot*2.7;
  const z=side*(outgoing?near+(far-near)*f:far-(far-near)*f),direction=outgoing?side:-side,x=direction*1.1;
  result.push({id:key,x,y:worldSurfaceHeight(layout,x,z),z,yaw:direction>0?0:Math.PI,good:o.good,amount:o.amount,outgoing,progress});
  if(result.length>=8)break;
 }
 return result;
}
export function createVillageCargoReview(T,scene,layout){
 if(layout?.kind!=='village')return null;
 const root=new T.Group();root.name='Local shipment review';const owned=[],own=v=>(owned.push(v),v);
 let disposed=false,active=0,visiblePoses=[];
 function dispose(){if(disposed)return;disposed=true;scene.remove(root);root.clear();for(const v of owned.reverse())v.dispose();owned.length=0;active=0;visiblePoses=[];}
 try{
  const cube=own(new T.BoxGeometry(1,1,1)),wheel=own(new T.CylinderGeometry(.43,.43,.18,10)),head=own(new T.SphereGeometry(.17,8,6)),body=own(new T.CapsuleGeometry(.22,.53,3,6));
  const mat=(color)=>own(new T.MeshStandardMaterial({color,roughness:.85}));
  const wood=mat(0x765034),dark=mat(0x382f29),cloth=mat(0xffffff),skin=mat(0xbba38b),coat=mat(0x9b7353);
  const mesh=(g,m,n)=>{const v=own(new T.InstancedMesh(g,m,n));v.count=0;v.frustumCulled=false;root.add(v);return v;};
  const bed=mesh(cube,wood,8),wheels=mesh(wheel,dark,32),load=mesh(cube,cloth,8),merchant=mesh(body,coat,8),faces=mesh(head,skin,8);
  const tmp=new T.Object3D(),color=new T.Color(),colors={food:0xc5a453,wood:0x926d45,ore:0x808a92,medicine:0x709e7a};
  function place(mesh,index,p,dx,dy,dz,sx,sy,sz,roll=0){
   const c=Math.cos(p.yaw),s=Math.sin(p.yaw);
   tmp.position.set(p.x+dx*c+dz*s,p.y+dy,p.z-dx*s+dz*c);tmp.rotation.set(0,p.yaw,roll);tmp.scale.set(sx,sy,sz);tmp.updateMatrix();mesh.setMatrixAt(index,tmp.matrix);
  }
  function update(orders,hour){
   if(disposed)return;
   const poses=villageCargoPoses(layout,orders,hour);visiblePoses=poses;active=poses.length;
   bed.count=load.count=merchant.count=faces.count=active;wheels.count=active*4;
   poses.forEach((p,i)=>{
    place(bed,i,p,0,.64,0,1.22,.27,1.65);
    place(load,i,p,0,1.05,0,.9,.48+Math.min(8,p.amount)*.035,1.12);load.setColorAt(i,color.setHex(colors[p.good]));
    let j=i*4;for(const x of [-.66,.66])for(const z of [-.55,.55])place(wheels,j++,p,x,.45,z,1,1,1,Math.PI/2);
    place(merchant,i,p,0,.63,1.48,1,1,1);place(faces,i,p,0,1.27,1.48,1,1,1);
   });
   for(const m of [bed,wheels,load,merchant,faces])m.instanceMatrix.needsUpdate=true;
   if(load.instanceColor)load.instanceColor.needsUpdate=true;
  }
  function nearby(player,id=null){
   if(disposed||!Number.isFinite(player?.x)||!Number.isFinite(player?.z))return null;
   const candidates=visiblePoses.map(p=>({id:'merchant:'+p.id,d:Math.hypot(p.x-player.x,p.z+Math.cos(p.yaw)*1.48-player.z)})).filter(p=>p.d<=2.5&&(!id||p.id===id)).sort((a,b)=>a.d-b.d||a.id.localeCompare(b.id));
   return candidates[0]?.id??null;
  }
  scene.add(root);return {update,nearby,stats:()=>({active,capacity:8,batches:5}),dispose};
 }catch(error){dispose();throw error;}
}

export function createCaveEncounterReview(T,scene,encounter){
 if(!encounter)return null;
 const root=new T.Group();root.name='Cave combat proxies';const owned=[],own=v=>(owned.push(v),v);let disposed=false;
 function dispose(){if(disposed)return;disposed=true;scene.remove(root);root.clear();for(const r of owned.reverse())r.dispose();}
 try{
  const geom=own(new T.SphereGeometry(.85,12,8)),lootGeo=own(new T.OctahedronGeometry(.35)),normal=own(new T.MeshStandardMaterial({color:0x9b4e3c})),warn=own(new T.MeshStandardMaterial({color:0xffa232,emissive:0x552200})),lootMat=own(new T.MeshStandardMaterial({color:0x83e9c2,emissive:0x174938}));
  const meshes=encounter.stats().enemies.map(e=>{const body=new T.Mesh(geom,normal),loot=new T.Mesh(lootGeo,lootMat);body.position.set(e.x,.85,e.z);loot.position.set(e.x,.4,e.z);if(e.maxHP===100)body.scale.setScalar(1.4);root.add(body,loot);return {body,loot};});
  function update(){if(disposed)return;encounter.stats().enemies.forEach((e,i)=>{const {body,loot}=meshes[i];body.position.set(e.x,.85,e.z);body.rotation.y=e.yaw;loot.position.set(e.x,.4,e.z);body.visible=e.hp>0;body.material=e.phase==='warn'?warn:normal;loot.visible=!e.hp&&!e.collected;});}
  update();scene.add(root);return {update,dispose};
 }catch(error){dispose();throw error;}
}
