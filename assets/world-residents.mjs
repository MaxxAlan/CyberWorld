import {worldWalkable,worldSurfaceHeight,worldFindPath,moveWorldActor} from './world-navigation.mjs';
import {createVillageKnowledge,villageDialogue,VILLAGE_OFFLINE_CAP_MINUTES} from './world-knowledge.mjs';
import {worldInterest} from './world-streaming.mjs';
// Local preview identities are deliberately not server population addresses.
export const VILLAGE_REVIEW_RESIDENTS=24;
const roles=['resident','artisan','merchant','healer','guard'];
const roleFor=kind=>({workshop:'artisan',market:'merchant',clinic:'healer',storehouse:'guard'}[kind]??'resident');
function door(layout,p,index){
 const side=Math.sign(p.x)||1,x=p.x-side*(p.width/2+1.15),z=p.z+(index%3-1)*.6;
 return worldWalkable(layout,x,z)?{x,z}:{x:0,z:p.z};
}
export function villageSchedule(minute,index){
 const hour=((minute%1440+1440)%1440)/60,offset=(index%4)*.25;
 return hour<6+offset||hour>=21+offset?'rest':hour<8+offset?'market':hour<12+offset?'work':hour<13+offset?'market':hour<17+offset?'work':'social';
}
export function createVillageResidents(layout){
 if(layout?.kind!=='village')return null;
 const houses=layout.plots.filter(p=>p.kind==='house'),workplaces=layout.plots.filter(p=>p.kind!=='house'),markets=layout.plots.filter(p=>p.kind==='market');
 const actors=Array.from({length:VILLAGE_REVIEW_RESIDENTS},(_,i)=>{
  const home=houses[i%houses.length],work=workplaces[i%workplaces.length],market=markets[i%markets.length],spawn=door(layout,home,Math.floor(i/houses.length));
  return {id:'preview:'+layout.id+':'+String(i+1).padStart(2,'0'),index:i,role:roleFor(work.kind),homeId:home.id,workId:work.id,home:door(layout,home,Math.floor(i/houses.length)),work:door(layout,work,i),market:door(layout,market,i),social:{x:(i%4-1.5)*1.2,z:(Math.floor(i/4)-2.5)*1.2},x:spawn.x,z:spawn.z,y:worldSurfaceHeight(layout,spawn.x,spawn.z),yaw:0,activity:'rest',path:[],cursor:0,requested:null,retry:0};
 });
 const knowledge=createVillageKnowledge(layout,actors);
 const initialPoses=actors.map(({id,x,z,yaw,activity})=>({id,x,z,yaw,activity}));
 let minute=360,elapsed=0,planCursor=0,plans=0,failed=0,revision=0,interest=null,interestElapsed=1,activeProfile=null,motionUpdates=0;
 function saveData(){return {version:2,layoutVersion:layout.version,map:layout.id,seed:layout.seed,minute:Math.floor(minute),knowledge:knowledge.snapshot(),poses:actors.map(({id,x,z,yaw,activity})=>({id,x,z,yaw,activity}))};}
 function restoreData(raw){
  if(typeof raw!=='string'||raw.length>65536)return false;
  try{
   const data=JSON.parse(raw);
   if(![1,2].includes(data?.version)||data.layoutVersion!==layout.version||data.map!==layout.id||data.seed!==layout.seed||!Number.isSafeInteger(data.minute)||data.minute<360||data.minute>100000000)return false;
   const poses=data.version===1?initialPoses:data.poses;
   if(!Array.isArray(poses)||poses.length!==actors.length)return false;
   const next=new Map(),ids=new Set(actors.map(a=>a.id));
   for(const p of poses){
    if(!p||!ids.has(p.id)||next.has(p.id)||![p.x,p.z,p.yaw].every(Number.isFinite)||Math.abs(p.yaw)>Math.PI||!['rest','work','market','social'].includes(p.activity)||!worldWalkable(layout,p.x,p.z))return false;
    next.set(p.id,p);
   }
   // Validate poses before committing the independently validated knowledge.
   if(!knowledge.restore(data.knowledge,data.minute))return false;
   minute=data.minute;for(const a of actors){const p=next.get(a.id);a.x=p.x;a.z=p.z;a.y=worldSurfaceHeight(layout,p.x,p.z);a.yaw=p.yaw;a.activity=p.activity;a.requested=null;a.path=[];a.cursor=0;a.retry=0;}
   elapsed=0;planCursor=0;interest=null;interestElapsed=1;activeProfile=null;revision=0;return true;
  }catch{return false;}
 }
 function advanceOffline(minutes){
  if(!Number.isSafeInteger(minutes)||minutes<=0)return 0;
  const advanced=Math.min(minutes,VILLAGE_OFFLINE_CAP_MINUTES,100000000-Math.floor(minute));
  if(advanced<=0)return 0;
  minute=Math.min(100000000,minute+advanced);
  for(const a of actors){a.activity=villageSchedule(minute,a.index);a.requested=null;a.path=[];a.cursor=0;a.retry=0;}
  elapsed=0;planCursor=0;interest=null;interestElapsed=1;activeProfile=null;return advanced;
 }
 function step(dt,focus=null,profile='medium'){
  const h=Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0));minute=Math.min(100000000,minute+h*3);elapsed+=h;interestElapsed+=h;
  const focused=Number.isFinite(focus?.x)&&Number.isFinite(focus?.z);
  if(!focused)interest=null;else if(!interest||interestElapsed>=.2||activeProfile!==profile){interest=worldInterest(actors,focus,profile,interest?.levels);interestElapsed=0;activeProfile=profile;}
  // Limit expensive path searches to one per 120 ms, round-robin.
  if(elapsed>=.12){
   elapsed-=.12;
   for(let n=0;n<actors.length;n++){
    const a=actors[planCursor++%actors.length],activity=villageSchedule(minute,a.index);
    if(interest?.levels.get(a.id)==='hidden')continue;
    if(a.requested===activity&&(a.path.length||a.retry>0))continue;
    a.requested=activity;a.activity=activity;
    const target=activity==='rest'?a.home:a[activity],path=worldFindPath(layout,a,target,{maxExpanded:4000});
    plans++;a.path=path?.points??[];a.cursor=1;a.retry=path?0:4;if(!path)failed++;break;
   }
  }
  for(const a of actors){
   a.retry=Math.max(0,a.retry-h);
   if(interest?.levels.get(a.id)==='hidden')continue;
   motionUpdates++;
   const target=a.path[a.cursor];if(!target)continue;
   const dx=target.x-a.x,dz=target.z-a.z,d=Math.hypot(dx,dz);
   if(d<.12){a.cursor++;continue;}
   const speed=Math.min(1.45/4.5,d/Math.max(.00001,4.5*h)),next=moveWorldActor(layout,a,dx/d*speed,dz/d*speed,h);
   if(next.blocked&&Math.hypot(next.x-a.x,next.z-a.z)<.001){a.path=[];a.cursor=0;a.retry=2;continue;}
   a.yaw=Math.atan2(next.x-a.x,next.z-a.z);a.x=next.x;a.z=next.z;a.y=next.y;
  }
 }
 function snapshot(){return actors.map(a=>({id:a.id,role:a.role,x:a.x,y:a.y,z:a.z,yaw:a.yaw,activity:a.activity,moving:a.cursor<a.path.length}));}
 function nearby(player){if(!Number.isFinite(player?.x)||!Number.isFinite(player?.z))return null;const candidates=actors.map(a=>({a,d:Math.hypot(a.x-player.x,a.z-player.z)})).filter(v=>v.d<=2.5).sort((a,b)=>a.d-b.d||a.a.id.localeCompare(b.a.id));return candidates[0]?.a.id??null;}
 function talk(player,id,topic='greet',locale='en'){const a=actors.find(a=>a.id===id);if(!a||!Number.isFinite(player?.x)||!Number.isFinite(player?.z)||Math.hypot(a.x-player.x,a.z-player.z)>2.5)return null;if(topic==='greet'&&knowledge.greet(id,minute))revision++;return villageDialogue(knowledge.context(id),a.activity,topic,locale);}
 function stats(){return {streaming:{active:interest?interest.near.length+interest.far.length:actors.length,hidden:interest?.hidden.length??0,motionUpdates},knowledge:knowledge.stats(),count:actors.length,minute,plans,failed,moving:actors.filter(a=>a.cursor<a.path.length).length,activities:Object.fromEntries(['rest','work','market','social'].map(k=>[k,actors.filter(a=>a.activity===k).length]))};}
 return {step,snapshot,stats,nearby,talk,context:knowledge.context,saveData,restoreData,advanceOffline,revision:()=>revision};
}
export function createVillageResidentReview(T,scene,layout){
 const sim=createVillageResidents(layout);if(!sim)return null;
 const root=new T.Group();root.name='Village resident review proxies';
 const owned=[],own=value=>(owned.push(value),value);let disposed=false;
 function dispose(){if(disposed)return;disposed=true;scene.remove(root);root.clear();for(const value of owned.reverse())value.dispose();owned.length=0;}
 try{
 const count=VILLAGE_REVIEW_RESIDENTS,bodyGeometry=own(new T.CapsuleGeometry(.23,.65,3,6)),headGeometry=own(new T.SphereGeometry(.17,8,6)),bodyMaterial=own(new T.MeshStandardMaterial({roughness:.9})),headMaterial=own(new T.MeshStandardMaterial({color:0xbba38b,roughness:.8}));
 const bodies=own(new T.InstancedMesh(bodyGeometry,bodyMaterial,count)),heads=own(new T.InstancedMesh(headGeometry,headMaterial,count));
 const farGeometry=own(new T.CapsuleGeometry(.25,.9,1,4)),farMaterial=own(new T.MeshStandardMaterial({color:0xffffff,roughness:1})),farBodies=own(new T.InstancedMesh(farGeometry,farMaterial,count));
 bodies.frustumCulled=heads.frustumCulled=farBodies.frustumCulled=false;root.add(bodies,heads,farBodies);
 const colors={resident:0x6b8a75,artisan:0x94704f,merchant:0xc0a05f,healer:0x9ab5a9,guard:0x647287},temp=new T.Object3D(),color=new T.Color();
 let levels=null,visible={near:count,far:0,hidden:0},renderElapsed=1;
 function sync(focus=null,profile='medium'){
  const actors=sim.snapshot(),selection=focus?worldInterest(actors,focus,profile,levels):{near:actors,far:[],hidden:[],levels:null};levels=selection.levels;
  bodies.count=heads.count=selection.near.length;farBodies.count=selection.far.length;
  selection.near.forEach((a,i)=>{temp.position.set(a.x,a.y+.65,a.z);temp.rotation.set(0,a.yaw,0);temp.updateMatrix();bodies.setMatrixAt(i,temp.matrix);bodies.setColorAt(i,color.setHex(colors[a.role]));temp.position.y=a.y+1.32;temp.updateMatrix();heads.setMatrixAt(i,temp.matrix);});
  selection.far.forEach((a,i)=>{temp.position.set(a.x,a.y+.7,a.z);temp.rotation.set(0,a.yaw,0);temp.updateMatrix();farBodies.setMatrixAt(i,temp.matrix);farBodies.setColorAt(i,color.setHex(colors[a.role]));});
  bodies.instanceMatrix.needsUpdate=heads.instanceMatrix.needsUpdate=farBodies.instanceMatrix.needsUpdate=true;if(bodies.instanceColor)bodies.instanceColor.needsUpdate=true;if(farBodies.instanceColor)farBodies.instanceColor.needsUpdate=true;
  visible={near:selection.near.length,far:selection.far.length,hidden:selection.hidden.length};
 }
 sync();scene.add(root);
 return {step(dt,focus,profile){if(disposed)return;sim.step(dt,focus,profile);renderElapsed+=dt;if(renderElapsed>=.066){sync(focus,profile);renderElapsed=0;}},overview(){if(!disposed){sync();renderElapsed=1;}},stats:()=>({...sim.stats(),lod:visible}),nearby:sim.nearby,talk:sim.talk,saveData:sim.saveData,restoreData(raw){if(disposed||!sim.restoreData(raw))return false;sync();renderElapsed=1;return true;},advanceOffline(minutes){if(disposed)return 0;const advanced=sim.advanceOffline(minutes);if(advanced){sync();renderElapsed=1;}return advanced;},revision:sim.revision,dispose};
 }catch(error){dispose();throw error;}
}
