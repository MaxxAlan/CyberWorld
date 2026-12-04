// Original, reusable meshes for the public prototype. No private Unreal assets.
export function dressWorld({THREE:T,scene,stone2,stone,basalt,gold,jadeGlow}){
 const seed=(()=>{let s=92821;return()=>((s=Math.imul(s,1664525)+1013904223>>>0)/4294967296);})();
 const root=new T.Group();root.position.set(0,.1,145);root.name='The White Gate | web art';scene.add(root);
 const make=(g,m,x,y,z)=>{const a=new T.Mesh(g,m);a.position.set(x,y,z);a.castShadow=true;a.receiveShadow=true;root.add(a);return a;};
 const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
 const c=canvas.getContext('2d'),p=c.createImageData(128,128);
 for(let y=0;y<128;y++)for(let x=0;x<128;x++){
  const k=(y*128+x)*4,n=151+Math.round(seed()*41)+Math.round(Math.cos((x+y*.77)*.11)*10);
  p.data.set([n,Math.min(255,n+4),n,255],k);
 }
 c.putImageData(p,0,0);
 const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;texture.wrapS=texture.wrapT=T.RepeatWrapping;
 const tile=document.createElement('canvas');tile.width=tile.height=384;
 const pen=tile.getContext('2d'), grains=pen.createImageData(384,384);
 for(let y=0;y<384;y++)for(let x=0;x<384;x++){
  const i=(y*384+x)*4, broad=Math.sin(x*.031+y*.042)*12+Math.sin(x*.065-y*.071)*7;
  const rock=153+broad+seed()*36, moss=Math.max(0,Math.sin(x*.038)*Math.sin(y*.032)-.34)*32;
  grains.data.set([rock-moss*.4,rock+moss*.23,rock-moss,255],i);
 }
 pen.putImageData(grains,0,0);
 for(let i=0;i<40;i++){
  const x=seed()*384,y=seed()*384,len=13+seed()*57;
  pen.beginPath();pen.moveTo(x,y);pen.lineTo(x+len*.35,y+len*.14);
  pen.lineTo(x+len*.54,y+len*.32);pen.lineTo(x+len,y+len*.47);
  pen.strokeStyle=i%4?'rgba(56,63,50,.24)':'rgba(213,216,173,.28)';pen.lineWidth=.5+seed()*1.2;pen.stroke();
 }
 const stoneTex=new T.CanvasTexture(tile);
 stoneTex.colorSpace=T.SRGBColorSpace;stoneTex.wrapS=stoneTex.wrapT=T.RepeatWrapping;stoneTex.anisotropy=4;
 for(const m of [stone,stone2,basalt]){m.map=stoneTex;m.bumpMap=stoneTex;m.bumpScale=.05;m.needsUpdate=true;}
 scene.traverse(o=>{
  if(!o.isMesh||!o.geometry?.attributes.position||!(/terrain|Awakening stair|overhead lintel|wall pier/i.test(o.name)))return;
  const g=o.geometry,attr=g.attributes.position,n=g.attributes.normal,uv=[];
  for(let i=0;i<attr.count;i++){
   const x=attr.getX(i),y=attr.getY(i),z=attr.getZ(i),dx=Math.abs(n.getX(i)),dy=Math.abs(n.getY(i)),dz=Math.abs(n.getZ(i));
   uv.push((dx>dy&&dx>dz?z:x)*.48,(dy>dx&&dy>dz?z:y)*.48);
  }
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
 });
 const carved=stone2.clone();carved.color.setHex(0x8d9e8a);carved.map=texture;carved.bumpMap=texture;carved.bumpScale=.018;
 const inset=basalt.clone();inset.color.setHex(0x4d625b);
 const arch=new T.Shape();
 // Outer arch traces the open floor as part of the same polygon (no filled backdrop).
 arch.moveTo(-3.72,0);arch.lineTo(-3.72,3.2);arch.absarc(0,3.2,3.72,Math.PI,0,true);
 arch.lineTo(3.72,0);arch.lineTo(3.05,0);arch.lineTo(3.05,3.2);
 arch.absarc(0,3.2,3.05,0,Math.PI,false);arch.lineTo(-3.05,0);arch.closePath();
 const cut=new T.ExtrudeGeometry(arch,{depth:1.14,bevelEnabled:true,bevelThickness:.08,bevelSize:.065,bevelSegments:2,curveSegments:40});
 make(cut,carved,0,0,-.57);
 for(const side of [-1,1]){
  for(let i=0;i<4;i++)make(new T.BoxGeometry(.87-i*.075,.23,1.51-i*.07),i===2?gold:inset,side*3.38,.33+i*.24,-.17);
  const spine=make(new T.CylinderGeometry(.075,.15,3.1,10),gold,side*3.4,2.33,-.68);
  spine.rotation.z=side*.025;
  for(let i=0;i<4;i++)make(new T.OctahedronGeometry(.15),jadeGlow,side*3.4,1.35+i*.62,-.73).scale.y=1.6;
 }
 for(let i=0;i<=12;i++){
  const theta=i*Math.PI/12, x=3.39*Math.cos(theta),y=3.2+3.39*Math.sin(theta);
  const panel=make(new T.BoxGeometry(.19,.35,.075),i%3===0?gold:inset,x,y,-.69);
  panel.rotation.z=theta-Math.PI/2;
  if(i%2===0)make(new T.OctahedronGeometry(.07),jadeGlow,x,y,-.75);
 }
 make(new T.OctahedronGeometry(.39),gold,0,7.05,-.68).scale.y=1.65;
 make(new T.OctahedronGeometry(.18),jadeGlow,0,7.1,-.94);
 // Painted shale variation along the route, batched into one draw call.
 const shards=new T.InstancedMesh(new T.IcosahedronGeometry(1,1),stone,160);
 const obj=new T.Object3D(),color=new T.Color();shards.receiveShadow=true;
 for(let i=0;i<160;i++){
  const side=i%2===0?1:-1, size=.3+seed()*.85;
  obj.position.set(side*(7+seed()*9),.05+seed()*.18,14+seed()*139);
  obj.scale.set(size*(1+seed()),size*.42,size);obj.rotation.set(seed(),seed()*6.3,seed()*.2);
  obj.updateMatrix();shards.setMatrixAt(i,obj.matrix);color.setHSL(.32,.10+seed()*.12,.33+seed()*.35);shards.setColorAt(i,color);
 }
 scene.add(shards);
 // Layered karst skyline: elongated fractured shapes, outside the traversable spaces.
 const mountains=new T.InstancedMesh(new T.IcosahedronGeometry(1,2),basalt,38);
 for(let i=0;i<38;i++){
  const side=i%2===0?1:-1;
  obj.position.set(side*(28+seed()*29),1.5,8+seed()*172);
  obj.scale.set(3.5+seed()*6,5+seed()*16,4+seed()*6);
  obj.rotation.set(seed()*.15,seed()*6.3,seed()*.28);
  obj.updateMatrix();mountains.setMatrixAt(i,obj.matrix);color.setHSL(.42,.10+seed()*.22,.23+seed()*.25);mountains.setColorAt(i,color);
 }
 scene.add(mountains);
 // Atmospheric skyline and jade dust use two draw calls, without extra lights.
 const sky=new T.Mesh(new T.SphereGeometry(218,28,16),new T.ShaderMaterial({
  side:T.BackSide,depthWrite:false,fog:false,
  vertexShader:`varying vec3 dir;void main(){dir=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying vec3 dir;void main(){
    vec3 d=normalize(dir);float h=max(0.,d.y);
    vec3 col=mix(vec3(.145,.27,.265),vec3(.025,.065,.093),pow(h,.44));
    float band=exp(-abs(h-.09)*13.)*(.67+.33*sin(d.x*17.+d.z*8.));
    col+=vec3(.037,.061,.062)*band;
    float m=dot(d,normalize(vec3(.24,.36,.88)));
    col+=vec3(.20,.17,.095)*pow(max(m,0.),41.);
    col+=vec3(.72,.62,.38)*smoothstep(.9991,.99958,m);
    gl_FragColor=vec4(col,1.);
  }`}));
 sky.position.set(0,0,70);sky.renderOrder=-10;scene.add(sky);
 const motesPosition=new Float32Array(110*3);
 for(let i=0;i<110;i++){motesPosition[i*3]=(seed()-.5)*32;motesPosition[i*3+1]=.7+seed()*7;motesPosition[i*3+2]=12+seed()*143;}
 const motesG=new T.BufferGeometry();motesG.setAttribute('position',new T.BufferAttribute(motesPosition,3));
 const motes=new T.Points(motesG,new T.PointsMaterial({color:0xb4dec3,size:.07,opacity:.32,transparent:true,depthWrite:false,blending:T.AdditiveBlending}));scene.add(motes);
 // The playable shrine uses a sandstone arcade instead of the atlas's display boxes.
 const originals=scene.children.filter(o=>o.name.startsWith("Vocation portal ")||o.name.startsWith("Eleven vocation doors"));
 for(const o of originals)o.visible=o.name.startsWith("Vocation portal 6 | shadowed inner depth");
 const shrine=new T.Group();shrine.name="Awakening | carved arcade";scene.add(shrine);
 const arcadeMat=carved.clone();arcadeMat.color.setHex(0x799184);arcadeMat.map=stoneTex;
 const doorShape=new T.Shape();
 doorShape.moveTo(-1.2,0);doorShape.lineTo(-1.2,2.1);doorShape.absarc(0,2.1,1.2,Math.PI,0,true);
 doorShape.lineTo(1.2,0);doorShape.lineTo(.87,0);doorShape.lineTo(.87,2.1);doorShape.absarc(0,2.1,.87,0,Math.PI,false);
 doorShape.lineTo(-.87,0);doorShape.closePath();
 const geom=new T.ExtrudeGeometry(doorShape,{depth:.55,bevelEnabled:true,bevelSegments:2,bevelSize:.06,bevelThickness:.06,curveSegments:18});
 const details=new T.InstancedMesh(new T.BoxGeometry(.24,.17,.77),gold,44);const mounts=new T.Object3D();let k=0;
 for(let i=0;i<11;i++){
  const x=(i-5)*3.04;
  const archMesh=new T.Mesh(geom,arcadeMat);archMesh.position.set(x,.13,21.8);archMesh.castShadow=true;archMesh.receiveShadow=true;shrine.add(archMesh);
  const colored=new T.Mesh(new T.TorusGeometry(.46,.026,7,28),i===5?jadeGlow:gold);colored.position.set(x,2.32,21.69);shrine.add(colored);
  for(const side of [-1,1])for(const y of [.27,1.7]){
   mounts.position.set(x+side*1.05,y,22);mounts.updateMatrix();details.setMatrixAt(k++,mounts.matrix);
  }
 }
 shrine.add(details);
 // Awakening courtyard: separate weathered pavers, covered wings, bronze lamps
 // and low planting. Instancing keeps the environment additions under eight calls.
 for(const o of scene.children)if(o.name.startsWith('Awakening stair'))o.visible=false;
 const stoneSlab=new T.InstancedMesh(new T.BoxGeometry(1,.083,1),arcadeMat,80);
 for(let i=0;i<80;i++){
  const col=i%5,row=Math.floor(i/5);
  const xx=(col-2)*1.08+(row%2?.12:-.08),zz=3.3+row*1.04;
  const hh=.10*Math.sin(zz*.17+xx*.11)+.09*Math.cos(xx*.4+zz*.08)+.025;
  obj.position.set(xx,hh,zz);obj.rotation.set(0,(seed()-.5)*.035,0);obj.scale.set(.99,.8+seed()*.24,.96);
  obj.updateMatrix();stoneSlab.setMatrixAt(i,obj.matrix);stoneSlab.setColorAt(i,color.setHSL(.42,.10,.56+seed()*.36));
 }
 stoneSlab.receiveShadow=true;scene.add(stoneSlab);
 const wings=new T.Group();wings.name='Awakening / covered lantern wings';scene.add(wings);
 const timber=new T.MeshStandardMaterial({color:0x522e24,roughness:.83,metalness:.02});
 const roofMaterial=new T.MeshStandardMaterial({color:0x274741,roughness:.72,metalness:.12,side:T.DoubleSide});
 const columns=new T.InstancedMesh(new T.CylinderGeometry(.13,.18,3.25,12),timber,12);
 const lamps=new T.InstancedMesh(new T.OctahedronGeometry(.17,0),jadeGlow,12);
 const footings=new T.InstancedMesh(new T.CylinderGeometry(.24,.27,.19,12),arcadeMat,12);
 for(let i=0;i<12;i++){
  const side=i<6?-1:1,x=side*(i%2===0?3.4:5.9),z=4.3+Math.floor(i%6/2)*5.1;
  obj.position.set(x,1.65,z);obj.scale.set(1,1,1);obj.rotation.set(0,0,0);obj.updateMatrix();columns.setMatrixAt(i,obj.matrix);
  obj.position.set(x,.135,z);obj.updateMatrix();footings.setMatrixAt(i,obj.matrix);
  obj.position.set(x+(i%2===0?side*.37:-side*.34),2.57,z);obj.scale.set(1,1.35,1);obj.updateMatrix();lamps.setMatrixAt(i,obj.matrix);
 }
 for(const a of [columns,footings,lamps]){a.castShadow=true;a.receiveShadow=true;wings.add(a);}
 const rv=[],rt=[],uvs=[];const longs=19,spans=9;
 for(let j=0;j<=longs;j++)for(let i=0;i<=spans;i++){
  const u=2*i/spans-1,v=2*j/longs-1;
  rv.push(u*1.92,3.27+.68*(1-Math.abs(u))+.33*Math.pow(Math.abs(v),4)*Math.abs(u),v*6.27);
  uvs.push(i/spans,j/longs);
 }
 for(let j=0;j<longs;j++)for(let i=0;i<spans;i++){const a=j*(spans+1)+i;rt.push(a,a+1,a+spans+1,a+1,a+spans+2,a+spans+1);}
 const roofGeo=new T.BufferGeometry();roofGeo.setAttribute('position',new T.Float32BufferAttribute(rv,3));roofGeo.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));roofGeo.setIndex(rt);roofGeo.computeVertexNormals();
 const roofCanvas=document.createElement('canvas');roofCanvas.width=256;roofCanvas.height=128;
 const rc=roofCanvas.getContext('2d');rc.fillStyle='#596b5d';rc.fillRect(0,0,256,128);
 for(let i=0;i<17;i++){const xx=15*i;const sh=rc.createLinearGradient(xx,0,xx+15,0);sh.addColorStop(0,'#243833');sh.addColorStop(.45,'#91a38c');sh.addColorStop(1,'#475f55');rc.fillStyle=sh;rc.fillRect(xx,0,15,128);}
 for(let j=12;j<128;j+=13){rc.fillStyle='#21383291';rc.fillRect(0,j,256,1);}
 const tiles=new T.CanvasTexture(roofCanvas);tiles.colorSpace=T.SRGBColorSpace;roofMaterial.map=tiles;roofMaterial.color.setHex(0xa1b6a7);
 for(const side of [-1,1]){
  const roof=new T.Mesh(roofGeo,roofMaterial);roof.position.set(side*4.65,0,9.4);roof.castShadow=true;roof.receiveShadow=true;wings.add(roof);
  const ridge=new T.Mesh(new T.CylinderGeometry(.075,.075,12.6,9),gold);ridge.rotation.x=Math.PI/2;ridge.position.set(side*4.65,3.995,9.4);wings.add(ridge);
 }
 const reeds=new T.InstancedMesh(new T.ConeGeometry(.14,1,4),new T.MeshStandardMaterial({color:0x416648,roughness:.9}),140);
 for(let i=0;i<140;i++){
  const x=(i%2?1:-1)*(5.5+seed()*7),z=1+seed()*29;
  obj.position.set(x,.18,z);obj.scale.set(.5+seed()*.58,.28+seed()*.49,.43+seed()*.42);obj.rotation.set((seed()-.5)*.8,seed()*6.28,(seed()-.5)*.65);
  obj.updateMatrix();reeds.setMatrixAt(i,obj.matrix);reeds.setColorAt(i,color.setHSL(.28+seed()*.14,.15+seed()*.20,.36+seed()*.28));
 }
 scene.add(reeds);
 // Physical treasure chest is on the playable route, rather than in the atlas' side vignette.
 for(const o of scene.children)if(/Armour chest \||Chest rivet/.test(o.name)){o.position.x-=12;o.position.z+=9;}

}
