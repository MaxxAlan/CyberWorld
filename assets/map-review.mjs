import {entryMapProjection,entryMapGuide} from './rules.mjs';
import {WORLD_REGIONS,WORLD_MAPS,worldMap,worldMapNeighbors,worldMapRoute,worldMapStats} from './world-map.mjs';
import {generateWorldLayout,worldLayoutSummary} from './world-generation.mjs';
const districtNames={awakening:['Khởi nguyên','Awakening'],training:['Luyện võ','Training'],ravine:['Khe núi','Ravine'],instructor:['Giáo quan','Instructor'],garden:['Vườn sương','Mist garden'],gate:['Cổng Trắng','White Gate']};
const colors={waypoint:'#f4d394',district:'#a9b6a2',checkpoint:'#8dafa3',objective:'#ffd37c',npc:'#a5b9b0',merchant:'#e8b16c',caravan:'#e4a765',habitat:'#d97979',quest:'#a9e28b',loot:'#b8a0f0',player:'#e8f7ff'};
export function createEntryMapReview(hud,locale){
 const vi=locale==='vi',wrap=document.createElement('section');wrap.className='cwMiniMap';
 const mini=document.createElement('canvas');mini.width=176;mini.height=176;mini.setAttribute('aria-label',vi?'Bản đồ nhỏ khu vực':'Local minimap');mini.setAttribute('role','img');
 const toggle=document.createElement('button');toggle.type='button';toggle.textContent=vi?'M · Bản đồ':'M · Map';toggle.setAttribute('aria-expanded','false');const guideText=document.createElement('span');guideText.className='cwMapGuide';guideText.hidden=true;wrap.append(mini,toggle,guideText);hud.append(wrap);
 const panel=document.createElement('aside');panel.className='cwWorldMap';panel.hidden=true;panel.setAttribute('role','region');panel.setAttribute('aria-label',vi?'Bản đồ khu vực':'Area map');hud.append(panel);
 const head=document.createElement('header'),title=document.createElement('strong'),close=document.createElement('button');title.textContent=vi?'Hành trình Cổng Trắng':'White Gate route';close.type='button';close.textContent=vi?'Đóng · M':'Close · M';head.append(title,close);panel.append(head);
 const tabs=document.createElement('nav'),localTab=document.createElement('button'),worldTab=document.createElement('button');localTab.type=worldTab.type='button';localTab.textContent=vi?'Khu vực':'Area';worldTab.textContent=vi?'Thế giới':'World';tabs.className='cwMapTabs';tabs.append(localTab,worldTab);panel.append(tabs);
 const full=document.createElement('canvas');full.width=360;full.height=520;full.setAttribute('role','img');full.setAttribute('aria-label',vi?'Sơ đồ tuyến đường đã mở':'Unlocked route schematic');panel.append(full);
 const legend=document.createElement('div');legend.className='cwMapLegend';
 for(const [kind,label] of Object.entries(vi?{player:'Người chơi',objective:'Mục tiêu chính',quest:'Nhiệm vụ NPC',merchant:'Thương nhân / xe',habitat:'Lãnh địa quái',loot:'Vật phẩm'}:{player:'Player',objective:'Story objective',quest:'NPC quest',merchant:'Merchant / caravan',habitat:'Monster habitat',loot:'Loot'})){
  const row=document.createElement('span'),dot=document.createElement('i');dot.style.background=colors[kind];row.append(dot,document.createTextNode(label));legend.append(row);
 }panel.append(legend);
 const controls=document.createElement('div');controls.className='cwMapControls';
 const label=document.createElement('label'),select=document.createElement('select');label.textContent=vi?'Theo dõi điểm đến':'Track destination';label.append(select);controls.append(label);
 const reset=document.createElement('button');reset.type='button';reset.textContent=vi?'Mục tiêu chính':'Story objective';controls.append(reset);panel.append(controls);
 const atlas=document.createElement('section');atlas.className='cwWorldRegistry';atlas.hidden=true;panel.append(atlas);
 const worldSummary=document.createElement('p'),regionSelect=document.createElement('select'),mapSelect=document.createElement('select'),detail=document.createElement('div');regionSelect.setAttribute('aria-label',vi?'Vùng quy hoạch':'Planned region');mapSelect.setAttribute('aria-label',vi?'Bản đồ quy hoạch':'Planned map');atlas.append(worldSummary,regionSelect,mapSelect,detail);
 const stats=worldMapStats();worldSummary.textContent=vi?'6 vùng · 30 làng · 30 hang động · 1 khu vực chơi được.':'6 regions · 30 villages · 30 caves · 1 playable area.';
 const mapName=node=>node.kind==='entry'?(vi?'Entry Mission – Cổng Trắng':'Entry Mission – White Gate'):(node.kind==='village'?(vi?'Làng ':'Village '):(vi?'Hang động ':'Cave '))+node.id.slice(-2);
 for(const region of [{id:'entry',index:0},...WORLD_REGIONS]){const o=document.createElement('option');o.value=region.id;o.textContent=region.index?(vi?'Vùng quy hoạch ':'Planned region ')+region.index:mapName(WORLD_MAPS[0]);regionSelect.append(o);}
 function showDetail(){
  const node=worldMap(mapSelect.value);if(!node)return;
  const layout=generateWorldLayout(node.id),summary=worldLayoutSummary(layout);
  const status=document.createElement('strong');status.textContent=mapName(node)+' · '+(node.status==='playable'?(vi?'Có thể chơi':'Playable'):(vi?'Chưa xây dựng':'Not built'));
  const adjacent=document.createElement('p');adjacent.textContent=(vi?'Kết nối quy hoạch: ':'Planned connections: ')+worldMapNeighbors(node.id).map(l=>mapName(worldMap(l.to))).join(' · ');
  const path=document.createElement('p'),route=worldMapRoute('entry',node.id,{planning:true});
  path.textContent=(vi?'Tuyến dự kiến: ':'Planned route: ')+(route?.map(id=>mapName(worldMap(id))).join(' → ')??'—');
  const note=document.createElement('p');note.textContent=vi?'Chỉ xem quy hoạch; cổng chưa được mở.':'Planning preview only; portals are not open.';
  detail.replaceChildren(status,adjacent,path,note);
  if(layout){
   const preview=document.createElement('canvas');preview.className='cwLayoutPreview';preview.width=340;preview.height=260;preview.setAttribute('role','img');preview.setAttribute('aria-label',vi?'Sơ đồ bố cục sinh tự động':'Generated layout schematic');
   const info=document.createElement('p');info.textContent='Seed '+summary.seed+' · '+summary.biome+' · '+(layout.kind==='village'?(vi?'24 lô công trình':'24 building plots'):(vi?'5 buồng hang · 4 đường hầm':'5 chambers · 4 tunnels'));
   const view3d=document.createElement('a');view3d.className='cwLayout3D';view3d.href='./world-preview.html?map='+encodeURIComponent(layout.id)+'&lang='+(vi?'vi':'en');view3d.target='_blank';view3d.rel='noopener';view3d.textContent=vi?'Xem cảnh 3D (thử nghiệm)':'Open 3D layout preview';detail.append(info,preview,view3d);drawGenerated(preview,layout);
  }
 }
 function drawGenerated(canvas,layout){
  const ctx=canvas.getContext('2d');if(!ctx)return;
  const w=canvas.width,h=canvas.height,project=(x,z)=>entryMapProjection({x,z},layout.bounds,w,h,12);
  ctx.fillStyle='#102522';ctx.fillRect(0,0,w,h);
  if(layout.kind==='village'){
   const {grid,spacing,heights}=layout.terrain;
   for(let iz=0;iz<grid-1;iz++)for(let ix=0;ix<grid-1;ix++){
    const a=project(layout.bounds.minX+ix*spacing,layout.bounds.minZ+iz*spacing),v=heights[iz*grid+ix],shade=Math.round(47+v*7);
    ctx.fillStyle='rgb('+Math.max(12,shade-17)+','+Math.max(30,shade+16)+','+Math.max(20,shade-3)+')';ctx.fillRect(a.x,a.y-a.scale*spacing,a.scale*spacing+1,a.scale*spacing+1);
   }
  }
  const line=(road,color)=>{ctx.strokeStyle=color;ctx.lineWidth=project(0,0).scale*road.width;ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();road.points.forEach(([x,z],i)=>{const p=project(x,z);if(i)ctx.lineTo(p.x,p.y);else ctx.moveTo(p.x,p.y);});ctx.stroke();};
  for(const road of layout.roads??[])line(road,'#8b8166');
  for(const tunnel of layout.tunnels??[])line(tunnel,'#706a62');
  for(const room of layout.rooms??[]){const p=project(room.x,room.z);ctx.fillStyle=room.kind==='sanctum'?'#9c7761':'#82786a';ctx.beginPath();ctx.arc(p.x,p.y,room.radius*p.scale,0,Math.PI*2);ctx.fill();}
  for(const plot of layout.plots??[]){const p=project(plot.x,plot.z);ctx.fillStyle=plot.kind==='house'?'#b6a083':'#c8b279';ctx.fillRect(p.x-plot.width*p.scale/2,p.y-plot.depth*p.scale/2,plot.width*p.scale,plot.depth*p.scale);}
  for(const portal of layout.portals){const p=project(portal.x,portal.z);ctx.strokeStyle='#e4c57d';ctx.lineWidth=2;ctx.strokeRect(p.x-4,p.y-4,8,8);}
  const p=project(layout.spawn.x,layout.spawn.z);ctx.fillStyle='#bce9c0';ctx.beginPath();ctx.arc(p.x,p.y,4,0,Math.PI*2);ctx.fill();
 }
 function showRegion(){mapSelect.replaceChildren();for(const node of WORLD_MAPS.filter(n=>regionSelect.value==='entry'?n.id==='entry':n.region===regionSelect.value)){const o=document.createElement('option');o.value=node.id;o.textContent=mapName(node);mapSelect.append(o);}showDetail();}
 regionSelect.onchange=showRegion;mapSelect.onchange=showDetail;showRegion();
 let worldMode=false;
 function showTab(world){worldMode=world;atlas.hidden=!world;full.hidden=world;legend.hidden=world;controls.hidden=world;localTab.setAttribute('aria-pressed',String(!world));worldTab.setAttribute('aria-pressed',String(world));}
 localTab.onclick=()=>showTab(false);worldTab.onclick=()=>showTab(true);showTab(false);
 let selection='objective',optionsSignature='';
 let open=false,elapsed=1,callback=null,report={open:false,markers:0,updates:0,limit:0,guide:null,selection};
 const kinds={quest:vi?'Nhiệm vụ NPC':'NPC quest',district:vi?'Khu vực':'District',merchant:vi?'Thương nhân':'Merchant',caravan:vi?'Đoàn xe':'Caravan',habitat:vi?'Lãnh địa quái':'Monster habitat',loot:vi?'Vật phẩm':'Loot',checkpoint:vi?'Điểm nhiệm vụ':'Checkpoint'};
 function name(p){return p.kind==='objective'?(vi?'Mục tiêu chính':'Story objective'):p.kind==='district'?(districtNames[p.id]?.[vi?0:1]??p.id):(kinds[p.kind]??p.kind)+' · '+Math.round(p.z)+'m';}
 function updateOptions(data){
  const entries=data.markers.filter(p=>Object.hasOwn(kinds,p.kind)).sort((a,b)=>a.z-b.z||a.kind.localeCompare(b.kind)||String(a.id).localeCompare(String(b.id)));
  const choices=[['objective',vi?'Mục tiêu chính':'Story objective'],['none',vi?'Không theo dõi':'No tracking'],...entries.map(p=>[JSON.stringify([p.kind,p.id]),name(p)])];
  if(!choices.some(([key])=>key===selection)){selection='none';}
  const signature=JSON.stringify(choices);
  if(signature!==optionsSignature){optionsSignature=signature;select.replaceChildren();for(const [key,text] of choices){const option=document.createElement('option');option.value=key;option.textContent=text;select.append(option);}}
  select.value=selection;
 }
 select.onchange=()=>{selection=select.value;elapsed=1;};
 reset.onclick=()=>{selection='objective';select.value=selection;elapsed=1;};
 toggle.onclick=close.onclick=()=>callback?.();
 function draw(canvas,bounds,data,yaw,detailed,guide){
  const ctx=canvas.getContext('2d');if(!ctx)return;
  const w=canvas.width,h=canvas.height,project=p=>entryMapProjection(p,bounds,w,h,10);
  ctx.clearRect(0,0,w,h);ctx.fillStyle='#102522';ctx.fillRect(0,0,w,h);
  const top=project({x:0,z:bounds.maxZ}),bottom=project({x:0,z:bounds.minZ});
  ctx.strokeStyle='#4e6658';ctx.lineWidth=10*top.scale;ctx.beginPath();ctx.moveTo(top.x,top.y);ctx.lineTo(bottom.x,bottom.y);ctx.stroke();
  ctx.strokeStyle='#718a75';ctx.lineWidth=1;ctx.setLineDash([4,5]);ctx.beginPath();ctx.moveTo(top.x,top.y);ctx.lineTo(bottom.x,bottom.y);ctx.stroke();ctx.setLineDash([]);
  if(data.limit<bounds.maxZ){const locked=project({x:0,z:Math.max(bounds.minZ,data.limit)});ctx.fillStyle='#081413bd';ctx.fillRect(0,0,w,Math.max(0,locked.y));}
  for(const item of data.markers){
   const p=project(item);if(!p.inside)continue;ctx.fillStyle=colors[item.kind]??'#fff';ctx.strokeStyle=ctx.fillStyle;
   if(item.kind==='habitat'){ctx.globalAlpha=.22;ctx.beginPath();ctx.arc(p.x,p.y,item.radius*p.scale,0,Math.PI*2);ctx.fill();ctx.globalAlpha=1;ctx.lineWidth=1;ctx.beginPath();ctx.arc(p.x,p.y,5,0,Math.PI*2);ctx.stroke();continue;}
   if(item.kind==='district'){if(detailed){ctx.font='11px system-ui';ctx.textAlign='left';ctx.fillText(districtNames[item.id]?.[vi?0:1]??item.id,p.x+12,p.y+4);}continue;}
   if(item.kind==='player'){ctx.save();ctx.translate(p.x,p.y);ctx.rotate(yaw);ctx.beginPath();ctx.moveTo(0,-8);ctx.lineTo(5,6);ctx.lineTo(0,3);ctx.lineTo(-5,6);ctx.closePath();ctx.fill();ctx.restore();continue;}
   const size=item.kind==='npc'?1.7:item.kind==='checkpoint'?3:item.kind==='caravan'?4:5;
   if(['objective','quest','loot'].includes(item.kind)){ctx.save();ctx.translate(p.x,p.y);ctx.rotate(Math.PI/4);ctx.fillRect(-size/2,-size/2,size,size);ctx.restore();}
   else{ctx.beginPath();ctx.arc(p.x,p.y,size,0,Math.PI*2);ctx.fill();}
  }
  if(guide){
   const player=data.markers.find(p=>p.kind==='player'),from=player&&project(player),to=project(guide);
   if(from&&to){ctx.save();ctx.beginPath();ctx.rect(3,3,w-6,h-6);ctx.clip();ctx.strokeStyle=colors.waypoint;ctx.lineWidth=1.5;ctx.setLineDash([5,4]);ctx.beginPath();ctx.moveTo(from.x,from.y);ctx.lineTo(to.x,to.y);ctx.stroke();ctx.setLineDash([]);
    if(to.inside){ctx.beginPath();ctx.arc(to.x,to.y,8,0,Math.PI*2);ctx.stroke();}
    else if(!detailed){const dx=to.x-from.x,dy=to.y-from.y,scale=Math.min((w/2-12)/Math.max(.01,Math.abs(dx)),(h/2-12)/Math.max(.01,Math.abs(dy)));const px=from.x+dx*scale,py=from.y+dy*scale;ctx.translate(px,py);ctx.rotate(Math.atan2(dy,dx)+Math.PI/2);ctx.fillStyle=colors.waypoint;ctx.beginPath();ctx.moveTo(0,-7);ctx.lineTo(5,4);ctx.lineTo(-5,4);ctx.closePath();ctx.fill();}
    ctx.restore();}
  }
  ctx.fillStyle='#d3dfd5';ctx.font='10px system-ui';ctx.textAlign='left';ctx.fillText('+Z ↑',8,13);
 }
 function step(dt,read,run,yaw){
  elapsed+=Math.max(0,Math.min(.1,dt));if(elapsed<.15)return;elapsed=0;
  const data=read(),z=run.z,x=run.x;
  if(open&&!worldMode)updateOptions(data);
  const guide=entryMapGuide(run,data.markers,selection,yaw);
  // A lost tracked target never silently changes to a different quest or NPC.
  if(!guide&&selection!=='objective'&&selection!=='none'){selection='none';if(open)select.value=selection;}
  guideText.hidden=!guide;
  const direction=guide?Math.abs(guide.relative)<Math.PI/4?(vi?'Trước':'Ahead'):Math.abs(guide.relative)>Math.PI*3/4?(vi?'Sau':'Behind'):guide.relative>0?(vi?'Trái theo hướng mặt':'Left of facing'):(vi?'Phải theo hướng mặt':'Right of facing'):'';
  if(guide)guideText.textContent=guide.arrived?(vi?'Đã đến gần':'Nearby'):(Math.round(guide.distance)+' m · '+direction);
  draw(mini,{minX:x-13,maxX:x+13,minZ:z-13,maxZ:z+13},data,yaw,false,guide);
  if(open&&!worldMode)draw(full,{minX:-21,maxX:21,minZ:4,maxZ:153},data,yaw,true,guide);
  report={open,worldMode,world:stats,markers:data.markers.length,updates:report.updates+1,limit:data.limit,selection,guide};
 }
 return {step,setOpen(value){open=value;panel.hidden=!open;toggle.setAttribute('aria-expanded',String(open));elapsed=1;report.open=open;},setAllowed(value){toggle.disabled=!value;},onToggle(fn){callback=fn;},focus(){close.focus({preventScroll:true});},stats:()=>({...report}),dispose(){wrap.remove();panel.remove();callback=null;}};
}
