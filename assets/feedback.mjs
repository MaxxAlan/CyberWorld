// Original procedural Web Audio. No network, recorded voices, or third-party samples.
export function createSound(){
 let ctx,master,ambience,analyser,buf,readback,rainSource,rainGain;
 let rainLevel=0,appliedRain=-1,disposed=false;
 const events=[];let enabled=true;
 try{enabled=localStorage.getItem('cyberworld.audio')!=='off';}catch{}
 const Audio=globalThis.AudioContext??globalThis.webkitAudioContext;
 function unlock(){
  if(!Audio||!enabled||disposed)return;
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
    rainSource=ctx.createBufferSource();rainSource.buffer=buf;rainSource.loop=true;
    const rainFilter=ctx.createBiquadFilter();rainFilter.type='highpass';rainFilter.frequency.value=480;
    rainGain=ctx.createGain();rainGain.gain.value=0;
    rainSource.connect(rainFilter);rainFilter.connect(rainGain);rainGain.connect(master);rainSource.start();
    appliedRain=-1;setWeather(rainLevel);
   }
   if(ctx.state==='suspended')ctx.resume().catch(()=>{});
  }catch{}
 }
 function setWeather(rain){
  rainLevel=Math.max(0,Math.min(1,Number.isFinite(rain)?rain:0));
  if(rainGain&&(Math.abs(rainLevel-appliedRain)>.025||rainLevel===0&&appliedRain!==0)){
   rainGain.gain.setTargetAtTime(.16*rainLevel,ctx.currentTime,.25);appliedRain=rainLevel;
  }
 }
 function dispose(){
  if(disposed)return;disposed=true;
  try{rainSource?.stop();ambience?.stop();ctx?.close().catch(()=>{});}catch{}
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
  strike2:()=>{noise(.14,.29,2250);tone(340,125,.12,.065,'triangle');},
  strike3:()=>{noise(.23,.39,1150);tone(190,55,.20,.10,'triangle');},
  warn:()=>{tone(118,69,.48,.25,'triangle');tone(148,95,.35,.11,'sine',.14);},
  damage:()=>{noise(.22,.31,240,'lowpass');tone(88,42,.24,.20,'triangle');},
  thunder:()=>{noise(1.45,.21,175,'lowpass');tone(55,29,1.55,.13,'sine');},
  guardImpact:()=>{noise(.08,.16,2100,'highpass');tone(680,430,.13,.075,'triangle');},
  impactStraw:()=>noise(.12,.18,850,'lowpass'),
  impactWood:()=>{noise(.09,.21,650);tone(180,85,.09,.065,'triangle');},
  impactStone:()=>{noise(.15,.24,1200);tone(95,55,.12,.06,'triangle');},
  impactMetal:()=>{noise(.07,.18,2600,'highpass');tone(1550,1240,.22,.085);tone(2150,1880,.15,.035);},
  core:()=>{tone(415,660,.19,.13);tone(640,835,.29,.10,'sine',.03);noise(.1,.13,1120);},
  reward:()=>{[329,440,587].forEach((x,i)=>tone(x,x*.98,.42,.16,'sine',i*.09));},
  gate:()=>{noise(.9,.32,290,'lowpass');tone(82,54,.95,.23);[294,440,587].forEach((x,i)=>tone(x,x*1.015,.75,.16,'sine',.13+i*.12));}
 };
 function sfx(key){
  if(!enabled||!ctx||ctx.state!=='running'||!cues[key])return;
  events.push(key);if(events.length>45)events.shift();
  cues[key]();
 }
 function stats(){let peak=0;if(analyser){analyser.getFloatTimeDomainData(readback);for(const x of readback)peak=Math.max(peak,Math.abs(x));}return {enabled,state:ctx?.state??'not-started',peak,rainLevel,events:[...events]};}
 return {unlock,toggle,sfx,stats,setWeather,dispose,get enabled(){return enabled;}};
}

// Reuse idle slots first; when saturated replace the effect closest to expiry.
export function burstSlot(lifetimes){
 if(!lifetimes.length)return -1;
 let best=0;
 for(let i=0;i<lifetimes.length;i++){
  if(lifetimes[i]<=0)return i;
  if(lifetimes[i]<lifetimes[best])best=i;
 }
 return best;
}
export function createEffects(T,scene){
 const soft=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
 const count=30,poolSize=3,lifeTime=.55;
 const slots=Array.from({length:poolSize},()=>{
  const position=new Float32Array(count*3),velocity=new Float32Array(count*3);
  const geom=new T.BufferGeometry();geom.setAttribute('position',new T.BufferAttribute(position,3).setUsage(T.DynamicDrawUsage));
  const mat=new T.PointsMaterial({color:0xffe0a0,size:.14,transparent:true,opacity:0,depthWrite:false,blending:T.AdditiveBlending});
  const sparks=new T.Points(geom,mat);sparks.frustumCulled=false;sparks.visible=false;scene.add(sparks);
  const pulseMat=new T.MeshBasicMaterial({color:0xffbf82,transparent:true,opacity:0,depthWrite:false,side:T.DoubleSide});
  const pulse=new T.Mesh(new T.RingGeometry(.90,1,48),pulseMat);pulse.rotation.x=-Math.PI/2;pulse.visible=false;scene.add(pulse);
  return {position,velocity,geom,mat,sparks,pulseMat,pulse,ttl:0};
 });
 let emitted=0,replaced=0;
 function burst(x,y,z,c,ground=.26){
  if(soft||![x,y,z,ground].every(Number.isFinite))return;
  const s=slots[burstSlot(slots.map(v=>v.ttl))];
  if(s.ttl>0)replaced++;emitted++;
  const {position,velocity,geom,mat,pulseMat,pulse}=s;
  s.ttl=lifeTime;mat.color.set(c);pulseMat.color.set(c);pulse.position.set(x,ground+.02,z);
  for(let i=0;i<count;i++){const a=i*2.39996;position[i*3]=x;position[i*3+1]=y;position[i*3+2]=z;velocity[i*3]=Math.cos(a)*(1.3+i%4*.5);velocity[i*3+1]=1.3+(i%9)*.31;velocity[i*3+2]=Math.sin(a)*(1.3+i%4*.5);}
  geom.attributes.position.needsUpdate=true;
 }
 function step(dt){
  dt=Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0));
  for(const s of slots){
   const {position,velocity,geom,mat,pulseMat,pulse,sparks}=s;
   if(s.ttl>0){s.ttl=Math.max(0,s.ttl-dt);const life=s.ttl/lifeTime;
    for(let i=0;i<count;i++){velocity[i*3+1]-=6*dt;for(let k=0;k<3;k++)position[i*3+k]+=velocity[i*3+k]*dt;}
    geom.attributes.position.needsUpdate=true;mat.opacity=life*.85;pulseMat.opacity=life*.44;pulse.scale.setScalar(1+(1-life)*2.1);
   }
   sparks.visible=pulse.visible=s.ttl>0;
  }
 }
 function reset(){for(const s of slots){s.ttl=0;s.sparks.visible=s.pulse.visible=false;}}
 function dispose(){reset();for(const s of slots){scene.remove(s.sparks,s.pulse);s.geom.dispose();s.mat.dispose();s.pulse.geometry.dispose();s.pulseMat.dispose();}}
 return {burst,step,reset,dispose,stats:()=>({capacity:poolSize,active:slots.filter(s=>s.ttl>0).length,emitted,replaced,reduced:Boolean(soft)})};
}

// World-space sword ribbon. Fixed storage, a short lifetime, and explicit
// discontinuity handling prevent a sweep from connecting across teleports.
export function trailHistory(state,time,points,active){
 const ttl=.18,limit=16;
 const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
 if(!Number.isFinite(time))return {samples:[],active:false};
 let samples=state.samples.filter(s=>time>=s.time&&time-s.time<ttl);
 const valid=points&&['base','tip'].every(k=>Array.isArray(points[k])&&points[k].length===3&&points[k].every(Number.isFinite));
 if(!active||!valid)return {samples,active:false};
 if(!state.active)samples=[];
 let last=samples.at(-1);
 if(last&&(time-last.time>.105||distance(last.tip,points.tip)>1.5||distance(last.base,points.base)>1.5)){samples=[];last=null;}
 if(!last||distance(last.tip,points.tip)+distance(last.base,points.base)>.003){
  samples.push({time,base:[...points.base],tip:[...points.tip]});
 }
 return {samples:samples.slice(-limit),active:true};
}
export function weaponTrailTint(comboIndex=0,gearTint=null){
 return Number.isInteger(gearTint)&&gearTint>=0&&gearTint<=0xffffff?gearTint:comboIndex===3?0xffd28b:comboIndex===2?0xb4ddff:0x8affda;
}
export function createWeaponTrail(T,scene){
 const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
 let state={samples:[],active:false};
 if(reduced)return {step(){},reset(){},dispose(){},stats:()=>({samples:0,reduced:true})};
 const capacity=16,geometry=new T.BufferGeometry();
 const position=new T.BufferAttribute(new Float32Array(capacity*6),3).setUsage(T.DynamicDrawUsage);
 const opacity=new T.BufferAttribute(new Float32Array(capacity*2),1).setUsage(T.DynamicDrawUsage);
 const indices=[];
 for(let i=0;i<capacity-1;i++){const j=i*2;indices.push(j,j+1,j+2,j+1,j+3,j+2);}
 geometry.setAttribute('position',position);geometry.setAttribute('aOpacity',opacity);geometry.setIndex(indices);geometry.setDrawRange(0,0);
 const material=new T.ShaderMaterial({
  uniforms:{tint:{value:new T.Color(0x8affda)}},
  vertexShader:'attribute float aOpacity; varying float vOpacity; void main(){vOpacity=aOpacity;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
  fragmentShader:'uniform vec3 tint; varying float vOpacity; void main(){gl_FragColor=vec4(tint,vOpacity);}',
  transparent:true,side:T.DoubleSide,depthWrite:false,blending:T.AdditiveBlending
 });
 const mesh=new T.Mesh(geometry,material);mesh.name='Sword motion ribbon';mesh.frustumCulled=false;mesh.visible=false;scene.add(mesh);
 function reset(){state={samples:[],active:false};mesh.visible=false;geometry.setDrawRange(0,0);}
 function step(time,points,active,comboIndex=0,gearTint=null){
  if(active)material.uniforms.tint.value.set(weaponTrailTint(comboIndex,gearTint));
  state=trailHistory(state,time,points,active);
  const n=state.samples.length;
  for(let i=0;i<n;i++){
   const s=state.samples[i],alpha=Math.max(0,1-(time-s.time)/.18);
   position.setXYZ(i*2,...s.base);position.setXYZ(i*2+1,...s.tip);
   opacity.setX(i*2,alpha*.24);opacity.setX(i*2+1,alpha*.72);
  }
  position.needsUpdate=opacity.needsUpdate=true;
  geometry.setDrawRange(0,Math.max(0,n-1)*6);mesh.visible=n>1;
 }
 return {step,reset,dispose(){scene.remove(mesh);geometry.dispose();material.dispose();},stats:()=>({samples:state.samples.length,reduced:false})};
}

// Segment versus axis-aligned box, using slab clipping. Returns the first
// contact on the segment, or null. Coordinates are in world meters.
export function segmentBox(a,b,min,max){
 let lo=0,hi=1;
 for(let i=0;i<3;i++){
  const d=b[i]-a[i];
  if(Math.abs(d)<1e-9){if(a[i]<min[i]||a[i]>max[i])return null;continue;}
  let x=(min[i]-a[i])/d,y=(max[i]-a[i])/d;
  if(x>y)[x,y]=[y,x];
  lo=Math.max(lo,x);hi=Math.min(hi,y);
  if(lo>hi)return null;
 }
 return a.map((x,i)=>x+(b[i]-x)*lo);
}
// Bounded sampled sweep of the blade between adjacent animation frames.
// Not exact continuous collision detection: small features can be missed.
export function bladeSweep(previous,current,boxes,terrain){
 const valid=p=>p&&['base','tip'].every(k=>Array.isArray(p[k])&&p[k].length===3&&p[k].every(Number.isFinite));
 if(!valid(current))return [];
 const dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
 const lerp=(a,b,u)=>a.map((x,i)=>x+(b[i]-x)*u);
 if(!valid(previous)||Math.max(dist(previous.base,current.base),dist(previous.tip,current.tip))>1.5)previous=current;
 const steps=Math.min(12,Math.max(1,Math.ceil(Math.max(dist(previous.base,current.base),dist(previous.tip,current.tip))/.06)));
 const hits=new Map();
 for(let j=0;j<=steps;j++){
  const a=lerp(previous.base,current.base,j/steps),b=lerp(previous.tip,current.tip,j/steps);
  for(const box of boxes){
   if(hits.has(box.id))continue;
   const p=segmentBox(a,b,box.min,box.max);
   if(p)hits.set(box.id,{id:box.id,point:p,kind:'prop'});
  }
  if(typeof terrain==='function'&&!hits.has('terrain')){
   for(let k=0;k<=12;k++){
    const p=lerp(a,b,k/12),h=terrain(p[0],p[2]);
    if(Number.isFinite(h)&&p[1]<=h){p[1]=h;hits.set('terrain',{id:'terrain',point:p,kind:'terrain'});break;}
   }
  }
 }
 return [...hits.values()];
}
export function createWeaponContact(boxes,isActive=()=>true,groupKey=id=>id){
 let previous=null,lastAttack=0,swing=null,seen=new Set(),total=0,last=null,recent=[];
 function reset(){previous=null;lastAttack=0;swing=null;seen.clear();last=null;recent=[];}
 function step(points,attack,terrain,swingId=null){
  if(!(attack>0)){previous=null;lastAttack=0;return [];}
  const fresh=swingId===null?(lastAttack===0||attack>lastAttack+1e-6):swing!==swingId;
  if(fresh){previous=null;seen.clear();swing=swingId;recent=[];last=null;}
  lastAttack=attack;
  // Missing samples break the sweep, but never re-arm the same swing.
  if(!points||!['base','tip'].every(k=>Array.isArray(points[k])&&points[k].length===3&&points[k].every(Number.isFinite))){previous=null;return [];}
  const hits=[];
  for(const h of bladeSweep(previous,points,boxes.filter(b=>isActive(b.id)),terrain)){
   const key=groupKey(h.id);if(seen.has(key))continue;seen.add(key);hits.push(h);total++;last=h;
   recent.push({...h,group:key});if(recent.length>24)recent.shift();
  }
  previous=points;return hits;
 }
 return {step,reset,stats:()=>({total,last,recent:[...recent],swing,targets:boxes.length})};
}

// Presentation only: confirmed incoming hits create distinct, bounded cues.
export function createDamageFeedback(enabled=true){
 let age=1,duration=.32,strength=0,kind=null,events=0;
 function trigger(impact){
  if(!impact||!Number.isFinite(impact.damage)||impact.damage<=0)return false;
  kind=impact.lethal?'lethal':impact.guarded?'guard':'damage';
  duration=kind==='lethal'?.46:kind==='guard'?.22:.32;
  strength=kind==='lethal'?.72:kind==='guard'?.30:.55;
  age=0;events++;return true;
 }
 function advance(dt){
  age=Math.min(duration,age+Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0)));
  const intensity=enabled?strength*Math.max(0,1-age/duration)**2:0;
  return {damage:kind==='guard'?0:intensity,guard:kind==='guard'?intensity:0};
 }
 function reset(){age=duration;strength=0;kind=null;}
 return {trigger,advance,reset,stats:()=>({enabled,kind,events,remaining:Math.max(0,duration-age)})};
}

// Short, bounded combat slowdown. Consume the pause in unscaled frame time,
// retaining any leftover normal time in the same frame. No timers or damage here.
export function createHitStop(enabled=true){
 let remaining=0,cooldown=0,count=0,slowed=0,lastKind=null;
 const durations={prop:.042,break:.065,boss:.055};
 function trigger(kind){
  if(!enabled||cooldown>0||!Object.hasOwn(durations,kind))return false;
  remaining=durations[kind];cooldown=.12;count++;lastKind=kind;return true;
 }
 function advance(dt){
  const real=Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0));
  const part=Math.min(remaining,real);
  remaining=Math.max(0,remaining-real);cooldown=Math.max(0,cooldown-real);
  slowed+=part*.85;
  return real-part*.85;
 }
 function reset(){remaining=0;cooldown=0;lastKind=null;}
 return {trigger,advance,reset,stats:()=>({enabled,remaining,cooldown,count,slowed,lastKind})};
}

// Bounded presentation-only impulse, measured in unscaled seconds.
export function createImpactCamera(enabled=true){
 const strengths={straw:.009,wood:.018,stone:.028,metal:.022,break:.038,boss:.045};
 let age=0,amplitude=0,events=0;
 function trigger(kind){
  if(!enabled||!Object.hasOwn(strengths,kind))return false;
  amplitude=Math.max(amplitude*(1-age/.16)**2,strengths[kind]);age=0;events++;return true;
 }
 function advance(dt){
  age=Math.min(.16,age+Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0)));
  const a=amplitude*(1-age/.16)**2;
  return [a*Math.sin(age*145),a*.55*Math.sin(age*193)];
 }
 function reset(){age=.16;amplitude=0;}
 return {trigger,advance,reset,stats:()=>({enabled,events,amplitude:amplitude*(1-age/.16)**2})};
}
