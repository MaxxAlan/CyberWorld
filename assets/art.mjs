import {vergeQualityCount,worldTextureBudget,createGeometryVariants} from './world-streaming.mjs';
import {makeFluidGrid,createHybridFluid,createPhysicsLOD} from './physics-webgpu.mjs';
import {ENTRY_SHELTERS,entryShelterSlots,entryClockHour,ENTRY_START_MINUTE,ENTRY_MINUTES_PER_SECOND} from './rules.mjs';
// Deterministic verge placement. Keep vegetation outside the largest playable
// corridor, the vocation courtyard and the White Gate crossing.
export function vergeLayout(count=720){
 let seed=73491;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 const patches=[];
 for(let i=0;i<count;i++){
  const z=25+rand()*117,side=i%2?1:-1;
  const inner=z<108?4.8:6.9;
  const x=side*(inner+rand()*3.1);
  patches.push({x,z,size:.35+rand()*.75,yaw:rand()*Math.PI*2,tint:rand(),flower:rand()<.13});
 }
 return patches;
}
// Local shadow coverage follows the player, not the 150 m world extent.
// Quantization reduces camera recenter churn; the update budget remains fixed.
export function shadowFrame(previous,x,z,dt,coarse=false){
 const valid=Number.isFinite(x)&&Number.isFinite(z);
 const old=previous??{x:0,z:0,elapsed:0,ready:false,updates:0};
 if(!valid)return {...old,refresh:false};
 const gx=Math.round(x/2)*2,gz=Math.round(z/2)*2;
 const elapsed=old.elapsed+Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0));
 const refresh=!old.ready||elapsed>=(coarse?1/12:1/20)-1e-9;
 return refresh?{x:gx,z:gz,elapsed:0,ready:true,updates:old.updates+1,refresh:true}:
 {...old,elapsed,refresh:false};
}
// Smooth regional haze profile, derived from route position rather than time.
export function routeHaze(z){
 const pos=Number.isFinite(z)?z:0;
 const smooth=(lo,hi)=>{const u=Math.max(0,Math.min(1,(pos-lo)/(hi-lo)));return u*u*(3-2*u);};
 const ravine=smooth(25,47)*(1-smooth(70,90));
 const garden=smooth(97,112)*(1-smooth(127,143));
 return .0095+.0035*ravine+.005*garden;
}
// Local presentation clock: twelve real simulation minutes per game day.
export const ENVIRONMENT_DAY_SECONDS=720;
export function environmentFrame(seconds,z,minute=null){
 const elapsed=Number.isFinite(seconds)?Math.max(0,seconds):0;
 const hour=entryClockHour(Number.isFinite(minute)?minute:ENTRY_START_MINUTE+(elapsed%ENVIRONMENT_DAY_SECONDS)*ENTRY_MINUTES_PER_SECOND);
 const elevation=Math.sin((hour-6)*Math.PI/12);
 const smooth=(lo,hi,v)=>{const u=Math.max(0,Math.min(1,(v-lo)/(hi-lo)));return u*u*(3-2*u);};
 const daylight=smooth(-.16,.32,elevation);
 const twilight=(1-smooth(.04,.42,Math.abs(elevation)))*daylight;
 // A repeating mist front, gradual and independent of combat events.
 const mist=smooth(.15,.85,.5-.5*Math.cos(elapsed*Math.PI*2/180));
 const rain=smooth(.58,.95,mist);
 const wetness=smooth(.18,.83,.5-.5*Math.cos((elapsed-15)*Math.PI*2/180));
 return {hour,daylight,twilight,mist,rain,wetness,
  keyIntensity:(.38+2.02*daylight)*(1-.28*mist),
  ambientIntensity:(.72+.93*daylight)*(1-.12*mist),
  fillIntensity:.62+.53*daylight,
  fogDensity:routeHaze(z)*(1+.65*mist+.18*(1-daylight)),
  lightHeight:26+17*Math.max(0,elevation),
  wind:.75+.65*mist};
}
// One distant lightning event per storm front, with a delayed thunder cue.
// Crossings are derived from the clock; no asynchronous timers or replay.
export function stormFrame(previous,seconds,reduced=false){
 const now=Number.isFinite(seconds)?Math.max(0,seconds):0;
 const before=Number.isFinite(previous)?Math.max(0,previous):now;
 const cycle=Math.floor(now/180),age=now-cycle*180-86;
 const thunderAt=cycle*180+87.6;
 const glow=age>=0&&age<.85?Math.sin(Math.PI*age/.85)**2*.34:0;
 return {glow:reduced?0:glow,thunder:now>=before&&before<thunderAt&&now>=thunderAt&&now-thunderAt<.25,stormId:cycle};
}
// Bounded splash emission accumulator. Fractional credit is retained but
// inactive rain and large frame gaps cannot build a backlog.
export function rainSplashBudget(credit,rain,dt,coarse=false){
 const intensity=Math.max(0,Math.min(1,Number.isFinite(rain)?rain:0));
 const step=Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0));
 if(intensity<=.05)return {count:0,credit:0};
 const total=Math.max(0,Math.min(.999999,Number.isFinite(credit)?credit:0))+intensity*(coarse?14:28)*step;
 return {count:Math.min(3,Math.floor(total)),credit:total%1};
}
// Deterministic local rain seeds. Each line has two vertices sharing the
// same wrapped drop position; its endpoint is applied after wrapping.
export function rainSeeds(count=384){
 const n=Math.max(0,Math.min(768,Math.floor(Number.isFinite(count)?count:0)));
 let seed=63127;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 return Array.from({length:n},()=>[(rand()-.5)*24,rand()*12,(rand()-.5)*24]);
}
// Spatial batches let the renderer cull an entire off-screen verge sector.
export function vergeSectors(patches,length=24){
 const span=Number.isFinite(length)&&length>=8?length:24;
 const sectors=new Map();
 for(const p of patches){
  if(!Number.isFinite(p?.x)||!Number.isFinite(p?.z))continue;
  const key=(p.x<0?'west':'east')+':'+Math.floor(p.z/span);
  if(!sectors.has(key))sectors.set(key,[]);
  sectors.get(key).push(p);
 }
 return [...sectors].map(([key,items])=>({key,items}));
}
// Map an ellipse to the square simulation grid. The solver itself is a rectangular approximation.
export function poolGridCell(pool,x,z,cols,rows){
 const [cx,,cz,w,d]=pool,u=(x-cx)/w,v=(z-cz)/d;
 if(u*u+v*v>1)return null;
 const inv=(a,b)=>.5*(Math.sqrt(Math.max(0,2+a*a-b*b+2*Math.SQRT2*a))-Math.sqrt(Math.max(0,2+a*a-b*b-2*Math.SQRT2*a)));
 return [Math.max(0,Math.min(cols-1,Math.round((inv(u,v)+1)*.5*(cols-1)))),Math.max(0,Math.min(rows-1,Math.round((inv(v,u)+1)*.5*(rows-1))))];
}
// Original, reusable meshes for the public prototype. No private Unreal assets.
export function dressWorld({THREE:T,scene,stone2,stone,basalt,gold,jadeGlow,gpuWater=false,textureQuality='high'}){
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
 const textureBudget=worldTextureBudget(textureQuality),ownedTextures=[];
 function bakedTexture(source){
  let image=source;
  if(textureBudget.scale<1){
   image=document.createElement('canvas');image.width=Math.max(1,Math.round(source.width*textureBudget.scale));image.height=Math.max(1,Math.round(source.height*textureBudget.scale));
   image.getContext('2d').drawImage(source,0,0,image.width,image.height);
  }
  const tex=new T.CanvasTexture(image);tex.anisotropy=textureBudget.anisotropy;ownedTextures.push(tex);return tex;
 }
 const texture=bakedTexture(canvas);texture.colorSpace=T.SRGBColorSpace;texture.wrapS=texture.wrapT=T.RepeatWrapping;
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
 const stoneTex=bakedTexture(tile);
 stoneTex.colorSpace=T.SRGBColorSpace;stoneTex.wrapS=stoneTex.wrapT=T.RepeatWrapping;
 for(const m of [stone,stone2,basalt]){m.map=stoneTex;m.bumpMap=stoneTex;m.bumpScale=.05;m.needsUpdate=true;}
 const uvVariants=createGeometryVariants(g=>g.clone(),g=>{
  const attr=g.attributes.position,n=g.attributes.normal,uv=[];
  for(let i=0;i<attr.count;i++){
   const x=attr.getX(i),y=attr.getY(i),z=attr.getZ(i),dx=Math.abs(n.getX(i)),dy=Math.abs(n.getY(i)),dz=Math.abs(n.getZ(i));
   uv.push((dx>dy&&dx>dz?z:x)*.48,(dy>dx&&dy>dz?z:y)*.48);
  }
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
 });
 scene.traverse(o=>{
  if(!o.isMesh||!o.geometry?.attributes.position||!o.geometry.attributes.normal||!(/terrain|Awakening stair|overhead lintel|wall pier/i.test(o.name)))return;
  o.geometry=uvVariants.get(o.geometry);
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
 // The near cliffs provide scale, while the lower-contrast ranges recede into mist.
 // Each family is one instanced draw, with irregular shelves and weathered faces
 // authored into the geometry rather than uniform boulder ellipsoids.
 function karstGeometry(variant){
  const rings=[[.03,1.14],[.23,.97],[.42,1.03],[.57,.83],[.72,.89],[.85,.59],[.94,.48],[1,.17]];
  const points=[],uv=[],tris=[],n=13;
  for(let j=0;j<rings.length;j++)for(let i=0;i<n;i++){
   const [h,r]=rings[j],a=i*Math.PI*2/n;
   const flank=1+.19*Math.sin(a*3+variant)+.10*Math.cos(a*5+.9*j);
   const lean=(h*h-.12)*(.2*Math.sin(variant)+.19);
   points.push(lean+Math.cos(a)*r*flank,h+.016*Math.cos(a*3+j+variant),Math.sin(a)*r*flank+h*h*.19);
   uv.push(Math.cos(a)*r*.48,h*2.54+Math.sin(a)*r*.28);
  }
  for(let j=0;j<rings.length-1;j++)for(let i=0;i<n;i++){
   const a=j*n+i,b=j*n+(i+1)%n;tris.push(a,a+n,b,b,a+n,b+n);
  }
  for(let i=1;i<n-1;i++)tris.push((rings.length-1)*n,(rings.length-1)*n+i+1,(rings.length-1)*n+i);
  const mesh=new T.BufferGeometry();mesh.setAttribute('position',new T.Float32BufferAttribute(points,3));mesh.setAttribute('uv',new T.Float32BufferAttribute(uv,2));mesh.setIndex(tris);mesh.computeVertexNormals();return mesh;
 }
 const farCliff=new T.MeshBasicMaterial({color:0x849c9a,fog:false});
 const middleCliff=new T.MeshLambertMaterial({color:0x82978a,map:stoneTex});
 const nearCliff=new T.MeshLambertMaterial({color:0x647a6a,map:stoneTex});
 const shoulders=[
  [-24,27,6,15,10],[-25,58,8,19,13],[26,41,8,19,11],[24,72,6,17,10],
  [-25,92,8,24,12],[26,98,8,22,12],[-23,122,7,19,11],[23,140,6,17,10],
  [-25,162,10,29,15],[24,165,12,36,12]
 ];
 for(const [count,mat,layer] of [[24,farCliff,0],[22,middleCliff,1],[shoulders.length,nearCliff,2]]){
  const peaks=new T.InstancedMesh(karstGeometry(layer*2.1),mat,count);
  peaks.name=['Distant peaks | blue skyline','Karst foothills | second range','Weathered limestone | cliff shoulders'][layer];
  for(let i=0;i<count;i++){
   const side=i%2?1:-1;
   let place=layer===2?shoulders[i]:layer===0?
      [side*(46+seed()*38),57+seed()*130,8+seed()*10,28+seed()*39,12+seed()*18]:
      [side*(32+seed()*24),23+seed()*151,6+seed()*8,15+seed()*28,8+seed()*14];
   // Layer distant pinnacles behind the White Gate: wide foot, sky gap on axis.
   if(layer===0&&i<4)place=[(i-1.5)*19,175+i%2*7,9+i%3*2,27+i*5,11];
   const [x,z,w,h,d]=place;
   obj.position.set(x,-.2,z);obj.rotation.set(0,seed()*6.283,side*(.015+seed()*.08));obj.scale.set(w,h,d);obj.updateMatrix();
   peaks.setMatrixAt(i,obj.matrix);peaks.setColorAt(i,color.setHSL(.40+seed()*.14,.08+seed()*.14,.53+seed()*.27));
  }
  scene.add(peaks);
 }
 for(const o of scene.children)if(/^(Weathered mountain outcrop|Rock fracture|Mist orchard tree)/.test(o.name))o.visible=false;
 // One background sphere: cool upper sky, painterly striae, a warm western
 // opening, and low teal cloud bands. No particles in the gameplay lane.
 const atmosphere={daylight:{value:1},twilight:{value:0},mist:{value:0},sun:{value:new T.Vector3(-26,43,-22).normalize()},stormGlow:{value:0}};
 const sky=new T.Mesh(new T.SphereGeometry(218,32,18),new T.ShaderMaterial({
  uniforms:atmosphere,
  side:T.BackSide,depthWrite:false,fog:false,
  vertexShader:`varying vec3 dir;void main(){dir=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying vec3 dir;
    uniform float daylight;uniform float twilight;uniform float mist;uniform vec3 sun;uniform float stormGlow;
    float rand(vec2 v){return fract(sin(dot(v,vec2(127.1,311.7)))*43758.54);}
    float noise(vec2 v){vec2 p=floor(v),f=fract(v);f=f*f*(3.-2.*f);
       return mix(mix(rand(p),rand(p+vec2(1,0)),f.x),mix(rand(p+vec2(0,1)),rand(p+1.),f.x),f.y);}
    void main(){
      vec3 d=normalize(dir);float h=max(0.,d.y);
      vec3 col=mix(vec3(.25,.40,.38),vec3(.045,.102,.165),pow(h,.48));
      float warm=exp(-pow((h-.13)*5.8,2.))*max(0.,dot(d.xz,vec2(-.56,.83)));
      col=mix(col,vec3(.54,.38,.25),warm*(.20+.55*twilight));
      vec2 cloud=vec2(atan(d.x,d.z)*5.5,h*22.);cloud.x+=h*4.;
      float tex=.64*noise(cloud)+.25*noise(cloud*2.25)+.11*noise(cloud*5.2);
      float v=exp(-pow((h-.25)*4.2,2.))*smoothstep(.43,.71,tex);
      col=mix(col,vec3(.55,.63,.60),(.36+.35*mist)*v);
      col=mix(mix(vec3(.035,.065,.095),vec3(.012,.022,.055),h),col,daylight);
      col=mix(col,vec3(.22,.30,.31)*(.40+.60*daylight),mist*.30*(1.-h));
      float m=max(0.,dot(d,sun));
      col+=vec3(.21,.16,.09)*pow(m,29.)*daylight*(1.-.8*mist);
      col+=vec3(.62,.47,.27)*smoothstep(.99922,.99956,m)*daylight*(1.-.9*mist);
      col+=vec3(.53,.67,.88)*stormGlow*(.45+.55*h);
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
 const tiles=bakedTexture(roofCanvas);tiles.colorSpace=T.SRGBColorSpace;roofMaterial.map=tiles;roofMaterial.color.setHex(0xadbeae);roofMaterial.emissive.setHex(0x293a30);roofMaterial.emissiveIntensity=.22;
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
 // Scene-specific grounds are assembled in batches. Reserve the walkable
 // corridor for silhouettes and combat tells rather than décor.
 const terraceMat=new T.MeshStandardMaterial({color:0x8c9a83,map:stoneTex,roughness:.87,bumpMap:stoneTex,bumpScale:.029});
 const copper=new T.MeshStandardMaterial({color:0xa45e37,roughness:.62,metalness:.43,map:stoneTex});
 const mossFloor=new T.MeshStandardMaterial({color:0x52744f,map:stoneTex,roughness:.93});
 const sharedUnitBox=new T.BoxGeometry(1,1,1);
 function batch(name,geometry,material,list,shadow=false){
  const draw=new T.InstancedMesh(geometry,material,list.length);draw.name=name;
  for(let i=0;i<list.length;i++){
   const [x,y,z,sx=1,sy=1,sz=1,rx=0,ry=0,rz=0,tint]=list[i];
   obj.position.set(x,y,z);obj.scale.set(sx,sy,sz);obj.rotation.set(rx,ry,rz);
   obj.updateMatrix();draw.setMatrixAt(i,obj.matrix);
   if(tint!==undefined)draw.setColorAt(i,color.setHex(tint));else draw.setColorAt(i,color.setHex(0xffffff));
  }
  draw.castShadow=shadow;draw.receiveShadow=true;scene.add(draw);return draw;
 }
 const railStone=[],topCaps=[],lanternBodies=[],lanternGlass=[],sills=[];
 for(const side of [-1,1]){
  // Lower ravine walls: beyond the camera corridor with a natural broken edge.
  for(const [z,length,height] of [[27,4,1.4],[48,9,1.0],[60,8,1.6],[71,7,1.25],[101,9,1.05],[112,9,.7],[129,10,.8],[138,5,1.2]]){
   const x=side*(z>97?8.3:7.8);
   railStone.push([x,height/2-.14,z,1.15,height,length,0,side*.025,0]);
   topCaps.push([x,height-.12,z,1.35,.17,length+.35,0,side*.025,0]);
  }
  for(const z of [27.8,45.4,61.6,73.4,104,113,129,138,147.4,152]){
   const x=side*(z>98?5.4:4.25);
   lanternBodies.push([x,.36,z,.49,.72,.49],[x,1.28,z,.70,.20,.70]);
   lanternGlass.push([x,1.04,z,.19,.38,.19,0,Math.PI/4,0]);
  }
  // Long stone flanks frame the skyline but never cross a required doorway.
  for(const z of [14.5,21.7,78,94,114.7,122.5,146.3]){
   const x=side*(z===21.7?18.2:z===14.5?9.0:z===146.3?5.2:9.3);
   sills.push([x,.29,z,1.60,.58,1.48],[x,.65,z,1.22,.22,1.17]);
  }
 }
 batch('Ravine terraces | weathered retaining walls',sharedUnitBox,terraceMat,railStone);
 batch('Ravine terraces | bronze weathercaps',sharedUnitBox,carved,topCaps);
 batch('Pilgrim way | stone lamp housings',new T.CylinderGeometry(.45,.59,1,6),copper,lanternBodies);
 batch('Pilgrim way | lamp crystals',new T.OctahedronGeometry(1),jadeGlow,lanternGlass);
 batch('Landmark foundations',sharedUnitBox,carved,sills);
 // The older arches gain a tiered temple silhouette with an unbroken view
 // through the Warrior portal. Roof bottoms sit above the 3.3m arch crowns.
 const roofRows=[],roofRidges=[],brackets=[],lintels=[],fascias=[];
 for(const [x,z,y,sx,sy,sz] of [
  [-11,22.3,4.04,1.83,.66,.55],[0,22.3,4.36,1.80,.68,.62],[11,22.3,4.04,1.83,.66,.55],
  [0,22.9,5.57,1.13,.76,.43],[-11.1,22.9,5.06,1.01,.66,.40],[11.1,22.9,5.06,1.01,.66,.40],
  [5.7,120.8,1.73,1.28,.88,.53],[-6.9,125.2,.71,1.00,.78,.49]
 ]){
  // Reuse the pitched roof profile, but rotate its ridge across the façade.
  roofRows.push([x,y,z,sx,sy,sz,0,Math.PI/2,0]);
  roofRidges.push([x,y+4.02*sy,z,1,12.6*sz,1,0,0,Math.PI/2]);
 }
 for(const x of [-16.6,-13.6,-10.6,-7.6,-4.6,-1.52,1.52,4.6,7.6,10.6,13.6,16.6]){
  brackets.push([x,5.27,21.8,.49,.48,1.03,0,0,0]);
  lintels.push([x,2.62,22.57,.36,5.25,.88]);
 }
 for(const [x,w,h] of [[-11,10.9,4.77],[0,11.1,5.01],[11,10.9,4.77]]){
  lintels.push([x,h-.66,22.55,w,1.45,.92]);
  fascias.push([x,h-.13,21.94,w,.11,.20],[x,h-1.30,21.94,w,.085,.20]);
 }
 for(const [x,y,w] of [[0,6.24,5.1],[-11.1,5.63,4.8],[11.1,5.63,4.8]]){
  lintels.push([x,y,22.77,w,1.20,2.1]);fascias.push([x,y+.27,21.67,w,.08,.28]);
 }
 batch('Temple wall | upper stone beams and piers',sharedUnitBox,carved,lintels);
 batch('Temple wall | warm bronze bands',sharedUnitBox,copper,fascias);
 batch('Vocation terrace | six tiled eaves',roofGeo,roofMaterial,roofRows);
 batch('Vocation terrace | finished ridge rails',new T.CylinderGeometry(.09,.08,1,10),copper,roofRidges);
 batch('Vocation terrace | dougong bracket ends',sharedUnitBox,timber,brackets);
 // Inset stone patterns distinguish the three play spaces, without replacing
 // their bright rings or making surfaces visually read as a hazard.
 const laneSlabs=[],terrainH=(x,z)=>.10*Math.sin(z*.17+x*.11)+.09*Math.cos(x*.4+z*.08);
 for(let j=0;j<16;j++){
  const z=45.5+j*1.78;
  for(const i of [-1,0,1]){
   const x=i*.95+(j%2?.10:-.10);
   laneSlabs.push([x,terrainH(x,z)+.043,z,.93+seed()*.07,.085,1.52+seed()*.13,0,(seed()-.5)*.11,0,i===0?0xd8d9ba:0xa6b19b]);
  }
 }
 for(let j=0;j<11;j++){
  const z=131.8+j*1.22;
  for(const i of [-1,0,1]){
   const x=i*1.17;
   laneSlabs.push([x,terrainH(x,z)+.052,z,1.12,.09,1.02+seed()*.10,0,(seed()-.5)*.07,0,i===0?0xe7ddbd:0xc0bba2]);
  }
 }
 batch('Training road and White Gate | staggered hand-cut stone',sharedUnitBox,terraceMat,laneSlabs);
 const tilesInRing=[];
 for(const [z,r,amount] of [[33,5.65,18],[88,11.63,30]]){
  for(let i=0;i<amount;i++){
   const a=i*Math.PI*2/amount;
   tilesInRing.push([Math.cos(a)*r,.265,z+Math.sin(a)*r,.57,.024,.64,0,-a+Math.PI*.25,0,i%2?0xc1a78f:0xd1c7a0]);
  }
 }
 batch('Practice court and arena | inset stone compass marks',sharedUnitBox,terraceMat,tilesInRing);
 const pavilionPosts=[];
 for(const [x,z,y] of [[5.7,120.8,4.6],[-6.9,125.2,3.27]])
  for(const dx of [-2.3,2.3])for(const dz of [-1.45,1.45])pavilionPosts.push([x+dx,y*.5,z+dz,.22,y,.22]);
 batch('Instructor precinct | open pavilion supports',new T.CylinderGeometry(.7,1,1,9),timber,pavilionPosts);
 // Shallow marsh basins sit outside the lanes. Surface striae are baked into
 // a texture (no heavy reflection buffer) and lit by the same palette.
 const pond=document.createElement('canvas');pond.width=128;pond.height=64;const water=pond.getContext('2d');
 const wg=water.createLinearGradient(0,0,0,64);wg.addColorStop(0,'#546f64');wg.addColorStop(.42,'#355e58');wg.addColorStop(1,'#50635b');
 water.fillStyle=wg;water.fillRect(0,0,128,64);
 for(let i=0;i<54;i++){
  const x=seed()*136-9,y=seed()*64;
  water.fillStyle=i%4?'rgba(150,211,178,.10)':'rgba(228,207,152,.24)';water.fillRect(x,y,6+seed()*47,1);
 }
 const ripples=bakedTexture(pond);ripples.colorSpace=T.SRGBColorSpace; ripples.wrapS=ripples.wrapT=T.RepeatWrapping; const still=new T.MeshBasicMaterial({map:ripples,color:0xa6c6b7});
 const pools=[[-8.8,.20,106,3.65,4.6],[9.6,.20,111,4.4,5.3],[-8.55,.21,117,3.7,4.1],[10,.20,130,4.05,5.7],[-11,.19,36,3.9,5.4]];
 const banks=[];
 for(const [x,y,z,w,d] of pools)for(let i=0;i<31;i++){
  const a=(i+(seed()-.5)*.32)*Math.PI*2/31,h=.16+seed()*.14,r=.27+seed()*.18;
  banks.push([x+Math.cos(a)*(w+.14),y-.027,z+Math.sin(a)*(d+.14),r,h,r*(1.18+seed()*.5),
              (seed()-.5)*.3,a,(seed()-.5)*.35,i%3?0x9ba88c:0xb6b298]);
 }
 batch('Mist gardens | layered cobblestone banks',new T.IcosahedronGeometry(1,1),terraceMat,banks);
 batch('Mist gardens | stone-lined pools',new T.CircleGeometry(1,24),mossFloor,pools.map(([x,y,z,w,d])=>[x,y,z,w+.31,d+.38,1,-Math.PI/2]));
 batch('Mist gardens | hand-painted water',new T.CircleGeometry(1,24),still,pools.filter((_,i)=>!gpuWater||i!==1).map(([x,y,z,w,d])=>[x,y+.018,z,w,d,1,-Math.PI/2]));
 let fluid=null,waterMesh=null,waterGeometry=null,waterMaterial=null,waterRevision=-1,rippleDistance=0,waterAwake=false;
 const waterLOD=createPhysicsLOD();
 const pool=pools[1],cols=32,rows=32;
 if(gpuWater){
  const f=makeFluidGrid(cols,rows,0);f.dx=2*pool[3]/(cols-1);f.depth=.3;f.damping=.993;
  fluid=createHybridFluid(f);
  waterGeometry=new T.BufferGeometry();
  const pos=[],uv=[],indices=[];
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
   const u=i/(cols-1)*2-1,v=j/(rows-1)*2-1;
   const x=u*Math.sqrt(1-v*v*.5),z=v*Math.sqrt(1-u*u*.5);
   pos.push(x*pool[3],0,z*pool[4]);uv.push((x+1)*.5,(z+1)*.5);
   if(i+1<cols&&j+1<rows){const k=j*cols+i;indices.push(k,k+cols,k+1,k+1,k+cols,k+cols+1);}
  }
  waterGeometry.setAttribute('position',new T.Float32BufferAttribute(pos,3).setUsage(T.DynamicDrawUsage));
  waterGeometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));waterGeometry.setIndex(indices);waterGeometry.computeVertexNormals();
  waterMaterial=new T.MeshStandardMaterial({map:ripples,color:0xa6c6b7,roughness:.42,metalness:.12,side:T.DoubleSide});
  waterMesh=new T.Mesh(waterGeometry,waterMaterial);waterMesh.name='Mist gardens | interactive shallow water';waterMesh.position.set(pool[0],pool[1]+.026,pool[2]);waterMesh.frustumCulled=false;scene.add(waterMesh);
 }
 function stepWater(dt,x,z,distance,averageMs=null){
  if(!fluid)return;
  const cell=poolGridCell(pool,x,z,cols,rows);
  let disturbed=false;
  if(cell&&distance>0){rippleDistance+=distance;if(rippleDistance>=.35){disturbed=fluid.disturb(...cell,Math.min(.018,.006+distance*.025));waterAwake||=disturbed;rippleDistance=0;}}
  else if(!cell)rippleDistance=0;
  if(averageMs!==null&&!waterAwake)return;
  const batch=averageMs===null?dt:waterLOD.sample(dt,Math.max(0,Math.hypot(x-pool[0],z-pool[2])-Math.max(pool[3],pool[4])),averageMs,disturbed);
  if(batch>0)fluid.advance(batch);
  if(fluid.revision()===waterRevision)return;waterRevision=fluid.revision();
  const state=fluid.state(),p=waterGeometry.attributes.position;
  for(let i=0;i<p.count;i++)p.setY(i,state[i*4]);
  p.needsUpdate=true;waterGeometry.computeVertexNormals();
 }
 // Wind-shaped conifer silhouettes, with upturned strata and color separation.
 // Trunks, boughs and leaves are three instance sets for the whole route.
 const logs=[],forks=[],fans=[];
 const grove=[[10,31,1],[-11,45,1],[-10,53,.85],[10,66,.9],[-10,75,.9],[12,101,1.1],
  [-12,108,1.1],[-8.3,112,.82],[-12,124,1.15],[8.6,126,1],[13,132,1.2],[9.2,138,.86],[-9.9,148,1.31],
  [13.1,145,1.15],[-16,128,1.15],[18,115,1.06],[-16,101,1.1],[16,152,1.32]];
 for(const [x,z,size] of grove){
  const side=x<0?-1:1,spread=.76+seed()*.38;
  logs.push([x,2.08*size,z,.31*size,4.18*size,.31*size,0,0,-side*.13]);
  for(let i=0;i<4;i++){
   const y=(2.03+i*.69)*size,ux=x+side*(.15+i*.26)*size,zz=z+(i%2?.30:-.29)*size;
   const w=(1.94-i*.25)*size*spread;
   forks.push([ux,y-.16,zz,.10*size,w*1.33,.11*size,.15,0,side*.99]);
   fans.push([ux+side*w*.29,y+.13,zz,w,.34*size,w*.62,.10,i*.47,side*.10,i%2?0xa3bd92:0x8da785]);
   fans.push([ux-side*w*.23,y+.14,zz+.32,w*.66,.25*size,w*.54,0,i+1,-side*.07,0x789973]);
  }
  fans.push([x+side*.66*size,4.87*size,z,.91*size,.45*size,.87*size,.03,0,-side*.17,0x9eb184]);
 }
 batch('Grove | slanted weathered trunks',new T.CylinderGeometry(.53,1,1,8),timber,logs);
 batch('Grove | swept branches',new T.CylinderGeometry(.56,1,1,6),timber,forks);
 batch('Grove | layered pine shelves',new T.IcosahedronGeometry(1,1),mossFloor,fans);
 // The arena's raised broken colonnade marks a change of scale without
 // swallowing the combat rings. The White Gate stays a 7m open arch below it.
 const steps=[],columnsBig=[],capstones=[],runeLights=[];
 for(let i=0;i<11;i++){
  const a=Math.PI*.12+i*Math.PI*.076;
  const x=15.5*Math.cos(a),z=88+12.8*Math.sin(a),height=2.95+(i%4)*.71;
  steps.push([x,.13,z,2.62,.30,2.4,0,-a,0]);
  columnsBig.push([x,height*.52,z,.72,height,.72,0,0,(i%3-1)*.05]);
  capstones.push([x,height+.18,z,1.06,.34,1.06,0,-a,0]);
 }
 for(const side of [-1,1])for(let i=0;i<3;i++){
  const x=side*(5.0+i*1.46),z=146.4+i*.94,h=7.65-i*1.05;
  steps.push([x,.21,z,1.62,.43,1.55]);columnsBig.push([x,h*.50,z,.75,h,.75]);
  capstones.push([x,h+.16,z,1.06,.38,1.06]);runeLights.push([x,h+.49,z,.14,.41,.14]);
 }
 batch('Arena and White Gate | reinforced plinths',sharedUnitBox,terraceMat,steps);
 batch('Arena and White Gate | monumental piers',new T.CylinderGeometry(.50,.69,1,8),arcadeMat,columnsBig);
 batch('Arena and White Gate | gilded cornices',sharedUnitBox,copper,capstones);
 batch('White Gate | pearl finials',new T.OctahedronGeometry(1),jadeGlow,runeLights);
 // Small vegetation silhouettes give ground-level depth. Spatial instanced
 // batches allow frustum culling without individual plant objects.
 const bladePositions=[],bladeColors=[];
 for(let i=0;i<7;i++){
  const angle=i*2.399963,dx=Math.cos(angle),dz=Math.sin(angle),r=.035+(i%3)*.026;
  const height=.24+(i%4)*.076,w=.021+(i%2)*.008;
  const x=dx*r,z=dz*r,tx=-dz*w,tz=dx*w;
  bladePositions.push(x-tx,0,z-tz,x+tx,0,z+tz,x+dx*.105,height,z+dz*.105);
  bladeColors.push(.42,.52,.31,.52,.65,.37,.91,.95,.69);
 }
 const blades=new T.BufferGeometry();
 blades.setAttribute('position',new T.Float32BufferAttribute(bladePositions,3));
 blades.setAttribute('color',new T.Float32BufferAttribute(bladeColors,3));
 blades.computeVertexNormals();
 const grassMat=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.95,color:0x9db17c});
 const reducedWind=Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
 const windTime={value:0},windStrength={value:reducedWind?0:1};
 // Local vertex displacement leaves the root anchored; instance offsets
 // provide a continuous phase field across sectors. No per-plant CPU updates.
 grassMat.onBeforeCompile=shader=>{
  shader.uniforms.cwWindTime=windTime;shader.uniforms.cwWindStrength=windStrength;
  shader.vertexShader='uniform float cwWindTime;\nuniform float cwWindStrength;\n'+shader.vertexShader;
  shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
    #ifdef USE_INSTANCING
      vec3 cwOrigin = instanceMatrix[3].xyz;
      float cwPhase = cwWindTime * 1.6 + cwOrigin.x * 0.31 + cwOrigin.z * 0.18;
      float cwFlex = position.y * position.y * cwWindStrength;
      transformed.x += sin(cwPhase) * cwFlex * 0.30;
      transformed.z += cos(cwPhase * 0.73) * cwFlex * 0.20;
    #endif`);
 };
 grassMat.customProgramCacheKey=()=> 'cw-verge-wind-v1';
 const sectors=vergeSectors(vergeLayout()),vergeDraws=[],vergeBatches=[];
 let vergeKey='',vergeUpdates=0;
 const stemGeometry=new T.CylinderGeometry(.65,1,1,5),bloomGeometry=new T.IcosahedronGeometry(1,0);
 const bloomMaterial=new T.MeshStandardMaterial({color:0xffffff,roughness:.8});
 for(const sector of sectors){
  const grasses=[],stems=[],blooms=[];
  for(const p of sector.items){
   const {x,z,size,yaw,tint,flower}=p,y=terrainH(x,z);
   grasses.push([x,y,z,size,size,size,0,yaw,0,tint>.5?0xd2e4a5:0x8baf84]);
   if(flower){
    stems.push([x,y+.18*size,z,.013*size,.36*size,.013*size]);
    blooms.push([x,y+.36*size,z,.08*size,.04*size,.08*size,0,yaw,0,tint>.5?0xead7a5:0xb8c9c3]);
   }
  }
  for(const [name,geometry,material,list] of [
   ['grass tufts',blades,grassMat,grasses],['wildflower stems',stemGeometry,mossFloor,stems],['wildflower heads',bloomGeometry,bloomMaterial,blooms]
  ]){
   if(!list.length)continue;
   const draw=batch('Pilgrim road | '+name+' | '+sector.key,geometry,material,list);
   draw.computeBoundingSphere();draw.boundingSphere.radius+=.2;
   vergeDraws.push(draw);
   vergeBatches.push({draw,capacity:list.length,kind:name==='grass tufts'?'grass':'flower',centerZ:Number(sector.key.split(':')[1])*24+12});
  }
 }
 // A bounded camera-near rain volume uses one draw and analytic GPU motion.
 const reducedRain=Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
 const rainCount=globalThis.matchMedia?.('(pointer:coarse)')?.matches?192:384;
 const rainPositions=[],rainEnds=[];
 for(const drop of rainSeeds(rainCount)){rainPositions.push(...drop,...drop);rainEnds.push(0,1);}
 const rainGeometry=new T.BufferGeometry();
 rainGeometry.setAttribute('position',new T.Float32BufferAttribute(rainPositions,3));
 rainGeometry.setAttribute('aEnd',new T.Float32BufferAttribute(rainEnds,1));
 const rainUniforms={uTime:{value:0},uRain:{value:0},uWind:{value:1},uDrift:{value:0}};
 const rainMaterial=new T.ShaderMaterial({uniforms:rainUniforms,transparent:true,depthWrite:false,
  vertexShader:`attribute float aEnd;uniform float uTime;uniform float uWind;uniform float uDrift;
   varying float vFade;void main(){
    float y=mod(position.y-uTime*8.0,12.0);
    vec3 p=vec3(mod(position.x+uDrift+12.,24.)-12.,y,position.z);
    p+=vec3(-.055*uWind,.32,0.)*aEnd;
    vFade=smoothstep(0.,1.,y)*(1.-smoothstep(10.,12.,y))*(1.-smoothstep(8.,12.,length(p.xz)));
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
   }`,
  fragmentShader:`uniform float uRain;varying float vFade;
   void main(){gl_FragColor=vec4(.70,.83,.91,.32*uRain*vFade);}`
 });
 const rainMesh=new T.LineSegments(rainGeometry,rainMaterial);rainMesh.name='Local weather | rain';rainMesh.frustumCulled=false;rainMesh.visible=false;scene.add(rainMesh);
 // Fixed world-space splash pool: existing rings remain at their impact
 // sites when the player moves. New impacts sample the walkable surface.
 const splashCapacity=globalThis.matchMedia?.('(pointer:coarse)')?.matches?12:24;
 const splashGeometry=new T.RingGeometry(.76,1,12);splashGeometry.rotateX(-Math.PI/2);
 const splashMaterial=new T.MeshBasicMaterial({color:0x9fc9d0,transparent:true,opacity:0,depthWrite:false,side:T.DoubleSide});
 const splashMesh=new T.InstancedMesh(splashGeometry,splashMaterial,splashCapacity);
 splashMesh.name='Local weather | ground rain ripples';splashMesh.frustumCulled=false;splashMesh.visible=false;scene.add(splashMesh);
 const splashObject=new T.Object3D(),splashes=Array.from({length:splashCapacity},()=>({age:1,x:0,y:0,z:0}));
 let splashCredit=0,splashCursor=0,splashSequence=0,weatherTime=null,rainDrift=0,activeDrops=rainCount,splashesEnabled=true;
 function setWeatherQuality({rainFraction=1,splashes:enableSplashes=true}={}){
  activeDrops=Math.max(0,Math.min(rainCount,Math.floor(rainCount*rainFraction)));
  rainGeometry.setDrawRange(0,activeDrops*2);splashesEnabled=!!enableSplashes;
  if(!splashesEnabled){for(const s of splashes)s.age=1;splashCredit=0;splashMesh.visible=false;}
 }
 function stepSplashes(rain,x,z,dt,terrain){
  for(const s of splashes)s.age=Math.min(1,s.age+dt);
  const budget=rainSplashBudget(splashCredit,reducedRain?0:rain,dt,splashCapacity===12);
  splashCredit=budget.credit;
  if(typeof terrain==='function')for(let j=0;j<budget.count;j++){
   const i=splashSequence++,angle=i*2.399963,dist=1.1+((i*37)%97)/97*5.2;
   const px=x+Math.cos(angle)*dist,pz=z+Math.sin(angle)*dist;
   const h=terrain(px,pz);if(!Number.isFinite(h))continue;
   Object.assign(splashes[splashCursor],{x:px,y:h+.035,z:pz,age:0});
   splashCursor=(splashCursor+1)%splashCapacity;
  }
  let active=0;
  for(let i=0;i<splashCapacity;i++){
   const s=splashes[i],u=s.age/.55,live=u<1&&!reducedRain;
   if(live)active++;
   splashObject.position.set(s.x,s.y,s.z);
   splashObject.scale.setScalar(live?.035+.22*Math.sin(Math.PI*u/2):0);
   splashObject.updateMatrix();splashMesh.setMatrixAt(i,splashObject.matrix);
  }
  splashMesh.instanceMatrix.needsUpdate=true;
  splashMaterial.opacity=.23*rain;
  splashMesh.visible=active>0&&rain>.05;
 }
 const wetMaterials=[...new Set([stone,stone2,basalt,terraceMat,mossFloor])].filter(mat=>Number.isFinite(mat.roughness)).map(mat=>({mat,roughness:mat.roughness,color:mat.color.clone()}));
 function setWeather(frame,x,z,seconds,ground,terrain){
  const rain=frame.rain,wet=frame.wetness;
  rainMesh.position.set(x,ground,z);
  const dt=weatherTime===null?0:Math.max(0,Math.min(.1,seconds-weatherTime));weatherTime=seconds;
  rainDrift=(rainDrift+dt*frame.wind*.7)%24;
  rainUniforms.uTime.value=seconds%1.5;rainUniforms.uDrift.value=rainDrift;
  if(splashesEnabled)stepSplashes(rain,x,z,dt,terrain);
  rainUniforms.uRain.value=rain;rainUniforms.uWind.value=frame.wind;
  rainMesh.visible=!reducedRain&&activeDrops>0&&rain>.01;
  for(const {mat,roughness,color} of wetMaterials){
   mat.roughness=roughness*(1-.40*wet);mat.color.copy(color).multiplyScalar(1-.19*wet);
  }
 }
 function disposeWeather(){
  scene.remove(rainMesh,splashMesh);rainGeometry.dispose();rainMaterial.dispose();splashMesh.dispose();splashGeometry.dispose();splashMaterial.dispose();
  for(const {mat,roughness,color} of wetMaterials){mat.roughness=roughness;mat.color.copy(color);}
 }
 function setEnvironment(frame){
  atmosphere.daylight.value=frame.daylight;atmosphere.twilight.value=frame.twilight;atmosphere.mist.value=frame.mist;
  atmosphere.sun.value.set(-26,frame.lightHeight,-22).normalize();
  atmosphere.stormGlow.value=frame.stormGlow??0;
  windStrength.value=reducedWind?0:frame.wind;
 }
 function stepVerge(dt){windTime.value=(windTime.value+Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0)))%3600;}
 function setVergeQuality(z,level='high'){
  if(!Number.isFinite(z))return false;
  const cell=Math.floor(z/4),key=level+':'+cell;if(key===vergeKey)return false;vergeKey=key;vergeUpdates++;
  const center=cell*4+2;
  for(const b of vergeBatches){
   // Distance to sector edge, not center: retain detail near sector boundaries.
   const distance=Math.max(0,Math.abs(center-b.centerZ)-12);
   b.draw.count=vergeQualityCount(b.capacity,b.kind,distance,level);
   b.draw.visible=b.draw.count>0;
  }
  return true;
 }
 function vergeStats(){return {sectors:sectors.length,draws:vergeDraws.length,plants:sectors.reduce((n,s)=>n+s.items.length,0),wind:windStrength.value>0,activeDraws:vergeBatches.filter(b=>b.draw.visible).length,activeInstances:vergeBatches.reduce((n,b)=>n+b.draw.count,0),capacity:vergeBatches.reduce((n,b)=>n+b.capacity,0),qualityUpdates:vergeUpdates};}
 function disposeVerge(){for(const draw of vergeDraws){scene.remove(draw);draw.dispose?.();}blades.dispose();stemGeometry.dispose();bloomGeometry.dispose();grassMat.dispose();bloomMaterial.dispose();}
 // Covered roadside rest bays, using existing stone and roof materials.
 const bayPosts=[],bayRoofs=[],bayBases=[];
 for(const bay of ENTRY_SHELTERS){
  const {x,z}=bay,y=terrainH(x,z);
  bayBases.push([x,y+.035,z,3.2,.07,3]);
  for(const dx of [-1.5,1.5])for(const dz of [-1.4,1.4])bayPosts.push([x+dx,terrainH(x+dx,z+dz)+1.15,z+dz,.10,2.3,.10]);
  bayRoofs.push([x,y+2.42,z,3.45,.17,3.25]);
 }
 batch('Rain bays | raised stone pads',sharedUnitBox,terraceMat,bayBases);
 batch('Rain bays | posts',sharedUnitBox,timber,bayPosts,true);
 batch('Rain bays | covered roofs',sharedUnitBox,roofMaterial,bayRoofs,true);
 // Physical treasure chest is on the playable route, rather than in the atlas' side vignette.
 for(const o of scene.children)if(/Armour chest \||Chest rivet/.test(o.name)){o.position.x-=12;o.position.z+=9;}
 return {update(seconds){ripples.offset.set((seconds*.012)%1,(seconds*.004)%1);},shelterSlots:entryShelterSlots(),disposeSharedPrimitives(){sharedUnitBox.dispose();uvVariants.dispose();for(const texture of ownedTextures)texture.dispose();ownedTextures.length=0;},textureStats:()=>({quality:textureQuality,...textureBudget,count:ownedTextures.length,pixels:ownedTextures.reduce((sum,t)=>sum+t.image.width*t.image.height,0),uvVariants:uvVariants.stats()}),setEnvironment,setWeather,setWeatherQuality,disposeWeather,weatherStats:()=>({rain:rainUniforms.uRain.value,visible:rainMesh.visible,drops:rainCount,activeDrops,splashesEnabled,splashCapacity,splashesVisible:splashMesh.visible}),stepVerge,setVergeQuality,vergeStats,disposeVerge,stepWater,waterStats:()=>fluid?{...fluid.stats(),awake:waterAwake,lod:waterLOD.stats()}:null,disposeWater(){fluid?.dispose();if(waterMesh){scene.remove(waterMesh);waterGeometry.dispose();waterMaterial.dispose();}}};

}
