import {loadRedundantSave,writeRedundantSave,createRegionalClearingReview,createEntryEconomy,createEntryKnowledgeGraph,ENTRY_WORLD_SAVE_KEY,createEntryQuestEngine,restoreEntryWorld,redundantSaveEnvelope,REGIONAL_CLEARING_KEY} from './rules.mjs';
import {createVillageEconomy} from './world-map.mjs';
import {generateWorldLayout} from './world-generation.mjs';
import {readCaveCareer} from './world-navigation.mjs';
// Bounded local knowledge graph for one generated village. Preview IDs are
// not persistent NPC population addresses. Only bounded local greeting history is saved.
export const VILLAGE_KNOWLEDGE_PREFIX='cyberworld-village-knowledge-v1:';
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
  const r=trust.get(id);if(!r||!Number.isFinite(minute)||minute<0||Math.floor(minute)-r.last<30)return false;
  r.last=Math.floor(minute);r.score=Math.min(100,r.score+4);r.visits++;
  const list=memories.get(id);list.push({kind:'greeting',subject:'player:preview',minute:Math.floor(minute)});if(list.length>8)list.shift();return true;
 }
 function snapshot(){return [...trust].filter(([,r])=>r.visits>0).map(([id,r])=>({id,visits:r.visits,last:Math.floor(r.last),memories:memories.get(id).map(e=>({...e}))})).sort((a,b)=>a.id.localeCompare(b.id));}
 function restore(rows,minute){
  if(!Array.isArray(rows)||rows.length>profiles.size||!Number.isSafeInteger(minute)||minute<360)return false;
  const next=new Map();
  for(const row of rows){
   if(!row||!profiles.has(row.id)||next.has(row.id)||!Number.isSafeInteger(row.visits)||row.visits<1||row.visits>1+Math.floor(minute/30)||!Number.isSafeInteger(row.last)||row.last<0||row.last>minute||!Array.isArray(row.memories)||row.memories.length!==Math.min(8,row.visits))return false;
   let previous=-30;const events=[];
   for(const event of row.memories){if(!event||event.kind!=='greeting'||event.subject!=='player:preview'||!Number.isSafeInteger(event.minute)||event.minute<0||event.minute<previous+30||event.minute>row.last)return false;previous=event.minute;events.push({kind:'greeting',subject:'player:preview',minute:event.minute});}
   if(previous!==row.last||row.last<(row.visits-1)*30)return false;
   next.set(row.id,{visits:row.visits,last:row.last,score:Math.min(100,row.visits*4),events});
  }
  for(const id of profiles.keys()){const row=next.get(id);trust.set(id,row?{visits:row.visits,last:row.last,score:row.score}:{visits:0,last:-Infinity,score:0});memories.set(id,row?.events??[]);}return true;
 }
 function stats(){return {profiles:profiles.size,edges:[...edges.values()].reduce((n,e)=>n+e.length,0),memories:[...memories.values()].reduce((n,e)=>n+e.length,0),friendly:[...trust.values()].filter(r=>r.score>=20).length};}
 return {context,greet,stats,snapshot,restore};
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

export const VILLAGE_SAVE_LIMIT=65536;
export const VILLAGE_OFFLINE_CAP_MINUTES=1440;
// Match the live clock (three game minutes per real second), bounded to
// one game day. Missing, malformed or future wall timestamps grant nothing.
export function villageOfflineMinutes(savedAt,now){
 if(!Number.isSafeInteger(savedAt)||savedAt<=0||!Number.isSafeInteger(now)||now<=savedAt)return 0;
 return Math.min(VILLAGE_OFFLINE_CAP_MINUTES,Math.floor((now-savedAt)*3/1000));
}
// One bounded save session per active village. Never evict other villages
// to make space; the caller can keep the current map when a write fails.
export function createVillageSaveSession(storage,id,residents,clock=()=>Date.now(),canWrite=()=>true){
 if(!/^village-(?:0[1-9]|[12][0-9]|30)$/.test(id)||!residents)throw Error('Invalid village save session');
 const key=VILLAGE_KNOWLEDGE_PREFIX+id;
 const loaded=loadRedundantSave(storage,key,raw=>residents.restoreData(raw),VILLAGE_SAVE_LIMIT);
 let status=loaded.result===null?loaded.source:'restored',writes=0,failures=0,committed=JSON.stringify(residents.saveData()),repair=loaded.result!==null;
 let savedAt=null,offlineMinutes=0;
 if(loaded.raw!==null){
  try{savedAt=JSON.parse(loaded.raw).savedAt??null;}catch{}
  offlineMinutes=residents.advanceOffline?.(villageOfflineMinutes(savedAt,clock()))??0;
 }
 let lastWriteAt=null;
 function flush(force=false){
  if(!canWrite()){status='read-only';return false;}
  const raw=JSON.stringify(residents.saveData()),dirty=raw!==committed;
  const now=clock(),timestamp=Number.isSafeInteger(now)&&now>0?now:null;
  const refresh=force&&lastWriteAt!==null&&timestamp!==null&&timestamp-lastWriteAt>=1000;
  if(!dirty&&!(force&&repair)&&!refresh)return true;
  // Never replace invalid records automatically.
  if(['invalid','unavailable'].includes(loaded.source)){status=loaded.source;return false;}
  try{
   const payload=JSON.stringify({...JSON.parse(raw),savedAt:timestamp});
   writeRedundantSave(storage,key,payload,VILLAGE_SAVE_LIMIT);committed=raw;lastWriteAt=timestamp;repair=false;writes++;status='saved';return true;
  }
  catch{failures++;status='unavailable';return false;}
 }
 return {flush,stats:()=>({status,source:loaded.source,writes,failures,dirty:JSON.stringify(residents.saveData())!==committed,repair,offlineMinutes,limit:VILLAGE_SAVE_LIMIT})};
}


export const VILLAGE_ECONOMY_LOCK='cyberworld-village-economy-writer-v1';
// Hold the origin-scoped Web Lock for the lifetime of the writer session.
// Unsupported browsers and competing tabs may inspect a frozen snapshot.
export async function acquireVillageEconomyWriter(locks){
 if(typeof locks?.request!=='function')return {reason:'unsupported',canWrite:()=>false,release(){}};
 return new Promise(resolve=>{
  let settled=false,held=false,unlock=()=>{};
  const finish=value=>{if(!settled){settled=true;resolve(value);}};
  const readonly=reason=>({reason,canWrite:()=>false,release(){}});
  try{
   Promise.resolve(locks.request(VILLAGE_ECONOMY_LOCK,{mode:'exclusive',ifAvailable:true},lock=>{
    if(!lock){finish(readonly('busy'));return;}
    return new Promise(done=>{
     held=true;unlock=done;
     finish({reason:'writer',canWrite:()=>held,release(){if(!held)return;held=false;unlock();}});
    });
   })).catch(()=>{held=false;finish(readonly('unavailable'));});
  }catch{finish(readonly('unavailable'));}
 });
}
export const VILLAGE_ECONOMY_SAVE_KEY='cyberworld-village-economy-v1';
export function createVillageEconomySession(storage,clock=()=>Date.now(),canWrite=()=>true){
 const economy=createVillageEconomy();
 let anchor=null;
 const loaded=loadRedundantSave(storage,VILLAGE_ECONOMY_SAVE_KEY,raw=>{
  try{const value=JSON.parse(raw);if(!Number.isSafeInteger(value.savedAt)||value.savedAt<=0||!economy.restore(JSON.stringify(value.state)))return false;anchor=value.savedAt;return true;}catch{return false;}
 },65536);
 let status=loaded.source,dirty=loaded.source==='empty'||loaded.source==='backup',writes=0;
 if(anchor===null)anchor=clock();
 function update(){
  if(!canWrite()){status='read-only';return false;}
  if(loaded.source==='invalid'||loaded.source==='unavailable')return false;
  const now=clock();if(!Number.isSafeInteger(now)||now<=0||now<anchor)return false;
  const hours=Math.floor((now-anchor)/20000);
  if(hours>0){economy.advance(Math.min(24,hours));anchor=hours>24?now:anchor+hours*20000;dirty=true;}
  if(!dirty)return true;
  try{writeRedundantSave(storage,VILLAGE_ECONOMY_SAVE_KEY,JSON.stringify({savedAt:anchor,state:economy.snapshot()}),65536);dirty=false;writes++;status='saved';return true;}
  catch{status='unavailable';return false;}
 }
 function transferRegional(from,to,asset,amount){
  if(!canWrite()||typeof storage.transfer!=='function'||!update())return {ok:false,reason:'save-unavailable'};
  const result=storage.transfer(null,from,to,asset,amount,storage.stats().revision);
  if(result.ok){
   if(!economy.restore(JSON.stringify(result.village))){status='reload-required';return {ok:false,reason:'reload-required'};}
   anchor=result.villageSavedAt;dirty=false;status='saved';
  }
  return result;
 }
 function trade(id,merchant,direction,quantity,price,depart,nearby){
  if(!canWrite())return {ok:false,reason:'read-only'};
  if(!update())return {ok:false,reason:'storage'};
  if(typeof nearby!=='function'||!nearby())return {ok:false,reason:'distance'};
  const before=JSON.stringify(economy.snapshot()),result=economy.tradePlayer(id,merchant,direction,quantity,price,depart);
  if(!result.ok)return result;
  dirty=true;
  if(update())return result;
  economy.restore(before);dirty=true;return {ok:false,reason:'storage'};
 }
 return {update,trade,transferRegional,canWrite,player:economy.player,playerQuote:economy.playerQuote,visualHour(){const hour=economy.hour(),now=clock();return hour+(canWrite()&&Number.isFinite(now)&&Number.isFinite(anchor)?Math.max(0,Math.min(.999999,(now-anchor)/20000)):0);},stock:economy.stock,market:economy.market,shipments:economy.shipments,merchantContext:economy.merchantContext,stats:()=>({...economy.stats(),status,dirty,writes,source:loaded.source})};
}

// Full village economy validation before exposing its read-only wallet.
export function readVillageAdventureProfile(storage){
 const economy=createVillageEconomy();
 const loaded=loadRedundantSave(storage,VILLAGE_ECONOMY_SAVE_KEY,raw=>{
  try{const v=JSON.parse(raw);return Number.isSafeInteger(v.savedAt)&&v.savedAt>0&&economy.restore(JSON.stringify(v.state));}catch{return false;}
 },65536);
 return {source:loaded.source,player:loaded.result===null?null:economy.player()};
}
export function adventureProfileText(entry,village,locale='en'){
 const vi=locale==='vi',label=vi?'Chưa có dữ liệu lưu':'No saved data',p=entry.checkpoint,c=entry.character;
 const items=bag=>Object.entries(bag??{}).filter(([,n])=>n>0).map(([g,n])=>g+' × '+n).join(', ')||(vi?'Trống':'Empty');
 const line=(name,wallet,bag)=>name+': '+(wallet==null?label:wallet+(vi?' xu · ':' coins · ')+items(bag));
 return [(vi?'Tiến trình Entry: ':'Entry progress: ')+(p?(p.complete?(vi?'Hoàn thành':'Complete'):String(p.step+1)+'/9'):label),
 (vi?'Chiến binh: ':'Warrior: ')+(c?(vi?'Cấp ':'Lv ')+c.level+' · '+(vi?'Trang bị: ':'Gear: ')+Object.values(c.equipped).filter(Boolean).join(', ')+' · '+(vi?'Kỹ năng: ':'Skills: ')+(c.learned.join(', ')||'—'):label),
 line(vi?'Ví Entry (tham khảo)':'Entry wallet (reference)',entry.entryWallet?.coins,entry.entryWallet?.inventory),
 line(vi?'Ví World Preview':'World Preview wallet',village.player?.wallet,village.player?.inventory),
 vi?'Hai ví độc lập; thanh toán qua ngân quỹ và kho liên vùng khi đủ điều kiện.':'Separate wallets; eligible sessions clear transfers through regional reserves.'].join('\n');
}

export function createNativeRegionalClearingReview(storage,actors){
 return createRegionalClearingReview(storage,()=>createEntryEconomy(actors,createEntryKnowledgeGraph(actors)),createVillageEconomy);
}

// Keep the original lock name so V2.21 village economy writers also contend.
export const acquireAdventureWriter=acquireVillageEconomyWriter;
export function guardedAdventureStorage(storage,canWrite){
 const guard=()=>{if(!canWrite())throw Error('Adventure save is read-only');};
 return {getItem:key=>storage.getItem(key),setItem(key,value){guard();storage.setItem(key,value);},removeItem(key){guard();storage.removeItem(key);}};
}

// Canonical storage for the two native economy/world records. Existing
// per-region schemas and validators remain responsible for game semantics.
export const ADVENTURE_WORLD_STORE_KEY='cyberworld-adventure-world-store-v1';
const unifiedKeys=[ENTRY_WORLD_SAVE_KEY,VILLAGE_ECONOMY_SAVE_KEY].flatMap(k=>[k,k+'.backup']);
const unifiedLimit=2400000;
export function createAdventureWorldStorage(storage,canWrite=()=>false){
 let blocked=false;
 function load(){
  const raw=storage.getItem(ADVENTURE_WORLD_STORE_KEY);
  if(raw===null)return null;
  if(typeof raw!=='string'||raw.length>unifiedLimit)throw Error('Invalid adventure world store');
  const s=JSON.parse(raw);
  if(s?.version!==1||!Number.isSafeInteger(s.revision)||s.revision<0||!s.records||Object.keys(s.records).length!==unifiedKeys.length||!unifiedKeys.every(k=>Object.hasOwn(s.records,k)&&(s.records[k]===null||typeof s.records[k]==='string')))throw Error('Invalid adventure world store');
  const history=s.transfers??(s.lastTransfer?[s.lastTransfer]:[]);
  if(!Array.isArray(history)||history.length>32)throw Error('Invalid transfer history');
  let prior=0;for(const r of history){const rev=Number(typeof r?.id==='string'&&r.id.startsWith('cw-world-transfer:')?r.id.slice(18):NaN);
   if(!Number.isSafeInteger(rev)||rev<=prior||rev>s.revision||r.id!=='cw-world-transfer:'+rev||!['entry','village'].includes(r.from)||!['entry','village'].includes(r.to)||r.from===r.to||!['coins','food','wood','medicine'].includes(r.asset)||!Number.isSafeInteger(r.amount)||r.amount<1||r.amount>(r.asset==='coins'?1000000:40))throw Error('Invalid transfer receipt');prior=rev;}
  return s;
 }
 function commit(s){
  if(blocked||!canWrite())throw Error('Adventure world store is read-only');
  const raw=JSON.stringify(s);if(raw.length>unifiedLimit)throw Error('Adventure world store exceeds capacity');
  try{storage.setItem(ADVENTURE_WORLD_STORE_KEY,raw);}catch{}
  try{if(storage.getItem(ADVENTURE_WORLD_STORE_KEY)!==raw)throw Error('Adventure world store commit unconfirmed');}catch(error){blocked=true;throw error;}
 }
 function migrate(){
  if(!canWrite())throw Error('Adventure world store is read-only');
  const existing=load();if(existing)return existing;
  const records=Object.fromEntries(unifiedKeys.map(k=>[k,storage.getItem(k)]));
  const s={version:1,revision:0,records};
  commit(s);return s;
 }
 function getItem(key){
  if(!unifiedKeys.includes(key))return storage.getItem(key);
  const s=load();return s?s.records[key]:storage.getItem(key);
 }
 function writeRedundant(key,raw,backup){
  if(![ENTRY_WORLD_SAVE_KEY,VILLAGE_ECONOMY_SAVE_KEY].includes(key))return false;
  if(!canWrite())throw Error('Adventure world store is read-only');
  const s=migrate();if(s.revision===Number.MAX_SAFE_INTEGER)throw Error('Adventure world revision exhausted');
  commit({...s,revision:s.revision+1,records:{...s.records,[key]:raw,[key+'.backup']:backup}});
  return true;
 }
 function transfer(actors,from,to,asset,amount,expectedRevision){
  if(blocked||!canWrite())return {ok:false,reason:'read-only'};
  try{
   const s=load();
   if(!s||s.revision!==expectedRevision||s.revision===Number.MAX_SAFE_INTEGER)return {ok:false,reason:'stale'};
   const entryRaw=s.records[ENTRY_WORLD_SAVE_KEY],villageRaw=s.records[VILLAGE_ECONOMY_SAVE_KEY];
   if(typeof entryRaw!=='string'||typeof villageRaw!=='string')return {ok:false,reason:'missing-save'};
   const entry=JSON.parse(entryRaw),village=JSON.parse(villageRaw);
   if(actors===null)actors=captureEntryClearingRoster(entry.clearingRoster);
   if(!actors)return {ok:false,reason:'missing-roster'};
   const graph=createEntryKnowledgeGraph(actors),quests=createEntryQuestEngine(graph),entryModel=createEntryEconomy(actors,graph);
   if(entry.version!==2||entry.economy?.version!==3||restoreEntryWorld(entryRaw,actors,graph,quests,entryModel)===null||!Number.isSafeInteger(village.savedAt)||village.savedAt<=0||village.state?.version!==5)return {ok:false,reason:'invalid-save'};
   const scratch=new Map(),temp={getItem:k=>scratch.get(k)??null,setItem:(k,v)=>scratch.set(k,v)};
   const review=createNativeRegionalClearingReview(temp,actors);
   if(!review.initialize(entry.economy,village.state,entry.minute).ok)return {ok:false,reason:'invalid-save'};
   const request=review.prepare(from,to,asset,amount),result=review.commit(request);
   if(!result.ok)return result;
   const settled=review.read().state;
   const e=JSON.stringify({...entry,economy:settled.entry}),v=JSON.stringify({...village,state:settled.village});
   if(e.length>512000||v.length>65536)return {ok:false,reason:'capacity'};
   if(restoreEntryWorld(e,actors,graph,quests,entryModel)===null)return {ok:false,reason:'invalid-settlement'};
   const receipt={id:'cw-world-transfer:'+(s.revision+1),from,to,asset,amount};
   const records={...s.records,[ENTRY_WORLD_SAVE_KEY]:e,[ENTRY_WORLD_SAVE_KEY+'.backup']:redundantSaveEnvelope(e),[VILLAGE_ECONOMY_SAVE_KEY]:v,[VILLAGE_ECONOMY_SAVE_KEY+'.backup']:redundantSaveEnvelope(v)};
   const history=(s.transfers??(s.lastTransfer?[s.lastTransfer]:[])).slice(-31);
   commit({...s,revision:s.revision+1,records,lastTransfer:receipt,transfers:[...history,receipt]});
   return {ok:true,receipt,entry:settled.entry,entryRaw:e,minute:entry.minute,village:settled.village,villageSavedAt:village.savedAt};
  }catch{return {ok:false,reason:blocked?'commit-unconfirmed':'invalid-save'};}
 }
 return {getItem,writeRedundant,migrate,transfer,history(){try{const s=load();return s?.transfers??(s?.lastTransfer?[s.lastTransfer]:[]);}catch{return [];}},stats(){try{const s=load();return {status:s?'canonical':'legacy',revision:s?.revision??null};}catch{return {status:'unavailable',revision:null};}},setItem(key,value){if(unifiedKeys.includes(key))throw Error('Use atomic redundant write');if(!canWrite())throw Error('Adventure world store is read-only');storage.setItem(key,value);},removeItem(key){if(unifiedKeys.includes(key))throw Error('Unified world deletion not supported');if(!canWrite())throw Error('Adventure world store is read-only');storage.removeItem(key);}};
}

export function captureEntryClearingRoster(actors){
 if(!Array.isArray(actors)||actors.length<1||actors.length>200)return null;
 const seen=new Set(),result=[];
 for(const a of actors){
  if(typeof a?.id!=='string'||!a.id||a.id.length>128||seen.has(a.id)||typeof a.role!=='string'||a.role.length>64||![a.x,a.z].every(n=>Number.isFinite(n)&&Math.abs(n)<=10000))return null;
  seen.add(a.id);result.push({id:a.id,role:a.role,x:a.x,z:a.z,navActive:a.navActive!==false});
 }
 return result;
}
export function regionalHistoryText(storage,locale='en'){
 const vi=locale==='vi',rows=storage.history?.()??[];
 return (vi?'Giao dịch gần đây:':'Recent transfers:')+'\n'+(rows.length?rows.slice().reverse().map(r=>r.id+' · '+r.from+' → '+r.to+' · '+r.amount+' '+r.asset).join('\n'):(vi?'Chưa có giao dịch':'No transfers'));
}

export function readAdventureCaveCareer(storage){return readCaveCareer(storage,generateWorldLayout);}
export function caveCareerText(c,locale='en'){
 const vi=locale==='vi';
 return (vi?'Hang động: ':'Caves: ')+c.cleared+'/30 · '+(vi?'Hạ quái: ':'Defeated: ')+c.defeated+'/120 · XP '+c.xp+' · '+(vi?'Chiến lợi phẩm: ':'Trophies: ')+c.trophies+'/120'+(c.invalid?(vi?' · Bản lưu lỗi: ':' · Invalid saves: ')+c.invalid:'');
}
