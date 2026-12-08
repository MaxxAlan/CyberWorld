// Session-local breakable training targets; never affects quest objects.
export function createDurability(ids,max=3){
 const health=new Map(ids.map(id=>[id,max]));
 function hit(ids){
  const broken=[];
  for(const id of new Set(ids)){
   const hp=health.get(id);
   if(!(hp>0))continue;
   health.set(id,hp-1);if(hp===1)broken.push(id);
  }
  return broken;
 }
 return {hit,reset(){for(const id of health.keys())health.set(id,max);},alive:id=>!health.has(id)||health.get(id)>0,stats:()=>({targets:health.size,destroyed:[...health.values()].filter(v=>v===0).length,health:Object.fromEntries(health)})};
}
export function createDestruction(T,scene,entries){
 const anchors=entries.filter(({o})=>/^(Drill dummy \| torso|Practice target \| (straw effigy|body))$/.test(o.name));
 const groups=new Map(anchors.map(({id,o})=>[id,{origin:o.position.clone(),members:[]}]));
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
 const health=createDurability([...groups.keys()]);
 const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
 const capacity=48,particles=[];
 const geometry=new T.BoxGeometry(.085,.085,.085),material=new T.MeshStandardMaterial({color:0x9c7850,roughness:.86});
 const debris=new T.InstancedMesh(geometry,material,capacity),dummy=new T.Object3D();
 debris.count=0;debris.frustumCulled=false;scene.add(debris);
 function alive(id){return health.alive(membership.get(id));}
 function hit(hits){
  const broken=health.hit(hits.map(h=>membership.get(h.id)).filter(Boolean));
  for(const id of broken){
   const g=groups.get(id);
   for(const e of g.members)e.o.visible=false;
   if(!reduced)for(let i=0;i<8;i++){
    if(particles.length>=capacity)particles.shift();
    const a=i*2.39996;
    particles.push({p:g.origin.clone(),v:new T.Vector3(Math.cos(a)*(1.2+i%3*.4),1.7+i%4*.45,Math.sin(a)*(1.2+i%3*.4)),age:0});
   }
  }
  return broken.map(id=>({id,point:groups.get(id).origin.toArray()}));
 }
 function step(dt,terrain){
  for(let i=particles.length-1;i>=0;i--){
   const d=particles[i];d.age+=dt;if(d.age>=1.6){particles.splice(i,1);continue;}
   d.v.y-=9.81*dt;d.p.addScaledVector(d.v,dt);
   const floor=terrain(d.p.x,d.p.z)+.05;
   if(d.p.y<floor){d.p.y=floor;d.v.y=Math.abs(d.v.y)*.25;d.v.x*=.7;d.v.z*=.7;}
  }
  debris.count=particles.length;
  particles.forEach((d,i)=>{dummy.position.copy(d.p);dummy.rotation.set(d.age*3+i,d.age*4,d.age*2);dummy.scale.setScalar(Math.min(1,(1.6-d.age)*3));dummy.updateMatrix();debris.setMatrixAt(i,dummy.matrix);});
  debris.instanceMatrix.needsUpdate=true;
 }
 function reset(){health.reset();for(const g of groups.values())for(const e of g.members)e.o.visible=true;particles.length=0;debris.count=0;}
 return {alive,groupKey:id=>membership.get(id)??id,hit,step,reset,stats:()=>({...health.stats(),debris:particles.length}),dispose(){reset();scene.remove(debris);geometry.dispose();material.dispose();}};
}
