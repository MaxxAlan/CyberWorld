import {createFractureReview} from './fracture.mjs';
// Gameplay tuning values, not measured material constants.
const MATERIALS=Object.freeze({
 straw:Object.freeze({density:0.2,durability:2,color:0xd6b578,debrisColor:0xb79a58,bounce:.12,drag:.55,spread:1.25,lift:1.5,life:1.25,sound:'impactStraw',scale:[.45,1.6,.55]}),
 wood:Object.freeze({density:0.65,durability:3,color:0xcda36b,debrisColor:0x896039,bounce:.26,drag:.68,spread:1.2,lift:1.6,life:1.6,sound:'impactWood',scale:[.55,1.8,.75]}),
 stone:Object.freeze({density:2.4,durability:6,color:0xc6c1b2,debrisColor:0x88847b,bounce:.18,drag:.72,spread:.95,lift:1.35,life:1.8,sound:'impactStone',scale:[1,1,.85]}),
 metal:Object.freeze({density:7.5,durability:5,color:0xffd68b,debrisColor:0x9bafb5,bounce:.43,drag:.79,spread:1.45,lift:1.9,life:1.8,sound:'impactMetal',scale:[1.1,.45,1]})
});
export function materialProfile(kind){return Object.hasOwn(MATERIALS,kind)?MATERIALS[kind]:MATERIALS.wood;}
export function contactMaterial(name){
 if(name==='terrain')return 'stone';
 if(name.includes('straw effigy'))return 'straw';
 if(/plinth|monolith|stone/i.test(name))return 'stone';
 if(name==='Practice target | body'||/torso|glowing weak point|brass lock|binding|sigil/.test(name))return 'metal';
 return 'wood';
}
// Session-local breakable training targets; never affects quest objects.
export function createDurability(ids,max=3){
 const initial=new Map(ids.map(id=>{const n=typeof max==='function'?max(id):max;return [id,Number.isFinite(n)?Math.max(1,Math.floor(n)):3];}));
 const health=new Map(initial);
 function hit(ids){
  const broken=[];
  for(const id of new Set(ids)){
   const hp=health.get(id);
   if(!(hp>0))continue;
   health.set(id,hp-1);if(hp===1)broken.push(id);
  }
  return broken;
 }
 return {hit,reset(){for(const [id,n] of initial)health.set(id,n);},alive:id=>!health.has(id)||health.get(id)>0,stats:()=>({targets:health.size,destroyed:[...health.values()].filter(v=>v===0).length,health:Object.fromEntries(health)})};
}
export function createDestruction(T,scene,entries,materialMode=false,fractureMode=false,volumetric=false,fragmentCollision=false,physicsLOD=false,physicsSleep=false,angularPhysics=false,ccdPhysics=false,voronoiPhysics=false,workerPhysics=false,gpuPhysics=false){
 const fracture=fractureMode?createFractureReview(T,scene,48,volumetric,fragmentCollision,physicsLOD,physicsSleep,angularPhysics,ccdPhysics,voronoiPhysics,workerPhysics,gpuPhysics):null;
 const anchors=entries.filter(({o})=>/^(Drill dummy \| torso|Practice target \| (straw effigy|body))$/.test(o.name));
 const groups=new Map(anchors.map(({id,o})=>[id,{origin:o.position.clone(),members:[],kind:contactMaterial(o.name)}]));
 const membership=new Map();
 for(const e of entries){
  if(!/^(Drill dummy|Practice target) \| /.test(e.o.name)||/\| (base|carved stump)$/.test(e.o.name))continue;
  let best=null,dist=.6;
  for(const a of anchors){
   if(a.o.name.split(' | ')[0]!==e.o.name.split(' | ')[0])continue;
   const d=Math.hypot(a.o.position.x-e.o.position.x,a.o.position.z-e.o.position.z);
   if(d<dist){best=a.id;dist=d;}
  }
  if(best){membership.set(e.id,best);groups.get(best).members.push(e);}
 }
 const health=createDurability([...groups.keys()],id=>materialMode?materialProfile(groups.get(id).kind).durability:3);
 const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
 const capacity=48,particles=[];
 const geometry=new T.BoxGeometry(.085,.085,.085),material=new T.MeshStandardMaterial({color:materialMode?0xffffff:0x9c7850,roughness:.86});
 const debris=new T.InstancedMesh(geometry,material,capacity),dummy=new T.Object3D();
 debris.count=0;debris.frustumCulled=false;scene.add(debris);
 function alive(id){return health.alive(membership.get(id));}
 function hit(hits){
  const broken=health.hit(hits.map(h=>membership.get(h.id)).filter(Boolean));
  for(const id of broken){
   const g=groups.get(id),profile=materialMode?materialProfile(g.kind):null;
   let emitted=0;
   if(fracture)for(const e of g.members)emitted+=fracture.spawn(e.o,materialProfile(g.kind));
   for(const e of g.members)e.o.visible=false;
   if(!reduced&&!emitted)for(let i=0;i<8;i++){
    if(particles.length>=capacity)particles.shift();
    const a=i*2.39996;
    particles.push({p:g.origin.clone(),v:new T.Vector3(Math.cos(a)*((profile?.spread??1.2)+i%3*.4),(profile?.lift??1.7)+i%4*.45,Math.sin(a)*((profile?.spread??1.2)+i%3*.4)),age:0,profile});
   }
  }
  return broken.map(id=>({id,point:groups.get(id).origin.toArray(),kind:groups.get(id).kind}));
 }
 function step(dt,terrain,observer){
  fracture?.step(dt,terrain,observer);
  for(let i=particles.length-1;i>=0;i--){
   const d=particles[i];d.age+=dt;if(d.age>=(d.profile?.life??1.6)){particles.splice(i,1);continue;}
   d.v.y-=9.81*dt;d.p.addScaledVector(d.v,dt);
   const floor=terrain(d.p.x,d.p.z)+.05;
   if(d.p.y<floor){d.p.y=floor;d.v.y=Math.abs(d.v.y)*(d.profile?.bounce??.25);d.v.x*=d.profile?.drag??.7;d.v.z*=d.profile?.drag??.7;}
  }
  debris.count=particles.length;
  particles.forEach((d,i)=>{dummy.position.copy(d.p);dummy.rotation.set(d.age*3+i,d.age*4,d.age*2);const fade=Math.min(1,((d.profile?.life??1.6)-d.age)*3);dummy.scale.set(...(d.profile?.scale??[1,1,1])).multiplyScalar(fade);dummy.updateMatrix();debris.setMatrixAt(i,dummy.matrix);if(materialMode)debris.setColorAt(i,new T.Color(d.profile?.debrisColor??0x9c7850));});
  debris.instanceMatrix.needsUpdate=true;if(debris.instanceColor)debris.instanceColor.needsUpdate=true;
 }
 function reset(){fracture?.reset();health.reset();for(const g of groups.values())for(const e of g.members)e.o.visible=true;particles.length=0;debris.count=0;}
 return {alive,groupKey:id=>membership.get(id)??id,hit,step,reset,stats:()=>({...health.stats(),debris:particles.length,fracture:fracture?.stats()??null,materials:Object.fromEntries([...groups].map(([id,g])=>[id,g.kind]))}),dispose(){reset();fracture?.dispose();scene.remove(debris);geometry.dispose();material.dispose();}};
}
