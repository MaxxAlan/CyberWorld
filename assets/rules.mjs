// Entry Mission: renderer-independent rules, shared by keyboard and touch.
export const route=[
 {x:0,z:19,limit:22.2}, {x:0,z:32,limit:35.2}, {x:0,z:43,limit:46.2},
 {x:0,z:57,limit:60.2}, {x:0,z:82,limit:85}, {x:2,z:116.8,limit:119},
 {x:2,z:116.8,limit:119}, {x:0,z:129,limit:132.2}, {x:0,z:141,limit:143}
];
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
// With a Y-up view looking toward +Z, screen right points toward -X.
export function cameraVector(side,forward,yaw){
 const unit=Math.hypot(side,forward)||1, c=Math.cos(yaw),s=Math.sin(yaw);
 return {x:(forward*s-side*c)/unit,z:(forward*c+side*s)/unit};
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
export function localSave(){
 try{return readSave(globalThis.localStorage.getItem(SAVE_KEY));}catch{return null;}
}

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
