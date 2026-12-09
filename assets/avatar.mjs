import {resolveCombatParams} from './rules.mjs';
import {createResidentClothGPU,createArmorBroadphaseGPU,packArmorSpheres,broadphaseReference,compareBroadphase,armorContactTableReference,compareContacts,packArmorMotion,armorImpulseReference,compareGPUResult} from './physics-webgpu.mjs';
// Anatomy QA: continuous limb sleeves sampled from the animated bone chain.
// This is a geometric blockout, not a replacement skinned production mesh.
const vsub=(a,b)=>a.map((x,i)=>x-b[i]),vadd=(a,b)=>a.map((x,i)=>x+b[i]);
const vmul=(a,s)=>a.map(x=>x*s),vlen=a=>Math.hypot(...a);
const unit=a=>{const l=vlen(a);return l>1e-8?vmul(a,1/l):null;};
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const lerp=(a,b,f)=>vadd(vmul(a,1-f),vmul(b,f));
// Approximate muscle bulge and length compensation, bounded to avoid extreme
// inflation. This is a procedural QA surface, not a biomechanical solver.
// Actual blade-edge vertex endpoints in a common coordinate space.
// Selecting only the edge excludes guard, handle, pommel and rune ornaments.
export function bladeEdgeEndpoints(vertices,grip){
 if(!Array.isArray(grip)||grip.length!==3||!grip.every(Number.isFinite))return null;
 const points=vertices.filter(p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite));
 if(points.length<2)return null;
 const distance=p=>vlen(vsub(p,grip));
 let far=points[0];for(const p of points)if(distance(p)>distance(far))far=p;
 const axis=unit(vsub(far,grip));if(!axis)return null;
 const project=p=>vsub(p,grip).reduce((s,v,i)=>s+v*axis[i],0);
 let low=Infinity,high=-Infinity;for(const p of points){const u=project(p);low=Math.min(low,u);high=Math.max(high,u);}
 const span=high-low;if(span<.01)return null;
 const mean=ps=>vmul(ps.reduce((s,p)=>vadd(s,p),[0,0,0]),1/ps.length);
 return {base:mean(points.filter(p=>project(p)<=low+span*.06)),tip:mean(points.filter(p=>project(p)>=high-span*.06))};
}
// Corrective morph mask is derived from existing normalized skin weights.
// A single-bone vertex receives no bulge; the strongest effect is at a
// shared upper/lower joint influence. Original weights are never modified.
export function jointBlendMask(indices,weights,upper,lower){
 let a=0,b=0;
 for(let i=0;i<indices.length;i++){
  const w=Number.isFinite(weights[i])?Math.max(0,Math.min(1,weights[i])):0;
  if(indices[i]===upper)a+=w;if(indices[i]===lower)b+=w;
 }
 return Math.max(0,Math.min(1,4*a*b));
}
export function jointFlexWeight(a,b,c){
 const u=unit(vsub(b,a)),v=unit(vsub(c,b));
 if(!u||!v)return 0;
 const dot=Math.max(-1,Math.min(1,u.reduce((s,x,i)=>s+x*v[i],0)));
 return (1-dot)*.5;
}
// GLTFLoader sanitizes node names for animation track paths. Accept both
// the authored dotted names and the sanitized runtime names, but only bones.
export function findRigBone(model,name){
 const aliases=[name,name.replace(/\.([LR])$/,'$1'),name.replace(/(?<!\.)([LR])$/,'.$1')];
 for(const alias of new Set(aliases)){
  const node=model.getObjectByName(alias);
  if(node?.isBone)return node;
 }
 return null;
}
function makeJointCorrection(T,model,root,scale){
 const bindings=[],stats={meshes:0,targets:0,affectedVertices:0,frames:0,maxWeight:0,maxDisplacement:0};
 const pairs=[];
 for(const side of ['L','R'])for(const type of ['Arm','Leg']){
  const bones=[`Upper${type}.${side}`,`Lower${type}.${side}`,`${type==='Arm'?'Palm':'Foot'}.${side}`].map(n=>findRigBone(model,n));
  if(bones.every(b=>b?.isBone))pairs.push({name:type+side,bones});
 }
 model.traverse(mesh=>{
  if(!mesh.isSkinnedMesh||!['Armor','Boots'].includes(mesh.material?.name))return;
  const original=mesh.geometry,attr=original.attributes;
  if(!attr.skinIndex||!attr.skinWeight||!attr.normal||Object.keys(original.morphAttributes).length)return;
  const geom=original.clone(),p=geom.attributes.position,n=geom.attributes.normal,ji=geom.attributes.skinIndex,sw=geom.attributes.skinWeight;
  const targets=[],used=new Set(),limit=.012/scale;
  for(const {name,bones} of pairs){
   const upper=mesh.skeleton.bones.indexOf(bones[0]),lower=mesh.skeleton.bones.indexOf(bones[1]);
   if(upper<0||lower<0)continue;
   const delta=new Float32Array(p.count*3);let count=0;
   for(let i=0;i<p.count;i++){
    const mask=jointBlendMask([ji.getX(i),ji.getY(i),ji.getZ(i),ji.getW(i)],[sw.getX(i),sw.getY(i),sw.getZ(i),sw.getW(i)],upper,lower);
    if(mask<.01)continue;
    const normal=unit([n.getX(i),n.getY(i),n.getZ(i)]);if(!normal)continue;
    delta.set(vmul(normal,mask*limit),i*3);used.add(i);count++;
   }
   if(count){const attribute=new T.BufferAttribute(delta,3);attribute.name='joint_'+name;targets.push({attribute,bones});}
  }
  if(!targets.length){geom.dispose();return;}
  geom.morphTargetsRelative=true;geom.morphAttributes.position=targets.map(x=>x.attribute);
  mesh.geometry=geom;mesh.updateMorphTargets();
  bindings.push({mesh,targets});stats.meshes++;stats.targets+=targets.length;stats.affectedVertices+=used.size;
 });
 function update(){
  root.updateMatrixWorld(true);stats.frames++;
  for(const {mesh,targets} of bindings)for(let i=0;i<targets.length;i++){
   const weight=jointFlexWeight(...targets[i].bones.map(b=>b.getWorldPosition(new T.Vector3()).toArray()));
   mesh.morphTargetInfluences[i]=weight;stats.maxWeight=Math.max(stats.maxWeight,weight);
   stats.maxDisplacement=Math.max(stats.maxDisplacement,weight*.012);
  }
 }
 return {update,stats};
}
export function muscleRadii(radii,angle,lengths,rest=lengths,effort=0){
 const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
 const flex=Math.sin(clamp(angle,0,180)*Math.PI/360)**2;
 const e=clamp(Number.isFinite(effort)?effort:0,0,1);
 const scale=i=>clamp(Math.sqrt(rest[i]/Math.max(lengths[i],.0001)),.90,1.12);
 return [radii[0]*scale(0)*(1+.10*flex+.04*e),radii[1]*(1+.04*flex),
  radii[2]*scale(1)*(1+.07*flex+.03*e),radii[3]];
}
export function capsuleClearance(point,a,b,ra,rb=ra){
 const d=vsub(b,a),length2=d.reduce((s,x)=>s+x*x,0);
 const u=length2>1e-12?Math.max(0,Math.min(1,vsub(point,a).reduce((s,x,i)=>s+x*d[i],0)/length2)):0;
 return vlen(vsub(point,lerp(a,b,u)))-(ra+(rb-ra)*u);
}
// Analytic two-bone IK preserves both bone lengths and the animated bend plane.
// All positions use a common coordinate space. Unreachable goals are clamped.
export function solveTwoBone(hip,knee,ankle,target){
 const l1=vlen(vsub(knee,hip)),l2=vlen(vsub(ankle,knee));
 const aim=vsub(target,hip),distance=vlen(aim),dir=unit(aim)??unit(vsub(ankle,hip));
 if(!dir||l1<1e-6||l2<1e-6)return null;
 const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
 const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
 const reach=clamp(distance,Math.abs(l1-l2)+1e-6,l1+l2-1e-6);
 const original=vsub(knee,hip);
 const bend=unit(vsub(original,vmul(dir,dot(original,dir))))??
  unit(cross(dir,Math.abs(dir[1])<.9?[0,1,0]:[1,0,0]));
 const along=(l1*l1+reach*reach-l2*l2)/(2*reach);
 const height=Math.sqrt(Math.max(0,l1*l1-along*along));
 return {knee:vadd(hip,vadd(vmul(dir,along),vmul(bend,height))),
  ankle:vadd(hip,vmul(dir,reach)),clamped:Math.abs(distance-reach)>1e-5};
}
export function footContact(ankleY,soleOffset,groundY,moving,run={}){
 const clearance=ankleY-soleOffset-groundY;
 // No planting during airborne/attack clips; locomotion only corrects
 // feet near ground, so swing legs are not pulled down.
 const weight=run.dodge>0||run.attack>0?0:moving?Math.max(0,Math.min(1,(.075-clearance)/.06)):1;
 const correction=Math.max(-.055,Math.min(.085,-clearance))*weight;
 return {clearance,weight,correction};
}
// Bounded pelvis response from support feet. This is a balance heuristic,
// not a physical center-of-mass simulation or a full-body IK solver.
export function balanceTarget(contacts,slope,moving,run={}){
 const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
 if(run.dodge>0||run.attack>0)return {height:0,pitch:0,roll:0};
 const support=contacts.filter(c=>Number.isFinite(c.correction)&&c.weight>.25);
 const height=support.length?clamp(Math.min(...support.map(c=>c.correction))*.55,-.045,.035):0;
 const strength=moving?.65:1;
 return {height,pitch:clamp(-Math.atan(slope.forward)*strength,-.12,.12),roll:clamp(Math.atan(slope.right)*strength,-.10,.10)};
}
export function balanceResponse(previous,target,dt){
 const blend=1-Math.exp(-Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0))*12);
 return Object.fromEntries(['height','pitch','roll'].map(k=>[k,previous[k]+(target[k]-previous[k])*blend]));
}
// Guard pose targets are expressed relative to the animated chest, not
// absolute map positions. A bounded blend preserves the underlying animation.
export function guardHandTarget(shoulder,hand,chest,side,weight,armed){
 const sign=side==='L'?1:-1;
 const target=[chest[0]+sign*(armed?.13:.17),chest[1]+(armed?.14:.10),chest[2]+(armed?.27:.25)];
 return lerp(hand,target,Math.max(0,Math.min(1,weight)));
}
export function guardWeight(previous,dt,run={}){
 if(run.attack>0||run.dodge>0)return 0;
 const target=run.guard>0?1:0;
 return previous+(target-previous)*(1-Math.exp(-Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0))*18));
}
function alignBone(T,bone,child,goal){
 const p=bone.getWorldPosition(new T.Vector3()),q=child.getWorldPosition(new T.Vector3());
 const from=q.sub(p),to=new T.Vector3(...goal).sub(p);
 if(from.lengthSq()<1e-10||to.lengthSq()<1e-10)return;
 const delta=new T.Quaternion().setFromUnitVectors(from.normalize(),to.normalize());
 const parent=bone.parent.getWorldQuaternion(new T.Quaternion());
 bone.quaternion.premultiply(parent.clone().invert().multiply(delta).multiply(parent)).normalize();
 bone.updateWorldMatrix(false,true);
}
function makeHandIK(T,root,model){
 const chest=model.getObjectByName('Torso');
 const arms=['L','R'].map(side=>({side,bones:['UpperArm','LowerArm','Palm'].map(n=>model.getObjectByName(n+side)??model.getObjectByName(n+'.'+side)),saved:null}));
 if(!chest?.isBone||!arms.every(a=>a.bones.every(b=>b?.isBone)))return null;
 let weight=0;const stats={weight:0};
 function restore(){
  for(const arm of arms)if(arm.saved){arm.bones.forEach((b,i)=>b.quaternion.copy(arm.saved[i]));arm.saved=null;}
  root.updateMatrixWorld(true);
 }
 function update(run,dt){
  weight=guardWeight(weight,dt,run);stats.weight=weight;
  root.updateMatrixWorld(true);
  const local=b=>root.worldToLocal(b.getWorldPosition(new T.Vector3())).toArray();
  const center=local(chest);
  for(const arm of arms){
   const [shoulder,elbow,palm]=arm.bones;
   stats[arm.side]={applied:false};
   if(weight<.005)continue;
   const p=arm.bones.map(local),target=guardHandTarget(p[0],p[2],center,arm.side,weight,run.blade);
   const result=solveTwoBone(...p,target);if(!result)continue;
   const world=v=>root.localToWorld(new T.Vector3(...v)).toArray();
   arm.saved=arm.bones.map(b=>b.quaternion.clone());
   const palmOrientation=palm.getWorldQuaternion(new T.Quaternion());
   alignBone(T,shoulder,elbow,world(result.knee));alignBone(T,elbow,palm,world(result.ankle));
   // Keep the authored grip orientation; attached weapon follows its socket.
   palm.quaternion.copy(palm.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(palmOrientation)).normalize();
   palm.updateWorldMatrix(false,true);
   stats[arm.side]={applied:true,clamped:result.clamped,residual:vlen(vsub(local(palm),result.ankle)),reachError:vlen(vsub(local(palm),target))};
  }
 }
 return {restore,update,stats};
}
function makeFootIK(T,root,model,balanceEnabled=false){
 const chains=['L','R'].map(side=>['UpperLeg','LowerLeg','Foot'].map(n=>model.getObjectByName(n+side)??model.getObjectByName(n+'.'+side)));
 if(!chains.every(c=>c.every(b=>b?.isBone)))return null;
 root.updateMatrixWorld(true);
 const legs=chains.map(bones=>({bones,sole:Math.max(.025,Math.min(.15,bones[2].getWorldPosition(new T.Vector3()).y-root.getWorldPosition(new T.Vector3()).y)),saved:null}));
 const stats={};
 const pelvis=model.getObjectByName('Hips'),torso=model.getObjectByName('Torso');
 let balance={height:0,pitch:0,roll:0},savedBody=null;
 function restore(){
  for(const leg of legs)if(leg.saved){leg.bones.forEach((b,i)=>b.quaternion.copy(leg.saved[i]));leg.saved=null;}
  if(savedBody){pelvis.position.copy(savedBody.position);torso.quaternion.copy(savedBody.rotation);savedBody=null;}
  root.updateMatrixWorld(true);
 }
 function update(terrain,moving,run,dt=0){
  if(typeof terrain!=='function')return;
  root.updateMatrixWorld(true);
  if(balanceEnabled&&pelvis?.isBone&&torso?.isBone){
   const contacts=legs.map(leg=>{const p=leg.bones[2].getWorldPosition(new T.Vector3());return footContact(p.y,leg.sole,terrain(p.x,p.z),moving,run);});
   const p=root.getWorldPosition(new T.Vector3()),q=root.getWorldQuaternion(new T.Quaternion());
   const forward=new T.Vector3(0,0,1).applyQuaternion(q),right=new T.Vector3(1,0,0).applyQuaternion(q),span=.30;
   const grade=d=>(terrain(p.x+d.x*span,p.z+d.z*span)-terrain(p.x-d.x*span,p.z-d.z*span))/(2*span);
   const slope={forward:grade(forward),right:grade(right)};
   const target=balanceTarget(contacts,slope,moving,run);
   balance=run.dodge>0||run.attack>0?target:balanceResponse(balance,target,dt);
   savedBody={position:pelvis.position.clone(),rotation:torso.quaternion.clone()};
   // Convert the world vertical displacement into the actual parent space,
   // including model scale. Do not alter the game controller/root position.
   const parent=pelvis.parent,origin=parent.worldToLocal(p.clone()),raised=parent.worldToLocal(p.clone().add(new T.Vector3(0,balance.height,0)));
   pelvis.position.add(raised.sub(origin));
   const worldTilt=new T.Quaternion().setFromEuler(new T.Euler(balance.pitch,0,balance.roll));
   worldTilt.premultiply(q).multiply(q.clone().invert());
   const parentQ=torso.parent.getWorldQuaternion(new T.Quaternion());
   torso.quaternion.premultiply(parentQ.clone().invert().multiply(worldTilt).multiply(parentQ)).normalize();
   root.updateMatrixWorld(true);
   stats.balance={...balance,slope,support:contacts.filter(c=>c.weight>.25).length};
  }
  for(let i=0;i<legs.length;i++){
   const leg=legs[i],[hip,knee,foot]=leg.bones;
   const p=leg.bones.map(b=>b.getWorldPosition(new T.Vector3()).toArray());
   const g=terrain(p[2][0],p[2][2]),contact=footContact(p[2][1],leg.sole,g,moving,run);
   const key=i?'R':'L';
   stats[key]={...contact,applied:false};
   if(Math.abs(contact.correction)<.0005)continue;
   const target=[p[2][0],p[2][1]+contact.correction,p[2][2]];
   const solved=solveTwoBone(...p,target);if(!solved)continue;
   leg.saved=leg.bones.map(b=>b.quaternion.clone());
   const orientation=foot.getWorldQuaternion(new T.Quaternion());
   alignBone(T,hip,knee,solved.knee);alignBone(T,knee,foot,solved.ankle);
   foot.quaternion.copy(foot.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(orientation)).normalize();
   foot.updateWorldMatrix(false,true);
   const end=foot.getWorldPosition(new T.Vector3());
   stats[key]={...contact,applied:true,clamped:solved.clamped,residual:end.y-leg.sole-terrain(end.x,end.z)};
  }
 }
 return {restore,update,stats};
}
export function limbSleeve(points,radii,n=16,rest=null,effort=0,detail=false){
 const [a,b,c]=points;
 const d1=unit(vsub(b,a)),d2=unit(vsub(c,b));
 if(!d1||!d2)return null;
 const angle=Math.acos(Math.max(-1,Math.min(1,d1.reduce((s,x,i)=>s+x*d2[i],0))))*180/Math.PI;
 const lengths=[vlen(vsub(b,a)),vlen(vsub(c,b))];
 radii=muscleRadii(radii,angle,lengths,rest??lengths,effort);
 const middle=unit(vadd(d1,d2))??d1;
 // A shared plane normal avoids twisting rings as the joint flexes.
 const normal=unit(cross(d1,d2))??unit(cross(d1,Math.abs(d1[1])<.9?[0,1,0]:[1,0,0]));
 let rings=[
  [a,d1,radii[0]*.82],[lerp(a,b,.25),d1,radii[0]],
  [lerp(a,b,.70),d1,radii[1]*1.12],
  [b,middle,radii[1]],[lerp(b,c,.25),d2,radii[2]],
  [lerp(b,c,.65),d2,radii[2]*.80],[c,d2,radii[3]]
 ];
 if(detail){
  const source=rings; rings=[];
  for(let i=0;i<source.length-1;i++)for(let k=0;k<4;k++){
   const t=k/4,[p,d,r]=source[i],[p2,d2,r2]=source[i+1];
   rings.push([lerp(p,p2,t),unit(lerp(d,d2,t))??d,r+(r2-r)*t]);
  }
  rings.push(source.at(-1));
 }
 const positions=[],indices=[];
 for(let i=0;i<rings.length;i++){
  const [p,d,r]=rings[i],u=unit(cross(d,normal))??[1,0,0],v=unit(cross(d,u))??normal;
  const at=i/(rings.length-1),joint=Math.exp(-((at-.5)**2)/.009);
  const belly=Math.sin(Math.PI*at)**2*(1-joint),flex=Math.sin(angle*Math.PI/360)**2;
  for(let j=0;j<n;j++){
   const q=j*2*Math.PI/n;
   const shape=detail?1+belly*(.08+.045*flex)*Math.cos(2*q)-joint*.10*flex*Math.cos(2*q):1;
   positions.push(...vadd(p,vadd(vmul(u,Math.cos(q)*r*shape),vmul(v,Math.sin(q)*r*shape))));
  }
 }
 for(let i=0;i<rings.length-1;i++)for(let j=0;j<n;j++){
  const x=i*n+j,y=i*n+(j+1)%n;indices.push(x,y,x+n,y,y+n,x+n);
 }
 const first=positions.length/3;positions.push(...a,...c);
 for(let j=0;j<n;j++){const k=(j+1)%n,last=(rings.length-1)*n;indices.push(first,k,j,first+1,last+j,last+k);}
 return {positions,indices,angle,lengths,radii};
}
// Torso surface follows the animated pelvis, rib cage and shoulder frame.
export function torsoBlockout(hips,chest,neck,left,right,n=32){
 const up=unit(vsub(neck,hips)),span=vsub(left,right);
 if(!up)return null;
 const lateral=unit(vsub(span,vmul(up,span.reduce((s,x,i)=>s+x*up[i],0))));
 if(!lateral)return null;
 const front=unit(cross(lateral,up)),width=vlen(span);
 if(!front||width<.05)return null;
 const rows=[
  [hips,.35,.20],[lerp(hips,chest,.35),.37,.23],
  [lerp(hips,chest,.72),.33,.22],[chest,.43,.27],
  [lerp(chest,neck,.48),.49,.26],[lerp(chest,neck,.78),.36,.19],
  [neck,.16,.14]
 ];
 const positions=[],indices=[];
 for(const [p,w,d] of rows)for(let i=0;i<n;i++){
  const theta=2*Math.PI*i/n;
  positions.push(...vadd(p,vadd(vmul(lateral,Math.sin(theta)*width*w),vmul(front,Math.cos(theta)*width*d))));
 }
 for(let j=0;j<rows.length-1;j++)for(let i=0;i<n;i++){
  const a=j*n+i,b=j*n+(i+1)%n;indices.push(a,b,a+n,b,b+n,a+n);
 }
 const bot=positions.length/3,top=bot+1;positions.push(...hips,...neck);
 for(let i=0;i<n;i++){
  const j=(i+1)%n,k=(rows.length-1)*n;
  indices.push(bot,j,i,top,k+i,k+j);
 }
 return {positions,indices,shoulderWidth:width};
}
export function handDigits(side,grip=0){
 const curl=Math.max(0,Math.min(1,Number.isFinite(grip)?grip:0)),sign=side==='L'?1:-1;
 // Palm-local prototype: X points toward fingertips, Y across palm, Z toward flexion.
 return [
  [-.026,.060,.009],[-.009,.078,.010],[.008,.084,.010],[.025,.069,.009]
 ].map(([y,len,r])=>({radius:r,points:[[0,y,0],[sign*len*.43,y,-curl*.008],[sign*len*(.76-.20*curl),y,-curl*len*.39],[sign*len*(1-.54*curl),y,-curl*len*.60]]}))
 .concat([{radius:.012,points:[[0,-.034,0],[sign*.019,-.049,-.009],[sign*(.044-.013*curl),-.052+.019*curl,-.018-.023*curl]]}]);
}
// Bounded rigid-part translation against sampled capsule proxies.
// Evaluate candidates at the original pose; accept only non-worsening samples.
// Contact impulse for a unit-inverse-mass visual proxy against a
// kinematic obstacle. Coulomb friction is limited by normal impulse.
export function armorContactImpulse(relativeVelocity,normal,depth,dt,friction=.35,restitution=.1){
 const n=unit(normal),h=Math.max(1/120,Math.min(.25,Number.isFinite(dt)?dt:1/60));
 if(!n||!relativeVelocity.every(Number.isFinite)||!Number.isFinite(depth)||depth<=0)return {normalImpulse:0,frictionImpulse:0,deltaVelocity:[0,0,0]};
 const mu=Math.max(0,Math.min(1,Number.isFinite(friction)?friction:0)),e=Math.max(0,Math.min(.3,Number.isFinite(restitution)?restitution:0));
 const vn=relativeVelocity.reduce((s,v,i)=>s+v*n[i],0);
 const j=Math.min(1.5,Math.max(0,-(1+e)*vn+.2*Math.min(depth,.025)/h));
 const tangent=vsub(relativeVelocity,vmul(n,vn)),speed=vlen(tangent);
 const f=Math.min(speed,mu*j);
 return {normalImpulse:j,frictionImpulse:f,deltaVelocity:vadd(vmul(n,j),speed>1e-8?vmul(tangent,-f/speed):[0,0,0])};
}
// Bounded sphere-proxy inertia and damped angular velocity about a socket.
export function armorInertia(radius){
 const r=Math.max(.006,Math.min(.065,Number.isFinite(radius)?radius:.02));
 const mass=Math.max(.15,Math.min(2,7800*(4/3)*Math.PI*r*r*r));
 return {mass,inertia:.4*mass*r*r};
}
export function armorAngularStep(previous,torquePerMass,radius,dt){
 const {mass,inertia}=armorInertia(radius),h=Math.max(0,Math.min(.25,Number.isFinite(dt)?dt:0));
 let omega=vadd(vmul(previous,Math.exp(-12*h)),vmul(torquePerMass,mass/inertia));
 const speed=vlen(omega);if(speed>2)omega=vmul(omega,2/speed);
 return {omega,axis:unit(omega)??[0,1,0],angle:Math.min(.10,vlen(omega)*h),mass,inertia};
}
// Critically damped socket spring with an analytic constant-target step.
// Keep the displacement vector inside the joint's admissible radius.
export function armorSocketStep(position,velocity,target,dt,limit=.025,frequency=20){
 const h=Math.max(0,Math.min(.25,Number.isFinite(dt)?dt:0)),w=Math.max(1,Math.min(40,frequency));
 const cap=Math.max(0,Math.min(.10,limit));
 const bound=p=>{const m=vlen(p);return m>cap?vmul(p,cap/m):p;};
 const goal=bound(target),x=vsub(position,goal),j=vadd(velocity,vmul(x,w)),decay=Math.exp(-w*h);
 const raw=vadd(goal,vmul(vadd(x,vmul(j,h)),decay));
 const next=bound(raw);
 let speed=vmul(vsub(velocity,vmul(j,w*h)),decay);
 const n=unit(next);
 if(n&&vlen(raw)>cap){const outward=speed.reduce((s,v,i)=>s+v*n[i],0);if(outward>0)speed=vsub(speed,vmul(n,outward));}
 return {position:next,velocity:speed};
}
// Consume a verified asynchronous result at most once and only if the
// entire ordered collider snapshot remains close to the current pose.
export function armorGPUFresh(snapshot,current,ageMs){
 if(!snapshot||!Number.isFinite(ageMs)||ageMs<0||ageMs>300||snapshot.length!==current.length||!current.length)return false;
 return current.every((p,i)=>{
  const old=snapshot[i];
  return old.key===p.key&&old.sphere.length===4&&p.sphere.length===4&&old.sphere.every(Number.isFinite)&&p.sphere.every(Number.isFinite)&&
   vlen(vsub(old.sphere.slice(0,3),p.sphere.slice(0,3)))<=.012&&Math.abs(old.sphere[3]-p.sphere[3])<=.002;
 });
}
export function armorOffset(points,capsules,budget=.025,preferred=null){
 const cap=Math.max(0,Math.min(.025,Number.isFinite(budget)?budget:0));
 function measure(offset){
  let count=0,depth=0,total=0,worst=null;
  for(const p of points)for(const {a,b,ra,rb} of capsules){
   const q=vadd(p,offset),axis=vsub(b,a),den=axis.reduce((s,x)=>s+x*x,0);
   const u=den>1e-12?Math.max(0,Math.min(1,vsub(q,a).reduce((s,x,i)=>s+x*axis[i],0)/den)):0;
   const delta=vsub(q,lerp(a,b,u)),penetration=ra+(rb-ra)*u-vlen(delta);
   if(penetration<=.008)continue;
   count++;total+=penetration;
   if(penetration>depth){depth=penetration;worst=unit(delta)??unit(cross(axis,[0,0,1]))??[1,0,0];}
  }
  return {count,depth,total,worst};
 }
 const zero=[0,0,0],before=measure(zero);
 let offset=zero,best=before;
 if(before.count&&cap>0){
  const directions=[...(preferred&&unit(preferred)?[unit(preferred)]:[]),before.worst,[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
  for(const dir of directions)for(const distance of [cap*.5,cap]){
   const candidate=vmul(dir,distance),after=measure(candidate);
   if(after.count<=before.count&&after.depth<=before.depth+1e-9&&after.total<best.total-1e-8){offset=candidate;best=after;}
  }
 }
 return {offset,before:{count:before.count,depth:before.depth},after:{count:best.count,depth:best.depth}};
}
// Conservative trunk core from the same animated anatomical landmarks.
// The radius follows shoulder span but remains smaller than the outer armor.
export function armorTrunkCapsules(hips,chest,neck,width){
 if(![hips,chest,neck].every(p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite))||!Number.isFinite(width)||width<=.05)return [];
 const r=Math.max(.035,Math.min(.14,width*.26));
 return [{a:hips,b:chest,ra:r*.83,rb:r},{a:chest,b:lerp(chest,neck,.8),ra:r,rb:r*.58}];
}
export function armorUsesTrunk(key){
 return /^(LowerArm|Palm|LowerLeg)\.?[LR]$/.test(key);
}
// Inscribed proxy of the sampled part's root-local bounding box. This
// deliberately ignores thin plate corners and does not claim mesh overlap.
export function armorPartSphere(points){
 if(!points.length||!points.every(p=>p.length===3&&p.every(Number.isFinite)))return null;
 const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
 for(const p of points)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],p[k]);hi[k]=Math.max(hi[k],p[k]);}
 const center=lerp(lo,hi,.5),radius=Math.min(.065,...hi.map((x,k)=>(x-lo[k])*.38));
 return radius>.006?{a:center,b:center,ra:radius,rb:radius}:null;
}
// Broad phase excludes same attachment and adjoining parts of one limb.
// Their intentional seams are not valid rigid-body contact constraints.
export function armorPairEligible(a,b){
 return a.key!==b.key&&a.own!==b.own;
}
// Triangle BVH for rigid armor diagnostics. All inputs share root-local
// coordinates. Degenerate triangles are excluded; coplanar axes are included.
const dot3=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
function triangleBounds(points){
 const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
 for(const p of points)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],p[k]);hi[k]=Math.max(hi[k],p[k]);}
 return {lo,hi};
}
const boundsOverlap=(a,b)=>a.lo.every((v,k)=>v<=b.hi[k]+1e-7&&b.lo[k]<=a.hi[k]+1e-7);
export function armorTriangleOverlap(a,b){
 const edges=t=>[vsub(t[1],t[0]),vsub(t[2],t[1]),vsub(t[0],t[2])],ea=edges(a),eb=edges(b);
 const na=unit(cross(ea[0],ea[1])),nb=unit(cross(eb[0],eb[1]));
 if(!na||!nb)return false;
 const axes=[na,nb,...ea.flatMap(x=>eb.map(y=>cross(x,y))),...ea.map(x=>cross(na,x)),...eb.map(x=>cross(nb,x))];
 for(const axis of axes){
  const u=unit(axis);if(!u)continue;
  const p=a.map(v=>dot3(v,u)),q=b.map(v=>dot3(v,u));
  if(Math.max(...p)<Math.min(...q)-1e-7||Math.max(...q)<Math.min(...p)-1e-7)return false;
 }
 return true;
}
export function buildArmorBVH(triangles){
 if(!triangles.length)return null;
 function build(items){
  const bounds=triangleBounds(items.flatMap(t=>[t.bounds.lo,t.bounds.hi]));
  if(items.length<=6)return {...bounds,triangles:items};
  const axis=bounds.hi.map((v,k)=>v-bounds.lo[k]).reduce((best,v,k,arr)=>v>arr[best]?k:best,0);
  items.sort((a,b)=>a.bounds.lo[axis]+a.bounds.hi[axis]-b.bounds.lo[axis]-b.bounds.hi[axis]);
  const mid=items.length>>1;
  return {...bounds,left:build(items.slice(0,mid)),right:build(items.slice(mid))};
 }
 return build(triangles.map((triangle,id)=>({id,triangle,bounds:triangleBounds(triangle)})));
}
// Reuse the immutable split topology for rigid animation. Bounds are
// refitted in a new tree so before/after snapshots do not alias.
export function refitArmorBVH(tree,triangles){
 if(!tree)return null;
 if(tree.triangles){
  const items=tree.triangles.map(({id})=>({id,triangle:triangles[id],bounds:triangleBounds(triangles[id])}));
  return {...triangleBounds(items.flatMap(t=>[t.bounds.lo,t.bounds.hi])),triangles:items};
 }
 const left=refitArmorBVH(tree.left,triangles),right=refitArmorBVH(tree.right,triangles);
 return {...triangleBounds([left.lo,left.hi,right.lo,right.hi]),left,right};
}
export function interpolateArmorTriangles(a,b,t){
 if(a.length!==b.length)return null;
 const f=Math.max(0,Math.min(1,Number.isFinite(t)?t:0));
 return a.map((tri,i)=>tri.map((p,j)=>lerp(p,b[i][j],f)));
}
// Choose temporal samples from the largest vertex displacement across
// the interval. Bounded samples cannot guarantee continuous intersection.
export function armorTemporalSchedule(before,after){
 let travel=0;
 if(before.length!==after.length)return {samples:[],travel:0,limited:true};
 for(let i=0;i<before.length;i++){
  if(before[i].length!==after[i].length)return {samples:[],travel:0,limited:true};
  for(let j=0;j<before[i].length;j++)for(let k=0;k<3;k++){
   travel=Math.max(travel,vlen(vsub(before[i][j][k],after[i][j][k])));
  }
 }
 const requested=Math.max(2,Math.ceil(travel/.025)),segments=Math.min(6,requested);
 return {samples:Array.from({length:segments-1},(_,i)=>(i+1)/segments),travel,limited:requested>segments};
}
// First observed contact, not the exact TOI. A null value means no
// sampled contact; an incomplete result is never reported as clear.
export function sampleArmorInterval(schedule,audit,budget=50000){
 const cap=Math.max(0,Math.min(50000,Number.isFinite(budget)?Math.floor(budget):0));
 let visits=0,tests=0,samples=0,maxPairs=0,firstContact=null,complete=true;
 for(const fraction of schedule){
  if(visits>=cap){complete=false;break;}
  const r=audit(fraction,cap-visits);
  visits+=r.visits;tests+=r.tests;samples++;maxPairs=Math.max(maxPairs,r.count);
  if(r.count>0&&firstContact===null)firstContact=fraction;
  if(!r.complete){complete=false;break;}
 }
 return {visits,tests,samples,maxPairs,firstContact,complete};
}
// Conservative interval test for linearly moving triangles. A fixed
// separating axis at a midpoint can reject the entire time interval only
// when all endpoint projections remain disjoint. Otherwise subdivide.
export function movingArmorTriangle(a0,a1,b0,b1,budget=256){
 const cap=Math.max(0,Math.min(256,Math.floor(budget)||0)),stack=[[0,1]];
 let visits=0,first=null,confirmed=false,unresolved=false;
 const at=(a,b,t)=>a.map((p,i)=>lerp(p,b[i],t));
 while(stack.length){
  if(visits>=cap){unresolved=true;break;}
  const [lo,hi]=stack.pop();visits++;
  const al=at(a0,a1,lo),ah=at(a0,a1,hi),bl=at(b0,b1,lo),bh=at(b0,b1,hi);
  if(!boundsOverlap(triangleBounds([...al,...ah]),triangleBounds([...bl,...bh])))continue;
  const mid=(lo+hi)*.5,a=at(a0,a1,mid),b=at(b0,b1,mid);
  const edges=t=>[vsub(t[1],t[0]),vsub(t[2],t[1]),vsub(t[0],t[2])],ea=edges(a),eb=edges(b);
  const na=cross(ea[0],ea[1]),nb=cross(eb[0],eb[1]);
  const axes=[na,nb,...ea.flatMap(x=>eb.map(y=>cross(x,y))),...ea.map(x=>cross(na,x)),...eb.map(x=>cross(nb,x))];
  if(axes.some(axis=>{
   const u=unit(axis);if(!u)return false;
   const p=[...al,...ah].map(v=>dot3(v,u)),q=[...bl,...bh].map(v=>dot3(v,u));
   return Math.max(...p)<Math.min(...q)-1e-7||Math.max(...q)<Math.min(...p)-1e-7;
  }))continue;
  if(hi-lo<=1/256){
   first=[lo,hi];confirmed=armorTriangleOverlap(a,b)||armorTriangleOverlap(al,bl)||armorTriangleOverlap(ah,bh);
   unresolved=!confirmed;break;
  }
  stack.push([mid,hi],[lo,mid]);
 }
 return {visits,first,confirmed,unresolved,clear:!first&&!unresolved};
}
// Swept node bounds conservatively contain all linearly interpolated
// vertices. Traverse corresponding endpoint trees without resplitting.
export function sweptArmorBVH(a0,a1,b0,b1,budget=20000){
 const cap=Math.max(0,Math.min(20000,Math.floor(budget)||0)),stack=a0&&a1&&b0&&b1?[[a0,a1,b0,b1]]:[];
 let visits=0,tests=0,possible=0,confirmed=0,unknown=false,first=null;
 const sweep=(a,b)=>triangleBounds([a.lo,a.hi,b.lo,b.hi]);
 while(stack.length){
  if(visits>=cap){unknown=true;break;}
  const [x,X,y,Y]=stack.pop();visits++;
  if(!boundsOverlap(sweep(x,X),sweep(y,Y)))continue;
  if(x.triangles&&y.triangles){
   for(let i=0;i<x.triangles.length;i++)for(let j=0;j<y.triangles.length;j++){
    if(visits>=cap){unknown=true;break;}
    const p=x.triangles[i],P=X.triangles[i],q=y.triangles[j],Q=Y.triangles[j];
    if(!boundsOverlap(sweep(p.bounds,P.bounds),sweep(q.bounds,Q.bounds)))continue;
    tests++;
    const r=movingArmorTriangle(p.triangle,P.triangle,q.triangle,Q.triangle,cap-visits);
    visits+=r.visits;
    if(r.first){possible++;if(r.confirmed)confirmed++;if(!first||r.first[0]<first[0])first=r.first;}
    if(r.unresolved)unknown=true;
   }
  }else if(x.triangles){stack.push([x,X,y.left,Y.left],[x,X,y.right,Y.right]);}
  else if(y.triangles){stack.push([x.left,X.left,y,Y],[x.right,X.right,y,Y]);}
  else stack.push([x.left,X.left,y.left,Y.left],[x.left,X.left,y.right,Y.right],[x.right,X.right,y.left,Y.left],[x.right,X.right,y.right,Y.right]);
 }
 return {visits,tests,possible,confirmed,unknown,first,clear:!possible&&!unknown};
}
export function armorBVHOverlap(a,b,budget=100000){
 let visits=0,tests=0,hit=false,complete=true;
 const cap=Math.max(0,Math.min(100000,Number.isFinite(budget)?Math.floor(budget):0));
 const stack=a&&b?[[a,b]]:[];
 while(stack.length){
  if(visits>=cap){complete=false;break;}
  const [x,y]=stack.pop();visits++;if(!boundsOverlap(x,y))continue;
  if(x.triangles&&y.triangles){
   for(const p of x.triangles)for(const q of y.triangles){
    if(hit)break;
    if(!boundsOverlap(p.bounds,q.bounds))continue;
    tests++;if(armorTriangleOverlap(p.triangle,q.triangle))hit=true;
   }
   if(hit)break;
  }else if(x.triangles){stack.push([x,y.left],[x,y.right]);}
  else if(y.triangles){stack.push([x.left,y],[x.right,y]);}
  else stack.push([x.left,y.left],[x.left,y.right],[x.right,y.left],[x.right,y.right]);
 }
 return {hit,complete,visits,tests};
}
// Cosmetic audit cadence only: never changes authoritative combat rules.
export function armorAuditPolicy(distance,frameMs,active=false){
 const d=Number.isFinite(distance)?Math.max(0,distance):0;
 const ms=Number.isFinite(frameMs)?Math.max(0,frameMs):16.7;
 if(active)return {tier:'combat',interval:.2};
 if(d>=22||ms>=50)return {tier:'low',interval:.6};
 if(d>=10||ms>=28)return {tier:'medium',interval:.4};
 return {tier:'high',interval:.2};
}
function makeBodyReview(T,root,model,mounts,armorReview=false,anatomyDetail=false,armorResponse=false,armorTrunk=false,armorPairs=false,armorBVH=false,armorTemporal=false,armorAdaptive=false,armorCCD=false,armorImpulse=false,armorAngular=false,armorSocket=false,armorLOD=false,armorGPU=false,armorGPUContacts=false,armorGPUSolver=false,armorGPUApply=false){
 const group=new T.Group();group.name='QA / joint-following limb blockout';
 const cloth=new T.MeshStandardMaterial({color:0x53534b,roughness:.86,metalness:0,side:T.DoubleSide});
 const chains=[];
 for(const side of ['L','R']){
  for(const [kind,names,radii] of [
   ['arm',['UpperArm','LowerArm','Palm'],[.071,.045,.055,.032]],
   ['leg',['UpperLeg','LowerLeg','Foot'],[.092,.060,.066,.040]]
  ]){
   const bones=names.map(name=>model.getObjectByName(name+side)??model.getObjectByName(name+'.'+side));
   if(!bones.every(b=>b?.isBone))continue;
   const g=new T.BufferGeometry(),mesh=new T.Mesh(g,cloth);
   mesh.name=kind+side+' / continuous QA sleeve';mesh.frustumCulled=false;mesh.castShadow=true;mesh.receiveShadow=true;
   group.add(mesh);chains.push({name:kind+side,bones,radii,mesh});
  }
 }
 if(chains.length!==4)return null;
 const find=(name,side)=>model.getObjectByName(name+(side??''))??model.getObjectByName(name+'.'+side);
 const trunkBones=[find('Hips'),find('Torso'),find('Neck'),find('UpperArm','L'),find('UpperArm','R')];
 if(!trunkBones.every(b=>b?.isBone))return null;
 const torso=new T.Mesh(new T.BufferGeometry(),cloth);torso.name='QA / pelvis and thorax';torso.frustumCulled=false;torso.castShadow=torso.receiveShadow=true;group.add(torso);
 // Build finger prototypes in avatar-rest coordinates; socket to the palm.
 // Existing gloves are hidden only after both hand prototypes are attached.
 const hands=[];
 const fingerGeo=new T.CapsuleGeometry(.01,1,3,8),fingerMat=cloth.clone();
 const palmGeo=new T.SphereGeometry(1,16,12),axis=new T.Vector3(0,1,0);
 for(const side of ['L','R']){
  const arm=chains.find(x=>x.name==='arm'+side),bone=arm.bones[2];
  const origin=root.worldToLocal(bone.getWorldPosition(new T.Vector3()));
  const elbow=root.worldToLocal(arm.bones[1].getWorldPosition(new T.Vector3()));
  const outward=origin.clone().sub(elbow).normalize().multiplyScalar(side==='L'?1:-1);
  const hand=new T.Group();hand.name='QA / palm '+side;hand.position.copy(origin);
  hand.quaternion.setFromUnitVectors(new T.Vector3(1,0,0),outward);
  const palm=new T.Mesh(palmGeo,fingerMat);palm.position.x=(side==='L'?1:-1)*.018;palm.scale.set(.035,.037,.020);hand.add(palm);
  const digits=handDigits(side),pieces=digits.map(d=>d.points.slice(1).map(()=>{const o=new T.Mesh(fingerGeo,fingerMat);hand.add(o);return o;}));
  root.add(hand);root.updateMatrixWorld(true);bone.attach(hand);hands.push({side,pieces});
 }
 root.add(group);
 const vec=new T.Vector3(),stats={anatomyDetail,frames:0,armorGPU:armorGPU?{status:'opening',submitted:0,verified:0,failed:0,skipped:0,pairs:0,lastMs:0,narrowphase:armorGPUContacts,contacts:0,contactError:null,solver:armorGPUSolver,solverError:null,solverVerified:0,apply:armorGPUApply,consumed:0,stale:0,appliedParts:0,acceptedParts:0,rolledBackParts:0,cpuParts:0}:null,armorLOD:armorLOD?{tier:'high',interval:.2,audits:0,skippedFrames:0,lastMs:0,maxMs:0,totalMs:0,distance:0,frameMs:16.7}:null,armorSocket:armorSocket?{frames:0,tracked:0,accepted:0,rejected:0,maxTranslation:0,maxRotation:0}:null,armorAngular:armorAngular?{frames:0,trackedParts:0,candidates:0,accepted:0,maxAngle:0,maxOmega:0,minMass:0,maxMass:0}:null,armorImpulse:armorImpulse?{frames:0,contacts:0,normalImpulse:0,frictionImpulse:0,maxVelocityChange:0,trackedParts:0}:null,armorCCD:armorCCD?{intervals:0,eligible:0,visits:0,tests:0,possible:0,confirmed:0,unknown:false,first:null}:null,armorTemporal:armorTemporal?{frames:0,intervals:0,tests:0,visits:0,midpointPairs:0,complete:false,adaptive:armorAdaptive,samples:0,travel:0,limited:false,firstContact:null,maxPairs:0}:null,armorBVH:armorBVH?{frames:0,parts:0,triangles:0,eligible:0,visits:0,tests:0,before:0,after:0,complete:false}:null,armorPairs:armorPairs?{frames:0,parts:0,eligible:0,broadphase:0,before:0,after:0,accepted:false}:null,armorTrunk:armorTrunk?{proxyCount:0,meshCount:0,sampledVertices:0,penetratingPairs:0,maxDepth:0,frames:0}:null,armorResponse:armorResponse?{frames:0,correctedMeshes:0,maxOffset:0,beforePairs:0,afterPairs:0,beforeDepth:0,afterDepth:0}:null};
 const samples=[];
 if(armorReview){
  for(const [key,gear] of mounts){
   const hit=/^(UpperArm|LowerArm|LowerLeg|Palm)\.?([LR])$/.exec(key);if(!hit)continue;
   const own=(hit[1]==='LowerLeg'?'leg':'arm')+hit[2];
   gear.traverse(o=>{if(!o.isMesh||o.isSkinnedMesh||!o.geometry?.attributes.position)return;
    const p=o.geometry.attributes.position,step=Math.max(1,Math.ceil(p.count/96));
    const points=[];for(let i=0;i<p.count;i+=step)points.push(new T.Vector3().fromBufferAttribute(p,i));
    samples.push({key,own,mesh:o,points,restPosition:o.position.clone(),restRotation:o.quaternion.clone()});
   });
  }
  // Collision review keeps armor and overlays the QA body in wireframe.
  cloth.wireframe=true;cloth.transparent=true;cloth.opacity=.50;cloth.depthWrite=false;
 }
 const topology=new Map(),previousPartCenters=new Map(),angularStates=new Map(),socketStates=new Map();let previousArmorPose=null;
 let gpuSession=null,gpuPending=false,gpuDisposed=false,gpuVerifiedPose=null;
 function dispose(){gpuDisposed=true;gpuVerifiedPose=null;gpuSession?.dispose();gpuSession=null;}
 if(armorGPU)createArmorBroadphaseGPU({contacts:armorGPUContacts,solver:armorGPUSolver}).then(session=>{if(gpuDisposed){session?.dispose();return;}gpuSession=session;stats.armorGPU.status=session?'ready':'cpu-fallback';},()=>{if(!gpuDisposed)stats.armorGPU.status='cpu-fallback';});
 let elapsed=.2,distance=0,frameMs=16.7;
 function setBudget(d,ms){distance=d;frameMs=ms;}
 function update(run={},dt=0){
  stats.frames++;
  root.updateMatrixWorld(true);
  const trunkPoints=trunkBones.map(b=>root.worldToLocal(b.getWorldPosition(vec)).toArray());
  const trunk=torsoBlockout(...trunkPoints);
  const trunkCapsules=armorTrunk&&trunk?armorTrunkCapsules(...trunkPoints.slice(0,3),trunk.shoulderWidth):[];
  torso.visible=Boolean(trunk);
  if(trunk){writeMesh(torso,trunk);stats.torso={valid:true,shoulderWidth:trunk.shoulderWidth};}else stats.torso={valid:false};
  for(const {side,pieces} of hands){const digits=handDigits(side,side==='R'&&run.blade?1:run.attack>0?.75:.2);for(let d=0;d<digits.length;d++)for(let j=0;j<pieces[d].length;j++){
   const p=new T.Vector3(...digits[d].points[j]),q=new T.Vector3(...digits[d].points[j+1]),delta=q.clone().sub(p),o=pieces[d][j];
   o.position.copy(p).add(q).multiplyScalar(.5);o.quaternion.setFromUnitVectors(axis,delta.clone().normalize());o.scale.set(digits[d].radius/.01,delta.length()/1.02,digits[d].radius/.01);
  }}
  const proxies=[];
  for(const chain of chains){
   const {name,bones,radii,mesh}=chain;
   const points=bones.map(b=>root.worldToLocal(b.getWorldPosition(vec)).toArray());
   const lengths=[vlen(vsub(points[1],points[0])),vlen(vsub(points[2],points[1]))];
   if(!chain.rest&&lengths.every(x=>x>.0001))chain.rest=lengths;
   const effort=run.attack>0||run.dodge>0?1:run.guard>0?.7:0;
   const data=limbSleeve(points,radii,anatomyDetail?32:16,chain.rest,effort,anatomyDetail);
   if(!data){mesh.visible=false;stats[name]={valid:false};continue;}
   mesh.visible=true;
   writeMesh(mesh,data);
   stats[name]={valid:true,angle:data.angle,lengths:data.lengths,radii:data.radii,vertices:data.positions.length/3,triangles:data.indices.length/3};
   proxies.push({name,points,radii:data.radii});
  }
  // Own-limb contacts are excluded by design. The optional torso core
  // applies only to distal armor, not the attached shoulder plates.
  elapsed+=Math.max(0,dt);
  const policy=armorLOD?armorAuditPolicy(distance,frameMs,run.attack>0||run.dodge>0||run.guard>0||run.fight?.phase==='warn'):{tier:'high',interval:.2};
  if(armorLOD){Object.assign(stats.armorLOD,policy,{distance,frameMs});if(elapsed<policy.interval)stats.armorLOD.skippedFrames++;}
  if(armorReview&&elapsed>=policy.interval){
   const auditStart=armorLOD?performance.now():0;
   const auditDt=Math.max(1/120,Math.min(1,elapsed));
   elapsed=0;let checked=0,penetrating=0,maxDepth=0;const pairs=new Set();
   if(armorResponse){
    const response={frames:stats.armorResponse.frames+1,correctedMeshes:0,maxOffset:0,beforePairs:0,afterPairs:0,beforeDepth:0,afterDepth:0};
    for(const {mesh,restPosition,restRotation} of samples){mesh.position.copy(restPosition);if(armorAngular)mesh.quaternion.copy(restRotation);}
    root.updateMatrixWorld(true);
    const partProxies=armorPairs?samples.map(s=>({sample:s,proxy:armorPartSphere(s.points.map(p=>root.worldToLocal(s.mesh.localToWorld(p.clone())).toArray()))})).filter(x=>x.proxy):[];
    const gpuDirections=new Map();let gpuAcceptedThisAudit=0;
    if(armorGPU){
     const s=stats.armorGPU;
     const snapshot=partProxies.map(({sample,proxy:p})=>({key:sample.mesh,sphere:[...p.a,p.ra]}));
     if(armorGPUApply&&gpuVerifiedPose){
      const prior=gpuVerifiedPose;gpuVerifiedPose=null;
      if(gpuSession&&s.status==='ready'&&armorGPUFresh(prior.snapshot,snapshot,performance.now()-prior.start)){
       s.consumed++;
       for(let i=0;i<snapshot.length;i++){
        const delta=Array.from(prior.solved.subarray(i*4,i*4+3));
        if(delta.every(Number.isFinite)&&vlen(delta)>1e-6&&vlen(delta)<=1.50001)gpuDirections.set(snapshot[i].key,delta);
       }
      }else s.stale++;
     }
     if(gpuSession&&!gpuPending&&partProxies.length<=64&&!gpuDisposed){
      const spheres=snapshot.map(p=>p.sphere),start=performance.now();
      const motion=armorGPUSolver?partProxies.map(({sample,proxy})=>{const last=previousPartCenters.get(sample);return [...(last?vmul(vsub(proxy.a,last),1/auditDt):[0,0,0]),['armL','armR','legL','legR'].indexOf(sample.own)+1];}):[];
      gpuPending=true;s.submitted++;
      Promise.resolve().then(()=>gpuSession.audit(spheres,motion,auditDt)).then(actual=>{
       if(gpuDisposed)return;
       const data=packArmorSpheres(spheres),result=compareBroadphase(armorGPUContacts?actual.mask:actual,broadphaseReference(data));
       if(armorGPUContacts){const narrow=compareContacts(actual.table,armorContactTableReference(data));result.pass&&=narrow.pass;s.contacts=narrow.contacts??0;s.contactError=narrow.maxError;}
       if(armorGPUSolver){const packed=packArmorMotion(motion,64,auditDt),parity=compareGPUResult(actual.solved,armorImpulseReference(armorContactTableReference(data),packed.data,packed.settings[0]),2e-4);result.pass&&=parity.pass;s.solverError=parity.maxError;if(parity.pass)s.solverVerified++;}
       s.lastMs=performance.now()-start;s.pairs=result.pairs??0;
       if(result.pass){s.verified++;if(armorGPUApply)gpuVerifiedPose={snapshot,start,solved:actual.solved};}
       else{ s.failed++;s.status='cpu-fallback';gpuVerifiedPose=null;gpuSession?.dispose();gpuSession=null; }
      }).catch(()=>{if(!gpuDisposed){s.failed++;s.status='cpu-fallback';gpuVerifiedPose=null;gpuSession?.dispose();gpuSession=null;}}).finally(()=>{gpuPending=false;});
     }else s.skipped++;
    }
    function pairAudit(){
     let eligible=0,broadphase=0,count=0,depth=0;
     const current=partProxies.map(({sample:s})=>({sample:s,proxy:armorPartSphere(s.points.map(p=>root.worldToLocal(s.mesh.localToWorld(p.clone())).toArray()))})).filter(x=>x.proxy);
     for(let i=0;i<current.length;i++)for(let j=i+1;j<current.length;j++){
      const a=current[i],b=current[j];if(!armorPairEligible(a.sample,b.sample))continue;
      eligible++;const dist=vlen(vsub(a.proxy.a,b.proxy.a)),sum=a.proxy.ra+b.proxy.ra;
      if(dist>sum+.05)continue;
      broadphase++;if(sum-dist>.008){count++;depth=Math.max(depth,sum-dist);}
     }
     return {eligible,broadphase,count,depth};
    }
    const beforeParts=armorPairs?pairAudit():null;
    const impulses=new Map(),rotations=new Map();
    const angularStats=armorAngular?{frames:stats.armorAngular.frames+1,trackedParts:partProxies.length,candidates:0,accepted:0,maxAngle:0,maxOmega:0,minMass:partProxies.length?Infinity:0,maxMass:0}:null;
    if(armorImpulse){
     const impulseStats={frames:stats.armorImpulse.frames+1,contacts:0,normalImpulse:0,frictionImpulse:0,maxVelocityChange:0,trackedParts:partProxies.length};
     const velocities=new Map();
     for(const {sample,proxy} of partProxies){
      const last=previousPartCenters.get(sample);
      velocities.set(sample,last?vmul(vsub(proxy.a,last),1/auditDt):[0,0,0]);
     }
     for(const {sample:a,proxy:p} of partProxies){
      let delta=[0,0,0],torque=[0,0,0];
      const pivot=armorAngular?root.worldToLocal(a.mesh.getWorldPosition(new T.Vector3())).toArray():null;
      for(const {sample:b,proxy:q} of partProxies){
       if(!armorPairEligible(a,b))continue;
       const separation=vsub(p.a,q.a),depth=p.ra+q.ra-vlen(separation);
       if(depth<=.008)continue;
       const n=unit(separation);if(!n)continue;
       const impulse=armorContactImpulse(vsub(velocities.get(a),velocities.get(b)),n,depth,auditDt);
       delta=vadd(delta,impulse.deltaVelocity);
       if(armorAngular){const lever=vsub(vsub(p.a,vmul(n,p.ra)),pivot);torque=vadd(torque,cross(lever,impulse.deltaVelocity));}
       impulseStats.contacts++;impulseStats.normalImpulse+=impulse.normalImpulse;impulseStats.frictionImpulse+=impulse.frictionImpulse;
      }
      const speed=vlen(delta);if(speed>1.5)delta=vmul(delta,1.5/speed);
      impulses.set(a.mesh,delta);impulseStats.maxVelocityChange=Math.max(impulseStats.maxVelocityChange,vlen(delta));
      if(armorAngular){
       const r=armorAngularStep(angularStates.get(a)??[0,0,0],torque,p.ra,auditDt);angularStates.set(a,r.omega);rotations.set(a.mesh,r);
       angularStats.minMass=Math.min(angularStats.minMass,r.mass);angularStats.maxMass=Math.max(angularStats.maxMass,r.mass);angularStats.maxOmega=Math.max(angularStats.maxOmega,vlen(r.omega));
      }
      previousPartCenters.set(a,[...p.a]);
     }
     stats.armorImpulse=impulseStats;
    }
    function captureArmorPose(){
     const parts=[];
     for(const sample of samples){
      const g=sample.mesh.geometry,p=g.attributes.position,index=g.index;
      const vertices=Array.from({length:p.count},(_,i)=>root.worldToLocal(sample.mesh.localToWorld(new T.Vector3().fromBufferAttribute(p,i))).toArray());
      const triangles=[];
      for(let i=0;i+2<(index?.count??p.count);i+=3)triangles.push([0,1,2].map(j=>vertices[index?index.getX(i+j):i+j]));
      if(triangles.length){
       let base=topology.get(sample);
       if(!base){base=buildArmorBVH(triangles);topology.set(sample,base);}
       parts.push({sample,tree:refitArmorBVH(base,triangles),triangles});
      }
     }
     return parts;
    }
    function meshAudit(parts,budget=100000){
     let eligible=0,visits=0,tests=0,count=0,complete=true;
     for(let i=0;i<parts.length;i++)for(let j=i+1;j<parts.length;j++){
      const a=parts[i],b=parts[j];if(!armorPairEligible(a.sample,b.sample))continue;
      eligible++;const r=armorBVHOverlap(a.tree,b.tree,budget-visits);
      visits+=r.visits;tests+=r.tests;if(r.hit)count++;if(!r.complete)complete=false;
     }
     return {parts:parts.length,triangles:parts.reduce((s,p)=>s+p.triangles.length,0),eligible,visits,tests,count,complete};
    }
    const socketStats=armorSocket?{frames:stats.armorSocket.frames+1,tracked:0,accepted:0,rejected:0,maxTranslation:0,maxRotation:0}:null;
    const beforePose=armorBVH?captureArmorPose():null;
    const beforeMesh=armorBVH?meshAudit(beforePose):null;
    for(const {key,own,mesh,points,restPosition,restRotation} of samples){
     const capsules=armorUsesTrunk(key)?[...trunkCapsules]:[];
     for(const other of proxies){if(own===other.name)continue;
      const [a,b,c]=other.points,[r0,r1,r2,r3]=other.radii;
      capsules.push({a,b,ra:r0,rb:r1},{a:b,b:c,ra:r2,rb:r3});
     }
     const world=points.map(p=>root.worldToLocal(mesh.localToWorld(p.clone())).toArray());
     const sphere=armorPairs?armorPartSphere(world):null;
     if(sphere)for(const {sample:s,proxy} of partProxies){
      if(!armorPairEligible({key,own},s))continue;
      const dist=vlen(vsub(sphere.a,proxy.a));
      if(dist>sphere.ra+proxy.ra+.05)continue;
      capsules.push(proxy);
     }
     let correction=armorOffset(world,capsules,.025,impulses.get(mesh));
     const gpuDirection=gpuDirections.get(mesh);
     let usedGPU=false;
     if(gpuDirection){
      const candidate=armorOffset(world,capsules,.025,gpuDirection);
      // Compare against the current CPU candidate, not a stale snapshot.
      if(candidate.after.count<=correction.after.count&&candidate.after.depth<=correction.after.depth+1e-9&&vlen(vsub(candidate.offset,correction.offset))>1e-6){
       correction=candidate;usedGPU=true;
      }
     }
     if(armorGPUApply){if(usedGPU)stats.armorGPU.appliedParts++;else stats.armorGPU.cpuParts++;}
     const state=armorSocket?(socketStates.get(mesh)??{position:[0,0,0],velocity:[0,0,0],rotation:[0,0,0],angularVelocity:[0,0,0]}):null;
     // Convert socket state to root-space directions using the current
     // parent orientation (translation lengths remain in avatar metres).
     const parentToRoot=armorSocket?root.getWorldQuaternion(new T.Quaternion()).invert().multiply(mesh.parent.getWorldQuaternion(new T.Quaternion())):null;
     const toRoot=v=>new T.Vector3(...v).applyQuaternion(parentToRoot).toArray();
     const toSocket=v=>new T.Vector3(...v).applyQuaternion(parentToRoot.clone().invert()).toArray();
     if(state){
      socketStats.tracked++;
      const next=armorSocketStep(state.position,state.velocity,toSocket(correction.offset),auditDt);
      const offset=toRoot(next.position),check=armorOffset(world.map(p=>vadd(p,offset)),capsules,0).before;
      if(check.count<=correction.before.count&&check.depth<=correction.before.depth+1e-9){
       correction={...correction,offset,after:check};state.position=next.position;state.velocity=next.velocity;socketStats.accepted++;
      }else{
       state.position=toSocket(correction.offset);state.velocity=[0,0,0];socketStats.rejected++;
      }
      socketStats.maxTranslation=Math.max(socketStats.maxTranslation,vlen(correction.offset));
      socketStates.set(mesh,state);
     }
     const distance=vlen(correction.offset);
     if(usedGPU&&distance>1e-6)gpuAcceptedThisAudit++;
     response.beforePairs+=correction.before.count;response.afterPairs+=correction.after.count;
     response.beforeDepth=Math.max(response.beforeDepth,correction.before.depth);response.afterDepth=Math.max(response.afterDepth,correction.after.depth);
     if(distance>0){
      const origin=root.worldToLocal(mesh.getWorldPosition(new T.Vector3()));
      origin.add(new T.Vector3(...correction.offset));
      mesh.position.copy(mesh.parent.worldToLocal(root.localToWorld(origin)));
      response.correctedMeshes++;response.maxOffset=Math.max(response.maxOffset,distance);
     }else mesh.position.copy(restPosition);
     let rotation=rotations.get(mesh);
     if(state){
      const goal=rotation?toSocket(vmul(rotation.axis,rotation.angle)):[0,0,0];
      const next=armorSocketStep(state.rotation,state.angularVelocity,goal,auditDt,.10,18);
      state.rotation=next.position;state.angularVelocity=next.velocity;
      rotation={axis:unit(toRoot(next.position))??[0,1,0],angle:vlen(next.position)};
     }
     if(rotation&&rotation.angle>1e-6){
      angularStats.candidates++;
      const axis=new T.Vector3(...rotation.axis).applyQuaternion(root.getWorldQuaternion(new T.Quaternion())).applyQuaternion(mesh.parent.getWorldQuaternion(new T.Quaternion()).invert()).normalize();
      mesh.quaternion.copy(new T.Quaternion().setFromAxisAngle(axis,rotation.angle).multiply(restRotation));
      mesh.updateWorldMatrix(true,false);
      const rotated=points.map(p=>root.worldToLocal(mesh.localToWorld(p.clone())).toArray());
      const check=armorOffset(rotated,capsules,0).before;
      if(check.count<=correction.after.count&&check.depth<=correction.after.depth+1e-9){
       angularStats.accepted++;angularStats.maxAngle=Math.max(angularStats.maxAngle,rotation.angle);
       response.afterPairs+=check.count-correction.after.count;
       if(socketStats)socketStats.maxRotation=Math.max(socketStats.maxRotation,rotation.angle);
      }else{mesh.quaternion.copy(restRotation);if(state){state.rotation=[0,0,0];state.angularVelocity=[0,0,0];}}
     }
    }
    if(armorPairs){
     root.updateMatrixWorld(true);
     const after=pairAudit(),afterPose=armorBVH?captureArmorPose():null,afterMesh=armorBVH?meshAudit(afterPose):null;
     const accepted=after.count<=beforeParts.count&&after.depth<=beforeParts.depth+1e-8&&(!armorBVH||(beforeMesh.complete&&afterMesh.complete&&afterMesh.count<=beforeMesh.count));
     if(!accepted){
      for(const {mesh,restPosition,restRotation} of samples){mesh.position.copy(restPosition);if(armorAngular)mesh.quaternion.copy(restRotation);}
      if(angularStats){angularStats.accepted=0;angularStats.maxAngle=0;angularStates.clear();}
      if(socketStats){socketStats.rejected+=socketStats.accepted;socketStats.accepted=0;socketStats.maxTranslation=0;socketStats.maxRotation=0;socketStates.clear();}
      if(armorGPUApply){stats.armorGPU.rolledBackParts+=gpuAcceptedThisAudit;gpuAcceptedThisAudit=0;}
      response.correctedMeshes=0;response.maxOffset=0;response.afterPairs=response.beforePairs;response.afterDepth=response.beforeDepth;
     }
     if(armorTemporal){
      const current=accepted?afterPose:beforePose,prior=previousArmorPose,statsT=stats.armorTemporal;
      statsT.frames++;
      if(prior&&prior.length===current.length&&prior.every((p,i)=>p.sample===current[i].sample&&p.triangles.length===current[i].triangles.length)){
       const schedule=armorAdaptive?armorTemporalSchedule(prior.map(p=>p.triangles),current.map(p=>p.triangles)):{samples:[.5],travel:0,limited:false};
       const result=sampleArmorInterval(schedule.samples,(fraction,budget)=>{
        const pose=current.map((p,i)=>{const triangles=interpolateArmorTriangles(prior[i].triangles,p.triangles,fraction);return {sample:p.sample,triangles,tree:refitArmorBVH(topology.get(p.sample),triangles)};});
        return meshAudit(pose,budget);
       });
       statsT.intervals++;statsT.tests=result.tests;statsT.visits=result.visits;
       statsT.midpointPairs=armorAdaptive?null:result.maxPairs;statsT.complete=result.complete;
       statsT.samples=result.samples;statsT.travel=schedule.travel;statsT.limited=schedule.limited;
       statsT.firstContact=result.firstContact;statsT.maxPairs=result.maxPairs;
       if(armorCCD){
        const ccd={intervals:stats.armorCCD.intervals+1,eligible:0,visits:0,tests:0,possible:0,confirmed:0,unknown:false,first:null};
        for(let i=0;i<current.length;i++)for(let j=i+1;j<current.length;j++){
         if(!armorPairEligible(current[i].sample,current[j].sample))continue;
         ccd.eligible++;
         const r=sweptArmorBVH(prior[i].tree,current[i].tree,prior[j].tree,current[j].tree,20000-ccd.visits);
         ccd.visits+=r.visits;ccd.tests+=r.tests;ccd.possible+=r.possible;ccd.confirmed+=r.confirmed;ccd.unknown||=r.unknown;
         if(r.first&&(!ccd.first||r.first[0]<ccd.first[0]))ccd.first=r.first;
        }
        stats.armorCCD=ccd;
       }
      }
      previousArmorPose=current;
     }
     if(armorBVH)stats.armorBVH={frames:stats.armorBVH.frames+1,parts:beforeMesh.parts,triangles:beforeMesh.triangles,eligible:beforeMesh.eligible,visits:beforeMesh.visits+afterMesh.visits,tests:beforeMesh.tests+afterMesh.tests,before:beforeMesh.count,after:accepted?afterMesh.count:beforeMesh.count,complete:beforeMesh.complete&&afterMesh.complete,accepted};
     stats.armorPairs={frames:stats.armorPairs.frames+1,parts:partProxies.length,eligible:beforeParts.eligible,broadphase:beforeParts.broadphase,before:beforeParts.count,after:accepted?after.count:beforeParts.count,beforeDepth:beforeParts.depth,afterDepth:accepted?after.depth:beforeParts.depth,accepted};
    }
    if(angularStats)stats.armorAngular=angularStats;
    if(socketStats)stats.armorSocket=socketStats;
    if(armorGPUApply)stats.armorGPU.acceptedParts+=gpuAcceptedThisAudit;
    stats.armorResponse=response;
   }
   root.updateMatrixWorld(true);
   const trunkAudit={proxyCount:trunkCapsules.length,meshCount:0,sampledVertices:0,penetratingPairs:0,maxDepth:0,frames:(stats.armorTrunk?.frames??0)+1};
   for(const {key,own,mesh,points} of samples){
    const auditTrunk=armorTrunk&&armorUsesTrunk(key);
    if(auditTrunk)trunkAudit.meshCount++;
    for(const p of points){
    const world=root.worldToLocal(mesh.localToWorld(vec.copy(p))).toArray();checked++;
    if(auditTrunk){trunkAudit.sampledVertices++;for(const c of trunkCapsules){const clearance=capsuleClearance(world,c.a,c.b,c.ra,c.rb);if(clearance<-.008){trunkAudit.penetratingPairs++;trunkAudit.maxDepth=Math.max(trunkAudit.maxDepth,-clearance);}}}
    for(const other of proxies){
     if(own===other.name)continue;
     const [a,b,c]=other.points,[r0,r1,r2,r3]=other.radii;
     const clearance=Math.min(capsuleClearance(world,a,b,r0,r1),capsuleClearance(world,b,c,r2,r3));
     if(clearance<-.008){penetrating++;maxDepth=Math.max(maxDepth,-clearance);pairs.add(key+' / '+other.name);}
    }
   }
   }
   if(armorTrunk)stats.armorTrunk=trunkAudit;
   stats.armor={sampledVertices:checked,penetratingPairs:penetrating,maxDepth,candidates:[...pairs],proxyCount:proxies.length,meshCount:samples.length,frames:(stats.armor?.frames??0)+1};
   if(armorLOD){const s=stats.armorLOD;s.audits++;s.lastMs=Math.max(0,performance.now()-auditStart);s.totalMs+=s.lastMs;s.maxMs=Math.max(s.maxMs,s.lastMs);}
  }
 }
 function writeMesh(mesh,data){
  const g=mesh.geometry;
  if(!g.attributes.position){g.setAttribute('position',new T.Float32BufferAttribute(data.positions,3).setUsage(T.DynamicDrawUsage));g.setIndex(data.indices);}
  else{g.attributes.position.array.set(data.positions);g.attributes.position.needsUpdate=true;}
  g.computeVertexNormals();
 }
 update();
 return {group,update,setBudget,dispose,stats,hands:hands.length};
}
// Deterministic facial channels for the QA head; no dependency on frame rate.
export function faceChannels(time,run={},moving=false){
 const t=Number.isFinite(time)?Math.max(0,time):0;
 const cycle=t%4.7,blink=Math.max(0,1-Math.abs(cycle-2.1)/.105);
 const threat=run.fight?.phase==='warn'||run.attack>0;
 const exertion=run.dodge>0||run.guard>0;
 return {blink:Math.max(blink,exertion?.65:0),
  gazeX:threat?0:Math.sin(t*.72)*.0035,
  gazeY:threat?.001:Math.sin(t*.49)*.0015,
  tension:threat?1:exertion?.7:moving?.3:0,
  breath:moving?.5+.5*Math.sin(t*7):.5+.5*Math.sin(t*2.2)};
}
export function smoothFace(current,target,dt){
 const alpha=1-Math.exp(-Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0))*24);
 return Object.fromEntries(Object.keys(target).map(k=>[k,(current[k]??target[k])+((target[k])-(current[k]??target[k]))*alpha]));
}
// Experimental unmasked head blockout. Not a production facial rig.
export function faceBlockout(highDetail=false){
 let rings=[
  [1.235,.057,.055,-.005],[1.29,.062,.059,0],[1.33,.055,.071,.016],
  [1.355,.075,.084,.013],[1.385,.092,.094,.007],[1.415,.103,.104,.001],
  [1.445,.110,.109,-.002],[1.475,.117,.114,-.006],[1.505,.115,.117,-.011],
  [1.535,.110,.117,-.014],[1.565,.107,.114,-.016],[1.595,.105,.110,-.019],
  [1.625,.101,.104,-.021],[1.655,.087,.092,-.023],[1.68,.063,.072,-.024],
  [1.695,.035,.042,-.025],[1.701,.006,.007,-.025]
 ];
 // Interpolate the existing anatomical cross sections with bounded cubic
 // slopes, preserving the original endpoints and avoiding negative radii.
 if(highDetail){
  const source=rings, refined=[];
  for(let i=0;i<source.length-1;i++){
   const a=source[Math.max(0,i-1)],b=source[i],c=source[i+1],d=source[Math.min(source.length-1,i+2)];
   for(let j=0;j<4;j++){
    const u=j/4;
    refined.push(b.map((v,k)=>{
     if(k===0)return v+(c[k]-v)*u;
     const value=.5*((2*v)+(-a[k]+c[k])*u+(2*a[k]-5*v+4*c[k]-d[k])*u*u+(-a[k]+3*v-3*c[k]+d[k])*u*u*u);
     return Math.max(Math.min(v,c[k]),Math.min(Math.max(v,c[k]),value));
    }));
   }
  }
  refined.push(source.at(-1));rings=refined;
 }
 const n=highDetail?128:64,positions=[],indices=[];
 const bell=(x,c,s)=>Math.exp(-(((x-c)/s)**2));
 for(const [y,w,d,offset] of rings){
  for(let i=0;i<n;i++){
   const angle=2*Math.PI*i/n,x=Math.sin(angle)*w,front=Math.cos(angle);
   const mask=Math.max(0,front)**4,abs=Math.abs(x);
   const nose=.035*bell(abs,0,.021)*bell(y,1.483,.037)+.014*bell(abs,0,.014)*bell(y,1.517,.05);
   const sockets=-.016*bell(abs,.046,.026)*bell(y,1.514,.019);
   const brow=.011*bell(abs,.047,.034)*bell(y,1.544,.014);
   const cheek=.012*bell(abs,.079,.025)*bell(y,1.474,.028);
   const lips=.011*bell(abs,0,.042)*bell(y,1.423,.012);
   const chin=.008*bell(abs,0,.046)*bell(y,1.37,.014);
   const detail=highDetail?(
    .009*bell(abs,.015,.013)*bell(y,1.466,.011)
    -.007*bell(abs,.017,.010)*bell(y,1.457,.006)
    -.005*bell(abs,0,.008)*bell(y,1.445,.010)
    -.004*bell(abs,.039,.015)*bell(y,1.419,.006)
    +.004*bell(abs,.075,.027)*bell(y,1.407,.021)
    -.004*bell(abs,.055,.022)*bell(y,1.489,.007)
   ):0;
   positions.push(x,y,offset+d*front+mask*(nose+sockets+brow+cheek+lips+chin+detail));
  }
 }
 for(let j=0;j<rings.length-1;j++)for(let i=0;i<n;i++){
  const a=j*n+i,b=j*n+(i+1)%n;indices.push(a,b,a+n,b,b+n,a+n);
 }
 const top=positions.length/3;positions.push(0,rings.at(-1)[0],-.025);
 const bottom=positions.length/3;positions.push(0,rings[0][0],-.005);
 for(let i=0;i<n;i++){
  const k=(rings.length-1)*n+i,q=(rings.length-1)*n+(i+1)%n;
  indices.push(top,k,q,bottom,(i+1)%n,i);
 }
 return {positions,indices,rings:rings.length,segments:n};
}
// Review-only, bounded hair motion. Exponential response avoids unstable
// spring integration on slow mobile frames; roots always stay fixed.
export function hairResponse(previous,dt,time,moving,run={}){
 const step=Number.isFinite(dt)?Math.max(0,Math.min(.1,dt)):0;
 const phase=Number.isFinite(time)?time:0;
 const target=run.dodge>0?.85:run.attack>0?.6:moving?.42:0;
 const wind=Math.sin(phase*5)*.12;
 const bounded=Math.max(-1,Math.min(1,target+wind));
 const start=Number.isFinite(previous)?Math.max(-1,Math.min(1,previous)):0;
 return start+(bounded-start)*(1-Math.exp(-step*8));
}
export function hairLockPoint(i,u,v,motion){
 const q=Math.max(0,Math.min(1,v)),s=Math.max(-1,Math.min(1,motion));
 const x=-.086+i*.021,spread=.022*(1-q)+.0015;
 return [x-.055*q+.022*q*q+u*spread+s*.019*q*q,
  1.665+(i%3)*.006+.035*Math.sin(Math.PI*q)-.035*q*q,
  -.068+.19*q-.018*s*q*q+.009*(1-u*u)*Math.sin(Math.PI*q)];
}
// Deterministic subtle complexion variation; linear RGB multipliers, not
// baked lighting or photographic texture. Material remains nonmetallic.
export function skinTone(x,y,z){
 const g=(v,c,w)=>Math.exp(-(((v-c)/w)**2));
 const cheek=g(Math.abs(x),.072,.036)*g(y,1.472,.043)*Math.max(0,Math.min(1,z/.08));
 const beard=g(y,1.379,.040)*Math.max(0,Math.min(1,z/.08));
 const grain=Math.sin(x*931+y*653+z*347)*.012;
 return [1+grain+.025*cheek-.045*beard,1+grain-.080*cheek-.035*beard,1+grain-.055*cheek-.015*beard];
}
// Small deterministic data maps: no external assets or shader injection.
export function faceMicroHeight(kind,u,v){
 const tau=2*Math.PI;
 const grain=Math.sin(tau*(17*u+23*v))*.5+Math.cos(tau*(31*u-13*v))*.5;
 const value=kind==='skin'?.5+.09*grain:kind==='hair'?.5+.17*Math.cos(tau*(23*u+v))+.04*grain:.5+.08*grain;
 return Math.max(0,Math.min(1,value));
}
function faceDetailTexture(T,kind){
 const size=128,data=new Uint8Array(size*size*4);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const h=Math.round(255*faceMicroHeight(kind,x/size,y/size)),i=(y*size+x)*4;
  data[i]=data[i+1]=data[i+2]=h;data[i+3]=255;
 }
 const map=new T.DataTexture(data,size,size,T.RGBAFormat);
 map.wrapS=map.wrapT=T.RepeatWrapping;map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter;map.generateMipmaps=true;map.needsUpdate=true;
 return map;
}
// Four independent, bounded facial blendshape weights. Speech input is
// normalized viseme weights, not audio recognition or phoneme generation.
export function faceRigWeights(state={},speech={}){
 const clamp=x=>Math.max(0,Math.min(1,Number.isFinite(x)?x:0));
 const tension=clamp(state.tension),breath=clamp(state.breath);
 return {jawOpen:Math.min(1,.08+.15*breath+.12*tension+.7*clamp(speech.open)),
  lipRound:clamp(speech.round),browTension:tension,eyeSquint:Math.max(clamp(state.blink),.35*tension)};
}
export function faceRigDeltas(positions){
 const out=Object.fromEntries(['jawOpen','lipRound','browTension','eyeSquint'].map(k=>[k,new Float32Array(positions.length)]));
 const bell=(x,c,w)=>Math.exp(-(((x-c)/w)**2));
 for(let i=0;i<positions.length;i+=3){
  const [x,y,z]=positions.slice(i,i+3),s=Math.abs(x),front=Math.max(0,Math.min(1,z/.075));
  const jaw=bell(y,1.379,.047)*bell(s,0,.10)*front;
  const lip=bell(y,1.423,.014)*bell(s,0,.05)*front;
  const brow=bell(y,1.544,.018)*bell(s,.047,.029)*front;
  const lid=bell(y,1.514,.018)*bell(s,.046,.025)*front;
  out.jawOpen[i+1]=-.014*jaw;out.jawOpen[i+2]=-.003*jaw;
  out.lipRound[i]=-.22*x*lip;out.lipRound[i+2]=.006*lip;
  out.browTension[i+1]=-.005*brow;out.browTension[i+2]=.003*brow;
  out.eyeSquint[i+1]=-.18*(y-1.514)*lid;
 }
 return out;
}
// Bounded damped response in head-local space. Substeps are independent
// of render FPS; this is not a world-space strand dynamics solver.
export function groomMotion(previous,dt,target){
 const limit=x=>Math.max(-1,Math.min(1,Number.isFinite(x)?x:0));
 let x=limit(previous?.x),v=Number.isFinite(previous?.v)?Math.max(-8,Math.min(8,previous.v)):0;
 const elapsed=Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0)),n=Math.max(1,Math.ceil(elapsed*120)),h=elapsed/n;
 for(let i=0;i<n;i++){
  v+=(80*(limit(target)-x)-15*v)*h;
  v=Math.max(-8,Math.min(8,v));const next=x+v*h;
  x=limit(next);if(x!==next)v=0;
 }
 return {x,v};
}
// Three staggered layers of tapered cards, rooted on the existing scalp.
// Only a conservative head-local ellipsoid is used for collision clearance.
export function groomPoint(i,u,v,motion=0){
 const layer=Math.floor(i/9),strand=i%9,q=Math.max(0,Math.min(1,v));
 const p=hairLockPoint(strand,u*.48,q,motion);
 p[0]+=(layer-1)*.007+.006*Math.sin(q*Math.PI)*(layer-1);
 p[1]+=layer*.004+.007*Math.sin(Math.PI*q)*(1-u*u);
 p[2]-=layer*.012;
 if(q>0){
  const c=[0,1.56,-.02],r=[.112,.135,.116],rel=p.map((x,k)=>(x-c[k])/r[k]),len=Math.hypot(...rel);
  if(len>1e-8&&len<1){const w=Math.min(1,q*12);for(let k=0;k<3;k++)p[k]+=(c[k]+(p[k]-c[k])/len-p[k])*w;}
 }
 return p;
}
// Nape cards extend beyond the short front groom. Their roots stay on the
// scalp; the ends respond to the same bounded head-local motion state.
export function napeGroomPoint(i,u,v,motion=0){
 const q=Math.max(0,Math.min(1,v)),s=Math.max(-1,Math.min(1,motion));
 const theta=(i/11-.5)*2.1,x=Math.sin(theta)*(.087+.028*q),z=-.025-Math.cos(theta)*(.097+.031*q);
 return [x+u*(.014*(1-q)+.002)+s*.027*q*q,1.655-.39*q,z-.025*Math.sin(Math.PI*q)-s*.012*q*q];
}
// Project a free hair point against bone-following capsules. A fixed number
// of iterations bounds the cost. Exact-centre contacts have a stable fallback.
export function projectHairCapsules(point,capsules){
 const p=[...point];let contacts=0;
 for(let pass=0;pass<3;pass++)for(const {a,b,radius} of capsules){
  const axis=b.map((v,k)=>v-a[k]),length=axis.reduce((s,v)=>s+v*v,0);
  const u=length>1e-12?Math.max(0,Math.min(1,axis.reduce((s,v,k)=>s+v*(p[k]-a[k]),0)/length)):0;
  const c=a.map((v,k)=>v+axis[k]*u),delta=p.map((v,k)=>v-c[k]),distance=Math.hypot(...delta);
  if(distance>=radius)continue;
  const normal=distance>1e-8?delta.map(v=>v/distance):Math.abs(axis[2])<.8*Math.sqrt(length)||length<1e-12?[0,0,-1]:[1,0,0];
  for(let k=0;k<3;k++)p[k]=c[k]+normal[k]*(radius+1e-5);
  contacts++;
 }
 return {point:p,contacts};
}
function makeHeadCandidate(T,highDetail=false,lookdev=false,facialRig=false,hairGroom=false,hairCollision=false){
 const head=new T.Group();head.name=highDetail?'QA / refined anatomical head':'QA / unmasked anatomy blockout';
 const skin=new T.MeshStandardMaterial({color:0xb77c60,metalness:0,roughness:.62});
 const lips=new T.MeshStandardMaterial({color:0x8a4d44,roughness:.72});
 const dark=new T.MeshStandardMaterial({color:0x3f211c,roughness:.75});
 const hair=new T.MeshStandardMaterial({color:0x52281d,roughness:.72});
 const white=new T.MeshStandardMaterial({color:0xe5d6cb,roughness:.45});
 const iris=new T.MeshStandardMaterial({color:0x703b27,roughness:.35});
 const cornea=lookdev?new T.MeshPhysicalMaterial({color:0xffffff,metalness:0,roughness:.12,transparent:true,opacity:.13,depthWrite:false,clearcoat:1,clearcoatRoughness:.08}):null;
 const skinMap=lookdev?faceDetailTexture(T,'skin'):null,hairMap=lookdev?faceDetailTexture(T,'hair'):null;
 if(lookdev){skin.bumpMap=skinMap;skin.bumpScale=.0012;hair.bumpMap=hairMap;hair.bumpScale=.0018;white.roughness=.31;iris.roughness=.24;lips.roughness=.48;}
 const pupil=new T.MeshStandardMaterial({color:0x170e0b,roughness:.34});
 const {positions,indices}=faceBlockout(highDetail),geo=new T.BufferGeometry();
 head.userData.meshStats={highDetail,lookdev,textureCount:lookdev?2:0,corneas:0,vertices:positions.length/3,triangles:indices.length/3,facialRig,morphTargets:0,rigFrames:0,maxJawOpen:0,hairGroom,hairCards:0,hairVertices:0,hairFrames:0,maxHairMotion:0,hairCollision,hairColliders:0,hairCollisionFrames:0,hairContacts:0};
 geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));geo.setIndex(indices);geo.computeVertexNormals();
 if(lookdev){const uv=[];for(let i=0;i<positions.length;i+=3)uv.push(positions[i]*22,positions[i+1]*22);geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));}
 const colors=[];
 for(let k=0;k<positions.length;k+=3)colors.push(...skinTone(positions[k],positions[k+1],positions[k+2]));
 geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
 const complexion=skin.clone();complexion.vertexColors=true;
 const morphs=facialRig?faceRigDeltas(positions):null;
 if(morphs){
  geo.morphTargetsRelative=true;
  geo.morphAttributes.position=Object.entries(morphs).map(([name,delta])=>{const attr=new T.BufferAttribute(delta,3);attr.name=name;return attr;});
 }
 const mesh=new T.Mesh(geo,complexion);head.add(mesh);
 head.userData.meshStats.morphTargets=mesh.morphTargetInfluences?.length??0;
 const sphere=new T.SphereGeometry(1,highDetail?40:24,highDetail?24:16);
 const oval=(name,material,x,y,z,sx,sy,sz)=>{
  const o=new T.Mesh(sphere,material);o.name=name;o.position.set(x,y,z);o.scale.set(sx,sy,sz);head.add(o);return o;
 };
 const eyes=[];
 for(const s of [-1,1]){
  oval('Ear',skin,s*.107,1.484,-.006,.017,.034,.021);
  const globe=oval('Eye',white,s*.045,1.514,.092,.027,.009,.012);
  const eyeIris=oval('Iris',iris,s*.045,1.514,.103,.007,.007,.003);
  const eyePupil=oval('Pupil',pupil,s*.045,1.514,.105,.003,.004,.0015);
  const brow=oval('Brow',dark,s*.048,1.539,.097,.031,.004,.009);brow.rotation.z=s*.13;
  const lid=oval('Eyelid',skin,s*.045,1.514,.108,.027,.009,.003);
  const gloss=cornea?oval('Corneal reflection',cornea,s*.045,1.514,.105,.010,.008,.004):null;
  if(gloss){gloss.castShadow=false;head.userData.meshStats.corneas++;}
  lid.visible=false;eyes.push({s,globe,eyeIris,eyePupil,brow,lid,gloss});
  oval('Nostril',dark,s*.013,1.469,.119,.006,.003,.004);
 }
 const upper=oval('Upper lip',lips,0,1.425,.104,.030,.004,.006);
 const lower=oval('Lower lip',lips,0,1.418,.104,.028,.004,.006);
 oval('Scalp',hair,0,1.627,-.028,.110,.081,.111);
 const locks=[],strandMat=hair.clone();strandMat.side=T.DoubleSide;strandMat.roughness=.55;
 const cardCount=hairGroom?(hairCollision?39:27):9,rows=hairGroom?18:12,point=hairGroom?(i,u,v,m)=>i<27?groomPoint(i,u,v,m):napeGroomPoint(i-27,u,v,m):hairLockPoint;
 // Batch every card into one dynamic geometry to avoid extra draw calls.
 const g=new T.BufferGeometry(),p=[],hairIndices=[],uv=[];
 for(let i=0;i<cardCount;i++){
  const base=p.length/3;
  for(let j=0;j<=rows;j++)for(let k=0;k<=4;k++){p.push(...point(i,k/2-1,j/rows,0));uv.push(k/4,j/rows);}
  for(let j=0;j<rows;j++)for(let k=0;k<4;k++){const a=base+j*5+k;hairIndices.push(a,a+1,a+5,a+1,a+6,a+5);}
 }
 if(lookdev)g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
 g.setAttribute('position',new T.Float32BufferAttribute(p,3).setUsage(T.DynamicDrawUsage));g.setIndex(hairIndices);g.computeVertexNormals();
 const lock=new T.Mesh(g,strandMat);lock.name='QA / batched swept hair cards';lock.frustumCulled=false;head.add(lock);locks.push(lock);
 head.userData.meshStats.hairCards=cardCount;head.userData.meshStats.hairVertices=p.length/3;
 head.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}});
 let state=faceChannels(0),hairMotion=0,groom={x:0,v:0};
 head.userData.stepFace=(time,dt,run,moving,capsules=[])=>{
  state=smoothFace(state,faceChannels(time,run,moving),dt);
  hairMotion=hairResponse(hairMotion,dt,time,moving,run);
  if(hairGroom){groom=groomMotion(groom,dt,hairMotion);head.userData.meshStats.hairFrames++;head.userData.meshStats.maxHairMotion=Math.max(head.userData.meshStats.maxHairMotion,Math.abs(groom.x));}
  const attr=lock.geometry.attributes.position,motion=hairGroom?groom.x:hairMotion;
  let contacts=0;
  for(let i=0;i<cardCount;i++)for(let j=0;j<=rows;j++)for(let k=0;k<=4;k++){
   let p=point(i,k/2-1,j/rows,motion);
   if(hairCollision&&j>0&&i>=27&&capsules.length){const hit=projectHairCapsules(p,capsules);p=hit.point;contacts+=hit.contacts;}
   attr.setXYZ(i*(rows+1)*5+j*5+k,...p);
  }
  if(hairCollision){head.userData.meshStats.hairColliders=capsules.length;head.userData.meshStats.hairCollisionFrames++;head.userData.meshStats.hairContacts+=contacts;}
  attr.needsUpdate=true;lock.geometry.computeVertexNormals();
  const {blink,gazeX,gazeY,tension,breath}=state;
  const weights=facialRig?faceRigWeights(state,run.viseme):null;
  if(weights&&mesh.morphTargetDictionary){
   for(const [name,value] of Object.entries(weights))mesh.morphTargetInfluences[mesh.morphTargetDictionary[name]]=value;
   head.userData.meshStats.rigFrames++;
   head.userData.meshStats.maxJawOpen=Math.max(head.userData.meshStats.maxJawOpen,weights.jawOpen);
   head.userData.meshStats.weights=weights;
  }
  for(const {s,globe,eyeIris,eyePupil,brow,lid,gloss} of eyes){
   const aperture=Math.max(.05,1-blink);
   globe.scale.y=.009*aperture;
   eyeIris.scale.y=.007*aperture;eyePupil.scale.y=.004*aperture;
   for(const o of [eyeIris,eyePupil]){o.position.x=s*.045+gazeX;o.position.y=1.514+gazeY*aperture;o.visible=blink<.82;}
   if(gloss){gloss.position.x=eyeIris.position.x;gloss.position.y=eyeIris.position.y;gloss.scale.y=.008*aperture;gloss.visible=blink<.82;}
   lid.visible=blink>.12;lid.scale.y=.009*blink;lid.position.y=1.523-.009*blink;
   brow.rotation.z=s*(.13+.15*tension);brow.position.y=1.539-.003*tension;
  }
  upper.scale.x=.030*(1-.08*tension);
  lower.scale.x=.028*(1-.08*tension);
  lower.position.y=1.418-.002*breath-.002*tension-(weights?.jawOpen??0)*.008;
  if(weights){upper.scale.x*=1-.18*weights.lipRound;lower.scale.x*=1-.18*weights.lipRound;}
 };
 return head;
}
// PBR tuning for each material in the original wardrobe export.
const profiles={
 '01':[.56,.38,.70],'02':[.42,.30,.72],'03':[.82,.43,.64],
 '04':[.75,.37,.78],'05':[0,.79,.16],'06':[.04,.57,.24],
 '07':[.15,.34,.35],'08':[.88,.25,.86],'09':[0,.86,.13]
};
export function wardrobeProfile(name){
 const p=profiles[String(name??'').slice(0,2)];
 return Array.isArray(p)?{metalness:p[0],roughness:p[1],reflection:p[2]}:null;
}
// Gear variants retain the calibrated blade silhouette and existing skeleton.
const equipmentLooks=Object.freeze({
 'fang-blade':Object.freeze({slot:'weapon',rarity:'uncommon',metal:0xa9c0a2,trim:0x648d68,leather:0x554331,gem:0x8be1a4,emissive:0x255c38,trail:0x8ee1a1,glow:.28,roughness:.34,accent:.021}),
 'core-blade':Object.freeze({slot:'weapon',rarity:'rare',metal:0xc1d7ee,trim:0x526f9f,leather:0x333c50,gem:0x76baff,emissive:0x2459ad,trail:0x79bfff,glow:.55,roughness:.24,accent:.03}),
 'hide-armor':Object.freeze({slot:'armor',rarity:'uncommon',metal:0x73624e,trim:0x91744f,leather:0x63432e,gem:0x819b65,emissive:0x182b1b,trail:null,glow:.08,roughness:.83,accent:0})
});
export function equipmentLook(id,slot){
 const p=typeof id==='string'&&Object.hasOwn(equipmentLooks,id)?equipmentLooks[id]:null;
 return p&&p.slot===slot?{...p}:null;
}
export function equipmentSurface(name,look){
 if(!look)return null;
 const prefix=String(name??'').slice(0,2);
 if(!['01','02','03','04','05','06','07','08','09'].includes(prefix))return null;
 const fabric=['05','06','09'].includes(prefix),gem=prefix==='07',leather=fabric||look.slot==='armor';
 return {color:gem?look.gem:fabric?look.leather:['02','04'].includes(prefix)?look.trim:look.metal,metalness:gem?.22:leather?.05:.76,roughness:gem?.28:leather?.83:look.roughness,emissive:gem?look.emissive:0,glow:gem?look.glow:0};
}
// Deterministic tiled micro-height. No external textures or network fetches.
export function wardrobeMicroHeight(kind,u,v){
 const tau=2*Math.PI;
 const noise=(Math.sin(tau*(u*7+v*11))*.5+Math.cos(tau*(u*13-v*5))*.5);
 const weave=Math.sin(tau*u*16)*Math.sin(tau*v*16);
 const grain=Math.sin(tau*(u*21+v*3))*.55+Math.sin(tau*(v*19-u*2))*.45;
 const h=kind==='fabric'?.5+.17*weave+.045*noise:kind==='leather'?.5+.12*grain+.06*noise:.5+.07*noise+.055*Math.sin(tau*(u*23+v*2));
 return Math.max(0,Math.min(1,h));
}
function makeWardrobeMicro(T){
 const maps=new Map(),size=64;
 function get(kind){
  if(maps.has(kind))return maps.get(kind);
  const data=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
   const h=wardrobeMicroHeight(kind,x/size,y/size),i=(y*size+x)*4;
   data[i]=data[i+1]=data[i+2]=Math.round(h*255);data[i+3]=255;
  }
  const tex=new T.DataTexture(data,size,size,T.RGBAFormat);
  tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter;
  tex.generateMipmaps=true;tex.needsUpdate=true;maps.set(kind,tex);return tex;
 }
 return {get,maps};
}
// Planar local-coordinate UV fallback for the current unwrapped wardrobe.
// Existing authored UVs are preserved; replace the fallback with proper
// unwraps when the production meshes arrive.
function ensureWardrobeUV(T,geo){
 if(geo.attributes.uv)return false;
 geo.computeBoundingBox();
 const span=geo.boundingBox.getSize(new T.Vector3()).toArray();
 const axes=[0,1,2].sort((a,b)=>span[b]-span[a]);
 const p=geo.attributes.position,uv=new Float32Array(p.count*2);
 for(let i=0;i<p.count;i++){
  const v=[p.getX(i),p.getY(i),p.getZ(i)];
  uv[i*2]=v[axes[0]]*18;uv[i*2+1]=v[axes[1]]*18;
 }
 geo.setAttribute('uv',new T.BufferAttribute(uv,2));return true;
}
// Character-local reflection map; generated once, without external HDRI.
export function createWarriorReflection(T,renderer){
 const stage=new T.Scene();stage.background=new T.Color(0x555d61);
 const geometry=new T.PlaneGeometry(1,1),mats=[];
 const cards=[
  [[-3,4,2],[5,4],0xffdfb4,2.1],
  [[3,2,-3],[3,5],0x91c7d2,1.4],
  [[0,5,0],[5,3],0xd5e5ea,1.1],
  [[0,-3,0],[6,6],0x45534b,.4]
 ];
 for(const [pos,size,tint,strength] of cards){
  const mat=new T.MeshBasicMaterial({color:new T.Color(tint).multiplyScalar(strength),side:T.DoubleSide});mats.push(mat);
  const card=new T.Mesh(geometry,mat);card.position.set(...pos);card.scale.set(...size,1);card.lookAt(0,0,0);stage.add(card);
 }
 const pmrem=new T.PMREMGenerator(renderer);
 try{return pmrem.fromScene(stage,.06,.1,20);}
 finally{pmrem.dispose();geometry.dispose();for(const mat of mats)mat.dispose();}
}
// Review-only additive hit reaction, preserving the authored locomotion clips.
export function impactPose(impact,age,run={}){
 const duration=impact?.guarded?.18:.32;
 if(!impact||impact.lethal||run.dodge>0||!Number.isFinite(age)||age<=0||age>=duration)return {pitch:0,roll:0,head:0};
 const u=age/duration;
 // Fast onset followed by smooth recovery.
 const w=u<.18?Math.sin(Math.PI*.5*u/.18):Math.cos(Math.PI*.5*(u-.18)/.82)**2;
 const amount=(impact.guarded?.45:1)*(run.attack>0?.35:1);
 return {pitch:-.18*w*amount,roll:.055*w*amount,head:.10*w*amount};
}
// Additive anticipation and follow-through on top of the authored sword clip.
export function comboStrikePose(remaining,index=1){
 const zero={pitch:0,yaw:0,roll:0,head:0};
 if(!Number.isFinite(remaining)||remaining<=0||remaining>=.28||![1,2,3].includes(index))return zero;
 const u=1-remaining/.28;
 const envelope=Math.sin(Math.PI*u)**2;
 const sweep=Math.sin(2*Math.PI*u)*envelope;
 const direction=index===2?-1:1,heavy=index===3?1.35:1;
 return {pitch:(index===3?.16:.07)*envelope,
  yaw:direction*.20*heavy*sweep,roll:direction*.075*heavy*envelope,
  head:-direction*.055*envelope};
}
// Local-space weight transfer, in metres/radians; zero at clip boundaries.
export function combatWeightTransfer(remaining,index=1){
 const zero={x:0,y:0,z:0,yaw:0,roll:0};
 if(!Number.isFinite(remaining)||remaining<=0||remaining>=.28||![1,2,3].includes(index))return zero;
 const u=1-remaining/.28, w=Math.sin(Math.PI*u)**2;
 const sign=index===2?-1:1, heavy=index===3?1.35:1;
 return {x:sign*.024*w,y:-.027*heavy*w,z:.035*heavy*w,
  yaw:sign*.11*w,roll:-sign*.035*w};
}
function makeFullBodyCombat(T,root,model){
 const hips=model.getObjectByName('Hips');
 const chain=(names,side)=>names.map(n=>model.getObjectByName(n+side)??model.getObjectByName(n+'.'+side));
 const limbs=[chain(['UpperLeg','LowerLeg','Foot'],'L'),chain(['UpperLeg','LowerLeg','Foot'],'R'),
  chain(['UpperArm','LowerArm','Palm'],'R')];
 if(!hips?.isBone||!limbs.every(c=>c.every(b=>b?.isBone)))return null;
 const bones=[...new Set([hips,...limbs.flat()])];
 let saved=null;
 const stats={active:false,frames:0,maxResidual:0};
 const world=b=>b.getWorldPosition(new T.Vector3());
 function restore(){
  if(!saved)return;
  for(const [b,p,q] of saved){b.position.copy(p);b.quaternion.copy(q);}
  saved=null;root.updateMatrixWorld(true);
 }
 function update(run,index,moving){
  const pose=run.dodge>0||run.guard>0||!run.blade||moving?combatWeightTransfer(0):combatWeightTransfer(run.attack,index||1);
  stats.active=false;stats.pose=pose;stats.limbs=[];
  if(!Object.values(pose).some(v=>Math.abs(v)>1e-7))return;
  root.updateMatrixWorld(true);
  const targets=limbs.map(c=>({p:world(c[2]),q:c[2].getWorldQuaternion(new T.Quaternion())}));
  saved=bones.map(b=>[b,b.position.clone(),b.quaternion.clone()]);
  const origin=hips.parent.worldToLocal(root.localToWorld(new T.Vector3()));
  const shifted=hips.parent.worldToLocal(root.localToWorld(new T.Vector3(pose.x,pose.y,pose.z)));
  hips.position.add(shifted.sub(origin));
  hips.quaternion.multiply(new T.Quaternion().setFromEuler(new T.Euler(0,pose.yaw,pose.roll))).normalize();
  root.updateMatrixWorld(true);
  for(let i=0;i<limbs.length;i++){
   const [upper,lower,end]=limbs[i],before=targets[i];
   // Preserve authored foot positions, and partially retain the authored
   // sword-hand trajectory. This is not a ground-lock or two-hand solver.
   const target=i===2?world(end).lerp(before.p,.65):before.p.clone();
   const solved=solveTwoBone(...limbs[i].map(b=>world(b).toArray()),target.toArray());
   if(!solved)continue;
   alignBone(T,upper,lower,solved.knee);alignBone(T,lower,end,solved.ankle);
   end.quaternion.copy(end.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(before.q)).normalize();
   end.updateWorldMatrix(false,true);
   const residual=world(end).distanceTo(new T.Vector3(...solved.ankle));
   stats.limbs.push({name:['leftFoot','rightFoot','swordHand'][i],clamped:solved.clamped,residual});
   stats.maxResidual=Math.max(stats.maxResidual,residual);
  }
  stats.active=true;stats.frames++;
 }
 return {restore,update,stats};
}
function makeCombatReview(T,root,model){
 const chest=model.getObjectByName('Torso'),head=model.getObjectByName('Head');
 if(!chest?.isBone||!head?.isBone)return null;
 let seen=null,age=0,saved=null;const stats={};
 function restore(){if(saved){chest.quaternion.copy(saved[0]);head.quaternion.copy(saved[1]);saved=null;root.updateMatrixWorld(true);}}
 function update(run,dt,comboIndex=0){
  if(run.impact!==seen){seen=run.impact;age=0;}
  age+=Math.max(0,Math.min(.1,dt));
  const hit=impactPose(seen,age,run);
  const strike=run.dodge>0||run.guard>0?comboStrikePose(0):comboStrikePose(run.attack,comboIndex);
  const pose={pitch:hit.pitch+strike.pitch,yaw:strike.yaw,roll:hit.roll+strike.roll,head:hit.head+strike.head};
  const active=Object.values(pose).some(v=>Math.abs(v)>1e-7);
  Object.assign(stats,pose,{active,age:seen?age:0,comboIndex,strike});
  if(!active)return;
  saved=[chest.quaternion.clone(),head.quaternion.clone()];
  chest.quaternion.multiply(new T.Quaternion().setFromEuler(new T.Euler(pose.pitch,pose.yaw,pose.roll))).normalize();
  head.quaternion.multiply(new T.Quaternion().setFromEuler(new T.Euler(pose.head,-pose.yaw*.24,0))).normalize();
  root.updateMatrixWorld(true);
 }
 return {restore,update,stats};
}
// Split a long render frame into bounded animation samples, preserving its
// total elapsed time. This is a pose sampling budget, not extra game ticks.
export function strikeSampleSteps(dt,enabled=true){
 const elapsed=Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0));
 const count=enabled?Math.max(1,Math.min(6,Math.ceil(elapsed*60-1e-9))):1;
 return Array(count).fill(elapsed/count);
}
// Speed-based playback of existing Run clip; no new clip or motion database.
export function locomotionRate(speed){
 return Math.max(.35,Math.min(1.35,.35+Math.max(0,Number.isFinite(speed)?speed:0)/6));
}
// One-shot animation durations match rules.mjs, not the original FBX FPS.
export function avatarMotion(run,moving){
 if(run.dodge>.0)return {name:'Roll',duration:.55};
 if(run.attack>.0)return {name:'Run_swordAttack',duration:.28};
 return {name:moving?'Run':'Idle',duration:null};
}
// A queued strike may restart the same clip. Do not fade that clip from zero:
// there is no distinct outgoing pose to blend against on a same-action restart.
export function transitionAvatarAction(current,next,motion,T,restart=false){
 if(!next||next===current&&!restart)return current;
 const {name,duration}=motion,changed=next!==current,fade=duration?.045:.12;
 if(changed)current?.fadeOut(fade);
 next.reset();next.enabled=true;next.setEffectiveWeight(1);
 next.setLoop(duration?T.LoopOnce:T.LoopRepeat,duration?1:Infinity);
 next.clampWhenFinished=Boolean(duration);
 if(duration)next.setDuration(duration);else next.setEffectiveTimeScale(name==='Run'?1.35:1);
 if(changed&&current)next.fadeIn(fade);
 next.play();return next;
}
export function capePoint(u,v,time,drive){
 const flutter=(Math.sin(u*8+v*3-time*4.2)*(.023+.06*v)+drive*.14)*v;
 return [u*(.285+.18*v),1.284-.83*v+.08*u*u*v,-.21-.20*v+flutter];
}
// Local-space position-based cloth prototype. Fixed time steps and a bounded
// constraint budget keep slow frames from injecting unbounded energy.
export function createCapeCloth(cols=17,rows=21){
 const rest=[],points=[],prior=[],edges=[];
 const fixed=i=>i<cols;
 for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
  const u=i/(cols-1)*2-1,v=j/(rows-1);
  const p=[u*(.285+.18*v),1.284-.83*v+.08*u*u*v,-.21-.20*v];
  rest.push(p);points.push([...p]);prior.push([...p]);
 }
 const add=(i,j,stiffness)=>edges.push([i,j,vlen(vsub(rest[i],rest[j])),stiffness]);
 for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
  const k=j*cols+i;
  if(i+1<cols)add(k,k+1,1);
  if(j+1<rows)add(k,k+cols,1);
  if(i+1<cols&&j+1<rows){add(k,k+cols+1,.65);add(k+1,k+cols,.65);}
  if(i+2<cols)add(k,k+2,.18);
  if(j+2<rows)add(k,k+cols*2,.18);
 }
 let accumulator=0,simTime=0,steps=0;
 const h=1/120;
 function reset(){for(let i=0;i<points.length;i++){points[i].splice(0,3,...rest[i]);prior[i].splice(0,3,...rest[i]);}accumulator=0;simTime=0;steps=0;}
 function substep(drive,acceleration){
  simTime+=h;steps++;
  for(let i=cols;i<points.length;i++){
   const p=points[i],old=prior[i],v=Math.floor(i/cols)/(rows-1);
   const wind=-drive*5.5+Math.sin(simTime*4.2+i*.12)*1.3*v;
   for(let k=0;k<3;k++){
    const x=p[k],force=k===0?-acceleration[0]*.7:k===1?-9.81:wind-acceleration[2]*.7;
    p[k]+= (p[k]-old[k])*.975+force*h*h;old[k]=x;
   }
  }
  for(let pass=0;pass<5;pass++){
   for(const [i,j,len,stiff] of edges){
    const a=points[i],b=points[j],dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2],d=Math.hypot(dx,dy,dz);
    const wa=fixed(i)?0:1,wb=fixed(j)?0:1;
    if(d<1e-8||wa+wb===0)continue;
    const s=(d-len)/d*stiff/(wa+wb);
    a[0]+=dx*s*wa;a[1]+=dy*s*wa;a[2]+=dz*s*wa;
    b[0]-=dx*s*wb;b[1]-=dy*s*wb;b[2]-=dz*s*wb;
   }
   // Approximate back clearance, not animated mesh/body collision.
   for(let i=cols;i<points.length;i++)points[i][2]=Math.min(-.17,points[i][2]);
  }
 }
 function advance(dt,drive=0,acceleration=[0,0,0]){
  const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,Number.isFinite(x)?x:0));
  accumulator+=clamp(dt,0,.05);
  const accel=acceleration.map(x=>clamp(x,-20,20));
  let n=0;while(accumulator+1e-10>=h&&n<6){substep(clamp(drive,0,1),accel);accumulator-=h;n++;}
  if(n===6)accumulator=Math.max(0,Math.min(h,accumulator));
  return n;
 }
 function stats(){
  let stretch=0;
  for(const [i,j,len,stiff] of edges)if(stiff===1)stretch=Math.max(stretch,vlen(vsub(points[i],points[j]))/len);
  return {vertices:points.length,constraints:edges.length,steps,maxStretch:stretch};
 }
 function snapshot(){
  const state=new Float32Array(points.length*8);
  for(let i=0;i<points.length;i++)state.set([...points[i],fixed(i)?0:1,...prior[i],Math.floor(i/cols)/(rows-1)],i*8);
  return {state,steps};
 }
 function adopt(s){
  for(let i=0;i<points.length;i++){points[i].splice(0,3,...s.state.subarray(i*8,i*8+3));prior[i].splice(0,3,...s.state.subarray(i*8+4,i*8+7));}
  steps=s.steps;simTime=steps*h;accumulator=0;
 }
 return {points,rest,advance,reset,stats,snapshot,adopt};
}
// Nonblocking resident GPU adapter. CPU retains the last valid state.
export function createHybridCapeCloth({open=()=>createResidentClothGPU(),clock=()=>globalThis.performance?.now()??Date.now()}={}){
 const cpu=createCapeCloth();let session=null,backend='initializing',reason=null,disposed=false,pending=false,generation=0,seed=true,accumulator=0,submitted=0,dropped=0,started=0;
 const fallback=e=>{reason=String(e?.message??e);backend='cpu';session?.dispose();session=null;pending=false;generation++;accumulator=0;};
 Promise.resolve().then(open).then(s=>{if(disposed){s?.dispose();return;}if(!s){fallback('WebGPU unavailable');return;}session=s;backend='gpu';seed=true;},e=>{if(!disposed)fallback(e);});
 function advance(dt,drive=0,acceleration=[0,0,0]){
  if(disposed)return 0;
  if(backend!=='gpu')return cpu.advance(dt,drive,acceleration);
  if(pending&&clock()-started>250){fallback('cloth readback timeout');return cpu.advance(dt,drive,acceleration);}
  const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,Number.isFinite(x)?x:0));
  const total=accumulator+clamp(dt,0,.05);dropped+=Math.max(0,total-.05);accumulator=Math.min(.05,total);
  if(pending)return 0;
  const n=Math.min(6,Math.floor((accumulator+1e-10)*120));if(!n)return 0;
  accumulator=Math.max(0,accumulator-n/120);pending=true;started=clock();submitted+=n;
  const epoch=generation,initial=seed?cpu.snapshot():null,active=session;seed=false;
  Promise.resolve().then(()=>active.step(n,clamp(drive,0,1),acceleration.map(x=>clamp(x,-20,20)),initial)).then(result=>{
   if(disposed||backend!=='gpu')return;
   pending=false;if(epoch!==generation)return;
   cpu.adopt(result);
  },e=>{if(!disposed&&backend==='gpu')fallback(e);});
  return n;
 }
 function reset(){cpu.reset();generation++;seed=true;accumulator=0;}
 function dispose(){if(disposed)return;disposed=true;session?.dispose();session=null;backend='disposed';}
 return {points:cpu.points,advance,reset,dispose,stats:()=>({...cpu.stats(),backend,reason,pending,submitted,droppedSeconds:dropped})};
}
function smoothFabric(T,geo){
 const p=geo.attributes.position,n=geo.attributes.normal,table=new Map(),keys=[];
 if(!n)return;
 for(let i=0;i<p.count;i++){
  const key=[p.getX(i),p.getY(i),p.getZ(i)].map(v=>Math.round(v*10000)).join(':');
  keys.push(key);if(!table.has(key))table.set(key,new T.Vector3());
  table.get(key).add(new T.Vector3(n.getX(i),n.getY(i),n.getZ(i)));
 }
 for(const v of table.values())v.normalize();
 for(let i=0;i<keys.length;i++){const v=table.get(keys[i]);n.setXYZ(i,v.x,v.y,v.z);}
 n.needsUpdate=true;
}
export async function loadAvatar(T,GLTFLoader){
 const load=new GLTFLoader();
 const [glb,wardrobe]=await Promise.all([load.loadAsync('./assets/warrior-preview.glb'),load.loadAsync('./assets/jade-warrior-wardrobe.glb')]);
 const model=glb.scene, root=new T.Group();root.name='Warrior / animated preview';
 const bounds=new T.Box3().setFromObject(model),height=bounds.getSize(new T.Vector3()).y;
 if(!glb.animations.length||height<=0)throw new Error('Invalid Warrior asset');
 model.scale.setScalar(1.77/height);model.rotation.y=0; root.add(model); // Authored rig faces +Z.
 let skinned=0;
 model.traverse(o=>{
  if(!o.isMesh)return;
  if(o.isSkinnedMesh){skinned++;o.frustumCulled=false;}
  o.castShadow=true;o.receiveShadow=true;
  o.material=o.material.clone();
  // The upstream FBX conversion marks these solid cloth/armor/skin surfaces
  // as MASK with alpha 0. Without repair the only visible part is our cape.
  o.material.opacity=1;o.material.alphaTest=0;o.material.transparent=false;
  if(o.material.name==='Armor'){o.material.color.setHex(0x304541);o.material.metalness=.05;o.material.roughness=.82;smoothFabric(T,o.geometry);}
  if(o.material.name==='Skin')o.visible=false;
  if(o.material.name==='Boots'){o.material.color.setHex(0x3d2c24);o.material.roughness=.79;}
 });
 if(!skinned||model.parent!==root)throw new Error('Missing attached Warrior skin');
 const mounts=new Map(),wardrobeMaterials=new Map(),reflectionMaterials=new Map();root.add(wardrobe.scene);
 const microEnabled=new URLSearchParams(globalThis.location?.search??'').get('warriorMaterials')==='1',micro=microEnabled?makeWardrobeMicro(T):null;
 const materialReviewStats={enabled:microEnabled,uvGenerated:0,meshes:0,textureCount:0};
 function prepareMaterial(source){
  if(wardrobeMaterials.has(source))return wardrobeMaterials.get(source);
  const material=source.clone(),p=wardrobeProfile(source.name);
  if(p&&material.isMeshStandardMaterial){material.metalness=p.metalness;material.roughness=p.roughness;reflectionMaterials.set(material,p.reflection);}
  if(micro&&p&&material.isMeshStandardMaterial){
   const prefix=source.name.slice(0,2),kind=['06','09'].includes(prefix)?'fabric':prefix==='05'?'leather':'metal';
   if(prefix!=='07'){material.bumpMap=micro.get(kind);material.bumpScale=kind==='fabric'?.008:kind==='leather'?.006:.003;}
  }
  wardrobeMaterials.set(source,material);return material;
 }
 root.updateMatrixWorld(true);
 for(const gear of [...wardrobe.scene.children]){
  if(!gear.name.startsWith('MOUNT_'))continue;
  const key=gear.name.slice(6),target=model.getObjectByName(key.split('__')[0]);
  if(!target?.isBone)throw new Error('Missing mount '+gear.name);
  gear.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;o.material=Array.isArray(o.material)?o.material.map(prepareMaterial):prepareMaterial(o.material);if(micro){materialReviewStats.meshes++;if(ensureWardrobeUV(T,o.geometry))materialReviewStats.uvGenerated++;}}});
  target.attach(gear);mounts.set(key,gear);
 }
 if(mounts.size!==14)throw new Error('Incomplete wardrobe');
 materialReviewStats.textureCount=micro?.maps.size??0;
 // Default gameplay retains the approved existing helmet silhouette. Opt-in
 // QA only, until visual comparison and deformation review approve replacement.
 let headCandidate=false,faceStep=null,faceTime=0,headMeshStats=null;
 if(new URLSearchParams(globalThis.location?.search??'').get('headReview')==='1'){
  const headParams=new URLSearchParams(globalThis.location?.search??'');
  const candidate=makeHeadCandidate(T,headParams.get('highDetailHead')==='1',headParams.get('faceLookdev')==='1',headParams.get('facialRig')==='1',headParams.get('hairGroom')==='1',headParams.get('hairCollision')==='1'&&headParams.get('hairGroom')==='1'),bone=model.getObjectByName('Head');
  if(bone?.isBone){root.add(candidate);root.updateMatrixWorld(true);bone.attach(candidate);
   const helmet=mounts.get('Head');if(helmet)helmet.visible=false;headCandidate=true;headMeshStats=candidate.userData.meshStats;
   const neck=findRigBone(model,'Neck'),left=findRigBone(model,'UpperArm.L'),right=findRigBone(model,'UpperArm.R');
   faceStep=(time,dt,run,moving)=>{
    const capsules=[];
    if(headMeshStats.hairCollision&&neck&&left&&right){
     const local=b=>candidate.worldToLocal(b.getWorldPosition(new T.Vector3())).toArray();
     const n=local(neck);capsules.push({a:n,b:local(bone),radius:.065},{a:n,b:local(left),radius:.083},{a:n,b:local(right),radius:.083});
    }
    candidate.userData.stepFace(time,dt,run,moving,capsules);
   };}
 }

 const weapon=mounts.get('PalmR__Weapon');weapon.visible=false;
 // Apply the simulated joint directions to the real animated skeleton as
 // a reversible visual layer. Root/game position stays authoritative.
 let savedRagdoll=null;
 function restoreRagdoll(){
  if(!savedRagdoll)return;
  for(const [bone,position,rotation] of savedRagdoll){bone.position.copy(position);bone.quaternion.copy(rotation);}
  savedRagdoll=null;root.updateMatrixWorld(true);
 }
 function applyRagdoll(names,pose){
  if(!pose||pose.weight<=0)return null;
  const bones=names.map(n=>model.getObjectByName(n)??model.getObjectByName(n.replace(/([LR])$/,'.$1')));
  if(!bones.every(b=>b?.isBone))return null;
  savedRagdoll=bones.map(b=>[b,b.position.clone(),b.quaternion.clone()]);
  root.updateMatrixWorld(true);
  const target=bones.map((b,i)=>b.getWorldPosition(new T.Vector3()).lerp(new T.Vector3(...pose.points[i]),pose.weight));
  const hips=bones[0];
  hips.position.copy(hips.parent.worldToLocal(target[0].clone()));hips.updateWorldMatrix(false,true);
  // Each joint follows its primary child; secondary branches are solved
  // independently. Twist and exact multi-child fitting are not solved.
  for(const [i,j] of [[0,1],[1,2],[2,3],[4,5],[5,6],[7,8],[8,9],[10,11],[11,12],[13,14],[14,15]]){
   const p=bones[i].getWorldPosition(new T.Vector3());
   const direction=target[j].clone().sub(target[i]);
   if(direction.lengthSq()>1e-10)alignBone(T,bones[i],bones[j],p.add(direction).toArray());
  }
  root.updateMatrixWorld(true);
  const maxError=Math.max(...bones.map((b,i)=>b.getWorldPosition(new T.Vector3()).distanceTo(target[i])));
  return {weight:pose.weight,maxError,joints:bones.length};
 }
 function ragdollPose(names){
  root.updateMatrixWorld(true);
  const bones=names.map(n=>model.getObjectByName(n)??model.getObjectByName(n.replace(/([LR])$/,'.$1')));
  return bones.every(b=>b?.isBone)?bones.map(b=>b.getWorldPosition(new T.Vector3()).toArray()):null;
 }
 // Derive the trail endpoints once from the actual mounted mesh, rather than
 // relying on a fixed world offset that would break when the wrist rotates.
 root.updateMatrixWorld(true);
 const grip=weapon.parent.getWorldPosition(new T.Vector3()),tmp=new T.Vector3(),edgeVertices=[];
 weapon.traverse(o=>{
  const p=o.geometry?.attributes.position;
  if(!o.isMesh||!p)return;
  const materials=Array.isArray(o.material)?o.material:[o.material];
  if(!materials.some(mat=>/^08\s*\/\s*Sharpened edge/i.test(mat?.name??'')))return;
  for(let i=0;i<p.count;i++)edgeVertices.push(tmp.fromBufferAttribute(p,i).applyMatrix4(o.matrixWorld).toArray());
 });
 const edge=bladeEdgeEndpoints(edgeVertices,grip.toArray());
 const trailSocket=edge?{base:weapon.worldToLocal(new T.Vector3(...edge.base)),tip:weapon.worldToLocal(new T.Vector3(...edge.tip))}:null;
 const weaponCalibration={source:edge?'authored-edge':'missing-edge',vertices:edgeVertices.length,span:edge?vlen(vsub(edge.tip,edge.base)):0};
 function weaponTrailPoints(){
  if(!trailSocket||!weapon.visible)return null;
  weapon.updateWorldMatrix(true,false);
  return {base:weapon.localToWorld(trailSocket.base.clone()).toArray(),tip:weapon.localToWorld(trailSocket.tip.clone()).toArray()};
 }
 // Equipment changes allocate isolated materials only on a changed slot.
 // The shared wardrobe, authored edge sockets and existing mounts are retained.
 let equippedLook={weapon:null,armor:null},gearOverlays=[],gearAccent=null;
 function clearGearLook(){
  for(const {mesh,original,clones} of gearOverlays){
   mesh.material=original;
   for(const material of clones){reflectionMaterials.delete(material);material.dispose();}
  }
  gearOverlays=[];
  if(gearAccent){weapon.remove(gearAccent);gearAccent.geometry.dispose();gearAccent.material.dispose();gearAccent=null;}
 }
 function paintMount(mount,look){
  mount?.traverse(mesh=>{
   if(!mesh.isMesh)return;
   const original=mesh.material,clones=[];
   const paint=source=>{
    const p=equipmentSurface(source?.name,look);
    if(!p||!source.isMeshStandardMaterial)return source;
    const material=source.clone();
    material.color.setHex(p.color);material.metalness=p.metalness;material.roughness=p.roughness;
    material.emissive.setHex(p.emissive);material.emissiveIntensity=p.glow;
    const factor=look.slot==='armor'?.45:1;
    if(reflectionMaterials.has(source))reflectionMaterials.set(material,reflectionMaterials.get(source)*factor);
    material.envMapIntensity*=factor;
    clones.push(material);return material;
   };
   const changed=Array.isArray(original)?original.map(paint):paint(original);
   if(clones.length){mesh.material=changed;gearOverlays.push({mesh,original,clones});}
  });
 }
 function setGear(equipped){
  const next={weapon:equipmentLook(equipped?.weapon,'weapon')?equipped.weapon:null,armor:equipmentLook(equipped?.armor,'armor')?equipped.armor:null};
  if(next.weapon===equippedLook.weapon&&next.armor===equippedLook.armor)return false;
  clearGearLook();equippedLook=next;
  const bladeLook=equipmentLook(next.weapon,'weapon'),armorLook=equipmentLook(next.armor,'armor');
  if(bladeLook){
   paintMount(weapon,bladeLook);
   if(trailSocket){
    // A small visual ornament, not a new collision surface.
    weapon.updateWorldMatrix(true,false);
    const scale=weapon.getWorldScale(new T.Vector3());
    if(Math.min(Math.abs(scale.x),Math.abs(scale.y),Math.abs(scale.z))>1e-8){
     gearAccent=new T.Mesh(new T.OctahedronGeometry(1),new T.MeshStandardMaterial({color:bladeLook.gem,emissive:bladeLook.emissive,emissiveIntensity:bladeLook.glow,metalness:.35,roughness:.3}));
     gearAccent.name='Equipment look | blade crystal ornament';
     gearAccent.position.copy(trailSocket.base).lerp(trailSocket.tip,.15);
     gearAccent.scale.set(bladeLook.accent/Math.abs(scale.x),bladeLook.accent/Math.abs(scale.y),bladeLook.accent/Math.abs(scale.z));
     weapon.add(gearAccent);
    }
   }
  }
  if(armorLook){
   for(const [key,mount] of mounts)if(/^(Torso|Hips|UpperArm[.LR]+|LowerArm[.LR]+|UpperLeg[.LR]+|LowerLeg[.LR]+)$/.test(key))paintMount(mount,armorLook);
  }
  return true;
 }
 function gearStats(){return {...equippedLook,materials:gearOverlays.reduce((n,row)=>n+row.clones.length,0),ornament:!!gearAccent,trail:equipmentLook(equippedLook.weapon,'weapon')?.trail??null};}
 function disposeGear(){clearGearLook();equippedLook={weapon:null,armor:null};}
 const reviewParams=resolveCombatParams(globalThis.location?.search??''),armorReview=reviewParams.get('armorReview')==='1';
 const balanceReview=reviewParams.get('balanceReview')==='1';
 const combatReview=reviewParams.get('combatReview')==='1'?makeCombatReview(T,root,model):null;
 const fullBodyCombat=reviewParams.get('fullBodyCombat')==='1'?makeFullBodyCombat(T,root,model):null;
 const handIK=reviewParams.get('handIK')==='1'?makeHandIK(T,root,model):null;
 const footIK=reviewParams.get('footIK')==='1'||balanceReview?makeFootIK(T,root,model,balanceReview):null;
 const jointCorrection=reviewParams.get('jointCorrection')==='1'?makeJointCorrection(T,model,root,1.77/height):null;
 const bodyReview=reviewParams.get('bodyReview')==='1'||armorReview?makeBodyReview(T,root,model,mounts,armorReview,reviewParams.get('anatomyDetail')==='1',armorReview&&reviewParams.get('armorResponse')==='1',armorReview&&reviewParams.get('armorTrunk')==='1',armorReview&&reviewParams.get('armorPairs')==='1',armorReview&&reviewParams.get('armorResponse')==='1'&&reviewParams.get('armorPairs')==='1'&&reviewParams.get('armorBVH')==='1',armorReview&&['armorResponse','armorPairs','armorBVH','armorTemporal'].every(k=>reviewParams.get(k)==='1'),armorReview&&['armorResponse','armorPairs','armorBVH','armorTemporal','armorAdaptive'].every(k=>reviewParams.get(k)==='1'),armorReview&&['armorResponse','armorPairs','armorBVH','armorTemporal','armorCCD'].every(k=>reviewParams.get(k)==='1'),armorReview&&['armorResponse','armorPairs','armorImpulse'].every(k=>reviewParams.get(k)==='1'),armorReview&&['armorResponse','armorPairs','armorImpulse','armorAngular'].every(k=>reviewParams.get(k)==='1'),armorReview&&['armorResponse','armorPairs','armorImpulse','armorAngular','armorSocket'].every(k=>reviewParams.get(k)==='1'),armorReview&&reviewParams.get('armorLOD')==='1',armorReview&&['armorResponse','armorPairs','armorGPU'].every(k=>reviewParams.get(k)==='1'),armorReview&&['armorResponse','armorPairs','armorGPU','armorGPUContacts'].every(k=>reviewParams.get(k)==='1'),armorReview&&['armorResponse','armorPairs','armorImpulse','armorGPU','armorGPUContacts','armorGPUSolver'].every(k=>reviewParams.get(k)==='1'),armorReview&&['armorResponse','armorPairs','armorImpulse','armorGPU','armorGPUContacts','armorGPUSolver','armorGPUApply'].every(k=>reviewParams.get(k)==='1')):null;
 if(bodyReview&&!armorReview){model.traverse(o=>{if(o.isSkinnedMesh&&o.material?.name==='Armor')o.visible=false;});for(const key of ['Torso','Hips','UpperArmL','UpperArmR','LowerArmL','LowerArmR','LowerLegL','LowerLegR','PalmL','PalmR']){const gear=mounts.get(key)??mounts.get(key.replace(/([LR])$/,'.$1'));if(gear)gear.visible=false;}}
 const canvas=document.createElement('canvas');canvas.width=128;canvas.height=192;
 const g=canvas.getContext('2d');g.fillStyle='#254f4a';g.fillRect(0,0,128,192);
 let s=51731;const rand=()=>((s=Math.imul(s,1664525)+1013904223>>>0)/4294967296);
 for(let y=0;y<192;y++)for(let x=0;x<128;x++){
  g.fillStyle=(x+y)%2?'rgba(255,251,219,'+(rand()*.155)+')':'rgba(8,27,24,'+(rand()*.25)+')';
  g.fillRect(x,y,1,1);
 }
 g.strokeStyle='#86734d';g.lineWidth=1;
 for(const x of [8,13,115,120]){g.beginPath();g.moveTo(x,0);g.lineTo(x,192);g.stroke();}
 g.strokeStyle='#b89a58';g.lineWidth=1.4;
 for(let i=0;i<6;i++){const y=30+i*22;for(const x of [17,111]){g.beginPath();g.moveTo(x,y-3);g.lineTo(x+2.5,y);g.lineTo(x,y+3);g.lineTo(x-2.5,y);g.closePath();g.stroke();}}
 g.strokeStyle='#88aa93';g.beginPath();g.ellipse(64,83,17,24,0,0,Math.PI*2);g.stroke();
 g.beginPath();g.moveTo(64,61);g.lineTo(78,83);g.lineTo(64,104);g.lineTo(50,83);g.closePath();g.stroke();
 const weave=new T.CanvasTexture(canvas);weave.colorSpace=T.SRGBColorSpace;weave.anisotropy=4;
 const cloak=new T.Mesh(new T.PlaneGeometry(1,1,16,20),new T.MeshStandardMaterial({map:weave,roughness:.91,side:T.DoubleSide}));
 const trim=new T.Mesh(new T.PlaneGeometry(1,1,16,2),new T.MeshStandardMaterial({color:0x8d3d32,roughness:.88,side:T.DoubleSide}));
 cloak.castShadow=true;cloak.receiveShadow=true;trim.castShadow=true;trim.receiveShadow=true;
 // The animated surface extends outside the initial flat plane bounds.
 cloak.frustumCulled=trim.frustumCulled=false;root.add(cloak,trim);
 // Keep the fabric on the moving torso rather than the fixed camera-facing root.
 root.updateMatrixWorld(true);const carrier=new T.Group();root.add(carrier);
 model.getObjectByName('Torso').attach(carrier);carrier.add(cloak,trim);
 const a=cloak.geometry.attributes.position, b=trim.geometry.attributes.position;
 a.setUsage(T.DynamicDrawUsage);b.setUsage(T.DynamicDrawUsage);
 const clothReview=reviewParams.get('gpuCape')==='1'?createHybridCapeCloth():reviewParams.get('clothReview')==='1'?createCapeCloth():null;
 let previousRoot=null,previousVelocity=null;
 function resetCloth(){clothReview?.reset();previousRoot=previousVelocity=null;}
 const mixer=new T.AnimationMixer(model),actions=new Map(glb.animations.map(c=>[c.name,mixer.clipAction(c)]));
 let current=null,drive=0,lastAttack=0,lastDodge=0,lastSwing=null;
 let strikeSamples=[]; const sampleReview=reviewParams.get('strikeSampling')==='1';
 function anim(motion,dt,restart,speed){
  const {name}=motion,next=actions.get(name)??actions.get('Idle');
  if(!next)return;
  current=transitionAvatarAction(current,next,motion,T,restart);
  if(name==='Run'&&speed!==null)next.setEffectiveTimeScale(locomotionRate(speed));
  mixer.update(dt);
 }
 function step(time,dt,moving,run,terrain,speed=null,comboIndex=0,swingId=null,animationMoving=moving){
  restoreRagdoll();handIK?.restore();fullBodyCombat?.restore();combatReview?.restore();footIK?.restore();
  const motion=avatarMotion(run,animationMoving);
  const restart=motion.name==='Roll'?run.dodge>lastDodge:motion.name==='Run_swordAttack'&&(swingId===null?run.attack>lastAttack:swingId!==lastSwing);
  strikeSamples=[];
  weapon.visible=run.blade;
  const active=run.blade&&run.attack>0&&run.dodge<=0&&!run.choice&&!run.complete;
  const pieces=strikeSampleSteps(dt,sampleReview&&active);
  let elapsed=0;
  for(let i=0;i<pieces.length;i++){
   const piece=pieces[i];elapsed+=piece;
   if(i>0){handIK?.restore();fullBodyCombat?.restore();combatReview?.restore();footIK?.restore();}
   const sampleRun=pieces.length>1?{...run,attack:active?Math.min(.28,run.attack+Math.max(0,dt-elapsed)):run.attack}:run;
   anim(motion,piece,i===0&&restart,speed);
   footIK?.update(terrain,moving,sampleRun,piece);combatReview?.update(sampleRun,piece,comboIndex);fullBodyCombat?.update(sampleRun,comboIndex,moving);handIK?.update(sampleRun,piece);
   if(sampleReview&&active){const points=weaponTrailPoints();if(points)strikeSamples.push({attack:sampleRun.attack,points});}
  }
  lastAttack=run.attack;lastDodge=run.dodge;lastSwing=swingId;
  jointCorrection?.update();faceTime+=dt;faceStep?.(faceTime,dt,run,moving);bodyReview?.update(run,dt);
  drive+=((moving?1:0)-drive)*(1-Math.exp(-dt*7));
  if(clothReview){
   const pos=root.position.clone(),delta=previousRoot?pos.clone().sub(previousRoot):new T.Vector3();
   if(delta.length()>1.5)resetCloth();
   // Zero-time frames (first render or tab resume) do not measure velocity.
   // Rebase the estimator without injecting a fabricated acceleration impulse.
   if(dt<=0){previousRoot=pos;previousVelocity=null;}
   else{
    const velocity=previousRoot?delta.divideScalar(dt):new T.Vector3();
    const acceleration=previousVelocity?velocity.clone().sub(previousVelocity).divideScalar(dt):new T.Vector3();
    acceleration.applyQuaternion(root.quaternion.clone().invert());
    clothReview.advance(dt,drive,acceleration.toArray());previousRoot=pos;previousVelocity=velocity;
   }
   for(let i=0;i<clothReview.points.length;i++)a.setXYZ(i,...clothReview.points[i]);
   for(let j=0;j<=2;j++)for(let i=0;i<=16;i++){const [x,y,z]=clothReview.points[(18+j)*17+i];b.setXYZ(j*17+i,x,y,z-.003);}
  }else{
   for(let j=0;j<=20;j++)for(let i=0;i<=16;i++)a.setXYZ(j*17+i,...capePoint((i/16-.5)*2,j/20,faceTime,drive));
   for(let j=0;j<=2;j++)for(let i=0;i<=16;i++){const [x,y,z]=capePoint((i/16-.5)*2,.9+j*.05,faceTime,drive);b.setXYZ(j*17+i,x,y,z-.003);}
  }
  a.needsUpdate=b.needsUpdate=true;cloak.geometry.computeVertexNormals();trim.geometry.computeVertexNormals();
 }
 function setReflection(texture){for(const [material,intensity] of reflectionMaterials){material.envMap=texture;material.envMapIntensity=texture?intensity:0;material.needsUpdate=true;}}
 return {root,step,skinned,mounts:mounts.size,weapon,setReflection,setGear,gearStats,disposeGear,materialCount:reflectionMaterials.size,materialReviewStats,headCandidate,headMeshStats,jointCorrection,bodyReview,footIK,handIK,combatReview,fullBodyCombat,weaponTrailPoints,weaponCalibration,strikeSamples:()=>strikeSamples,clothReview,resetCloth,disposeCloth:()=>clothReview?.dispose?.(),ragdollPose,applyRagdoll,restoreRagdoll};
}
