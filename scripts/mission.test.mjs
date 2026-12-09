import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeRun, interact, action, tick, move, choose, route, saveData, readSave, resumeRun} from '../assets/rules.mjs';
const at=(run,step)=>{run.step=step;Object.assign(run,{x:route[step].x,z:route[step].z});};
test('gates require objective; a nearby vocation grants a Warrior permit',()=>{
 const r=makeRun(); assert.equal(interact(r),false);
 for(let i=0;i<30;i++)move(r,0,1,.1);
 assert.ok(r.z<=route[0].limit);
 at(r,0);interact(r);assert.equal(r.step,1);assert.equal(r.vocation,'warrior');
});
test('survive without attacking; chest/training are not skipped',()=>{
 const r=makeRun();at(r,1);interact(r);assert.equal(action(r,'attack'),false);
 for(let i=0;i<140;i++){if(r.fight?.phase==='warn')action(r,'dodge');tick(r,.1);}
 assert.equal(r.step,2);at(r,2);interact(r);assert.equal(r.blade,true);
 at(r,3);interact(r);action(r,'attack');action(r,'dodge');assert.equal(r.step,4);
});
test('boss takes damage only during recovery and rewards the Gate seal',()=>{
 const r=makeRun();r.blade=true;at(r,4);interact(r);assert.equal(action(r,'attack'),false);
 for(let i=0;i<160&&r.step===4;i++){
  if(r.fight.phase==='warn')action(r,'dodge');
  if(r.fight.phase==='open')action(r,'attack');
  tick(r,.1);
 }
 assert.equal(r.step,5);assert.equal(r.seal,true);
});
test('ignore is viable; accept grants only one optional reward',()=>{
 const r=makeRun();at(r,5);interact(r);assert.equal(choose(r,'accept'),true);assert.equal(r.step,6);
 assert.equal(choose(r,'memory'),true);assert.equal(choose(r,'gold'),false);assert.equal(r.reward,'memory');
 at(r,5);interact(r);choose(r,'ignore');assert.equal(r.step,7);
});
test('optional practice can be skipped; no crossing without seal or through gate piers',()=>{
 const r=makeRun();at(r,7);assert.equal(choose(r,'skip'),true);at(r,8);assert.equal(interact(r),false);
 r.seal=true;assert.equal(interact(r),true);assert.equal(r.open,true);
 r.x=3.2;r.z=143;for(let i=0;i<14;i++)move(r,0,1,.1);assert.ok(r.z<144.2);
 r.x=0;for(let i=0;i<14;i++)move(r,0,1,.1);assert.equal(r.complete,true);
});
import * as rules from '../assets/rules.mjs';
test('WASD camera space: looking north, W goes forward and D appears right',()=>{
 const w=rules.cameraVector(0,1,0),d=rules.cameraVector(1,0,0);
 assert.ok(Math.abs(w.x)<1e-9 && w.z>0);
 assert.ok(d.x<0 && Math.abs(d.z)<1e-9);
 const yaw=.5,diag=rules.cameraVector(1,1,yaw);
 assert.ok(Math.abs(Math.hypot(diag.x,diag.z)-1)<1e-9);
 const turned=rules.cameraVector(0,1,yaw);
 assert.ok(turned.x>0 && turned.z>0);
});
test('follow camera zoom is bounded and preserves the ordinary home framing',()=>{
 assert.equal(rules.cameraZoom(4.1,-100),2.6);
 assert.equal(rules.cameraZoom(4.1,100),6);
 assert.equal(rules.cameraZoom(NaN,NaN),4.1);
 assert.deepEqual(rules.followCameraFrame(50,0),{back:4.1,height:2.47,gateMinZ:null});
});
test('follow camera target stays on the far side of the White Gate for every supported yaw and zoom',()=>{
 for(const z of [145.36,145.5,146,147,148,149.29])for(const yaw of [-.55,0,.55])for(const zoom of [2.6,4.1,6]){
  const f=rules.followCameraFrame(z,yaw,zoom);
  assert.ok(f.back>0&&f.back<=zoom);
  assert.equal(f.gateMinZ,145.30);
  assert.ok(z-Math.cos(yaw)*f.back>=f.gateMinZ-1e-9);
 }
});
test('recovery relocates before the active beat and keeps earned progress',()=>{
 const r=makeRun();at(r,7);r.blade=true;r.seal=true;r.reward='plan';
 rules.recover(r);assert.equal(r.step,7);assert.ok(nearby(r));assert.equal(r.seal,true);assert.equal(r.reward,'plan');
});
const nearby=r=>Math.hypot(r.x-route[r.step].x,r.z-route[r.step].z)<4;
test('holding forward to every mandatory boundary still permits interaction',()=>{
 for(const step of [0,1,2,3,4,5,8]){
  const r=makeRun();r.step=step;r.x=0;r.z=route[step].z-6;r.blade=true;r.seal=true;
  for(let j=0;j<30;j++)move(r,0,1,.1);
  assert.ok(interact(r),`beat ${step} cannot interact at the forward stop (z=${r.z})`);
 }
});
test('the positive-Z source rig stays aligned to the movement heading',()=>{
 for(const [x,z] of [[0,1],[-1,0],[1,0],[0,-1],[-.7,.7]]){
  const h=rules.headingFor(x,z);
  assert.ok((Math.sin(h)*x+Math.cos(h)*z)/Math.hypot(x,z)>.9999);
 }
});
test('all numbered vocation doors can be approached without bypassing the route',()=>{
 const r=makeRun();r.z=19;
 for(let i=0;i<50;i++)move(r,1,0,.1);
 assert.ok(r.x>15);
 for(let i=0;i<50;i++)move(r,0,1,.1);
 assert.ok(r.z<=route[0].limit);
 assert.equal(interact(r),false);
 recoverToCenter(r);assert.equal(interact(r),true);
});
function recoverToCenter(r){rules.recover(r);}

test('resume reconstructs earned gear, seal and a pending one-time reward',()=>{
 const prior=makeRun();Object.assign(prior,{step:6,offer:'accept',hp:34,attack:.2,x:99,z:300});
 const saved=readSave(JSON.stringify(saveData(prior)));
 const live=resumeRun(saved);
 assert.equal(live.choice,'reward');assert.equal(live.hp,100);
 assert.equal(live.blade,true);assert.equal(live.seal,true);
 assert.equal(live.z,route[6].z-3);assert.equal(live.attack,0);
 assert.equal(choose(live,'memory'),true);
 const restored=resumeRun(readSave(JSON.stringify(saveData(live))));
 assert.equal(restored.reward,'memory');
 assert.equal(choose(restored,'gold'),false);
});

test('reject a corrupt save and an impossible shortcut to completion',()=>{
 assert.equal(readSave('broken JSON'),null);
 const fresh=saveData(makeRun());
 for(const x of [{v:3},{step:9},{complete:true},{step:6,offer:null},{step:2,blade:true,offer:'accept'}])
   assert.equal(readSave(JSON.stringify({...fresh,...x})),null);
 assert.equal(resumeRun(null).z,6);
});

test('resume open gate and restore the completion screen without replaying a reward',()=>{
 const last={v:1,step:8,offer:'ignore',reward:null,open:true,complete:false};
 const live=resumeRun(readSave(JSON.stringify(last)));
 assert.equal(live.open,true);assert.equal(live.complete,false);
 assert.equal(live.vocation,'warrior');assert.equal(live.z,138);
 const complete=resumeRun(readSave(JSON.stringify({...last,complete:true})));
 assert.equal(complete.complete,true);assert.ok(complete.z>148);
 assert.equal(choose(complete,'gold'),false);
});

test('repeated dodge and attack cannot restart active animation timers',()=>{
 const r=makeRun();r.blade=true;
 action(r,'dodge');tick(r,.2);const dodge=r.dodge;
 assert.equal(action(r,'dodge'),false);assert.equal(r.dodge,dodge);
 action(r,'attack');tick(r,.1);const attack=r.attack;
 assert.equal(action(r,'attack'),false);assert.equal(r.attack,attack);
});
test('guard mitigates a telegraphed hit; recovery resets combat timers',()=>{
 const r=makeRun();at(r,1);interact(r);tick(r,.8);
 assert.equal(r.fight.phase,'warn');assert.equal(action(r,'guard'),true);
 tick(r,1.4);assert.equal(r.hp,88);rules.recover(r);assert.equal(r.guard,0);assert.equal(r.hp,100);
});
test('boss cannot be hit from outside the radial melee range',()=>{
 const r=makeRun();r.blade=true;at(r,4);interact(r);r.fight.phase='open';
 r.x=3.8;r.z=77;assert.equal(action(r,'attack'),false);assert.equal(r.fight.hp,100);
 tick(r,.3);r.x=0;r.z=82;assert.equal(action(r,'attack'),true);assert.equal(r.fight.hp,75);
});

test('verge vegetation is deterministic and stays off the playable corridor',async()=>{
 const {vergeLayout}=await import('../assets/art.mjs');
 const a=vergeLayout(),b=vergeLayout();
 assert.equal(a.length,720);assert.deepEqual(a,b);
 assert.ok(a.some(p=>p.flower));
 for(const p of a){
  assert.ok(p.z>=25&&p.z<142);
  assert.ok(Math.abs(p.x)>=(p.z<108?4.8:6.9));
  assert.ok(p.size>=.35&&p.size<=1.1);
 }
});

test('avatar one-shot animation priorities and timing match combat rules',async()=>{
 const {avatarMotion}=await import('../assets/avatar.mjs');
 const r=makeRun();assert.deepEqual(avatarMotion(r,false),{name:'Idle',duration:null});
 assert.equal(avatarMotion(r,true).name,'Run');
 r.blade=true;action(r,'attack');assert.deepEqual(avatarMotion(r,true),{name:'Run_swordAttack',duration:r.attack});
 action(r,'dodge');assert.deepEqual(avatarMotion(r,true),{name:'Roll',duration:r.dodge});
 tick(r,.6);assert.equal(avatarMotion(r,false).name,'Idle');
});
test('avatar transition preserves full weight on the first pose and same-clip combo restart',async()=>{
 const {transitionAvatarAction}=await import('../assets/avatar.mjs');
 const T={LoopOnce:1,LoopRepeat:2};
 const make=()=>{const calls=[];const action={calls};for(const method of ['fadeOut','reset','setEffectiveWeight','setLoop','setDuration','setEffectiveTimeScale','fadeIn','play'])action[method]=(...args)=>{calls.push([method,...args]);return action;};return action;};
 const idle=make(),strike=make(),motion={name:'Run_swordAttack',duration:.28};
 assert.equal(transitionAvatarAction(null,idle,{name:'Idle',duration:null},T),idle);
 assert.ok(!idle.calls.some(([method])=>method==='fadeIn'));
 assert.equal(transitionAvatarAction(idle,strike,motion,T),strike);
 assert.ok(idle.calls.some(([method,time])=>method==='fadeOut'&&time===.045));
 assert.ok(strike.calls.some(([method,time])=>method==='fadeIn'&&time===.045));
 strike.calls.length=0;
 assert.equal(transitionAvatarAction(strike,strike,motion,T),strike);
 assert.equal(strike.calls.length,0);
 assert.equal(transitionAvatarAction(strike,strike,motion,T,true),strike);
 assert.ok(strike.calls.some(([method])=>method==='reset'));
 assert.ok(strike.calls.some(([method,value])=>method==='setEffectiveWeight'&&value===1));
 assert.ok(strike.calls.some(([method,value])=>method==='setDuration'&&value===.28));
 assert.ok(!strike.calls.some(([method])=>method==='fadeIn'||method==='fadeOut'));
});
test('cape shoulders stay anchored while the hem responds to movement',async()=>{
 const {capePoint}=await import('../assets/avatar.mjs');
 assert.deepEqual(capePoint(.5,0,0,0),capePoint(.5,0,2,1));
 assert.ok(capePoint(.5,1,0,1)[2]>capePoint(.5,1,0,0)[2]);
 for(let i=0;i<=20;i++)assert.ok(capePoint(.5,i/20,10,.5).every(Number.isFinite));
});

test('wardrobe material profiles distinguish steel, bronze, cloth and leather',async()=>{
 const {wardrobeProfile}=await import('../assets/avatar.mjs');
 const steel=wardrobeProfile('08 / Sharpened edge'),cloth=wardrobeProfile('09 / Woven indigo'),leather=wardrobeProfile('05 / Black tea leather');
 assert.ok(steel.metalness>.8&&steel.roughness<.3);
 assert.equal(cloth.metalness,0);assert.equal(leather.metalness,0);
 assert.ok(cloth.reflection<steel.reflection&&leather.roughness>steel.roughness);
 for(let i=1;i<=9;i++){const p=wardrobeProfile('0'+i+' / material');assert.ok(Object.values(p).every(n=>n>=0&&n<=1));}
 assert.equal(wardrobeProfile('Unknown'),null);
 steel.roughness=1;assert.equal(wardrobeProfile('08 / Sharpened edge').roughness,.25);
});

test('unmasked head blockout has closed, finite indexed geometry and human-scale bounds',async()=>{
 const {faceBlockout}=await import('../assets/avatar.mjs');
 const m=faceBlockout(),count=m.positions.length/3;
 assert.equal(count,m.rings*m.segments+2);
 assert.ok(m.positions.every(Number.isFinite));
 assert.ok(m.indices.every(i=>Number.isInteger(i)&&i>=0&&i<count));
 const edges=new Map();
 for(let k=0;k<m.indices.length;k+=3){
  const tri=m.indices.slice(k,k+3);assert.equal(new Set(tri).size,3);
  for(let j=0;j<3;j++){const key=[tri[j],tri[(j+1)%3]].sort((a,b)=>a-b).join(':');edges.set(key,(edges.get(key)||0)+1);}
 }
 assert.ok([...edges.values()].every(n=>n===2));
 const ys=m.positions.filter((_,i)=>i%3===1);
 assert.ok(Math.min(...ys)>1.2&&Math.max(...ys)<1.75);
});

test('facial channels remain bounded and react to combat state',async()=>{
 const {faceChannels,smoothFace}=await import('../assets/avatar.mjs');
 const neutral=faceChannels(0);
 assert.equal(neutral.tension,0);assert.equal(faceChannels(2.1).blink,1);
 assert.equal(faceChannels(0,{attack:.1}).tension,1);
 assert.equal(faceChannels(0,{dodge:.2}).blink,.65);
 for(let i=0;i<500;i++){
  const f=faceChannels(i/60,{},true);
  assert.ok(f.blink>=0&&f.blink<=1&&Math.abs(f.gazeX)<=.0035&&Math.abs(f.gazeY)<=.0015);
  assert.ok(Object.values(f).every(Number.isFinite));
 }
 const target=faceChannels(2.1),mid=smoothFace(neutral,target,.016);
 assert.ok(mid.blink>0&&mid.blink<1);
 assert.deepEqual(smoothFace(neutral,target,0),neutral);
});

test('continuous limb blockout handles straight and bent anatomical joints',async()=>{
 const {limbSleeve}=await import('../assets/avatar.mjs');
 const radii=[.08,.05,.06,.04];
 for(const end of [[0,2,0],[1,1,0],[0,.1,0],[.01,1,.5]]){
  const m=limbSleeve([[0,0,0],[0,1,0],end],radii);
  assert.equal(m.positions.length/3,114);assert.equal(m.indices.length/3,224);
  assert.ok(m.positions.every(Number.isFinite));
  assert.ok(m.angle>=0&&m.angle<=180);
  const edges=new Map();
  for(let i=0;i<m.indices.length;i+=3){
   const tri=m.indices.slice(i,i+3);assert.equal(new Set(tri).size,3);
   for(let j=0;j<3;j++){const k=[tri[j],tri[(j+1)%3]].sort((a,b)=>a-b).join(':');edges.set(k,(edges.get(k)||0)+1);}
  }
  assert.ok([...edges.values()].every(v=>v===2));
 }
 assert.equal(limbSleeve([[0,0,0],[0,0,0],[0,1,0]],radii),null);
 assert.ok(Math.abs(limbSleeve([[0,0,0],[0,1,0],[1,1,0]],radii).angle-90)<1e-6);
});

test('torso surface follows shoulders and pelvis with valid closed topology',async()=>{
 const {torsoBlockout}=await import('../assets/avatar.mjs');
 const m=torsoBlockout([0,.7,0],[0,1,0],[0,1.25,0],[.24,1.14,0],[-.24,1.14,0]);
 assert.equal(m.positions.length/3,226);assert.equal(m.indices.length/3,448);
 assert.ok(m.positions.every(Number.isFinite));assert.ok(Math.abs(m.shoulderWidth-.48)<1e-6);
 const edges=new Map();for(let i=0;i<m.indices.length;i+=3){const tri=m.indices.slice(i,i+3);for(let j=0;j<3;j++){const k=[tri[j],tri[(j+1)%3]].sort((a,b)=>a-b).join(':');edges.set(k,(edges.get(k)||0)+1);}}
 assert.ok([...edges.values()].every(v=>v===2));
 assert.equal(torsoBlockout([0,0,0],[0,0,0],[0,0,0],[1,0,0],[-1,0,0]),null);
});
test('five prototype digits mirror correctly and curl with grip',async()=>{
 const {handDigits}=await import('../assets/avatar.mjs');
 const l=handDigits('L',0),r=handDigits('R',0),g=handDigits('L',1);
 assert.equal(l.length,5);assert.equal(g.length,5);
 for(let i=0;i<5;i++){assert.ok(l[i].points.every((p,j)=>p[0]===-r[i].points[j][0]&&p[1]===r[i].points[j][1]&&p[2]===r[i].points[j][2]));assert.ok(g[i].points.at(-1)[2]<l[i].points.at(-1)[2]);}
 assert.deepEqual(handDigits('L',2),g);
});

test('hair roots are anchored, motion is bounded and tips react to gameplay',async()=>{
 const {hairResponse,hairLockPoint}=await import('../assets/avatar.mjs');
 let v=0;
 for(let i=0;i<1200;i++){v=hairResponse(v,.016,i*.016,i%2===0,{dodge:i%3===0?.1:0});assert.ok(Number.isFinite(v)&&Math.abs(v)<=1);}
 for(let i=0;i<9;i++){assert.deepEqual(hairLockPoint(i,0,0,-1),hairLockPoint(i,0,0,1));assert.ok(hairLockPoint(i,0,1,1)[0]>hairLockPoint(i,0,1,-1)[0]);}
 assert.equal(hairResponse(.3,0,2,true),.3);
 assert.ok(hairResponse(0,.1,0,true)>0);
});
test('complexion variation is finite, bounded and symmetric apart from fine grain',async()=>{
 const {skinTone,faceBlockout}=await import('../assets/avatar.mjs');
 const m=faceBlockout();
 for(let i=0;i<m.positions.length;i+=3){const rgb=skinTone(...m.positions.slice(i,i+3));assert.ok(rgb.every(x=>Number.isFinite(x)&&x>.85&&x<1.1));}
 assert.ok(skinTone(.072,1.472,.08)[1]<skinTone(0,1.62,.08)[1]);
});

test('muscle radii compensate bounded shortening and flex without moving wrist size',async()=>{
 const {muscleRadii}=await import('../assets/avatar.mjs');
 const r=[.08,.05,.06,.04],neutral=muscleRadii(r,0,[1,1]);
 assert.deepEqual(neutral,r);
 const bent=muscleRadii(r,90,[1,1],[1,1],1);
 assert.ok(bent[0]>r[0]&&bent[2]>r[2]);assert.equal(bent[3],r[3]);
 const short=muscleRadii(r,180,[.001,.001],[1,1],1);
 assert.ok(short.every((x,i)=>Number.isFinite(x)&&x<=r[i]*1.3));
});
test('capsule clearance distinguishes outside, contact, overlap and end caps',async()=>{
 const {capsuleClearance}=await import('../assets/avatar.mjs');
 const a=[0,0,0],b=[0,1,0];
 assert.ok(Math.abs(capsuleClearance([.2,.5,0],a,b,.1)-.1)<1e-9);
 assert.equal(capsuleClearance([.1,.5,0],a,b,.1),0);
 assert.ok(capsuleClearance([0,.5,0],a,b,.1)<0);
 assert.ok(capsuleClearance([0,1.2,0],a,b,.1)>0);
 assert.ok(Math.abs(capsuleClearance([.15,.5,0],a,b,.1,.2))<1e-9);
 assert.ok(Number.isFinite(capsuleClearance([0,0,0],a,a,.1)));
});

test('two-bone IK reaches target and preserves both limb lengths',async()=>{
 const {solveTwoBone}=await import('../assets/avatar.mjs');
 const h=[0,0,0],k=[.3,-.4,0],a=[0,-.8,0],goal=[.2,-.6,.1];
 const s=solveTwoBone(h,k,a,goal),dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
 assert.ok(dist(s.ankle,goal)<1e-8);
 assert.ok(Math.abs(dist(h,s.knee)-dist(h,k))<1e-8);
 assert.ok(Math.abs(dist(s.knee,s.ankle)-dist(k,a))<1e-8);
 assert.equal(s.clamped,false);
 const far=solveTwoBone(h,k,a,[0,-3,0]);assert.equal(far.clamped,true);
 assert.ok(dist(h,far.ankle)<1);
 assert.equal(solveTwoBone(h,h,a,goal),null);
});
test('foot contact corrects penetration, avoids swing leg and disables combat IK',async()=>{
 const {footContact}=await import('../assets/avatar.mjs');
 assert.ok(footContact(.05,.08,0,false).correction>0);
 assert.ok(footContact(.12,.08,0,false).correction<0);
 assert.equal(footContact(.4,.08,0,true).weight,0);
 assert.equal(footContact(.05,.08,0,true,{dodge:.3}).correction,0);
 assert.equal(footContact(.05,.08,0,false,{attack:.2}).correction,0);
 assert.ok(Math.abs(footContact(-1,.08,0,false).correction)<=.085);
});

test('balance target limits pelvis motion and slope tilt while respecting combat',async()=>{
 const {balanceTarget,balanceResponse}=await import('../assets/avatar.mjs');
 const contact=[{correction:-.08,weight:1},{correction:.06,weight:.2}];
 const v=balanceTarget(contact,{forward:3,right:-3},false);
 assert.ok(v.height>=-.045&&v.height<0);
 assert.equal(v.pitch,-.12);assert.equal(v.roll,-.10);
 assert.deepEqual(balanceTarget(contact,{forward:3,right:3},true,{dodge:.2}),{height:0,pitch:0,roll:0});
 assert.equal(balanceTarget([],{forward:0,right:0},false).height,0);
 const zero={height:0,pitch:0,roll:0},mid=balanceResponse(zero,v,.016);
 assert.ok(mid.height>v.height&&mid.height<0);
 assert.deepEqual(balanceResponse(zero,v,0),zero);
 let f=zero;for(let i=0;i<600;i++)f=balanceResponse(f,v,.016);
 assert.ok(Math.abs(f.height-v.height)<1e-8);
});

test('guard hand targets blend toward mirrored chest-relative positions',async()=>{
 const {guardHandTarget,guardWeight}=await import('../assets/avatar.mjs');
 const chest=[0,1,0],left=[.3,.8,0],right=[-.3,.8,0];
 const l=guardHandTarget([.2,1.1,0],left,chest,'L',1,true);
 const r=guardHandTarget([-.2,1.1,0],right,chest,'R',1,true);
 assert.ok(l[0]===-r[0]&&l[1]===r[1]&&l[2]===r[2]);
 assert.deepEqual(guardHandTarget([.2,1.1,0],left,chest,'L',0,true),left);
 assert.ok(guardHandTarget([.2,1.1,0],left,chest,'L',.5,true)[2]>0);
 let w=0;for(let i=0;i<60;i++)w=guardWeight(w,.016,{guard:.1});
 assert.ok(w>.99&&w<=1);
 assert.equal(guardWeight(w,.016,{attack:.1}),0);
 assert.equal(guardWeight(w,.016,{dodge:.1}),0);
 assert.ok(guardWeight(w,.016,{})<w);
});

test('inertial locomotion accelerates, brakes, reverses and respects the speed cap',()=>{
 let v={x:0,z:0};const input={x:1,z:1};
 v=rules.locomotionVelocity(v,input,.016);assert.ok(Math.hypot(v.x,v.z)<1&&v.x>0);
 for(let i=0;i<120;i++)v=rules.locomotionVelocity(v,input,.016);
 assert.ok(Math.hypot(v.x,v.z)>.999&&Math.hypot(v.x,v.z)<=1.000001);
 for(let i=0;i<120;i++)v=rules.locomotionVelocity(v,{x:-1,z:0},.016);
 assert.ok(v.x<-.999);
 for(let i=0;i<120;i++)v=rules.locomotionVelocity(v,{x:0,z:0},.016);
 assert.deepEqual(v,{x:0,z:0});
 assert.deepEqual(rules.locomotionVelocity({x:1,z:0},input,.016,true),{x:0,z:0});
});
test('inertial movement remains subject to mission gates',()=>{
 const r=makeRun();let v={x:0,z:0};
 for(let i=0;i<300;i++){v=rules.locomotionVelocity(v,{x:0,z:1},.016);move(r,v.x,v.z,.016);}
 assert.ok(r.z<=route[0].limit);assert.equal(r.step,0);
});
test('run playback adapts to actual movement speed',async()=>{
 const {locomotionRate}=await import('../assets/avatar.mjs');
 assert.equal(locomotionRate(0),.35);assert.equal(locomotionRate(6),1.35);
 assert.ok(locomotionRate(3)<locomotionRate(6));
 assert.equal(locomotionRate(99),1.35);assert.equal(locomotionRate(NaN),.35);
});

test('impact events distinguish guard, damage, evasion and lethal reset',()=>{
 const r=makeRun();r.step=4;r.x=0;r.z=82;r.blade=true;interact(r);tick(r,.8);
 action(r,'guard');tick(r,1.4);assert.deepEqual(r.impact,{damage:12,guarded:true,lethal:false});
 const first=r.impact;tick(r,1.7);tick(r,.9);action(r,'dodge');tick(r,1.4);assert.equal(r.impact,first);
 tick(r,1.7);tick(r,.9);r.hp=10;tick(r,1.4);
 assert.deepEqual(r.impact,{damage:34,guarded:false,lethal:true});assert.equal(r.hp,100);assert.equal(r.fight,null);
 rules.recover(r);assert.equal(r.impact,null);
});
test('hit reaction is bounded, weaker when guarded and disabled for dodges',async()=>{
 const {impactPose}=await import('../assets/avatar.mjs');
 const hit={damage:34,guarded:false,lethal:false},guard={damage:12,guarded:true,lethal:false};
 assert.equal(impactPose(hit,0).pitch,0);
 assert.ok(Math.abs(impactPose(hit,.06).pitch)>Math.abs(impactPose(guard,.06).pitch));
 assert.equal(impactPose(hit,.33).pitch,0);assert.equal(impactPose(hit,.06,{dodge:.2}).pitch,0);
 assert.equal(impactPose({...hit,lethal:true},.06).pitch,0);
 for(let i=0;i<100;i++)assert.ok(Math.abs(impactPose(hit,i*.005).pitch)<=.18);
});

test('combo buffer queues one follow-up and caps the chain at three strikes',()=>{
 const r=makeRun(),c=rules.makeCombo();r.blade=true;
 const frame=dt=>{tick(r,dt);return rules.comboTick(r,c,dt);};
 assert.equal(rules.comboInput(r,c,'attack').started,true);
 assert.equal(rules.comboInput(r,c,'attack').accepted,false);
 frame(.1);frame(.05);
 assert.equal(rules.comboInput(r,c,'attack').accepted,true);
 assert.equal(rules.comboInput(r,c,'attack').accepted,false);
 frame(.1);assert.equal(frame(.04),true);assert.equal(c.index,2);
 frame(.1);frame(.05);rules.comboInput(r,c,'attack');frame(.1);
 assert.equal(frame(.04),true);assert.equal(c.index,3);
 frame(.1);frame(.1);frame(.1);
 assert.equal(rules.comboInput(r,c,'attack').accepted,false);
 frame(.1);frame(.1);frame(.1);assert.equal(rules.comboInput(r,c,'attack').started,true);
 assert.equal(c.index,1);
});
test('combo dodge cancels queued attacks; boss still takes one hit per open phase',()=>{
 const r=makeRun(),c=rules.makeCombo();r.blade=true;r.step=4;r.x=0;r.z=82;
 interact(r);r.fight.phase='open';r.fight.timer=1.6;
 rules.comboInput(r,c,'attack');assert.equal(r.fight.hp,75);
 const frame=dt=>{tick(r,dt);return rules.comboTick(r,c,dt);};
 frame(.1);frame(.05);rules.comboInput(r,c,'attack');frame(.1);frame(.04);
 assert.equal(r.fight.hp,75);assert.equal(c.index,2);
 frame(.1);frame(.05);rules.comboInput(r,c,'attack');rules.comboInput(r,c,'dodge');
 assert.equal(c.queued,0);assert.equal(r.attack,0);assert.equal(frame(.1),false);
 rules.resetCombo(c);assert.equal(c.index,0);
});

test('weapon trail tracks sampled endpoints, expires and caps history',async()=>{
 const {trailHistory}=await import('../assets/feedback.mjs');
 let s={samples:[],active:false};const p=x=>({base:[x,1,0],tip:[x,1,1]});
 for(let i=0;i<40;i++)s=trailHistory(s,i*.005,p(i*.01),true);
 assert.equal(s.samples.length,16);assert.deepEqual(s.samples.at(-1).tip,p(.39).tip);
 s=trailHistory(s,.22,p(.39),false);assert.ok(s.samples.length>0);assert.equal(s.active,false);
 s=trailHistory(s,.5,null,false);assert.equal(s.samples.length,0);
});
test('weapon trail never bridges teleport, idle or invalid sample',async()=>{
 const {trailHistory}=await import('../assets/feedback.mjs');
 const p=x=>({base:[x,1,0],tip:[x,1,1]});
 let s=trailHistory({samples:[],active:false},0,p(0),true);
 s=trailHistory(s,.016,p(.1),true);assert.equal(s.samples.length,2);
 s=trailHistory(s,.032,p(50),true);assert.equal(s.samples.length,1);
 s=trailHistory(s,.048,p(50),false);s=trailHistory(s,.064,p(50.1),true);assert.equal(s.samples.length,1);
 s=trailHistory(s,.08,{base:[NaN,0,0],tip:[0,0,0]},true);assert.equal(s.active,false);
});

test('blade segment detects contact, parallel miss, and inside start',async()=>{
 const {segmentBox}=await import('../assets/feedback.mjs');
 const min=[0,0,0],max=[1,1,1];
 assert.deepEqual(segmentBox([-1,.5,.5],[2,.5,.5],min,max),[0,.5,.5]);
 assert.equal(segmentBox([-1,2,.5],[2,2,.5],min,max),null);
 assert.deepEqual(segmentBox([.5,.5,.5],[2,2,2],min,max),[.5,.5,.5]);
});
test('sampled blade sweep detects intermediate contact and rejects teleport bridges',async()=>{
 const {bladeSweep}=await import('../assets/feedback.mjs');
 const p=x=>({base:[x,.3,0],tip:[x,.3,1]});
 const boxes=[{id:'dummy',min:[-.09,.2,.4],max:[.09,.4,.6]}];
 assert.equal(bladeSweep(p(-.4),p(.4),boxes,()=>0)[0].id,'dummy');
 assert.equal(bladeSweep(p(-5),p(5),boxes,()=>0).length,0);
 const low={base:[0,.2,0],tip:[0,-.2,1]};
 assert.ok(bladeSweep(null,low,[],()=>0).some(h=>h.kind==='terrain'));
});
test('weapon contact deduplicates each target during a strike and resets on next strike',async()=>{
 const {createWeaponContact}=await import('../assets/feedback.mjs');
 const c=createWeaponContact([{id:'dummy',min:[-.1,0,.4],max:[.1,1,.6]}]);
 const p={base:[0,.5,0],tip:[0,.5,1]};
 assert.equal(c.step(p,.27,()=>0).length,1);
 assert.equal(c.step(p,.20,()=>0).length,0);
 assert.equal(c.step(p,.27,()=>0).length,1);
 c.step(p,0,()=>0);assert.equal(c.step(p,.25,()=>0).length,1);
 assert.equal(c.stats().total,3);
});

test('cape cloth anchors shoulders and remains bounded during prolonged wind and acceleration',async()=>{
 const {createCapeCloth}=await import('../assets/avatar.mjs');
 const c=createCapeCloth();
 assert.equal(c.points.length,357);
 for(let i=0;i<240;i++)c.advance(1/60,i%2,[Math.sin(i)*20,0,Math.cos(i)*20]);
 assert.equal(c.stats().steps,480);
 assert.ok(c.points.every(p=>p.every(Number.isFinite)));
 assert.deepEqual(c.points.slice(0,17),c.rest.slice(0,17));
 assert.ok(c.stats().maxStretch<1.2);
 assert.ok(c.points.slice(17).every(p=>p[2]<=-.17));
 c.reset();assert.deepEqual(c.points,c.rest);assert.equal(c.stats().steps,0);
});
test('cape cloth fixed-step simulation gives the same result across frame subdivisions',async()=>{
 const {createCapeCloth}=await import('../assets/avatar.mjs');
 const a=createCapeCloth(5,6),b=createCapeCloth(5,6);
 for(let i=0;i<60;i++)a.advance(1/60,.7,[2,0,-3]);
 for(let i=0;i<120;i++)b.advance(1/120,.7,[2,0,-3]);
 assert.deepEqual(a.points,b.points);
 assert.equal(a.advance(10,1,[100,0,100]),6);
 assert.ok(a.points.every(p=>p.every(Number.isFinite)));
});

const ragPose=[[0,.9,0],[0,1.2,0],[0,1.4,0],[0,1.6,0],[.2,1.3,0],[.45,1.1,0],[.65,.95,0],[-.2,1.3,0],[-.45,1.1,0],[-.65,.95,0],[.12,.85,0],[.15,.47,.05],[.15,.1,0],[-.12,.85,0],[-.15,.47,.05],[-.15,.1,0]];
test('ragdoll proxy falls onto terrain without stretching its bone links excessively',async()=>{
 const {createRagdoll}=await import('../assets/ragdoll.mjs');
 const r=createRagdoll(ragPose,[0,.5,-2.2]);
 assert.equal(r.stats().joints,16);assert.equal(r.stats().constraints,21);
 for(let i=0;i<180;i++)r.advance(1/60,()=>0);
 assert.equal(r.stats().steps,360);
 assert.ok(r.points.every(p=>p.every(Number.isFinite)&&p[1]>=.0449));
 assert.ok(r.stats().maxLengthError<.07);
 assert.ok(r.stats().groundContacts>0);
 assert.ok(r.points[3][1]<ragPose[3][1]);
});
test('ragdoll uses bounded substeps and independent pose copies',async()=>{
 const {createRagdoll}=await import('../assets/ragdoll.mjs');
 assert.equal(createRagdoll(null),null);
 const a=createRagdoll(ragPose,[0,0,-1]),b=createRagdoll(ragPose,[0,0,-1]);
 for(let i=0;i<60;i++)a.advance(1/60,()=>.1);
 for(let i=0;i<120;i++)b.advance(1/120,()=>.1);
 assert.deepEqual(a.points,b.points);
 assert.equal(a.advance(5,()=>.1),6);
 assert.equal(ragPose[0][1],.9);
 assert.ok(a.points.every(p=>p[1]>=.1449));
});

test('ragdoll joint span limits and animation blend are bounded',async()=>{
 const {jointSpan,ragdollBlend}=await import('../assets/ragdoll.mjs');
 assert.equal(jointSpan(1,1,0),0);assert.equal(jointSpan(1,1,180),2);
 assert.ok(jointSpan(.4,.4,25)>.16);
 assert.equal(ragdollBlend(0),0);assert.equal(ragdollBlend(.12),1);
 assert.equal(ragdollBlend(2),1);assert.ok(ragdollBlend(2.8)<1);
 assert.equal(ragdollBlend(3),0);
});
test('ragdoll angle constraints resist excessive folding during ground impact',async()=>{
 const {createRagdoll}=await import('../assets/ragdoll.mjs');
 const r=createRagdoll(ragPose,[2,.5,-2.2]);
 for(let i=0;i<180;i++)r.advance(1/60,()=>0);
 assert.equal(r.stats().angleLimits,4);
 assert.ok(r.stats().maxSpanViolation<.04);
 assert.ok(r.stats().maxLengthError<.07);
 assert.ok(r.points.every(p=>p.every(Number.isFinite)));
});

test('ragdoll proxy contacts separate overlapping spheres including coincident centers',async()=>{
 const {separateSpheres}=await import('../assets/ragdoll.mjs');
 const a=[0,0,0],b=[0,0,0];
 assert.equal(separateSpheres(a,b,.2),.2);
 assert.ok(Math.abs(Math.hypot(...a.map((x,i)=>x-b[i]))-.2)<1e-9);
 assert.equal(separateSpheres(a,b,.1),0);
});
test('ragdoll proxy box pushes out by minimum axis and ignores outside points',async()=>{
 const {resolveProxyBox}=await import('../assets/ragdoll.mjs');
 const box={min:[0,0,0],max:[1,1,1]},p=[.95,.5,.5];
 const hit=resolveProxyBox(p,.05,box);
 assert.equal(hit.axis,0);assert.equal(hit.sign,1);assert.equal(p[0],1.05);
 assert.equal(resolveProxyBox([2,.5,.5],.05,box),null);
});
test('ragdoll optional collisions keep simulated pose finite on terrain and props',async()=>{
 const {createRagdoll}=await import('../assets/ragdoll.mjs');
 const box={min:[-.8,0,-.9],max:[.8,.25,-.25]};
 const r=createRagdoll(ragPose,[0,.5,-2.2],{selfCollision:true,boxes:[box]});
 let contacts=0;
 for(let i=0;i<180;i++){r.advance(1/60,()=>0);contacts+=r.stats().propContacts;}
 assert.ok(r.stats().selfPairs>0);assert.ok(contacts>0);
 assert.ok(r.stats().maxSelfOverlap<.04);
 assert.ok(r.stats().maxLengthError<.07);
 assert.ok(r.points.every(p=>p.every(Number.isFinite)&&p[1]>=.0449));
});

test('segment closest points handle crossing, parallel and degenerate segments',async()=>{
 const {closestSegments}=await import('../assets/ragdoll.mjs');
 const x=closestSegments([-1,0,0],[1,0,0],[0,-1,0],[0,1,0]);
 assert.equal(x.distance,0);assert.equal(x.s,.5);assert.equal(x.t,.5);
 assert.ok(Math.abs(closestSegments([0,0,0],[1,0,0],[0,.2,0],[1,.2,0]).distance-.2)<1e-9);
 assert.equal(closestSegments([0,0,0],[0,0,0],[1,0,0],[1,0,0]).distance,1);
});
test('capsule collision separates crossed limb centers without endpoint overlap',async()=>{
 const {closestSegments,separateCapsules}=await import('../assets/ragdoll.mjs');
 const a=[-1,0,0],b=[1,0,0],c=[0,-1,0],d=[0,1,0];
 assert.equal(separateCapsules(a,b,c,d,.15),.15);
 assert.ok(closestSegments(a,b,c,d).distance>=.14999);
 assert.ok([a,b,c,d].every(p=>p.every(Number.isFinite)));
});
test('capsule-enabled ragdoll remains bounded during a fall',async()=>{
 const {createRagdoll}=await import('../assets/ragdoll.mjs');
 const r=createRagdoll(ragPose,[2,.5,-2.2],{selfCollision:true,capsuleCollision:true});
 for(let i=0;i<180;i++)r.advance(1/60,()=>0);
 assert.ok(r.stats().capsulePairs>0);
 assert.ok(r.stats().maxCapsuleOverlap<.04);
 assert.ok(r.stats().maxLengthError<.07);
 assert.ok(r.points.every(p=>p.every(Number.isFinite)));
});

test('destructible durability ignores repeated group hits and resets after breaking',async()=>{
 const {createDurability}=await import('../assets/destruction.mjs');
 const h=createDurability(['a','b']);
 assert.deepEqual(h.hit(['a','a','missing']),[]);assert.equal(h.stats().health.a,2);
 h.hit(['a']);assert.deepEqual(h.hit(['a']),['a']);assert.equal(h.alive('a'),false);
 assert.deepEqual(h.hit(['a']),[]);assert.equal(h.stats().destroyed,1);
 h.reset();assert.equal(h.alive('a'),true);assert.equal(h.stats().health.a,3);
});
test('weapon contact deduplicates target pieces and excludes destroyed proxies',async()=>{
 const {createWeaponContact}=await import('../assets/feedback.mjs');
 const boxes=['head','torso'].map(id=>({id,min:[-.1,0,.4],max:[.1,1,.6]}));
 let alive=true;const c=createWeaponContact(boxes,()=>alive,()=> 'dummy');
 const p={base:[0,.5,0],tip:[0,.5,1]};
 assert.equal(c.step(p,.27,()=>0).length,1);
 assert.equal(c.step(p,.20,()=>0).length,0);
 alive=false;assert.equal(c.step(p,.27,()=>0).length,0);
 alive=true;assert.equal(c.step(p,.28,()=>0).length,1);
});

test('elastic surface deforms locally and recovers rest pose',async()=>{
 const {createElasticSurface}=await import('../assets/softbody.mjs');
 const vertices=[[1,0,0],[.8,.2,0],[-1,0,0]],s=createElasticSurface(vertices);
 assert.equal(s.hit([1,0,0],[-1,0,0]),true);
 for(let i=0;i<6;i++)s.advance(1/60);
 assert.ok(s.points[0][0]<1);assert.deepEqual(s.points[2],vertices[2]);
 for(let i=0;i<180;i++)s.advance(1/60);
 assert.deepEqual(s.points,vertices);assert.equal(s.stats().modes,0);
});
test('elastic impacts are bounded and fixed-step deterministic',async()=>{
 const {createElasticSurface}=await import('../assets/softbody.mjs');
 const v=[[1,0,0],[.8,0,0]],a=createElasticSurface(v),b=createElasticSurface(v);
 for(let i=0;i<12;i++){a.hit([1,0,0],[-1,0,0],100);b.hit([1,0,0],[-1,0,0],100);}
 assert.equal(a.stats().modes,4);
 for(let i=0;i<30;i++){a.advance(1/60);assert.ok(a.stats().maxDisplacement<=.160001);}
 for(let i=0;i<60;i++)b.advance(1/120);
 assert.deepEqual(a.points,b.points);
 assert.equal(a.advance(10),6);a.reset();assert.deepEqual(a.points,v);
});

test('material profiles classify contact surfaces and vary gameplay durability',async()=>{
 const {materialProfile,contactMaterial}=await import('../assets/destruction.mjs');
 assert.equal(contactMaterial('Practice target | straw effigy'),'straw');
 assert.equal(contactMaterial('Practice target | body'),'metal');
 assert.equal(contactMaterial('Armour chest | timber body'),'wood');
 assert.equal(contactMaterial('Armour chest | plinth'),'stone');
 assert.equal(contactMaterial('terrain'),'stone');
 assert.ok(materialProfile('metal').durability>materialProfile('straw').durability);
 assert.ok(materialProfile('metal').bounce>materialProfile('wood').bounce);
});
test('material-dependent durability restores each original maximum',async()=>{
 const {createDurability,materialProfile}=await import('../assets/destruction.mjs');
 const h=createDurability(['straw','metal'],id=>materialProfile(id).durability);
 h.hit(['straw','metal']);assert.deepEqual(h.hit(['straw','metal']),['straw']);
 assert.equal(h.stats().health.metal,3);
 assert.equal(h.alive('stone'),true);
 h.reset();assert.deepEqual(h.stats().health,{straw:2,metal:5});
});

test('surface fracture partitions every original triangle exactly once',async()=>{
 const {partitionTriangles}=await import('../assets/fracture.mjs');
 const v=[[-1,-1,0],[1,-1,0],[1,1,0],[-1,1,0],[0,0,0]],idx=[0,1,4,1,2,4,2,3,4,3,0,4];
 const parts=partitionTriangles(v,idx);
 assert.ok(parts.length>1&&parts.length<=8);
 assert.deepEqual(parts.flatMap(p=>p.triangles).sort((a,b)=>a-b),[0,1,2,3]);
 for(const p of parts)assert.deepEqual(p.indices,p.triangles.flatMap(i=>idx.slice(i*3,i*3+3)));
 assert.deepEqual(parts,partitionTriangles(v,idx));
});
test('surface fracture rejects invalid indices and handles degenerate bounds',async()=>{
 const {partitionTriangles}=await import('../assets/fracture.mjs');
 const v=[[0,0,0],[0,1,0],[0,2,0]];
 assert.deepEqual(partitionTriangles(v,[0,1,4]),[]);
 const parts=partitionTriangles(v,[0,1,2],100);
 assert.equal(parts.length,1);assert.deepEqual(parts[0].center,[0,1,0]);
});

const cubeV=[[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]];
const cubeI=[0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,3,7,6,3,6,2,0,4,7,0,7,3,1,2,6,1,6,5];
test('convex planar fracture closes both halves and preserves volume',async()=>{
 const {splitConvex}=await import('../assets/fracture.mjs');
 for(const axis of [0,1,2]){
  const s=splitConvex(cubeV,cubeI,axis);
  assert.ok(s);assert.ok(s.audits.every(a=>a.closed&&a.volume>0));
  assert.ok(Math.abs(s.originalVolume-8)<1e-9);
  assert.ok(Math.abs(s.audits.reduce((sum,a)=>sum+a.volume,0)-8)<1e-9);
  assert.ok(s.capTriangles>0);
 }
});
test('convex planar fracture rejects open surfaces and invalid cuts',async()=>{
 const {splitConvex}=await import('../assets/fracture.mjs');
 assert.equal(splitConvex(cubeV,cubeI.slice(3)),null);
 assert.equal(splitConvex(cubeV,cubeI,3),null);
 assert.equal(splitConvex(cubeV,cubeI,0,0),null);
});

const fragment=(p,v,radius=.2,invMass=1,bounce=.5)=>({p:[...p],v:[...v],radius,invMass,bounce,drag:.7});
test('fragment collision resolves overlap and conserves linear momentum for unequal masses',async()=>{
 const {fragmentContact}=await import('../assets/fracture.mjs');
 const a=fragment([0,0,0],[2,0,0],.3,1),b=fragment([.4,0,0],[-1,0,0],.3,.5);
 const momentum=a.v[0]+2*b.v[0];
 assert.equal(fragmentContact(a,b),true);
 assert.ok(Math.abs(b.p[0]-a.p[0]-.6)<1e-9);
 assert.ok(Math.abs(a.v[0]+2*b.v[0]-momentum)<1e-9);
 assert.ok(b.v[0]>a.v[0]);
});
test('fragment collision does not add impulses to separating bodies',async()=>{
 const {fragmentContact}=await import('../assets/fracture.mjs');
 const a=fragment([0,0,0],[-1,0,0]),b=fragment([0,0,0],[1,0,0]);
 assert.equal(fragmentContact(a,b),true);
 assert.deepEqual(a.v,[-1,0,0]);assert.deepEqual(b.v,[1,0,0]);
 assert.ok(a.p.every(Number.isFinite)&&b.p.every(Number.isFinite));
});
test('fragment simulation uses actual radius on terrain and resolves pair contacts',async()=>{
 const {advanceFragments}=await import('../assets/fracture.mjs');
 const a=fragment([0,1,0],[0,0,0],.35),b=fragment([.1,1.2,0],[0,0,0],.2);
 let contacts=0;
 for(let i=0;i<120;i++){const stats=advanceFragments([a,b],1/60,()=>.1);contacts+=stats.contacts;}
 assert.ok(contacts>0);assert.ok(a.p[1]>=.44999&&b.p[1]>=.29999);
 assert.ok(Math.hypot(...a.p.map((x,i)=>x-b.p[i]))>=.54);
 assert.ok([...a.p,...b.p,...a.v,...b.v].every(Number.isFinite));
});

test('spatial hash includes every overlapping sphere pair with mixed radii and negative coordinates',async()=>{
 const {spatialPairs}=await import('../assets/fracture.mjs');
 const bodies=Array.from({length:48},(_,i)=>fragment([Math.sin(i*2.1)*3,Math.cos(i*1.3)*2,Math.sin(i*.7)*3],[0,0,0],.08+(i%7)*.07));
 const pairs=spatialPairs(bodies),keys=new Set(pairs.map(p=>p.join(':')));
 assert.equal(keys.size,pairs.length);
 for(let i=0;i<bodies.length;i++)for(let j=i+1;j<bodies.length;j++){
  const a=bodies[i],b=bodies[j];
  if(Math.hypot(...a.p.map((v,k)=>v-b.p[k]))<a.radius+b.radius)assert.ok(keys.has(i+':'+j));
 }
});
test('optimized fragment solver reduces candidate checks and keeps near contacts',async()=>{
 const {advanceFragments}=await import('../assets/fracture.mjs');
 const make=()=>Array.from({length:48},(_,i)=>fragment([Math.floor(i/2)*3+(i%2)*.25,1,0],[0,0,0]));
 const a=make(),b=make();
 const full=advanceFragments(a,1/60,()=>0),opt=advanceFragments(b,1/60,()=>0,{optimized:true});
 assert.ok(opt.candidates<full.candidates*.25);
 assert.equal(opt.contacts,full.contacts);
 assert.deepEqual(a,b);
});
test('physics LOD skips distant mutual collisions but retains terrain and mixed-distance contacts',async()=>{
 const {advanceFragments}=await import('../assets/fracture.mjs');
 const bodies=[fragment([0,.1,0],[0,0,0]),fragment([.2,.1,0],[0,0,0]),fragment([30,.1,0],[0,0,0]),fragment([30.2,.1,0],[0,0,0]),fragment([18.1,.1,0],[0,0,0]),fragment([18.4,.1,0],[0,0,0])];
 const stats=advanceFragments(bodies,1/60,()=>0,{optimized:true,observer:[0,0,0]});
 assert.ok(stats.lodSkipped>0&&stats.contacts>0);
 assert.ok(bodies.every(b=>b.p[1]>=b.radius));
 assert.ok(Math.abs(bodies[1].p[0]-bodies[0].p[0])>=.39999);
 assert.ok(Math.abs(bodies[5].p[0]-bodies[4].p[0])>=.39999);
 assert.ok(Math.abs(bodies[3].p[0]-bodies[2].p[0])<.3);
});

test('resting fragments sleep, stop integration, and follow shrinking ground proxies',async()=>{
 const {advanceFragments}=await import('../assets/fracture.mjs');
 const a=fragment([0,.2,0],[0,0,0]);
 for(let i=0;i<30;i++)advanceFragments([a],1/60,()=>0,{sleep:true});
 assert.equal(a.sleepState.sleeping,true);
 let s=advanceFragments([a],1/60,()=>0,{sleep:true});
 assert.equal(s.integrated,0);assert.equal(s.sleeping,1);
 a.radius=.1;s=advanceFragments([a],1/60,()=>0,{sleep:true});
 assert.equal(a.p[1],.1);assert.equal(s.integrated,0);
});
test('moving fragments wake resting collision partners',async()=>{
 const {advanceFragments}=await import('../assets/fracture.mjs');
 const a=fragment([0,.2,0],[0,0,0]);
 for(let i=0;i<30;i++)advanceFragments([a],1/60,()=>0,{sleep:true});
 const b=fragment([-.39,.2,0],[2,0,0]);
 const s=advanceFragments([a,b],1/60,()=>0,{sleep:true,optimized:true});
 assert.ok(s.woken>=1);assert.equal(a.sleepState.sleeping,false);assert.ok(a.v[0]>0);
});
test('sleep scheduler skips integration and resting pairs without moving settled fragments',async()=>{
 const {advanceFragments}=await import('../assets/fracture.mjs');
 const bodies=Array.from({length:48},(_,i)=>fragment([i*.41,.2,0],[0,0,0]));
 for(let i=0;i<30;i++)advanceFragments(bodies,1/60,()=>0,{sleep:true});
 const positions=bodies.map(b=>[...b.p]);
 const s=advanceFragments(bodies,1/60,()=>0,{sleep:true});
 assert.equal(s.sleeping,48);assert.equal(s.integrated,0);assert.equal(s.sleepSkipped,s.baseline);
 assert.deepEqual(bodies.map(b=>b.p),positions);
});

test('glancing fragment contact transfers spin while conserving linear momentum and dissipating energy',async()=>{
 const {fragmentContact,fragmentAngularState}=await import('../assets/fracture.mjs');
 const a=fragment([0,0,0],[2,1,0],.25,1),b=fragment([.45,0,0],[-1,-.5,0],.25,.5);
 for(const p of [a,b])p.angular=fragmentAngularState();
 const energy=p=>.5/p.invMass*(p.v.reduce((s,x)=>s+x*x,0)+.4*p.radius*p.radius*p.angular.omega.reduce((s,x)=>s+x*x,0));
 const before=energy(a)+energy(b),momentum=a.v.map((x,k)=>x+2*b.v[k]);
 assert.equal(fragmentContact(a,b,true),true);
 assert.ok(Math.abs(a.angular.omega[2])>0&&Math.abs(b.angular.omega[2])>0);
 assert.ok(a.v.every((x,k)=>Math.abs(x+2*b.v[k]-momentum[k])<1e-9));
 assert.ok(energy(a)+energy(b)<=before+1e-9);
});
test('fragment quaternion integration remains normalized and rotates around the expected axis',async()=>{
 const {fragmentAngularState,integrateFragmentRotation}=await import('../assets/fracture.mjs');
 const s=fragmentAngularState([0,0,Math.PI]);
 for(let i=0;i<120;i++)integrateFragmentRotation(s,1/120);
 assert.ok(Math.abs(Math.hypot(...s.q)-1)<1e-9);
 assert.ok(Math.abs(s.q[2]-1)<1e-9&&Math.abs(s.q[3])<1e-9);
});
test('ground friction generates spin and settled angular fragments sleep',async()=>{
 const {advanceFragments,fragmentAngularState}=await import('../assets/fracture.mjs');
 const a=fragment([0,.2,0],[1,-1,0]);a.angular=fragmentAngularState();
 advanceFragments([a],1/60,()=>0,{angular:true,sleep:true});
 assert.ok(Math.abs(a.angular.omega[2])>0);
 assert.ok(a.v[0]<1);
 for(let i=0;i<300;i++)advanceFragments([a],1/60,()=>0,{angular:true,sleep:true});
 assert.equal(a.sleepState.sleeping,true);
 assert.deepEqual(a.angular.omega,[0,0,0]);
 assert.ok(Math.abs(Math.hypot(...a.angular.q)-1)<1e-9);
});

test('swept spheres detect fast crossing and reject tangency, miss and separating motion',async()=>{
 const {sweptSphereTOI}=await import('../assets/fracture.mjs');
 const a=fragment([-1,2,0],[200,0,0],.1),b=fragment([1,2,0],[-200,0,0],.1);
 assert.ok(Math.abs(sweptSphereTOI(a,b,.01)-.0045)<1e-10);
 b.p[1]=2.21;assert.equal(sweptSphereTOI(a,b,.01),null);
 b.p[1]=2.2;assert.equal(sweptSphereTOI(a,b,.01),null);
 b.p[1]=2;a.v[0]=-200;b.v[0]=200;assert.equal(sweptSphereTOI(a,b,.01),null);
});
test('CCD resolves a high speed crossing missed by the discrete solver',async()=>{
 const {advanceFragments}=await import('../assets/fracture.mjs');
 const make=()=>[fragment([-1,2,0],[300,0,0],.1,1,1),fragment([1,2,0],[-300,0,0],.1,1,1)];
 const a=make(),b=make();
 const discrete=advanceFragments(a,1/120,()=>0);
 const swept=advanceFragments(b,1/120,()=>0,{ccd:true,optimized:true});
 assert.equal(discrete.contacts,0);assert.ok(a[0].p[0]>a[1].p[0]);
 assert.equal(swept.ccdEvents,1);assert.ok(b[0].p[0]<b[1].p[0]);
 assert.ok(b[0].v[0]<0&&b[1].v[0]>0);
 assert.ok(Math.abs(b[0].v[0]+b[1].v[0])<1e-9);
});
test('CCD transfers impulse to sleeping fragments and enforces event budget',async()=>{
 const {advanceSweptFragments,fragmentSleepState}=await import('../assets/fracture.mjs');
 const a=fragment([-1,2,0],[200,0,0],.1),b=fragment([0,2,0],[0,0,0],.1);
 a.sleepState=fragmentSleepState();b.sleepState=fragmentSleepState();b.sleepState.sleeping=true;
 const s=advanceSweptFragments([a,b],.01,false,p=>p.sleepState.sleeping,p=>{const was=p.sleepState.sleeping;p.sleepState.sleeping=false;return was;},1);
 assert.equal(s.events,1);assert.equal(s.woken,1);assert.equal(s.capped,true);
 assert.ok(b.v[0]>0&&b.p[0]>0);
});

test('convex Voronoi cells are closed and conserve source volume',async()=>{
 const {voronoiConvex,fractureSites}=await import('../assets/fracture.mjs');
 const sites=fractureSites(cubeV),s=voronoiConvex(cubeV,cubeI,sites);
 assert.ok(s);assert.equal(s.cells.length,4);
 assert.ok(s.audits.every(a=>a.closed&&a.volume>0));
 assert.ok(Math.abs(s.audits.reduce((n,a)=>n+a.volume,0)-8)<1e-8);
 for(let i=0;i<4;i++)for(const tri of s.cells[i])for(const p of tri){
  const ds=sites.map(q=>p.reduce((n,v,k)=>n+(v-q[k])**2,0));
  assert.ok(ds[i]<=Math.min(...ds)+1e-6);
 }
});
test('Voronoi rejects open mesh, duplicate sites and excessive cell counts',async()=>{
 const {voronoiConvex}=await import('../assets/fracture.mjs');
 assert.equal(voronoiConvex(cubeV,cubeI.slice(3),[[-.2,0,0],[.2,0,0]]),null);
 assert.equal(voronoiConvex(cubeV,cubeI,[[0,0,0],[0,0,0]]),null);
 assert.equal(voronoiConvex(cubeV,cubeI,Array.from({length:9},(_,i)=>[i,0,0])),null);
});
test('Voronoi is deterministic on an offset convex octahedron',async()=>{
 const {voronoiConvex,fractureSites}=await import('../assets/fracture.mjs');
 const v=[[1,0,0],[0,1,0],[-1,0,0],[0,-1,0],[0,0,1],[0,0,-1]].map(p=>[p[0]+12,p[1]+3,p[2]+37]);
 const idx=[0,1,4,1,2,4,2,3,4,3,0,4,1,0,5,2,1,5,3,2,5,0,3,5];
 const sites=fractureSites(v),s=voronoiConvex(v,idx,sites);
 assert.ok(s);assert.equal(s.cells.length,4);
 assert.ok(Math.abs(s.originalVolume-4/3)<1e-8);
 assert.deepEqual(s,voronoiConvex(v,idx,sites));
});

test('all fragment physics options run together without non-finite state',async()=>{
 const {advanceFragments,fragmentAngularState}=await import('../assets/fracture.mjs');
 const bodies=Array.from({length:48},(_,i)=>({...fragment([(i%8)*.27,1+Math.floor(i/8)*.29,Math.sin(i)*.15],[Math.sin(i)*2,0,Math.cos(i)],.15+(i%3)*.02),angular:fragmentAngularState()}));
 for(let i=0;i<120;i++)advanceFragments(bodies,1/60,()=>0,{optimized:true,sleep:true,angular:true,ccd:true});
 assert.ok(bodies.every(b=>[...b.p,...b.v,...b.angular.q,...b.angular.omega].every(Number.isFinite)));
 assert.ok(bodies.every(b=>b.p[1]>=b.radius-1e-8));
 assert.ok(bodies.every(b=>Math.abs(Math.hypot(...b.angular.q)-1)<1e-8));
});

test('sweep-and-prune includes all overlaps and swept hits with mixed radii',async()=>{
 const {sweepPairs,sweptSphereTOI}=await import('../assets/fracture.mjs');
 const b=Array.from({length:48},(_,i)=>fragment([Math.sin(i*2.1)*3,Math.cos(i*1.3)*2,Math.sin(i*.7)*3],[Math.cos(i)*80,Math.sin(i)*2,0],.08+(i%7)*.07));
 const dt=1/120,pairs=sweepPairs(b,dt),keys=new Set(pairs.map(p=>p.join(':')));
 assert.equal(keys.size,pairs.length);
 for(let i=0;i<b.length;i++)for(let j=i+1;j<b.length;j++){
  const a=b[i],c=b[j];
  if(Math.hypot(...a.p.map((v,k)=>v-c.p[k]))<a.radius+c.radius||sweptSphereTOI(a,c,dt)!==null)assert.ok(keys.has(i+':'+j));
 }
});
test('swept broadphase produces identical chronological contacts to all pairs',async()=>{
 const {advanceSweptFragments}=await import('../assets/fracture.mjs');
 const make=()=>Array.from({length:48},(_,i)=>fragment([Math.floor(i/2)*8+(i%2)*2,2,0],[(i%2?-1:1)*160,0,0],.2,1,1));
 const a=make(),b=make(),full=advanceSweptFragments(a,.01,false,()=>false,()=>false,32),fast=advanceSweptFragments(b,.01,false,()=>false,()=>false,32,true);
 assert.equal(fast.events,full.events);assert.ok(full.events>0);
 assert.deepEqual(a,b);
 assert.ok(fast.broadphaseChecks<full.broadphaseChecks*.25);
});

test('hybrid cape handles missing adapter and preserves CPU fallback',async()=>{
 const {createHybridCapeCloth}=await import('../assets/avatar.mjs');
 const c=createHybridCapeCloth({open:async()=>null});
 await new Promise(resolve=>setTimeout(resolve,0));
 assert.equal(c.stats().backend,'cpu');assert.ok(c.advance(.025,.5,[0,0,0])>0);
 c.dispose();assert.equal(c.advance(.025,.5,[0,0,0]),0);
});
test('hybrid cape discards stale GPU results after reset and falls back on failure',async()=>{
 const {createHybridCapeCloth,createCapeCloth}=await import('../assets/avatar.mjs');
 let resolve,reject,closed=0,calls=0;
 const session={step(){calls++;return new Promise((a,b)=>{resolve=a;reject=b;});},dispose(){closed++;}};
 const c=createHybridCapeCloth({open:async()=>session});
 const flush=()=>new Promise(r=>setTimeout(r,0));
 await flush();assert.equal(c.stats().backend,'gpu');
 c.advance(.025,.5,[0,0,0]);await flush();c.advance(.025,.5,[0,0,0]);assert.equal(calls,1);
 c.reset();const old=createCapeCloth();old.advance(.025,.5,[0,0,0]);resolve(old.snapshot());await flush();assert.equal(c.stats().steps,0);
 c.advance(.025,.5,[0,0,0]);await flush();reject(Error('device lost'));await flush();assert.equal(c.stats().backend,'cpu');assert.equal(closed,1);
 assert.ok(c.advance(.025,.5,[0,0,0])>0);c.dispose();
});

test('real pose ragdoll fixture preserves world positions, constraints and active boxes',async()=>{
 const {createRagdoll}=await import('../assets/ragdoll.mjs');
 const {makeGPURagdoll}=await import('../assets/physics-webgpu.mjs');
 const source=makeGPURagdoll(1).state,pose=Array.from({length:16},(_,i)=>Array.from(source.subarray(i*8,i*8+3)));
 const c=createRagdoll(pose,[1,0,0],{selfCollision:true,capsuleCollision:true,boxes:[{id:1,min:[0,0,0],max:[1,1,1]},{id:2,min:[2,0,0],max:[3,1,1]}],isBoxActive:id=>id===2});
 const f=c.fixture();assert.equal(f.constraints.filter(e=>e.minimum===0).length,21);assert.equal(f.boxes.length,1);assert.deepEqual(f.boxes[0].min,[2,0,0]);assert.deepEqual(Array.from(f.state.slice(0,3)),pose[0]);assert.ok(f.capsulePairs.length>0);
});
test('hybrid ragdoll keeps one submission and falls back after a prop changes',async()=>{
 const {createHybridRagdoll}=await import('../assets/ragdoll.mjs');
 const {makeGPURagdoll}=await import('../assets/physics-webgpu.mjs');
 const source=makeGPURagdoll(1).state,pose=Array.from({length:16},(_,i)=>Array.from(source.subarray(i*8,i*8+3)));
 let active=true,resolve,calls=0,closed=0;const flush=()=>new Promise(r=>setTimeout(r,0));
 const c=createHybridRagdoll(pose,[1,0,0],{clock:()=>0,boxes:[{id:1,min:[10,0,0],max:[11,1,1]}],isBoxActive:()=>active,openGPU:async()=>({step(){calls++;return new Promise(r=>resolve=r);},dispose(){closed++;}})});
 await flush();assert.equal(c.stats().backend,'gpu');
 c.advance(.025,()=>0);await flush();c.advance(.025,()=>0);assert.equal(calls,1);
 active=false;c.advance(.025,()=>0);assert.equal(c.stats().backend,'cpu');assert.equal(closed,1);const steps=c.stats().steps;
 resolve({state:source,steps:99});await flush();assert.equal(c.stats().steps,steps);c.dispose();
});

test('fragment GPU transport emits stable job IDs and drops retired replies',async()=>{
 const {createFragmentGPUTransport}=await import('../assets/fracture.mjs');
 let resolve,disposed=0,replies=0;const flush=()=>new Promise(r=>setTimeout(r,0));
 const w=createFragmentGPUTransport(async()=>({step:()=>new Promise(r=>resolve=r),dispose:()=>disposed++}));
 w.onmessage=()=>replies++;w.postMessage({id:1,bodies:[],dt:1/120});await flush();w.terminate();resolve({bodies:[],stats:{backend:'gpu'}});await flush();
 assert.equal(replies,0);assert.equal(disposed,1);
});
test('fragment GPU transport reports missing adapter to CPU fallback bridge',async()=>{
 const {createFragmentGPUTransport}=await import('../assets/fracture.mjs');
 let errors=0;const w=createFragmentGPUTransport(async()=>null);w.onerror=()=>errors++;w.postMessage({id:2,bodies:[],dt:1/120});await new Promise(r=>setTimeout(r,0));assert.equal(errors,1);w.terminate();
});

test('hybrid elastic surface falls back on missing GPU and returns to rest',async()=>{
 const {createHybridElasticSurface}=await import('../assets/softbody.mjs');
 const c=createHybridElasticSurface([[0,0,0],[.2,0,0]],{open:async()=>null});
 assert.ok(c.hit([0,0,0],[0,1,0]));await new Promise(r=>setTimeout(r,0));assert.equal(c.stats().backend,'cpu');
 c.advance(.025);assert.ok(c.stats().maxDisplacement>0);c.reset();assert.equal(c.stats().maxDisplacement,0);c.dispose();
});
test('hybrid elastic surface retires pending GPU projection on reset',async()=>{
 const {createHybridElasticSurface}=await import('../assets/softbody.mjs');
 let resolve,closed=0;const flush=()=>new Promise(r=>setTimeout(r,0));
 const c=createHybridElasticSurface([[0,0,0]],{clock:()=>0,open:async()=>({project:()=>new Promise(r=>resolve=r),dispose:()=>closed++})});
 c.hit([0,0,0],[0,1,0]);await flush();c.advance(.025);await flush();c.reset();resolve(new Float32Array([0,.1,0,0]));await flush();assert.equal(c.stats().maxDisplacement,0);assert.equal(closed,1);c.dispose();
});


test('additive combo poses distinguish three strikes and recover to neutral',async()=>{
 const {comboStrikePose}=await import('../assets/avatar.mjs');
 const neutral={pitch:0,yaw:0,roll:0,head:0};
 for(const index of [1,2,3]){
  assert.deepEqual(comboStrikePose(.28,index),neutral);
  assert.deepEqual(comboStrikePose(0,index),neutral);
  for(let i=1;i<280;i++){
   const p=comboStrikePose(i/1000,index);
   assert.ok(Object.values(p).every(Number.isFinite));
   assert.ok(Math.abs(p.yaw)<=.27&&Math.abs(p.pitch)<=.16&&Math.abs(p.roll)<=.102);
  }
 }
 assert.deepEqual(comboStrikePose(NaN,1),neutral);
 assert.deepEqual(comboStrikePose(.14,0),neutral);
 assert.ok(comboStrikePose(.21,1).yaw*comboStrikePose(.21,2).yaw<0);
 assert.ok(comboStrikePose(.14,3).pitch>comboStrikePose(.14,1).pitch);
});


test('hit stop consumes real time, preserves frame remainder and cannot stack',async()=>{
 const {createHitStop}=await import('../assets/feedback.mjs');
 const h=createHitStop();
 assert.equal(h.trigger('terrain'),false);
 assert.equal(h.trigger('boss'),true);
 assert.equal(h.trigger('break'),false);
 assert.ok(Math.abs(h.advance(.02)-.003)<1e-9);
 assert.ok(Math.abs(h.advance(.05)-(.05-.035*.85))<1e-9);
 assert.equal(h.stats().remaining,0);
 assert.equal(h.trigger('prop'),false);
 assert.equal(h.advance(.1),.1);
 assert.equal(h.trigger('break'),true);
 h.reset();assert.equal(h.advance(.016),.016);
 assert.equal(h.stats().count,2);
 assert.equal(h.advance(NaN),0);
 const off=createHitStop(false);assert.equal(off.trigger('boss'),false);
 assert.equal(off.advance(.016),.016);
});


test('combat weight transfer is bounded, alternating and neutral at clip endpoints',async()=>{
 const {combatWeightTransfer}=await import('../assets/avatar.mjs');
 const neutral={x:0,y:0,z:0,yaw:0,roll:0};
 for(const n of [1,2,3]){
  assert.deepEqual(combatWeightTransfer(0,n),neutral);
  assert.deepEqual(combatWeightTransfer(.28,n),neutral);
  for(let i=1;i<280;i++){
   const p=combatWeightTransfer(i/1000,n);
   assert.ok(Object.values(p).every(Number.isFinite));
   assert.ok(Math.abs(p.x)<=.024&&Math.abs(p.y)<=.037&&Math.abs(p.z)<=.048&&Math.abs(p.yaw)<=.11&&Math.abs(p.roll)<=.035);
  }
 }
 assert.deepEqual(combatWeightTransfer(Infinity),neutral);
 assert.ok(combatWeightTransfer(.14,1).x*combatWeightTransfer(.14,2).x<0);
 assert.ok(combatWeightTransfer(.14,3).z>combatWeightTransfer(.14,1).z);
});


test('impact camera is bounded, non-stacking and respects reduced motion',async()=>{
 const {createImpactCamera}=await import('../assets/feedback.mjs');
 const c=createImpactCamera();assert.equal(c.trigger('terrain'),false);
 assert.equal(c.trigger('boss'),true);assert.equal(c.trigger('straw'),true);
 assert.ok(c.stats().amplitude<=.045);
 for(let i=0;i<20;i++){const p=c.advance(.01);assert.ok(p.every(Number.isFinite));assert.ok(Math.abs(p[0])<=.045&&Math.abs(p[1])<=.025);}
 assert.ok(c.advance(.1).every(x=>Math.abs(x)<1e-9));
 c.trigger('break');c.reset();assert.equal(c.stats().amplitude,0);
 const disabled=createImpactCamera(false);assert.equal(disabled.trigger('boss'),false);
 assert.equal(disabled.stats().events,0);
});


test('combat integration profile enables shared presentation and simulation flags without changing defaults',()=>{
 const plain=rules.resolveCombatParams('?qa=1');
 for(const flag of rules.COMBAT_PROFILE_FLAGS)assert.equal(plain.has(flag),false);
 const profile=rules.resolveCombatParams('?combatProfile=1&handIK=0&gpuFragments=0');
 for(const flag of rules.COMBAT_PROFILE_FLAGS)assert.equal(profile.get(flag),flag==='handIK'?'0':'1');
 assert.equal(profile.get('gpuFragments'),'0');assert.equal(profile.has('gpuCape'),false);
 assert.equal(rules.resolveCombatParams('?combatProfile=0').has('comboReview'),false);
});


test('explicit sword swing identity survives missing frames and equal timers',async()=>{
 const {createWeaponContact}=await import('../assets/feedback.mjs');
 const c=createWeaponContact([{id:'dummy',min:[-.1,0,.4],max:[.1,1,.6]}]);
 const p={base:[0,.5,0],tip:[0,.5,1]};
 assert.equal(c.step(p,.18,()=>0,1).length,1);
 assert.equal(c.step(null,.16,()=>0,1).length,0);
 assert.equal(c.step(p,.14,()=>0,1).length,0);
 assert.equal(c.step(p,.14,()=>0,2).length,1);
 c.step(p,0,()=>0,2);
 assert.equal(c.stats().recent[0].id,'dummy');
 assert.equal(c.step(p,.1,()=>0,2).length,0);
 assert.equal(c.stats().total,2);
});


test('walk height follows authored practice and arena platform tops, without lowering terrain',()=>{
 const terrain=()=>-.08;
 assert.equal(rules.missionWalkHeight(0,37,terrain),.27);
 assert.equal(rules.missionWalkHeight(0,88,terrain),.16);
 assert.equal(rules.missionWalkHeight(0,54,terrain),-.08);
 assert.equal(rules.missionWalkHeight(0,37,()=>.35),.35);
 assert.equal(rules.missionWalkHeight(10,33,terrain),-.08);
 assert.equal(rules.missionWalkHeight(0,42,terrain),.27);
});


test('blade calibration uses only the actual edge endpoints and rejects degenerate geometry',async()=>{
 const {bladeEdgeEndpoints}=await import('../assets/avatar.mjs');
 const vertices=[[.12,-.02,0],[.12,.02,0],[.4,0,0],[.8,0,0],[NaN,0,0]];
 const e=bladeEdgeEndpoints(vertices,[0,0,0]);
 assert.deepEqual(e,{base:[.12,0,0],tip:[.8,0,0]});
 assert.equal(bladeEdgeEndpoints([[0,0,0]],[0,0,0]),null);
 assert.equal(bladeEdgeEndpoints([[.1,0,0],[.1,0,0]],[0,0,0]),null);
});


test('bounded strike sampling preserves elapsed time and caps pose evaluations',async()=>{
 const {strikeSampleSteps}=await import('../assets/avatar.mjs');
 for(const dt of [0,.005,1/60,.033,.071,.1]){
  const pieces=strikeSampleSteps(dt);
  assert.ok(pieces.length>=1&&pieces.length<=6);
  assert.ok(pieces.every(p=>p<=1/60+1e-9));
  assert.ok(Math.abs(pieces.reduce((a,b)=>a+b,0)-dt)<1e-9);
 }
 assert.equal(strikeSampleSteps(.1,false).length,1);
 assert.deepEqual(strikeSampleSteps(NaN),[0]);
});


test('wardrobe microdetail is deterministic, bounded and tiled',async()=>{
 const {wardrobeMicroHeight}=await import('../assets/avatar.mjs');
 for(const kind of ['fabric','leather','metal'])for(let i=0;i<64;i++){
  const u=i/64,v=(i*7%64)/64,h=wardrobeMicroHeight(kind,u,v);
  assert.ok(h>=0&&h<=1);
  assert.equal(h,wardrobeMicroHeight(kind,u,v));
  assert.ok(Math.abs(h-wardrobeMicroHeight(kind,u+1,v+1))<1e-9);
 }
 assert.notEqual(wardrobeMicroHeight('fabric',.03125,.02),wardrobeMicroHeight('metal',.03125,.02));
});


test('refined head has closed manifold topology and bounded anatomical dimensions',async()=>{
 const {faceBlockout}=await import('../assets/avatar.mjs');
 const low=faceBlockout(),hi=faceBlockout(true),n=hi.positions.length/3;
 assert.ok(n>7*low.positions.length/3);assert.equal(n,65*128+2);
 assert.ok(hi.positions.every(Number.isFinite));
 const edges=new Map();
 for(let i=0;i<hi.indices.length;i+=3){
  const tri=hi.indices.slice(i,i+3);assert.equal(new Set(tri).size,3);
  for(const v of tri)assert.ok(v>=0&&v<n);
  for(let j=0;j<3;j++){const k=[tri[j],tri[(j+1)%3]].sort((a,b)=>a-b).join(':');edges.set(k,(edges.get(k)||0)+1);}
 }
 assert.ok([...edges.values()].every(x=>x===2));
 const ys=hi.positions.filter((_,i)=>i%3===1);
 assert.equal(Math.min(...ys),1.235);assert.equal(Math.max(...ys),1.701);
});


test('face microdetail maps are bounded, periodic and material-specific',async()=>{
 const {faceMicroHeight}=await import('../assets/avatar.mjs');
 for(const kind of ['skin','hair'])for(let i=0;i<128;i++){
  const u=i/128,v=(i*17%128)/128,h=faceMicroHeight(kind,u,v);
  assert.ok(Number.isFinite(h)&&h>=0&&h<=1);
  assert.ok(Math.abs(h-faceMicroHeight(kind,u+1,v+1))<1e-9);
 }
 assert.notEqual(faceMicroHeight('skin',.03,.06),faceMicroHeight('hair',.03,.06));
});


test('facial morph deltas stay localized, finite and bounded',async()=>{
 const {faceBlockout,faceRigDeltas,faceRigWeights}=await import('../assets/avatar.mjs');
 const p=faceBlockout(true).positions,d=faceRigDeltas(p);
 assert.deepEqual(Object.keys(d),['jawOpen','lipRound','browTension','eyeSquint']);
 for(const v of Object.values(d)){assert.equal(v.length,p.length);assert.ok(v.every(x=>Number.isFinite(x)&&Math.abs(x)<=.025));assert.ok(v.some(x=>Math.abs(x)>.0001));}
 const idle=faceRigWeights(),speaking=faceRigWeights({tension:1,breath:1},{open:1,round:1});
 assert.ok(speaking.jawOpen>idle.jawOpen);assert.equal(speaking.lipRound,1);
 assert.ok(Object.values(faceRigWeights({tension:Infinity,blink:-2},{open:NaN,round:10})).every(x=>x>=0&&x<=1));
});


test('layered hair groom has anchored roots, bounded motion and finite geometry',async()=>{
 const {groomPoint,groomMotion}=await import('../assets/avatar.mjs');
 let s={x:0,v:0};
 for(let i=0;i<600;i++){s=groomMotion(s,.1,i<300?1:-1);assert.ok(Math.abs(s.x)<=1&&Math.abs(s.v)<=8);}
 for(let i=0;i<27;i++){
  assert.deepEqual(groomPoint(i,0,0,-1),groomPoint(i,0,0,1));
  for(let j=0;j<=18;j++)for(let k=0;k<=4;k++)assert.ok(groomPoint(i,k/2-1,j/18,s.x).every(Number.isFinite));
 }
 assert.notDeepEqual(groomPoint(0,0,.8,0),groomPoint(18,0,.8,0));
});


test('nape groom anchors roots and capsule contacts push penetrations outside',async()=>{
 const {napeGroomPoint,projectHairCapsules}=await import('../assets/avatar.mjs');
 for(let i=0;i<12;i++){
  assert.deepEqual(napeGroomPoint(i,0,0,-1),napeGroomPoint(i,0,0,1));
  assert.ok(napeGroomPoint(i,0,1,0)[1]<1.3);
 }
 const capsules=[{a:[0,0,0],b:[0,1,0],radius:.1}];
 for(const p of [[0,.5,0],[.03,.5,.01],[0,-.03,0]]){
  const hit=projectHairCapsules(p,capsules);
  assert.ok(hit.contacts>0&&hit.point.every(Number.isFinite));
  const [x,y,z]=hit.point;assert.ok(Math.hypot(x,y-Math.max(0,Math.min(1,y)),z)>=.1);
 }
 assert.deepEqual(projectHairCapsules([1,.5,0],capsules),{point:[1,.5,0],contacts:0});
});


test('refined limb sleeves preserve endpoints and closed topology across joint poses',async()=>{
 const {limbSleeve}=await import('../assets/avatar.mjs');
 for(const c of [[0,2,0],[.7,1.7,0],[.2,.1,0]]){
  const points=[[0,0,0],[0,1,0],c],r=[.07,.045,.055,.032];
  const mesh=limbSleeve(points,r,32,null,1,true),count=mesh.positions.length/3;
  assert.equal(count,802);assert.equal(mesh.indices.length/3,1600);
  assert.deepEqual(mesh.positions.slice(-6),[...points[0],...points[2]]);
  assert.ok(mesh.positions.every(Number.isFinite));
  const edges=new Map();for(let i=0;i<mesh.indices.length;i+=3){const tri=mesh.indices.slice(i,i+3);for(let j=0;j<3;j++){const key=[tri[j],tri[(j+1)%3]].sort((a,b)=>a-b).join(':');edges.set(key,(edges.get(key)||0)+1);}}
  assert.ok([...edges.values()].every(x=>x===2));
 }
});


test('joint corrective masks preserve rigid areas and bounded flex weights',async()=>{
 const {jointBlendMask,jointFlexWeight}=await import('../assets/avatar.mjs');
 assert.equal(jointBlendMask([1,2,3,4],[.5,.5,0,0],1,2),1);
 assert.equal(jointBlendMask([1,2,3,4],[1,0,0,0],1,2),0);
 assert.equal(jointBlendMask([1,2,3,4],[.2,.3,.5,0],1,2),.24);
 assert.equal(jointFlexWeight([0,0,0],[0,1,0],[0,2,0]),0);
 assert.equal(jointFlexWeight([0,0,0],[0,1,0],[1,1,0]),.5);
 assert.equal(jointFlexWeight([0,0,0],[0,1,0],[0,0,0]),1);
 assert.equal(jointFlexWeight([0,0,0],[0,0,0],[0,1,0]),0);
});


test('rig resolver accepts authored and GLTFLoader-sanitized bone names',async()=>{
 const {findRigBone}=await import('../assets/avatar.mjs');
 const l={isBone:true,name:'UpperArmL'},r={isBone:true,name:'UpperArm.R'},n={isBone:true,name:'Neck'};
 const objects=new Map([[l.name,l],[r.name,r],[n.name,n],['LowerLegL',{isBone:false}]]);
 const model={getObjectByName:name=>objects.get(name)};
 assert.equal(findRigBone(model,'UpperArm.L'),l);
 assert.equal(findRigBone(model,'UpperArmR'),r);
 assert.equal(findRigBone(model,'Neck'),n);
 assert.equal(findRigBone(model,'LowerLeg.L'),null);
});


test('armor response caps rigid translations and never increases sampled penetration',async()=>{
 const {armorOffset}=await import('../assets/avatar.mjs');
 const capsule={a:[0,0,0],b:[0,1,0],ra:.1,rb:.1};
 const r=armorOffset([[.09,.5,0],[.085,.55,0]],[capsule]);
 assert.ok(Math.hypot(...r.offset)<=.025+1e-9);
 assert.ok(r.after.count<r.before.count&&r.after.depth<r.before.depth);
 assert.deepEqual(armorOffset([[1,.5,0]],[capsule]).offset,[0,0,0]);
 const conflict=armorOffset([[0,.5,0]],[capsule,{a:[.15,0,0],b:[.15,1,0],ra:.1,rb:.1}]);
 assert.ok(conflict.after.count<=conflict.before.count&&conflict.after.depth<=conflict.before.depth+1e-9);
 assert.deepEqual(armorOffset([[.09,.5,0]],[capsule],0).offset,[0,0,0]);
});


test('trunk proxies follow animated landmarks and exclude mounted shoulder plates',async()=>{
 const {armorTrunkCapsules,armorUsesTrunk,armorOffset}=await import('../assets/avatar.mjs');
 const hips=[0,0,0],chest=[0,.3,0],neck=[.05,.5,0];
 const capsules=armorTrunkCapsules(hips,chest,neck,.48);
 assert.equal(capsules.length,2);assert.deepEqual(capsules[0].a,hips);assert.deepEqual(capsules[0].b,chest);
 assert.ok(capsules.every(c=>c.ra>0&&c.rb>0&&c.ra<=.14&&c.rb<=.14));
 assert.equal(armorTrunkCapsules(hips,chest,neck,NaN).length,0);
 for(const k of ['LowerArmL','Palm.R','LowerLegR'])assert.equal(armorUsesTrunk(k),true);
 for(const k of ['UpperArmL','Torso','PalmR__Weapon'])assert.equal(armorUsesTrunk(k),false);
 const result=armorOffset([[.115,.3,0],[.11,.28,0]],capsules);
 assert.ok(result.before.count>0&&result.after.depth<result.before.depth&&result.after.count<=result.before.count);
});


test('armor pair proxies reject thin parts and intentional same-limb seams',async()=>{
 const {armorPartSphere,armorPairEligible}=await import('../assets/avatar.mjs');
 const s=armorPartSphere([[-.1,-.04,-.05],[.1,.04,.05]]);
 assert.deepEqual(s.a,[0,0,0]);assert.ok(s.ra>0&&s.ra<=.04);assert.equal(s.ra,s.rb);
 assert.equal(armorPartSphere([[0,0,0],[1,1,0]]),null);
 assert.equal(armorPartSphere([]),null);
 assert.equal(armorPairEligible({key:'UpperArmL',own:'armL'},{key:'LowerArmL',own:'armL'}),false);
 assert.equal(armorPairEligible({key:'LowerArmL',own:'armL'},{key:'LowerArmR',own:'armR'}),true);
});


test('armor triangle BVH detects crossing and coplanar overlap with bounded traversal',async()=>{
 const {armorTriangleOverlap,buildArmorBVH,armorBVHOverlap}=await import('../assets/avatar.mjs');
 const a=[[0,0,0],[1,0,0],[0,1,0]],b=[[.2,.2,-1],[.2,.2,1],[.8,.2,0]],c=[[.1,.1,0],[.2,.1,0],[.1,.2,0]],d=[[.8,.8,0],[1,.8,0],[.8,1,0]];
 assert.equal(armorTriangleOverlap(a,b),true);assert.equal(armorTriangleOverlap(a,c),true);assert.equal(armorTriangleOverlap(a,d),false);
 const tree=buildArmorBVH(Array.from({length:16},(_,i)=>a.map(p=>[p[0]+i*3,p[1],p[2]])));
 assert.equal(armorBVHOverlap(tree,buildArmorBVH([b])).hit,true);
 assert.equal(armorBVHOverlap(tree,buildArmorBVH([d])).hit,false);
 assert.equal(armorBVHOverlap(tree,buildArmorBVH([b]),0).complete,false);
});


test('refitted armor BVH preserves snapshots and detects midpoint crossing missed by endpoints',async()=>{
 const {buildArmorBVH,refitArmorBVH,interpolateArmorTriangles,armorBVHOverlap}=await import('../assets/avatar.mjs');
 const fixed=[[[0,0,0],[1,0,0],[0,1,0]]],start=[[[.2,.2,-1],[.8,.2,-1],[.2,.8,-1]]],end=start.map(t=>t.map(p=>[p[0],p[1],1]));
 const base=buildArmorBVH(start),target=buildArmorBVH(fixed),last=refitArmorBVH(base,end);
 assert.equal(armorBVHOverlap(base,target).hit,false);assert.equal(armorBVHOverlap(last,target).hit,false);
 const mid=refitArmorBVH(base,interpolateArmorTriangles(start,end,.5));
 assert.equal(armorBVHOverlap(mid,target).hit,true);assert.equal(armorBVHOverlap(base,target).hit,false);
 assert.deepEqual(mid.lo,[.2,.2,0]);assert.equal(interpolateArmorTriangles(start,[],.5),null);
});


test('adaptive armor samples follow displacement and find an off-midpoint crossing',async()=>{
 const {armorTemporalSchedule,sampleArmorInterval,buildArmorBVH,refitArmorBVH,interpolateArmorTriangles,armorBVHOverlap}=await import('../assets/avatar.mjs');
 const fixed=[[[0,0,0],[1,0,0],[0,1,0]]],start=[[[.2,.2,-.05],[.8,.2,-.05],[.2,.8,-.05]]],end=start.map(t=>t.map(p=>[p[0],p[1],.25]));
 const schedule=armorTemporalSchedule([start],[end]);
 assert.equal(schedule.samples.length,5);assert.equal(schedule.limited,true);
 const base=buildArmorBVH(start),target=buildArmorBVH(fixed);
 const sample=(fraction,budget)=>{const r=armorBVHOverlap(refitArmorBVH(base,interpolateArmorTriangles(start,end,fraction)),target,budget);return {...r,count:r.hit?1:0};};
 assert.equal(sample(.5,100).count,0);
 const result=sampleArmorInterval(schedule.samples,sample,100);
 assert.ok(result.complete&&result.maxPairs===1&&Math.abs(result.firstContact-1/6)<1e-9);
 assert.equal(sampleArmorInterval(schedule.samples,sample,0).complete,false);
 assert.equal(armorTemporalSchedule([start],[start]).samples.length,1);
});


test('swept triangle intervals retain off-sample crossings and distinguish unknown',async()=>{
 const {movingArmorTriangle,sweptArmorBVH,buildArmorBVH,refitArmorBVH}=await import('../assets/avatar.mjs');
 const a=[[0,0,0],[1,0,0],[0,1,0]],b=[[.2,.2,-.013],[.8,.2,-.013],[.2,.8,-.013]],end=b.map(p=>[p[0],p[1],.087]);
 const r=movingArmorTriangle(a,a,b,end);assert.ok(!r.clear&&r.first&&r.first[0]<=.13&&r.first[1]>=.13);
 assert.ok(r.first[1]-r.first[0]<=1/256);
 assert.equal(movingArmorTriangle(a,a,b,end,0).unresolved,true);
 const far=b.map(p=>[p[0]+4,p[1],p[2]]);assert.equal(movingArmorTriangle(a,a,far,far).clear,true);
 const x=buildArmorBVH([a]),y=buildArmorBVH([b]),Y=refitArmorBVH(y,[end]);
 const hit=sweptArmorBVH(x,x,y,Y);assert.ok(hit.possible>0&&!hit.clear&&hit.visits<=20000);
});


test('armor proxy impulse limits rebound and Coulomb friction',async()=>{
 const {armorContactImpulse,armorOffset}=await import('../assets/avatar.mjs');
 const r=armorContactImpulse([-2,1,0],[1,0,0],.02,.1);
 assert.ok(r.normalImpulse>0&&r.normalImpulse<=1.5);
 assert.ok(r.frictionImpulse>0&&r.frictionImpulse<=.35*r.normalImpulse+1e-9);
 assert.ok(r.deltaVelocity[0]>0&&r.deltaVelocity[1]<0);
 assert.equal(armorContactImpulse([2,0,0],[1,0,0],.01,.1).normalImpulse,0);
 assert.equal(armorContactImpulse([-2,0,0],[1,0,0],0,.1).normalImpulse,0);
 const c={a:[0,0,0],b:[0,1,0],ra:.1,rb:.1};
 const off=armorOffset([[.085,.5,0]],[c],.025,r.deltaVelocity);
 assert.ok(off.after.depth<off.before.depth&&Math.hypot(...off.offset)<=.025+1e-9);
});


test('armor angular proxy uses bounded inertia, torque and damping',async()=>{
 const {armorInertia,armorAngularStep}=await import('../assets/avatar.mjs');
 const small=armorInertia(.02),large=armorInertia(.06);
 assert.ok(small.mass>0&&large.mass>small.mass&&large.inertia>small.inertia);
 const r=armorAngularStep([0,0,0],[0,0,.04],.04,.2);
 assert.ok(r.omega[2]>0&&Math.hypot(...r.omega)<=2.000001&&r.angle<=.10);
 const damp=armorAngularStep(r.omega,[0,0,0],.04,.2);
 assert.ok(Math.hypot(...damp.omega)<Math.hypot(...r.omega));
 assert.equal(armorAngularStep([0,0,0],[0,0,0],.04,.2).angle,0);
});


test('armor socket spring stays bounded and returns to rest across timesteps',async()=>{
 const {armorSocketStep}=await import('../assets/avatar.mjs');
 let p=[0,0,0],v=[0,0,0];
 for(let i=0;i<120;i++){const r=armorSocketStep(p,v,[.2,.03,0],1/60);p=r.position;v=r.velocity;assert.ok(Math.hypot(...p)<=.025000001);}
 assert.ok(Math.hypot(...p)>.024);
 for(let i=0;i<120;i++){const r=armorSocketStep(p,v,[0,0,0],1/60);p=r.position;v=r.velocity;}
 assert.ok(Math.hypot(...p)<1e-7);
 const one=armorSocketStep([0,0,0],[0,0,0],[.02,0,0],.2);
 let two=armorSocketStep([0,0,0],[0,0,0],[.02,0,0],.1);two=armorSocketStep(two.position,two.velocity,[.02,0,0],.1);
 assert.ok(Math.abs(one.position[0]-two.position[0])<1e-10);
});


test('armor audit LOD reduces work under distance and frame pressure but prioritizes combat',async()=>{
 const {armorAuditPolicy}=await import('../assets/avatar.mjs');
 assert.deepEqual(armorAuditPolicy(3,16),{tier:'high',interval:.2});
 assert.equal(armorAuditPolicy(11,16).interval,.4);
 assert.equal(armorAuditPolicy(3,32).interval,.4);
 assert.equal(armorAuditPolicy(25,16).interval,.6);
 assert.equal(armorAuditPolicy(3,55).interval,.6);
 assert.deepEqual(armorAuditPolicy(25,55,true),{tier:'combat',interval:.2});
 assert.equal(armorAuditPolicy(NaN,NaN).interval,.2);
});


test('GPU armor application rejects stale, reordered or shifted collider snapshots',async()=>{
 const {armorGPUFresh}=await import('../assets/avatar.mjs');
 const a={key:'a',sphere:[0,0,0,.05]},b={key:'b',sphere:[.1,0,0,.03]};
 assert.equal(armorGPUFresh([a,b],[a,b],200),true);
 assert.equal(armorGPUFresh([a,b],[a,b],301),false);
 assert.equal(armorGPUFresh([a,b],[b,a],10),false);
 assert.equal(armorGPUFresh([a,b],[{...a,sphere:[.013,0,0,.05]},b],20),false);
 assert.equal(armorGPUFresh([a,b],[{...a,sphere:[0,0,0,.053]},b],20),false);
 assert.equal(armorGPUFresh([a,b],[a],10),false);
 assert.equal(armorGPUFresh([a,b],[a,b],NaN),false);
});


test('entry NPC graph shares stable identities, symmetric acquaintances and bounded memory',async()=>{
 const {createEntryKnowledgeGraph}=await import('../assets/rules.mjs');
 const actors=Array.from({length:200},(_,i)=>({id:'npc-'+i,role:i%5===0?'guard':'resident',x:6,z:23+i*.5}));
 const graph=createEntryKnowledgeGraph(actors),stats=graph.stats();
 assert.equal(stats.npcs,200);assert.equal(stats.nodes,209);assert.ok(stats.edges>=400);
 for(const a of actors){const c=graph.context(a.id,480);assert.ok(c.profile.occupation&&c.profile.goal);for(const e of c.relations.filter(e=>e.relation==='knows'))assert.ok(graph.context(e.to,480).relations.some(x=>x.to===a.id&&x.relation==='knows'));}
 assert.equal(graph.schedule('npc-0',480),'patrol');assert.equal(graph.schedule('npc-1',480),'work');assert.equal(graph.schedule('npc-1',0),'rest');
 for(let i=0;i<20;i++)assert.equal(graph.remember('npc-0',{kind:'encounter',subject:'player:local',minute:i}),true);
 assert.equal(graph.context('npc-0',480).memories.length,12);assert.equal(graph.context('npc-0',480).memories[0].minute,8);
 assert.equal(graph.remember('npc-0',{kind:'encounter',subject:'unknown',minute:21}),false);assert.equal(graph.stats().maxMemory,12);
 assert.throws(()=>createEntryKnowledgeGraph([actors[0],actors[0]]));
});


test('NPC decisions consume graph schedules and recent player memory',async()=>{
 const {createEntryKnowledgeGraph,decideEntryNPC,updateEntryDecisions}=await import('../assets/rules.mjs');
 const actors=[{id:'a',role:'guard',x:6,z:24,phase:0},{id:'b',role:'resident',x:8,z:24,phase:1}];
 const graph=createEntryKnowledgeGraph(actors);
 assert.equal(decideEntryNPC(graph.context('a',480),actors[0],null,480).action,'patrol');
 assert.equal(decideEntryNPC(graph.context('b',720),actors[1],null,720).action,'meal');
 assert.equal(decideEntryNPC(graph.context('b',0),actors[1],null,0).action,'rest');
 graph.remember('b',{kind:'encounter',subject:'player:local',minute:480});
 const result=updateEntryDecisions(graph,actors,{x:8,z:26},481);
 assert.equal(actors[1].decision.action,'acknowledge');assert.equal(actors[1].decision.moving,false);assert.equal(result.recognized,1);
 assert.equal(decideEntryNPC(graph.context('b',481),actors[1],{x:8,z:24.5},481).action,'give-way');
 assert.equal(decideEntryNPC(graph.context('b',520),actors[1],{x:8,z:26},520).action,'work');
 assert.equal(result.changed,2);assert.equal(updateEntryDecisions(graph,actors,{x:8,z:26},481).changed,0);
});


test('NPC dialogue is grounded in identity, schedule and actual dialogue memory',async()=>{
 const {createEntryKnowledgeGraph,entryNPCDialogue,nearestEntryNPC}=await import('../assets/rules.mjs');
 const actors=[{id:'a',role:'guard',x:6,z:24},{id:'b',role:'resident',x:8,z:24,navActive:false}];
 const graph=createEntryKnowledgeGraph(actors);
 assert.equal(nearestEntryNPC(actors,{x:6,z:24}).id,'a');assert.equal(nearestEntryNPC(actors,{x:0,z:24}),null);
 assert.equal(entryNPCDialogue(graph.context('a',480),'greet','vi').known,false);
 assert.match(entryNPCDialogue(graph.context('a',480),'work','vi').line,/lính gác/);
 graph.remember('a',{kind:'dialogue',subject:'player:local',minute:480});
 assert.equal(entryNPCDialogue(graph.context('a',481),'greet','en').known,true);
 assert.match(entryNPCDialogue(graph.context('a',481),'memory','en').line,/remember/);
 assert.equal(entryNPCDialogue(graph.context('b',481),'greet','en').known,false);
 assert.equal(entryNPCDialogue(graph.context('a',481),'unknown','en'),null);
});


test('NPC errands enforce issuer, observed location, one active quest and one reward',async()=>{
 const {createEntryKnowledgeGraph,createEntryQuestEngine,entryQuestLine}=await import('../assets/rules.mjs');
 const graph=createEntryKnowledgeGraph([{id:'a',role:'guard',x:6,z:24},{id:'b',role:'resident',x:8,z:30}]),quests=createEntryQuestEngine(graph);
 assert.equal(quests.offer('a',480).type,'route-inspection');assert.equal(quests.offer('unknown',480),null);
 const q=quests.accept('a',480);assert.equal(q.status,'active');assert.equal(quests.accept('b',480),null);
 assert.equal(quests.claim('a',481),null);assert.equal(quests.observe({x:6,z:24}),false);assert.equal(quests.observe({x:0,z:24}),true);
 assert.equal(quests.claim('b',481),null);assert.equal(quests.claim('a',481).status,'claimed');assert.equal(quests.claim('a',482),null);assert.equal(quests.accept('a',482),null);
 assert.equal(quests.stats().reputation,1);assert.equal(quests.stats().claimed,1);assert.ok(graph.context('a',482).memories.some(e=>e.kind==='quest'));
 assert.match(entryQuestLine(q,'vi'),/24 m/);assert.ok(quests.accept('b',482));
});


test('entry world snapshot restores memories, claimed rewards and active errands without duplicate rewards',async()=>{
 const {createEntryKnowledgeGraph,createEntryQuestEngine,encodeEntryWorld,restoreEntryWorld}=await import('../assets/rules.mjs');
 const actors=[{id:'a',role:'guard',x:6,z:24},{id:'b',role:'resident',x:8,z:30}];
 const graph=createEntryKnowledgeGraph(actors),quests=createEntryQuestEngine(graph);
 graph.remember('a',{kind:'dialogue',subject:'player:local',minute:480});quests.accept('a',480);quests.observe({x:0,z:24});quests.claim('a',481);quests.accept('b',482);
 const raw=encodeEntryWorld(graph,quests,483),fresh=createEntryKnowledgeGraph(actors),ledger=createEntryQuestEngine(fresh);
 assert.equal(restoreEntryWorld(raw,actors,fresh,ledger),483);assert.equal(ledger.stats().reputation,1);assert.equal(ledger.stats().active.issuer,'b');assert.equal(ledger.accept('a',484),null);assert.equal(ledger.claim('a',484),null);
 assert.ok(fresh.context('a',484).memories.some(e=>e.kind==='dialogue'));
 assert.equal(encodeEntryWorld(fresh,ledger,483),raw);
 const invalid=JSON.parse(raw);invalid.quests[0].reward=99;assert.equal(restoreEntryWorld(JSON.stringify(invalid),actors,fresh,ledger),null);assert.equal(ledger.stats().reputation,1);
 invalid.quests[0].reward=1;invalid.memories[0].events[0].subject='missing';assert.equal(restoreEntryWorld(JSON.stringify(invalid),actors,fresh,ledger),null);assert.equal(encodeEntryWorld(fresh,ledger,483),raw);
 assert.equal(restoreEntryWorld('broken',actors,fresh,ledger),null);
});


test('global NPC address space is reversible, shard bounded and lazily routed',async()=>{
 const {worldNPCAddress,parseWorldNPCAddress,worldShardManifest,createWorldGraphRouter,createEntryKnowledgeGraph,mountEntryWorldGraph}=await import('../assets/rules.mjs');
 for(const ordinal of [0,199,200,12345678,23999999]){const a=worldNPCAddress(ordinal);assert.deepEqual(parseWorldNPCAddress(a.id),a);assert.equal(a.shard*200+a.slot,ordinal);}
 assert.equal(worldShardManifest(119999).last,'cw:npc:24000000');assert.throws(()=>worldNPCAddress(24000000));assert.equal(parseWorldNPCAddress('cw:npc:00000000'),null);
 const actors=[{id:'entry-npc-001',role:'guard',x:6,z:24}],graph=createEntryKnowledgeGraph(actors),router=createWorldGraphRouter({maxLoaded:1});
 mountEntryWorldGraph(actors,graph,router);assert.equal(router.stats().capacity,24000000);assert.equal(router.resolve('cw:npc:00000001',480).context.profile.id,actors[0].id);assert.equal(router.resolve('cw:npc:00000002',480).status,'unassigned');assert.equal(router.resolve('cw:npc:24000000',480).status,'unloaded');
 router.mount(1,[{id:'cw:npc:00000201',alias:actors[0].id}],graph);assert.equal(router.stats().evictions,1);assert.equal(router.resolve('cw:npc:00000001',480).status,'unloaded');
 assert.throws(()=>router.mount(1,[{id:'cw:npc:00000001',alias:actors[0].id}],graph));
});

test('confirmed incoming damage feedback is bounded, distinct, resettable and reduced-motion safe',async()=>{
 const {createDamageFeedback}=await import('../assets/feedback.mjs');
 const fx=createDamageFeedback();
 assert.deepEqual(fx.advance(0),{damage:0,guard:0});
 assert.equal(fx.trigger({damage:0}),false);
 assert.equal(fx.trigger({damage:NaN}),false);
 assert.equal(fx.trigger({damage:34}),true);
 const hit=fx.advance(0);
 assert.equal(hit.damage,.55);assert.equal(hit.guard,0);
 assert.ok(fx.advance(.1).damage<hit.damage);
 assert.equal(fx.trigger({damage:12,guarded:true}),true);
 assert.deepEqual(fx.advance(0),{damage:0,guard:.30});
 for(let i=0;i<3;i++)fx.advance(.1);
 assert.deepEqual(fx.advance(0),{damage:0,guard:0});
 fx.trigger({damage:34,lethal:true});
 assert.equal(fx.advance(0).damage,.72);
 fx.reset();assert.deepEqual(fx.advance(0),{damage:0,guard:0});
 assert.equal(fx.stats().events,3);
 const reduced=createDamageFeedback(false);
 reduced.trigger({damage:34});
 assert.deepEqual(reduced.advance(.01),{damage:0,guard:0});
});

test('VFX burst pool prefers idle slots and replaces only the nearest expiry when full',async()=>{
 const {burstSlot}=await import('../assets/feedback.mjs');
 assert.equal(burstSlot([]),-1);
 assert.equal(burstSlot([.3,0,.1]),1);
 assert.equal(burstSlot([.3,.2,.1]),2);
 assert.equal(burstSlot([.1,.1,.3]),0);
});

test('combat phase meter is bounded and follows the existing warn and open durations',()=>{
 assert.equal(rules.combatPhaseRemaining(null),null);
 assert.equal(rules.combatPhaseRemaining({phase:'rest',timer:.7}),null);
 assert.equal(rules.combatPhaseRemaining({phase:'warn',timer:1.35}),1);
 assert.equal(rules.combatPhaseRemaining({phase:'open',timer:.8}),.5);
 assert.equal(rules.combatPhaseRemaining({phase:'warn',timer:-1}),0);
 assert.equal(rules.combatPhaseRemaining({phase:'open',timer:10}),1);
 assert.equal(rules.combatPhaseRemaining({phase:'warn',timer:NaN}),null);
});
test('boss damage feedback distinguishes actual damage, victory and checkpoint recovery',()=>{
 assert.equal(rules.bossDamageConfirmed(100,75,4,4),true);
 assert.equal(rules.bossDamageConfirmed(25,null,4,5),true);
 assert.equal(rules.bossDamageConfirmed(25,null,4,4),false);
 assert.equal(rules.bossDamageConfirmed(75,100,4,4),false);
 assert.equal(rules.bossDamageConfirmed(null,75,4,4),false);
 assert.equal(rules.bossDamageConfirmed(75,75,4,4),false);
});

test('directional dodge locks a normalized camera-space direction and preserves neutral dodge',()=>{
 const direction=rules.dodgeDirection(rules.cameraVector(1,1,.4));
 assert.ok(Math.abs(Math.hypot(direction.x,direction.z)-1)<1e-9);
 assert.deepEqual(rules.dodgeDirection({x:0,z:0}),{x:0,z:0});
 assert.deepEqual(rules.dodgeDirection({x:NaN,z:0}),{x:0,z:0});
 const r=makeRun();action(r,'dodge');
 rules.moveDodge(r,{x:0,z:0},.1);assert.equal(r.z,6);
 rules.moveDodge(r,{x:0,z:1},.1);
 assert.ok(Math.abs(r.z-6.72)<1e-8);
});
test('directional dodge cannot bypass mission gates or move beyond its remaining duration',()=>{
 const r=makeRun();r.z=route[0].limit-.1;action(r,'dodge');
 rules.moveDodge(r,{x:0,z:1},.1);assert.equal(r.z,route[0].limit);
 r.z=10;r.dodge=.025;rules.moveDodge(r,{x:0,z:1},.1);
 assert.ok(Math.abs(r.z-10.18)<1e-8);
 r.dodge=0;rules.moveDodge(r,{x:0,z:1},.1);
 assert.ok(Math.abs(r.z-10.18)<1e-8);
 r.dodge=.55;r.choice='offer';rules.moveDodge(r,{x:0,z:1},.1);
 assert.ok(Math.abs(r.z-10.18)<1e-8);
});

test('visual gait uses actual speed, hysteresis and immediate blocked reset',()=>{
 let g=rules.gaitPresentation({moving:false,speed:0},.2,.016);
 assert.deepEqual(g,{moving:false,speed:0});
 g=rules.gaitPresentation(g,6,.016);
 assert.equal(g.moving,true);assert.ok(g.speed>0&&g.speed<6);
 for(let i=0;i<120;i++)g=rules.gaitPresentation(g,6,.016);
 assert.ok(g.speed>5.99&&g.speed<=6);
 g=rules.gaitPresentation(g,.2,.016);assert.equal(g.moving,true);
 g=rules.gaitPresentation(g,.1,.016);assert.deepEqual(g,{moving:false,speed:0});
 assert.deepEqual(rules.gaitPresentation({moving:true,speed:6},6,.016,true),{moving:false,speed:0});
 assert.deepEqual(rules.gaitPresentation(null,NaN,.016),{moving:false,speed:0});
});
test('visual heading follows the shortest arc and is stable over frame subdivisions',()=>{
 const from=Math.PI-.05,to=-Math.PI+.05;
 const next=rules.turnHeading(from,to,.05);
 assert.ok(next>from&&next<from+.1);
 assert.equal(rules.turnHeading(from,to,0),from);
 const whole=rules.turnHeading(0,1,.08);
 let split=0;for(let i=0;i<4;i++)split=rules.turnHeading(split,1,.02);
 assert.ok(Math.abs(whole-split)<1e-12);
});

test('verge sectors preserve every deterministic plant exactly once and isolate road sides',async()=>{
 const {vergeLayout,vergeSectors}=await import('../assets/art.mjs');
 const plants=vergeLayout(),sectors=vergeSectors(plants);
 assert.equal(plants.length,720);
 assert.equal(sectors.flatMap(s=>s.items).length,plants.length);
 assert.equal(new Set(sectors.flatMap(s=>s.items)).size,plants.length);
 assert.ok(sectors.length>2&&sectors.length<=12);
 for(const sector of sectors)for(const p of sector.items){
  assert.equal(sector.key,(p.x<0?'west':'east')+':'+Math.floor(p.z/24));
 }
 assert.deepEqual(vergeSectors([{x:NaN,z:30}]),[]);
});

test('local shadow updates follow a bounded refresh rate and quantized center',async()=>{
 const {shadowFrame}=await import('../assets/art.mjs');
 let s=shadowFrame(null,1.3,37.1,0);
 assert.equal(s.refresh,true);assert.equal(s.x,2);assert.equal(s.z,38);
 s=shadowFrame(s,3,42,.02);assert.equal(s.refresh,false);assert.equal(s.z,38);
 s=shadowFrame(s,3,42,.03);assert.equal(s.refresh,true);assert.equal(s.z,42);
 const mobile=shadowFrame(s,9,60,.05,true);assert.equal(mobile.refresh,false);
 assert.equal(shadowFrame(mobile,9,60,.04,true).refresh,true);
 assert.equal(shadowFrame(s,NaN,42,.1).refresh,false);
});
test('regional haze varies smoothly and remains within the authored density range',async()=>{
 const {routeHaze}=await import('../assets/art.mjs');
 assert.ok(routeHaze(60)>routeHaze(10));
 assert.ok(routeHaze(120)>routeHaze(95));
 assert.equal(routeHaze(NaN),routeHaze(0));
 for(let z=0;z<=153;z+=.25){
  assert.ok(routeHaze(z)>=.0095&&routeHaze(z)<=.0145+1e-9);
  assert.ok(Math.abs(routeHaze(z+.01)-routeHaze(z))<.0001);
 }
});

test('environment clock completes a day and maintains readable bounded night lighting',async()=>{
 const {environmentFrame,ENVIRONMENT_DAY_SECONDS}=await import('../assets/art.mjs');
 const start=environmentFrame(0,60),night=environmentFrame(405,60),noon=environmentFrame(45,60);
 assert.equal(start.hour,10.5);
 assert.equal(night.hour,0);
 assert.ok(night.daylight<noon.daylight);
 assert.ok(night.ambientIntensity>=.6&&night.keyIntensity>0);
 assert.deepEqual(environmentFrame(ENVIRONMENT_DAY_SECONDS,60),start);
 assert.deepEqual(environmentFrame(NaN,60),start);
});
test('mist fronts vary fog and wind smoothly without changing the route clock',async()=>{
 const {environmentFrame}=await import('../assets/art.mjs');
 const clear=environmentFrame(0,110),mist=environmentFrame(90,110);
 assert.equal(clear.mist,0);assert.equal(mist.mist,1);
 assert.ok(mist.fogDensity>clear.fogDensity&&mist.wind>clear.wind);
 for(let s=0;s<720;s+=1){
  const a=environmentFrame(s,110),b=environmentFrame(s+.01,110);
  assert.ok(a.daylight>=0&&a.daylight<=1&&a.mist>=0&&a.mist<=1);
  assert.ok(Math.abs(a.fogDensity-b.fogDensity)<.0001);
 }
});

test('rain intensity and surface wetness stay bounded and dry out after a weather front',async()=>{
 const {environmentFrame,rainSeeds}=await import('../assets/art.mjs');
 const clear=environmentFrame(0,60),rain=environmentFrame(90,60),after=environmentFrame(125,60);
 assert.equal(clear.rain,0);assert.equal(clear.wetness,0);
 assert.equal(rain.rain,1);assert.ok(rain.wetness>.8);
 assert.ok(after.rain<rain.rain&&after.wetness>after.rain);
 for(let s=0;s<720;s++){const frame=environmentFrame(s,60);assert.ok(frame.rain>=0&&frame.rain<=1&&frame.wetness>=0&&frame.wetness<=1);}
 const seeds=rainSeeds(384);assert.equal(seeds.length,384);assert.deepEqual(seeds,rainSeeds(384));
 for(const [x,y,z] of seeds)assert.ok(x>=-12&&x<12&&y>=0&&y<12&&z>=-12&&z<12);
 assert.equal(rainSeeds(10000).length,768);assert.deepEqual(rainSeeds(NaN),[]);
});
test('weather audio tracks a bounded level even before browser audio unlock',async()=>{
 const {createSound}=await import('../assets/feedback.mjs');
 const s=createSound();s.setWeather(2);assert.equal(s.stats().rainLevel,1);
 s.setWeather(NaN);assert.equal(s.stats().rainLevel,0);s.dispose();
});

test('storm glow is bounded and delayed thunder fires only on a clock crossing',async()=>{
 const {stormFrame}=await import('../assets/art.mjs');
 assert.equal(stormFrame(85,85.5).glow,0);
 const flash=stormFrame(86,86.4);assert.ok(flash.glow>0&&flash.glow<=.34);assert.equal(flash.thunder,false);
 assert.equal(stormFrame(86,86.4,true).glow,0);
 assert.equal(stormFrame(87.55,87.65).thunder,true);
 assert.equal(stormFrame(87.65,87.7).thunder,false);
 assert.equal(stormFrame(0,100).thunder,false);
 assert.equal(stormFrame(267.55,267.65).thunder,true);
});
test('rain splash emission is budgeted and cannot accumulate while dry',async()=>{
 const {rainSplashBudget}=await import('../assets/art.mjs');
 assert.deepEqual(rainSplashBudget(.8,0,.1),{count:0,credit:0});
 let credit=0,total=0;
 for(let i=0;i<100;i++){const b=rainSplashBudget(credit,1,.01);credit=b.credit;total+=b.count;assert.ok(b.count<=3);}
 assert.ok(total>=27&&total<=28);
 assert.ok(rainSplashBudget(.9,1,100).count<=3);
 assert.ok(rainSplashBudget(.9,1,.1,true).count<=2);
});

test('NPC rain retreat has hysteresis, preserves guard duty and resumes schedules',()=>{
 const actors=[{id:'a',role:'guard',x:6,z:25,phase:0},{id:'b',role:'resident',x:8,z:25,phase:1}];
 const graph=rules.createEntryKnowledgeGraph(actors);
 let weather=rules.entryWeatherPolicy(null,.64);assert.equal(weather.retreat,false);
 weather=rules.entryWeatherPolicy(weather,.65);assert.equal(weather.retreat,true);
 weather=rules.entryWeatherPolicy(weather,.5);assert.equal(weather.retreat,true);
 let result=rules.updateEntryDecisions(graph,actors,null,480,weather);
 assert.equal(result.counts.patrol,1);assert.equal(result.counts['rain-retreat'],1);
 assert.deepEqual(actors[1].decision.target,[8,25]);
 assert.equal(rules.decideEntryNPC(graph.context('b',480),actors[1],{x:8,z:25},480,weather).action,'give-way');
 assert.equal(rules.decideEntryNPC(graph.context('b',0),actors[1],null,0,weather).action,'rest');
 assert.match(rules.entryNPCDialogue(graph.context('b',480),'work','en',actors[1].decision).line,/home area/);
 weather=rules.entryWeatherPolicy(weather,.35);assert.equal(weather.retreat,false);
 result=rules.updateEntryDecisions(graph,actors,null,481,weather);assert.equal(result.counts.work,1);
 assert.equal(rules.entryWeatherPolicy(weather,NaN).rain,0);
});

test('covered bay assignments reserve unique slots and keep guard duty',()=>{
 const slots=rules.entryShelterSlots([{id:'bay',x:8.2,z:32}]);
 assert.equal(slots.length,4);assert.equal(new Set(slots.map(s=>s.id)).size,4);
 const actors=Array.from({length:6},(_,i)=>({id:'npc-'+i,role:i===0?'guard':'resident',x:8.2,z:32,homeX:8.2,homeZ:32,navActive:true}));
 const graph=rules.createEntryKnowledgeGraph(actors);
 const nav={id:(x,z)=>[x,z],free:()=>true,path:(start,end)=>({route:[start,end]})};
 const assigned=rules.assignEntryShelters(actors,graph,480,slots,nav);
 assert.equal(assigned.size,4);assert.equal(assigned.has('npc-0'),false);
 assert.equal(new Set([...assigned.values()].map(s=>s.id)).size,4);
 assert.deepEqual(rules.assignEntryShelters(actors,graph,480,slots,nav,assigned),assigned);
 assert.equal(rules.assignEntryShelters(actors,graph,0,slots,nav,assigned).size,0);
 assert.equal(rules.assignEntryShelters(actors,graph,480,slots,{...nav,path:()=>null}).size,0);
 const result=rules.updateEntryDecisions(graph,actors,null,480,{retreat:true,shelters:assigned});
 assert.equal(result.counts['rain-shelter'],4);assert.equal(result.counts['rain-retreat'],1);
});

test('shared local clock aligns sky and NPC schedules across midnight and saved minutes',async()=>{
 const {environmentFrame}=await import('../assets/art.mjs');
 const actors=[{id:'a',role:'guard',x:6,z:25},{id:'b',role:'resident',x:8,z:25}];
 const graph=rules.createEntryKnowledgeGraph(actors);
 let minute=rules.ENTRY_START_MINUTE;
 assert.equal(minute,630);
 assert.equal(environmentFrame(0,60,minute).hour,10.5);
 assert.equal(graph.schedule('b',Math.floor(minute)),'work');
 for(let i=0;i<300;i++)minute=rules.entryClock(minute,.1);
 assert.ok(Math.abs(minute-690)<1e-7);
 assert.equal(rules.entryClock(1320,0),1320);
 assert.equal(environmentFrame(0,60,1320).hour,22);
 assert.equal(graph.schedule('b',1320),'rest');
 assert.equal(graph.schedule('a',1320),'rest');
 assert.equal(environmentFrame(0,60,1440).hour,0);
 assert.equal(graph.schedule('b',1440),'rest');
 assert.equal(rules.entryClock(480,0),480);
 assert.equal(rules.entryClock(630,NaN),630);
 assert.ok(Math.abs(rules.entryClock(630,100)-630.2)<1e-9);
});

test('local economy advances once per half hour and suspends production in rain',()=>{
 const actors=Array.from({length:16},(_,i)=>({id:'npc-'+i,role:'resident',x:8,z:25+i}));
 const graph=rules.createEntryKnowledgeGraph(actors),eco=rules.createEntryEconomy(actors,graph,630);
 assert.equal(eco.step(659),0);assert.equal(eco.step(660),1);
 const first=eco.stats();assert.ok(first.produced>0);
 assert.equal(eco.step(660),0);assert.deepEqual(eco.stats(),first);
 eco.step(690,{retreat:true});assert.equal(eco.stats().produced,first.produced);
 eco.step(720);assert.ok(eco.stats().used>first.used);
 for(const s of Object.values(eco.stats().districts))for(const v of Object.values(s))assert.ok(Number.isInteger(v)&&v>=0&&v<=1000);
 assert.equal(eco.step(100000),1);assert.equal(eco.step(99999),0);
});

test('local currency remains conserved across wages, meals and merchant transfers',()=>{
 const actors=Array.from({length:48},(_,i)=>({id:'money-'+i,role:i%5===0?'guard':'resident',x:8,z:25+Math.floor(i/8)*20}));
 const graph=rules.createEntryKnowledgeGraph(actors),eco=rules.createEntryEconomy(actors,graph,630);
 const initial=eco.stats().money.total;
 for(let minute=660;minute<=630+1440*5;minute+=30){
  eco.step(minute,{retreat:minute%180===0});
  const s=eco.stats();
  assert.equal(s.money.total,initial);assert.equal(s.money.initial,initial);
  for(const cash of [...Object.values(s.money.wallets),...Object.values(s.money.treasuries)])assert.ok(Number.isSafeInteger(cash)&&cash>=0);
  assert.ok(s.recentTransactions.length<=128);
 }
 assert.ok(eco.stats().wages>0);
 assert.ok(rules.entryGoodsPrice('food',0)>rules.entryGoodsPrice('food',1000));
 assert.equal(rules.entryGoodsPrice('unknown',2),null);
 assert.equal(rules.entryGoodsPrice('food',-1),null);
 assert.equal(rules.entryGoodsPrice('food',NaN),null);
});

test('merchant shop validates stock, quoted prices, funds and conserves currency',()=>{
 const actors=Array.from({length:8},(_,i)=>({id:'shop-'+i,role:'resident',x:8,z:25+i}));
 const graph=rules.createEntryKnowledgeGraph(actors),eco=rules.createEntryEconomy(actors,graph,630);
 assert.equal(eco.shop('shop-0',630),null);
 assert.equal(eco.shop('shop-2',1320),null);
 assert.equal(eco.shop('shop-2',630,{retreat:true}),null);
 const before=eco.stats(),shop=eco.shop('shop-2',630),food=shop.items.find(i=>i.good==='food');
 assert.equal(eco.transact('shop-2','food','buy',food.buy+1,630).reason,'price-changed');
 assert.deepEqual(eco.stats(),before);
 assert.equal(eco.transact('shop-2','food','sell',food.sell,630).reason,'not-owned');
 assert.equal(eco.transact('shop-2','food','buy',food.buy,630).ok,true);
 const after=eco.stats();assert.equal(after.player.inventory.food,1);assert.equal(after.player.coins,60-food.buy);
 assert.equal(after.money.total,before.money.total);
 const quote=eco.shop('shop-2',630).items.find(i=>i.good==='food');
 assert.equal(eco.transact('shop-2','food','sell',quote.sell,630).ok,true);
 assert.equal(eco.stats().player.inventory.food,0);assert.equal(eco.stats().money.total,before.money.total);
 assert.equal(eco.stats().districts.awakening.food,before.districts.awakening.food);
 assert.equal(eco.transact('shop-2','food','buy',food.buy,630,{retreat:true}).ok,false);
});

test('economy save v2 restores player goods, currency and clock without replay',()=>{
 const actors=Array.from({length:8},(_,i)=>({id:'save-'+i,role:'resident',x:8,z:25+i}));
 const graph=rules.createEntryKnowledgeGraph(actors),quests=rules.createEntryQuestEngine(graph),eco=rules.createEntryEconomy(actors,graph,630);
 eco.step(660);
 const item=eco.shop('save-2',660).items.find(i=>i.good==='food');
 assert.equal(eco.transact('save-2','food','buy',item.buy,660).ok,true);
 const raw=rules.encodeEntryWorld(graph,quests,660,eco);
 assert.equal(JSON.parse(raw).version,2);
 const fresh=rules.createEntryKnowledgeGraph(actors),ledger=rules.createEntryQuestEngine(fresh),restored=rules.createEntryEconomy(actors,fresh,630);
 assert.equal(rules.restoreEntryWorld(raw,actors,fresh,ledger,restored),660);
 assert.deepEqual(restored.stats(),eco.stats());
 assert.equal(restored.step(660),0);
 assert.equal(rules.encodeEntryWorld(fresh,ledger,660,restored),raw);
 const broken=JSON.parse(raw);broken.economy.player.coins++;
 assert.equal(rules.restoreEntryWorld(JSON.stringify(broken),actors,fresh,ledger,restored),null);
 assert.equal(rules.encodeEntryWorld(fresh,ledger,660,restored),raw);
 assert.equal(rules.restoreEntryWorld(raw,actors,fresh,ledger),null);
 const legacy=rules.encodeEntryWorld(graph,quests,660);
 assert.equal(rules.restoreEntryWorld(legacy,actors,fresh,ledger,restored),660);
 assert.equal(restored.stats().player.coins,60);
 assert.equal(restored.stats().player.inventory.food,0);
 assert.equal(restored.step(660),0);
});

test('NPC survival needs are bounded and food, rest and medicine improve recovery',()=>{
 const base={hunger:80,energy:15,health:40};
 const hungry=rules.entryNeedsStep(base,'work');
 assert.ok(hungry.hunger>base.hunger&&hungry.energy<base.energy);
 const recovered=rules.entryNeedsStep(base,'rest',true,true);
 assert.ok(recovered.hunger<base.hunger&&recovered.energy>base.energy&&recovered.health>base.health);
 assert.equal(rules.entryNeedsRest(base),true);
 assert.equal(rules.entryNeedsRest(rules.ENTRY_NEEDS_DEFAULT),false);
 let state=base;for(let i=0;i<500;i++)state=rules.entryNeedsStep(state,'work');
 assert.deepEqual(state,{hunger:100,energy:0,health:0});
});
test('NPC needs persist with the economy, reject invalid values and migrate old saves',()=>{
 const actors=Array.from({length:8},(_,i)=>({id:'needs-'+i,role:'resident',x:8,z:25+i}));
 const graph=rules.createEntryKnowledgeGraph(actors),eco=rules.createEntryEconomy(actors,graph,630);
 eco.step(660);eco.step(690);eco.step(720);
 const snap=eco.snapshot(),fresh=rules.createEntryEconomy(actors,graph,720);
 assert.equal(fresh.restore(snap,720),true);assert.deepEqual(fresh.stats(),eco.stats());
 assert.equal(fresh.stats().money.total,eco.stats().money.initial);
 const invalid=JSON.parse(JSON.stringify(snap));invalid.needs['needs-0'].energy=101;
 assert.equal(fresh.restore(invalid,720),false);assert.deepEqual(fresh.snapshot(),snap);
 const legacy=JSON.parse(JSON.stringify(snap));legacy.version=1;delete legacy.needs;
 assert.equal(fresh.restore(legacy,720),true);assert.deepEqual(fresh.needsFor('needs-0'),rules.ENTRY_NEEDS_DEFAULT);
 const context=graph.context('needs-0',720);
 assert.equal(rules.decideEntryNPC(context,actors[0],null,720,{needsFor:()=>({energy:10,health:90,hunger:50})}).action,'recover');
});

test('social graph restricts relationships, applies cooldown and shares neighbor trust',()=>{
 const actors=[{id:'a',x:8,z:30,role:'resident'},{id:'b',x:9,z:30,role:'resident'},{id:'c',x:8,z:80,role:'resident'}];
 const graph=rules.createEntryKnowledgeGraph(actors);
 assert.equal(graph.socialize('a','c',1080,'neighbor'),false);
 assert.equal(rules.updateEntrySocial(graph,actors,1080),1);
 assert.equal(graph.relationship('a','b').trust,2);
 assert.deepEqual(graph.relationship('a','b'),graph.relationship('b','a'));
 assert.equal(rules.updateEntrySocial(graph,actors,1081),0);
 assert.equal(rules.updateEntrySocial(graph,actors,1110,{retreat:true}),0);
 assert.equal(graph.socialize('a','player:local',1080),true);
 assert.equal(graph.socialize('a','player:local',1080),false);
 assert.equal(graph.socialize('a','player:local',1110),true);
 assert.match(rules.entryNPCDialogue(graph.context('a',1110),'trust','en').line,/8\/100/);
 const quests=rules.createEntryQuestEngine(graph),raw=rules.encodeEntryWorld(graph,quests,1110);
 const fresh=rules.createEntryKnowledgeGraph(actors),ledger=rules.createEntryQuestEngine(fresh);
 assert.equal(rules.restoreEntryWorld(raw,actors,fresh,ledger),1110);
 assert.deepEqual(fresh.socialSnapshot(),graph.socialSnapshot());
 const invalid=JSON.parse(raw);invalid.social[0].trust=101;
 assert.equal(rules.restoreEntryWorld(JSON.stringify(invalid),actors,fresh,ledger),null);
 assert.deepEqual(fresh.socialSnapshot(),graph.socialSnapshot());
});

test('faction standing derives only from unique claimed errands and discounts conserve money',()=>{
 const actors=Array.from({length:8},(_,i)=>({id:'faction-'+i,role:i===0?'guard':'resident',x:8,z:25+i}));
 const graph=rules.createEntryKnowledgeGraph(actors),quests=rules.createEntryQuestEngine(graph),eco=rules.createEntryEconomy(actors,graph,630);
 for(const id of ['faction-1','faction-2','faction-3']){
  const q=quests.accept(id,630);assert.ok(q);assert.equal(quests.observe({x:q.target[0],z:q.target[1]}),true);assert.ok(quests.claim(id,630));
  assert.equal(quests.claim(id,630),null);
 }
 const standing=quests.standings();
 assert.equal(standing['faction:residents'].score,3);assert.equal(standing['faction:guard'].score,0);
 assert.equal(standing['faction:residents'].rank,'respected');
 assert.equal(standing['faction:residents'].discount,.05);
 const shop=eco.shop('faction-2',630,null,standing);assert.equal(shop.discount,.05);
 const food=shop.items.find(i=>i.good==='food');
 assert.ok(food.buy<=eco.shop('faction-2',630).items.find(i=>i.good==='food').buy);
 assert.ok(food.buy>=food.sell);
 const total=eco.stats().money.total;
 assert.equal(eco.transact('faction-2','food','buy',food.buy,630,null,standing).ok,true);
 assert.equal(eco.stats().money.total,total);
 const raw=rules.encodeEntryWorld(graph,quests,630,eco),fresh=rules.createEntryKnowledgeGraph(actors),ledger=rules.createEntryQuestEngine(fresh),restored=rules.createEntryEconomy(actors,fresh,630);
 assert.equal(rules.restoreEntryWorld(raw,actors,fresh,ledger,restored),630);
 assert.deepEqual(ledger.standings(),standing);
 assert.match(rules.entryFactionLine('faction:residents',standing,'en'),/Respected/);
});

test('territory reports derive from unique quest claims and preserve authored administration',()=>{
 const actors=[{id:'guard',role:'guard',x:8,z:32},{id:'civilian',role:'resident',x:8,z:33}];
 const graph=rules.createEntryKnowledgeGraph(actors),quests=rules.createEntryQuestEngine(graph);
 assert.equal(quests.territories().districts.length,6);
 assert.equal(quests.territories().jointCoverage,0);
 for(const [id,type] of [['guard','faction-watch-report'],['civilian','faction-supply-report']]){
  const offer=quests.offer(id,630,'faction');assert.equal(offer.type,type);assert.deepEqual(offer.target,[0,30]);
  const q=quests.accept(id,630,'faction');assert.equal(q.type,type);
  assert.equal(quests.observe({x:0,z:45}),false);
  assert.equal(quests.observe({x:0,z:30}),true);
  assert.ok(quests.claim(id,631));assert.equal(quests.accept(id,632),null);
 }
 const state=quests.territories();
 assert.equal(state.diplomacy,'cooperative');assert.equal(state.jointCoverage,1);
 assert.equal(state.districts[0].authority,'faction:residents');
 assert.equal(state.districts[0].guardReports,1);assert.equal(state.districts[0].residentReports,1);
 const raw=rules.encodeEntryWorld(graph,quests,632),fresh=rules.createEntryKnowledgeGraph(actors),ledger=rules.createEntryQuestEngine(fresh);
 assert.equal(rules.restoreEntryWorld(raw,actors,fresh,ledger),632);assert.deepEqual(ledger.territories(),state);
 const broken=JSON.parse(raw);broken.quests[0].type='faction-supply-report';
 assert.equal(rules.restoreEntryWorld(JSON.stringify(broken),actors,fresh,ledger),null);
 assert.deepEqual(ledger.territories(),state);
});

test('district alerts follow current stock and weather; accepted event surveys persist',()=>{
 const actors=[{id:'a',role:'resident',x:8,z:30},{id:'b',role:'guard',x:8,z:31}];
 const graph=rules.createEntryKnowledgeGraph(actors),quests=rules.createEntryQuestEngine(graph);
 const alerts=rules.entryDistrictEvents({awakening:{food:3,medicine:1}},{retreat:true});
 assert.equal(alerts.length,3);assert.equal(alerts[0].severity,'critical');
 assert.match(rules.entryEventLine(alerts,'awakening','en'),/Food shortage/);
 assert.deepEqual(rules.entryDistrictEvents({awakening:{food:12,medicine:2}}),[]);
 assert.equal(quests.offer('a',630,'event',[]),null);
 assert.equal(quests.offer('a',630,'event',alerts).type,'event-food-shortage');
 assert.equal(quests.accept('a',630,'event',alerts,'event-medicine-shortage'),null);
 const q=quests.accept('a',630,'event',alerts,'event-food-shortage');
 assert.equal(q.type,'event-food-shortage');assert.deepEqual(q.target,[0,30]);
 assert.equal(quests.observe({x:0,z:30}),true);
 assert.ok(quests.claim('a',631));assert.equal(quests.accept('a',632,'standard'),null);
 const raw=rules.encodeEntryWorld(graph,quests,632),fresh=rules.createEntryKnowledgeGraph(actors),ledger=rules.createEntryQuestEngine(fresh);
 assert.equal(rules.restoreEntryWorld(raw,actors,fresh,ledger),632);
 assert.deepEqual(ledger.snapshot(),quests.snapshot());
 const broken=JSON.parse(raw);broken.quests[0].type='event-unknown';
 assert.equal(rules.restoreEntryWorld(JSON.stringify(broken),actors,fresh,ledger),null);
});

test('cargo survives reload and delivers once, while donations move existing goods',()=>{
 const actors=Array.from({length:16},(_,i)=>({id:'cargo-'+i,role:'resident',x:8,z:i<8?25:45}));
 const graph=rules.createEntryKnowledgeGraph(actors),eco=rules.createEntryEconomy(actors,graph,630);
 const state=eco.snapshot();state.districts.awakening.food=40;state.districts.training.food=1;
 assert.equal(eco.restore(state,630),true);
 eco.step(660);
 const dispatched=eco.stats(),cargo=dispatched.shipments.find(s=>s.to==='training');
 assert.ok(cargo);assert.equal(dispatched.traded,0);
 const saved=eco.snapshot(),fresh=rules.createEntryEconomy(actors,graph,660);
 assert.equal(fresh.restore(saved,660),true);assert.deepEqual(fresh.stats(),dispatched);
 fresh.step(690,{retreat:true});assert.equal(fresh.stats().shipments[0].remaining,cargo.remaining);
 for(let i=1;i<=cargo.remaining/30;i++)fresh.step(690+i*30);
 assert.ok(fresh.stats().traded>=cargo.quantity);
 assert.equal(fresh.stats().money.total,dispatched.money.total);
 const aid=fresh.snapshot();aid.player.inventory.food=1;aid.districts.training.food=1;
 const minute=aid.last*30;assert.equal(fresh.restore(aid,minute),true);
 assert.equal(fresh.donate('cargo-8','food',minute).ok,true);
 assert.equal(fresh.stats().player.inventory.food,0);assert.equal(fresh.stats().districts.training.food,2);
 assert.equal(fresh.donate('cargo-8','food',minute).ok,false);
});

test('cargo presentation follows district lanes, advances and freezes in rain',()=>{
 const shipment={from:'awakening',to:'training',remaining:30,npc:'merchant',quantity:2,good:'food'};
 const start=rules.entryCargoPose(shipment,660);
 assert.equal(start.z,30);assert.equal(start.x,3.1);assert.equal(start.progress,0);
 const halfway=rules.entryCargoPose(shipment,675);
 assert.equal(halfway.z,40);assert.equal(halfway.progress,.5);
 const pause=rules.entryCargoPose(shipment,680,{retreat:true},halfway.progress);
 assert.equal(pause.z,40);assert.equal(pause.paused,true);
 const resume=rules.entryCargoPose(shipment,690,null,pause.progress);
 assert.ok(resume.progress>=pause.progress);
 const back=rules.entryCargoPose({...shipment,from:'training',to:'awakening'},675);
 assert.equal(back.x,-3.1);assert.equal(back.z,40);assert.equal(back.yaw,Math.PI);
 assert.equal(rules.entryCargoPose({...shipment,remaining:0},690).z,50);
 assert.equal(rules.entryCargoPose({...shipment,to:'missing'},690),null);
});

test('caravan avoidance stays bounded and escort requires observed travel plus real arrival',()=>{
 const shipment={npc:'merchant',from:'awakening',to:'training',remaining:30,quantity:2,good:'food'};
 const id=rules.entryCargoKey(shipment),pose={...rules.entryCargoPose(shipment,660),id,remaining:30};
 const player={x:3.1,z:30};
 assert.ok(rules.entryCargoAvoidance(pose,player,pose.x,.1)<pose.x);
 const escort=rules.createEntryEscort();
 assert.equal(escort.accept(pose,{x:0,z:60},660),false);
 assert.equal(escort.accept(pose,player,660),true);
 const middle={...rules.entryCargoPose(shipment,678),id,remaining:30};
 escort.step([middle],[],{x:middle.x,z:middle.z},678);
 assert.equal(escort.stats().completed,0);
 escort.step([],[{...shipment,remaining:0}],{x:0,z:50},690);
 assert.equal(escort.stats().completed,1);
 assert.equal(escort.stats().active,null);
 escort.step([],[shipment],{x:0,z:50},690);assert.equal(escort.stats().completed,1);
 assert.equal(escort.accept(pose,player,690),true);
 escort.step([],[shipment],{x:0,z:50},720);assert.equal(escort.stats().failed,1);
});

test('escort ambush requires an actual defeat and directional strikes do not affect story combat',()=>{
 const cargo={npc:'merchant',from:'awakening',to:'training',remaining:30,quantity:2,good:'food'};
 const id=rules.entryCargoKey(cargo),pose={...rules.entryCargoPose(cargo,660),id,remaining:30};
 const escort=rules.createEntryEscort({ambush:true}),player={x:pose.x,z:pose.z};
 assert.equal(escort.accept(pose,player,660),true);
 for(let i=0;i<16;i++)escort.step([pose],[],player,660+i*.2,.1);
 const enemy=escort.stats().enemy;assert.ok(enemy);assert.equal(enemy.hp,60);
 assert.equal(escort.strike({x:enemy.x,z:enemy.z+1},0),false);
 for(let i=0;i<3;i++)assert.equal(escort.strike({x:enemy.x,z:enemy.z-1},0),true);
 assert.equal(escort.stats().enemy,null);assert.equal(escort.stats().defeated,1);
 const mid={...rules.entryCargoPose(cargo,678),id,remaining:30};
 escort.step([mid],[],{x:mid.x,z:mid.z},678,.1);
 escort.step([],[{...cargo,remaining:0}],{x:0,z:50},690,.1);
 assert.equal(escort.stats().completed,1);
 const abandoned=rules.createEntryEscort({ambush:true});
 abandoned.accept(pose,player,660);
 for(let i=0;i<150;i++)abandoned.step([pose],[],player,660+i*.2,.1);
 assert.equal(abandoned.stats().integrity,0);assert.equal(abandoned.stats().lastResult,'cargo-unprotected');
});

test('escort guard supports combat without replacing player finishing strike',()=>{
 const shipment={npc:'guarded-merchant',from:'awakening',to:'training',remaining:30,quantity:2,good:'food'};
 const pose={...rules.entryCargoPose(shipment,660),id:rules.entryCargoKey(shipment),remaining:30};
 const escort=rules.createEntryEscort({ambush:true,guards:true});
 const player={x:pose.x,z:pose.z};
 assert.equal(escort.accept(pose,player,660),true);
 for(let i=0;i<60;i++)escort.step([pose],[],player,660+i*.1,.1);
 const before=escort.stats();assert.ok(before.guard);assert.ok(before.enemy);assert.ok(before.enemy.hp>=20);assert.ok(before.guard.assists>0);
 for(let i=0;i<3&&escort.stats().enemy;i++){const e=escort.stats().enemy;escort.strike({x:e.x,z:e.z-1},0);}
 assert.equal(escort.stats().enemy,null);
 const mid={...rules.entryCargoPose(shipment,678),id:pose.id,remaining:30};
 escort.step([mid],[],{x:mid.x,z:mid.z},678,.1);
 escort.step([],[{...shipment,remaining:0}],{x:0,z:50},690,.1);
 assert.equal(escort.stats().completed,1);
 assert.equal(escort.takeCompletion().id,pose.id);assert.equal(escort.takeCompletion(),null);
});
test('escort reward debits destination treasury exactly once per live arrival',()=>{
 const actors=Array.from({length:16},(_,i)=>({id:'reward-'+i,role:'resident',x:8,z:i<8?25:45}));
 const graph=rules.createEntryKnowledgeGraph(actors),eco=rules.createEntryEconomy(actors,graph,630);
 const state=eco.snapshot();state.districts.awakening.food=40;state.districts.training.food=1;
 assert.equal(eco.restore(state,630),true);
 eco.step(660);
 const cargo=eco.cargo().find(s=>s.to==='training');assert.ok(cargo);
 assert.equal(eco.rewardEscort(rules.entryCargoKey(cargo),100,660),0);
 const arrivalMinute=660+cargo.remaining;
 for(let minute=690;minute<=arrivalMinute;minute+=30)eco.step(minute);
 const arrived=eco.arrivals().find(s=>rules.entryCargoKey(s)===rules.entryCargoKey(cargo));assert.ok(arrived);
 const before=eco.stats(),reward=eco.rewardEscort(rules.entryCargoKey(cargo),100,arrivalMinute);assert.ok(reward>0&&reward<=8);
 assert.equal(eco.rewardEscort(rules.entryCargoKey(cargo),100,arrivalMinute),0);
 const after=eco.stats();assert.equal(after.player.coins,before.player.coins+reward);assert.equal(after.money.total,before.money.total);
 const fresh=rules.createEntryEconomy(actors,graph,arrivalMinute);assert.equal(fresh.restore(eco.snapshot(),arrivalMinute),true);
 assert.equal(fresh.rewardEscort(rules.entryCargoKey(cargo),100,arrivalMinute),0);
 assert.deepEqual(fresh.stats(),after);
});

test('escort pack coordinates attack windows and requires clearing all threats',()=>{
 const cargo={npc:'pack-merchant',from:'awakening',to:'training',remaining:30,quantity:2,good:'food'};
 const pose={...rules.entryCargoPose(cargo,660),id:rules.entryCargoKey(cargo),remaining:30},player={x:pose.x,z:pose.z};
 const escort=rules.createEntryEscort({ambush:true,guards:true,packSize:2});
 assert.equal(escort.accept(pose,player,660),true);
 for(let i=0;i<25;i++){
  escort.step([pose],[],player,660+i*.1,.1);
  assert.ok(escort.stats().enemies.filter(e=>e.phase==='warn').length<=1);
 }
 assert.equal(escort.stats().enemies.length,2);
 assert.deepEqual(escort.stats().enemies.map(e=>e.role),['vanguard','flanker']);
 const e=escort.stats().enemies[0],before=escort.stats().enemies.reduce((n,e)=>n+e.hp,0);
 assert.equal(escort.strike({x:e.x,z:e.z},0),true);
 assert.equal(escort.stats().enemies.reduce((n,e)=>n+e.hp,0),before-Math.min(20,e.hp));
 for(let i=0;i<8&&escort.stats().enemies.length;i++){const target=escort.stats().enemies[0];escort.strike({x:target.x,z:target.z},0);}
 assert.equal(escort.stats().enemies.length,0);assert.equal(escort.stats().defeated,2);
 const mid={...rules.entryCargoPose(cargo,678),id:pose.id,remaining:30};
 escort.step([mid],[],{x:mid.x,z:mid.z},678,.1);
 escort.step([],[{...cargo,remaining:0}],{x:0,z:50},690,.1);
 assert.equal(escort.stats().completed,1);
 const incomplete=rules.createEntryEscort({ambush:true,packSize:2});
 incomplete.accept(pose,player,660);
 for(let i=0;i<16;i++)incomplete.step([pose],[],player,660+i*.1,.1);
 incomplete.step([mid],[],{x:mid.x,z:mid.z},678,.1);
 incomplete.step([],[{...cargo,remaining:0}],{x:0,z:50},690,.1);
 assert.equal(incomplete.stats().completed,0);assert.equal(incomplete.stats().lastResult,'cargo-unprotected');
});

test('wildlife stays in authored habitats, pursues, takes strikes, and respawns only away from player',()=>{
 const wild=rules.createEntryWildlife(),run=rules.makeRun();run.blade=true;run.step=4;run.x=2.6;run.z=68;
 assert.equal(wild.stats(run).creatures.length,1);
 for(let i=0;i<3;i++)wild.step(run,.1);
 assert.ok(['chase','warn'].includes(wild.stats(run).creatures[0].phase));
 for(let i=0;i<3;i++){const e=wild.stats(run).creatures[0];run.x=e.x;run.z=e.z;assert.equal(wild.strike(run,0),true);}
 assert.equal(wild.stats(run).defeated,1);assert.equal(wild.stats(run).creatures[0].phase,'dead');
 for(let i=0;i<310;i++)wild.step(run,.1);
 assert.equal(wild.stats(run).respawns,0);
 run.z=54;wild.step(run,.1);assert.equal(wild.stats(run).respawns,1);
 run.step=8;assert.equal(wild.stats(run).creatures.length,3);
});
test('wildlife impacts preserve story progression and route recovery',()=>{
 const run=rules.makeRun();run.step=4;run.blade=true;run.hp=20;
 assert.equal(rules.applyEntryWildlifeImpact(run,{damage:4,guarded:true}),true);assert.equal(run.hp,16);
 run.fight={kind:'boss'};assert.equal(rules.applyEntryWildlifeImpact(run,{damage:12}),false);assert.equal(run.hp,16);
 run.fight=null;assert.equal(rules.applyEntryWildlifeImpact(run,{damage:20}),true);
 assert.equal(run.hp,100);assert.equal(run.step,4);assert.equal(run.impact.lethal,true);assert.equal(run.notes,'retry');
});

test('first-clear experience and collectible loot persist without duplicate rewards',()=>{
 const character=rules.createEntryCharacter(),run=rules.makeRun();
 run.blade=true;run.step=4;run.x=2.6;run.z=68;
 assert.equal(character.defeat('ravine-stalker',2.6,68),true);
 assert.equal(character.defeat('ravine-stalker',2.6,68),false);
 assert.equal(character.stats().xp,35);assert.equal(character.stats().inventory.fang,0);
 const fresh=rules.createEntryCharacter();assert.equal(fresh.restore(JSON.stringify(character.snapshot())),true);
 assert.equal(fresh.collect({...run,x:0,z:60}),null);
 assert.equal(fresh.collect(run),'fang');assert.equal(fresh.collect(run),null);
 assert.equal(fresh.stats().inventory.fang,1);
 assert.equal(fresh.defeat('grove-stalker',-2.6,99),true);
 assert.equal(fresh.stats().level,2);assert.equal(fresh.stats().attack,22);
 const saved=JSON.stringify(fresh.snapshot()),broken=JSON.parse(saved);broken.records[0].id='unknown';
 assert.equal(fresh.restore(JSON.stringify(broken)),false);assert.equal(JSON.stringify(fresh.snapshot()),saved);
 const loaded=rules.createEntryCharacter();assert.equal(loaded.restore(saved),true);assert.deepEqual(loaded.stats(),fresh.stats());
});
test('wildlife first-clear callback fires only on defeat, character attack does not modify story boss',()=>{
 const character=rules.createEntryCharacter(),wild=rules.createEntryWildlife({damage:()=>character.stats().attack,onDefeat:(id,x,z)=>character.defeat(id,x,z)});
 const run=rules.makeRun();run.step=4;run.blade=true;run.x=2.6;run.z=68;
 for(let i=0;i<3;i++)assert.equal(wild.strike(run,0),true);
 assert.equal(character.stats().xp,35);assert.equal(wild.strike(run,0),false);
 assert.equal(character.stats().drops.length,1);
});

test('crafting consumes finite hunt materials, validates prerequisites and equipment slots',()=>{
 const c=rules.createEntryCharacter(),run=rules.makeRun();run.step=8;run.blade=true;
 for(const h of rules.ENTRY_HABITATS){assert.equal(c.defeat(h.id,h.x,h.z),true);run.x=h.x;run.z=h.z;assert.ok(c.collect(run));}
 assert.equal(c.craft('core-blade'),false);assert.equal(c.craft('fang-blade'),true);
 assert.equal(c.craft('fang-blade'),false);assert.equal(c.stats().inventory.fang,0);
 assert.equal(c.craft('hide-armor'),true);assert.equal(c.stats().defense,3);
 assert.equal(c.craft('core-blade'),true);assert.equal(c.stats().equipped.weapon,'core-blade');
 assert.equal(c.stats().attack,32);assert.equal(c.equip('fang-blade'),true);assert.equal(c.stats().attack,28);
 assert.equal(c.unequip('weapon'),true);assert.equal(c.stats().attack,24);
 const raw=JSON.stringify(c.snapshot()),fresh=rules.createEntryCharacter();
 assert.equal(fresh.restore(raw),true);assert.deepEqual(fresh.stats(),c.stats());
 const bad=JSON.parse(raw);bad.equipped.weapon='hide-armor';assert.equal(fresh.restore(JSON.stringify(bad)),false);
 assert.equal(JSON.stringify(fresh.snapshot()),raw);
 bad.equipped.weapon=null;bad.records.find(row=>row.id==='ravine-stalker').collected=false;
 assert.equal(fresh.restore(JSON.stringify(bad)),false);
 const legacy=JSON.parse(raw);legacy.version=1;delete legacy.crafted;delete legacy.equipped;
 assert.equal(fresh.restore(JSON.stringify(legacy)),true);assert.equal(fresh.stats().inventory.fang,1);assert.equal(fresh.stats().crafted.length,0);
});
test('armor reduces wildlife damage without altering story damage',()=>{
 const run=rules.makeRun();run.step=4;run.blade=true;
 assert.equal(rules.applyEntryWildlifeImpact(run,{damage:12},3),true);assert.equal(run.hp,91);assert.equal(run.impact.damage,9);
 assert.equal(rules.applyEntryWildlifeImpact(run,{damage:4,guarded:true},3),true);assert.equal(run.hp,90);
});

test('equipment look profiles validate slots and preserve authored material selection',async()=>{
 const {equipmentLook,equipmentSurface}=await import('../assets/avatar.mjs');
 const {weaponTrailTint}=await import('../assets/feedback.mjs');
 const fang=equipmentLook('fang-blade','weapon'),core=equipmentLook('core-blade','weapon'),armor=equipmentLook('hide-armor','armor');
 assert.equal(fang.rarity,'uncommon');assert.equal(core.rarity,'rare');
 assert.equal(equipmentLook('hide-armor','weapon'),null);
 assert.equal(equipmentLook('toString','armor'),null);
 assert.notEqual(equipmentSurface('08 / Sharpened edge',fang).color,equipmentSurface('08 / Sharpened edge',core).color);
 assert.equal(equipmentSurface('05 / Black tea leather',armor).roughness,.83);
 assert.equal(equipmentSurface('unknown',core),null);
 assert.equal(equipmentSurface('07 / Gem',core).glow,.55);
 assert.equal(weaponTrailTint(3,core.trail),0x79bfff);
 assert.equal(weaponTrailTint(3),0xffd28b);
 assert.equal(weaponTrailTint(2,-1),0xb4ddff);
 fang.metal=0;assert.notEqual(equipmentLook('fang-blade','weapon').metal,0);
});

test('warrior skill budget, prerequisites, save migration and cooldown are bounded',()=>{
 const character=rules.createEntryCharacter(),run=rules.makeRun();run.blade=true;run.step=8;
 assert.equal(character.learn('blade-mastery'),false);
 for(const h of rules.ENTRY_HABITATS)character.defeat(h.id,h.x,h.z);
 assert.equal(character.stats().skillPoints,2);
 assert.equal(character.learn('crescent-strike'),false);
 assert.equal(character.learn('blade-mastery'),true);assert.equal(character.stats().attack,27);
 assert.equal(character.learn('crescent-strike'),true);assert.equal(character.stats().skillPoints,0);
 assert.equal(character.learn('iron-stance'),false);
 const runtime=rules.createEntrySkillRuntime(character);let hits=0;
 assert.equal(runtime.cast(run,true,()=>false),false);
 assert.equal(runtime.cast(run,true,()=>{hits++;return true;}),true);
 assert.equal(runtime.cast(run,true,()=>{hits++;return true;}),false);
 for(let i=0;i<81;i++)runtime.step(.1);
 assert.equal(runtime.cast(run,true,()=>{hits++;return true;}),true);assert.equal(hits,2);
 const raw=JSON.stringify(character.snapshot()),fresh=rules.createEntryCharacter();
 assert.equal(fresh.restore(raw),true);assert.deepEqual(fresh.stats(),character.stats());
 const bad=JSON.parse(raw);bad.learned=['crescent-strike'];assert.equal(fresh.restore(JSON.stringify(bad)),false);
 bad.learned=['blade-mastery','iron-stance','crescent-strike'];assert.equal(fresh.restore(JSON.stringify(bad)),false);
 bad.version=2;delete bad.learned;assert.equal(fresh.restore(JSON.stringify(bad)),true);assert.equal(fresh.stats().skillPoints,2);
});
test('crescent strike uses bounded wider targeting and boosted wildlife damage',()=>{
 const run=rules.makeRun();run.blade=true;run.step=4;run.x=2.6;run.z=65;
 const wild=rules.createEntryWildlife({damage:()=>25});
 assert.equal(wild.strike(run,0,true),false);
 assert.equal(wild.strike(run,0,true,true),true);
 assert.equal(wild.stats(run).creatures[0].hp,20);
});

test('wildlife combat resources spend only bounded available pools and regenerate with delay',()=>{
 const resources=rules.createEntryCombatResources();
 for(let i=0;i<5;i++)assert.equal(resources.spend('dodge'),true);
 assert.equal(resources.stats().stamina,10);assert.equal(resources.spend('dodge'),false);
 assert.equal(resources.spend('attack'),true);assert.equal(resources.stats().stamina,2);
 assert.equal(resources.attackMultiplier(),.8);
 resources.step(.1,true);assert.equal(resources.stats().stamina,2);
 for(let i=0;i<40;i++)resources.step(.1,true);
 assert.ok(resources.stats().stamina>10);assert.equal(resources.stats().exhausted,0);
 assert.equal(resources.spend('crescent'),true);assert.equal(resources.stats().mana,75);assert.equal(resources.attackMultiplier(),1.15);
 assert.equal(resources.spend('unknown'),false);
 for(let i=0;i<300;i++)resources.step(.1,false);
 assert.equal(resources.stats().mana,100);assert.equal(resources.stats().stamina,100);assert.equal(resources.attackMultiplier(),1);
});
test('skill runtime requires mana and spends only on successful cast',()=>{
 const character=rules.createEntryCharacter();for(const h of rules.ENTRY_HABITATS)character.defeat(h.id,h.x,h.z);
 character.learn('blade-mastery');character.learn('crescent-strike');
 const resources=rules.createEntryCombatResources(),runtime=rules.createEntrySkillRuntime(character,resources),run=rules.makeRun();run.blade=true;
 assert.equal(runtime.cast(run,true,()=>false),false);assert.equal(resources.stats().mana,100);
 assert.equal(runtime.cast(run,true,()=>true),true);assert.equal(resources.stats().mana,75);
 assert.equal(runtime.cast(run,true,()=>true),false);assert.equal(resources.stats().mana,75);
 for(let i=0;i<81;i++)runtime.step(.1);
 for(let i=0;i<3;i++)resources.spend('crescent');
 assert.equal(runtime.cast(run,true,()=>true),false);assert.equal(resources.stats().mana,0);
});

test('wildlife ailments refresh, resist, pause and consume only useful owned items',()=>{
 const ailments=rules.createEntryAilments(),resources=rules.createEntryCombatResources(),run=rules.makeRun();run.blade=true;
 assert.equal(ailments.inflict('poison',.25),true);assert.equal(ailments.stats().effects.poison,4.5);
 assert.equal(ailments.inflict('unknown'),false);
 for(let i=0;i<20;i++)assert.equal(ailments.step(.1,false),null);
 assert.equal(ailments.stats().effects.poison,4.5);
 let total=0;for(let i=0;i<10;i++)total+=ailments.step(.1,true)?.damage??0;
 assert.equal(total,2);
 assert.equal(ailments.use('herbs',run,resources,()=>false),false);
 assert.equal(ailments.use('herbs',run,resources,()=>true),true);assert.equal(ailments.stats().effects.poison,undefined);
 ailments.inflict('bleed');run.hp=60;
 assert.equal(ailments.use('medicine',run,resources,()=>true),false);
 for(let i=0;i<21;i++)ailments.step(.1,false);
 assert.equal(ailments.use('medicine',run,resources,()=>true),true);assert.equal(run.hp,85);assert.equal(ailments.stats().effects.bleed,undefined);
});
test('consuming an owned economic item persists inventory reduction and rejects forged ledger rows',()=>{
 const actors=Array.from({length:8},(_,i)=>({id:'consume-'+i,role:'resident',x:8,z:25}));
 const graph=rules.createEntryKnowledgeGraph(actors),eco=rules.createEntryEconomy(actors,graph,630),state=eco.snapshot();
 state.player.inventory.medicine=1;assert.equal(eco.restore(state,630),true);
 assert.equal(eco.consume('medicine',630),true);assert.equal(eco.consume('medicine',630),false);
 assert.equal(eco.consume('wood',630),false);assert.equal(eco.inventory().medicine,0);
 const saved=eco.snapshot(),fresh=rules.createEntryEconomy(actors,graph,630);
 assert.equal(fresh.restore(saved,630),true);assert.equal(fresh.inventory().medicine,0);
 const bad=JSON.parse(JSON.stringify(saved));bad.ledger.at(-1).quantity=2;assert.equal(fresh.restore(bad,630),false);
});

test('inventory view combines source-owned quantities without mutating either store',()=>{
 const character=rules.createEntryCharacter(),run=rules.makeRun();run.blade=true;run.step=4;run.x=2.6;run.z=68;
 character.defeat('ravine-stalker',2.6,68);character.collect(run);character.craft('fang-blade');
 const source=character.stats(),player={coins:17,capacity:40,inventory:{food:2,medicine:1,herbs:0,wood:5}};
 const all=rules.entryInventoryView(source,player);assert.equal(all.used,8);assert.equal(all.capacity,40);assert.equal(all.coins,17);
 assert.deepEqual(all.quickSlots,[{key:'1',id:'food',quantity:2},{key:'2',id:'medicine',quantity:1},{key:'3',id:'herbs',quantity:0}]);
 assert.equal(all.rows.find(row=>row.id==='fang-blade').equipped,true);
 assert.equal(all.rows.some(row=>row.id==='fang'),false);
 assert.deepEqual(rules.entryInventoryView(source,player,'consumables').rows.map(row=>row.id),['food','medicine']);
 assert.deepEqual(rules.entryInventoryView(source,player,'equipment').rows.map(row=>row.id),['fang-blade']);
 all.rows[0].quantity=999;assert.equal(player.inventory.food,2);assert.deepEqual(character.stats(),source);
 assert.equal(rules.entryInventoryView(source,null).capacity,null);
});

test('quickbar configuration swaps duplicates, supports empty slots and round-trips safely',()=>{
 const quick=rules.createEntryQuickbar();
 assert.deepEqual(quick.slots(),['food','medicine','herbs']);
 assert.equal(quick.assign(0,'herbs'),true);assert.deepEqual(quick.slots(),['herbs','medicine','food']);
 assert.equal(quick.assign(1,null),true);assert.equal(quick.assign(2,'medicine'),true);
 assert.deepEqual(quick.slots(),['herbs',null,'medicine']);
 assert.equal(quick.assign(3,'food'),false);assert.equal(quick.assign(0,'wood'),false);
 const raw=JSON.stringify(quick.snapshot()),fresh=rules.createEntryQuickbar();
 assert.equal(fresh.restore(raw),true);assert.deepEqual(fresh.slots(),quick.slots());
 assert.equal(fresh.restore(JSON.stringify({version:1,slots:['food','food',null]})),false);
 assert.deepEqual(fresh.slots(),quick.slots());
 const view=rules.entryInventoryView(null,{coins:0,capacity:40,inventory:{medicine:2,herbs:1}},'all',fresh.slots());
 assert.deepEqual(view.quickSlots,[{key:'1',id:'herbs',quantity:1},{key:'2',id:null,quantity:0},{key:'3',id:'medicine',quantity:2}]);
 fresh.reset();assert.deepEqual(fresh.slots(),rules.ENTRY_QUICK_SLOTS);
});

test('entry map projects north-up with equal metre scale and hides locked route markers',()=>{
 const p=rules.entryMapProjection({x:0,z:50},{minX:-10,maxX:10,minZ:0,maxZ:100},100,200,10);
 assert.equal(p.x,50);assert.equal(p.y,100);assert.equal(p.scale,1.8);assert.equal(p.inside,true);
 assert.ok(rules.entryMapProjection({x:0,z:70},{minX:-10,maxX:10,minZ:0,maxZ:100},100,200,10).y<p.y);
 assert.equal(rules.entryMapProjection({x:0,z:0},{minX:1,maxX:1,minZ:0,maxZ:100},100,200),null);
 const run=rules.makeRun();run.step=4;run.blade=true;run.x=0;run.z=65;
 const data=rules.entryMapMarkers(run,{habitats:true,npcs:[{id:'m',x:8,z:70,occupation:'merchant'},{id:'locked',x:8,z:110}],caravans:[{id:'c',x:3,z:80}],quest:{id:'q',target:[0,75],status:'active'}});
 assert.equal(data.limit,85);assert.ok(data.markers.some(x=>x.kind==='merchant'));assert.ok(data.markers.some(x=>x.kind==='objective'));assert.ok(data.markers.some(x=>x.kind==='quest'));
 assert.equal(data.markers.some(x=>x.id==='locked'),false);assert.equal(data.markers.filter(x=>x.kind==='habitat').length,1);
 assert.equal(data.markers.filter(x=>x.kind==='player').length,1);
});

test('map guidance tracks selected unlocked markers and reports straight-line distance',()=>{
 const run=rules.makeRun();run.step=4;run.x=0;run.z=65;
 const data=rules.entryMapMarkers(run,{npcs:[{id:'m',x:3,z:69,occupation:'merchant'},{id:'locked',x:0,z:110,occupation:'merchant'}]});
 const guide=rules.entryMapGuide(run,data.markers,JSON.stringify(['merchant','m']),0);
 assert.equal(guide.distance,5);assert.equal(guide.arrived,false);
 assert.ok(guide.relative>0);
 assert.equal(rules.entryMapGuide(run,data.markers,JSON.stringify(['merchant','locked'])),null);
 assert.equal(rules.entryMapGuide(run,data.markers,'none'),null);
 assert.equal(rules.entryMapGuide(run,data.markers,'objective').id,'story-4');
 run.x=3;run.z=68;assert.equal(rules.entryMapGuide(run,data.markers,JSON.stringify(['merchant','m'])).arrived,true);
});

test('world registry has stable 30 village and 30 cave addresses, but planned portals cannot be traversed',async()=>{
 const {WORLD_MAPS,WORLD_LINKS,worldMap,worldMapNeighbors,worldMapRoute,worldPortalAccess,worldMapStats}=await import('../assets/world-map.mjs');
 assert.deepEqual(worldMapStats(),{regions:6,villages:30,caves:30,playable:1,planned:60,connections:60,openConnections:0});
 assert.equal(new Set(WORLD_MAPS.map(n=>n.id)).size,61);
 for(const l of WORLD_LINKS){assert.ok(worldMap(l.a));assert.ok(worldMap(l.b));assert.ok(worldMapNeighbors(l.b).some(n=>n.to===l.a));}
 for(const n of WORLD_MAPS){assert.ok(worldMapRoute('entry',n.id,{planning:true}));if(n.id!=='entry')assert.equal(worldMapRoute('entry',n.id),null);}
 assert.deepEqual(worldMapRoute('entry','cave-01',{planning:true}),['entry','village-01','cave-01']);
 assert.deepEqual(worldPortalAccess('entry','village-01',true),{ok:false,reason:'not-built'});
 assert.deepEqual(worldPortalAccess('entry','cave-30',true),{ok:false,reason:'not-connected'});
 assert.equal(worldMap('missing'),null);
});

test('all 60 planned layouts generate deterministic bounded village and cave geometry',async()=>{
 const {WORLD_MAPS,worldMapNeighbors}=await import('../assets/world-map.mjs');
 const {generateWorldLayout,worldLayoutSummary}=await import('../assets/world-generation.mjs');
 const seeds=new Set();
 for(const node of WORLD_MAPS.filter(n=>n.kind!=='entry')){
  const layout=generateWorldLayout(node.id);assert.deepEqual(layout,generateWorldLayout(node.id));seeds.add(layout.seed);
  const summary=worldLayoutSummary(layout);assert.equal(layout.status,'layout-only');
  assert.equal(summary.portals,worldMapNeighbors(node.id).length);
  for(const p of layout.portals){assert.ok(p.x>=layout.bounds.minX&&p.x<=layout.bounds.maxX);assert.ok(p.z>=layout.bounds.minZ&&p.z<=layout.bounds.maxZ);assert.equal(p.status,'planned');}
  if(node.kind==='village'){
   assert.equal(summary.terrainSamples,1089);assert.equal(summary.plots,24);assert.equal(summary.roads,2);
   assert.ok(layout.terrain.heights.every(Number.isFinite));
   for(const p of layout.plots){assert.ok(Math.abs(p.x)-p.width/2>3);assert.ok(Math.abs(p.z)-p.depth/2>2.5);}
   for(let i=0;i<layout.plots.length;i++)for(let j=i+1;j<layout.plots.length;j++){
    const a=layout.plots[i],b=layout.plots[j];assert.ok(Math.abs(a.x-b.x)>=(a.width+b.width)/2||Math.abs(a.z-b.z)>=(a.depth+b.depth)/2);
   }
  }else{
   assert.equal(summary.rooms,5);assert.equal(summary.tunnels,4);
   for(const tunnel of layout.tunnels){assert.ok(layout.rooms.some(r=>r.id===tunnel.from));assert.ok(layout.rooms.some(r=>r.id===tunnel.to));}
  }
 }
 assert.equal(seeds.size,60);assert.equal(generateWorldLayout('entry'),null);assert.equal(generateWorldLayout('unknown'),null);
});

test('world rendering budget describes one generated layout and rejects missing data',async()=>{
 const {generateWorldLayout}=await import('../assets/world-generation.mjs');
 const {worldRenderBudget}=await import('../assets/world-render.mjs');
 assert.deepEqual(worldRenderBudget(generateWorldLayout('village-01')),{terrainVertices:1089,buildings:24,rooms:0,tunnels:0,portals:3});
 assert.deepEqual(worldRenderBudget(generateWorldLayout('cave-01')),{terrainVertices:0,buildings:0,rooms:5,tunnels:4,portals:1});
 assert.equal(worldRenderBudget(null),null);
});

test('generated world navigation prevents footprint crossing and keeps paths within walkable space',async()=>{
 const {generateWorldLayout}=await import('../assets/world-generation.mjs');
 const {worldWalkable,worldSurfaceHeight,moveWorldActor,worldFindPath}=await import('../assets/world-navigation.mjs');
 for(let i=1;i<=30;i++){
  const suffix=String(i).padStart(2,'0'),v=generateWorldLayout('village-'+suffix),c=generateWorldLayout('cave-'+suffix);
  for(const layout of [v,c])assert.equal(worldWalkable(layout,layout.spawn.x,layout.spawn.z),true);
  const plot=v.plots[0];assert.equal(worldWalkable(v,plot.x,plot.z),false);
  assert.equal(worldWalkable(v,49,0),false);
  assert.equal(worldSurfaceHeight(v,-48,-48),v.terrain.heights[0]);
  const walked=moveWorldActor(v,v.spawn,1,1,.1);assert.ok(Math.hypot(walked.x-v.spawn.x,walked.z-v.spawn.z)<=.450001);
  assert.equal(worldWalkable(v,walked.x,walked.z),true);
  for(const p of v.portals)assert.equal(worldWalkable(v,p.x,p.z),false);
  const last=c.rooms.at(-1),path=worldFindPath(c,c.spawn,last);assert.ok(path);
  for(let j=1;j<path.points.length;j++){const a=path.points[j-1],b=path.points[j],n=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/.2));for(let k=0;k<=n;k++)assert.ok(worldWalkable(c,a.x+(b.x-a.x)*k/n,a.z+(b.z-a.z)*k/n));}
 }
});

test('village resident review has stable local identities and bounded scheduled navigation',async()=>{
 const {generateWorldLayout}=await import('../assets/world-generation.mjs');
 const {createVillageResidents,villageSchedule,VILLAGE_REVIEW_RESIDENTS}=await import('../assets/world-residents.mjs');
 const {worldWalkable}=await import('../assets/world-navigation.mjs');
 const layout=generateWorldLayout('village-01'),sim=createVillageResidents(layout);
 assert.equal(sim.stats().count,VILLAGE_REVIEW_RESIDENTS);assert.equal(new Set(sim.snapshot().map(a=>a.id)).size,24);
 assert.deepEqual(sim.snapshot(),createVillageResidents(layout).snapshot());
 assert.equal(villageSchedule(120,0),'rest');assert.equal(villageSchedule(600,0),'work');assert.equal(villageSchedule(750,0),'market');assert.equal(villageSchedule(1100,0),'social');
 for(let i=0;i<150;i++)sim.step(.1);
 assert.ok(sim.stats().plans>0&&sim.stats().plans<=126);
 assert.ok(sim.snapshot().every(a=>worldWalkable(layout,a.x,a.z)&&a.id.startsWith('preview:village-01:')));
 assert.equal(createVillageResidents(generateWorldLayout('cave-01')),null);
});

test('generated village knowledge graph has local profiles, bounded memories and proximity-checked dialogue',async()=>{
 const {generateWorldLayout}=await import('../assets/world-generation.mjs');
 const {createVillageResidents}=await import('../assets/world-residents.mjs');
 const {createVillageKnowledge,villageDialogue}=await import('../assets/world-knowledge.mjs');
 const layout=generateWorldLayout('village-01'),sim=createVillageResidents(layout),actor=sim.snapshot()[0];
 assert.equal(sim.stats().knowledge.profiles,24);
 assert.equal(sim.talk({x:999,z:999},actor.id),null);
 assert.ok(sim.talk(actor,actor.id,'greet','vi').line);
 assert.equal(sim.context(actor.id).relationship.score,4);
 sim.talk(actor,actor.id,'greet');assert.equal(sim.context(actor.id).relationship.score,4);
 assert.ok(sim.context(actor.id).edges.some(e=>e.kind==='lives-in'));
 const graph=createVillageKnowledge(layout,[{id:'a',index:0,role:'resident',homeId:layout.plots[0].id,workId:layout.plots[1].id}]);
 for(let i=0;i<30;i++)graph.greet('a',i*30);
 const context=graph.context('a');assert.equal(context.memories.length,8);assert.equal(context.relationship.score,100);assert.equal(context.relationship.visits,30);
 assert.equal(graph.greet('unknown',1000),false);assert.ok(villageDialogue(context,'work','relations','en').line);
});

test('village knowledge saves restore per-map trust, clock and cooldown without accepting corrupted data',async()=>{
 const {generateWorldLayout}=await import('../assets/world-generation.mjs');
 const {createVillageResidents}=await import('../assets/world-residents.mjs');
 const layout=generateWorldLayout('village-01'),sim=createVillageResidents(layout),actor=sim.snapshot()[0];
 sim.talk(actor,actor.id,'greet');const saved=JSON.stringify(sim.saveData());
 const fresh=createVillageResidents(layout);assert.equal(fresh.restoreData(saved),true);
 assert.equal(fresh.context(actor.id).relationship.score,4);assert.equal(fresh.context(actor.id).memories.length,1);
 fresh.talk(fresh.snapshot()[0],actor.id,'greet');assert.equal(fresh.context(actor.id).relationship.score,4);
 assert.equal(createVillageResidents(generateWorldLayout('village-02')).restoreData(saved),false);
 const bad=JSON.parse(saved);bad.knowledge[0].last=999999;assert.equal(fresh.restoreData(JSON.stringify(bad)),false);
 assert.equal(fresh.context(actor.id).relationship.score,4);
 const duplicate=JSON.parse(saved);duplicate.knowledge.push(duplicate.knowledge[0]);assert.equal(fresh.restoreData(JSON.stringify(duplicate)),false);
 const seed=JSON.parse(saved);seed.seed++;assert.equal(fresh.restoreData(JSON.stringify(seed)),false);
 assert.equal(JSON.stringify(fresh.saveData()),saved);
});

test('world interest respects budgets, distance hysteresis and identity conservation',async()=>{
 const {worldInterest,WORLD_LOD_PROFILES}=await import('../assets/world-streaming.mjs');
 const actors=Array.from({length:200},(_,i)=>({id:'npc-'+String(i).padStart(3,'0'),x:i%10,z:Math.floor(i/10)}));
 for(const profile of Object.keys(WORLD_LOD_PROFILES)){
  const p=WORLD_LOD_PROFILES[profile],v=worldInterest(actors,{x:0,z:0},profile);
  assert.ok(v.near.length<=p.nearCap&&v.far.length<=p.farCap);
  assert.equal(v.near.length+v.far.length+v.hidden.length,200);
  assert.equal(v.levels.size,200);
  assert.deepEqual(v.near,worldInterest(actors.slice().reverse(),{x:0,z:0},profile).near);
 }
 const single=[{id:'a',x:13,z:0}];assert.equal(worldInterest(single,{x:0,z:0},'low',new Map([['a','near']])).levels.get('a'),'near');
 assert.equal(worldInterest(single,{x:0,z:0},'low').levels.get('a'),'far');
 const {generateWorldLayout}=await import('../assets/world-generation.mjs');
 const {createVillageResidents}=await import('../assets/world-residents.mjs');
 const sim=createVillageResidents(generateWorldLayout('village-01'));
 for(let i=0;i<10;i++)sim.step(.1,{x:1000,z:1000},'low');
 assert.equal(sim.stats().streaming.hidden,24);assert.equal(sim.stats().plans,0);assert.equal(sim.stats().streaming.motionUpdates,0);
});

test('village chunk ownership and cache preserve collision data and release inactive assets',async()=>{
 const {generateWorldLayout}=await import('../assets/world-generation.mjs');
 const {villageChunks,selectVillageChunks,createChunkCache,WORLD_CHUNK_CAPS}=await import('../assets/world-chunks.mjs');
 const layout=generateWorldLayout('village-01'),chunks=villageChunks(layout);
 assert.equal(chunks.length,16);assert.equal(new Set(chunks.flatMap(c=>c.plots.map(p=>p.id))).size,24);assert.equal(chunks.flatMap(c=>c.plots).length,24);
 assert.equal(selectVillageChunks(chunks).length,16);
 for(const profile of Object.keys(WORLD_CHUNK_CAPS)){const ids=selectVillageChunks(chunks,{x:-40,z:-40},profile);assert.equal(ids.length,WORLD_CHUNK_CAPS[profile]);assert.ok(ids.includes('0:0'));}
 const loaded=[],released=[],cache=createChunkCache(chunks,c=>{loaded.push(c.id);return c.id;},id=>released.push(id));
 const first=selectVillageChunks(chunks,{x:-40,z:-40},'low');cache.update(first);assert.equal(cache.stats().resident,9);cache.update(first);assert.equal(loaded.length,9);
 const next=selectVillageChunks(chunks,{x:40,z:40},'low',cache.ids());cache.update(next);assert.equal(cache.stats().resident,9);assert.ok(cache.stats().releases>0);assert.equal(cache.update(['invalid']),false);assert.equal(cache.stats().resident,9);
 cache.dispose();assert.equal(cache.stats().resident,0);assert.equal(released.length,loaded.length);assert.equal(cache.update(first),false);
 assert.equal(layout.terrain.heights.length,1089);
});

test('village terrain LOD preserves full boundary samples and normals across neighboring chunks',async()=>{
 const {generateWorldLayout}=await import('../assets/world-generation.mjs');
 const {villageChunks,villageTerrainMesh,mergeVillageTerrain}=await import('../assets/world-chunks.mjs');
 const layout=generateWorldLayout('village-01'),chunks=villageChunks(layout);
 const boundary=(mesh,axis,value)=>{const out=[];for(let i=0;i<mesh.vertices.length;i+=3)if(mesh.vertices[i+axis]===value)out.push([...mesh.vertices.slice(i,i+3),...mesh.normals.slice(i,i+3)]);return out.sort((a,b)=>a[0]-b[0]||a[2]-b[2]);};
 for(const chunk of chunks){
  const fine=villageTerrainMesh(layout,chunk,'fine'),coarse=villageTerrainMesh(layout,chunk,'coarse');
  assert.equal(fine.triangles,128);assert.equal(coarse.triangles,80);
  assert.ok(coarse.indices.every(i=>i>=0&&i<coarse.vertices.length/3));
  for(const [axis,value] of [[0,chunk.minX],[0,chunk.maxX],[2,chunk.minZ],[2,chunk.maxZ]]){assert.equal(boundary(coarse,axis,value).length,9);assert.deepEqual(boundary(coarse,axis,value),boundary(fine,axis,value));}
  const right=chunks.find(c=>c.x===chunk.x+1&&c.z===chunk.z);
  if(right)assert.deepEqual(boundary(coarse,0,chunk.maxX),boundary(villageTerrainMesh(layout,right),0,right.minX));
 }
 const merged=mergeVillageTerrain(layout,chunks.slice(0,7));assert.equal(merged.triangles,560);assert.ok(merged.indices.every(i=>i<merged.vertices.length/3));
});

test('chunk cache stages additions and rolls back a failed load without evicting the visible set',async()=>{
 const {createChunkCache}=await import('../assets/world-chunks.mjs');
 const chunks=['a','b','c','d'].map(id=>({id})),released=[],loaded=[];let fail=true;
 const cache=createChunkCache(chunks,c=>{if(c.id==='d'&&fail)throw Error('injected load failure');loaded.push(c.id);return c.id;},id=>released.push(id));
 assert.equal(cache.update(['a','b']),true);
 assert.equal(cache.update(['b','c','d']),false);
 assert.deepEqual([...cache.ids()],['a','b']);assert.deepEqual(released,['c']);
 assert.equal(cache.stats().resident,2);assert.equal(cache.stats().loads-cache.stats().releases,2);
 fail=false;assert.equal(cache.update(['b','c','d']),true);
 assert.deepEqual([...cache.ids()],['b','c','d']);assert.deepEqual(released,['c','a']);
 assert.equal(cache.update(['b','c','d']),true);assert.equal(loaded.length,5);
 assert.equal(cache.update(['missing']),false);assert.equal(cache.stats().resident,3);
 cache.dispose();cache.dispose();assert.equal(cache.stats().resident,0);assert.equal(cache.stats().loads,cache.stats().releases);assert.equal(cache.update(['a']),false);
});

test('world render diagnostics traverse only after topology invalidation',async()=>{
 const {createWorldRenderCounter}=await import('../assets/world-render.mjs');
 let traversals=0,nodes=[{}, {isMesh:true}, {isMesh:true,isInstancedMesh:true,count:7}];
 const counter=createWorldRenderCounter({traverse(fn){traversals++;nodes.forEach(fn);}});
 assert.deepEqual(counter.read(),{draws:2,instances:8});
 for(let i=0;i<600;i++)assert.deepEqual(counter.read(),{draws:2,instances:8});
 assert.equal(traversals,1);
 const result=counter.read();result.draws=100;assert.equal(counter.read().draws,2);
 nodes.push({isMesh:true,isInstancedMesh:true,count:3});counter.invalidate();assert.deepEqual(counter.read(),{draws:3,instances:11});assert.equal(traversals,2);
 nodes=[];counter.invalidate();assert.deepEqual(counter.read(),{draws:0,instances:0});assert.equal(traversals,3);
});

test('village CPU terrain cache reuses bounded typed buffers and releases them with its lease',async()=>{
 const {generateWorldLayout}=await import('../assets/world-generation.mjs');
 const {villageChunks,villageTerrainMesh,createVillageTerrainCache}=await import('../assets/world-chunks.mjs');
 const layout=generateWorldLayout('village-01'),chunks=villageChunks(layout),cache=createVillageTerrainCache(layout,chunks);
 assert.equal(cache.stats().entries,0);
 for(const chunk of chunks)for(const detail of ['fine','coarse']){
  const raw=villageTerrainMesh(layout,chunk,detail),cached=cache.read(chunk,detail);
  assert.deepEqual(cached.vertices,new Float32Array(raw.vertices));assert.deepEqual(cached.normals,new Float32Array(raw.normals));assert.deepEqual(cached.indices,new Uint16Array(raw.indices));
  assert.equal(cache.read(chunk,detail),cached);
 }
 assert.equal(cache.stats().entries,32);assert.equal(cache.stats().misses,32);assert.equal(cache.stats().hits,32);
 assert.ok(cache.stats().bytes<100000);assert.equal(cache.read({...chunks[0]},'fine'),null);assert.equal(cache.read(chunks[0],'invalid'),null);
 const merged=cache.merge(chunks.slice(0,7));assert.equal(merged.triangles,560);assert.equal(cache.stats().misses,32);assert.equal(cache.stats().hits,39);
 cache.dispose();cache.dispose();assert.equal(cache.stats().entries,0);assert.equal(cache.stats().bytes,0);assert.equal(cache.read(chunks[0]),null);assert.equal(cache.merge(chunks),null);
});

test('idle chunk pool reuses detached resources and bounds GPU resource lifetime',async()=>{
 const {createIdleChunkPool,createChunkCache}=await import('../assets/world-chunks.mjs');
 const destroyed=[],created=[],pool=createIdleChunkPool(r=>destroyed.push(r),2);
 const cache=createChunkCache(['a','b','c','d'].map(id=>({id})),c=>pool.take(c.id)??(created.push({id:c.id}),created.at(-1)),r=>pool.put(r.id,r));
 assert.equal(cache.update(['a','b']),true);
 assert.equal(cache.update(['b','c']),true);
 assert.equal(cache.update(['a','c']),true);
 assert.equal(created.length,3);assert.equal(pool.stats().hits,1);
 assert.equal(cache.update(['d']),true);
 assert.equal(pool.stats().idle,2);assert.equal(pool.stats().evictions,1);
 assert.equal(destroyed.length,1);
 cache.dispose();pool.dispose();pool.dispose();
 assert.equal(pool.stats().idle,0);assert.equal(destroyed.length,created.length);assert.equal(new Set(destroyed).size,created.length);
 assert.equal(pool.take('a'),null);
 const zero=createIdleChunkPool(r=>destroyed.push(r),0);const extra={id:'x'};zero.put('x',extra);assert.equal(destroyed.at(-1),extra);assert.equal(zero.stats().idle,0);
});

test('world quality degrades quickly, recovers slowly and respects manual override',async()=>{
 const {createWorldQuality}=await import('../assets/world-streaming.mjs');
 const q=createWorldQuality('medium'),feed=(ms,n)=>{for(let i=0;i<n;i++)q.sample(ms);};
 feed(40,25);assert.equal(q.level(),'medium');feed(40,25);assert.equal(q.level(),'low');
 assert.equal(q.pixelRatio(3),.85);feed(16,63*5);assert.equal(q.level(),'low');feed(16,63);assert.equal(q.level(),'medium');
 feed(40,25);q.sample(500);feed(40,25);assert.equal(q.level(),'medium');
 q.setMode('high');feed(40,250);assert.equal(q.level(),'high');assert.equal(q.pixelRatio(2),1.5);
 q.setMode('auto');feed(40,50);assert.equal(q.level(),'medium');assert.equal(q.setMode('bad'),false);
 assert.equal(q.pixelRatio(.5),.5);assert.equal(q.pixelRatio(NaN),1);
});

test('entry graphics quality budgets change presentation without changing simulation timing',async()=>{
 const {createWorldQuality,entryQualityBudget}=await import('../assets/world-streaming.mjs');
 const q=createWorldQuality('medium');
 assert.deepEqual(entryQualityBudget('low'),{shadows:false,coarseShadows:true,rainFraction:.25,splashes:false});
 assert.deepEqual(entryQualityBudget('high'),{shadows:true,coarseShadows:false,rainFraction:1,splashes:true});
 assert.deepEqual(entryQualityBudget('invalid'),entryQualityBudget('medium'));
 for(let i=0;i<50;i++)q.sample(40);
 assert.equal(q.level(),'low');assert.equal(entryQualityBudget(q.level()).shadows,false);
 q.setMode('high');assert.equal(entryQualityBudget(q.level()).rainFraction,1);
});

test('vegetation quality bounds instance counts with nested distance tiers',async()=>{
 const {vergeQualityCount}=await import('../assets/world-streaming.mjs');
 for(const kind of ['grass','flower'])for(const distance of [0,18,19,30,42,48,66,96,97]){
  const low=vergeQualityCount(100,kind,distance,'low'),medium=vergeQualityCount(100,kind,distance,'medium'),high=vergeQualityCount(100,kind,distance,'high');
  assert.ok(low<=medium&&medium<=high&&high<=100);
 }
 assert.equal(vergeQualityCount(100,'grass',0,'low'),35);
 assert.equal(vergeQualityCount(100,'grass',20,'low'),18);
 assert.equal(vergeQualityCount(100,'flower',0,'low'),0);
 assert.equal(vergeQualityCount(100,'grass',97,'high'),0);
 assert.equal(vergeQualityCount(10,'grass',NaN),0);
 assert.equal(vergeQualityCount(-1,'grass',0),0);
});

test('static primitive pool shares exact geometry keys and owns disposal once',async()=>{
 const {createStaticGeometryPool}=await import('../assets/world-streaming.mjs');
 let made=0,disposed=0;const make=(...args)=>({args,id:++made,dispose(){disposed++;}});
 const pool=createStaticGeometryPool({box:make,sphere:make});
 const a=pool.get('box',1,2,3);for(let i=0;i<100;i++)assert.equal(pool.get('box',1,2,3),a);
 assert.notEqual(pool.get('box',1,3,2),a);assert.notEqual(pool.get('sphere',1,2,3),a);
 assert.deepEqual(pool.stats(),{unique:3,hits:100,misses:3,disposed:false});
 assert.throws(()=>pool.get('box',NaN));assert.throws(()=>pool.get('toString',1));
 pool.dispose();pool.dispose();assert.equal(disposed,3);assert.equal(pool.stats().unique,0);assert.throws(()=>pool.get('box',1,2,3));
});

test('world texture budgets and cloned UV variants preserve shared source geometry',async()=>{
 const {worldTextureBudget,createGeometryVariants}=await import('../assets/world-streaming.mjs');
 assert.deepEqual(worldTextureBudget('low'),{scale:.5,anisotropy:1});
 assert.deepEqual(worldTextureBudget('medium'),{scale:.75,anisotropy:2});
 assert.deepEqual(worldTextureBudget('high'),{scale:1,anisotropy:4});
 let copies=0,disposed=0;const source={uv:'original'},other={uv:'other'};
 const variants=createGeometryVariants(g=>({...g,id:++copies,dispose(){disposed++;}}),g=>{g.uv='projected';});
 const copy=variants.get(source);assert.equal(copy.uv,'projected');assert.equal(source.uv,'original');assert.equal(variants.get(source),copy);
 assert.notEqual(variants.get(other),copy);assert.equal(copies,2);
 variants.dispose();variants.dispose();assert.equal(disposed,2);assert.equal(variants.stats().unique,0);assert.throws(()=>variants.get(source));
});

test('entry shader warmup falls back on unsupported, rejection and deadline',async()=>{
 const {warmEntryShaders}=await import('../assets/world-streaming.mjs');
 const never=new Promise(()=>{}),extensions={has:()=>true};
 assert.equal(await warmEntryShaders({},null,null,never),'unsupported');
 assert.equal(await warmEntryShaders({extensions,compileAsync:async()=>{}},null,null,never),'ready');
 assert.equal(await warmEntryShaders({extensions,compileAsync:async()=>{throw Error('compile');}},null,null,never),'failed');
 assert.equal(await warmEntryShaders({extensions,compileAsync:()=>never},null,null,Promise.resolve('timeout')),'timeout');
});

test('world review replacement stages before commit and disposes rejected world',async()=>{
 const {stageWorldReview}=await import('../assets/world-render.mjs');
 let released=0;
 const createWorld=id=>id==='invalid'?null:{layout:{id},dispose(){released++;}};
 assert.throws(()=>stageWorldReview('invalid',createWorld,()=>null),/Invalid map/);
 assert.throws(()=>stageWorldReview('village',createWorld,()=>{throw Error('resident allocation');}),/resident allocation/);
 assert.equal(released,1);
 const cave=stageWorldReview('cave',createWorld,()=>null);assert.equal(cave.residents,null);assert.equal(cave.world.layout.id,'cave');assert.equal(released,1);
 const village=stageWorldReview('village',createWorld,layout=>({id:layout.id}));assert.equal(village.residents.id,'village');assert.equal(released,1);
 cave.world.dispose();village.world.dispose();assert.equal(released,3);
});

test('world context gate pauses rendering and rejects duplicate and terminal transitions',async()=>{
 const {createWorldContextGate}=await import('../assets/world-streaming.mjs');
 const gate=createWorldContextGate();
 assert.equal(gate.canDraw(false),true);assert.equal(gate.canDraw(true),false);
 assert.equal(gate.lose(),true);assert.equal(gate.lose(),false);assert.equal(gate.canDraw(false),false);
 assert.equal(gate.restore(),true);assert.equal(gate.restore(),false);assert.equal(gate.canDraw(false),true);
 assert.equal(gate.lose(),true);gate.dispose();assert.equal(gate.restore(),false);assert.equal(gate.lose(),false);assert.equal(gate.canDraw(false),false);
 assert.deepEqual(gate.stats(),{state:'disposed',losses:2,restores:1});
});

test('context gate supports repeat recovery without allowing terminal restart',async()=>{
 const {createWorldContextGate}=await import('../assets/world-streaming.mjs');
 const gate=createWorldContextGate();
 for(let i=0;i<3;i++){assert.equal(gate.lose(),true);assert.equal(gate.canDraw(false),false);assert.equal(gate.restore(),true);assert.equal(gate.canDraw(false),true);}
 gate.dispose();assert.equal(gate.restore(),false);assert.equal(gate.ready(),false);assert.equal(gate.stats().restores,3);
});

test('checkpoint writer retries failed persistence and deduplicates successful writes',async()=>{
 const {createCheckpointWriter}=await import('../assets/rules.mjs');
 let now=0,attempts=[],fail=true;
 const writer=createCheckpointWriter(value=>{attempts.push(value);if(fail)throw Error('quota');},null,()=>now);
 assert.equal(writer.flush(null),true);assert.equal(attempts.length,0);
 assert.equal(writer.flush('step1'),false);assert.equal(writer.stats().dirty,true);
 now=100;assert.equal(writer.flush('step1'),false);assert.equal(attempts.length,1);
 now=2000;fail=false;assert.equal(writer.flush('step1'),true);
 assert.equal(writer.flush('step1',true),true);assert.equal(attempts.length,2);
 fail=true;assert.equal(writer.flush('step2'),false);
 assert.equal(writer.flush('step3'),false);assert.equal(attempts.length,4);
 fail=false;assert.equal(writer.flush('step3',true),true);
 assert.equal(writer.flush(null),true);assert.equal(attempts.at(-1),null);
 assert.equal(writer.stats().dirty,false);assert.equal(writer.stats().failures,3);assert.equal(writer.stats().writes,3);
});

test('checkpoint backup detects corruption, recovers missing primary and resets both keys',async()=>{
 const {SAVE_KEY,SAVE_BACKUP_KEY,loadCheckpoint,writeCheckpoint,readCheckpointBackup}=await import('../assets/rules.mjs');
 const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
 const step=n=>JSON.stringify({v:1,step:n,offer:null,reward:null,open:false,complete:false});
 storage.setItem(SAVE_KEY,step(1));assert.equal(loadCheckpoint(storage).source,'primary');
 writeCheckpoint(storage,step(2));assert.equal(loadCheckpoint(storage).save.step,2);
 const backup=storage.getItem(SAVE_BACKUP_KEY);assert.equal(readCheckpointBackup(backup).step,2);
 storage.setItem(SAVE_KEY,'broken');assert.equal(loadCheckpoint(storage).source,'backup');
 storage.removeItem(SAVE_KEY);assert.equal(loadCheckpoint(storage).save.step,2);
 const damaged=JSON.parse(backup);damaged.payload=step(3);storage.setItem(SAVE_BACKUP_KEY,JSON.stringify(damaged));
 assert.equal(loadCheckpoint(storage).source,'invalid');
 writeCheckpoint(storage,step(2));writeCheckpoint(storage,null);assert.equal(loadCheckpoint(storage).source,'empty');
 assert.equal(map.size,0);
 writeCheckpoint(storage,step(1));const broken={...storage,setItem(k,v){if(k===SAVE_KEY)throw Error('quota');storage.setItem(k,v);}};
 assert.throws(()=>writeCheckpoint(broken,step(2)));assert.equal(loadCheckpoint(storage).save.step,1);
});

test('redundant character, quickbar and world saves recover through actual schema validators',async()=>{
 const r=await import('../assets/rules.mjs');
 const map=new Map(),s={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
 const c=r.createEntryCharacter(),q=r.createEntryQuickbar();
 q.assign(0,'herbs');
 const actors=[{id:'a',role:'guard',x:6,z:24},{id:'b',role:'resident',x:8,z:30}],g=r.createEntryKnowledgeGraph(actors),ledger=r.createEntryQuestEngine(g);
 g.remember('a',{kind:'dialogue',subject:'player:local',minute:480});
 const cases=[[r.ENTRY_CHARACTER_SAVE_KEY,JSON.stringify(c.snapshot()),4096,raw=>r.createEntryCharacter().restore(raw)],[r.ENTRY_QUICK_SAVE_KEY,JSON.stringify(q.snapshot()),512,raw=>r.createEntryQuickbar().restore(raw)],[r.ENTRY_WORLD_SAVE_KEY,r.encodeEntryWorld(g,ledger,483),512000,raw=>{const graph=r.createEntryKnowledgeGraph(actors);return r.restoreEntryWorld(raw,actors,graph,r.createEntryQuestEngine(graph));}]];
 for(const [key,raw,limit,restore] of cases){
  s.setItem(key,raw);assert.equal(r.loadRedundantSave(s,key,restore,limit).source,'primary');
  r.writeRedundantSave(s,key,raw,limit);s.setItem(key,'broken');
  const recovered=r.loadRedundantSave(s,key,restore,limit);assert.equal(recovered.source,'backup');assert.equal(recovered.raw,raw);
  const b=JSON.parse(s.getItem(key+'.backup'));b.payload+=' ';s.setItem(key+'.backup',JSON.stringify(b));assert.equal(r.loadRedundantSave(s,key,restore,limit).source,'invalid');
 }
});

test('village save sessions isolate 30 villages and recover validated backups',async()=>{
 const {generateWorldLayout}=await import('../assets/world-generation.mjs');
 const {createVillageResidents}=await import('../assets/world-residents.mjs');
 const {createVillageSaveSession,VILLAGE_KNOWLEDGE_PREFIX}=await import('../assets/world-knowledge.mjs');
 const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
 for(let i=1;i<=30;i++){
  const id='village-'+String(i).padStart(2,'0'),layout=generateWorldLayout(id),resident=createVillageResidents(layout);
  const session=createVillageSaveSession(storage,id,resident),first=resident.snapshot()[0];
  resident.talk(first,first.id,'greet');assert.equal(session.flush(),true);assert.equal(session.stats().writes,1);
  assert.equal(session.flush(true),true);assert.equal(session.stats().writes,1);
  const key=VILLAGE_KNOWLEDGE_PREFIX+id;storage.setItem(key,'broken');
  const fresh=createVillageResidents(layout),recovered=createVillageSaveSession(storage,id,fresh);
  assert.equal(recovered.stats().source,'backup');assert.equal(fresh.saveData().knowledge.length,1);assert.equal(recovered.flush(true),true);
 }
 assert.equal(map.size,60);
 const id='village-01',resident=createVillageResidents(generateWorldLayout(id)),blocked={...storage,setItem(){throw Error('quota');}},session=createVillageSaveSession(blocked,id,resident);
 resident.step(.1);const first=resident.snapshot()[1];resident.talk(first,first.id,'greet');assert.equal(session.flush(),false);assert.equal(session.stats().dirty,true);assert.equal(map.size,60);
});

test('village v2 saves preserve actor poses across all generated villages and migrate v1',async()=>{
 const {generateWorldLayout}=await import('../assets/world-generation.mjs');
 const {createVillageResidents}=await import('../assets/world-residents.mjs');
 for(let i=1;i<=30;i++){
  const layout=generateWorldLayout('village-'+String(i).padStart(2,'0')),sim=createVillageResidents(layout),initial=sim.snapshot();
  sim.talk(initial[0],initial[0].id,'greet');for(let j=0;j<80;j++)sim.step(.1);
  const data=sim.saveData(),raw=JSON.stringify(data),fresh=createVillageResidents(layout);
  assert.equal(fresh.restoreData(raw),true);assert.equal(JSON.stringify(fresh.saveData()),raw);
  const bad=JSON.parse(raw);bad.poses[0].x=1e6;assert.equal(fresh.restoreData(JSON.stringify(bad)),false);assert.equal(JSON.stringify(fresh.saveData()),raw);
  const dup=JSON.parse(raw);dup.poses[1]=dup.poses[0];assert.equal(fresh.restoreData(JSON.stringify(dup)),false);
  const legacy={...data,version:1};delete legacy.poses;
  assert.equal(fresh.restoreData(JSON.stringify(legacy)),true);assert.equal(fresh.saveData().knowledge.length,1);
  assert.ok(fresh.saveData().poses.every((p,j)=>p.x===initial[j].x&&p.z===initial[j].z));
 }
});

test('village offline clock catches up bounded time without teleporting or replaying events',async()=>{
 const {generateWorldLayout}=await import('../assets/world-generation.mjs');
 const {createVillageResidents,villageSchedule}=await import('../assets/world-residents.mjs');
 const {createVillageSaveSession,villageOfflineMinutes}=await import('../assets/world-knowledge.mjs');
 assert.equal(villageOfflineMinutes(null,10000),0);assert.equal(villageOfflineMinutes(20000,10000),0);
 assert.equal(villageOfflineMinutes(1000,86401000),1440);
 for(let i=1;i<=30;i++){
  const id='village-'+String(i).padStart(2,'0'),layout=generateWorldLayout(id),m=new Map(),storage={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};
  let now=1000000;const sim=createVillageResidents(layout),session=createVillageSaveSession(storage,id,sim,()=>now),first=sim.snapshot()[0];
  sim.talk(first,first.id,'greet');assert.equal(session.flush(),true);
  const before=sim.saveData();now+=60000;const fresh=createVillageResidents(layout),restored=createVillageSaveSession(storage,id,fresh,()=>now),after=fresh.saveData();
  assert.equal(restored.stats().offlineMinutes,180);assert.equal(after.minute,before.minute+180);assert.deepEqual(after.knowledge,before.knowledge);
  assert.ok(after.poses.every((p,j)=>p.x===before.poses[j].x&&p.z===before.poses[j].z&&p.yaw===before.poses[j].yaw&&p.activity===villageSchedule(after.minute,j)));
  assert.equal(restored.flush(true),true);
  const again=createVillageResidents(layout),againSession=createVillageSaveSession(storage,id,again,()=>now);
  assert.equal(againSession.stats().offlineMinutes,0);assert.equal(again.saveData().minute,after.minute);
 }
});

test('village economy conserves four goods across all villages and bounds offline advance',async()=>{
 const {createVillageEconomy,VILLAGE_GOODS}=await import('../assets/world-map.mjs');
 const {createVillageEconomySession,VILLAGE_ECONOMY_SAVE_KEY}=await import('../assets/world-knowledge.mjs');
 const e=createVillageEconomy();
 for(let i=0;i<100;i++){assert.equal(e.advance(24),24);const s=e.stats();for(const g of VILLAGE_GOODS)assert.equal(s.total[g],1800+s.produced[g]-s.consumed[g]);assert.ok(e.snapshot().stocks.every(row=>VILLAGE_GOODS.every(g=>row[g]>=0&&row[g]<=240)));}
 const raw=JSON.stringify(e.snapshot()),fresh=createVillageEconomy();assert.equal(fresh.restore(raw),true);assert.equal(JSON.stringify(fresh.snapshot()),raw);
 const bad=JSON.parse(raw);bad.stocks[0].food++;assert.equal(fresh.restore(JSON.stringify(bad)),false);assert.equal(JSON.stringify(fresh.snapshot()),raw);
 const mem=new Map(),storage={getItem:key=>mem.get(key)??null,setItem:(key,v)=>mem.set(key,v)};let now=1000000;
 let session=createVillageEconomySession(storage,()=>now);assert.equal(session.update(),true);now+=20000;assert.equal(session.update(),true);assert.equal(session.stats().hour,1);
 session=createVillageEconomySession(storage,()=>now);assert.equal(session.update(),true);assert.equal(session.stats().hour,1);now+=86400000;assert.equal(session.update(),true);assert.equal(session.stats().hour,25);
 mem.set(VILLAGE_ECONOMY_SAVE_KEY,'broken');session=createVillageEconomySession(storage,()=>now);assert.equal(session.stats().source,'backup');assert.equal(session.stats().hour,25);
});

test('village markets conserve coins and goods, price scarcity and migrate old saves',async()=>{
 const {createVillageEconomy,VILLAGE_GOODS,villageMarketPrice}=await import('../assets/world-map.mjs');
 const e=createVillageEconomy();
 for(const g of VILLAGE_GOODS){assert.ok(villageMarketPrice(g,0)>villageMarketPrice(g,60));assert.ok(villageMarketPrice(g,60)>villageMarketPrice(g,240));}
 for(let i=0;i<100;i++){assert.equal(e.advance(24),24);const s=e.stats();for(const g of VILLAGE_GOODS)assert.equal(s.total[g],1800+s.produced[g]-s.consumed[g]);assert.equal(s.money,36000);assert.ok(e.snapshot().coins.every(r=>r.balance>=0));}
 const raw=JSON.stringify(e.snapshot()),fresh=createVillageEconomy();assert.equal(fresh.restore(raw),true);assert.equal(JSON.stringify(fresh.snapshot()),raw);
 const bad=JSON.parse(raw);bad.coins[0].balance++;assert.equal(fresh.restore(JSON.stringify(bad)),false);assert.equal(JSON.stringify(fresh.snapshot()),raw);
 const old=createVillageEconomy().snapshot();old.version=1;delete old.player;delete old.pending;delete old.coins;delete old.tradeValue;delete old.tradeCount;assert.equal(fresh.restore(JSON.stringify(old)),true);assert.equal(fresh.stats().money,36000);assert.equal(fresh.stats().tradeValue,0);
 assert.ok(e.stats().tradeCount>0);assert.ok(e.stats().transferred.medicine>0);
});

test('village shipments reserve stock and escrow and settle once after reload',async()=>{
 const {createVillageEconomy,VILLAGE_GOODS}=await import('../assets/world-map.mjs');
 const e=createVillageEconomy();e.advance(1);assert.ok(e.shipments().length>0);assert.equal(e.stats().tradeCount,0);
 const raw=JSON.stringify(e.snapshot()),fresh=createVillageEconomy();assert.equal(fresh.restore(raw),true);
 e.advance(1);fresh.advance(1);assert.deepEqual(e.snapshot(),fresh.snapshot());
 const bad=JSON.parse(raw);bad.pending.push(bad.pending[0]);assert.equal(fresh.restore(JSON.stringify(bad)),false);
 for(let i=0;i<100;i++){e.advance(24);const s=e.stats();assert.equal(s.money,36000);assert.ok(s.shipments<=116);for(const g of VILLAGE_GOODS)assert.equal(s.total[g],1800+s.produced[g]-s.consumed[g]);}
});

test('shipment previews remain on local roads, bounded and absent from caves',async()=>{
 const {generateWorldLayout}=await import('../assets/world-generation.mjs');
 const {createVillageEconomy}=await import('../assets/world-map.mjs');
 const {villageCargoPoses}=await import('../assets/world-render.mjs');
 const {worldWalkable}=await import('../assets/world-navigation.mjs');
 const economy=createVillageEconomy(),layouts=Array.from({length:30},(_,i)=>generateWorldLayout('village-'+String(i+1).padStart(2,'0')));
 let count=0;
 for(let i=0;i<24;i++){economy.advance(1);const orders=economy.shipments(),hour=economy.stats().hour;for(const layout of layouts)for(const offset of [0,.25,.5,.75,.999]){const poses=villageCargoPoses(layout,orders,hour+offset);assert.ok(poses.length<=8);count+=poses.length;for(const p of poses)assert.ok(worldWalkable(layout,p.x,p.z,1)&&Math.abs(p.z)<=39);}}
 assert.ok(count>0);assert.deepEqual(villageCargoPoses(generateWorldLayout('cave-01'),economy.shipments(),economy.stats().hour),[]);
});

test('merchant identities and bounded ledgers persist without duplicating trade totals',async()=>{
 const {createVillageEconomy,villageMerchantProfiles,villageMerchantDialogue,VILLAGE_GOODS}=await import('../assets/world-map.mjs');
 const e=createVillageEconomy(),profiles=villageMerchantProfiles();assert.equal(new Set(profiles.map(p=>p.id)).size,116);
 for(let i=0;i<100;i++){e.advance(24);const s=e.stats(),h=profiles.map(p=>e.merchantContext(p.id).history);assert.equal(h.reduce((n,v)=>n+v.deliveries,0),s.tradeCount);assert.equal(h.reduce((n,v)=>n+v.value,0),s.tradeValue);assert.equal(s.money,36000);for(const g of VILLAGE_GOODS)assert.equal(s.total[g],1800+s.produced[g]-s.consumed[g]);}
 const raw=JSON.stringify(e.snapshot()),fresh=createVillageEconomy();assert.equal(fresh.restore(raw),true);assert.equal(JSON.stringify(fresh.snapshot()),raw);
 const bad=JSON.parse(raw);bad.merchants[0].units=1e9;assert.equal(fresh.restore(JSON.stringify(bad)),false);assert.equal(JSON.stringify(fresh.snapshot()),raw);
 const old=JSON.parse(raw);old.version=3;old.coins[0].balance+=old.player.wallet;delete old.player;delete old.merchants;assert.equal(fresh.restore(JSON.stringify(old)),true);assert.equal(fresh.stats().activeMerchants,0);assert.equal(fresh.stats().tradeCount,e.stats().tradeCount);
 const p=profiles.find(p=>e.merchantContext(p.id).history.deliveries>0);assert.match(villageMerchantDialogue(e.merchantContext(p.id),'history','vi').line,/xu/);
});

test('village player purchases conserve money and goods and reject stale quotes',async()=>{
 const {createVillageEconomy,VILLAGE_GOODS}=await import('../assets/world-map.mjs');
 const e=createVillageEconomy();e.advance(1);const o=e.shipments()[0],id='merchant:'+o.road+':'+o.good;
 let q=e.playerQuote(o.seller,id);assert.equal(e.tradePlayer(o.seller,id,'buy',1,q.buy,q.depart).ok,true);
 q=e.playerQuote(o.seller,id);assert.equal(q.owned,1);assert.equal(e.tradePlayer(o.seller,id,'sell',1,q.sell,q.depart).ok,true);
 assert.equal(e.tradePlayer(o.seller,id,'sell',1,q.sell,q.depart).ok,false);
 assert.equal(e.stats().money,36000);for(const g of VILLAGE_GOODS)assert.equal(e.stats().total[g],1800+e.stats().produced[g]-e.stats().consumed[g]);
 const raw=JSON.stringify(e.snapshot()),fresh=createVillageEconomy();assert.equal(fresh.restore(raw),true);assert.equal(JSON.stringify(fresh.snapshot()),raw);
});

test('cross-map profile reads existing saves without transferring assets',async()=>{
 const r=await import('../assets/rules.mjs'),k=await import('../assets/world-knowledge.mjs');
 const m=new Map(),storage={getItem:key=>m.get(key)??null,setItem:(key,v)=>m.set(key,v),removeItem:key=>m.delete(key)};
 r.writeCheckpoint(storage,JSON.stringify({v:1,step:3,offer:null,reward:null,open:false,complete:false}));
 r.writeRedundantSave(storage,r.ENTRY_CHARACTER_SAVE_KEY,JSON.stringify(r.createEntryCharacter().snapshot()),4096);
 const session=k.createVillageEconomySession(storage,()=>1000000);assert.equal(session.update(),true);
 const before=JSON.stringify([...m]),entry=r.readEntryAdventureProfile(storage),village=k.readVillageAdventureProfile(storage);
 assert.equal(entry.checkpoint.step,3);assert.equal(entry.character.level,1);assert.equal(village.player.wallet,100);
 assert.match(k.adventureProfileText(entry,village,'vi'),/Hai ví độc lập/);assert.equal(JSON.stringify([...m]),before);
});

test('isolated cross-region transfer journal rejects replay and preserves assets on write failures',async()=>{
 const {createCrossTransferReview,CROSS_TRANSFER_KEY}=await import('../assets/rules.mjs');
 const m=new Map();let mode='ok';const storage={getItem:k=>m.get(k)??null,setItem:(k,v)=>{if(mode==='before')throw Error('quota');m.set(k,v);if(mode==='after')throw Error('ambiguous');}};
 let ledger=createCrossTransferReview(storage);
 const seed={entry:{coins:100,food:10,wood:4,medicine:1},village:{coins:30,food:2,wood:0,medicine:0}};
 assert.equal(ledger.initialize(seed).ok,true);assert.equal(ledger.initialize(seed).ok,false);
 const p=ledger.prepare('entry','village','coins',20);mode='before';assert.equal(ledger.commit(p).reason,'not-committed');assert.equal(ledger.read().state.accounts.entry.coins,100);
 mode='after';assert.equal(ledger.commit(p).ok,true);mode='ok';ledger=createCrossTransferReview(storage);
 assert.equal(ledger.commit(p).reason,'already-committed');assert.equal(ledger.commit({...p,amount:21}).ok,false);
 for(let i=0;i<100;i++){const from=i%2?'entry':'village',to=from==='entry'?'village':'entry';assert.equal(ledger.commit(ledger.prepare(from,to,'coins',1)).ok,true);const s=ledger.read().state;assert.equal(s.accounts.entry.coins+s.accounts.village.coins,130);assert.ok(s.receipts.length<=32);}
 assert.equal(ledger.commit(p).ok,false);
 const raw=JSON.parse(m.get(CROSS_TRANSFER_KEY));raw.accounts.entry.coins++;m.set(CROSS_TRANSFER_KEY,JSON.stringify(raw));assert.equal(ledger.read().status,'invalid');assert.equal(ledger.initialize(seed).ok,false);
});

test('native regional clearing validates both actual economy snapshots and retries safely',async()=>{
 const r=await import('../assets/rules.mjs'),m=await import('../assets/world-map.mjs'),k=await import('../assets/world-knowledge.mjs');
 const actors=[{id:'a',role:'guard',x:6,z:24},{id:'b',role:'resident',x:8,z:30}],entry=r.createEntryEconomy(actors,r.createEntryKnowledgeGraph(actors)),village=m.createVillageEconomy();
 const e=entry.snapshot(),v=village.snapshot(),district=Object.keys(e.districts).sort()[0];e.districts[district].food-=3;e.player.inventory.food=3;
 let fail=false;const mem=new Map(),storage={getItem:key=>mem.get(key)??null,setItem:(key,val)=>{if(fail)throw Error('quota');mem.set(key,val);}};
 let review=k.createNativeRegionalClearingReview(storage,actors);assert.equal(review.initialize(e,v,r.ENTRY_START_MINUTE).ok,true);
 const p=review.prepare('entry','village','coins',10);fail=true;assert.equal(review.commit(p).reason,'not-committed');fail=false;assert.equal(review.commit(p).ok,true);
 review=k.createNativeRegionalClearingReview(storage,actors);assert.equal(review.commit(p).reason,'already-committed');
 assert.equal(review.commit(review.prepare('entry','village','food',2)).ok,true);
 const s=review.read().state;assert.equal(s.entry.player.coins,50);assert.equal(s.village.player.wallet,110);assert.equal(s.entry.player.inventory.food,1);assert.equal(s.village.player.inventory.food,2);
 assert.equal(entry.restore(s.entry,s.minute),true);assert.equal(village.restore(JSON.stringify(s.village)),true);
 assert.equal(entry.stats().money.total,entry.stats().money.initial);assert.equal(village.stats().money,36000);
});

test('village economy writer lock prevents a competing review session from mutating saves',async()=>{
 const {acquireVillageEconomyWriter,createVillageEconomySession}=await import('../assets/world-knowledge.mjs');
 let held=false,queue;const locks={request(name,opts,fn){if(held)return Promise.resolve(fn(null));held=true;queue=Promise.resolve(fn({name})).finally(()=>{held=false});return queue;}};
 const a=await acquireVillageEconomyWriter(locks),b=await acquireVillageEconomyWriter(locks);assert.equal(a.canWrite(),true);assert.equal(b.canWrite(),false);
 const m=new Map(),storage={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};let now=1000000;
 const writer=createVillageEconomySession(storage,()=>now,a.canWrite);assert.equal(writer.update(),true);
 const reader=createVillageEconomySession(storage,()=>now,b.canWrite),before=JSON.stringify([...m]);now+=20000;
 assert.equal(reader.update(),false);assert.equal(reader.stats().hour,0);assert.equal(reader.trade('village-01','bad','buy',1,1,1,()=>true).reason,'read-only');assert.equal(JSON.stringify([...m]),before);
 assert.equal(writer.update(),true);assert.equal(writer.stats().hour,1);a.release();await queue;assert.equal(writer.update(),false);
 const c=await acquireVillageEconomyWriter(locks);assert.equal(c.canWrite(),true);assert.equal(createVillageEconomySession(storage,()=>now,c.canWrite).stats().hour,1);c.release();await queue;
});

test('shared adventure lock guards Entry and resident persistence and hands off safely',async()=>{
 const {acquireAdventureWriter,guardedAdventureStorage,createVillageSaveSession}=await import('../assets/world-knowledge.mjs');
 let held=false,queue;const locks={request(name,opts,fn){if(held)return Promise.resolve(fn(null));held=true;queue=Promise.resolve(fn({name})).finally(()=>{held=false});return queue;}};
 const a=await acquireAdventureWriter(locks),b=await acquireAdventureWriter(locks),m=new Map(),storage={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};
 const sa=guardedAdventureStorage(storage,a.canWrite),sb=guardedAdventureStorage(storage,b.canWrite);sa.setItem('x','1');assert.equal(sb.getItem('x'),'1');assert.throws(()=>sb.setItem('x','2'));assert.throws(()=>sb.removeItem('x'));
 let value=1;const residents={saveData:()=>({value}),restoreData:()=>false},s=createVillageSaveSession(storage,'village-01',residents,()=>1000000,b.canWrite);
 value=2;assert.equal(s.flush(),false);assert.equal(s.stats().status,'read-only');assert.equal(m.size,1);
 a.release();await queue;assert.throws(()=>sa.setItem('x','3'));const c=await acquireAdventureWriter(locks);assert.equal(c.canWrite(),true);c.release();await queue;
});

test('unified adventure world storage migrates legacy records without partial writes or stale fallback',async()=>{
 const r=await import('../assets/rules.mjs'),k=await import('../assets/world-knowledge.mjs');
 const m=new Map();let fail=false,write=true;const storage={getItem:key=>m.get(key)??null,setItem:(key,v)=>{if(fail)throw Error('quota');m.set(key,v);}};
 r.writeRedundantSave(storage,r.ENTRY_WORLD_SAVE_KEY,'{"legacy":1}',512000);
 const u=k.createAdventureWorldStorage(storage,()=>write);assert.equal(u.stats().status,'legacy');
 r.writeRedundantSave(u,k.VILLAGE_ECONOMY_SAVE_KEY,'{"village":1}',65536);assert.equal(u.stats().revision,1);assert.equal(u.getItem(r.ENTRY_WORLD_SAVE_KEY),'{"legacy":1}');
 const before=m.get(k.ADVENTURE_WORLD_STORE_KEY);fail=true;assert.throws(()=>r.writeRedundantSave(u,r.ENTRY_WORLD_SAVE_KEY,'{"new":2}',512000));assert.equal(m.get(k.ADVENTURE_WORLD_STORE_KEY),before);
 fail=false;r.writeRedundantSave(u,r.ENTRY_WORLD_SAVE_KEY,'{"new":2}',512000);assert.equal(u.getItem(k.VILLAGE_ECONOMY_SAVE_KEY),'{"village":1}');assert.equal(storage.getItem(r.ENTRY_WORLD_SAVE_KEY),'{"legacy":1}');
 write=false;assert.throws(()=>r.writeRedundantSave(u,r.ENTRY_WORLD_SAVE_KEY,'{"new":3}',512000));write=true;
 m.set(k.ADVENTURE_WORLD_STORE_KEY,'broken');assert.equal(r.loadRedundantSave(u,r.ENTRY_WORLD_SAVE_KEY,JSON.parse,512000).source,'unavailable');assert.throws(()=>u.migrate());
});

test('canonical regional transfer updates native world and village saves together',async()=>{
 const r=await import('../assets/rules.mjs'),k=await import('../assets/world-knowledge.mjs');
 const actors=[{id:'a',role:'guard',x:6,z:24},{id:'b',role:'resident',x:8,z:30}],graph=r.createEntryKnowledgeGraph(actors),quests=r.createEntryQuestEngine(graph),entry=r.createEntryEconomy(actors,graph),m=new Map();
 const storage={getItem:key=>m.get(key)??null,setItem:(key,value)=>m.set(key,value)},u=k.createAdventureWorldStorage(storage,()=>true);
 r.writeRedundantSave(u,r.ENTRY_WORLD_SAVE_KEY,r.encodeEntryWorld(graph,quests,r.ENTRY_START_MINUTE,entry),512000);
 assert.equal(k.createVillageEconomySession(u,()=>1000000).update(),true);const rev=u.stats().revision;
 const result=u.transfer(actors,'entry','village','coins',10,rev);assert.equal(result.ok,true);assert.equal(result.entry.player.coins,50);assert.equal(k.readVillageAdventureProfile(u).player.wallet,110);
 assert.equal(u.transfer(actors,'entry','village','coins',10,rev).ok,false);assert.equal(u.transfer(actors,'entry','village','food',1,u.stats().revision).ok,false);
 assert.equal(r.restoreEntryWorld(u.getItem(r.ENTRY_WORLD_SAVE_KEY),actors,graph,quests,entry),r.ENTRY_START_MINUTE);assert.equal(entry.playerState().coins,50);
});

test('village session regional clearing round trips all supported assets and retains bounded history',async()=>{
 const r=await import('../assets/rules.mjs'),k=await import('../assets/world-knowledge.mjs');
 const actors=[{id:'a',role:'guard',x:6,z:24},{id:'b',role:'resident',x:8,z:30}],graph=r.createEntryKnowledgeGraph(actors),quests=r.createEntryQuestEngine(graph),entry=r.createEntryEconomy(actors,graph);
 const e=JSON.parse(r.encodeEntryWorld(graph,quests,r.ENTRY_START_MINUTE,entry));e.clearingRoster=k.captureEntryClearingRoster(actors);const d=Object.keys(e.economy.districts)[0];for(const g of ['food','wood','medicine']){e.economy.districts[d][g]-=2;e.economy.player.inventory[g]=2;}
 const m=new Map(),u=k.createAdventureWorldStorage({getItem:key=>m.get(key)??null,setItem:(key,v)=>m.set(key,v)},()=>true);r.writeRedundantSave(u,r.ENTRY_WORLD_SAVE_KEY,JSON.stringify(e),512000);
 const session=k.createVillageEconomySession(u,()=>1000000);assert.equal(session.update(),true);
 for(const g of ['coins','food','wood','medicine']){assert.equal(session.transferRegional('entry','village',g,1).ok,true);assert.equal(session.transferRegional('village','entry',g,1).ok,true);}
 assert.equal(session.player().wallet,100);assert.ok(Object.values(session.player().inventory).every(n=>n===0));assert.equal(u.history().length,8);
});

test('preview portal travel connects all 59 local links with walkable arrivals',async()=>{
 const {WORLD_MAPS}=await import('../assets/world-map.mjs'),{generateWorldLayout}=await import('../assets/world-generation.mjs'),{previewPortalNearby,previewPortalArrival,worldWalkable,worldFindPath}=await import('../assets/world-navigation.mjs');
 let count=0;for(const node of WORLD_MAPS.filter(m=>m.kind!=='entry')){const l=generateWorldLayout(node.id);for(const p of l.portals){if(!p.previewTravel)continue;const a=l.kind==='cave'?{x:0,z:5}:{x:p.x-Math.sign(p.x)*3,z:p.z-Math.sign(p.z)*3};assert.equal(previewPortalNearby(l,a)?.id,p.id);const t=generateWorldLayout(p.to),arrival=previewPortalArrival(l,a,t);assert.ok(arrival&&worldWalkable(t,arrival.x,arrival.z));assert.ok(worldFindPath(l,l.spawn,a));count++;}}
 assert.equal(count,118);
});

test('White Gate preview access requires a valid completed checkpoint and reciprocal arrival',async()=>{
 const r=await import('../assets/rules.mjs'),g=await import('../assets/world-generation.mjs'),n=await import('../assets/world-navigation.mjs');
 const m=new Map(),storage={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)},s={v:1,step:8,offer:'ignore',reward:null,open:true,complete:false};
 assert.equal(r.entryTravelUnlocked(storage),false);r.writeCheckpoint(storage,JSON.stringify(s));assert.equal(r.entryTravelUnlocked(storage),false);
 r.writeCheckpoint(storage,JSON.stringify({...s,complete:true}));assert.equal(r.entryTravelUnlocked(storage),true);
 const l=g.generateWorldLayout('village-01',{entryComplete:true}),a=n.entryPreviewArrival(l,true);assert.ok(a&&n.worldWalkable(l,a.x,a.z));assert.equal(n.previewPortalNearby(l,{x:0,z:-41})?.to,'entry');
 assert.equal(n.previewPortalNearby(g.generateWorldLayout('village-01'),{x:0,z:-41}),null);
});

test('cave encounters persist one-time trophies across all generated caves',async()=>{
 const {WORLD_MAPS}=await import('../assets/world-map.mjs'),{generateWorldLayout}=await import('../assets/world-generation.mjs'),{createCaveEncounter,worldWalkable}=await import('../assets/world-navigation.mjs');
 const m=new Map(),storage={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};
 for(const node of WORLD_MAPS.filter(x=>x.kind==='cave')){
  const l=generateWorldLayout(node.id),c=createCaveEncounter(l,storage,()=>true);
  for(const p of l.rooms.slice(1)){assert.ok(worldWalkable(l,p.x,p.z));const max=c.stats().enemies.find(e=>e.id===p.id).maxHP;for(let i=0;i<max/25;i++){assert.equal(c.strike(p),true);for(let j=0;j<6;j++)c.step(.1,l.spawn);}assert.equal(c.collect(p),true);assert.equal(c.collect(p),false);}
  const reload=createCaveEncounter(l,storage,()=>true);assert.equal(reload.stats().defeated,4);assert.equal(reload.stats().trophies,4);
 }
});

test('cave enemies chase, telegraph and return to walkable home positions in every cave',async()=>{
 const {WORLD_MAPS}=await import('../assets/world-map.mjs'),{generateWorldLayout}=await import('../assets/world-generation.mjs'),{createCaveEncounter,worldWalkable}=await import('../assets/world-navigation.mjs');
 for(const node of WORLD_MAPS.filter(x=>x.kind==='cave')){
  const l=generateWorldLayout(node.id);
  for(const r of l.rooms.slice(1)){
   const c=createCaveEncounter(l,{getItem:()=>null}),p={x:r.x+5,z:r.z};let chase=false,warn=false,returned=false;
   for(let j=0;j<40;j++){c.step(.1,p);const e=c.stats().enemies.find(e=>e.id===r.id);assert.ok(worldWalkable(l,e.x,e.z));chase||=e.phase==='chase';warn||=e.phase==='warn';}
   assert.ok(chase&&warn);
   for(let j=0;j<100;j++){c.step(.1,l.spawn);const e=c.stats().enemies.find(e=>e.id===r.id);assert.ok(worldWalkable(l,e.x,e.z));returned||=e.phase==='return';}
   assert.ok(returned);const e=c.stats().enemies.find(e=>e.id===r.id);assert.ok(Math.hypot(e.x-r.x,e.z-r.z)<=2);
  }
 }
});

test('cave career derives bounded XP and trophies without duplicate character credits',async()=>{
 const r=await import('../assets/rules.mjs'),n=await import('../assets/world-navigation.mjs'),g=await import('../assets/world-generation.mjs');
 const m=new Map(),storage={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};
 for(let i=1;i<=30;i++){const id='cave-'+String(i).padStart(2,'0'),l=g.generateWorldLayout(id),ids=l.rooms.slice(1).map(r=>r.id);m.set(n.CAVE_PROGRESS_PREFIX+id,JSON.stringify({version:1,seed:l.seed,defeated:ids,collected:ids}));}
 const career=n.readCaveCareer(storage,g.generateWorldLayout);assert.equal(career.xp,900);assert.equal(career.trophies,120);
 const c=r.createEntryCharacter(career);assert.equal(c.stats().level,19);assert.equal(c.stats().skillPoints,0);assert.equal(c.restore(JSON.stringify(c.snapshot())),true);assert.equal(c.stats().xp,900);
 assert.ok(r.entryInventoryView(c.stats(),null,'materials').rows.some(x=>x.id==='cave-trophy'&&x.quantity===120));
});
