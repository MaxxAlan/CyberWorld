import {makeRun,near,route,interact,action,tick,move,choose,combatPhaseRemaining,bossDamageConfirmed,cameraVector,dodgeDirection,moveDodge,gaitPresentation,turnHeading,cameraZoom,followCameraFrame,CAMERA_HOME,recover,headingFor,saveData,resumeRun,localCheckpoint,writeCheckpoint,entryTravelUnlocked,createCheckpointWriter,loadRedundantSave,writeRedundantSave,readEntryAdventureProfile,locomotionVelocity,makeCombo,resetCombo,comboInput,comboTick,resolveCombatParams,createEntryKnowledgeGraph,entryWeatherPolicy,entryClock,ENTRY_START_MINUTE,assignEntryShelters,updateEntryDecisions,updateEntrySocial,nearestEntryNPC,entryNPCDialogue,createEntryQuestEngine,createEntryEconomy,entryFactionLine,entryTerritoryLine,entryEventLine,entryQuestLine,createEntryEscort,createEntryWildlife,createEntryCharacter,ENTRY_CHARACTER_SAVE_KEY,ENTRY_EQUIPMENT,ENTRY_SKILLS,ENTRY_QUICK_SLOTS,ENTRY_QUICK_SAVE_KEY,createEntryQuickbar,entryInventoryView,entryMapMarkers,createEntrySkillRuntime,createEntryCombatResources,createEntryAilments,applyEntryWildlifeImpact,ENTRY_WORLD_SAVE_KEY,encodeEntryWorld,restoreEntryWorld,mountEntryWorldGraph} from './rules.mjs';
import {createSound,createEffects,createWeaponTrail,createWeaponContact,createHitStop,createImpactCamera,createDamageFeedback} from './feedback.mjs';
import {createSigns} from './signs.mjs';
import {createRagdollReview,RAGDOLL_JOINTS} from './ragdoll.mjs';
import {createDestruction,materialProfile,contactMaterial} from './destruction.mjs';
import {missionTerrainHeight,missionBaseTerrainHeight} from './physics-worker-client.mjs';
import {probePhysicsGPU,probeBroadphaseGPU,probeNarrowphaseGPU,probeSolverGPU,probeAngularSolverGPU,probeResidentGPU,probeCCD_GPU,probeSpatialGPU,probeClothGPU,probeRagdollGPU,probeSoftBodyGPU,probeDestructionGPU,gameplayGPUStats,getGameplayGPUManager,makeCrowdActors,makeCrowdNavigation,advanceCrowdNavigation,createCrowdNavGrid,placeCrowdOnGrid,crowdActorPose,packCrowdActors,armorCrowdReference,createCrowdPhysicsSession,compareGPUResult} from './physics-webgpu.mjs';
import {createSoftBodyReview} from './softbody.mjs';
import {createCargoReview,createCargoThreatReview,createCargoGuardReview} from './cargo.mjs';
import {createEntryMapReview} from './map-review.mjs';
import {readVillageAdventureProfile,adventureProfileText,guardedAdventureStorage,createAdventureWorldStorage,captureEntryClearingRoster,regionalHistoryText,readAdventureCaveCareer,caveCareerText} from './world-knowledge.mjs';
// Low-poly runtime crowd review, not final character art or gameplay AI.
function createMissionCrowd(T,scene,count,gpuEnabled,navigation,pathfinding,knowledge,decisionEngine,dialogueEnabled,questEnabled,persistEnabled,shelterSlots=[],canWrite=()=>true,worldStorage=localStorage){
 const actors=navigation?makeCrowdNavigation(makeCrowdActors(count)):makeCrowdActors(count),geometry=new T.SphereGeometry(1,8,6),material=new T.MeshStandardMaterial({roughness:.85,metalness:.06});
 const boxes=[];
 if(pathfinding){scene.updateMatrixWorld(true);scene.traverse(o=>{
  if(!o.isMesh||!o.visible||!/^(Ravine terraces \| weathered retaining walls|Pilgrim way \| stone lamp housings|Temple wall \| upper stone beams and piers|Instructor precinct \| open pavilion supports|Mist gardens \| stone-lined pools|Grove \| slanted weathered trunks|Arena and White Gate \| monumental piers|Rain bays \| posts)/.test(o.name))return;
  o.geometry.computeBoundingBox();const local=o.geometry.boundingBox,mat=new T.Matrix4();
  for(let i=0;i<(o.isInstancedMesh?o.count:1);i++){if(o.isInstancedMesh){o.getMatrixAt(i,mat);mat.premultiply(o.matrixWorld);}else mat.copy(o.matrixWorld);const b=local.clone().applyMatrix4(mat);if(b.max.x>=-12&&b.min.x<=12&&b.max.z>=20&&b.min.z<=139)boxes.push({minX:b.min.x,maxX:b.max.x,minZ:b.min.z,maxZ:b.max.z});}
 });}
 const nav=pathfinding?createCrowdNavGrid(boxes):null,placement=nav?placeCrowdOnGrid(actors,nav):null;
 const clearingRoster=captureEntryClearingRoster(actors);
 const graph=knowledge?createEntryKnowledgeGraph(actors):null,quests=graph&&questEnabled?createEntryQuestEngine(graph):null,encounters=new Map();let graphElapsed=0;
 const mapOccupations=new Map(actors.map(a=>[a.id,graph?.context(a.id,ENTRY_START_MINUTE)?.profile?.occupation??a.role]));
 const globalGraph=graph?mountEntryWorldGraph(actors,graph):null,globalIds=new Map(globalGraph?.entries.map(e=>[e.alias,e.id])??[]);
 const mesh=new T.InstancedMesh(geometry,material,count*16),obj=new T.Object3D(),color=new T.Color();
 mesh.name='Entry crowd | instanced NPC blockout';mesh.frustumCulled=false;mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);scene.add(mesh);
 for(let c=0;c<count;c++)for(let i=0;i<16;i++){
  const actor=actors[c];color.setHex(i===2||i===3?0xb98c70:i===12||i===15?0x34332c:actor.role==='guard'?0x3e6256:0x70614b);
  mesh.setColorAt(c*16+i,color);
 }
 let worldMinute=ENTRY_START_MINUTE,saveElapsed=0,lastSaved=null;
 const economy=graph&&decisionEngine?createEntryEconomy(actors,graph,worldMinute):null;
 const cargoReview=economy?createCargoReview(T,scene,missionTerrainHeight,matchMedia('(pointer:coarse)').matches?8:12):null,escort=cargoReview?createEntryEscort({ambush:true,guards:true,packSize:2}):null,threatReview=escort?createCargoThreatReview(T,scene,missionTerrainHeight,2):null,guardReview=escort?createCargoGuardReview(T,scene,missionTerrainHeight):null;
 const persistence=persistEnabled&&graph&&quests?{status:'empty',writes:0,failures:0,restored:false}:null;
 if(persistence){try{const loaded=loadRedundantSave(worldStorage,ENTRY_WORLD_SAVE_KEY,raw=>restoreEntryWorld(raw,actors,graph,quests,economy),512000);persistence.source=loaded.source;
 if(loaded.result!==null){worldMinute=loaded.result;persistence.status='restored';persistence.restored=true;}else persistence.status=loaded.source;
 }catch{persistence.status='unavailable';}}
 let weather=entryWeatherPolicy(null,0),shelters=new Map(),shelterRefresh=0;
 let time=0,elapsed=.2,navElapsed=0,previous=null,correction=new Float32Array(count*64),session=null,pending=false,disposed=false,generation=0;
 const stats={actors:count,proxies:count*16,drawCalls:1,frames:0,batches:0,cpuBatches:0,gpuVerified:0,gpuFailed:0,gpuStale:0,contacts:0,maxOffset:0,globalGraph:globalGraph?{...globalGraph.router.stats(),nearest:null}:null,persistence,quests:quests?.stats()??null,dialogue:graph&&dialogueEnabled?{turns:0,sessions:0,last:null}:null,decisions:graph&&decisionEngine?{ticks:0,counts:{},changed:0,recognized:0}:null,knowledge:graph?{...graph.stats(),ticks:0,minute:worldMinute,nearest:null}:null,pathfinding:nav?{...placement,cells:nav.cells,blockedCells:nav.blockedCells,obstacles:nav.obstacles,planned:0,noPath:0,expanded:0,obstacleStops:0}:null,navigation:navigation?{steps:0,checks:0,yielding:0,walking:0,waiting:count,blocked:0,maxSpeed:0,minSeparation:null}:null,backend:gpuEnabled?'opening':'cpu'};
 if(gpuEnabled)createCrowdPhysicsSession(count).then(s=>{if(disposed){s?.dispose();return;}session=s;stats.backend=s?'gpu-shadow':'cpu';},()=>{if(!disposed)stats.backend='cpu';});
 function saveWorld(){
  if(!persistence||['invalid','unavailable'].includes(persistence.source))return false;
  if(!canWrite()){persistence.status='read-only';return false;}
  try{const data=JSON.stringify({...JSON.parse(encodeEntryWorld(graph,quests,Math.floor(worldMinute),economy)),clearingRoster});if(data===lastSaved)return true;writeRedundantSave(worldStorage,ENTRY_WORLD_SAVE_KEY,data,512000);lastSaved=data;persistence.writes++;persistence.status='saved';return true;}catch{persistence.failures++;persistence.status='unavailable';return false;}
 }
 function transferRegional(from,to,asset,amount){
  if(!economy||!persistence||!canWrite()||typeof worldStorage.transfer!=='function'||!saveWorld())return {ok:false,reason:'save-unavailable'};
  const result=worldStorage.transfer(clearingRoster,from,to,asset,amount,worldStorage.stats().revision);
  if(result.ok){
   if(!economy.restore(result.entry,result.minute)){persistence.source='invalid';return {ok:false,reason:'reload-required'};}
   lastSaved=result.entryRaw;
  }
  return result;
 }
 function step(dt,player,environment){
  if(disposed)return;
  weather=entryWeatherPolicy(weather,environment?.rain??0);
  if(!weather.retreat){shelters.clear();shelterRefresh=0;}
  worldMinute=entryClock(worldMinute,environment?.clockDt??dt);
  economy?.step(worldMinute,weather);
  if(cargoReview){cargoReview.step(economy.cargo(),worldMinute,weather,player,environment?.clockDt??dt,escort.stats().active?.id);escort.step(cargoReview.stats().poses,economy.arrivals(),player,worldMinute,dt,environment?.escortEligible!==false);const done=escort.takeCompletion();if(done){escort.setReward(economy.rewardEscort(done.id,done.integrity,Math.floor(worldMinute)));saveWorld();}const state=escort.stats();threatReview?.step(state.enemies,worldMinute/2);guardReview?.step(state.guard,dt);}
  time+=dt;elapsed+=dt;
  if(quests){const advanced=quests.observe(player);stats.quests=quests.stats();if(advanced)saveWorld();}
  if(persistence){saveElapsed+=dt;if(saveElapsed>=5){saveElapsed=0;saveWorld();}}
  if(graph){graphElapsed+=dt;if(graphElapsed>=.5){graphElapsed=0;const minute=Math.floor(worldMinute),prior=stats.knowledge;let nearest=null,distance=3;
   for(const a of actors){if(nav&&!a.navActive)continue;const r=player?Math.hypot(a.x-player.x,a.z-player.z):Infinity;
    if(r<distance){distance=r;nearest=a.id;}if(r<2.5&&minute-(encounters.get(a.id)??-100)>=15){graph.remember(a.id,{kind:'encounter',subject:'player:local',minute});encounters.set(a.id,minute);}}
   if(decisionEngine){if(weather.retreat&&time>=shelterRefresh){shelters=assignEntryShelters(actors,graph,minute,shelterSlots,nav,shelters);shelterRefresh=time+3;}const result=updateEntryDecisions(graph,actors,player,minute,{...weather,shelters,needsFor:economy?.needsFor});stats.decisions={...result,ticks:stats.decisions.ticks+1,changed:stats.decisions.changed+result.changed};}
   if(decisionEngine)updateEntrySocial(graph,actors,minute,weather);
   stats.knowledge={...graph.stats(),social:graph.socialStats(),ticks:prior.ticks+1,minute,nearest:nearest?graph.context(nearest,minute):null};
   if(globalGraph){const id=globalIds.get(nearest);stats.globalGraph={...globalGraph.router.stats(),nearest:id?globalGraph.router.resolve(id,minute).address:null};}
  }}
  if(navigation){navElapsed+=dt;while(navElapsed>=.05){const next=advanceCrowdNavigation(actors,.05,time-navElapsed+.05,player,nav);stats.navigation={...next,steps:stats.navigation.steps+1};if(nav)for(const k of ['planned','noPath','expanded','obstacleStops'])stats.pathfinding[k]+=next[k];navElapsed-=.05;}}
  if(elapsed>=.2){
   const f=packCrowdActors(actors,time,previous,elapsed);previous=f.spheres;elapsed=0;const ticket=++generation;
   const expected=armorCrowdReference(f);correction=expected;stats.batches++;stats.cpuBatches++;
   stats.contacts=0;for(let i=3;i<expected.length;i+=4)stats.contacts+=expected[i];
   if(session&&!pending){
    pending=true;session.step(f).then(result=>{
     if(disposed)return;
     const parity=compareGPUResult(result,expected,2e-4);
     if(!parity.pass)throw Error('crowd parity mismatch');
     stats.gpuVerified++;
     if(ticket===generation){correction=result;stats.backend='gpu-verified';}else stats.gpuStale++;
    }).catch(()=>{if(!disposed){stats.gpuFailed++;stats.backend='cpu';session?.dispose();session=null;}}).finally(()=>{pending=false;});
   }
  }
  stats.maxOffset=0;
  for(let c=0;c<count;c++){
   const actor=actors[c];if(nav&&!actor.navActive){obj.position.set(0,-1000,0);obj.scale.setScalar(0);obj.updateMatrix();for(let i=0;i<16;i++)mesh.setMatrixAt(c*16+i,obj.matrix);continue;}
   const x=actor.x+(nav?0:navigation?actor.vx*navElapsed:.12*Math.sin(time*.5+actor.phase)),z=actor.z+(nav?0:navigation?actor.vz*navElapsed:.18*Math.cos(time*.4+actor.phase)),ground=missionTerrainHeight(x,z),yaw=navigation?actor.yaw:actor.x>0?-Math.PI/2:Math.PI/2,cos=Math.cos(yaw),sin=Math.sin(yaw);
   const pose=crowdActorPose(actor,time);
   for(let i=0;i<16;i++){
    const p=pose[i],k=(c*16+i)*4,delta=Array.from(correction.subarray(k,k+3),v=>v*.006),length=Math.hypot(...delta),scale=length>.009?.009/length:1;
    const px=p.center[0]+delta[0]*scale,py=p.center[1]+delta[1]*scale,pz=p.center[2]+delta[2]*scale;
    stats.maxOffset=Math.max(stats.maxOffset,Math.min(.009,length));
    obj.position.set(x+px*cos+pz*sin,ground+py,z-px*sin+pz*cos);obj.rotation.y=yaw;obj.scale.set(...p.scale);obj.updateMatrix();mesh.setMatrixAt(c*16+i,obj.matrix);
   }
  }
  mesh.instanceMatrix.needsUpdate=true;stats.frames++;
 }
 function nearby(player){return dialogueEnabled&&graph?nearestEntryNPC(actors,player,3):null;}
 function talk(player,topic,locale,id=null,trade=null){
  const a=nearby(player);if(!a||id&&a.id!==id)return null;
  const minute=Math.floor(worldMinute);
  if(topic==='faction'&&quests){const context=graph.context(a.id,minute),base=entryNPCDialogue(context,'greet',locale);return {...base,topic,line:entryFactionLine(context.profile.faction,quests.standings(),locale)};}
  if(['aidFood','aidMedicine'].includes(topic)&&economy){const result=economy.donate(a.id,topic==='aidFood'?'food':'medicine',minute);if(result.ok)saveWorld();const base=entryNPCDialogue(graph.context(a.id,minute),'greet',locale);return {...base,topic,line:result.ok?(locale==='vi'?'Đã tiếp tế 1 đơn vị vào kho khu vực.':'One unit delivered to the district warehouse.'):result.reason==='not-owned'?(locale==='vi'?'Không có vật phẩm trong túi.':'You do not own this item.'):(locale==='vi'?'Khu vực chưa cần tiếp tế mặt hàng này.':'This district does not currently need this item.')};}
  if(topic==='events'&&economy){const context=graph.context(a.id,minute),base=entryNPCDialogue(context,'greet',locale);return {...base,topic,line:entryEventLine(economy.events(weather),context.profile.district,locale)};}
  if(topic==='territory'&&quests){const context=graph.context(a.id,minute),base=entryNPCDialogue(context,'greet',locale);return {...base,topic,line:entryTerritoryLine(context.profile.district,quests.territories(),locale)};}
  if(topic==='shop'||topic==='trade'){
   const base=entryNPCDialogue(graph.context(a.id,minute),'greet',locale);
   const result=topic==='trade'&&trade?economy?.transact(a.id,trade.good,trade.direction,trade.price,minute,weather,quests?.standings()):null;
   if(result?.ok)saveWorld();
   const shop=economy?.shop(a.id,minute,weather,quests?.standings())??null;
   const reasons={closed:['Cửa hàng đã đóng.','The shop is closed.'],'price-changed':['Giá đã đổi, hãy xem lại.','Price changed; review the new quote.'],'out-of-stock':['Hết hàng.','Out of stock.'],'inventory-full':['Túi đồ đã đầy.','Inventory full.'],'insufficient-coins':['Không đủ tiền.','Not enough coins.'],'not-owned':['Không có vật phẩm.','Item not owned.'],'warehouse-full':['Kho đã đầy.','Warehouse full.'],'merchant-funds':['Ngân quỹ không đủ.','Insufficient shop funds.']};
   const vi=locale==='vi',message=result?.ok?(vi?'Giao dịch thành công.':'Trade complete.'):result?(reasons[result.reason]??reasons.closed)[vi?0:1]:shop?(vi?'Mời xem hàng.':'Browse my goods.'):(vi?'Cửa hàng hiện đóng.':'The shop is closed.');
   return {...base,topic:'shop',line:message,shop};
  }
  if(quests&&['quest','questAccept','questClaim','factionQuest','factionAccept','eventQuest','eventAccept'].includes(topic)){
   const context=graph.context(a.id,minute),base=entryNPCDialogue(context,'greet',locale);
   const kind=topic==='eventQuest'||topic==='eventAccept'?'event':topic==='factionQuest'||topic==='factionAccept'?'faction':'standard',accepting=['questAccept','factionAccept','eventAccept'].includes(topic),events=economy?.events(weather)??[];
   let quest=accepting?quests.accept(a.id,minute,kind,events,kind==='event'?trade?.expectedType??'':null):topic==='questClaim'?quests.claim(a.id,minute):quests.offer(a.id,minute,kind,events);
   stats.quests=quests.stats();if(quest&&(accepting||topic==='questClaim'))saveWorld();if(!quest)quest=quests.offer(a.id,minute,kind,events);
   const busy=stats.quests.active&&stats.quests.active.issuer!==a.id;
   return {...base,topic,quest:busy?null:quest,line:busy?(locale==='vi'?'Hãy hoàn thành việc đang nhận trước.':'Finish your current errand first.'):entryQuestLine(quest,locale)};
  }
  const line=entryNPCDialogue(graph.context(a.id,minute),topic,locale,a.decision);if(!line)return null;
  if(topic==='greet'){stats.dialogue.sessions++;graph.remember(a.id,{kind:'dialogue',subject:'player:local',minute});graph.socialize(a.id,'player:local',minute);saveWorld();}
  stats.dialogue.turns++;stats.dialogue.last=line;return line;
 }
 function escortOffer(player){return !escort?.stats().active?cargoReview?.stats().poses.filter(p=>p.remaining>0&&p.progress<=.8&&Math.hypot(p.x-player.x,p.z-player.z)<=4).sort((a,b)=>Math.hypot(a.x-player.x,a.z-player.z)-Math.hypot(b.x-player.x,b.z-player.z))[0]??null:null;}
 function escortAccept(player){const offer=escortOffer(player);return !!offer&&escort.accept(offer,player,worldMinute);}
 return {step,nearby,talk,transferRegional,mapState:()=>({npcs:actors.filter(a=>a.navActive!==false).map(a=>({id:a.id,x:a.x,z:a.z,occupation:mapOccupations.get(a.id)})),caravans:cargoReview?.stats().poses??[],quest:quests?.stats().active??null}),escortOffer,escortAccept,escortCancel:()=>escort?.cancel(),escortStrike:(player,yaw)=>escort?.strike(player,yaw),escortStats:()=>escort?.stats()??null,inventory:()=>economy?.inventory()??null,playerState:()=>economy?.playerState()??null,consume:good=>{const ok=economy?.consume(good,Math.floor(worldMinute))??false;if(ok)saveWorld();return ok;},save:saveWorld,minute:()=>worldMinute,stats:()=>({...stats,economy:economy?.stats()??null,caravans:cargoReview?.stats()??null,escort:escort?.stats()??null,events:economy?.events(weather)??[],weather:{...weather,shelterCapacity:shelterSlots.length,reserved:shelters.size,arrived:actors.filter(a=>{const s=shelters.get(a.id);return s&&Math.hypot(a.x-s.x,a.z-s.z)<.5;}).length}}),dispose(){saveWorld();disposed=true;cargoReview?.dispose();threatReview?.dispose();guardReview?.dispose();session?.dispose();scene.remove(mesh);mesh.dispose?.();geometry.dispose();material.dispose();}};
}
export function enterMission({avatar,THREE,scene,stage,worldArt,render,exit,setBeat,locale,title,story,canWrite=()=>true}){
 const rawStorage={getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value),removeItem:key=>localStorage.removeItem(key)};
 const saveStorage=guardedAdventureStorage(rawStorage,canWrite),worldStorage=createAdventureWorldStorage(rawStorage,canWrite);
 let crowdEnvironment=null,localMinute=ENTRY_START_MINUTE;
 const el=id=>document.getElementById(id), hud=el('cwHud'), camera=new THREE.PerspectiveCamera(64,1,.06,235);
 const UI={
 en:{walk:'Follow the jade light',use:'Interact · E',attack:'Strike · J',dodge:'Dodge · Space',guard:'Guard · K',ready:'Read the attack',warn:'Incoming! Dodge now',open:'Core exposed. Strike now.',survive:'Survived the sweep. Keep moving.',fight:'Rốn Thủ',retry:'You fell. Return to the light to retry.',offer:'The Instructor offers you one reward.',accept:'Accept',ignore:'Continue without reward',reward:'Choose one reward',gold:'120 gold',plan:'Old blueprint',memory:'Memory fragment',skip:'Skip practice',complete:'The White Gate is open',closed:'Walk through the gate',replay:'Replay mission',exit:'Back to title',train:'Strike and dodge to finish training.',practice:'Try strike, dodge and guard or skip.',voc:'Warrior is the playable vocation in this web chapter.',back:'Esc · Exit',movement:'WASD / arrow keys',hp:'Vitality'},
 vi:{walk:'Đi theo ánh ngọc',use:'Tương tác · E',attack:'Đánh · J',dodge:'Né · Space',guard:'Đỡ · K',ready:'Quan sát đòn đánh',warn:'Đòn sắp tới! Né ngay',open:'Lõi đã lộ. Đánh ngay.',survive:'Đã né qua đợt quét. Tiếp tục di chuyển.',fight:'Rốn Thủ',retry:'Bạn đã gục. Trở lại điểm sáng để thử lại.',offer:'Giáo Quan dành cho bạn một phần thưởng.',accept:'Chấp nhận',ignore:'Đi tiếp, không nhận',reward:'Chọn một phần thưởng',gold:'120 vàng',plan:'Bản thiết kế cũ',memory:'Mảnh ký ức',skip:'Bỏ qua luyện tập',complete:'Cổng Trắng đã mở',closed:'Đi qua cổng',replay:'Chơi lại nhiệm vụ',exit:'Về trang chính',train:'Đánh và né để hoàn thành luyện tập.',practice:'Thử đánh, né và đỡ hoặc bỏ qua.',voc:'Chiến Binh là nghề chơi được trong chương web này.',back:'Esc · Thoát',movement:'WASD / phím mũi tên',hp:'Sinh lực'},
 zh:{walk:'跟随玉光',use:'互动 · E',attack:'攻击 · J',dodge:'闪避 · 空格',guard:'格挡 · K',ready:'观察动作',warn:'攻击将至！闪避',open:'核心暴露！攻击',survive:'躲过扫击，继续移动。',fight:'Rốn Thủ',retry:'返回光标重试。',offer:'教官给你一件奖励。',accept:'接受',ignore:'不领奖励',reward:'选择一项奖励',gold:'120 金币',plan:'旧蓝图',memory:'记忆碎片',skip:'跳过训练',complete:'白门已开启',closed:'穿过大门',replay:'重新开始',exit:'返回主页',train:'攻击并闪避完成训练。',practice:'尝试攻击、闪避、格挡，或跳过。',voc:'网页试玩仅开放战士。',back:'Esc · 退出',movement:'WASD / 方向键',hp:'生命'},
 ja:{walk:'翡翠の光をたどる',use:'調べる · E',attack:'攻撃 · J',dodge:'回避 · Space',guard:'防御 · K',ready:'攻撃の予兆を読む',warn:'攻撃が来る！回避',open:'コアが露出した！攻撃',survive:'攻撃をしのいだ。進もう。',fight:'Rốn Thủ',retry:'光に戻って再挑戦。',offer:'教官が報酬を提示した。',accept:'受け取る',ignore:'受け取らず進む',reward:'報酬を一つ選ぶ',gold:'120 ゴールド',plan:'古い設計図',memory:'記憶の欠片',skip:'訓練をスキップ',complete:'白の門が開いた',closed:'門を通り抜ける',replay:'もう一度遊ぶ',exit:'トップへ',train:'攻撃と回避を練習。',practice:'攻撃・回避・防御、またはスキップ。',voc:'ウェブ版で遊べる職業は戦士です。',back:'Esc · 終了',movement:'WASD / 矢印キー',hp:'体力'},
 ko:{walk:'비취 빛을 따라가세요',use:'상호 작용 · E',attack:'공격 · J',dodge:'회피 · Space',guard:'방어 · K',ready:'공격 예고를 확인하세요',warn:'공격이 옵니다! 회피',open:'핵이 드러났습니다! 공격',survive:'공격을 피했습니다. 계속 이동하세요.',fight:'Rốn Thủ',retry:'빛으로 돌아가 다시 시도하세요.',offer:'교관이 보상을 제안합니다.',accept:'받기',ignore:'받지 않고 진행',reward:'보상 하나 선택',gold:'120 골드',plan:'낡은 설계도',memory:'기억의 조각',skip:'훈련 건너뛰기',complete:'백색 관문이 열렸습니다',closed:'관문을 통과하세요',replay:'다시 시작',exit:'홈으로',train:'공격과 회피를 연습하세요.',practice:'공격, 회피, 방어를 연습하거나 건너뛰세요.',voc:'이 웹 챕터에서는 전사로 플레이합니다.',back:'Esc · 나가기',movement:'WASD / 방향키',hp:'생명력'}
 };
 const recoverText={en:"Checkpoint · R",vi:"Về điểm nhiệm vụ · R",zh:"返回检查点 · R",ja:"チェックポイント · R",ko:"체크포인트 · R"};
 const sound=createSound(),effects=createEffects(THREE,scene),signs=createSigns(THREE,el('cwSigns'),locale);
 const labels={
  en:['Sound on','Sound off','Enter Warrior door','Face the Wraith','Open chest','Start training','Challenge Rốn Thủ','Speak to the Instructor','Choose reward','Start practice','Open White Gate'],
  vi:['Có tiếng','Tắt tiếng','Vào cửa Chiến Binh','Đối mặt quái','Mở rương','Bắt đầu tập','Thách đấu Rốn Thủ','Nói với Giáo Quan','Chọn phần thưởng','Bắt đầu luyện','Mở Cổng Trắng'],
  'zh-CN':['声音开','声音关','进入战士之门','面对幽灵','开启宝箱','开始训练','挑战 Rốn Thủ','与教官交谈','选择奖励','开始练习','开启白门'],
  ja:['音あり','消音','戦士の門に入る','怪物に向き合う','宝箱を開く','訓練を開始','Rốn Thủ に挑む','教官と話す','報酬を選択','練習を開始','白の門を開く'],
  ko:['소리 켬','소리 끔','전사의 문 진입','망령과 대면','상자 열기','훈련 시작','Rốn Thủ 도전','교관과 대화','보상 선택','연습 시작','백색 관문 열기']
 };
 const localized=labels[locale]??labels.en;
 const phaseMeter=document.createElement('progress');
 phaseMeter.id='cwPhaseTimer';phaseMeter.max=1;phaseMeter.hidden=true;
 const timerLabels={en:['Incoming attack','Exposed core'],vi:['Thời gian trước đòn đánh','Thời gian lõi lộ diện'],'zh-CN':['攻击倒计时','核心暴露时间'],ja:['攻撃までの時間','コア露出時間'],ko:['공격까지 남은 시간','코어 노출 시간']};
 const phaseLabels=timerLabels[locale]??timerLabels.en;
 el('cwBoss').before(phaseMeter);
 let prior={step:0,hp:100,phase:null,boss:null,open:false},walkDistance=0;
 const words=UI[locale==='zh-CN'?'zh':locale]??UI.en;
 const target=new THREE.Vector3(), look=new THREE.Vector3(),cameraBase=new THREE.Vector3();
 const cameraRay=new THREE.Ray(), cutHit=new THREE.Vector3(),cutTarget=new THREE.Vector3(),cutDirection=new THREE.Vector3();
 const cutProps=scene.children.filter(o=>o.isMesh&&/^(Drill dummy|Practice target|Armour chest|Chest rivet)/.test(o.name)).map(o=>({o,bounds:new THREE.Box3().setFromObject(o).expandByScalar(.19)}));
 const shadowDisc=new THREE.Mesh(new THREE.CircleGeometry(.34,28),new THREE.MeshBasicMaterial({color:0x101710,transparent:true,opacity:.52,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1}));
 shadowDisc.rotation.x=-Math.PI/2; scene.add(avatar.root,shadowDisc);
 const contactEntries=scene.children.filter(o=>o.isMesh&&/^(Drill dummy|Practice target|Armour chest)/.test(o.name)).map((o,i)=>{const b=new THREE.Box3().setFromObject(o);return {o,id:o.name+'#'+i,min:b.min.toArray(),max:b.max.toArray()};});
 const contactBoxes=contactEntries.map(({id,min,max})=>({id,min,max}));
 const params=resolveCombatParams(location.search),qa=params.has('qa'),motionReview=params.get('motionReview')==='1',comboReview=params.get('comboReview')==='1',combo=makeCombo(),trailReview=params.get('trailReview')==='1'||params.get('combatFX')==='1'||params.get('wildlifeReview')==='1',weaponTrail=trailReview?createWeaponTrail(THREE,scene):null,gpuFragmentPlay=params.get('gpuFragments')==='1',workerPhysics=params.get('workerPhysics')==='1',voronoiPhysics=params.get('voronoiPhysics')==='1'||workerPhysics||gpuFragmentPlay,ccdPhysics=params.get('ccdPhysics')==='1'||voronoiPhysics,angularPhysics=params.get('angularPhysics')==='1'||ccdPhysics,physicsSleep=params.get('physicsSleep')==='1'||angularPhysics,physicsLOD=params.get('physicsLOD')==='1'||physicsSleep,fragmentCollision=params.get('fragmentCollision')==='1'||physicsLOD,volumeReview=params.get('volumeReview')==='1'||fragmentCollision,fractureReview=params.get('fractureReview')==='1'||volumeReview,materialReview=params.get('materialReview')==='1'||fractureReview,destruction=params.get('destructionReview')==='1'||materialReview?createDestruction(THREE,scene,contactEntries,materialReview,fractureReview,volumeReview,fragmentCollision,physicsLOD,physicsSleep,angularPhysics,ccdPhysics,voronoiPhysics,workerPhysics,gpuFragmentPlay):null,gpuSurfacePlay=params.get('gpuSoftBody')==='1',softBody=params.get('softBodyReview')==='1'||gpuSurfacePlay?createSoftBodyReview(THREE,contactEntries,id=>!destruction||destruction.alive(id),gpuSurfacePlay):null,weaponContact=params.get('weaponContact')==='1'||destruction||softBody?createWeaponContact(contactBoxes,id=>!destruction||destruction.alive(id),id=>destruction?.groupKey(id)??id):null,gpuRagdollPlay=params.get('gpuRagdoll')==='1',skinRagdoll=params.get('skinRagdoll')==='1'||gpuRagdollPlay,capsuleReview=params.get('capsuleReview')==='1'||gpuRagdollPlay,ragdollCollision=params.get('ragdollCollision')==='1'||capsuleReview,ragdoll=params.get('ragdollReview')==='1'||skinRagdoll||ragdollCollision?createRagdollReview(THREE,scene,ragdollCollision?{gpu:gpuRagdollPlay,selfCollision:true,capsuleCollision:capsuleReview,boxes:contactBoxes,isBoxActive:id=>!destruction||destruction.alive(id)}:{}):null;let orient=0,snap=true,velocity={x:0,z:0};
  // Read-only QA geometry; gameplay controls and mission state remain authoritative.
  const qaTargets=qa?contactEntries.filter(e=>/^(Drill dummy \| torso|Practice target \| (straw effigy|body))$/.test(e.o.name)).map(e=>({id:e.id,name:e.o.name,position:e.o.position.toArray()})):null;
  let qaAttackStarts=0; // Monotonic strike ID shared by animation and contact.
  let qaRecoveries=0;
  let qaBladeSamples=[],qaStrikeSampling={frames:0,samples:0,maxPerFrame:0};
  const combatFX=params.get('combatFX')==='1',impactCamera=createImpactCamera(combatFX&&!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  const damageFeedback=createDamageFeedback(!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  const strikeCue=()=>combatFX&&comboReview&&combo.index>1?'strike'+combo.index:'strike';
  const hitStop=createHitStop(params.get('hitStopReview')==='1'&&!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
 const adaptivePhysics=params.get('adaptivePhysics')==='1',physicsBudget=params.get('physicsBudget')==='1'||adaptivePhysics?getGameplayGPUManager():null;let averageFrameMs=1000/60;physicsBudget?.enableScheduling();
 const crowd=params.get('crowdReview')==='1'?createMissionCrowd(THREE,scene,200,params.get('gpuCrowd')==='1',params.get('crowdNavigation')==='1'||params.get('crowdPathfinding')==='1'||params.get('crowdDecisions')==='1',params.get('crowdPathfinding')==='1',params.get('crowdKnowledge')==='1'||params.get('crowdDecisions')==='1'||params.get('crowdDialogue')==='1'||params.get('crowdQuests')==='1',params.get('crowdDecisions')==='1',params.get('crowdDialogue')==='1'||params.get('crowdQuests')==='1',params.get('crowdQuests')==='1',params.get('crowdPersist')==='1',worldArt?.shelterSlots??[],canWrite,worldStorage):null;
 const gpuReview=params.get('gpuPhysicsReview')==='1',gpuAbort=new AbortController();let gpuReport=gpuReview?{status:'pending',backend:'cpu'}:null;
 const broadphaseReview=params.get('gpuBroadphaseReview')==='1';let gpuBroadphase=broadphaseReview?{status:'pending',backend:'cpu'}:null;
 const narrowphaseReview=params.get('gpuNarrowphaseReview')==='1';let gpuNarrowphase=narrowphaseReview?{status:'pending',backend:'cpu'}:null;
 const solverReview=params.get('gpuSolverReview')==='1';let gpuSolver=solverReview?{status:'pending',backend:'cpu'}:null;
 const angularSolverReview=params.get('gpuAngularReview')==='1';let gpuAngular=angularSolverReview?{status:'pending',backend:'cpu'}:null;
 const spatialPipelineReview=params.get('gpuSpatialPipelineReview')==='1',terrainReview=params.get('gpuTerrainReview')==='1',dynamicReview=params.get('gpuDynamicReview')==='1'||terrainReview||spatialPipelineReview,residentReview=params.get('gpuPipelineReview')==='1'||dynamicReview;let gpuPipeline=residentReview?{status:'pending',backend:'cpu'}:null;
 const ccdGPUReview=params.get('gpuCCDReview')==='1';let gpuCCD=ccdGPUReview?{status:'pending',backend:'cpu'}:null;
 const spatialReview=params.get('gpuSpatialReview')==='1';let gpuSpatial=spatialReview?{status:'pending',backend:'cpu'}:null;
 const clothHashReview=params.get('gpuClothHashReview')==='1',xpbdReview=params.get('gpuXPBDReview')==='1'||clothHashReview,clothGPUReview=params.get('gpuClothReview')==='1'||xpbdReview;let gpuCloth=clothGPUReview?{status:'pending',backend:'cpu'}:null;
 const ragdollPropGPUReview=params.get('gpuRagdollPropReview')==='1',ragdollCapsuleGPUReview=params.get('gpuRagdollCapsuleReview')==='1'||ragdollPropGPUReview,ragdollSelfGPUReview=params.get('gpuRagdollSelfReview')==='1'||ragdollCapsuleGPUReview,ragdollGPUReview=params.get('gpuRagdollReview')==='1'||ragdollSelfGPUReview;let gpuRagdoll=ragdollGPUReview?{status:'pending',backend:'cpu'}:null;
 const softImpactGPUReview=params.get('gpuSoftImpactReview')==='1',softGPUReview=params.get('gpuSoftBodyReview')==='1'||softImpactGPUReview;let gpuSoftBody=softGPUReview?{status:'pending',backend:'cpu'}:null;
 const coupledGPUReview=params.get('gpuCoupledDestructionReview')==='1',fragmentGPUReview=params.get('gpuFragmentCollisionReview')==='1'||coupledGPUReview,destructionGPUReview=params.get('gpuDestructionReview')==='1'||fragmentGPUReview;let gpuDestruction=destructionGPUReview?{status:'pending',backend:'cpu'}:null;
 // Avoid simultaneous diagnostic GPU device workloads.
 if(gpuReview||broadphaseReview||narrowphaseReview||solverReview||angularSolverReview||residentReview||ccdGPUReview||spatialReview||clothGPUReview||ragdollGPUReview||softGPUReview||destructionGPUReview)(async()=>{
  if(gpuReview){const r=await probePhysicsGPU({signal:gpuAbort.signal});if(!gpuAbort.signal.aborted)gpuReport=r;}
  if(broadphaseReview&&!gpuAbort.signal.aborted){const r=await probeBroadphaseGPU({signal:gpuAbort.signal});if(!gpuAbort.signal.aborted)gpuBroadphase=r;}
  if(narrowphaseReview&&!gpuAbort.signal.aborted){const r=await probeNarrowphaseGPU({signal:gpuAbort.signal});if(!gpuAbort.signal.aborted)gpuNarrowphase=r;}
  if(solverReview&&!gpuAbort.signal.aborted){const r=await probeSolverGPU({signal:gpuAbort.signal});if(!gpuAbort.signal.aborted)gpuSolver=r;}
  if(angularSolverReview&&!gpuAbort.signal.aborted){const r=await probeAngularSolverGPU({signal:gpuAbort.signal});if(!gpuAbort.signal.aborted)gpuAngular=r;}
  if(residentReview&&!gpuAbort.signal.aborted){const r=await probeResidentGPU({signal:gpuAbort.signal,dynamic:dynamicReview,terrain:terrainReview,spatial:spatialPipelineReview});if(!gpuAbort.signal.aborted)gpuPipeline=r;}
  if(ccdGPUReview&&!gpuAbort.signal.aborted){const r=await probeCCD_GPU({signal:gpuAbort.signal});if(!gpuAbort.signal.aborted)gpuCCD=r;}
  if(spatialReview&&!gpuAbort.signal.aborted){const r=await probeSpatialGPU({signal:gpuAbort.signal});if(!gpuAbort.signal.aborted)gpuSpatial=r;}
  if(clothGPUReview&&!gpuAbort.signal.aborted){const r=await probeClothGPU({signal:gpuAbort.signal,xpbd:xpbdReview,hashed:clothHashReview});if(!gpuAbort.signal.aborted)gpuCloth=r;}
  if(ragdollGPUReview&&!gpuAbort.signal.aborted){const r=await probeRagdollGPU({signal:gpuAbort.signal,selfCollision:ragdollSelfGPUReview,capsuleCollision:ragdollCapsuleGPUReview,propCollision:ragdollPropGPUReview});if(!gpuAbort.signal.aborted)gpuRagdoll=r;}
  if(softGPUReview&&!gpuAbort.signal.aborted){const r=await probeSoftBodyGPU({signal:gpuAbort.signal,impact:softImpactGPUReview});if(!gpuAbort.signal.aborted)gpuSoftBody=r;}
  if(destructionGPUReview&&!gpuAbort.signal.aborted){const r=await probeDestructionGPU({signal:gpuAbort.signal,collision:fragmentGPUReview,coupled:coupledGPUReview,...(coupledGPUReview?{steps:24,samples:1}:{})});if(!gpuAbort.signal.aborted)gpuDestruction=r;}
 })();
 const loadedCheckpoint=localCheckpoint(),saved=loadedCheckpoint.save;
 const checkpointWriter=createCheckpointWriter(value=>writeCheckpoint(saveStorage,value),loadedCheckpoint.source==='primary'&&saved?.step?JSON.stringify(saved):null);
 let run=resumeRun(saved),last=null,view=0,zoom=CAMERA_HOME,signature='',started=false,drag=null,suspended=false,contextPaused=false,frameId=0;
 let rollDirection=null,gait={moving:false,speed:0};
 const held=new Set(), touch=new Map(), keys={w:'up',a:'left',s:'down',d:'right',arrowup:'up',arrowleft:'left',arrowdown:'down',arrowright:'right'};
 const floor=new THREE.Mesh(new THREE.RingGeometry(.61,.75,48),new THREE.MeshBasicMaterial({color:0x85ffc2,side:THREE.DoubleSide,transparent:true,opacity:.9}));
 floor.rotation.x=-Math.PI/2;scene.add(floor);
 const beam=new THREE.Mesh(new THREE.CylinderGeometry(.04,.18,3.5,16,1,true),new THREE.MeshBasicMaterial({color:0x7fffca,opacity:.35,transparent:true,depthWrite:false,side:THREE.DoubleSide}));
 scene.add(beam);
 const danger=new THREE.Mesh(new THREE.RingGeometry(.9,4.6,64),new THREE.MeshBasicMaterial({color:0xfe6748,side:THREE.DoubleSide,transparent:true,opacity:.24,depthWrite:false}));
 danger.rotation.x=-Math.PI/2;scene.add(danger);
 const shade=new THREE.Group();const hot=new THREE.MeshBasicMaterial({color:0xff8a65,transparent:true,opacity:.8});
 const shadow=new THREE.Mesh(new THREE.IcosahedronGeometry(1,1),new THREE.MeshStandardMaterial({color:0x201b1a,roughness:.94,emissive:0x8d231b,emissiveIntensity:.55,flatShading:true}));shadow.scale.set(.8,1.5,.65);shade.add(shadow);
 for(let side of [-1,1]){const arm=new THREE.Mesh(new THREE.TorusGeometry(.78,.125,8,22,2.35),hot);arm.rotation.z=side*1.1;arm.position.x=side*.9;shade.add(arm);}
 shade.position.set(0,1.7,36.5);scene.add(shade);
 const closedWarrior=scene.children.find(o=>o.name.startsWith('Vocation portal 6')&&o.name.endsWith('shadowed inner depth'));
 const bossCore=scene.children.find(o=>o.name==='Rốn Thủ | exposed jade core');
 const chestLid=scene.children.find(o=>o.name==='Armour chest | curved lid');
 const gateParts=scene.children.filter(o=>o.name.startsWith('Entry to first region'));
 const wall=gateParts.find(o=>o.name.endsWith('shadowed inner depth'));
 const glow=new THREE.Mesh(new THREE.TorusGeometry(1.7,.04,10,68),new THREE.MeshBasicMaterial({color:0xffd99a}));glow.position.set(0,2.25,145);scene.add(glow);
 const character=params.get('wildlifeReview')==='1'?createEntryCharacter(readAdventureCaveCareer(worldStorage)):null;
 let characterSave='empty',characterSource='empty',characterCommitted=null;
 if(character){try{const loaded=loadRedundantSave(localStorage,ENTRY_CHARACTER_SAVE_KEY,raw=>character.restore(raw),4096);characterSource=loaded.source;characterSave=loaded.result===null?loaded.source:'restored';}catch{characterSave='unavailable';}}
 function saveCharacter(){if(!character||characterSave==='invalid')return;if(!canWrite()){characterSave='read-only';return;}try{const raw=JSON.stringify(character.snapshot());if(raw===characterCommitted)return;writeRedundantSave(saveStorage,ENTRY_CHARACTER_SAVE_KEY,raw,4096);characterCommitted=raw;characterSave='saved';}catch{characterSave='unavailable';}}
 const resources=character?createEntryCombatResources():null,ailments=character?createEntryAilments():null;
 const wildlife=character?createEntryWildlife({damage:()=>Math.round(character.stats().attack*(resources?.attackMultiplier()??1)),onDefeat:(id,x,z)=>{if(character.defeat(id,x,z)){saveCharacter();sound.sfx('reward');}}}):null,wildlifeReview=wildlife?createCargoThreatReview(THREE,scene,missionTerrainHeight,3):null;
 const lootGeometry=character?new THREE.OctahedronGeometry(.18):null,lootMaterial=character?new THREE.MeshStandardMaterial({color:0xf2c476,emissive:0xc48731,emissiveIntensity:.65,roughness:.45}):null;
 const lootMeshes=character?Array.from({length:3},()=>{const mesh=new THREE.Mesh(lootGeometry,lootMaterial);mesh.name='Wildlife reward | loot marker';mesh.visible=false;scene.add(mesh);return mesh;}):[];
 const characterPanel=document.createElement('aside');characterPanel.className='cwNpcQuest';characterPanel.hidden=!character;characterPanel.style.top='auto';characterPanel.style.bottom='13.5rem';hud.append(characterPanel);
 const characterText=document.createElement('span'),lootButton=document.createElement('button');lootButton.type='button';lootButton.hidden=true;lootButton.textContent=locale==='vi'?'Nhặt vật phẩm':'Collect loot';characterPanel.append(characterText,lootButton);
 function collectLoot(){const item=character?.collect(run);if(item){saveCharacter();sound.sfx('reward');return true;}return false;}
 lootButton.onclick=()=>collectLoot();
 const craftPanel=document.createElement('div'),craftToggle=document.createElement('button');craftToggle.type='button';craftToggle.textContent=locale==='vi'?'Chế tạo / Trang bị':'Craft / Gear';craftToggle.hidden=!character;craftPanel.hidden=true;characterPanel.append(craftToggle,craftPanel);
 const gearNames=locale==='vi'?{'fang-blade':'Kiếm nanh','hide-armor':'Giáp da','core-blade':'Kiếm lõi'}:{'fang-blade':'Fang blade','hide-armor':'Hide armor','core-blade':'Core blade'};
 const materialNames=locale==='vi'?{fang:'nanh',hide:'da','beast-core':'lõi'}:{fang:'fang',hide:'hide','beast-core':'core'};
 const rarityNames=locale==='vi'?{uncommon:'Không phổ biến',rare:'Hiếm'}:{uncommon:'Uncommon',rare:'Rare'};
 const gearButtons=new Map();
 function gearAllowed(){return !!character&&run.blade&&!run.fight&&!run.lesson&&!run.choice&&!run.complete&&!run.open&&!crowd?.escortStats()?.active&&!wildlife?.stats(run).creatures.some(e=>['chase','warn','recover'].includes(e.phase));}
 for(const [id,recipe] of Object.entries(ENTRY_EQUIPMENT)){
  const button=document.createElement('button');button.type='button';button.onclick=()=>{if(!gearAllowed())return;const state=character.stats(),ok=state.crafted.includes(id)?state.equipped[recipe.slot]===id?character.unequip(recipe.slot):character.equip(id):character.craft(id);if(ok){saveCharacter();sound.sfx('reward');}};craftPanel.append(button);gearButtons.set(id,button);
 }
 craftToggle.onclick=()=>{craftPanel.hidden=!craftPanel.hidden;};
 function refreshGear(state){
  craftToggle.disabled=!gearAllowed();if(craftToggle.disabled)craftPanel.hidden=true;
  for(const [id,button] of gearButtons){
   const recipe=ENTRY_EQUIPMENT[id],owned=state.crafted.includes(id),active=state.equipped[recipe.slot]===id;
   const label=owned?(active?(locale==='vi'?'Tháo':'Unequip'):(locale==='vi'?'Trang bị':'Equip')):(locale==='vi'?'Chế tạo':'Craft');
   button.textContent=label+' '+gearNames[id]+' · '+rarityNames[recipe.rarity]+' · '+(recipe.attack?'ATK +'+recipe.attack:'DEF +'+recipe.defense)+(owned?'':' · '+Object.entries(recipe.cost).map(([item,n])=>n+' '+materialNames[item]).join(', ')+(recipe.requires?' + '+gearNames[recipe.requires]:''));
   button.disabled=!gearAllowed()||!owned&&!character.canCraft(id);
  }
 }
 const skillRuntime=character?createEntrySkillRuntime(character,resources):null;
 const skillPanel=document.createElement('div'),skillToggle=document.createElement('button'),skillCast=document.createElement('button');skillToggle.type=skillCast.type='button';skillPanel.hidden=true;skillToggle.hidden=!character;skillCast.hidden=true;skillToggle.textContent=locale==='vi'?'Cây kỹ năng':'Skills';characterPanel.append(skillToggle,skillCast,skillPanel);
 const skillNames=locale==='vi'?{'blade-mastery':'Kiếm thuật','iron-stance':'Thế thủ thép','crescent-strike':'Trảm nguyệt'}:{'blade-mastery':'Blade mastery','iron-stance':'Iron stance','crescent-strike':'Crescent strike'};
 const skillButtons=new Map();for(const [id,skill] of Object.entries(ENTRY_SKILLS)){const b=document.createElement('button');b.type='button';b.onclick=()=>{if(gearAllowed()&&character.learn(id)){saveCharacter();sound.sfx('reward');}};skillPanel.append(b);skillButtons.set(id,b);}
 skillToggle.onclick=()=>{skillPanel.hidden=!skillPanel.hidden;};
 function castSkill(){if(bagOpen||mapOpen||!skillRuntime||!wildlifeEligible())return false;if(!skillRuntime.cast(run,true,()=>wildlife.strike(run,orient,true,true)))return false;action(run,'attack');qaAttackStarts++;qaBladeSamples=[];qaStrikeSampling={frames:0,samples:0,maxPerFrame:0};sound.unlock();sound.sfx(strikeCue());return true;}
 skillCast.onclick=()=>{castSkill();go();};
 function refreshSkills(s){const vi=locale==='vi',allowed=gearAllowed(),runtime=skillRuntime.stats();skillToggle.disabled=!allowed;skillToggle.textContent=(vi?'Kỹ năng':'Skills')+' · '+s.skillPoints;if(!allowed)skillPanel.hidden=true;for(const [id,b] of skillButtons){const skill=ENTRY_SKILLS[id];b.disabled=!allowed||!character.canLearn(id);b.textContent=skillNames[id]+' · '+(skill.attack?'ATK +'+skill.attack:skill.defense?'DEF +'+skill.defense:'Q · 25 MP · 8s · 160% ATK')+(skill.requires?' · '+skillNames[skill.requires]:'')+(s.learned.includes(id)?(vi?' · Đã học':' · Learned'):' · 1 SP');}skillCast.hidden=!s.learned.includes('crescent-strike');skillCast.disabled=!wildlifeEligible()||!resources.canSpend('crescent')||runtime.remaining>0||run.attack>0||run.dodge>0||run.guard>0;skillCast.textContent='Q · '+skillNames['crescent-strike']+(runtime.remaining>0?' '+runtime.remaining.toFixed(1)+'s':'');}
 const wildlifeEligible=()=>!!wildlife&&run.blade&&!run.fight&&!run.lesson&&!run.choice&&!run.complete&&!run.open&&!crowd?.escortStats()?.active;
 const wildlifeCombat=()=>wildlifeEligible()&&wildlife.stats(run).creatures.some(e=>['chase','warn','recover'].includes(e.phase)||e.phase==='patrol'&&Math.hypot(e.x-run.x,e.z-run.z)<5);
 const resourcePanel=document.createElement('div'),resourceText=document.createElement('span');resourcePanel.append(resourceText);characterPanel.append(resourcePanel);
 const resourceMeters={};for(const key of ['mana','stamina']){const meter=document.createElement('progress');meter.max=100;meter.value=100;meter.setAttribute('aria-label',key);meter.style.width='46%';resourcePanel.append(meter);resourceMeters[key]=meter;}
 function resourceAllowed(kind){return !wildlifeCombat()||resources.canSpend(kind);}
 function chargeResource(kind,active){if(active)resources.spend(kind);}
 const quickbar=createEntryQuickbar();let quickSave='empty',quickSource='empty',quickCommitted=null;
 if(character){try{const loaded=loadRedundantSave(localStorage,ENTRY_QUICK_SAVE_KEY,raw=>quickbar.restore(raw),512);quickSource=loaded.source;quickSave=loaded.result===null?loaded.source:'restored';}catch{quickSave='unavailable';}}
 function saveQuick(){if(!canWrite()){quickSave='read-only';return;}try{const raw=JSON.stringify(quickbar.snapshot());if(raw===quickCommitted)return;writeRedundantSave(saveStorage,ENTRY_QUICK_SAVE_KEY,raw,512);quickCommitted=raw;quickSave='saved';}catch{quickSave='unavailable';}}
 const consumableButtons=new Map(),consumablePanel=document.createElement('div');consumablePanel.className='cwQuickbar';characterPanel.append(consumablePanel);
 const consumableNames=locale==='vi'?{food:'Thực phẩm +30 STA',medicine:'Thuốc +25 HP / cầm máu',herbs:'Thảo dược giải độc'}:{food:'Food +30 STA',medicine:'Medicine +25 HP / stop bleed',herbs:'Herbs cleanse poison'};
 function useQuick(good){if(!ENTRY_QUICK_SLOTS.includes(good)||bagOpen||mapOpen||!wildlifeEligible()||!ailments.use(good,run,resources,item=>crowd?.consume(item)))return false;sound.unlock();sound.sfx('reward');update();return true;}
 for(let i=0;i<3;i++){const button=document.createElement('button');button.type='button';button.onclick=()=>{useQuick(quickbar.slots()[i]);go();};consumablePanel.append(button);consumableButtons.set(i,button);}
 function refreshConsumables(){const inventory=crowd?.inventory(),state=ailments.stats(),slots=quickbar.slots();consumablePanel.hidden=!inventory;for(const [index,button] of consumableButtons){const good=slots[index];button.textContent=(index+1)+' · '+(good?consumableNames[good]+' ×'+(inventory?.[good]??0)+(state.cooldown>0?' · '+state.cooldown.toFixed(1)+'s':''):(locale==='vi'?'Trống':'Empty'));button.disabled=!good||bagOpen||!wildlifeEligible()||!(inventory?.[good]>0)||!ailments.canUse(good,run,resources);}}
 const wildlifePanel=document.createElement('aside');wildlifePanel.className='cwNpcQuest';wildlifePanel.hidden=true;wildlifePanel.style.top='auto';wildlifePanel.style.bottom='10.5rem';hud.append(wildlifePanel);
 // One inventory drawer reuses the actual craft/skill controls and stores.
 let bagOpen=false,bagFilter='all',bagSignature='',mapOpen=false;
 const mapReview=params.get('mapReview')==='1'?createEntryMapReview(hud,locale):null;
 function mapAllowed(){return !run.fight&&!run.lesson&&!run.choice&&!run.complete&&!run.open&&!crowd?.escortStats()?.active&&!wildlifeCombat()&&run.attack<=0&&run.dodge<=0&&run.guard<=0;}
 function setMap(open){if(!mapReview||open&&!mapAllowed())return false;if(open&&bagOpen)setBag(false);mapOpen=!!open;mapReview.setOpen(mapOpen);if(mapOpen){clear();closeDialogue();mapReview.focus();}else go();return true;}
 mapReview?.onToggle(()=>setMap(!mapOpen));
 const bagToggle=document.createElement('button');bagToggle.type='button';bagToggle.textContent=locale==='vi'?'I · Túi đồ':'I · Inventory';bagToggle.hidden=!character;bagToggle.setAttribute('aria-expanded','false');characterPanel.append(bagToggle);
 const bag=document.createElement('aside');bag.className='cwInventory';bag.hidden=true;bag.setAttribute('role','region');bag.setAttribute('aria-label',locale==='vi'?'Hành trang':'Inventory');hud.append(bag);
 const bagHead=document.createElement('header'),bagTitle=document.createElement('strong'),bagClose=document.createElement('button');bagTitle.textContent=locale==='vi'?'Hành trang Chiến Binh':'Warrior inventory';bagClose.type='button';bagClose.textContent=locale==='vi'?'Đóng · I':'Close · I';bagHead.append(bagTitle,bagClose);bag.append(bagHead);
 const bagSummary=document.createElement('p'),bagTabs=document.createElement('nav'),bagRows=document.createElement('div');bagTabs.setAttribute('aria-label',locale==='vi'?'Loại vật phẩm':'Item categories');bagRows.className='cwInventoryRows';bag.append(bagSummary,bagTabs,bagRows);
 const profileDetails=document.createElement('details'),profileSummary=document.createElement('summary'),profileText=document.createElement('p');profileSummary.textContent=locale==='vi'?'Hồ sơ và thanh toán liên vùng':'Cross-map profile and clearing';profileText.style.whiteSpace='pre-wrap';profileDetails.append(profileSummary,profileText);bag.append(profileDetails);
 const clearing=document.createElement('section'),assetSelect=document.createElement('select'),amountInput=document.createElement('input'),sendButton=document.createElement('button'),receiveButton=document.createElement('button'),clearingStatus=document.createElement('p');
 assetSelect.setAttribute('aria-label',locale==='vi'?'Tài sản chuyển':'Transfer asset');for(const id of ['coins','food','wood','medicine']){const o=document.createElement('option');o.value=id;o.textContent=(locale==='vi'?{coins:'Xu',food:'Thực phẩm',wood:'Gỗ',medicine:'Thuốc'}[id]:id);assetSelect.append(o);}
 amountInput.type='number';amountInput.min='1';amountInput.max='1000000';amountInput.step='1';amountInput.value='1';amountInput.setAttribute('aria-label',locale==='vi'?'Số lượng':'Amount');
 sendButton.type=receiveButton.type='button';sendButton.textContent=locale==='vi'?'Entry → Làng':'Entry → Village';receiveButton.textContent=locale==='vi'?'Làng → Entry':'Village → Entry';clearingStatus.setAttribute('role','status');
 clearing.append(assetSelect,amountInput,sendButton,receiveButton,clearingStatus);profileDetails.append(clearing);
 function doClearing(from,to){
  if(!bagOpen||!gearAllowed()||!canWrite()||!crowd?.playerState())return;
  const amount=Number(amountInput.value),asset=assetSelect.value;
  if(!Number.isSafeInteger(amount)||amount<1)return;
  if(!window.confirm((locale==='vi'?'Xác nhận chuyển ':'Confirm transfer ')+amount+' '+asset+' · '+from+' → '+to+'?'))return;
  const result=crowd.transferRegional(from,to,asset,amount);
  clearingStatus.textContent=result.ok?(locale==='vi'?'Đã chuyển: ':'Transferred: ')+result.receipt.id:(locale==='vi'?'Không thể chuyển: ':'Transfer failed: ')+result.reason;
  if(result.reason==='commit-unconfirmed'||result.reason==='reload-required'){sendButton.disabled=receiveButton.disabled=true;return;}
  refreshCrossProfile();bagSignature='';refreshBag(character.stats());
 }
 sendButton.onclick=()=>doClearing('entry','village');receiveButton.onclick=()=>doClearing('village','entry');
 function refreshCrossProfile(){
  const storage=worldStorage,caveCareer=readAdventureCaveCareer(storage),entry=readEntryAdventureProfile(storage,caveCareer);
  entry.checkpoint=saveData(run);if(character)entry.character=character.stats();entry.entryWallet=crowd?.playerState()??entry.entryWallet;
  const village=readVillageAdventureProfile(storage);profileText.textContent=adventureProfileText(entry,village,locale)+'\n'+caveCareerText(caveCareer,locale)+'\n'+regionalHistoryText(storage,locale);
  clearing.hidden=!canWrite()||!crowd?.playerState()||!village.player||params.get('crowdPersist')!=='1';
 }
 profileDetails.addEventListener('toggle',()=>{if(profileDetails.open)refreshCrossProfile();});
 const tabs=locale==='vi'?{all:'Tất cả',consumables:'Tiêu hao',materials:'Nguyên liệu',equipment:'Trang bị',skills:'Kỹ năng'}:{all:'All',consumables:'Consumables',materials:'Materials',equipment:'Equipment',skills:'Skills'};
 const itemNames=locale==='vi'?{grain:'Ngũ cốc',food:'Thực phẩm',herbs:'Thảo dược',medicine:'Thuốc',wood:'Gỗ',tools:'Dụng cụ',cloth:'Vải',records:'Hồ sơ',fang:'Nanh',hide:'Da thú','cave-trophy':'Chiến lợi phẩm hang động','beast-core':'Lõi quái',...gearNames}:{grain:'Grain',food:'Food',herbs:'Herbs',medicine:'Medicine',wood:'Wood',tools:'Tools',cloth:'Cloth',records:'Records',fang:'Fang',hide:'Hide','cave-trophy':'Cave trophy','beast-core':'Beast core',...gearNames};
 const itemRarity=locale==='vi'?{common:'Thường',...rarityNames}:{common:'Common',...rarityNames};
 const tabButtons=new Map();
 const quickConfig=document.createElement('section');quickConfig.className='cwQuickConfig';quickConfig.hidden=true;bag.append(quickConfig);
 const quickHeading=document.createElement('strong');quickHeading.textContent=locale==='vi'?'Cấu hình ô dùng nhanh':'Quick slot configuration';quickConfig.append(quickHeading);
 const quickSelects=[];for(let i=0;i<3;i++){const label=document.createElement('label'),select=document.createElement('select');label.textContent=(locale==='vi'?'Ô ':'Slot ')+(i+1);select.setAttribute('aria-label',label.textContent);for(const id of [null,...ENTRY_QUICK_SLOTS]){const option=document.createElement('option');option.value=id??'';option.textContent=id?itemNames[id]:(locale==='vi'?'Trống':'Empty');select.append(option);}select.onchange=()=>{if(!bagOpen||!gearAllowed())return;if(quickbar.assign(i,select.value||null)){saveQuick();bagSignature='';refreshBag(character.stats());}};label.append(select);quickConfig.append(label);quickSelects.push(select);}
 const resetQuick=document.createElement('button');resetQuick.type='button';resetQuick.textContent=locale==='vi'?'Khôi phục mặc định':'Restore defaults';resetQuick.onclick=()=>{if(!bagOpen||!gearAllowed())return;quickbar.reset();saveQuick();bagSignature='';refreshBag(character.stats());};quickConfig.append(resetQuick);
 for(const [id,label] of Object.entries(tabs)){const b=document.createElement('button');b.type='button';b.textContent=label;b.setAttribute('aria-pressed',String(id===bagFilter));b.onclick=()=>{bagFilter=id;bagSignature='';refreshBag(character.stats());};bagTabs.append(b);tabButtons.set(id,b);}
 craftToggle.hidden=true;skillToggle.hidden=true;bag.append(craftPanel,skillPanel);
 function setBag(open){
  if(open&&(!character||!gearAllowed()))return false;
  if(open&&mapOpen)setMap(false);
  bagOpen=!!open;bag.hidden=!bagOpen;bagToggle.setAttribute('aria-expanded',String(bagOpen));bagSignature='';
  if(bagOpen){clear();closeDialogue();if(profileDetails.open)refreshCrossProfile();refreshBag(character.stats());bagClose.focus({preventScroll:true});}
  else{craftPanel.hidden=true;skillPanel.hidden=true;go();}
  return true;
 }
 bagToggle.onclick=()=>setBag(!bagOpen);bagClose.onclick=()=>setBag(false);
 function refreshBag(state){
  bagToggle.disabled=!gearAllowed();if(!bagOpen)return;
  if(!gearAllowed()){setBag(false);return;}
  const view=entryInventoryView(state,crowd?.playerState(),bagFilter,quickbar.slots());
  const sig=JSON.stringify([bagFilter,view,state.equipped,state.skillPoints,state.learned]);
  craftPanel.hidden=bagFilter!=='equipment';skillPanel.hidden=bagFilter!=='skills';bagRows.hidden=bagFilter==='skills';quickConfig.hidden=bagFilter!=='consumables';
  if(sig===bagSignature)return;bagSignature=sig;
  quickbar.slots().forEach((id,i)=>{quickSelects[i].value=id??'';});
  bagSummary.textContent=(locale==='vi'?'Cấp ':'Lv ')+state.level+' · '+(locale==='vi'?'Điểm kỹ năng ':'SP ')+state.skillPoints+(view.capacity===null?(locale==='vi'?' · Kho thương nhân chưa bật':' · Merchant inventory disabled'):' · '+(locale==='vi'?'Xu ':'Coins ')+view.coins+' · '+(locale==='vi'?'Hành trang thương mại ':'Trade bag ')+view.used+'/'+view.capacity);
  for(const [id,b] of tabButtons)b.setAttribute('aria-pressed',String(id===bagFilter));
  bagRows.replaceChildren();
  if(!view.rows.length&&bagFilter!=='skills'){const empty=document.createElement('p');empty.textContent=locale==='vi'?'Chưa có vật phẩm trong mục này.':'No items in this category.';bagRows.append(empty);}
  for(const row of view.rows){
   const line=document.createElement('div'),name=document.createElement('span'),meta=document.createElement('small'),count=document.createElement('strong');line.className='cwInventoryItem';line.dataset.rarity=row.rarity;name.textContent=itemNames[row.id]??row.id;meta.textContent=itemRarity[row.rarity]+(row.equipped?(locale==='vi'?' · Đang trang bị':' · Equipped'):'');count.textContent='×'+row.quantity;line.append(name,meta,count);bagRows.append(line);
  }
 }
 const escortPanel=document.createElement('aside');escortPanel.className='cwNpcQuest';escortPanel.hidden=true;escortPanel.style.top='auto';escortPanel.style.bottom='7.5rem';hud.append(escortPanel);
 const escortText=document.createElement('span'),escortButton=document.createElement('button');escortButton.type='button';escortPanel.append(escortText,escortButton);
 escortButton.onclick=()=>{if(crowd?.escortStats()?.active)crowd.escortCancel();else if(!run.fight&&!run.lesson&&!run.choice&&!run.complete&&!run.open&&run.hp>0&&run.blade)crowd?.escortAccept(run);};
 const questTracker=document.createElement('aside');questTracker.className='cwNpcQuest';questTracker.hidden=true;hud.append(questTracker);let questSignature='';
 let dialogue=null;
 const dialoguePanel=document.createElement('section');dialoguePanel.className='cwNpcDialogue';dialoguePanel.hidden=true;dialoguePanel.setAttribute('aria-label',locale==='vi'?'Hội thoại NPC':'NPC dialogue');hud.append(dialoguePanel);
 const closeDialogue=()=>{dialogue=null;dialoguePanel.hidden=true;dialoguePanel.replaceChildren();signature='';};
 function showDialogue(line){
  dialogue=line;dialoguePanel.hidden=false;dialoguePanel.replaceChildren();const name=document.createElement('strong'),speech=document.createElement('p'),buttons=document.createElement('div');
  name.textContent=line.name;speech.textContent=line.line;speech.setAttribute('aria-live','polite');dialoguePanel.append(name,speech,buttons);
  const topics=[['work','Nghề nghiệp','Work'],['place','Khu vực','District'],['memory','Ký ức','Memory'],['trust','Quan hệ','Relationship']];
  if(params.get('crowdDecisions')==='1'&&(line.occupation==='merchant'||line.occupation==='thương nhân'))topics.push(['shop','Cửa hàng','Shop']);
  if(line.shop){
   const vi=locale==='vi',shop=line.shop,summary=document.createElement('p'),select=document.createElement('select'),tradeButtons=document.createElement('div');
   const names={grain:'Ngũ cốc',food:'Thực phẩm',herbs:'Thảo dược',medicine:'Thuốc',wood:'Gỗ',tools:'Công cụ',cloth:'Vải',records:'Tài liệu'};
   summary.textContent=(vi?'Xu: ':'Coins: ')+shop.coins+' | '+(vi?'Túi: ':'Bag: ')+shop.carried+'/'+shop.capacity+(shop.discount?' | '+(vi?'Ưu đãi ':'Discount ')+Math.round(shop.discount*100)+'%':'');
   select.setAttribute('aria-label',vi?'Chọn hàng hóa':'Select goods');
   for(const item of shop.items){const option=document.createElement('option');option.value=item.good;option.textContent=(vi?names[item.good]:item.good)+' | '+(vi?'Kho ':'Stock ')+item.stock+' | '+(vi?'Có ':'Owned ')+item.owned;select.append(option);}
   const buy=document.createElement('button'),sell=document.createElement('button');
   const chosen=()=>shop.items.find(i=>i.good===select.value);
   function quote(){const i=chosen();buy.textContent=(vi?'Mua ':'Buy ')+i.buy;sell.textContent=(vi?'Bán ':'Sell ')+i.sell;buy.disabled=!i.stock||shop.coins<i.buy||shop.carried>=shop.capacity;sell.disabled=!i.owned;}
   for(const [button,direction] of [[buy,'buy'],[sell,'sell']]){button.type='button';button.onclick=()=>{const i=chosen();const next=crowd?.talk(run,'trade',locale,line.id,{good:i.good,direction,price:i[direction]});if(next)showDialogue(next);else{closeDialogue();update();go();}};tradeButtons.append(button);}
   select.onchange=quote;quote();dialoguePanel.append(summary,select,tradeButtons);
  }
  if(params.get('crowdQuests')==='1'){topics.push(['faction','Phe phái','Faction'],['territory','Quản lý khu vực','Territory'],['factionQuest','Nhiệm vụ phe phái','Faction errand']);topics.push(['quest','Việc cần làm','Errand']);if(params.get('crowdDecisions')==='1')topics.push(['events','Cảnh báo khu vực','District alerts'],['eventQuest','Việc khẩn cấp','Urgent errand'],['aidFood','Tiếp tế thực phẩm','Donate food'],['aidMedicine','Tiếp tế thuốc','Donate medicine']);if(line.quest?.status==='offered')topics.push([line.quest.type.startsWith('event-')?'eventAccept':line.quest.type.startsWith('faction-')?'factionAccept':'questAccept','Nhận việc','Accept']);if(line.quest?.status==='ready')topics.push(['questClaim','Báo cáo','Report']);}
  topics.push(['close','Đóng','Close']);
  for(const [topic,vi,en] of topics){const b=document.createElement('button');b.type='button';b.textContent=locale==='vi'?vi:en;b.onclick=()=>{if(topic==='close'){closeDialogue();update();go();return;}const next=crowd?.talk(run,topic,locale,line.id,topic==='eventAccept'?{expectedType:line.quest?.type}:null);if(next)showDialogue(next);else{closeDialogue();update();go();}};buttons.append(b);}
 }
 const go=()=>{stage.focus({preventScroll:true});};
 function saveCheckpoint(force=false){return checkpointWriter.flush(run.step?JSON.stringify(saveData(run)):null,force);}
 function flushSession(){
  saveCheckpoint(true);
  if(character){saveCharacter();if(quickSave!=='invalid')saveQuick();}
  crowd?.save();
 }
 function travelBeyondEntry(){
  if(!run.complete||!run.open||!canWrite()||!saveCheckpoint(true)||!entryTravelUnlocked(saveStorage))return false;
  flushSession();
  if(params.get('crowdPersist')==='1'&&crowd&&!crowd.save())return false;
  if(character&&characterSave!=='saved'&&characterSave!=='restored')return false;
  const url=new URL('./world-preview.html',location.href);url.searchParams.set('from','entry');url.searchParams.set('lang',locale==='vi'?'vi':'en');location.assign(url.href);return true;
 }
 const update=()=>{
  saveCheckpoint();
  const f=run.fight,npc=!f&&!run.lesson&&!run.choice&&!run.complete&&!run.open&&!near(run)?crowd?.nearby(run):null;
  if(dialogue&&(!npc||npc.id!==dialogue.id))closeDialogue();
  const wildlifeActive=wildlifeCombat(),state=[run.step,run.hp,run.open,run.complete,run.choice,run.notes,run.reward,JSON.stringify(run.lesson),f?.phase,f?.hp,near(run),npc?.id,dialogue?.topic,wildlifeActive,resourceAllowed('attack'),resourceAllowed('dodge'),resourceAllowed('guard')].join(':');
  if(signature===state)return;signature=state;
  hud.dataset.phase=f?.phase??'';
  el('cwCount').textContent=String(run.step+1).padStart(2,'0')+' / 09';
  el('cwTitle').textContent=run.complete?words.complete:title(run.step);
  el('cwStory').textContent=run.complete?'':story(run.step);
  el('cwHP').value=run.hp;el('cwHP').setAttribute('aria-label',words.hp);
  el('cwBoss').hidden=f?.kind!=='boss';el('cwBoss').value=f?.hp??0;el('cwBoss').setAttribute('aria-label',words.fight);
  el('cwHint').textContent=run.complete?'':run.open?words.closed:run.choice?words[run.choice]:f?words[f.phase==='open'&&f.kind==='wraith'?'survive':f.phase==='rest'?'ready':f.phase]:run.lesson?words[run.step===3?'train':'practice']:run.notes?words.retry:near(run)?(run.step===0?words.voc:words.use):words.walk;
  const use=el('cwUse'),canUse=(near(run)||!!npc)&&!f&&!run.lesson&&!run.choice&&!run.complete&&!run.open;
  if(!canUse&&document.activeElement===use)go();
  use.disabled=!canUse;use.hidden=!canUse;use.textContent='E  ·  '+(npc?(locale==='vi'?'Trò chuyện':'Talk'):localized[run.step+2]);
  el('cwHint').hidden=canUse;
  el('cwMute').textContent=localized[sound.enabled?0:1];el('cwMute').setAttribute('aria-pressed',String(!sound.enabled));
  el('cwStrike').hidden=!run.blade||!!run.choice||run.complete;
  el('cwStrike').disabled=!run.blade||!!run.choice||run.complete||!resourceAllowed('attack');
  el('cwDodge').disabled=!!run.choice||run.complete||!resourceAllowed('dodge');
  el('cwGuard').hidden=!(f||run.step===7&&run.lesson||wildlifeActive)||!!run.choice||run.complete;
  el('cwGuard').disabled=!!run.choice||run.complete||!resourceAllowed('guard');
  el('cwSkip').hidden=run.step!==7||!!run.choice;
  const options=el('cwOptions');const mode=run.complete?'done':run.choice??'';
  if(options.dataset.mode!==mode){
   options.dataset.mode=mode;options.replaceChildren();
   const choices=mode==='offer'?[['accept','accept'],['ignore','ignore']]:mode==='reward'?[['gold','gold'],['plan','plan'],['memory','memory']]:mode==='done'?[['travel','travel'],['replay','replay'],['leave','exit']]:[];
   for(const [id,label] of choices){const b=document.createElement('button');b.type='button';b.dataset.pick=id;b.textContent=id==='travel'?(locale==='vi'?'Qua Cổng Trắng · Làng 01':'Beyond the White Gate · Village 01'):words[label];b.disabled=id==='travel'&&!canWrite();b.onclick=()=>{if(id==='travel'){if(!travelBeyondEntry())el('cwHint').textContent=locale==='vi'?'Không thể xác nhận lưu tiến trình.':'Could not confirm saved progress.';return;}if(id==='replay'){run=makeRun();ailments?.clear();rollDirection=null;destruction?.reset();softBody?.reset();ragdoll?.reset();resetCombo(combo);hitStop.reset();impactCamera.reset();view=orient=0;zoom=CAMERA_HOME;snap=true;damageFeedback.reset();effects.reset();}else if(id==='leave'){exit();return;}else if(choose(run,id))sound.sfx('reward');update();if(!run.choice)go();};options.append(b);}
   if(choices.length)options.firstElementChild?.focus({preventScroll:true});
  }
  if(wall)wall.visible=!run.open;
  if(closedWarrior)closedWarrior.visible=!run.vocation;
  if(chestLid){chestLid.rotation.x=run.blade?-.85:0;chestLid.position.y=run.blade?1.8:1.46;}
  if(bossCore)bossCore.visible=run.step<4||run.fight?.phase==='open';
  glow.visible=run.open&&!run.complete;
  shade.visible=run.step===1;
  setBeat(run.step);
 };
 function key(e){
  if(!started||suspended||contextPaused||e.ctrlKey||e.metaKey||e.altKey||!stage.contains(document.activeElement))return;
  const k=e.key.toLowerCase();
  if(k==='escape'){e.preventDefault();if(mapOpen)setMap(false);else if(bagOpen)setBag(false);else exit();return;}
  if(k==='m'&&mapReview&&!e.repeat){e.preventDefault();setMap(!mapOpen);return;}
  if(k==='i'&&character&&!e.repeat){e.preventDefault();setBag(!bagOpen);return;}
  if(bagOpen||mapOpen)return;
  if(['SELECT','INPUT','TEXTAREA'].includes(e.target.tagName))return;
  if(!e.repeat&&character&&['1','2','3'].includes(k)){e.preventDefault();useQuick(quickbar.slots()[Number(k)-1]);return;}
  if(k==='r'&&!e.repeat){e.preventDefault();recoverHere();return;}
  if(k==='q'&&character&&!e.repeat){e.preventDefault();castSkill();update();return;}
  if(keys[k]){if(!run.choice){e.preventDefault();if(!e.repeat)held.add(k);}return;}
  if(!e.repeat&&['e','j','k',' '].includes(k)&&!(e.target.tagName==='BUTTON'&&k===' ')){
   e.preventDefault();if(k==='e')doUse();else doAction(k==='j'?'attack':k==='k'?'guard':'dodge');update();
  }
 }
 function doUse(){if(bagOpen||mapOpen)return;sound.unlock();const wasOpen=run.open;if(interact(run)){closeDialogue();sound.sfx(run.open&&!wasOpen?'gate':'interact');return;}if(collectLoot())return;if(!near(run)&&!run.fight&&!run.lesson&&!run.choice&&!run.complete&&!run.open){if(dialogue){closeDialogue();return;}const line=crowd?.talk(run,'greet',locale);if(line){showDialogue(line);sound.sfx('interact');}}}
 function currentMovement(){
  if(bagOpen||mapOpen)return {x:0,z:0};
  const directions=new Set([...held].map(k=>keys[k]).concat([...touch.values()]));
  const dx=Number(directions.has('right'))-Number(directions.has('left')),dz=Number(directions.has('up'))-Number(directions.has('down'));
  return cameraVector(dx,dz,view);
 }
 function doAction(kind){if(bagOpen||mapOpen)return;sound.unlock();const active=wildlifeCombat(),dodge=run.dodge,attack=run.attack,guard=run.guard;if(active&&!resources.canSpend(kind))return;if(comboReview)comboInput(run,combo,kind);else action(run,kind);if(kind==='guard'&&run.guard>guard)chargeResource('guard',active);if(kind==='dodge'&&run.dodge>dodge){chargeResource('dodge',active);rollDirection=dodgeDirection(currentMovement());velocity={x:0,z:0};if(Math.hypot(rollDirection.x,rollDirection.z)>.001)orient=headingFor(rollDirection.x,rollDirection.z);hitStop.reset();impactCamera.reset();sound.sfx('dodge');}if(kind==='attack'&&run.attack>attack){chargeResource('attack',active);if(!run.fight&&!run.lesson&&!run.choice&&!run.complete&&!run.open&&(crowd?.escortStrike(run,orient)||wildlife?.strike(run,orient,wildlifeEligible())))sound.sfx('interact');qaAttackStarts++;qaBladeSamples=[];qaStrikeSampling={frames:0,samples:0,maxPerFrame:0};sound.sfx(strikeCue());}}
 function recoverHere(){closeDialogue();crowd?.escortCancel();wildlife?.retreat();ailments?.clear();if(qa)qaRecoveries++;destruction?.reset();softBody?.reset();ragdoll?.reset();recover(run);view=orient=0;zoom=CAMERA_HOME;snap=true;damageFeedback.reset();effects.reset();clear();update();go();}
 const up=e=>held.delete(e.key.toLowerCase()),clear=()=>{held.clear();touch.clear();drag=null;rollDirection=null;gait={moving:false,speed:0};velocity={x:0,z:0};resetCombo(combo);hitStop.reset();impactCamera.reset();weaponTrail?.reset();weaponContact?.reset();};
 function pauseContext(){
  if(suspended||contextPaused)return false;
  contextPaused=true;cancelAnimationFrame(frameId);frameId=0;last=null;
  held.clear();touch.clear();drag=null;velocity={x:0,z:0};sound.setWeather(0);
  if(started)flushSession();hud.inert=true;return true;
 }
 function resumeContext(){
  if(suspended||!contextPaused)return false;
  contextPaused=false;last=null;hud.inert=false;
  if(started){signature='';update();go();frameId=requestAnimationFrame(frame);}
  return true;
 }
 function start(){
  if(started||suspended||contextPaused)return;started=true;hud.hidden=false;
  window.addEventListener('keydown',sound.unlock,{passive:true});stage.addEventListener('pointerdown',sound.unlock,{passive:true});
  addEventListener('keydown',key);addEventListener('keyup',up);addEventListener('blur',clear);
  document.addEventListener('visibilitychange',()=>{last=null;if(document.hidden&&!suspended){clear();sound.setWeather(0);flushSession();}});
  addEventListener('pagehide',()=>{if(!suspended)flushSession();});
  stage.addEventListener('focusout',e=>{if(!stage.contains(e.relatedTarget))clear();});
  for(const b of document.querySelectorAll('[data-cw-dir]')){
   b.onpointerdown=e=>{if(bagOpen||mapOpen||e.button!==0||run.choice||run.complete||run.hp<=0)return;e.preventDefault();go();b.setPointerCapture(e.pointerId);touch.set(e.pointerId,b.dataset.cwDir);};
   for(const name of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(name,e=>touch.delete(e.pointerId));
  }
  stage.addEventListener('pointerdown',e=>{if(e.target.tagName==='CANVAS'&&e.button===0&&!drag){e.preventDefault();go();stage.setPointerCapture(e.pointerId);drag={id:e.pointerId,x:e.clientX,y:e.clientY};}});
  stage.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId){view=Math.max(-.55,Math.min(.55,view-(e.clientX-drag.x)*.006));zoom=cameraZoom(zoom,(e.clientY-drag.y)*.012);drag.x=e.clientX;drag.y=e.clientY;}});
  stage.addEventListener('wheel',e=>{if(e.target.tagName!=='CANVAS'||e.ctrlKey||e.metaKey)return;e.preventDefault();zoom=cameraZoom(zoom,e.deltaY*(e.deltaMode===1?.12:e.deltaMode===2?1.2:.003));},{passive:false});
  for(const name of ['pointerup','pointercancel','pointerleave','lostpointercapture'])stage.addEventListener(name,e=>{if(drag?.id===e.pointerId)drag=null;});
  for(const [id,text,fn] of [['cwUse','use',doUse],['cwStrike','attack',()=>doAction('attack')],['cwDodge','dodge',()=>doAction('dodge')],['cwGuard','guard',()=>doAction('guard')],['cwSkip','skip',()=>choose(run,'skip')],['cwExit','exit',exit]]){
   const b=el(id);b.textContent=words[text];b.onclick=()=>{fn();update();if(!run.choice&&!run.complete)go();};
  }
  el('cwMove').textContent=words.movement;
  el('cwMute').onclick=()=>{sound.toggle();signature='';update();go();};
  const reset=el('cwRecover');reset.textContent=recoverText[locale==='zh-CN'?'zh':locale]??recoverText.en;reset.onclick=recoverHere;
  go();update();frameId=requestAnimationFrame(frame);
 }
 function frame(time){
  if(suspended||contextPaused)return;
  frameId=requestAnimationFrame(frame);
  if(document.hidden){last=null;return;}
  const firstFrame=last===null;
  const frameMs=firstFrame?0:Math.max(0,time-last),realDt=Math.min(frameMs/1000,.1);last=time;
  physicsBudget?.beginFrame(realDt);if(realDt>0)averageFrameMs=averageFrameMs*.85+realDt*1000*.15;
  const dt=hitStop.advance(realDt);
  const input=currentMovement(),oldX=run.x,oldZ=run.z;
  if(snap){velocity={x:0,z:0};gait={moving:false,speed:0};weaponTrail?.reset();weaponContact?.reset();avatar.resetCloth?.();}
  const blocked=Boolean(run.choice||run.complete||run.hp<=0);
  const rolling=run.dodge>0;
  velocity=rolling||blocked?{x:0,z:0}:motionReview?locomotionVelocity(velocity,input,dt,false):input;
  const previousImpact=run.impact;
  if(rolling){if(!blocked)moveDodge(run,rollDirection,dt);}
  else move(run,velocity.x,velocity.z,dt);
  tick(run,dt);if(run.dodge<=0)rollDirection=null;
  skillRuntime?.step(realDt);resources?.step(realDt,wildlifeCombat());
  if(wildlife){const eligible=wildlifeEligible(),periodic=ailments.step(dt,eligible);const hit=wildlife.step(run,dt,eligible);if(applyEntryWildlifeImpact(run,hit,character.stats().defense)){if(run.impact.lethal){wildlife.retreat();ailments.clear();}else if(hit.status)ailments.inflict(hit.status,character.stats().learned.includes('iron-stance')?.25:0);}else if(applyEntryWildlifeImpact(run,periodic,0)&&run.impact.lethal){wildlife.retreat();ailments.clear();}}
  update();
  const impact=run.impact!==previousImpact?run.impact:null;
  if(impact?.lethal){rollDirection=null;hitStop.reset();impactCamera.reset();destruction?.reset();softBody?.reset();if(ragdoll)ragdoll.spawn(avatar.ragdollPose(RAGDOLL_JOINTS),[-Math.sin(orient)*2.2,.5,-Math.cos(orient)*2.2]);velocity={x:0,z:0};snap=true;walkDistance=0;resetCombo(combo);avatar.resetCloth?.();}
  else if(comboReview&&(resourceAllowed('attack')?comboTick(run,combo,dt):(combo.queued=0,comboTick(run,combo,dt)))){chargeResource('attack',wildlifeCombat());if(!run.fight&&!run.lesson&&!run.choice&&!run.complete&&!run.open&&(crowd?.escortStrike(run,orient)||wildlife?.strike(run,orient,wildlifeEligible())))sound.sfx('interact');qaAttackStarts++;qaBladeSamples=[];qaStrikeSampling={frames:0,samples:0,maxPerFrame:0};sound.sfx(strikeCue());update();}
  const traveledX=impact?.lethal?0:run.x-oldX,traveledZ=impact?.lethal?0:run.z-oldZ,dist=Math.hypot(traveledX,traveledZ);
  if(motionReview&&dt>0){
   // Eliminate accumulated velocity on a blocked axis; do not coast through gates.
   if(Math.abs(traveledX)<.0001)velocity.x=0;
   if(Math.abs(traveledZ)<.0001)velocity.z=0;
   if(run.choice||run.complete)velocity={x:0,z:0};
  }
  physicsBudget?.setBoost('fluid',Math.hypot(run.x-9.6,run.z-111)<8?1:-2);
  worldArt?.stepWater(dt,run.x,run.z,dist,adaptivePhysics?averageFrameMs:null);
  worldArt?.stepVerge?.(dt);
  crowd?.step(dt,{x:run.x,z:run.z},{...crowdEnvironment,clockDt:realDt,escortEligible:!run.fight&&!run.lesson&&!run.choice&&!run.complete&&!run.open&&run.hp>0&&run.blade});
  if(!crowd)localMinute=entryClock(localMinute,realDt);
  if(character){const s=character.stats(),vi=locale==='vi',limit=route[run.step]?.limit??0;const drops=run.blade?s.drops.filter(d=>d.z<=limit):[];
   for(let i=0;i<lootMeshes.length;i++){const mesh=lootMeshes[i],d=drops[i];mesh.visible=!!d;if(d){mesh.position.set(d.x,missionTerrainHeight(d.x,d.z)+.4+.08*Math.sin(time*.003),d.z);mesh.rotation.y=time*.0015;}}
   characterText.textContent=(vi?'Cấp ':'Lv ')+s.level+' · XP '+s.xp+'/'+s.nextXP+' · '+(vi?'Công ':'ATK ')+s.attack+' · DEF '+s.defense+' · '+(vi?'Nanh/Da/Lõi ':'Fang/Hide/Core ')+[s.inventory.fang,s.inventory.hide,s.inventory['beast-core']].join('/');
   lootButton.hidden=!character.nearby(run)||!!run.fight||!!run.lesson||!!run.choice||run.complete||run.open;
   const energy=resources.stats();resourceMeters.mana.value=energy.mana;resourceMeters.stamina.value=energy.stamina;
   resourceText.textContent='MP '+Math.floor(energy.mana)+'/100 · '+(vi?'Thể lực ':'STA ')+Math.floor(energy.stamina)+'/100'+(energy.exhausted>0?(vi?' · Kiệt sức ':' · Exhausted ')+energy.exhausted.toFixed(1)+'s':energy.focus>0?(vi?' · Tập trung ':' · Focus ')+energy.focus.toFixed(1)+'s':'');
   const conditions=ailments.stats().effects;resourceText.textContent+=Object.entries(conditions).map(([id,seconds])=>' · '+(vi?(id==='poison'?'Độc':'Chảy máu'):id)+' '+seconds.toFixed(1)+'s').join('');
   refreshGear(s);refreshSkills(s);refreshConsumables();refreshBag(s);
   if(avatar.setGear?.(run.blade?s.equipped:null))weaponTrail?.reset();
  }
  if(wildlife){const state=wildlife.stats(run);wildlifeReview.step(state.creatures.filter(e=>e.phase!=='dead'),time/1000);const threat=state.creatures.filter(e=>['chase','warn','recover'].includes(e.phase)).sort((a,b)=>Math.hypot(a.x-run.x,a.z-run.z)-Math.hypot(b.x-run.x,b.z-run.z))[0];wildlifePanel.hidden=!threat;wildlifePanel.textContent=threat?(locale==='vi'?'Quái hoang dã':'Wild beast')+' · HP '+threat.hp+'/'+threat.maxHP+(threat.phase==='warn'?(locale==='vi'?' · Né hoặc đỡ!':' · Dodge or guard!'):''):'';}
  const escortState=crowd?.escortStats(),escortAllowed=!run.fight&&!run.lesson&&!run.choice&&!run.complete&&!run.open&&run.hp>0&&run.blade,escortOffer=escortAllowed?crowd?.escortOffer(run):null;
  escortPanel.hidden=!escortState?.active&&!escortOffer&&!escortState?.lastResult;
  escortButton.hidden=!escortState?.active&&!escortOffer;
  escortButton.disabled=!escortAllowed&&!escortState?.active;
  escortButton.textContent=escortState?.active?(locale==='vi'?'Hủy hộ tống':'Cancel escort'):(locale==='vi'?'Hộ tống':'Escort');
  const escortLabels=locale==='vi'?{complete:'Hộ tống thành công',missed:'Hộ tống chưa đạt',lost:'Mất dấu đoàn xe','cargo-unprotected':'Không bảo vệ được đoàn xe',cancelled:'Đã hủy hộ tống'}:{complete:'Escort complete',missed:'Escort incomplete',lost:'Caravan lost','cargo-unprotected':'Caravan unprotected',cancelled:'Escort cancelled'};
  escortText.textContent=escortState?.active?(locale==='vi'?'Đi cùng đoàn xe: ':'Follow caravan: ')+Math.min(100,Math.floor(100*escortState.active.followed/escortState.active.required))+'% | '+(locale==='vi'?'Bảo vệ: ':'Integrity: ')+escortState.integrity+'% '+(escortState.enemies.length?(locale==='vi'?'| Quái: ':'| Enemies: ')+escortState.enemies.length+' · HP '+escortState.enemies.map(e=>e.hp).join('/')+' '+(escortState.enemies.some(e=>e.phase==='warn')?(locale==='vi'?'Sắp tấn công! ':'Attack incoming! '):''):''):escortOffer?(locale==='vi'?'Đoàn xe cần hộ tống ':'Caravan escort available '):(escortLabels[escortState?.lastResult]??'')+(escortState?.lastResult==='complete'?' | +'+escortState.reward+(locale==='vi'?' xu':' coins'):'');
  if(mapReview){const allowed=mapAllowed();if(mapOpen&&!allowed)setMap(false);mapReview.setAllowed(allowed);mapReview.step(realDt,()=>entryMapMarkers(run,{...crowd?.mapState(),habitats:!!wildlife,loot:character?.stats().drops??[]}),run,orient);}
  const quest=crowd?.stats().quests?.active,key=quest?quest.id+':'+quest.status:'';
  if(key!==questSignature){questSignature=key;questTracker.hidden=!quest;questTracker.textContent=quest?entryQuestLine(quest,locale):'';}
  const moving=dist>.001;
  const speed=dt>0?Math.min(6,dist/dt):0;
  gait=gaitPresentation(gait,speed,dt,blocked||rolling||Boolean(impact?.lethal)||run.complete||Boolean(run.choice));
  const desired=moving&&!rolling?headingFor(traveledX,traveledZ):orient;
  orient=turnHeading(orient,desired,dt);
  const p=route[run.step],phase=run.fight?.phase;
  floor.visible=!run.open&&!run.fight&&!run.choice;
  floor.position.set(p.x,.26,p.z);beam.visible=floor.visible;beam.position.set(p.x,1.9,p.z);
  beam.material.opacity=.21+.1*Math.sin(time*.003);
  const phaseRemaining=combatPhaseRemaining(run.fight);
  phaseMeter.hidden=phaseRemaining===null;
  if(phaseRemaining!==null){
   phaseMeter.value=phaseRemaining;
   const label=phaseLabels[phase==='warn'?0:1];
   if(phaseMeter.getAttribute('aria-label')!==label)phaseMeter.setAttribute('aria-label',label);
  }
  const dangerX=run.fight?.kind==='wraith'?0:run.x,dangerZ=run.fight?.kind==='wraith'?33.5:run.z;
  danger.visible=phase==='warn';
  danger.position.set(dangerX,missionTerrainHeight(dangerX,dangerZ)+.04,dangerZ);
  danger.material.opacity=phaseRemaining===null?.24:.16+.30*(1-phaseRemaining);
  shade.rotation.y=Math.sin(time*.002)*.4;shade.position.y=1.6+.2*Math.sin(time*.004);
  const terrainHeight=missionTerrainHeight;
  const walkHeight=terrainHeight;
  const ground=walkHeight(run.x,run.z);
  avatar.root.position.set(run.x,ground,run.z);avatar.root.rotation.y=orient;
  avatar.bodyReview?.setBudget?.(camera.position.distanceTo(avatar.root.position),averageFrameMs);
  avatar.step(time/1000,dt,moving,run,walkHeight,gait.speed,comboReview?combo.index:0,qaAttackStarts,gait.moving);
  if(impact?.lethal){weaponTrail?.reset();weaponContact?.reset();}
  const swordActive=run.blade&&run.attack>0&&run.dodge<=0&&!run.complete&&!run.choice;
  const blade=(weaponTrail||weaponContact)?avatar.weaponTrailPoints():null;
  if(qa&&swordActive&&blade&&qaBladeSamples.length<40)qaBladeSamples.push({attack:run.attack,base:blade.base,tip:blade.tip});
  weaponTrail?.step(time/1000,blade,swordActive,combatFX&&comboReview?combo.index:0,avatar.gearStats?.().trail??null);
  if(weaponContact){
   const samples=swordActive?avatar.strikeSamples?.()??[]:[];
   if(qa&&samples.length){qaStrikeSampling.frames++;qaStrikeSampling.samples+=samples.length;qaStrikeSampling.maxPerFrame=Math.max(qaStrikeSampling.maxPerFrame,samples.length);}
   const hits=samples.length?samples.flatMap(s=>weaponContact.step(s.points,s.attack,walkHeight,qaAttackStarts)):weaponContact.step(blade,swordActive?run.attack:0,walkHeight,qaAttackStarts);
   const broken=destruction?.hit(hits)??[];softBody?.hit(hits);
   if(broken.length)hitStop.trigger('break');else if(hits.some(h=>h.kind==='prop'))hitStop.trigger('prop');
   if(materialReview&&(broken.length||hits.length)){
    const h=broken[0]??hits[0],kind=broken.length?h.kind:contactMaterial(h.kind==='terrain'?'terrain':contactEntries.find(e=>e.id===h.id)?.o.name??'');
    if(h.kind!=='terrain')impactCamera.trigger(broken.length?'break':kind);
    const profile=materialProfile(kind);effects.burst(...h.point,profile.color,walkHeight(h.point[0],h.point[2]));sound.sfx(profile.sound);
   }else if(broken.length)effects.burst(...broken[0].point,0xe8bc82,walkHeight(broken[0].point[0],broken[0].point[2]));
   else if(hits.length){const h=hits[0];effects.burst(...h.point,h.kind==='terrain'?0xd2bb93:0xffd890,walkHeight(h.point[0],h.point[2]));}
  }
  walkDistance+=dist;
  if(walkDistance>.96){if(moving)sound.sfx('foot');walkDistance=0;}
  const boss=run.fight?.hp;
  if(phase==='warn'&&prior.phase!=='warn')sound.sfx('warn');
  if(impact){damageFeedback.trigger(impact);sound.sfx(impact.guarded?'guardImpact':'damage');const hx=impact.lethal?oldX:run.x,hz=impact.lethal?oldZ:run.z,hg=walkHeight(hx,hz);effects.burst(hx,hg+.8,hz,impact.guarded?0xffd18a:0xf27558,hg);}
  if(bossDamageConfirmed(prior.boss,boss,prior.step,run.step)){
   hitStop.trigger('boss');impactCamera.trigger('boss');sound.sfx('core');effects.burst(0,2.1,84.6,0x81ffe3,walkHeight(0,84.6));
  }
  if(run.open&&!prior.open)effects.burst(0,2.5,145,0xffe6af,walkHeight(0,145));
  prior={step:run.step,hp:run.hp,phase,boss:boss??null,open:run.open};
  effects.step(dt);ragdoll?.step(dt,terrainHeight);destruction?.step(dt,terrainHeight,[run.x,ground,run.z]);softBody?.step(dt,[run.x,run.z],adaptivePhysics?averageFrameMs:null);
  const skinRagdollStats=skinRagdoll?avatar.applyRagdoll(RAGDOLL_JOINTS,ragdoll?.pose()):null;
  shadowDisc.position.set(run.x,ground+.004,run.z);
  // Keep the follow camera on the same side of the active threshold as the player.
  const {back,height,gateMinZ}=followCameraFrame(run.z,view,zoom);
  target.set(run.x-Math.sin(view)*back,ground+height,run.z-Math.cos(view)*back);
  if(snap||firstFrame)cameraBase.copy(target);else cameraBase.lerp(target,1-Math.exp(-dt*16));snap=false;
  const shake=impactCamera.advance(realDt);
  camera.position.copy(cameraBase);camera.position.x+=Math.cos(view)*shake[0];camera.position.z-=Math.sin(view)*shake[0];camera.position.y+=shake[1];
  if(gateMinZ!==null){cameraBase.z=Math.max(gateMinZ,cameraBase.z);camera.position.z=Math.max(gateMinZ,camera.position.z);}
  look.set(run.x+Math.sin(view)*2,ground+1.37,run.z+Math.cos(view)*2);camera.lookAt(look);signs.update(camera,run);
  cutTarget.set(run.x,ground+.94,run.z);
  cutDirection.subVectors(cutTarget,camera.position);
  const cutRange=cutDirection.length();
  cameraRay.set(camera.position,cutDirection.normalize());
  let concealed=0;
  for(const p of cutProps){
   if(destruction){const entry=contactEntries.find(e=>e.o===p.o);if(entry&&!destruction.alive(entry.id)){p.o.visible=false;continue;}}
   const hit=cameraRay.intersectBox(p.bounds,cutHit);
   p.o.visible=!(p.bounds.containsPoint(camera.position)||hit&&hit.distanceTo(camera.position)<cutRange-.2);
   if(!p.o.visible)concealed++;
  }
  const hitVisual=damageFeedback.advance(realDt);
  hud.style.setProperty('--damage',String(hitVisual.damage));hud.style.setProperty('--guard-impact',String(hitVisual.guard));
  if(qa){
   camera.updateMatrixWorld(true);
   const center=avatar.root.position.clone().add(new THREE.Vector3(0,.92,0)).project(camera);
   window.__cwQA={checkpoint:{...checkpointWriter.stats(),source:loadedCheckpoint.source},saveSources:{character:characterSource,quickbar:quickSource},map:mapReview?.stats()??null,inventory:character?{...entryInventoryView(character.stats(),crowd?.playerState(),bagFilter,quickbar.slots()),open:bagOpen,filter:bagFilter,quickSave}:null,ailments:ailments?.stats()??null,combatResources:resources?.stats()??null,skillRuntime:skillRuntime?.stats()??null,gearLook:character?avatar.gearStats?.()??null:null,character:character?{...character.stats(),save:characterSave}:null,wildlife:wildlife?.stats(run)??null,crowd:crowd?.stats()??null,recoveries:qaRecoveries,ground:ground,baseTerrain:missionBaseTerrainHeight(run.x,run.z),combatProfile:params.get('combatProfile')==='1',impactCamera:impactCamera.stats(),damageFeedback:damageFeedback.stats(),effects:effects.stats(),verge:worldArt?.vergeStats?.()??null,phaseRemaining,hitVisual,roll:{active:run.dodge>0,remaining:run.dodge,direction:rollDirection},hitStop:hitStop.stats(),attack:run.attack,attackStarts:qaAttackStarts,blade,weaponCalibration:avatar.weaponCalibration,materialReview:avatar.materialReviewStats,headMesh:avatar.headMeshStats,jointCorrection:avatar.jointCorrection?.stats??null,strikeSampleCount:avatar.strikeSamples?.().length??0,strikeSampling:{...qaStrikeSampling},bladeSamples:qaBladeSamples,destructionTargets:qaTargets,adaptivePhysics,averageFrameMs,sharedGPU:gameplayGPUStats(),water:worldArt?.waterStats()??null,gpuPhysics:gpuReport,gpuBroadphase,gpuNarrowphase,gpuSolver,gpuAngular,gpuPipeline,gpuCCD,gpuSpatial,gpuCloth,gpuRagdoll,gpuSoftBody,gpuDestruction,x:run.x,z:run.z,step:run.step,phase,locomotion:motionReview?{speed,velocity:{...velocity}}:null,gait:{...gait},avatar:avatar.skinned,mounts:avatar.mounts,footIK:avatar.footIK?.stats??null,handIK:avatar.handIK?.stats??null,combatReview:avatar.combatReview?.stats??null,fullBodyCombat:avatar.fullBodyCombat?.stats??null,combo:comboReview?{...combo}:null,weaponTrail:weaponTrail?.stats()??null,weaponContact:weaponContact?.stats()??null,destruction:destruction?.stats()??null,softBody:softBody?.stats()??null,cloth:avatar.clothReview?.stats()??null,ragdoll:ragdoll?.stats()??null,skinRagdoll:skinRagdollStats,bodyReview:avatar.bodyReview?{...avatar.bodyReview.stats,hands:avatar.bodyReview.hands}:null,weapon:avatar.weapon.visible,concealed,cameraZoom:zoom,cameraYaw:view,cameraPosition:camera.position.toArray(),facing:orient,sourceYaw:avatar.root.children[0].rotation.y,sound:sound.stats(),signs:signs.count,screen:[center.x,center.y],right:new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,0).toArray()};
  }
  hud.style.setProperty('--hit',run.attack>.14?'.3':'0');
  const environment=render(camera,{x:run.x,z:run.z,ground,terrain:walkHeight,dt:realDt,frameMs,minute:crowd?.minute()??localMinute});
  crowdEnvironment=environment;
  sound.setWeather(environment?.rain??0);
  if(environment?.thunder)sound.sfx('thunder');
 }
 return {start,pauseContext,resumeContext,flushSession,shaderCamera:camera,resize(w,h){camera.aspect=w/h;camera.updateProjectionMatrix();},stop(){if(suspended)return;if(started)flushSession();suspended=true;closeDialogue();dialoguePanel.remove();questTracker.remove();escortPanel.remove();wildlifePanel.remove();characterPanel.remove();bag.remove();mapReview?.dispose();for(const mesh of lootMeshes)scene.remove(mesh);lootGeometry?.dispose();lootMaterial?.dispose();wildlifeReview?.dispose();phaseMeter.remove();gpuAbort.abort();suspended=true;cancelAnimationFrame(frameId);clear();weaponTrail?.dispose();effects.dispose();sound.dispose();ragdoll?.dispose();destruction?.dispose();softBody?.dispose();avatar.restoreRagdoll?.();avatar.disposeGear?.();avatar.disposeCloth?.();avatar.bodyReview?.dispose?.();crowd?.dispose();worldArt?.disposeWater?.();worldArt?.disposeVerge?.();worldArt?.disposeWeather?.();}};
}
