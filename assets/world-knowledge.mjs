// Bounded local knowledge graph for one generated village. Preview IDs are
// not persistent NPC population addresses and never leave the local scene.
export function createVillageKnowledge(layout,actors){
 if(layout?.kind!=='village'||!Array.isArray(actors)||actors.length>24)return null;
 const profiles=new Map(),edges=new Map(),memories=new Map(),trust=new Map();
 for(const a of actors){
  if(typeof a.id!=='string'||profiles.has(a.id)||!layout.plots.some(p=>p.id===a.homeId)||!layout.plots.some(p=>p.id===a.workId))throw Error('Invalid resident profile');
  profiles.set(a.id,Object.freeze({id:a.id,number:a.index+1,role:a.role,village:layout.id,home:a.homeId,work:a.workId}));
  edges.set(a.id,[]);memories.set(a.id,[]);trust.set(a.id,{score:0,last:-Infinity,visits:0});
 }
 const link=(id,to,kind)=>edges.get(id).push(Object.freeze({to,kind}));
 for(const a of profiles.values()){
  link(a.id,a.home,'lives-in');link(a.id,a.work,'works-at');
  for(const b of profiles.values())if(a.id!==b.id){
   if(a.home===b.home)link(a.id,b.id,'household');
   if(a.work===b.work)link(a.id,b.id,'colleague');
  }
 }
 function context(id){
  const p=profiles.get(id);if(!p)return null;const r=trust.get(id);
  return {profile:{...p},edges:edges.get(id).map(e=>({...e})),memories:memories.get(id).map(e=>({...e})),relationship:{score:r.score,visits:r.visits,level:r.score>=20?'friendly':'stranger'}};
 }
 function greet(id,minute){
  const r=trust.get(id);if(!r||!Number.isFinite(minute)||minute<0||minute-r.last<30)return false;
  r.last=minute;r.score=Math.min(100,r.score+4);r.visits++;
  const list=memories.get(id);list.push({kind:'greeting',subject:'player:preview',minute:Math.floor(minute)});if(list.length>8)list.shift();return true;
 }
 function stats(){return {profiles:profiles.size,edges:[...edges.values()].reduce((n,e)=>n+e.length,0),memories:[...memories.values()].reduce((n,e)=>n+e.length,0),friendly:[...trust.values()].filter(r=>r.score>=20).length};}
 return {context,greet,stats};
}
export function villageDialogue(context,activity,topic='greet',locale='en'){
 if(!context||!['greet','work','home','relations','memory'].includes(topic))return null;
 const vi=locale==='vi',p=context.profile,r=context.relationship;
 const roles=vi?{resident:'cư dân',artisan:'thợ thủ công',merchant:'thương nhân',healer:'thầy thuốc',guard:'lính gác'}:{resident:'resident',artisan:'artisan',merchant:'merchant',healer:'healer',guard:'guard'};
 const activities=vi?{rest:'nghỉ ngơi',market:'đi chợ',work:'làm việc',social:'gặp gỡ'}:{rest:'resting',market:'visiting the market',work:'working',social:'socializing'};
 const role=roles[p.role]??p.role,household=context.edges.filter(e=>e.kind==='household').length,colleagues=context.edges.filter(e=>e.kind==='colleague').length;
 const lines=vi?{greet:(r.level==='friendly'?'Chào người bạn cũ. ':'Chào lữ khách. ')+'Tôi là '+role+', đang '+(activities[activity]??activity)+'.',work:'Nơi làm việc của tôi: '+p.work+'.',home:'Nhà của tôi: '+p.home+'.',relations:'Tôi có '+household+' người cùng nhà và '+colleagues+' đồng nghiệp.',memory:'Tôi nhớ '+r.visits+' lần chào hỏi của bạn.'}:{greet:(r.level==='friendly'?'Welcome back, friend. ':'Greetings, traveler. ')+'I am a '+role+', currently '+(activities[activity]??activity)+'.',work:'My workplace is '+p.work+'.',home:'My home is '+p.home+'.',relations:'I share a home with '+household+' residents and work with '+colleagues+' colleagues.',memory:'I remember '+r.visits+' greetings from you.'};
 return {id:p.id,name:(vi?'Cư dân ':'Resident ')+String(p.number).padStart(2,'0'),role,activity:activities[activity]??activity,trust:r.score,line:lines[topic]};
}
