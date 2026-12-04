// Original procedural Web Audio. No network, recorded voices, or third-party samples.
export function createSound(){
 let ctx,master,ambience,analyser,buf,readback;
 const events=[];let enabled=true;
 try{enabled=localStorage.getItem('cyberworld.audio')!=='off';}catch{}
 const Audio=globalThis.AudioContext??globalThis.webkitAudioContext;
 function unlock(){
  if(!Audio||!enabled)return;
  try{
   if(!ctx){
    ctx=new Audio();master=ctx.createGain();master.gain.value=.33;
    analyser=ctx.createAnalyser();analyser.fftSize=256;readback=new Float32Array(analyser.fftSize);
    master.connect(analyser);analyser.connect(ctx.destination);
    buf=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);
    const a=buf.getChannelData(0);let x=0,s=2153;
    for(let i=0;i<a.length;i++){s=(Math.imul(s,1664525)+1013904223)>>>0;x=x*.92+(s/4294967296-.5)*.08;a[i]=x*3.8;}
    ambience=ctx.createBufferSource();ambience.buffer=buf;ambience.loop=true;
    const filter=ctx.createBiquadFilter(), gain=ctx.createGain();
    filter.type='lowpass';filter.frequency.value=280;gain.gain.value=.10;
    ambience.connect(filter);filter.connect(gain);gain.connect(master);ambience.start();
   }
   if(ctx.state==='suspended')ctx.resume().catch(()=>{});
  }catch{}
 }
 function toggle(){
  enabled=!enabled;
  try{localStorage.setItem('cyberworld.audio',enabled?'on':'off');}catch{}
  if(enabled)unlock();
  if(master)master.gain.setTargetAtTime(enabled?.33:0,ctx.currentTime,.035);
  return enabled;
 }
 function tone(freq,to,dur,amp,type='sine',delay=0){
  const t=ctx.currentTime+delay,g=ctx.createGain(),o=ctx.createOscillator();
  o.type=type;o.frequency.setValueAtTime(freq,t);o.frequency.exponentialRampToValueAtTime(to,t+dur);
  g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(amp,t+Math.min(.02,dur*.2));g.gain.exponentialRampToValueAtTime(.0001,t+dur);
  o.connect(g);g.connect(master);o.start(t);o.stop(t+dur+.01);o.onended=()=>{o.disconnect();g.disconnect();};
 }
 function noise(dur,amp,hz,type='bandpass'){
  const t=ctx.currentTime,n=ctx.createBufferSource(),g=ctx.createGain(),f=ctx.createBiquadFilter();
  n.buffer=buf;f.type=type;f.frequency.value=hz;f.Q.value=.7;
  g.gain.setValueAtTime(amp,t);g.gain.exponentialRampToValueAtTime(.0001,t+dur);
  n.connect(f);f.connect(g);g.connect(master);n.start(t,0,dur);n.onended=()=>{n.disconnect();f.disconnect();g.disconnect();};
 }
 const cues={
  foot:()=>{noise(.11,.19,440,'lowpass');tone(125,62,.09,.028);},
  interact:()=>{tone(430,570,.17,.16,'sine');tone(680,540,.27,.075,'sine',.06);},
  dodge:()=>noise(.24,.35,990,'highpass'),
  strike:()=>{noise(.17,.34,1650);tone(260,95,.14,.075,'triangle');},
  warn:()=>{tone(118,69,.48,.25,'triangle');tone(148,95,.35,.11,'sine',.14);},
  damage:()=>{noise(.22,.31,240,'lowpass');tone(88,42,.24,.20,'triangle');},
  core:()=>{tone(415,660,.19,.13);tone(640,835,.29,.10,'sine',.03);noise(.1,.13,1120);},
  reward:()=>{[329,440,587].forEach((x,i)=>tone(x,x*.98,.42,.16,'sine',i*.09));},
  gate:()=>{noise(.9,.32,290,'lowpass');tone(82,54,.95,.23);[294,440,587].forEach((x,i)=>tone(x,x*1.015,.75,.16,'sine',.13+i*.12));}
 };
 function sfx(key){
  if(!enabled||!ctx||ctx.state!=='running'||!cues[key])return;
  events.push(key);if(events.length>45)events.shift();
  cues[key]();
 }
 function stats(){let peak=0;if(analyser){analyser.getFloatTimeDomainData(readback);for(const x of readback)peak=Math.max(peak,Math.abs(x));}return {enabled,state:ctx?.state??'not-started',peak,events:[...events]};}
 return {unlock,toggle,sfx,stats,get enabled(){return enabled;}};
}

export function createEffects(T,scene){
 const soft=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const count=30,position=new Float32Array(count*3),velocity=new Float32Array(count*3);
 const geom=new T.BufferGeometry();geom.setAttribute('position',new T.BufferAttribute(position,3));
 const mat=new T.PointsMaterial({color:0xffe0a0,size:.14,transparent:true,opacity:0,depthWrite:false,blending:T.AdditiveBlending});
 const sparks=new T.Points(geom,mat);sparks.frustumCulled=false;scene.add(sparks);let ttl=0;
 const pulseMat=new T.MeshBasicMaterial({color:0xffbf82,transparent:true,opacity:0,depthWrite:false,side:T.DoubleSide});
 const pulse=new T.Mesh(new T.RingGeometry(.90,1,48),pulseMat);pulse.rotation.x=-Math.PI/2;scene.add(pulse);
 function burst(x,y,z,c){if(soft)return;ttl=.55;mat.color.set(c);pulseMat.color.set(c);pulse.position.set(x,.26,z);
  for(let i=0;i<count;i++){const a=i*2.39996;position[i*3]=x;position[i*3+1]=y;position[i*3+2]=z;velocity[i*3]=Math.cos(a)*(1.3+i%4*.5);velocity[i*3+1]=1.3+(i%9)*.31;velocity[i*3+2]=Math.sin(a)*(1.3+i%4*.5);}
 }
 function step(dt){
  if(ttl>0){ttl=Math.max(0,ttl-dt);const life=ttl/.55;
   for(let i=0;i<count;i++){velocity[i*3+1]-=6*dt;for(let k=0;k<3;k++)position[i*3+k]+=velocity[i*3+k]*dt;}
   geom.attributes.position.needsUpdate=true;mat.opacity=life*.85;pulseMat.opacity=life*.44;pulse.scale.setScalar(1+(1-life)*2.1);
  }
  sparks.visible=pulse.visible=ttl>0;
 }
 return {burst,step};
}
