// One-shot animation durations match rules.mjs, not the original FBX FPS.
export function avatarMotion(run,moving){
 if(run.dodge>.0)return {name:'Roll',duration:.55};
 if(run.attack>.0)return {name:'Run_swordAttack',duration:.28};
 return {name:moving?'Run':'Idle',duration:null};
}
export function capePoint(u,v,time,drive){
 const flutter=(Math.sin(u*8+v*3-time*4.2)*(.023+.06*v)+drive*.14)*v;
 return [u*(.285+.18*v),1.284-.83*v+.08*u*u*v,-.21-.20*v+flutter];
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
 const mounts=new Map();root.add(wardrobe.scene);
 root.updateMatrixWorld(true);
 for(const gear of [...wardrobe.scene.children]){
  if(!gear.name.startsWith('MOUNT_'))continue;
  const key=gear.name.slice(6),target=model.getObjectByName(key.split('__')[0]);
  if(!target?.isBone)throw new Error('Missing mount '+gear.name);
  gear.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}});
  target.attach(gear);mounts.set(key,gear);
 }
 if(mounts.size!==14)throw new Error('Incomplete wardrobe');
 const weapon=mounts.get('PalmR__Weapon');weapon.visible=false;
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
 const mixer=new T.AnimationMixer(model),actions=new Map(glb.animations.map(c=>[c.name,mixer.clipAction(c)]));
 let current=null,drive=0,lastAttack=0,lastDodge=0;
 function anim(motion,dt,restart){
  const {name,duration}=motion,next=actions.get(name)??actions.get('Idle');
  if(!next)return;
  if(next!==current||restart){
   if(next!==current)current?.fadeOut(.10);
   next.reset();next.enabled=true;next.setEffectiveWeight(1);
   next.setLoop(duration?T.LoopOnce:T.LoopRepeat,duration?1:Infinity);
   next.clampWhenFinished=Boolean(duration);
   if(duration)next.setDuration(duration);else next.setEffectiveTimeScale(name==='Run'?1.35:1);
   next.fadeIn(duration?.045:.12).play();current=next;
  }
  mixer.update(dt);
 }
 function step(time,dt,moving,run){
  const motion=avatarMotion(run,moving);
  const restart=motion.name==='Roll'?run.dodge>lastDodge:motion.name==='Run_swordAttack'&&run.attack>lastAttack;
  anim(motion,dt,restart);lastAttack=run.attack;lastDodge=run.dodge;
  weapon.visible=run.blade;
  drive+=((moving?1:0)-drive)*(1-Math.exp(-dt*7));
  for(let j=0;j<=20;j++)for(let i=0;i<=16;i++){
   a.setXYZ(j*17+i,...capePoint((i/16-.5)*2,j/20,time,drive));
  }
  // Trim samples the same deformed fabric rows, with a small depth offset.
  for(let j=0;j<=2;j++)for(let i=0;i<=16;i++){
   const [x,y,z]=capePoint((i/16-.5)*2,.9+j*.05,time,drive);
   b.setXYZ(j*17+i,x,y,z-.003);
  }
  a.needsUpdate=b.needsUpdate=true;cloak.geometry.computeVertexNormals();trim.geometry.computeVertexNormals();
 }
 return {root,step,skinned,mounts:mounts.size,weapon};
}
