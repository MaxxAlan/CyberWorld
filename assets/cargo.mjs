import {entryCargoPose,entryCargoKey,entryCargoAvoidance} from './rules.mjs';

// Pooled low-poly carts, with no per-frame mesh allocation and no physics claim.
// Separate travel lanes keep opposite directions visually distinct.
export function createCargoReview(T,scene,terrainHeight,limit=12){
 const capacity=Math.max(1,Math.min(12,Math.floor(limit)||12)),poses=new Map(),lanes=new Map(),parts=[];
 const add=(name,geometry,color,count)=>{
  const material=new T.MeshStandardMaterial({color,roughness:.88,metalness:.05});
  const mesh=new T.InstancedMesh(geometry,material,capacity*count);
  mesh.name='Cargo caravan | '+name;mesh.count=0;mesh.frustumCulled=false;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);scene.add(mesh);
  parts.push(mesh);return mesh;
 };
 const wood=add('timber frame',new T.BoxGeometry(1,1,1),0x694936,3);
 const crates=add('bound supply crates',new T.BoxGeometry(1,1,1),0xad8b55,2);
 const wheels=add('iron-rim wheels',new T.CylinderGeometry(.32,.32,.12,12),0x36332f,4);
 const spokes=add('wheel spokes',new T.BoxGeometry(1,1,1),0xbb9866,8);
 const clothing=add('merchant robe',new T.CylinderGeometry(.22,.31,.65,8),0x627a69,1);
 const heads=add('merchant head',new T.SphereGeometry(.17,8,6),0xc09a78,1);
 const legs=add('merchant boots',new T.BoxGeometry(1,1,1),0x41372f,2);
 const obj=new T.Object3D();
 let report={active:0,visible:0,paused:0,drawCalls:0,capacity,poses:[]};
 function put(mesh,index,p,x,y,z,sx,sy,sz,rx=0,ry=0,rz=0){
  const side=p.yaw===0?1:-1;
  obj.position.set(p.x+x*side,p.ground+y,p.z+z*side);
  obj.rotation.set(rx,ry+p.yaw,rz);obj.scale.set(sx,sy,sz);obj.updateMatrix();
  mesh.setMatrixAt(index,obj.matrix);
 }
 function step(cargo,minute,weather,player,dt,priority=null){
  const active=new Set(),candidates=[];
  for(const item of cargo){
   const key=entryCargoKey(item);
   active.add(key);
   const p=entryCargoPose(item,minute,weather,poses.get(key));
   if(!p)continue;poses.set(key,p.progress);
   p.x=entryCargoAvoidance(p,player,lanes.get(key)??p.x,dt);lanes.set(key,p.x);
   candidates.push({...p,id:key,quantity:item.quantity,remaining:item.remaining,range:player?Math.hypot(p.x-player.x,p.z-player.z):0});
  }
  for(const key of poses.keys())if(!active.has(key)){poses.delete(key);lanes.delete(key);}
  candidates.sort((a,b)=>(a.id===priority?-1:0)-(b.id===priority?-1:0)||a.range-b.range||a.id.localeCompare(b.id));
  const visible=candidates.slice(0,capacity);
  for(let i=0;i<visible.length;i++){
   const p=visible[i];p.ground=terrainHeight(p.x,p.z);
   put(wood,i*3,p,0,.47,0,1.25,.16,1.6);
   put(wood,i*3+1,p,0,.48,1.05,.14,.14,.65);
   put(wood,i*3+2,p,0,.60,-.67,1.18,.20,.12);
   for(let j=0;j<2;j++)put(crates,i*2+j,p,0,j===0?.82:.8,j===0?-.28:.36,j<p.quantity?.80:0,j<p.quantity?.52:0,j<p.quantity?.56:0);
   const angle=p.distance/.32;
   let k=0;
   for(const x of [-.66,.66])for(const z of [-.54,.54]){
    put(wheels,i*4+k,p,x,.32,z,1,1,1,0,0,Math.PI/2);
    put(spokes,i*8+k*2,p,x,.32,z,.14,.46,.045,angle,0,0);
    put(spokes,i*8+k*2+1,p,x,.32,z,.14,.46,.045,angle+Math.PI/2,0,0);
    k++;
   }
   const stride=p.paused||p.remaining===0?0:Math.sin(p.distance*5)*.14;
   put(clothing,i,p,0,1.0,1.55,1,1,1);
   put(heads,i,p,0,1.49,1.55,1,1,1);
   put(legs,i*2,p,-.12,.30,1.55+stride,.13,.54,.16);
   put(legs,i*2+1,p,.12,.30,1.55-stride,.13,.54,.16);
  }
  const counts=[3,2,4,8,1,1,2];
  parts.forEach((mesh,i)=>{mesh.count=visible.length*counts[i];mesh.instanceMatrix.needsUpdate=true;});
  report={active:candidates.length,visible:visible.length,paused:candidates.filter(p=>p.paused).length,drawCalls:visible.length?parts.length:0,capacity,poses:visible.map(({id,x,z,progress,paused,remaining})=>({id,x,z,progress,paused,remaining}))};
 }
 return {step,stats:()=>({...report,poses:report.poses.map(p=>({...p}))}),dispose(){for(const mesh of parts){scene.remove(mesh);mesh.dispose?.();mesh.geometry.dispose();mesh.material.dispose();}poses.clear();lanes.clear();}};
}

// One reusable ambush proxy and its attack warning. No physics collider.
function createCargoThreatProxy(T,scene,terrainHeight){
 const root=new T.Group();root.name='Caravan ambush | enemy proxy';scene.add(root);
 const dark=new T.MeshStandardMaterial({color:0x343e40,roughness:.9});
 const eyes=new T.MeshBasicMaterial({color:0xe49b52});
 const bodyGeometry=new T.SphereGeometry(1,10,8),legGeometry=new T.BoxGeometry(1,1,1);
 function part(geometry,material,x,y,z,sx,sy,sz){const mesh=new T.Mesh(geometry,material);mesh.position.set(x,y,z);mesh.scale.set(sx,sy,sz);root.add(mesh);return mesh;}
 part(bodyGeometry,dark,0,.62,0,.46,.46,.73);
 part(bodyGeometry,dark,0,.82,.59,.31,.32,.34);
 for(const x of [-.17,.17])part(bodyGeometry,eyes,x,.91,.85,.065,.065,.065);
 const legs=[];for(const x of [-.28,.28])for(const z of [-.39,.39])legs.push(part(legGeometry,dark,x,.24,z,.16,.48,.16));
 const ring=new T.Mesh(new T.RingGeometry(1.32,1.43,32),new T.MeshBasicMaterial({color:0xff9344,transparent:true,opacity:.65,side:T.DoubleSide,depthWrite:false}));
 ring.rotation.x=-Math.PI/2;ring.position.y=.05;root.add(ring);root.visible=false;
 function step(enemy,seconds){
  root.visible=!!enemy;if(!enemy)return;
  root.position.set(enemy.x,terrainHeight(enemy.x,enemy.z),enemy.z);root.rotation.y=enemy.yaw;root.scale.setScalar(enemy.role==='flanker'?.82:1);
  ring.visible=enemy.phase==='warn';
  legs.forEach((leg,i)=>{leg.rotation.x=['chase','patrol','return'].includes(enemy.phase)?Math.sin(seconds*(enemy.phase==='patrol'?4:10)+i*Math.PI*.75)*.42:0;});
 }
 return {step,dispose(){scene.remove(root);bodyGeometry.dispose();legGeometry.dispose();ring.geometry.dispose();ring.material.dispose();dark.dispose();eyes.dispose();}};
}

// Fixed-size proxy pool, indexed by stable encounter slot.
export function createCargoThreatReview(T,scene,terrainHeight,count=3){
 const proxies=Array.from({length:Math.max(1,Math.min(3,count))},()=>createCargoThreatProxy(T,scene,terrainHeight));
 return {step(enemies,seconds){for(let i=0;i<proxies.length;i++)proxies[i].step(enemies.find(e=>e.slot===i)??null,seconds);},dispose(){for(const p of proxies)p.dispose();}};
}

// Reusable guard proxy: armour, shield, sword and two independently posed legs.
export function createCargoGuardReview(T,scene,terrainHeight){
 const root=new T.Group();root.name='Caravan guard | escort proxy';root.visible=false;scene.add(root);
 const armor=new T.MeshStandardMaterial({color:0x355f56,roughness:.62,metalness:.25}),steel=new T.MeshStandardMaterial({color:0xa9b3ac,roughness:.45,metalness:.55}),skin=new T.MeshStandardMaterial({color:0xc39b7a,roughness:.9}),cloth=new T.MeshStandardMaterial({color:0x46392f,roughness:.95});
 const box=new T.BoxGeometry(1,1,1),sphere=new T.SphereGeometry(1,10,8);
 function part(geometry,material,x,y,z,sx,sy,sz){const o=new T.Mesh(geometry,material);o.position.set(x,y,z);o.scale.set(sx,sy,sz);root.add(o);return o;}
 part(box,armor,0,1.05,0,.48,.65,.31);part(sphere,skin,0,1.52,0,.17,.20,.17);part(sphere,steel,0,1.66,-.015,.19,.13,.19);
 const shield=part(box,armor,-.36,1.05,.24,.35,.52,.12),sword=part(box,steel,.37,.92,.25,.08,.71,.045);
 part(box,armor,-.33,1.2,0,.18,.3,.18);part(box,armor,.33,1.2,0,.18,.3,.18);
 const legs=[part(box,cloth,-.13,.36,0,.18,.66,.21),part(box,cloth,.13,.36,0,.18,.66,.21)];
 let previous=null,walk=0;
 function step(guard,dt){
  root.visible=!!guard;if(!guard){previous=null;return;}
  if(previous)walk+=Math.min(.6,Math.hypot(guard.x-previous.x,guard.z-previous.z))*5;
  const moving=previous&&Math.hypot(guard.x-previous.x,guard.z-previous.z)>.001;
  previous={x:guard.x,z:guard.z};
  root.position.set(guard.x,terrainHeight(guard.x,guard.z),guard.z);root.rotation.y=guard.yaw;
  legs.forEach((leg,i)=>{leg.rotation.x=moving?Math.sin(walk+i*Math.PI)*.28:0;});
  shield.position.z=guard.phase==='block'?.43:.24;
  sword.rotation.x=guard.phase==='assist'?1.2:-.15;
 }
 return {step,dispose(){scene.remove(root);box.dispose();sphere.dispose();for(const material of [armor,steel,skin,cloth])material.dispose();}};
}
