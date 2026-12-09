// Entry Mission: renderer-independent rules, shared by keyboard and touch.
export const route=[
 {x:0,z:19,limit:22.2}, {x:0,z:32,limit:35.2}, {x:0,z:43,limit:46.2},
 {x:0,z:57,limit:60.2}, {x:0,z:82,limit:85}, {x:2,z:116.8,limit:119},
 {x:2,z:116.8,limit:119}, {x:0,z:129,limit:132.2}, {x:0,z:141,limit:143}
];
// Schematic route projection, in metres; never grants travel or unlocks.
export function entryMapProjection(point,bounds,width,height,padding=12){
 if(!point||![point.x,point.z,bounds?.minX,bounds?.maxX,bounds?.minZ,bounds?.maxZ,width,height,padding].every(Number.isFinite)||bounds.maxX<=bounds.minX||bounds.maxZ<=bounds.minZ||padding<0||width<=2*padding||height<=2*padding)return null;
 const scale=Math.min((width-2*padding)/(bounds.maxX-bounds.minX),(height-2*padding)/(bounds.maxZ-bounds.minZ));
 return {x:width/2+(point.x-(bounds.minX+bounds.maxX)/2)*scale,y:height/2-(point.z-(bounds.minZ+bounds.maxZ)/2)*scale,scale,inside:point.x>=bounds.minX&&point.x<=bounds.maxX&&point.z>=bounds.minZ&&point.z<=bounds.maxZ};
}
export function entryMapGuide(run,markers,selection='objective',yaw=0){
 if(!run||!Number.isFinite(run.x)||!Number.isFinite(run.z)||!Array.isArray(markers))return null;
 const allowed=['objective','quest','district','merchant','caravan','habitat','loot','checkpoint'];
 const target=selection==='objective'?markers.find(p=>p.kind==='objective'):markers.find(p=>allowed.includes(p.kind)&&JSON.stringify([p.kind,p.id])===selection);
 if(!target||!Number.isFinite(target.x)||!Number.isFinite(target.z))return null;
 const dx=target.x-run.x,dz=target.z-run.z,distance=Math.hypot(dx,dz),bearing=Math.atan2(dx,dz);
 const relative=Math.atan2(Math.sin(bearing-(Number.isFinite(yaw)?yaw:0)),Math.cos(bearing-(Number.isFinite(yaw)?yaw:0)));
 return {id:target.id,kind:target.kind,x:target.x,z:target.z,distance,bearing,relative,arrived:distance<=2};
}
export function entryMapMarkers(run,{npcs=[],caravans=[],quest=null,habitats=false,loot=[]}={}){
 const limit=run.open?153:route[run.step]?.limit??0,markers=[];
 const add=(id,kind,x,z,extra={})=>{if(Number.isFinite(x)&&Number.isFinite(z)&&z>=4&&z<=limit)markers.push({id,kind,x,z,...extra});};
 for(const district of ENTRY_TERRITORIES)add(district.id,'district',0,district.z);
 for(let i=0;i<route.length;i++)if(i<=run.step)add('story-'+i,i===run.step?'objective':'checkpoint',route[i].x,route[i].z,{step:i});
 for(const npc of npcs.slice(0,200))add(npc.id,npc.occupation==='merchant'?'merchant':'npc',npc.x,npc.z);
 for(const cargo of caravans.slice(0,12))add(cargo.id,'caravan',cargo.x,cargo.z);
 if(habitats&&run.blade)for(const home of ENTRY_HABITATS)add(home.id,'habitat',home.x,home.z,{radius:home.radius});
 for(const drop of loot.slice(0,3))if(run.blade)add(drop.id,'loot',drop.x,drop.z);
 if(quest?.status==='active'&&Array.isArray(quest.target))add(quest.id,'quest',quest.target[0],quest.target[1]);
 if(quest?.status==='ready'){const npc=npcs.find(n=>n.id===quest.issuer);if(npc)add(quest.id,'quest',npc.x,npc.z);}
 add('player','player',run.x,run.z);
 return {limit,markers};
}
export const makeRun=()=>({x:0,z:6,step:0,hp:100,vocation:null,blade:false,seal:false,offer:null,reward:null,open:false,complete:false,choice:null,fight:null,lesson:null,notes:null,dodge:0,attack:0,guard:0,impact:null});
export const near=r=>Math.hypot(r.x-route[r.step].x,r.z-route[r.step].z)<(r.step===4?3.2:4);
function advance(r){r.step=Math.min(8,r.step+1);r.fight=null;r.lesson=null;r.choice=null;r.notes=null;}
export function interact(r){
 if(!near(r)||r.complete||r.open||r.choice||r.fight||r.lesson)return false;
 switch(r.step){
 case 0:r.vocation='warrior';advance(r);break;
 case 1:r.fight={kind:'wraith',hp:null,phase:'rest',timer:.7,round:0,hit:false};break;
 case 2:r.blade=true;advance(r);break;
 case 3:r.lesson={attack:false,dodge:false};break;
 case 4:if(!r.blade)return false;r.fight={kind:'boss',hp:100,phase:'rest',timer:.7,round:0,hit:false};break;
 case 5:r.choice='offer';break;
 case 7:r.lesson={attack:false,dodge:false,guard:false};break;
 case 8:if(!r.seal)return false;r.open=true;break;
 default:return false;
 }
 return true;
}
export function choose(r,pick){
 if(r.step===5&&r.choice==='offer'&&['accept','ignore'].includes(pick)){
  r.offer=pick;advance(r);
  if(pick==='ignore')advance(r);else r.choice='reward';
  return true;
 }
 if(r.step===6&&r.choice==='reward'&&!r.reward&&['gold','plan','memory'].includes(pick)){r.reward=pick;advance(r);return true;}
 if(r.step===7&&pick==='skip'){advance(r);return true;}
 return false;
}
export function action(r,kind){
 if(r.complete||r.choice)return false;
 if(kind==='dodge'){if(r.dodge>0)return false;r.dodge=.55;}
 else if(kind==='attack'&&r.blade){if(r.attack>0)return false;r.attack=.28;}
 else if(kind==='guard'){if(r.guard>0)return false;r.guard=.65;}
 else return false;
 if(r.lesson&&Object.hasOwn(r.lesson,kind)){
  r.lesson[kind]=true;if(Object.values(r.lesson).every(Boolean))advance(r);
  return true;
 }
 const f=r.fight;
 if(!f)return kind!=='guard';
 if(kind==='dodge'&&f.phase==='warn'){f.evade=true;return true;}
 if(kind==='guard'&&f.phase==='warn'){f.guarded=true;return true;}
 if(kind==='attack'&&f.kind==='boss'&&f.phase==='open'&&!f.hit&&Math.hypot(r.x-route[4].x,r.z-route[4].z)<6){
  f.hit=true;f.hp=Math.max(0,f.hp-25);
  if(!f.hp){r.seal=true;advance(r);}
  return true;
 }
 return false;
}
export function tick(r,dt){
 r.dodge=Math.max(0,r.dodge-dt);r.attack=Math.max(0,r.attack-dt);r.guard=Math.max(0,r.guard-dt);
 const f=r.fight;if(!f||r.complete)return;
 f.timer-=dt;if(f.timer>0)return;
 if(f.phase==='rest'){
  Object.assign(f,{phase:'warn',timer:1.35,evade:false,guarded:false,hit:false});
 }else if(f.phase==='warn'){
  if(!f.evade&&r.dodge<=0){
   const guarded=Boolean(f.guarded||r.guard>0),damage=guarded?12:34;
   r.hp=Math.max(0,r.hp-damage);
   r.impact={damage,guarded,lethal:r.hp===0};
   if(!r.hp){r.hp=100;r.fight=null;r.x=route[r.step].x;r.z=route[r.step].z-3;r.notes='retry';r.attack=r.dodge=r.guard=0;return;}
  }
  Object.assign(f,{phase:'open',timer:1.6});f.round++;
 }else if(f.kind==='wraith'&&f.round>=2){advance(r);}
 else{Object.assign(f,{phase:'rest',timer:.8});}
}
// Combat presentation derives from the authoritative fight timer. No extra
// timers or damage are introduced by these UI helpers.
export function combatPhaseRemaining(fight){
 if(!fight||!Number.isFinite(fight.timer))return null;
 const duration=fight.phase==='warn'?1.35:fight.phase==='open'?1.6:null;
 return duration===null?null:Math.max(0,Math.min(1,fight.timer/duration));
}
export function bossDamageConfirmed(previousHP,currentHP,previousStep,currentStep){
 if(!Number.isFinite(previousHP)||previousHP<=0)return false;
 if(Number.isFinite(currentHP))return currentHP>=0&&currentHP<previousHP;
 return previousStep===4&&currentStep===5;
}
// With a Y-up view looking toward +Z, screen right points toward -X.
export function cameraVector(side,forward,yaw){
 const unit=Math.hypot(side,forward)||1, c=Math.cos(yaw),s=Math.sin(yaw);
 return {x:(forward*s-side*c)/unit,z:(forward*c+side*s)/unit};
}
// Follow camera review: bounded zoom and near-side gate clearance.
export const CAMERA_HOME=4.1;
export function cameraZoom(distance,delta){
 const base=Number.isFinite(distance)?distance:CAMERA_HOME;
 return Math.max(2.6,Math.min(6,base+(Number.isFinite(delta)?delta:0)));
}
export function followCameraFrame(z,yaw,distance=CAMERA_HOME){
 const zoom=cameraZoom(distance,0);
 const gateMinZ=z>145.35&&z<149.3?145.30:null;
 const back=gateMinZ===null?zoom:Math.min(zoom,(z-gateMinZ)/Math.max(.8,Math.cos(yaw)));
 return {back,height:2.47+(zoom-CAMERA_HOME)*.18,gateMinZ};
}
export const headingFor=(x,z)=>Math.atan2(x,z);
export function recover(r){
 if(r.complete)return;
 const p=route[r.step];
 r.x=p.x;r.z=Math.max(4,p.z-3);r.hp=100;r.fight=null;r.lesson=null;r.notes=null;
 r.attack=0;r.dodge=0;r.guard=0;r.impact=null;
 // Preserve the current modal if its only valid action is a choice.
}
// Optional inertial locomotion. Inputs and velocity are normalized to the
// existing move() speed cap, leaving collision and route gates authoritative.
export function locomotionVelocity(previous,input,dt,blocked=false){
 if(blocked)return {x:0,z:0};
 const step=Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0));
 const limit=Math.max(1,Math.hypot(input.x,input.z)),x=input.x/limit,z=input.z/limit;
 const active=Math.hypot(x,z)>.001;
 const reverse=previous.x*x+previous.z*z<0;
 const rate=!active?18:reverse?24:12;
 const blend=1-Math.exp(-rate*step);
 let vx=previous.x+(x-previous.x)*blend,vz=previous.z+(z-previous.z)*blend;
 if(!active&&Math.hypot(vx,vz)<.015)return {x:0,z:0};
 return {x:vx,z:vz};
}
// Presentation-only locomotion, driven by actual displacement rather than
// requested input. Hysteresis avoids repeated Idle/Run restarts at low speed.
export function gaitPresentation(previous,speed,dt,blocked=false){
 if(blocked)return {moving:false,speed:0};
 const target=Math.max(0,Math.min(6,Number.isFinite(speed)?speed:0));
 const prior=Math.max(0,Math.min(6,Number.isFinite(previous?.speed)?previous.speed:0));
 const step=Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0));
 const moving=target>=(previous?.moving?.12:.28);
 const blend=1-Math.exp(-(target>prior?16:24)*step);
 return {moving,speed:moving?prior+(target-prior)*blend:0};
}
// Shortest angular turn, stable across refresh rates and the +/-pi seam.
export function turnHeading(current,target,dt){
 const from=Number.isFinite(current)?current:0,to=Number.isFinite(target)?target:from;
 const step=Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0));
 const delta=Math.atan2(Math.sin(to-from),Math.cos(to-from));
 return from+delta*(1-Math.exp(-15*step));
}
// Capture a normalized world-space roll direction at dodge initiation.
// Neutral input keeps the existing in-place evade.
export function dodgeDirection(input){
 if(!input||!Number.isFinite(input.x)||!Number.isFinite(input.z))return {x:0,z:0};
 const length=Math.hypot(input.x,input.z);
 return length>.001?{x:input.x/length,z:input.z/length}:{x:0,z:0};
}
// Move through the authoritative route constraints in small substeps.
// The roll consumes only the active portion of the existing dodge timer.
export function moveDodge(r,direction,dt){
 const seconds=Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0,Number.isFinite(r.dodge)?r.dodge:0));
 const dir=dodgeDirection(direction);
 if(seconds===0||r.choice||r.complete||r.hp<=0)return;
 const count=Math.max(1,Math.ceil(seconds/.025));
 for(let i=0;i<count;i++)move(r,dir.x,dir.z,seconds*1.2/count);
}
export function move(r,dx,dz,dt){
 if(r.complete||r.choice)return;
 const speed=6*dt/Math.max(1,Math.hypot(dx,dz)),limit=r.open?153:route[r.step].limit;
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 const blocked=(x,z)=>Math.abs(z-145)<.94&&Math.abs(x)>2.7&&Math.abs(x)<4.1;
 const z=clamp(r.z+dz*speed,4,limit);
 if(!blocked(r.x,z))r.z=z;
 const lane=r.open?3.3:r.step===0?16.4:r.z<30?3.1:r.z<108?3.8:6;
 const x=clamp(r.x+dx*speed,-lane,lane);
 if(!blocked(x,r.z))r.x=x;
 if(r.open&&r.z>148)r.complete=true;
}

// Checkpoints store earned progress only. Live combat timers, partial training,
// HP, pose and camera are deliberately reset on resume.
export const SAVE_KEY='cyberworld.entry.save.v1';
const REWARDS=['gold','plan','memory'];
export function saveData(r){
 return {v:1,step:r.step,offer:r.offer,reward:r.reward,open:r.open,complete:r.complete};
}
export function readSave(raw){
 try{
  const s=JSON.parse(raw);
  if(!s||s.v!==1||!Number.isInteger(s.step)||s.step<0||s.step>8||
     typeof s.open!=='boolean'||typeof s.complete!=='boolean')return null;
  if(s.step<6&&(s.offer!==null||s.reward!==null))return null;
  if(s.step===6&&(s.offer!=='accept'||s.reward!==null))return null;
  if(s.step>=7&&!((s.offer==='ignore'&&s.reward===null)||(s.offer==='accept'&&REWARDS.includes(s.reward))))return null;
  if((s.open&&s.step!==8)||(s.complete&&!s.open))return null;
  return saveData(s);
 }catch{return null;}
}
export function resumeRun(s){
 const r=makeRun();
 if(!s||!s.step)return r;
 Object.assign(r,{step:s.step,vocation:'warrior',blade:s.step>=3,seal:s.step>=5,
                  offer:s.offer,reward:s.reward,open:s.open,complete:s.complete});
 if(s.step===6)r.choice='reward';
 if(r.complete){r.x=0;r.z=149;}else recover(r);
 return r;
}

// A checkpoint is committed only after the storage operation succeeds.
// Retry the same failed payload at most once per interval, but allow a
// lifecycle flush or newly earned progress to attempt immediately.
export function createCheckpointWriter(write,initial=null,clock=()=>performance.now(),retryMs=2000){
 let committed=initial,pending=initial,nextRetry=0,writes=0,failures=0,status='unchanged';
 return {flush(value,force=false){
  if(value===committed){pending=value;status='unchanged';return true;}
  const now=clock();if(!force&&value===pending&&now<nextRetry)return false;
  pending=value;
  try{write(value);committed=value;nextRetry=0;writes++;status='saved';return true;}
  catch{failures++;nextRetry=now+retryMs;status='retry';return false;}
 },stats:()=>({status,writes,failures,dirty:pending!==committed})};
}

export const SAVE_BACKUP_KEY='cyberworld.entry.save.backup.v1';
// FNV-1a is an accidental corruption check, not authentication.
export function checkpointChecksum(payload){
 let hash=2166136261;
 for(let i=0;i<payload.length;i++)hash=Math.imul(hash^payload.charCodeAt(i),16777619);
 return (hash>>>0).toString(16).padStart(8,'0');
}
export function readCheckpointBackup(raw){
 try{const b=JSON.parse(raw);if(b?.v!==1||typeof b.payload!=='string'||b.payload.length>512||b.checksum!==checkpointChecksum(b.payload))return null;return readSave(b.payload);}
 catch{return null;}
}
export function loadCheckpoint(storage){
 if(!storage)return {save:null,source:'unavailable'};
 let primary=null,backup=null,failed=false;
 try{primary=storage.getItem(SAVE_KEY);}catch{failed=true;}
 const save=readSave(primary);if(save)return {save,source:'primary'};
 try{backup=storage.getItem(SAVE_BACKUP_KEY);}catch{failed=true;}
 const recovered=readCheckpointBackup(backup);
 return recovered?{save:recovered,source:'backup'}:{save:null,source:failed?'unavailable':primary!==null||backup!==null?'invalid':'empty'};
}
export function writeCheckpoint(storage,value){
 if(value===null){
  // Delete backup first: successful reset cannot resurrect progress.
  storage.removeItem(SAVE_BACKUP_KEY);storage.removeItem(SAVE_KEY);return;
 }
 if(typeof value!=='string'||!readSave(value))throw Error('Invalid checkpoint');
 // Stage redundant copy before committing the compatible primary.
 storage.setItem(SAVE_BACKUP_KEY,JSON.stringify({v:1,payload:value,checksum:checkpointChecksum(value)}));
 storage.setItem(SAVE_KEY,value);
}

// Keep the existing primary schemas; validate each candidate with its own
// transactional restore routine before accepting a redundant copy.
export function loadRedundantSave(storage,key,restore,maxLength){
 let present=false,failed=false;
 function read(k){try{const raw=storage.getItem(k);if(raw!==null)present=true;return raw;}catch{failed=true;return null;}}
 function attempt(raw){if(typeof raw!=='string'||raw.length>maxLength)return null;
  try{const result=restore(raw);return result===false||result===null||result===undefined?null:{raw,result};}catch{return null;}}
 const primary=attempt(read(key));if(primary)return {...primary,source:'primary'};
 const envelope=read(key+'.backup');
 if(typeof envelope==='string'&&envelope.length<=maxLength*6+128){
  try{const b=JSON.parse(envelope);if(b?.v===1&&typeof b.payload==='string'&&b.payload.length<=maxLength&&b.checksum===checkpointChecksum(b.payload)){
   const recovered=attempt(b.payload);if(recovered)return {...recovered,source:'backup'};
  }}catch{}
 }
 return {raw:null,result:null,source:failed?'unavailable':present?'invalid':'empty'};
}
export function writeRedundantSave(storage,key,raw,maxLength){
 if(typeof raw!=='string'||raw.length>maxLength)throw Error('Save exceeds schema limit');
 const backup=redundantSaveEnvelope(raw);
 if(typeof storage.writeRedundant==='function'&&storage.writeRedundant(key,raw,backup))return;
 storage.setItem(key+'.backup',backup);
 storage.setItem(key,raw);
}
export function localCheckpoint(){
 try{return loadCheckpoint(globalThis.localStorage);}catch{return {save:null,source:'unavailable'};}
}
export function localSave(){return localCheckpoint().save;}


// Optional three-strike input chain. All strikes go through action(), so
// boss damage, training, and mission progression remain authoritative.
export const makeCombo=()=>({index:0,queued:0,window:0,recovery:0,step:null});
export function resetCombo(c){
 Object.assign(c,makeCombo());
}
function comboAllowed(r){return r.blade&&!r.complete&&!r.choice&&r.dodge<=0&&r.guard<=0;}
function syncCombo(r,c){
 if(c.step!==r.step||!comboAllowed(r)){resetCombo(c);c.step=r.step;}
}
function startComboStrike(r,c){
 if(!comboAllowed(r)||r.attack>0||c.recovery>0)return false;
 const step=r.step;
 action(r,'attack');
 if(r.attack<=0)return false;
 c.index=c.window>0?Math.min(3,c.index+1):1;
 c.window=.55;c.queued=0;c.step=step;
 if(c.index===3)c.recovery=.48; // includes the .28-second authored strike
 return true;
}
export function comboInput(r,c,kind){
 syncCombo(r,c);
 if(kind!=='attack'){
  const before=r.dodge;
  const accepted=action(r,kind);
  if(kind==='dodge'&&r.dodge>before){
   r.attack=0;resetCombo(c);c.step=r.step;
  }else if(kind==='guard'&&r.guard>0){resetCombo(c);c.step=r.step;}
  return {started:false,accepted};
 }
 if(!comboAllowed(r)||c.recovery>0)return {started:false,accepted:false};
 if(r.attack>0){
  if(r.attack<=.16&&c.index<3&&c.queued===0){
   c.queued=.24;return {started:false,accepted:true};
  }
  return {started:false,accepted:false};
 }
 const started=startComboStrike(r,c);
 return {started,accepted:started};
}
export function comboTick(r,c,dt){
 syncCombo(r,c);
 const step=Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0));
 c.window=Math.max(0,c.window-step);c.recovery=Math.max(0,c.recovery-step);
 if(c.window===0&&r.attack===0){c.index=0;c.queued=0;}
 if(c.queued>0){
  c.queued=Math.max(0,c.queued-step);
  if(c.queued>0&&r.attack<=0&&c.recovery<=0&&comboAllowed(r))return startComboStrike(r,c);
 }
 return false;
}

// One opt-in review profile; explicit individual overrides always win.
// Keep GPU selection independent so CPU integration remains reproducible.
export const COMBAT_PROFILE_FLAGS=Object.freeze(['motionReview','comboReview','combatReview','fullBodyCombat','handIK','footIK','combatFX','hitStopReview','weaponContact','voronoiPhysics','softBodyReview','ragdollCollision','skinRagdoll']);
export function resolveCombatParams(search=''){
 const params=new URLSearchParams(search);
 if(params.get('combatProfile')==='1')for(const flag of COMBAT_PROFILE_FLAGS)if(!params.has(flag))params.set(flag,'1');
 return params;
}

// Walkable authored platform tops, in world metres (play.html).
// The terrain solver remains the underlying surface outside the platforms.
export const WALKABLE_PLATFORMS=Object.freeze([
 Object.freeze({x:0,z:33,radius:9,top:.27}),
 Object.freeze({x:0,z:88,radius:13,top:.16})
]);
export function missionWalkHeight(x,z,terrain){
 let height=terrain(x,z);
 for(const p of WALKABLE_PLATFORMS){
  if((x-p.x)**2+(z-p.z)**2<=p.radius**2)height=Math.max(height,p.top);
 }
 return height;
}

// Shared deterministic NPC graph for the entry chapter. Profiles are
// authored/generated game data, not inferred facts or LLM output.
export function createEntryKnowledgeGraph(actors,{memoryLimit=12}={}){
 if(!Array.isArray(actors)||actors.length>200||!Number.isInteger(memoryLimit)||memoryLimit<1||memoryLimit>64)throw Error('invalid graph configuration');
 const nodes=new Map(),edges=new Map(),memories=new Map(),byDistrict=new Map(),social=new Map();
 const professions=['herbalist','smith','merchant','carpenter','farmer','scribe','cook','weaver'];
 const add=(id,type,data)=>{if(nodes.has(id))throw Error('duplicate entity '+id);nodes.set(id,Object.freeze({id,type,...data}));edges.set(id,[]);};
 const link=(from,to,relation)=>{if(!nodes.has(from)||!nodes.has(to))throw Error('unknown endpoint');const list=edges.get(from);if(!list.some(e=>e.to===to&&e.relation===relation))list.push(Object.freeze({from,to,relation}));};
 add('player:local','player',{name:'Traveler'});
 add('faction:guard','faction',{name:'Jade watch'});add('faction:residents','faction',{name:'Pilgrim settlement'});
 const districts=['awakening','training','ravine','instructor','garden','gate'];
 for(const id of districts)add('district:'+id,'place',{name:id});
 actors.forEach((a,i)=>{
  if(typeof a.id!=='string'||!a.id||!Number.isFinite(a.x)||!Number.isFinite(a.z))throw Error('invalid NPC identity');
  const guard=a.role==='guard',district=districts[Math.min(5,Math.max(0,Math.floor((a.z-20)/20)))],occupation=guard?'guard':professions[i%professions.length];
  add(a.id,'npc',{name:'Resident '+String(i+1).padStart(3,'0'),occupation,district,faction:guard?'faction:guard':'faction:residents',home:Object.freeze([a.x,a.z]),goal:guard?'protect-route':'maintain-livelihood'});
  link(a.id,'district:'+district,'lives-in');link(a.id,guard?'faction:guard':'faction:residents','member-of');
  memories.set(a.id,[]);
  if(!byDistrict.has(district))byDistrict.set(district,[]);byDistrict.get(district).push(a.id);
 });
 for(const group of byDistrict.values())for(let i=0;i<group.length;i++){
  if(group.length>1){link(group[i],group[(i+1)%group.length],'knows');link(group[(i+1)%group.length],group[i],'knows');}
 }
 function schedule(id,minute){
  const n=nodes.get(id);if(n?.type!=='npc'||!Number.isFinite(minute))return null;
  const hour=((minute%1440+1440)%1440)/60;
  if(hour<6||hour>=22)return 'rest';
  if(n.occupation==='guard')return hour<18?'patrol':'watch';
  return hour<8?'prepare':hour<12?'work':hour<13?'meal':hour<18?'work':'social';
 }
 function remember(id,event){
  const list=memories.get(id);
  if(!list||!event||!['encounter','behavior','dialogue','quest'].includes(event.kind)||!nodes.has(event.subject)||!Number.isFinite(event.minute))return false;
  const last=list.at(-1);
  if(last&&event.minute<last.minute)return false;
  if(last&&last.kind===event.kind&&last.subject===event.subject&&last.minute===event.minute)return false;
  list.push(Object.freeze({kind:event.kind,subject:event.subject,minute:event.minute}));
  if(list.length>memoryLimit)list.shift();return true;
 }
 // Only existing acquaintance edges and the local player may gain trust.
 const socialKey=(a,b)=>JSON.stringify([a,b].sort());
 const allowed=(a,b)=>a!==b&&memories.has(a)&&(b==='player:local'||memories.has(b)&&edges.get(a).some(e=>e.to===b&&e.relation==='knows'));
 function relationship(a,b){
  if(!allowed(a,b))return null;
  const row=social.get(socialKey(a,b));
  const trust=row?.trust??0;
  return {trust,interactions:row?.interactions??0,last:row?.last??null,level:trust>=65?'trusted':trust>=25?'friendly':trust>0?'familiar':'neutral'};
 }
 function socialize(a,b,minute,kind='conversation'){
  if(!allowed(a,b)||!Number.isSafeInteger(minute)||minute<480||!['conversation','neighbor','quest'].includes(kind))return false;
  if((kind==='neighbor')!==(b!=='player:local'))return false;
  const key=socialKey(a,b),prior=social.get(key);
  if(prior&&(minute<prior.last||kind!=='quest'&&minute-prior.last<30))return false;
  const [first,second]=JSON.parse(key);
  social.set(key,{first,second,trust:Math.min(100,(prior?.trust??0)+(kind==='quest'?12:kind==='neighbor'?2:4)),interactions:Math.min(1000000,(prior?.interactions??0)+1),last:minute});
  return true;
 }
 function socialSnapshot(){return [...social.values()].map(row=>({...row})).sort((a,b)=>socialKey(a.first,a.second).localeCompare(socialKey(b.first,b.second)));}
 function restoreSocial(rows,minute){
  if(!Array.isArray(rows)||rows.length>actors.length*3||!Number.isSafeInteger(minute)||minute<480)return false;
  const next=new Map();
  for(const row of rows){
   if(!row||typeof row.first!=='string'||typeof row.second!=='string'||row.first>=row.second||!(allowed(row.first,row.second)||allowed(row.second,row.first))||!Number.isInteger(row.trust)||row.trust<1||row.trust>100||!Number.isInteger(row.interactions)||row.interactions<1||row.interactions>1000000||row.trust>row.interactions*12||!Number.isSafeInteger(row.last)||row.last<480||row.last>minute)return false;
   const key=socialKey(row.first,row.second);if(next.has(key))return false;
   next.set(key,{first:row.first,second:row.second,trust:row.trust,interactions:row.interactions,last:row.last});
  }
  social.clear();for(const [key,row] of next)social.set(key,row);return true;
 }
 function socialStats(){let friendly=0,trusted=0;for(const row of social.values()){if(row.trust>=65)trusted++;else if(row.trust>=25)friendly++;}return {relationships:social.size,friendly,trusted};}
 function context(id,minute){
  const profile=nodes.get(id);if(profile?.type!=='npc')return null;
  return {profile,schedule:schedule(id,minute),relations:[...edges.get(id)],memories:[...memories.get(id)],playerRelationship:relationship(id,'player:local')};
 }
 function stats(){
  let edgeCount=0,memoryCount=0,maxMemory=0;for(const e of edges.values())edgeCount+=e.length;
  for(const list of memories.values()){memoryCount+=list.length;maxMemory=Math.max(maxMemory,list.length);}
  return {npcs:actors.length,nodes:nodes.size,edges:edgeCount,districts:byDistrict.size,memories:memoryCount,maxMemory,memoryLimit};
 }
 function snapshot(){return Array.from(memories,([id,list])=>({id,events:list.map(e=>({...e}))})).filter(x=>x.events.length);}
 function restore(rows,minute){
  if(!Array.isArray(rows)||rows.length>actors.length||!Number.isSafeInteger(minute)||minute<480)return false;
  const seen=new Set();
  for(const row of rows){
   if(!row||!memories.has(row.id)||seen.has(row.id)||!Array.isArray(row.events)||row.events.length>memoryLimit)return false;
   seen.add(row.id);let last=-Infinity;
   for(const e of row.events){if(!e||!['encounter','behavior','dialogue','quest'].includes(e.kind)||!nodes.has(e.subject)||!Number.isSafeInteger(e.minute)||e.minute<480||e.minute<last||e.minute>minute)return false;last=e.minute;}
  }
  for(const list of memories.values())list.length=0;
  for(const row of rows)for(const e of row.events)remember(row.id,e);
  return true;
 }
 return {context,schedule,remember,stats,snapshot,restore,relationship,socialize,socialSnapshot,restoreSocial,socialStats};
}

// Evaluate only existing graph neighbors, never the full NPC cross product.
export function updateEntrySocial(graph,actors,minute,weather=null){
 if(weather?.retreat)return 0;
 const active=new Map(actors.filter(a=>a.navActive!==false&&graph.schedule(a.id,minute)==='social'&&(!a.decision||a.decision.action==='social')).map(a=>[a.id,a]));
 let interactions=0;
 for(const a of active.values()){
  const context=graph.context(a.id,minute);
  for(const edge of context.relations){
   if(edge.relation!=='knows'||a.id>=edge.to)continue;
   const b=active.get(edge.to);
   if(b&&Math.hypot(a.x-b.x,a.z-b.z)<=2.5&&graph.socialize(a.id,b.id,minute,'neighbor'))interactions++;
  }
 }
 return interactions;
}
// A small hysteresis band prevents repeated behavior changes during a front.
// One monotonic local world clock. Existing version-1 saves already store
// absolute game minutes, so restoring them requires no schema migration.
export const ENTRY_START_MINUTE=630;
export const ENTRY_MINUTES_PER_SECOND=2;
export function entryClock(previous,dt){
 const start=Number.isFinite(previous)&&previous>=480?previous:ENTRY_START_MINUTE;
 const step=Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0));
 return Math.min(1e9,start+step*ENTRY_MINUTES_PER_SECOND);
}
export function entryClockHour(minute){
 const value=Number.isFinite(minute)?minute:ENTRY_START_MINUTE;
 return ((value%1440+1440)%1440)/60;
}
export function entryWeatherPolicy(previous,rain){
 const intensity=Math.max(0,Math.min(1,Number.isFinite(rain)?rain:0));
 return {rain:intensity,retreat:previous?.retreat?intensity>.35:intensity>=.65};
}
// Authored covered bays outside the playable central corridor.
export const ENTRY_SHELTERS=Object.freeze([32,55,65,82,94,121].flatMap((z,i)=>[-8.2,8.2].map((x,j)=>Object.freeze({id:'rain-bay-'+(i*2+j+1),x,z}))));
export function entryShelterSlots(shelters=ENTRY_SHELTERS){
 return shelters.flatMap(s=>[-.65,.65].flatMap(dx=>[-.60,.60].map(dz=>({id:s.id+':'+dx+':'+dz,shelter:s.id,x:s.x+dx,z:s.z+dz}))));
}
// Reserve individual slots, with the same side and local patrol constraints
// as the navigation controller. Unreachable bays are never promised.
export function assignEntryShelters(actors,graph,minute,slots,nav,previous=new Map()){
 const assigned=new Map(),used=new Set();
 if(!nav)return assigned;
 const eligible=actors.filter(a=>a.navActive!==false&&a.role!=='guard'&&graph.schedule(a.id,minute)!=='rest').sort((a,b)=>a.id.localeCompare(b.id));
 const byId=new Map(slots.map(s=>[s.id,s]));
 const local=(a,s)=>s&&Math.sign(s.x)===Math.sign(a.homeX)&&Math.abs(s.z-a.homeZ)<=3&&nav.free(nav.id(s.x,s.z));
 const reachable=(a,s)=>{
  if(!local(a,s))return false;
  const path=nav.path(nav.id(a.x,a.z),nav.id(s.x,s.z),128);
  return !!path&&path.route.every(([x,z])=>Math.sign(x)===Math.sign(a.homeX)&&Math.abs(z-a.homeZ)<=3);
 };
 for(const a of eligible){
  const s=byId.get(previous.get(a.id)?.id);
  if(s&&!used.has(s.id)&&local(a,s)){assigned.set(a.id,s);used.add(s.id);}
 }
 for(const a of eligible){
  if(assigned.has(a.id))continue;
  const candidates=slots.filter(s=>!used.has(s.id)&&local(a,s))
   .sort((s,t)=>Math.hypot(s.x-a.x,s.z-a.z)-Math.hypot(t.x-a.x,t.z-a.z)||s.id.localeCompare(t.id));
  const s=candidates.find(s=>reachable(a,s));
  if(s){assigned.set(a.id,s);used.add(s.id);}
 }
 return assigned;
}
// Rule-based decision layer consuming explicit graph context, not an LLM.
export function decideEntryNPC(context,actor,player,minute,weather=null){
 const {profile,schedule,memories}=context;
 const [x,z]=profile.home;
 const distance=player?Math.hypot(actor.x-player.x,actor.z-player.z):Infinity;
 const recent=memories.some(e=>e.kind==='encounter'&&e.subject==='player:local'&&minute-e.minute>=0&&minute-e.minute<=30);
 const phase=actor.phase??0,side=Math.sign(x)||1;
 const workShift={herbalist:.6,smith:-.6,merchant:.8,carpenter:-.8,farmer:1,scribe:-.4,cook:.4,weaver:-1};
 let action=schedule,target=[x,z],moving=true;
 if(distance<1.6){action='give-way';target=[x,z];}
 else if(entryNeedsRest(weather?.needsFor?.(actor.id))){action='recover';target=[x,z];}
 else if(weather?.retreat&&profile.occupation!=='guard'&&schedule!=='rest'){const slot=weather.shelters?.get(actor.id);action=slot?'rain-shelter':'rain-retreat';target=slot?[slot.x,slot.z]:[x,z];}
 else if(distance<3&&recent&&schedule!=='rest'){action='acknowledge';target=[actor.x,actor.z];moving=false;}
 else if(schedule==='patrol'||schedule==='watch'){target=[x+side*.15,z+(schedule==='watch'?.4:1.3)*Math.sin(minute*.15+phase)];}
 else if(schedule==='work'){target=[x+side*.25,z+(workShift[profile.occupation]??0)];}
 else if(schedule==='meal'){target=[x+side*.15,z-.35];}
 else if(schedule==='social'){target=[x,z+.55];}
 else if(schedule==='rest'||schedule==='prepare'){target=[x,z];}
 else {action='idle';moving=false;}
 return {action,target,moving,recognizesPlayer:recent};
}
export function updateEntryDecisions(graph,actors,player,minute,weather=null){
 const counts={};let changed=0,recognized=0;
 for(const a of actors){
  if(a.navActive===false){counts.unplaced=(counts.unplaced??0)+1;continue;}
  const context=graph.context(a.id,minute);
  if(!context)continue;
  const next=decideEntryNPC(context,a,player,minute,weather);
  if(a.decision?.action!==next.action||next.action==='rain-shelter'&&(a.decision.target[0]!==next.target[0]||a.decision.target[1]!==next.target[1])){changed++;graph.remember(a.id,{kind:'behavior',subject:a.id,minute});a.replanAt=0;a.path=[];}
  a.decision=next;counts[next.action]=(counts[next.action]??0)+1;
  if(next.recognizesPlayer)recognized++;
 }
 return {counts,changed,recognized};
}

// Grounded, bounded dialogue: each line is derived from known graph fields.
// No generated promises, invented quest rewards or changes to mission state.
export function nearestEntryNPC(actors,player,radius=3){
 if(!player||!Number.isFinite(player.x)||!Number.isFinite(player.z))return null;
 let nearest=null,best=radius;
 for(const a of actors){if(a.navActive===false)continue;const dist=Math.hypot(a.x-player.x,a.z-player.z);if(dist<best){best=dist;nearest=a;}}
 return nearest;
}
export function entryNPCDialogue(context,topic='greet',locale='en',decision=null){
 if(!context?.profile||!['greet','work','place','memory','trust'].includes(topic))return null;
 const vi=locale==='vi',p=context.profile,known=context.memories.some(e=>e.kind==='dialogue'&&e.subject==='player:local');
 const occupations={guard:'lính gác',herbalist:'thầy thuốc',smith:'thợ rèn',merchant:'thương nhân',carpenter:'thợ mộc',farmer:'nông dân',scribe:'thư lại',cook:'đầu bếp',weaver:'thợ dệt'};
 const places={awakening:'Khởi Nguyên',training:'Luyện Võ',ravine:'Khe Núi',instructor:'Giáo Quan',garden:'Vườn Sương',gate:'Cổng Trắng'};
 const schedules={rest:'nghỉ ngơi',patrol:'tuần tra',watch:'canh gác',prepare:'chuẩn bị',work:'làm việc',meal:'dùng bữa',social:'giao lưu'};
 const occupation=vi?(occupations[p.occupation]??p.occupation):p.occupation;
 const district=vi?(places[p.district]??p.district):p.district;
 let line;
 if(topic==='greet')line=vi?(known?'Lại gặp lữ khách rồi.':'Chào lữ khách.'):(known?'Good to see you again, traveler.':'Greetings, traveler.');
 if(topic==='work')line=vi?'Tôi là '+occupation+'. Hiện tôi đang '+(schedules[context.schedule]??'chờ')+'.':'I am a '+occupation+'. My current duty is '+context.schedule+'.';
 if(topic==='work'&&decision?.action==='rain-retreat')line=vi?'Trời đang mưa lớn. Tôi đang quay về khu vực nhà mình.':'It is raining heavily. I am returning to my home area.';
 if(topic==='work'&&decision?.action==='rain-shelter')line=vi?'Tôi đang tới mái che ven đường cho đến khi mưa ngớt.':'I am heading to a covered bay until the rain eases.';
 if(topic==='work'&&decision?.action==='recover')line=vi?'Tôi cần nghỉ ngơi để hồi phục.':'I need some rest to recover.';
 if(topic==='place')line=vi?'Tôi sống ở khu '+district+'.':'I live in the '+district+' district.';
 if(topic==='memory')line=vi?(known?'Tôi nhớ chúng ta từng trò chuyện.':'Chúng ta chưa từng trò chuyện trước đây.'):(known?'I remember our earlier conversation.':'We have not spoken before.');
 if(topic==='trust'){
  const relation=context.playerRelationship??{trust:0,level:'neutral'};
  const labels=vi?{neutral:'Chưa thân',familiar:'Quen biết',friendly:'Thân thiện',trusted:'Tin cậy'}:{neutral:'Neutral',familiar:'Familiar',friendly:'Friendly',trusted:'Trusted'};
  line=(vi?'Quan hệ: ':'Relationship: ')+labels[relation.level]+' — '+relation.trust+'/100';
 }
 return {id:p.id,name:vi?p.name.replace('Resident ','Cư dân '):p.name,topic,line,known,occupation};
}

// Small local economy, separate from the authoritative server economy.
export const ENTRY_GOODS=Object.freeze(['grain','food','herbs','medicine','wood','tools','cloth','records']);
const ENTRY_BASE_PRICES=Object.freeze({grain:3,food:5,herbs:4,medicine:9,wood:3,tools:8,cloth:6,records:7});
export function entryGoodsPrice(good,quantity){
 if(!Object.hasOwn(ENTRY_BASE_PRICES,good)||!Number.isFinite(quantity)||quantity<0)return null;
 const target=good==='food'?20:good==='grain'?12:8;
 const factor=Math.max(.5,Math.min(3,1.5-quantity/(2*target)));
 return Math.max(1,Math.round(ENTRY_BASE_PRICES[good]*factor));
}
const ENTRY_RECIPES=Object.freeze({
 farmer:{out:'grain',amount:3},herbalist:{out:'herbs',amount:2},
 carpenter:{out:'wood',amount:2},weaver:{out:'cloth',amount:2},
 cook:{input:'grain',out:'food',amount:2},smith:{input:'wood',out:'tools',amount:1},
 scribe:{input:'cloth',out:'records',amount:1}
});
// Bounded survival simulation. No death, disease or combat damage is implied.
export const ENTRY_NEEDS_DEFAULT=Object.freeze({hunger:20,energy:85,health:100});
export function entryNeedsStep(previous,schedule,fed=false,treated=false){
 const p=previous??ENTRY_NEEDS_DEFAULT,clamp=v=>Math.max(0,Math.min(100,v));
 const hunger=clamp(p.hunger+3-(fed?42:0));
 const energy=clamp(p.energy+(schedule==='rest'?14:schedule==='work'||schedule==='patrol'||schedule==='watch'?-6:-2));
 const health=clamp(p.health+(treated?18:0)+(hunger>=85?-4:energy<=10?-2:schedule==='rest'&&hunger<50?2:0));
 return {hunger,energy,health};
}
export function entryNeedsRest(needs){return !!needs&&(needs.energy<=20||needs.health<=35);}
export function createEntryEconomy(actors,graph,minute=ENTRY_START_MINUTE){
 const interval=30,cap=1000,stock=new Map(),profiles=[],wallets=new Map(),treasuries=new Map(),ledger=[],needs=new Map(),shipments=[],arrivals=[],rewardedArrivals=new Set();
 for(const actor of actors){
  const p=graph.context(actor.id,minute)?.profile;
  if(!p||actor.navActive===false)continue;
  profiles.push(p);wallets.set(p.id,20);needs.set(p.id,{...ENTRY_NEEDS_DEFAULT});
  if(!stock.has(p.district)){
   stock.set(p.district,Object.fromEntries(ENTRY_GOODS.map(g=>[g,g==='food'?20:g==='grain'?12:4])));
   treasuries.set(p.district,500);
  }
 }
 profiles.sort((a,b)=>a.id.localeCompare(b.id));
 let last=Math.floor(minute/interval),ticks=0,produced=0,used=0,unmet=0,traded=0,wages=0,tradeValue=0,unaffordable=0;
 let playerCoins=60;const inventory=Object.fromEntries(ENTRY_GOODS.map(g=>[g,0])),inventoryCap=40;
 const moneyTotal=()=>[...wallets.values(),...treasuries.values()].reduce((a,b)=>a+b,playerCoins),initialMoney=moneyTotal();
 function record(event){ledger.push(event);if(ledger.length>128)ledger.shift();}
 function pay(p,amount,at,kind){const cash=Math.min(amount,treasuries.get(p.district));if(cash<=0)return 0;treasuries.set(p.district,treasuries.get(p.district)-cash);wallets.set(p.id,wallets.get(p.id)+cash);wages+=cash;record({kind,minute:at,npc:p.id,district:p.district,amount:cash});return cash;}
 function cargo(){return shipments.map(s=>({...s}));}
 function inbound(id,good){return shipments.filter(s=>s.to===id&&s.good===good).reduce((n,s)=>n+s.quantity,0);}
 function step(now,weather=null){
  arrivals.length=0;rewardedArrivals.clear();
  if(!Number.isFinite(now))return 0;
  const next=Math.floor(now/interval);
  if(next<=last)return 0;
  // Process only the latest boundary; never replay an offline backlog.
  last=next;ticks++;
  const at=next*interval;
  // Cargo is removed from origin at dispatch and exists only in transit until
  // arrival. Weather pauses progress, and full destinations retain the cargo.
  for(let i=shipments.length-1;i>=0;i--){
   const s=shipments[i],dest=stock.get(s.to);
   if(weather?.retreat)continue;
   s.remaining=Math.max(0,s.remaining-interval);
   if(s.remaining||dest[s.good]+s.quantity>cap)continue;
   dest[s.good]+=s.quantity;traded+=s.quantity;
   arrivals.push({...s});
   record({kind:'arrival',minute:at,npc:s.npc,from:s.from,to:s.to,good:s.good,quantity:s.quantity});
   shipments.splice(i,1);
  }
  for(const p of profiles){
   const s=stock.get(p.district),planned=graph.schedule(p.id,at),prior=needs.get(p.id),schedule=entryNeedsRest(prior)?'rest':planned;
   let fed=false,treated=false;
   if(at%1440===420||at%1440===720||at%1440===1140||prior.hunger>=75){
    const price=entryGoodsPrice('food',s.food),cash=wallets.get(p.id);
    if(s.food>0&&cash>=price){fed=true;s.food--;used++;wallets.set(p.id,cash-price);treasuries.set(p.district,treasuries.get(p.district)+price);record({kind:'meal',minute:at,npc:p.id,district:p.district,amount:price});}
    else{unmet++;if(s.food>0)unaffordable++;}
   }
   if(prior.health<=50&&s.medicine>0){
    const price=entryGoodsPrice('medicine',s.medicine),cash=wallets.get(p.id);
    if(cash>=price){s.medicine--;used++;treated=true;wallets.set(p.id,cash-price);treasuries.set(p.district,treasuries.get(p.district)+price);record({kind:'treatment',minute:at,npc:p.id,district:p.district,amount:price});}
   }
   needs.set(p.id,entryNeedsStep(prior,schedule,fed,treated));
   if(p.occupation==='guard'&&(schedule==='patrol'||schedule==='watch'))pay(p,2,at,'guard-wage');
   if(schedule!=='work'||weather?.retreat)continue;
   const recipe=ENTRY_RECIPES[p.occupation];
   if(!recipe||s[recipe.out]+recipe.amount>cap||recipe.input&&s[recipe.input]<1)continue;
   if(recipe.input){s[recipe.input]--;used++;}
   s[recipe.out]+=recipe.amount;produced+=recipe.amount;
   pay(p,Math.max(1,entryGoodsPrice(recipe.out,s[recipe.out])*recipe.amount),at,'production-wage');
  }
  // Merchants purchase bounded cargo; delivery requires active simulation time.
  for(const p of profiles){
   if(p.occupation!=='merchant'||graph.schedule(p.id,at)!=='work'||weather?.retreat||entryNeedsRest(needs.get(p.id)))continue;
   const target=stock.get(p.district);
   if(target.food+inbound(p.district,'food')>=12||shipments.length>=64||(shipments.some(s=>s.npc===p.id)||arrivals.some(s=>s.npc===p.id)))continue;
   const donor=[...stock.entries()].filter(([id,s])=>id!==p.district&&s.food>20).sort((a,b)=>b[1].food-a[1].food||a[0].localeCompare(b[0]))[0];
   if(!donor)continue;
   const price=entryGoodsPrice('food',donor[1].food),fee=1;
   const amount=Math.min(2,donor[1].food-20,12-target.food-inbound(p.district,'food'),Math.floor(treasuries.get(p.district)/(price+fee)));
   if(amount<=0)continue;
   const value=amount*price,commission=amount*fee;
   treasuries.set(p.district,treasuries.get(p.district)-value-commission);
   treasuries.set(donor[0],treasuries.get(donor[0])+value);
   wallets.set(p.id,wallets.get(p.id)+commission);
   donor[1].food-=amount;tradeValue+=value;
   const from=ENTRY_TERRITORIES.find(d=>d.id===donor[0]),to=ENTRY_TERRITORIES.find(d=>d.id===p.district);
   shipments.push({npc:p.id,from:donor[0],to:p.district,good:'food',quantity:amount,remaining:30*Math.max(1,Math.ceil(Math.abs(from.z-to.z)/20))});
   record({kind:'trade',minute:at,npc:p.id,from:donor[0],to:p.district,good:'food',quantity:amount,value,commission});
  }
  return 1;
 }
 function shop(id,now,weather=null,standing=null){
  const p=profiles.find(p=>p.id===id&&p.occupation==='merchant');
  if(!p||graph.schedule(id,now)!=='work'||weather?.retreat||entryNeedsRest(needs.get(id)))return null;
  const s=stock.get(p.district),score=standing?.[p.faction]?.score??0,discount=score>=10?.10:score>=3?.05:0;
  return {id,district:p.district,discount,coins:playerCoins,capacity:inventoryCap,carried:Object.values(inventory).reduce((a,b)=>a+b,0),
   items:ENTRY_GOODS.map(g=>{const base=entryGoodsPrice(g,s[g]),sell=Math.max(1,Math.floor(base*.6));return {good:g,stock:s[g],owned:inventory[g],buy:Math.max(sell,Math.floor(base*(1-discount))),sell};})};
 }
 function transact(id,good,direction,expectedPrice,now,weather=null,standing=null){
  const view=shop(id,now,weather,standing),item=view?.items.find(i=>i.good===good);
  if(!item||!['buy','sell'].includes(direction))return {ok:false,reason:'closed'};
  const price=item[direction],district=view.district,s=stock.get(district),cash=treasuries.get(district);
  if(price!==expectedPrice)return {ok:false,reason:'price-changed'};
  if(direction==='buy'){
   if(s[good]<1)return {ok:false,reason:'out-of-stock'};
   if(view.carried>=inventoryCap)return {ok:false,reason:'inventory-full'};
   if(playerCoins<price)return {ok:false,reason:'insufficient-coins'};
   s[good]--;inventory[good]++;playerCoins-=price;treasuries.set(district,cash+price);
  }else{
   if(inventory[good]<1)return {ok:false,reason:'not-owned'};
   if(s[good]>=cap)return {ok:false,reason:'warehouse-full'};
   if(cash<price)return {ok:false,reason:'merchant-funds'};
   inventory[good]--;s[good]++;playerCoins+=price;treasuries.set(district,cash-price);
  }
  record({kind:'player-'+direction,minute:Math.floor(now),npc:id,district,good,quantity:1,value:price});
  return {ok:true,price};
 }
 // Reward only a live arrival, once, from the receiving district treasury.
 function rewardEscort(key,integrity,now){
  const s=arrivals.find(a=>entryCargoKey(a)===key);
  if(!s||rewardedArrivals.has(key)||!Number.isSafeInteger(now)||Math.floor(now/interval)!==last||!Number.isFinite(integrity)||integrity<=0||integrity>100)return 0;
  rewardedArrivals.add(key);
  const amount=Math.min(integrity>=75?8:6,treasuries.get(s.to));
  if(amount<=0)return 0;
  treasuries.set(s.to,treasuries.get(s.to)-amount);playerCoins+=amount;
  record({kind:'escort-reward',minute:now,npc:s.npc,district:s.to,amount});
  return amount;
 }
 function consume(good,now){
  if(!['food','medicine','herbs'].includes(good)||!Number.isSafeInteger(now)||Math.floor(now/interval)!==last||inventory[good]<1)return false;
  inventory[good]--;used++;record({kind:'player-consume',minute:now,good,quantity:1});return true;
 }
 function donate(id,good,now){
  const p=profiles.find(p=>p.id===id),s=p&&stock.get(p.district);
  const threshold=good==='food'?12:good==='medicine'?2:0;
  if(!s||!threshold||!Number.isSafeInteger(now)||now<480)return {ok:false,reason:'invalid'};
  if(s[good]>=threshold)return {ok:false,reason:'not-needed'};
  if(inventory[good]<1)return {ok:false,reason:'not-owned'};
  inventory[good]--;s[good]++;
  record({kind:'donation',minute:now,npc:id,district:p.district,good,quantity:1});
  return {ok:true,quantity:1};
 }
 function events(weather=null){
  return entryDistrictEvents(Object.fromEntries(stock),weather);
 }
 function stats(){return {ticks,produced,used,unmet,traded,wages,tradeValue,unaffordable,player:{coins:playerCoins,inventory:{...inventory},capacity:inventoryCap},
  money:{initial:initialMoney,total:moneyTotal(),wallets:Object.fromEntries(wallets),treasuries:Object.fromEntries(treasuries)},
  prices:Object.fromEntries([...stock].map(([id,s])=>[id,Object.fromEntries(ENTRY_GOODS.map(g=>[g,entryGoodsPrice(g,s[g])]))])),
  shipments:shipments.map(s=>({...s})),needs:Object.fromEntries([...needs].map(([id,n])=>[id,{...n}])),recentTransactions:ledger.map(e=>({...e})),districts:Object.fromEntries([...stock].map(([id,s])=>[id,{...s}]))};}
 function snapshot(){
  return {version:3,last,counters:{ticks,produced,used,unmet,traded,wages,tradeValue,unaffordable},
   wallets:Object.fromEntries(wallets),treasuries:Object.fromEntries(treasuries),
   districts:Object.fromEntries([...stock].map(([id,s])=>[id,{...s}])),
   player:{coins:playerCoins,inventory:{...inventory}},shipments:shipments.map(s=>({...s})),needs:Object.fromEntries([...needs].map(([id,n])=>[id,{...n}])),ledger:ledger.map(e=>({...e}))};
 }
 function restore(data,minute){
  const integer=(v,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(v)&&v>=0&&v<=max;
  const shape=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
  const quantities=(v,keys,max)=>shape(v,keys)&&keys.every(k=>integer(v[k],max));
  const npcIds=[...wallets.keys()],districtIds=[...stock.keys()];
  const counters=['ticks','produced','used','unmet','traded','wages','tradeValue','unaffordable'];
  if(!data||![1,2,3].includes(data.version)||!Number.isSafeInteger(minute)||minute<480||minute>1e9||data.last!==Math.floor(minute/interval))return false;
  if(!quantities(data.counters,counters,Number.MAX_SAFE_INTEGER)||data.counters.ticks>data.last||data.counters.unaffordable>data.counters.unmet)return false;
  if(!quantities(data.wallets,npcIds,initialMoney)||!quantities(data.treasuries,districtIds,initialMoney)||!shape(data.districts,districtIds))return false;
  if(!districtIds.every(id=>quantities(data.districts[id],ENTRY_GOODS,cap)))return false;
  if(!data.player||!integer(data.player.coins,initialMoney)||!quantities(data.player.inventory,ENTRY_GOODS,inventoryCap)||Object.values(data.player.inventory).reduce((a,b)=>a+b,0)>inventoryCap)return false;
  if([...Object.values(data.wallets),...Object.values(data.treasuries),data.player.coins].reduce((a,b)=>a+b,0)!==initialMoney)return false;
  if(data.version>=2&&(!shape(data.needs,npcIds)||!npcIds.every(id=>quantities(data.needs[id],['hunger','energy','health'],100))))return false;
  const cargo=data.version===3?data.shipments:[];
  if(!Array.isArray(cargo)||cargo.length>64)return false;
  const carriers=new Set();
  for(const s of cargo){
   const p=profiles.find(p=>p.id===s?.npc);
   if(!shape(s,['npc','from','to','good','quantity','remaining'])||p?.occupation!=='merchant'||carriers.has(s.npc)||!stock.has(s.from)||s.to!==p.district||s.from===s.to||s.good!=='food'||!integer(s.quantity,2)||s.quantity<1||!integer(s.remaining,180)||s.remaining%30!==0)return false;
   carriers.add(s.npc);
  }
  if(!Array.isArray(data.ledger)||data.ledger.length>128)return false;
  let prior=480;
  for(const e of data.ledger){
   if(!e||!Number.isSafeInteger(e.minute)||e.minute<prior||e.minute>minute)return false;
   if(e.kind==='player-consume'){if(!shape(e,['kind','minute','good','quantity'])||!['food','medicine','herbs'].includes(e.good)||e.quantity!==1)return false;prior=e.minute;continue;}
   if(!wallets.has(e.npc))return false;
   const p=profiles.find(p=>p.id===e.npc);
   if(['meal','guard-wage','production-wage','treatment'].includes(e.kind)){
    if(!shape(e,['kind','minute','npc','district','amount'])||e.district!==p.district||!integer(e.amount,initialMoney)||e.amount<1)return false;
   }else if(e.kind==='trade'){
    if(!shape(e,['kind','minute','npc','from','to','good','quantity','value','commission'])||p.occupation!=='merchant'||!stock.has(e.from)||e.to!==p.district||e.from===e.to||e.good!=='food'||!integer(e.quantity,2)||e.quantity<1||!integer(e.value,initialMoney)||e.value<1||e.commission!==e.quantity)return false;
   }else if(e.kind==='escort-reward'){
    if(!shape(e,['kind','minute','npc','district','amount'])||p.occupation!=='merchant'||e.district!==p.district||!integer(e.amount,8)||e.amount<1)return false;
   }else if(e.kind==='arrival'){
    if(!shape(e,['kind','minute','npc','from','to','good','quantity'])||p.occupation!=='merchant'||!stock.has(e.from)||e.to!==p.district||e.from===e.to||e.good!=='food'||!integer(e.quantity,2)||e.quantity<1)return false;
   }else if(e.kind==='donation'){
    if(!shape(e,['kind','minute','npc','district','good','quantity'])||e.district!==p.district||!['food','medicine'].includes(e.good)||e.quantity!==1)return false;
   }else if(['player-buy','player-sell'].includes(e.kind)){
    if(!shape(e,['kind','minute','npc','district','good','quantity','value'])||p.occupation!=='merchant'||e.district!==p.district||!ENTRY_GOODS.includes(e.good)||e.quantity!==1||!integer(e.value,initialMoney)||e.value<1)return false;
   }else return false;
   prior=e.minute;
  }
  // Commit only after every field passes. No state mutation on rejection.
  last=data.last;({ticks,produced,used,unmet,traded,wages,tradeValue,unaffordable}=data.counters);
  for(const id of npcIds)wallets.set(id,data.wallets[id]);
  for(const id of districtIds){treasuries.set(id,data.treasuries[id]);stock.set(id,{...data.districts[id]});}
  playerCoins=data.player.coins;Object.assign(inventory,data.player.inventory);
  for(const id of npcIds)needs.set(id,data.version>=2?{...data.needs[id]}:{...ENTRY_NEEDS_DEFAULT});
  shipments.splice(0,shipments.length,...cargo.map(s=>({...s})));arrivals.length=0;rewardedArrivals.clear();
  ledger.splice(0,ledger.length,...data.ledger.map(e=>({...e})));
  return true;
 }
 return {step,stats,shop,transact,donate,consume,inventory:()=>({...inventory}),playerState:()=>({coins:playerCoins,inventory:{...inventory},capacity:inventoryCap}),rewardEscort,snapshot,restore,events,cargo,arrivals:()=>arrivals.map(s=>({...s})),needsFor:id=>needs.has(id)?{...needs.get(id)}:null};
}

// One active local errand at a time. A quest is issued by a real graph
// entity; progression is observed from movement and claim requires return.
// Standing is derived from validated, one-time claimed errands, not greetings.
export const ENTRY_FACTIONS=Object.freeze({'faction:guard':'Jade watch','faction:residents':'Pilgrim settlement'});
// Administrative coverage is authored, not inferred from player reputation.
export const ENTRY_TERRITORIES=Object.freeze([
 ['awakening',30,'faction:residents'],['training',50,'faction:guard'],
 ['ravine',70,'faction:guard'],['instructor',90,'faction:guard'],
 ['garden',110,'faction:residents'],['gate',136,'faction:guard']
].map(([id,z,authority])=>Object.freeze({id,z,authority})));
// Presentation only: the economy's discrete arrival boundary remains authoritative.
export function entryCargoPose(shipment,minute,weather=null,previous=null){
 const from=ENTRY_TERRITORIES.find(d=>d.id===shipment?.from),to=ENTRY_TERRITORIES.find(d=>d.id===shipment?.to);
 if(!from||!to||from===to||!Number.isFinite(shipment.remaining)||!Number.isFinite(minute))return null;
 const duration=30*Math.max(1,Math.ceil(Math.abs(from.z-to.z)/20));
 const base=Math.max(0,Math.min(1,1-shipment.remaining/duration));
 const fraction=weather?.retreat?0:((minute%30+30)%30)/duration;
 const progress=Math.min(1,Math.max(base,previous??0,base+fraction));
 const direction=Math.sign(to.z-from.z);
 return {x:direction*3.1,z:from.z+(to.z-from.z)*progress,yaw:direction>0?0:Math.PI,progress,distance:Math.abs(to.z-from.z)*progress,paused:!!weather?.retreat};
}
export const entryCargoKey=s=>JSON.stringify([s.npc,s.from,s.to]);
// Small lateral avoidance within the authored road; never mutates cargo ETA.
export function entryCargoAvoidance(p,player,previous=p.x,dt=.016){
 const direction=Math.sign(p.x)||1;
 const nearby=player&&Number.isFinite(player.x)&&Number.isFinite(player.z)&&Math.abs(player.z-p.z)<3&&Math.abs(player.x-p.x)<1.7;
 const target=p.x+(nearby?(player.x*direction>=Math.abs(p.x)?-.85:.35)*direction:0);
 const step=Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0));
 return previous+(target-previous)*(1-Math.exp(-5*step));
}
export function createEntryEscort({ambush=false,guards=false,packSize=1}={}){
 const count=Math.max(1,Math.min(3,Number.isInteger(packSize)?packSize:1));
 let active=null,completed=0,failed=0,lastResult=null,enemies=[],guard=null,integrity=100,spawned=false,elapsed=0,defeated=0,reward=0,completion=null,attackGap=0;
 const view=()=>({active:active?{...active}:null,completed,failed,lastResult,enemy:enemies[0]?{...enemies[0]}:null,enemies:enemies.map(e=>({...e})),guard:guard?{...guard}:null,integrity,defeated,reward});
 function finish(result){if(result==='complete'){completed++;completion={id:active.id,integrity};}else if(result!=='cancelled')failed++;lastResult=result;active=null;enemies=[];guard=null;}
 function advanceGuard(pose,h){
  if(!guards)return;
  const g=guard??(guard={x:pose.x*.6,z:pose.z+1.5,yaw:0,phase:'follow',timer:0,blocks:0,assists:0,target:null});
  g.timer=Math.max(0,g.timer-h);
  const enemy=[...enemies].sort((a,b)=>Number(b.phase==='warn')-Number(a.phase==='warn')||Math.hypot(a.x-pose.x,a.z-pose.z)-Math.hypot(b.x-pose.x,b.z-pose.z)||a.slot-b.slot)[0];
  const target=enemy??{x:pose.x*.6,z:pose.z+1.5},dx=target.x-g.x,dz=target.z-g.z,distance=Math.hypot(dx,dz);
  g.target=enemy?.slot??null;g.phase=enemy?'intercept':'follow';
  if(distance>.001){
   g.yaw=Math.atan2(dx,dz);
   const travel=Math.min(Math.max(0,distance-(enemy?1.2:.25)),4.2*h);
   g.x+=dx/distance*travel;g.z+=dz/distance*travel;
  }
  if(enemy&&distance<=1.65&&g.timer<=0&&enemy.hp>20){
   enemy.hp=Math.max(20,enemy.hp-10);g.assists++;g.timer=1.2;g.phase='assist';
  }
 }
 function advanceThreat(pose,dt){
  const h=Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0));
  elapsed+=h;attackGap=Math.max(0,attackGap-h);
  if(!spawned&&elapsed>=1.5&&pose.progress<.97){
   spawned=true;const side=Math.sign(pose.x)||1;
   enemies=Array.from({length:count},(_,slot)=>({slot,role:slot===0?'vanguard':'flanker',x:slot===0?0:side*(slot===1?4.2:1.4),z:pose.z+(slot===1?3.5:slot===2?4.8:-2.6),hp:slot===0?60:40,phase:'chase',timer:0,yaw:0}));
  }
  advanceGuard(pose,h);
  for(const e of enemies){
   const side=Math.sign(pose.x)||1;
   const offset=e.slot===0?0:e.slot===1?1.1:-1.1;
   const dx=pose.x-e.x,dz=pose.z+offset-e.z,distance=Math.hypot(dx,dz);
   e.yaw=Math.atan2(dx,dz);
   if(e.phase==='chase'){
    if(distance<=1.65){
     // One shared attack window prevents simultaneous damage spikes.
     if(attackGap<=0&&!enemies.some(other=>other!==e&&other.phase==='warn')){e.phase='warn';e.timer=.85;attackGap=1.1;}
     continue;
    }
    let vx=dx/distance,vz=dz/distance;
    for(const other of enemies){if(other===e)continue;const sx=e.x-other.x,sz=e.z-other.z,d=Math.hypot(sx,sz);if(d>.001&&d<.85){vx+=sx/d*(.85-d);vz+=sz/d*(.85-d);}}
    const scale=Math.max(1,Math.hypot(vx,vz)),travel=Math.min(Math.max(0,distance-1.45),(e.slot===0?3.8:3.5)*h);
    e.x=Math.max(-5,Math.min(5,e.x+vx/scale*travel));e.z=Math.max(20,Math.min(139,e.z+vz/scale*travel));
   }else{
    e.timer-=h;if(e.timer>0)continue;
    if(e.phase==='warn'){
     if(Math.hypot(pose.x-e.x,pose.z-e.z)<=2.8){
      const blocked=guard&&guard.blocks<3&&Math.hypot(guard.x-e.x,guard.z-e.z)<=1.8;
      if(blocked){guard.blocks++;guard.phase='block';guard.timer=1.1;}
      integrity=Math.max(0,integrity-(blocked?8:e.slot===0?25:15));
     }
     e.phase='recover';e.timer=.85;
    }else{e.phase='chase';e.timer=0;}
   }
   if(integrity<=0){finish('cargo-unprotected');return;}
  }
 }
 function strike(player,yaw){
  if(!active||!player||!Number.isFinite(yaw)||!Number.isFinite(player.x)||!Number.isFinite(player.z))return false;
  const candidates=enemies.map(e=>{const dx=e.x-player.x,dz=e.z-player.z,distance=Math.hypot(dx,dz);return {e,distance,front:distance<=.25?1:(Math.sin(yaw)*dx+Math.cos(yaw)*dz)/distance};}).filter(c=>c.distance<=2.8&&c.front>=.15).sort((a,b)=>a.distance-b.distance||b.front-a.front||a.e.slot-b.e.slot);
  const target=candidates[0]?.e;if(!target)return false;
  target.hp=Math.max(0,target.hp-20);
  if(!target.hp){enemies=enemies.filter(e=>e!==target);defeated++;}else{target.phase='recover';target.timer=.55;}
  return true;
 }
 function accept(pose,player,minute){
  if(active||!pose||!player||pose.remaining<=0||pose.progress>.8||!Number.isFinite(minute)||Math.hypot(pose.x-player.x,pose.z-player.z)>4)return false;
  active={id:pose.id,progress:pose.progress,followed:0,required:Math.max(.15,(1-pose.progress)*.5),lastMinute:minute};lastResult=null;enemies=[];guard=null;integrity=100;spawned=false;elapsed=0;reward=0;completion=null;attackGap=0;return true;
 }
 function step(poses,arrivals,player,minute,dt=0,eligible=true){
  if(!active)return;
  const arrived=arrivals.some(s=>entryCargoKey(s)===active.id);
  const pose=poses.find(p=>p.id===active.id);
  if(arrived){
   const cargo=arrivals.find(s=>entryCargoKey(s)===active.id),dest=ENTRY_TERRITORIES.find(d=>d.id===cargo.to);
   const close=player&&dest&&Math.hypot(player.x,player.z-dest.z)<=6;
   finish(close&&active.followed>=active.required&&(!ambush||spawned&&!enemies.length)?'complete':enemies.length?'cargo-unprotected':'missed');return;
  }
  if(!pose){finish('lost');return;}
  if(ambush&&eligible)advanceThreat(pose,dt);
  if(!active)return;
  if(eligible&&player&&Math.hypot(player.x-pose.x,player.z-pose.z)<=5&&!pose.paused)active.followed+=Math.max(0,pose.progress-active.progress);
  active.progress=Math.max(active.progress,pose.progress);active.lastMinute=minute;
 }
 function cancel(){if(!active)return false;finish('cancelled');return true;}
 function takeCompletion(){const result=completion;completion=null;return result;}
 function setReward(amount){reward=Number.isSafeInteger(amount)&&amount>=0?amount:0;}
 return {accept,step,cancel,strike,takeCompletion,setReward,stats:view};
}
// Authored habitats lie on the playable route, clear of story checkpoints.
export const ENTRY_HABITATS=Object.freeze([
 {id:'ravine-stalker',x:2.6,z:68,radius:7,hp:60},
 {id:'grove-stalker',x:-2.6,z:99,radius:8,hp:60},
 {id:'gate-stalker',x:2.6,z:123,radius:7,hp:80}
].map(h=>Object.freeze(h)));
export const ENTRY_CHARACTER_SAVE_KEY='cyberworld-entry-character-v1';
const ENTRY_HUNT_REWARDS=Object.freeze({
 'ravine-stalker':Object.freeze({xp:35,item:'fang'}),
 'grove-stalker':Object.freeze({xp:45,item:'hide'}),
 'gate-stalker':Object.freeze({xp:60,item:'beast-core'})
});
export const ENTRY_EQUIPMENT=Object.freeze({
 'fang-blade':Object.freeze({slot:'weapon',rarity:'uncommon',attack:4,defense:0,cost:Object.freeze({fang:1})}),
 'hide-armor':Object.freeze({slot:'armor',rarity:'uncommon',attack:0,defense:3,cost:Object.freeze({hide:1})}),
 'core-blade':Object.freeze({slot:'weapon',rarity:'rare',attack:8,defense:0,cost:Object.freeze({'beast-core':1}),requires:'fang-blade'})
});
export const ENTRY_SKILLS=Object.freeze({
 'blade-mastery':Object.freeze({kind:'passive',cost:1,attack:3}),
 'iron-stance':Object.freeze({kind:'passive',cost:1,defense:2}),
 'crescent-strike':Object.freeze({kind:'active',cost:1,requires:'blade-mastery',cooldown:8})
});
function entryCraftInventory(records,crafted){
 const materials={fang:0,hide:0,'beast-core':0};
 for(const row of records.values())if(row.collected)materials[ENTRY_HUNT_REWARDS[row.id].item]++;
 for(const id of crafted)for(const [item,amount] of Object.entries(ENTRY_EQUIPMENT[id].cost))materials[item]-=amount;
 return materials;
}
// First clear of each authored habitat grants a permanent reward. Respawns
// remain practice opponents until a server-backed reward economy is available.
export function createEntryCharacter(caveCareer=null){
 const records=new Map(),crafted=new Set(),learned=new Set();let equipped={weapon:null,armor:null};
 function stats(){
  const inventory=entryCraftInventory(records,crafted);let xp=0;
  for(const row of records.values())xp+=ENTRY_HUNT_REWARDS[row.id].xp;
  const huntXP=xp,caveXP=Number.isSafeInteger(caveCareer?.xp)&&caveCareer.xp>=0&&caveCareer.xp<=900?caveCareer.xp:0;
  xp+=caveXP;
  const level=1+Math.floor(xp/50);
  if(caveCareer&&Number.isSafeInteger(caveCareer.trophies)&&caveCareer.trophies>=0&&caveCareer.trophies<=120)inventory['cave-trophy']=caveCareer.trophies;
  return {xp,level,nextXP:level*50,...(caveCareer?{caveXP,huntXP}:{}),skillPoints:Math.floor(huntXP/50)-[...learned].reduce((n,id)=>n+ENTRY_SKILLS[id].cost,0),learned:[...learned].sort(),attack:20+(level-1)*2+(ENTRY_EQUIPMENT[equipped.weapon]?.attack??0)+(learned.has('blade-mastery')?3:0),defense:(ENTRY_EQUIPMENT[equipped.armor]?.defense??0)+(learned.has('iron-stance')?2:0),inventory,equipped:{...equipped},crafted:[...crafted].sort(),cleared:records.size,drops:[...records.values()].filter(r=>!r.collected).map(r=>({...r,item:ENTRY_HUNT_REWARDS[r.id].item}))};
 }
 function defeat(id,x,z){
  const home=ENTRY_HABITATS.find(h=>h.id===id);
  if(!home||records.has(id)||!Number.isFinite(x)||!Number.isFinite(z)||Math.abs(x)>3.5||Math.abs(z-home.z)>home.radius)return false;
  records.set(id,{id,x,z,collected:false});return true;
 }
 function nearby(run){
  if(!run?.blade||!Number.isFinite(run.x)||!Number.isFinite(run.z))return null;
  const limit=route[run.step]?.limit??0;
  return stats().drops.filter(d=>ENTRY_HABITATS.find(h=>h.id===d.id).z<=limit&&Math.hypot(d.x-run.x,d.z-run.z)<=2.2).sort((a,b)=>Math.hypot(a.x-run.x,a.z-run.z)-Math.hypot(b.x-run.x,b.z-run.z)||a.id.localeCompare(b.id))[0]??null;
 }
 function collect(run){if(run.fight||run.lesson||run.choice||run.complete||run.open)return null;const drop=nearby(run);if(!drop)return null;records.get(drop.id).collected=true;return drop.item;}
 function canCraft(id){
  const recipe=Object.hasOwn(ENTRY_EQUIPMENT,id)?ENTRY_EQUIPMENT[id]:null;
  if(!recipe||crafted.has(id)||recipe.requires&&!crafted.has(recipe.requires))return false;
  const materials=entryCraftInventory(records,crafted);
  return Object.entries(recipe.cost).every(([item,amount])=>materials[item]>=amount);
 }
 function craft(id){if(!canCraft(id))return false;crafted.add(id);equipped[ENTRY_EQUIPMENT[id].slot]=id;return true;}
 function equip(id){
  if(!crafted.has(id))return false;
  equipped[ENTRY_EQUIPMENT[id].slot]=id;return true;
 }
 function unequip(slot){if(!Object.hasOwn(equipped,slot)||!equipped[slot])return false;equipped[slot]=null;return true;}
 function canLearn(id){const skill=Object.hasOwn(ENTRY_SKILLS,id)?ENTRY_SKILLS[id]:null;return !!skill&&!learned.has(id)&&(!skill.requires||learned.has(skill.requires))&&stats().skillPoints>=skill.cost;}
 function learn(id){if(!canLearn(id))return false;learned.add(id);return true;}
 function snapshot(){return {version:3,learned:[...learned].sort(),records:[...records.values()].map(r=>({...r})).sort((a,b)=>a.id.localeCompare(b.id)),crafted:[...crafted].sort(),equipped:{...equipped}};}
 function restore(raw){
  if(typeof raw!=='string'||raw.length>4096)return false;
  try{
   const data=JSON.parse(raw);if(![1,2,3].includes(data?.version)||!Array.isArray(data.records)||data.records.length>ENTRY_HABITATS.length)return false;
   const next=new Map();
   for(const row of data.records){
    const home=ENTRY_HABITATS.find(h=>h.id===row?.id);
    if(!home||next.has(row.id)||typeof row.collected!=='boolean'||!Number.isFinite(row.x)||!Number.isFinite(row.z)||Math.abs(row.x)>3.5||Math.abs(row.z-home.z)>home.radius)return false;
    next.set(row.id,{id:row.id,x:row.x,z:row.z,collected:row.collected});
   }
   const items=data.version>=2?data.crafted:[],slots=data.version>=2?data.equipped:{weapon:null,armor:null};
   if(!Array.isArray(items)||items.length>Object.keys(ENTRY_EQUIPMENT).length||new Set(items).size!==items.length||items.some(id=>typeof id!=='string'||!Object.hasOwn(ENTRY_EQUIPMENT,id)))return false;
   const owned=new Set(items);
   if(items.some(id=>ENTRY_EQUIPMENT[id].requires&&!owned.has(ENTRY_EQUIPMENT[id].requires))||Object.values(entryCraftInventory(next,owned)).some(n=>n<0))return false;
   if(!slots||Object.keys(slots).length!==2||!['weapon','armor'].every(slot=>Object.hasOwn(slots,slot)&&(slots[slot]===null||owned.has(slots[slot])&&ENTRY_EQUIPMENT[slots[slot]].slot===slot)))return false;
   const skills=data.version===3?data.learned:[];
   if(!Array.isArray(skills)||skills.length>Object.keys(ENTRY_SKILLS).length||new Set(skills).size!==skills.length||skills.some(id=>typeof id!=='string'||!Object.hasOwn(ENTRY_SKILLS,id)))return false;
   const learnedNext=new Set(skills),budget=Math.floor([...next.values()].reduce((sum,row)=>sum+ENTRY_HUNT_REWARDS[row.id].xp,0)/50);
   if(skills.some(id=>ENTRY_SKILLS[id].requires&&!learnedNext.has(ENTRY_SKILLS[id].requires))||skills.reduce((n,id)=>n+ENTRY_SKILLS[id].cost,0)>budget)return false;
   records.clear();for(const [id,row] of next)records.set(id,row);crafted.clear();for(const id of items)crafted.add(id);learned.clear();for(const id of skills)learned.add(id);equipped={weapon:slots.weapon,armor:slots.armor};return true;
  }catch{return false;}
 }
 return {defeat,nearby,collect,canCraft,craft,equip,unequip,canLearn,learn,stats,snapshot,restore};
}
// Read-only inventory projection. The economy and character stores remain
// authoritative; UI filtering cannot create, destroy or copy items.
export const ENTRY_QUICK_SLOTS=Object.freeze(['food','medicine','herbs']);
export const ENTRY_QUICK_SAVE_KEY='cyberworld-entry-quickbar-v1';
export function validEntryQuickSlots(slots){
 return Array.isArray(slots)&&slots.length===3&&slots.every(id=>id===null||ENTRY_QUICK_SLOTS.includes(id))&&new Set(slots.filter(id=>id!==null)).size===slots.filter(id=>id!==null).length;
}
export function createEntryQuickbar(){
 let slots=[...ENTRY_QUICK_SLOTS];
 function assign(index,id){
  if(!Number.isInteger(index)||index<0||index>=3||id!==null&&!ENTRY_QUICK_SLOTS.includes(id))return false;
  if(slots[index]===id)return false;
  const other=id===null?-1:slots.indexOf(id),old=slots[index];
  if(other>=0)slots[other]=old;
  slots[index]=id;return true;
 }
 function restore(raw){
  if(typeof raw!=='string'||raw.length>512)return false;
  try{const data=JSON.parse(raw);if(data?.version!==1||!validEntryQuickSlots(data.slots))return false;slots=[...data.slots];return true;}catch{return false;}
 }
 function reset(){slots=[...ENTRY_QUICK_SLOTS];}
 return {assign,restore,reset,slots:()=>[...slots],snapshot:()=>({version:1,slots:[...slots]})};
}
export function entryInventoryView(character=null,player=null,filter='all',slots=ENTRY_QUICK_SLOTS){
 const rows=[],quantity=n=>Number.isSafeInteger(n)&&n>0?n:0;
 if(player)for(const id of ENTRY_GOODS){
  const count=quantity(player.inventory?.[id]);if(!count)continue;
  rows.push({id,source:'economy',category:ENTRY_QUICK_SLOTS.includes(id)?'consumables':'materials',quantity:count,rarity:'common',equipped:false});
 }
 if(character){
  for(const id of ['fang','hide','beast-core','cave-trophy']){
   const count=quantity(character.inventory?.[id]);if(count)rows.push({id,source:id==='cave-trophy'?'cave':'hunt',category:'materials',quantity:count,rarity:['beast-core','cave-trophy'].includes(id)?'rare':'uncommon',equipped:false});
  }
  for(const id of Object.keys(ENTRY_EQUIPMENT)){
   const recipe=ENTRY_EQUIPMENT[id];if(character.crafted?.includes(id))rows.push({id,source:'gear',category:'equipment',quantity:1,rarity:recipe.rarity,equipped:character.equipped?.[recipe.slot]===id});
  }
 }
 const used=player?ENTRY_GOODS.reduce((sum,id)=>sum+quantity(player.inventory?.[id]),0):0;
 return {coins:player?quantity(player.coins):null,used,capacity:player?.capacity??null,total:rows.length,rows:rows.filter(row=>filter==='all'||row.category===filter),quickSlots:(validEntryQuickSlots(slots)?slots:ENTRY_QUICK_SLOTS).map((id,i)=>({key:String(i+1),id,quantity:id===null?0:quantity(player?.inventory?.[id])}))};
}
export const ENTRY_RESOURCE_COSTS=Object.freeze({attack:8,dodge:18,guard:10,crescent:25});
export function createEntryCombatResources(){
 let mana=100,stamina=100,exhausted=0,focus=0,regenerationDelay=0;
 function canSpend(kind){if(!Object.hasOwn(ENTRY_RESOURCE_COSTS,kind))return false;return kind==='crescent'?mana>=ENTRY_RESOURCE_COSTS[kind]:stamina>=ENTRY_RESOURCE_COSTS[kind];}
 function spend(kind){
  if(!canSpend(kind))return false;
  if(kind==='crescent'){mana-=ENTRY_RESOURCE_COSTS[kind];focus=3;}
  else{stamina-=ENTRY_RESOURCE_COSTS[kind];regenerationDelay=.85;if(stamina<10)exhausted=2.5;}
  return true;
 }
 function step(dt,active=false){
  const h=Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0));
  exhausted=Math.max(0,exhausted-h);focus=Math.max(0,focus-h);
  regenerationDelay=Math.max(0,regenerationDelay-h);
  mana=Math.min(100,mana+h*(active?3:7));
  if(regenerationDelay===0)stamina=Math.min(100,stamina+h*(exhausted>0?8:active?14:25));
 }
 function restoreStamina(amount){stamina=Math.min(100,stamina+Math.max(0,Math.min(30,Number.isFinite(amount)?amount:0)));}
 function attackMultiplier(){return exhausted>0?.8:focus>0?1.15:1;}
 function stats(){return {mana,stamina,maxMana:100,maxStamina:100,exhausted,focus,regenerationDelay,attackMultiplier:attackMultiplier()};}
 return {canSpend,spend,step,restoreStamina,attackMultiplier,stats};
}
export const ENTRY_CONSUMABLES=Object.freeze({food:Object.freeze({stamina:30}),medicine:Object.freeze({heal:25,cleanse:'bleed'}),herbs:Object.freeze({cleanse:'poison'})});
// Effects refresh duration without stacking. Periodic damage uses active
// simulation seconds; story fights and escort mode pause it.
export function createEntryAilments(){
 const effects=new Map();let cooldown=0;
 function inflict(id,resistance=0){
  if(!['poison','bleed'].includes(id))return false;
  const duration=(id==='poison'?6:4)*(1-Math.max(0,Math.min(.5,Number.isFinite(resistance)?resistance:0)));
  const prior=effects.get(id);effects.set(id,{remaining:Math.max(prior?.remaining??0,duration),untilTick:prior?.untilTick??1});return true;
 }
 function step(dt,eligible=true){
  const h=Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0));cooldown=Math.max(0,cooldown-h);
  if(!eligible)return null;
  let damage=0;
  for(const [id,e] of effects){
   const elapsed=Math.min(e.remaining,h);e.remaining=Math.max(0,e.remaining-elapsed);e.untilTick-=elapsed;
   if(e.untilTick<=1e-8){damage+=id==='poison'?2:3;e.untilTick+=1;}
   if(e.remaining<=1e-8)effects.delete(id);
  }
  return damage?{damage,guarded:false,periodic:true}:null;
 }
 function canUse(good,run,resources){
  if(cooldown>0||!run?.blade||run.fight||run.lesson||run.choice||run.complete||run.open||run.hp<=0||run.attack>0||run.dodge>0||run.guard>0)return false;
  return good==='food'?resources.stats().stamina<100:good==='medicine'?run.hp<100||effects.has('bleed'):good==='herbs'?effects.has('poison'):false;
 }
 function use(good,run,resources,consume){
  if(!canUse(good,run,resources)||typeof consume!=='function'||!consume(good))return false;
  const item=ENTRY_CONSUMABLES[good];if(item.heal)run.hp=Math.min(100,run.hp+item.heal);if(item.stamina)resources.restoreStamina(item.stamina);if(item.cleanse)effects.delete(item.cleanse);cooldown=2;return true;
 }
 function clear(){effects.clear();}
 return {inflict,step,canUse,use,clear,stats:()=>({cooldown,effects:Object.fromEntries([...effects].map(([id,e])=>[id,e.remaining]))})};
}
// Runtime cooldown is session-local and is not cleared by checkpoint recovery.
export function createEntrySkillRuntime(character,resources=null){
 let remaining=0,casts=0;
 function step(dt){remaining=Math.max(0,remaining-Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0)));}
 function cast(run,eligible,hit){
  if(!eligible||!run.blade||run.attack>0||run.dodge>0||run.guard>0||remaining>0||!character.stats().learned.includes('crescent-strike')||typeof hit!=='function')return false;
  if(resources&&!resources.canSpend('crescent'))return false;
  if(!hit())return false;
  resources?.spend('crescent');
  remaining=ENTRY_SKILLS['crescent-strike'].cooldown;casts++;return true;
 }
 return {step,cast,stats:()=>({remaining,casts,cooldown:ENTRY_SKILLS['crescent-strike'].cooldown})};
}
export function createEntryWildlife({damage=()=>20,onDefeat=()=>{}}={}){
 const creatures=ENTRY_HABITATS.map((home,slot)=>({home,slot,x:home.x,z:home.z,yaw:0,hp:home.hp,phase:'patrol',timer:0,patrol:0}));
 let defeated=0,respawns=0;
 const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
 function moveToward(e,x,z,speed,h,stop=0){
  const dx=x-e.x,dz=z-e.z,d=Math.hypot(dx,dz);if(d<=.001)return;
  const travel=Math.min(Math.max(0,d-stop),speed*h);e.yaw=Math.atan2(dx,dz);
  e.x=Math.max(-3.5,Math.min(3.5,e.x+dx/d*travel));e.z=Math.max(e.home.z-e.home.radius,Math.min(e.home.z+e.home.radius,e.z+dz/d*travel));
 }
 function reset(e){Object.assign(e,{x:e.home.x,z:e.home.z,yaw:0,hp:e.home.hp,phase:'patrol',timer:0,patrol:0});}
 function step(run,dt,eligible=true){
  const h=Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0));
  const limit=route[run.step]?.limit??0;
  let damage=0,guarded=false,status=null;
  for(const e of creatures){
   if(e.home.z>limit||!run.blade)continue;
   if(e.phase==='dead'){
    e.timer=Math.max(0,e.timer-h);
    if(e.timer===0&&distance(e.home,run)>8){reset(e);respawns++;}
    continue;
   }
   if(!eligible){if(e.phase!=='patrol')e.phase='return';}
   else if(e.phase==='patrol'&&distance(e,run)<5&&distance(e.home,run)<=e.home.radius)e.phase='chase';
   if(['chase','warn','recover'].includes(e.phase)&&distance(e.home,run)>e.home.radius+1)e.phase='return';
   if(e.phase==='return'){
    moveToward(e,e.home.x,e.home.z,3,h);
    if(distance(e,e.home)<.2){reset(e);}continue;
   }
   if(e.phase==='patrol'){
    e.patrol+=h;moveToward(e,e.home.x+.55*Math.sin(e.patrol*.7),e.home.z+1.6*Math.sin(e.patrol*.43),1.15,h);continue;
   }
   if(e.phase==='chase'){
    if(distance(e,run)<=1.6){e.phase='warn';e.timer=.9;}
    else moveToward(e,run.x,run.z,3.6,h,1.4);
   }else if(e.phase==='warn'){
    e.timer-=h;if(e.timer>0)continue;
    if(eligible&&distance(e,run)<=2.25&&run.dodge<=0&&damage===0){guarded=run.guard>0;damage=guarded?4:12;if(!guarded)status=e.home.id==='grove-stalker'?'poison':e.home.id==='gate-stalker'?'bleed':null;}
    e.phase='recover';e.timer=1;
   }else if(e.phase==='recover'){
    e.timer-=h;if(e.timer<=0)e.phase='chase';
   }
  }
  return damage?{damage,guarded,status}:null;
 }
 function strike(run,yaw,eligible=true,skill=false){
  if(!eligible||!run.blade||!Number.isFinite(yaw))return false;
  const limit=route[run.step]?.limit??0;
  const hit=creatures.filter(e=>e.phase!=='dead'&&e.home.z<=limit).map(e=>{const dx=e.x-run.x,dz=e.z-run.z,d=Math.hypot(dx,dz);return {e,d,front:d<=.25?1:(Math.sin(yaw)*dx+Math.cos(yaw)*dz)/d};}).filter(x=>x.d<=(skill?3.4:2.8)&&x.front>=(skill?-.2:.15)).sort((a,b)=>a.d-b.d||a.e.slot-b.e.slot)[0];
  if(!hit)return false;
  const e=hit.e,amount=damage(),base=Math.max(1,Math.min(55,Number.isFinite(amount)?amount:20));e.hp=Math.max(0,e.hp-(skill?Math.round(base*1.6):base));
  if(e.hp===0){e.phase='dead';e.timer=30;defeated++;onDefeat(e.home.id,e.x,e.z);}
  else{e.phase='recover';e.timer=.55;}
  return true;
 }
 function retreat(){for(const e of creatures)if(e.phase!=='dead'&&e.phase!=='patrol')e.phase='return';}
 function stats(run){
  const limit=route[run.step]?.limit??0;
  return {defeated,respawns,creatures:creatures.filter(e=>run.blade&&e.home.z<=limit).map(e=>({id:e.home.id,slot:e.slot,x:e.x,z:e.z,yaw:e.yaw,hp:e.hp,maxHP:e.home.hp,phase:e.phase,timer:Math.max(0,e.timer),role:'wildlife'}))};
 }
 return {step,strike,retreat,stats};
}
export function applyEntryWildlifeImpact(run,hit,defense=0){
 if(!hit||!Number.isFinite(hit.damage)||hit.damage<=0||run.fight||run.lesson||run.choice||run.complete||run.open)return false;
 const damage=Math.max(1,hit.damage-Math.max(0,Math.min(8,Number.isFinite(defense)?defense:0)));
 run.hp=Math.max(0,run.hp-damage);const lethal=run.hp===0;
 if(lethal){recover(run);run.notes='retry';}
 run.impact={damage,guarded:!!hit.guarded,lethal};
 return true;
}
export function entryTerritoryStatus(graph,quests=[]){
 const districts=ENTRY_TERRITORIES.map(d=>({...d,guardReports:0,residentReports:0})),seen=new Set();
 for(const q of quests){
  if(q?.status!=='claimed'||seen.has(q.issuer))continue;
  const p=graph.context(q.issuer,480)?.profile,d=districts.find(d=>d.id===p?.district);
  if(!d)continue;
  seen.add(q.issuer);
  if(p.faction==='faction:guard')d.guardReports++;else d.residentReports++;
 }
 const joint=districts.filter(d=>d.guardReports>0&&d.residentReports>0).length;
 return {diplomacy:'cooperative',jointCoverage:joint,districts};
}
export function entryTerritoryLine(id,status,locale='en'){
 const d=status?.districts.find(d=>d.id===id);if(!d)return '';
 const vi=locale==='vi',names=vi?{awakening:'Khởi Nguyên',training:'Luyện Võ',ravine:'Khe Núi',instructor:'Giáo Quan',garden:'Vườn Sương',gate:'Cổng Trắng'}:{awakening:'Awakening',training:'Training',ravine:'Ravine',instructor:'Instructor',garden:'Garden',gate:'Gate'};
 const owner=vi?(d.authority==='faction:guard'?'Ngọc Vệ':'Cộng đồng hành hương'):ENTRY_FACTIONS[d.authority];
 return names[id]+' | '+(vi?'Quản lý: ':'Authority: ')+owner+' | '+(vi?'Hợp tác':'Cooperative')+' | '+(vi?'Báo cáo: ':'Reports: ')+d.guardReports+' / '+d.residentReports;
}
function factionErrand(profile){
 const d=ENTRY_TERRITORIES.find(d=>d.id===profile.district);
 return {type:profile.faction==='faction:guard'?'faction-watch-report':'faction-supply-report',target:[0,d.z]};
}
// Events are derived from current resources; no synthetic stock is created.
export function entryDistrictEvents(stocks,weather=null){
 const events=[];
 for(const d of ENTRY_TERRITORIES){
  const s=stocks?.[d.id];if(!s)continue;
  if(Number.isFinite(s.food)&&s.food<12)events.push({id:d.id+':food-shortage',district:d.id,type:'food-shortage',severity:s.food<4?'critical':'warning',quantity:s.food});
  if(Number.isFinite(s.medicine)&&s.medicine<2)events.push({id:d.id+':medicine-shortage',district:d.id,type:'medicine-shortage',severity:s.medicine===0?'critical':'warning',quantity:s.medicine});
  if(weather?.retreat)events.push({id:d.id+':storm-disruption',district:d.id,type:'storm-disruption',severity:'warning'});
 }
 return events;
}
export function entryEventLine(events,district,locale='en'){
 const vi=locale==='vi',local=events.filter(e=>e.district===district);
 if(!local.length)return vi?'Hiện không có cảnh báo tại khu vực.':'No current district alerts.';
 const labels=vi?{'food-shortage':'Thiếu thực phẩm','medicine-shortage':'Thiếu thuốc','storm-disruption':'Gián đoạn do mưa lớn'}:{'food-shortage':'Food shortage','medicine-shortage':'Medicine shortage','storm-disruption':'Storm disruption'};
 return local.map(e=>labels[e.type]+(e.quantity===undefined?'':' ('+e.quantity+')')+(e.severity==='critical'?(vi?' — nghiêm trọng':' — critical'):'')).join(' | ');
}
function eventErrand(profile,type){
 const d=ENTRY_TERRITORIES.find(d=>d.id===profile.district);
 if(!d||!['food-shortage','medicine-shortage','storm-disruption'].includes(type))return null;
 return {type:'event-'+type,target:[0,d.z]};
}
export function entryFactionStanding(graph,claimed=[]){
 const points=Object.fromEntries(Object.keys(ENTRY_FACTIONS).map(id=>[id,0])),seen=new Set();
 for(const q of claimed){
  if(q?.status!=='claimed'||seen.has(q.issuer))continue;
  const faction=graph.context(q.issuer,480)?.profile.faction;
  if(!Object.hasOwn(points,faction))continue;
  seen.add(q.issuer);points[faction]++;
 }
 return Object.fromEntries(Object.entries(points).map(([id,score])=>[id,{score,rank:score>=10?'honored':score>=3?'respected':'neutral',discount:score>=10?.10:score>=3?.05:0}]));
}
export function entryFactionLine(id,standing,locale='en'){
 const vi=locale==='vi',names=vi?{'faction:guard':'Ngọc Vệ','faction:residents':'Cộng đồng hành hương'}:ENTRY_FACTIONS;
 const rank=vi?{neutral:'Trung lập',respected:'Được kính trọng',honored:'Được vinh danh'}:{neutral:'Neutral',respected:'Respected',honored:'Honored'};
 const value=standing?.[id];if(!value)return '';
 return names[id]+' | '+rank[value.rank]+' | '+value.score+' '+(vi?'danh vọng':'reputation');
}
export function createEntryQuestEngine(graph){
 const ledger=new Map();let active=null,reputation=0;
 const view=q=>q?{...q,target:[...q.target]}:null;
 function offer(id,minute,kind='standard',events=[]){
  const context=graph.context(id,minute);if(!context)return null;
  const p=context.profile;
  if(ledger.has(id))return view(ledger.get(id));
  const type=p.occupation==='guard'?'route-inspection':p.occupation==='merchant'||p.occupation==='cook'?'supply-check':'district-survey';
  // Keep the target on the existing main route rather than inventing props.
  const z=Math.max(22,Math.min(138,Math.round(p.home[1])));
  const event=kind==='event'?events.find(e=>e.district===p.district):null;
  const task=kind==='event'?eventErrand(p,event?.type):kind==='faction'?factionErrand(p):{type,target:[0,z]};
  if(!task)return null;
  return {id:'entry-errand:'+id,issuer:id,...task,status:'offered',reward:1};
 }
 function accept(id,minute,kind='standard',events=[],expectedType=null){
  if(active||ledger.has(id))return null;
  const q=offer(id,minute,kind,events);if(expectedType!==null&&q?.type!==expectedType)return null;if(!q||q.status!=='offered')return null;
  q.status='active';ledger.set(id,q);active=q;return view(q);
 }
 function observe(player){
  if(!active||active.status!=='active'||!player||!Number.isFinite(player.x)||!Number.isFinite(player.z))return false;
  if(Math.hypot(player.x-active.target[0],player.z-active.target[1])>1.6)return false;
  active.status='ready';return true;
 }
 function claim(id,minute){
  if(!active||active.issuer!==id||active.status!=='ready')return null;
  active.status='claimed';reputation+=active.reward;
  graph.remember(id,{kind:'quest',subject:'player:local',minute});
  graph.socialize(id,'player:local',minute,'quest');
  const q=view(active);active=null;return q;
 }
 function standings(){return entryFactionStanding(graph,[...ledger.values()]);}
 function territories(){return entryTerritoryStatus(graph,[...ledger.values()]);}
 function stats(){let claimed=0;for(const q of ledger.values())if(q.status==='claimed')claimed++;
  return {issued:ledger.size,claimed,reputation,factions:standings(),territories:territories(),active:view(active)};
 }
 function snapshot(){return Array.from(ledger.values(),view);}
 function restore(rows){
  if(!Array.isArray(rows)||rows.length>graph.stats().npcs)return false;
  const next=new Map();let pending=null,earned=0;
  for(const row of rows){
   if(!row||next.has(row.issuer)||!['active','ready','claimed'].includes(row.status))return false;
   const p=graph.context(row.issuer,480)?.profile;if(!p)return false;
   const type=p.occupation==='guard'?'route-inspection':p.occupation==='merchant'||p.occupation==='cook'?'supply-check':'district-survey';
   const standard={type,target:[0,Math.max(22,Math.min(138,Math.round(p.home[1])))]},variant=factionErrand(p),event=typeof row.type==='string'&&row.type.startsWith('event-')?eventErrand(p,row.type.slice(6)):null,task=event??(row.type===variant.type?variant:standard);
   const target=task.target;
   if(row.id!=='entry-errand:'+row.issuer||row.type!==task.type||row.reward!==1||!Array.isArray(row.target)||row.target.length!==2||row.target.some((v,i)=>v!==target[i]))return false;
   const entry={id:row.id,issuer:row.issuer,type:task.type,target,status:row.status,reward:1};
   if(entry.status==='claimed')earned++;else{if(pending)return false;pending=entry;}
   next.set(entry.issuer,entry);
  }
  ledger.clear();for(const [id,row] of next)ledger.set(id,row);
  active=pending;reputation=earned;return true;
 }
 return {offer,accept,observe,claim,stats,snapshot,restore,standings,territories};
}
export function entryQuestLine(quest,locale='en'){
 if(!quest)return locale==='vi'?'Chưa có việc phù hợp.':'No errand available.';
 const vi=locale==='vi',names=vi?{'route-inspection':'Kiểm tra tuyến đường','supply-check':'Kiểm tra đường tiếp tế','district-survey':'Khảo sát khu vực','faction-watch-report':'Báo cáo an ninh khu vực','faction-supply-report':'Báo cáo tiếp tế khu vực','event-food-shortage':'Khảo sát thiếu thực phẩm','event-medicine-shortage':'Khảo sát thiếu thuốc','event-storm-disruption':'Khảo sát ảnh hưởng mưa lớn'}:{'route-inspection':'Route inspection','supply-check':'Supply route check','district-survey':'District survey','faction-watch-report':'District watch report','faction-supply-report':'District supply report','event-food-shortage':'Food shortage survey','event-medicine-shortage':'Medicine shortage survey','event-storm-disruption':'Storm disruption survey'};
 if(quest.status==='claimed')return vi?'Đã hoàn thành. Danh vọng +1.':'Completed. Reputation +1.';
 if(quest.status==='ready')return vi?'Đã khảo sát. Hãy báo cáo với người giao việc.':'Survey complete. Report to the issuer.';
 return names[quest.type]+(vi?': đến điểm trên đường chính, tọa độ Z = ':': visit the main route at Z = ')+quest.target[1]+(vi?' m, sau đó quay lại.':' m, then return.');
}

// Versioned local save; derived profiles and reward totals are rebuilt.
// Entire snapshot is validated against independent scratch state first.
export const ENTRY_WORLD_SAVE_KEY='cyberworld-entry-world-v1';
export function encodeEntryWorld(graph,quests,minute,economy=null){
 if(!Number.isSafeInteger(minute)||minute<480||minute>1e9)throw Error('invalid world minute');
 const data={version:economy?2:1,minute,memories:graph.snapshot(),quests:quests.snapshot()};
 if(economy)data.economy=economy.snapshot();
 data.social=graph.socialSnapshot();
 return JSON.stringify(data);
}
export function restoreEntryWorld(raw,actors,graph,quests,economy=null){
 if(typeof raw!=='string'||raw.length>512000)return null;
 try{
  const data=JSON.parse(raw);
  if(![1,2].includes(data?.version)||!Number.isSafeInteger(data.minute)||data.minute<480||data.minute>1e9||data.version===2&&!economy)return null;
  const scratch=createEntryKnowledgeGraph(actors,{memoryLimit:graph.stats().memoryLimit}),ledger=createEntryQuestEngine(scratch);
  if(!scratch.restore(data.memories,data.minute)||!ledger.restore(data.quests)||!scratch.restoreSocial(data.social??[],data.minute))return null;
  const scratchEconomy=economy?createEntryEconomy(actors,scratch,data.minute):null;
  const economicState=data.version===2?data.economy:scratchEconomy?.snapshot();
  if(scratchEconomy&&!scratchEconomy.restore(economicState,data.minute))return null;
  // Validate all subsystems before replacing the live state.
  if(!graph.restore(data.memories,data.minute)||!quests.restore(data.quests)||!graph.restoreSocial(data.social??[],data.minute))return null;
  if(economy&&!economy.restore(economicState,data.minute))return null;
  return data.minute;
 }catch{return null;}
}

// Reserved global NPC address space. Allocation is not content generation.
export const WORLD_NPC_CAPACITY=24_000_000;
export const WORLD_SHARD_SIZE=200;
export const WORLD_SHARD_COUNT=WORLD_NPC_CAPACITY/WORLD_SHARD_SIZE;
export function worldNPCAddress(ordinal){
 if(!Number.isSafeInteger(ordinal)||ordinal<0||ordinal>=WORLD_NPC_CAPACITY)throw RangeError('NPC ordinal out of range');
 return {id:'cw:npc:'+String(ordinal+1).padStart(8,'0'),ordinal,shard:Math.floor(ordinal/WORLD_SHARD_SIZE),slot:ordinal%WORLD_SHARD_SIZE};
}
export function parseWorldNPCAddress(id){
 if(typeof id!=='string'||!/^cw:npc:[0-9]{8}$/.test(id))return null;
 const ordinal=Number(id.slice(7))-1;
 if(ordinal<0||ordinal>=WORLD_NPC_CAPACITY)return null;
 return worldNPCAddress(ordinal);
}
export function worldShardManifest(shard){
 if(!Number.isSafeInteger(shard)||shard<0||shard>=WORLD_SHARD_COUNT)throw RangeError('invalid shard');
 const first=shard*WORLD_SHARD_SIZE;
 return {shard,count:WORLD_SHARD_SIZE,first:worldNPCAddress(first).id,last:worldNPCAddress(first+WORLD_SHARD_SIZE-1).id};
}
// Loaded graph routing by stable alias, with a bounded cache of explicitly
// supplied shards. Missing shards remain unloaded, never silently fabricated.
export function createWorldGraphRouter({maxLoaded=8}={}){
 if(!Number.isSafeInteger(maxLoaded)||maxLoaded<1||maxLoaded>64)throw Error('invalid shard cache size');
 const loaded=new Map();
 let evictions=0;
 function mount(shard,entries,graph){
  worldShardManifest(shard);
  if(!Array.isArray(entries)||entries.length>WORLD_SHARD_SIZE||typeof graph?.context!=='function')throw Error('invalid graph shard');
  const aliases=new Map(),seen=new Set();
  for(const e of entries){
   const address=parseWorldNPCAddress(e.id);
   if(!address||address.shard!==shard||aliases.has(e.id)||seen.has(e.alias)||!graph.context(e.alias,480))throw Error('invalid shard entry');
   aliases.set(e.id,e.alias);seen.add(e.alias);
  }
  if(loaded.has(shard))loaded.delete(shard);
  loaded.set(shard,{aliases,graph});
  while(loaded.size>maxLoaded){loaded.delete(loaded.keys().next().value);evictions++;}
 }
 function resolve(id,minute){
  const address=parseWorldNPCAddress(id);if(!address)return {status:'invalid'};
  const shard=loaded.get(address.shard);
  if(!shard)return {status:'unloaded',address};
  loaded.delete(address.shard);loaded.set(address.shard,shard);
  const alias=shard.aliases.get(id),context=alias?shard.graph.context(alias,minute):null;
  if(!context)return {status:'unassigned',address};
  return {status:'loaded',address,context};
 }
 function stats(){return {capacity:WORLD_NPC_CAPACITY,shardSize:WORLD_SHARD_SIZE,shards:WORLD_SHARD_COUNT,loadedShards:loaded.size,loadedNPCs:Array.from(loaded.values()).reduce((n,s)=>n+s.aliases.size,0),maxLoaded,evictions};}
 return {mount,resolve,stats};
}
export function mountEntryWorldGraph(actors,graph,router=createWorldGraphRouter()){
 const entries=actors.map(a=>{
  const match=/^entry-npc-([0-9]{3})$/.exec(a.id);
  if(!match||Number(match[1])<1||Number(match[1])>200)throw Error('invalid entry NPC alias');
  return {id:worldNPCAddress(Number(match[1])-1).id,alias:a.id};
 });
 router.mount(0,entries,graph);
 return {router,entries};
}

// Read-only cross-scene profile. Never import a balance or inventory into
// another economy. Entry world projection checks only the wallet/bag fields;
// full world validation remains the responsibility of the Entry runtime.
export function readEntryAdventureProfile(storage,caveCareer=null){
 const checkpoint=loadCheckpoint(storage);
 const character=createEntryCharacter(caveCareer),quickbar=createEntryQuickbar();
 const c=loadRedundantSave(storage,ENTRY_CHARACTER_SAVE_KEY,raw=>character.restore(raw),4096);
 const q=loadRedundantSave(storage,ENTRY_QUICK_SAVE_KEY,raw=>quickbar.restore(raw),512);
 const w=loadRedundantSave(storage,ENTRY_WORLD_SAVE_KEY,raw=>{
  try{
   const data=JSON.parse(raw),e=data?.economy,p=e?.player;
   if(data?.version!==2||![1,2,3].includes(e?.version)||!Number.isSafeInteger(data.minute)||data.minute<480||data.minute>1e9||e.last!==Math.floor(data.minute/30)||!Number.isSafeInteger(p?.coins)||p.coins<0||!p.inventory||Object.keys(p.inventory).length!==ENTRY_GOODS.length||!ENTRY_GOODS.every(g=>Number.isSafeInteger(p.inventory[g])&&p.inventory[g]>=0&&p.inventory[g]<=40)||Object.values(p.inventory).reduce((a,b)=>a+b,0)>40)return false;
   if(![e.wallets,e.treasuries].every(v=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.values(v).every(n=>Number.isSafeInteger(n)&&n>=0)))return false;
   return {coins:p.coins,inventory:{...p.inventory},capacity:40};
  }catch{return false;}
 },512000);
 return {checkpoint:checkpoint.save,character:c.result===null&&!(c.source==='empty'&&caveCareer?.xp>0)?null:character.stats(),quickSlots:q.result===null?null:quickbar.slots(),entryWallet:w.result,sources:{checkpoint:checkpoint.source,character:c.source,quickbar:q.source,entryWallet:w.source}};
}

 // Isolated transfer protocol for a future shared economic authority.
 // One canonical record holds both accounts and the receipt window. Do not
 // seed it from live balances until their existing writers are migrated.
export const CROSS_TRANSFER_KEY='cyberworld-cross-transfer-review-v1';
export const CROSS_TRANSFER_ASSETS=Object.freeze(['coins','food','wood','medicine']);
const crossRegions=['entry','village'],crossReceiptLimit=32;
const crossInt=(n,max=1000000)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
function validCrossAccount(a){
 return a&&typeof a==='object'&&!Array.isArray(a)&&Object.keys(a).length===CROSS_TRANSFER_ASSETS.length&&CROSS_TRANSFER_ASSETS.every(g=>crossInt(a[g],g==='coins'?1000000:40))&&CROSS_TRANSFER_ASSETS.slice(1).reduce((n,g)=>n+a[g],0)<=40;
}
function validCrossRequest(p){
 return p&&crossInt(p.seq,Number.MAX_SAFE_INTEGER)&&p.seq>0&&p.id==='cw-transfer:'+p.seq&&crossRegions.includes(p.from)&&crossRegions.includes(p.to)&&p.from!==p.to&&CROSS_TRANSFER_ASSETS.includes(p.asset)&&crossInt(p.amount,p.asset==='coins'?1000000:40)&&p.amount>0;
}
function crossSame(a,b){return ['id','seq','from','to','asset','amount'].every(k=>a[k]===b[k]);}
function crossTotals(accounts){return Object.fromEntries(CROSS_TRANSFER_ASSETS.map(g=>[g,accounts.entry[g]+accounts.village[g]]));}
function parseCrossTransfer(raw){
 if(typeof raw!=='string'||raw.length>16384)return null;
 try{
  const s=JSON.parse(raw);
  if(s?.version!==1||!crossInt(s.seq,Number.MAX_SAFE_INTEGER)||!crossRegions.every(k=>validCrossAccount(s.accounts?.[k]))||!s.totals||!CROSS_TRANSFER_ASSETS.every(g=>s.totals[g]===crossTotals(s.accounts)[g])||!Array.isArray(s.receipts)||s.receipts.length!==Math.min(s.seq,crossReceiptLimit))return null;
  for(let i=0;i<s.receipts.length;i++){const p=s.receipts[i];if(!validCrossRequest(p)||p.seq!==s.seq-s.receipts.length+i+1)return null;}
  return s;
 }catch{return null;}
}
export function createCrossTransferReview(storage){
 function read(){
  try{const raw=storage.getItem(CROSS_TRANSFER_KEY);return raw===null?{status:'empty'}:parseCrossTransfer(raw)?{status:'ready',state:parseCrossTransfer(raw)}:{status:'invalid'};}catch{return {status:'unavailable'};}
 }
 function write(next,prior){
  const raw=JSON.stringify(next);
  try{storage.setItem(CROSS_TRANSFER_KEY,raw);}catch{}
  const after=read();
  if(after.status==='ready'&&JSON.stringify(after.state)===raw)return 'committed';
  if(prior===null?after.status==='empty':after.status==='ready'&&JSON.stringify(after.state)===JSON.stringify(prior))return 'not-committed';
  return 'unknown';
 }
 function initialize(accounts){
  const current=read();if(current.status!=='empty')return {ok:false,reason:current.status};
  if(!crossRegions.every(k=>validCrossAccount(accounts?.[k])))return {ok:false,reason:'invalid-account'};
  const copy=Object.fromEntries(crossRegions.map(k=>[k,Object.fromEntries(CROSS_TRANSFER_ASSETS.map(g=>[g,accounts[k][g]]))]));
  const outcome=write({version:1,seq:0,accounts:copy,totals:crossTotals(copy),receipts:[]},null);
  return {ok:outcome==='committed',reason:outcome};
 }
 function prepare(from,to,asset,amount){
  const r=read();if(r.status!=='ready'||r.state.seq===Number.MAX_SAFE_INTEGER)return null;
  const seq=r.state.seq+1,p={id:'cw-transfer:'+seq,seq,from,to,asset,amount};
  return validCrossRequest(p)?p:null;
 }
 function commit(p){
  if(!validCrossRequest(p))return {ok:false,reason:'invalid'};
  const r=read();if(r.status!=='ready')return {ok:false,reason:r.status};
  const s=r.state,previous=s.receipts.find(o=>o.seq===p.seq);
  if(p.seq<=s.seq)return previous&&crossSame(previous,p)?{ok:true,reason:'already-committed',id:p.id}:{ok:false,reason:'stale-or-conflict'};
  if(p.seq!==s.seq+1)return {ok:false,reason:'sequence'};
  const accounts={entry:{...s.accounts.entry},village:{...s.accounts.village}};
  if(accounts[p.from][p.asset]<p.amount)return {ok:false,reason:'insufficient'};
  accounts[p.from][p.asset]-=p.amount;accounts[p.to][p.asset]+=p.amount;
  if(!validCrossAccount(accounts[p.to]))return {ok:false,reason:'capacity'};
  const receipt=Object.fromEntries(['id','seq','from','to','asset','amount'].map(k=>[k,p[k]]));
  const next={...s,seq:p.seq,accounts,receipts:[...s.receipts,receipt].slice(-crossReceiptLimit)};
  const outcome=write(next,s);
  return {ok:outcome==='committed',reason:outcome,id:p.id};
 }
 return {initialize,prepare,commit,read};
}

export const REGIONAL_CLEARING_KEY='cyberworld-regional-clearing-review-v1';
// Review only: settle via local treasuries and warehouses, using native
// economy validators and a single canonical record for both snapshots.
export function createRegionalClearingReview(storage,makeEntry,makeVillage){
 function validate(s){
  if(s?.version!==1||!crossInt(s.seq,Number.MAX_SAFE_INTEGER)||!Number.isSafeInteger(s.minute)||s.minute<480||s.minute>1e9||!Array.isArray(s.receipts)||s.receipts.length!==Math.min(s.seq,32))return false;
  for(let i=0;i<s.receipts.length;i++){const r=s.receipts[i];if(!validCrossRequest(r)||r.seq!==s.seq-s.receipts.length+i+1)return false;}
  return s.entry?.version===3&&s.village?.version===5&&makeEntry().restore(s.entry,s.minute)&&makeVillage().restore(JSON.stringify(s.village));
 }
 function read(){
  try{const raw=storage.getItem(REGIONAL_CLEARING_KEY);if(raw===null)return {status:'empty'};if(typeof raw!=='string'||raw.length>600000)return {status:'invalid'};const state=JSON.parse(raw);return validate(state)?{status:'ready',state}:{status:'invalid'};}catch{return {status:'unavailable'};}
 }
 function write(next,previous){
  if(!validate(next))return 'invalid';
  const raw=JSON.stringify(next);if(raw.length>600000)return 'capacity';
  try{storage.setItem(REGIONAL_CLEARING_KEY,raw);}catch{}
  const r=read();if(r.status==='ready'&&JSON.stringify(r.state)===raw)return 'committed';
  if(previous===null?r.status==='empty':r.status==='ready'&&JSON.stringify(r.state)===JSON.stringify(previous))return 'not-committed';
  return 'unknown';
 }
 function initialize(entry,village,minute){
  const r=read();if(r.status!=='empty')return {ok:false,reason:r.status};
  const outcome=write({version:1,seq:0,minute,entry,village,receipts:[]},null);
  return {ok:outcome==='committed',reason:outcome};
 }
 function prepare(from,to,asset,amount){
  const r=read();if(r.status!=='ready'||r.state.seq===Number.MAX_SAFE_INTEGER)return null;
  const seq=r.state.seq+1,p={id:'cw-transfer:'+seq,seq,from,to,asset,amount};
  return validCrossRequest(p)?p:null;
 }
 function clearEntry(s,asset,delta){
  const p=s.player,key=Object.keys(s.treasuries).sort()[0];
  if(!key)return false;
  if(asset==='coins'){
   if(p.coins+delta<0||s.treasuries[key]-delta<0)return false;
   p.coins+=delta;s.treasuries[key]-=delta;
  }else{
   const warehouse=s.districts[key];
   if(!warehouse||!Object.hasOwn(p.inventory,asset)||p.inventory[asset]+delta<0||warehouse[asset]-delta<0||warehouse[asset]-delta>1000||Object.values(p.inventory).reduce((n,v)=>n+v,0)+delta>40)return false;
   p.inventory[asset]+=delta;warehouse[asset]-=delta;
  }
  return true;
 }
 function clearVillage(s,asset,delta){
  const p=s.player,id='village-01',cash=s.coins.find(r=>r.id===id),warehouse=s.stocks.find(r=>r.id===id);
  if(!cash||!warehouse)return false;
  if(asset==='coins'){
   if(p.wallet+delta<0||cash.balance-delta<0)return false;
   p.wallet+=delta;cash.balance-=delta;
  }else{
   const reserved=s.pending.reduce((n,o)=>n+(o.buyer===id&&o.good===asset?o.amount:0),0);
   if(!Object.hasOwn(p.inventory,asset)||p.inventory[asset]+delta<0||p.inventory[asset]+delta>40||warehouse[asset]-delta<0||warehouse[asset]-delta+reserved>240)return false;
   p.inventory[asset]+=delta;warehouse[asset]-=delta;
  }
  return true;
 }
 function commit(p){
  if(!validCrossRequest(p))return {ok:false,reason:'invalid'};
  const r=read();if(r.status!=='ready')return {ok:false,reason:r.status};
  const s=r.state,old=s.receipts.find(o=>o.seq===p.seq);
  if(p.seq<=s.seq)return old&&crossSame(old,p)?{ok:true,reason:'already-committed',id:p.id}:{ok:false,reason:'stale-or-conflict'};
  if(p.seq!==s.seq+1)return {ok:false,reason:'sequence'};
  const next=JSON.parse(JSON.stringify(s)),delta=p.from==='entry'?-p.amount:p.amount;
  if(!clearEntry(next.entry,p.asset,delta)||!clearVillage(next.village,p.asset,-delta))return {ok:false,reason:'funds-or-capacity'};
  next.seq=p.seq;next.receipts=[...s.receipts,Object.fromEntries(['id','seq','from','to','asset','amount'].map(k=>[k,p[k]]))].slice(-32);
  const outcome=write(next,s);return {ok:outcome==='committed',reason:outcome,id:p.id};
 }
 return {initialize,prepare,commit,read};
}

export function redundantSaveEnvelope(raw){return JSON.stringify({v:1,payload:raw,checksum:checkpointChecksum(raw)});}

export function entryTravelUnlocked(storage){
 const {save}=loadCheckpoint(storage);
 return save?.step===8&&save.open===true&&save.complete===true;
}
