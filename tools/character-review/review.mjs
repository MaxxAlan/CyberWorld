import * as T from './vendor/three/build/three.module.js';
import { GLTFLoader } from './vendor/three/examples/jsm/loaders/GLTFLoader.js';

const $=id=>document.getElementById(id), message=s=>$('status').textContent=s;
const W=960,H=540,SECONDS=8;
const scene=new T.Scene();
scene.background=new T.Color(0x25252e);
const gl=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
gl.setSize(W,H);
gl.outputColorSpace=T.SRGBColorSpace;
gl.toneMapping=T.NeutralToneMapping;
scene.add(new T.HemisphereLight(0xfcf4ef,0x635b5d,1.7));
for(const [xyz,power,color] of [[[2,4,3],2.3,0xffebd9],[[-3,1,-2],1.3,0xffcbbb],[[-2,2,2],.65,0xc4d5ff]]){
  const light=new T.DirectionalLight(color,power);
  light.position.set(...xyz);scene.add(light);
}
const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;$('frame').append(canvas);
const ctx=canvas.getContext('2d'),loader=new GLTFLoader(), slots=[null,null], revision=[0,0];
const camera=new T.OrthographicCamera(),target=new T.Vector3(0,.99,0);
const clock=new T.Clock();
let active=false,videoURL=null,phase=.17;
const ids=['before','after'];
function readJSON(bytes){
  const d=new DataView(bytes);
  if(d.byteLength<20||d.getUint32(0,true)!==0x46546c67||d.getUint32(4,true)!==2||d.getUint32(8,true)!==d.byteLength||d.getUint32(16,true)!==0x4e4f534a||d.getUint32(12,true)>d.byteLength-20)throw Error('File không phải GLB 2 hợp lệ.');
  const meta=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,d.getUint32(12,true))));
  if([...(meta.images??[]),...(meta.buffers??[])].some(entry=>entry.uri))throw Error('Hãy xuất GLB nhúng toàn bộ ảnh và buffer, không link ngoài.');
}
function dispose(s){
  const geometry=new Set(), materials=new Set(), textures=new Set();
  s.gltf.scene.traverse(o=>{
    if(o.geometry)geometry.add(o.geometry);
    for(const mat of o.isMesh?[o.material].flat():[]){
      materials.add(mat);
      for(const v of Object.values(mat))if(v?.isTexture)textures.add(v);
    }
  });
  scene.remove(s.root);
  for(const list of [textures,materials,geometry])for(const x of list)x.dispose();
  s.mixer.uncacheRoot(s.gltf.scene);
}
async function load(i,file){
  const tick=++revision[i],select=$(ids[i]+'Clip');
  if(slots[i])dispose(slots[i]);slots[i]=null;
  select.replaceChildren(new Option('Tư thế tĩnh',''));
  $('start').disabled=true;
  if(!file){$('start').disabled=!slots.some(Boolean);return}
  try{
    if(file.size>64*1024*1024)throw Error('Tối đa 64 MiB cho một GLB.');
    const bytes=await file.arrayBuffer();readJSON(bytes);
    const gltf=await loader.parseAsync(bytes,'');
    const root=new T.Group(),mixer=new T.AnimationMixer(gltf.scene);root.add(gltf.scene);
    const s={gltf,root,mixer,action:null,name:file.name};
    if(tick!==revision[i]){dispose(s);return}
    const box=new T.Box3().setFromObject(gltf.scene),size=box.getSize(new T.Vector3());
    const scale=1.9/Math.max(size.x,size.y,size.z);
    if(!Number.isFinite(scale)||scale<=0){dispose(s);throw Error('GLB không có mesh đo được.')}
    const center=box.getCenter(new T.Vector3());gltf.scene.position.set(-center.x,-box.min.y,-center.z);
    root.scale.setScalar(scale);scene.add(root);slots[i]=s;
    gltf.animations.forEach((c,k)=>select.add(new Option(c.name||('Clip '+(k+1)),String(k))));
    message(file.name+' đã nạp · '+gltf.animations.length+' clip.');
  }catch(e){if(tick===revision[i])message(e.message);}
  if(tick===revision[i])$('start').disabled=!slots.some(Boolean);
}
for(let i=0;i<2;i++){
 const field=$(ids[i]),select=$(ids[i]+'Clip');
 field.addEventListener('change',()=>load(i,field.files[0]));
 select.addEventListener('change',()=>{
   const s=slots[i];if(!s)return;s.mixer.stopAllAction();
   s.action=select.value===''?null:s.mixer.clipAction(s.gltf.animations[+select.value]);
   s.action?.reset().play();s.mixer.update(0);
 });
}
function draw(angle){
  gl.setScissorTest(true);
  for(let i=0;i<2;i++){
    const x=i*W/2;
    slots.forEach((s,k)=>{if(s)s.root.visible=i===k;});
    camera.left=-1.15*W/2/H;camera.right=-camera.left;camera.top=1.15;camera.bottom=-1.15;
    camera.near=.01;camera.far=50;camera.updateProjectionMatrix();
    camera.position.set(Math.sin(angle)*4,1.23,Math.cos(angle)*4);camera.lookAt(target);
    gl.setScissor(x,0,W/2,H);gl.setViewport(x,0,W/2,H);gl.render(scene,camera);
  }
  gl.setScissorTest(false);
  ctx.drawImage(gl.domElement,0,0);ctx.fillStyle='#ffffff25';ctx.fillRect(W/2,0,1,H);
  ctx.font='600 19px system-ui';ctx.fillStyle='#121219e8';ctx.fillRect(0,0,W,52);
  for(let i=0;i<2;i++){
    const s=slots[i];const x=15+i*W/2;
    ctx.fillStyle='#f5e8d5';ctx.fillText((i?'SAU':'TRƯỚC')+' · '+(s?.name??'Chưa nạp'),x,23,W/2-24);
    ctx.font='14px system-ui';ctx.fillStyle='#c8bcae';ctx.fillText(s?.action?.getClip().name??'Tư thế tĩnh / turntable',x,43,W/2-24);
    ctx.font='600 19px system-ui';
  }
}
let startAt=0,deadline=0;
function tick(now){
  const dt=Math.min(.045,clock.getDelta());
  slots.forEach(s=>s?.mixer.update(dt));
  const a=active?2*Math.PI*Math.min(1,(now-startAt)/(1000*SECONDS)):phase;
  draw(a);requestAnimationFrame(tick);
  if(active&&now>=deadline){active=false;watch.stop();}
}
let watch;
$('start').onclick=()=>{
 if(active)return;
 if(!window.MediaRecorder||!canvas.captureStream){message('Trình duyệt không hỗ trợ quay canvas. Hãy mở bằng Chrome hoặc Edge.');return;}
 const mime=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));
 if(!mime){message('Trình duyệt không hỗ trợ ghi WebM.');return;}
 $('download').hidden=true;if(videoURL)URL.revokeObjectURL(videoURL);
 const stream=canvas.captureStream(30),chunks=[];
 watch=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:4000000});
 watch.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
 watch.onstop=()=>{
   stream.getTracks().forEach(t=>t.stop());
   const result=new Blob(chunks,{type:mime});
   if(result.size){
     videoURL=URL.createObjectURL(result);
     const a=$('download');a.href=videoURL;a.download='CyberWorld-GLB-review.webm';a.hidden=false;
     message('Đã quay video · '+(result.size/1024/1024).toFixed(1)+' MiB.');
   }else message('Trình ghi không tạo được video.');
   for(const id of ids){$(id).disabled=false;$(id+'Clip').disabled=false;}
   $('start').disabled=false;
 };
 watch.onerror=()=>{active=false;stream.getTracks().forEach(t=>t.stop());message('Trình ghi video bị lỗi.');$('start').disabled=false;for(const id of ids){$(id).disabled=false;$(id+'Clip').disabled=false;}};
 for(const id of ids){$(id).disabled=true;$(id+'Clip').disabled=true;}
 $('start').disabled=true;slots.forEach(s=>{s?.action?.reset().play();s?.mixer.update(0);});
 startAt=performance.now();deadline=startAt+SECONDS*1000;active=true;
 watch.addEventListener('stop',()=>{active=false;},{once:true});
 watch.start(250);message('Đang quay 8 giây…');
};
requestAnimationFrame(tick);
