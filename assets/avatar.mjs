export async function loadAvatar(T,GLTFLoader){
 const glb=await new GLTFLoader().loadAsync('./assets/warrior-preview.glb');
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
  if(o.material.name==='Armor'){o.material.color.setHex(0x477368);o.material.metalness=.49;o.material.roughness=.52;}
  if(o.material.name==='Boots'){o.material.color.setHex(0x3d2c24);o.material.roughness=.79;}
 });
 if(!skinned||model.parent!==root)throw new Error('Missing attached Warrior skin');
 const cloak=new T.Mesh(new T.PlaneGeometry(1,1,12,16),new T.MeshStandardMaterial({color:0x24473d,roughness:.94,side:T.DoubleSide}));
 const trim=new T.Mesh(new T.PlaneGeometry(1,1,12,16),new T.MeshStandardMaterial({color:0x7c3830,roughness:.92,side:T.DoubleSide}));
 const shoulder=new T.Mesh(new T.TorusGeometry(.204,.027,12,24,Math.PI*1.24),new T.MeshStandardMaterial({color:0xb78f56,roughness:.52,metalness:.6}));
 shoulder.rotation.x=Math.PI/2;shoulder.rotation.z=Math.PI*.18;shoulder.position.set(0,1.31,-.03);
 cloak.castShadow=true;cloak.receiveShadow=true;root.add(cloak,trim,shoulder);
 const a=cloak.geometry.attributes.position, b=trim.geometry.attributes.position;
 const mixer=new T.AnimationMixer(model),actions=new Map(glb.animations.map(c=>[c.name,mixer.clipAction(c)]));
 let current=null;
 function anim(name,dt){const next=actions.get(name)??actions.get('Idle');if(next!==current){current?.fadeOut(.12);next.reset().fadeIn(.12).play();current=next;}if(next)next.timeScale=name==='Run'?1.35:1;mixer.update(dt);}
 function step(time,dt,moving,run){
  anim(run.dodge>.06?'Roll':run.attack>.02?'Run_swordAttack':moving?'Run':'Idle',dt);
  for(let j=0;j<=16;j++)for(let i=0;i<=12;i++){
   const index=j*13+i,v=j/16,u=(i/12-.5)*2;
   const flutter=Math.sin(u*8+v*3-time*4.2)*(.023+.06*v)+(moving?.14:0)*v;
   a.setXYZ(index,u*(.285+.19*v),1.315-.86*v+.08*u*u*v,-.14-.14*v+flutter);
   b.setXYZ(index,u*(.285+.19*(.91+v*.09)),.55-.084*v+.08*u*u,-.27+Math.sin(u*8+2.85-time*4.2)*.075+(moving?.14:0)-.013);
  }
  a.needsUpdate=b.needsUpdate=true;cloak.geometry.computeVertexNormals();trim.geometry.computeVertexNormals();
 }
 return {root,step,skinned};
}
