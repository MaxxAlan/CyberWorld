// Navigation uses the generated scene's exact terrain triangles and bounded
// footprints. No global state, physics engine or implicit portal transition.
const finite=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.z);
export function worldSurfaceHeight(layout,x,z){
 if(layout.kind!=='village')return layout.floor??0;
 const {grid,spacing,heights}=layout.terrain,b=layout.bounds;
 const u=Math.max(0,Math.min(grid-1,(x-b.minX)/spacing)),v=Math.max(0,Math.min(grid-1,(z-b.minZ)/spacing));
 const ix=Math.min(grid-2,Math.floor(u)),iz=Math.min(grid-2,Math.floor(v)),a=u-ix,d=v-iz,i=iz*grid+ix;
 const h00=heights[i],h10=heights[i+1],h01=heights[i+grid],h11=heights[i+grid+1];
 return a+d<=1?h00+(h10-h00)*a+(h01-h00)*d:h11+(h01-h11)*(1-a)+(h10-h11)*(1-d);
}
export function worldSegmentDistance(x,z,a,b){
 const dx=b[0]-a[0],dz=b[1]-a[1],den=dx*dx+dz*dz;
 const f=den?Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/den)):0;
 return Math.hypot(x-a[0]-dx*f,z-a[1]-dz*f);
}
export function worldWalkable(layout,x,z,radius=.35){
 if(!layout||![x,z,radius].every(Number.isFinite)||radius<0||radius>1)return false;
 const b=layout.bounds;if(x<b.minX+radius||x>b.maxX-radius||z<b.minZ+radius||z>b.maxZ-radius)return false;
 // Portal collision matches the preview piers and closed gate plane.
 for(const p of layout.portals)if(Math.abs(x-p.x)<2.25+radius&&Math.abs(z-p.z)<.4+radius)return false;
 if(layout.kind==='village'){
  for(const p of layout.plots)if(Math.abs(x-p.x)<p.width/2+.175+radius&&Math.abs(z-p.z)<p.depth/2+.175+radius)return false;
  return true;
 }
 if(layout.kind!=='cave')return false;
 if(layout.rooms.some(room=>Math.hypot(x-room.x,z-room.z)<=room.radius-radius))return true;
 return layout.tunnels.some(t=>t.points.slice(1).some((b,i)=>worldSegmentDistance(x,z,t.points[i],b)<=t.width/2-radius));
}
function segmentClear(layout,a,b,radius){
 const n=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/.2));
 for(let i=0;i<=n;i++)if(!worldWalkable(layout,a.x+(b.x-a.x)*i/n,a.z+(b.z-a.z)*i/n,radius))return false;
 return true;
}
export function moveWorldActor(layout,position,dx,dz,dt,radius=.35){
 if(!finite(position)||![dx,dz,dt].every(Number.isFinite)||!worldWalkable(layout,position.x,position.z,radius))return {...position,blocked:true};
 const h=Math.max(0,Math.min(.1,dt)),length=Math.hypot(dx,dz),speed=4.5*h/Math.max(1,length);
 const sx=dx*speed,sz=dz*speed,n=Math.max(1,Math.ceil(Math.hypot(sx,sz)/.15));
 let {x,z}=position,blocked=false;
 for(let i=0;i<n;i++){
  const nx=x+sx/n,nz=z+sz/n;
  if(worldWalkable(layout,nx,nz,radius)){x=nx;z=nz;continue;}
  blocked=true;
  if(worldWalkable(layout,nx,z,radius))x=nx;
  if(worldWalkable(layout,x,nz,radius))z=nz;
 }
 return {x,z,y:worldSurfaceHeight(layout,x,z),blocked};
}
// Bounded eight-neighbour A* with no corner cutting. Grid is local to this
// layout; endpoints connect only by verified straight walkable segments.
export function worldFindPath(layout,start,goal,{radius=.35,spacing=1.5,maxExpanded=8000}={}){
 if(!finite(start)||!finite(goal)||!Number.isFinite(spacing)||spacing<1||spacing>3||!Number.isInteger(maxExpanded)||maxExpanded<1||maxExpanded>12000||!worldWalkable(layout,start.x,start.z,radius)||!worldWalkable(layout,goal.x,goal.z,radius))return null;
 if(segmentClear(layout,start,goal,radius))return {points:[{x:start.x,z:start.z},{x:goal.x,z:goal.z}],expanded:0};
 const b=layout.bounds,cols=Math.floor((b.maxX-b.minX)/spacing)+1,rows=Math.floor((b.maxZ-b.minZ)/spacing)+1;
 const point=id=>({x:b.minX+id%cols*spacing,z:b.minZ+Math.floor(id/cols)*spacing});
 const pass=new Uint8Array(cols*rows);
 for(let id=0;id<pass.length;id++){const p=point(id);pass[id]=worldWalkable(layout,p.x,p.z,radius)?1:0;}
 function attach(p){
  const ix=Math.round((p.x-b.minX)/spacing),iz=Math.round((p.z-b.minZ)/spacing),candidates=[];
  for(let z=Math.max(0,iz-2);z<=Math.min(rows-1,iz+2);z++)for(let x=Math.max(0,ix-2);x<=Math.min(cols-1,ix+2);x++){
   const id=z*cols+x;if(!pass[id])continue;const q=point(id);if(segmentClear(layout,p,q,radius))candidates.push({id,d:Math.hypot(q.x-p.x,q.z-p.z)});
  }return candidates.sort((a,b)=>a.d-b.d||a.id-b.id)[0]?.id??null;
 }
 const first=attach(start),last=attach(goal);if(first===null||last===null)return null;
 const costs=new Float64Array(pass.length).fill(Infinity),parents=new Int32Array(pass.length).fill(-1),closed=new Uint8Array(pass.length),open=[first];costs[first]=0;
 const heuristic=id=>{const p=point(id),g=point(last);return Math.hypot(p.x-g.x,p.z-g.z);};
 let expanded=0;
 while(open.length&&expanded<maxExpanded){
  let best=0;for(let i=1;i<open.length;i++)if(costs[open[i]]+heuristic(open[i])<costs[open[best]]+heuristic(open[best]))best=i;
  const id=open.splice(best,1)[0];if(closed[id])continue;closed[id]=1;expanded++;
  if(id===last){const reverse=[];for(let k=id;k!==-1;k=parents[k])reverse.push(point(k));return {points:[{x:start.x,z:start.z},...reverse.reverse(),{x:goal.x,z:goal.z}],expanded};}
  const x=id%cols,z=Math.floor(id/cols),p=point(id);
  for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){
   if(!dx&&!dz||x+dx<0||x+dx>=cols||z+dz<0||z+dz>=rows)continue;
   const next=(z+dz)*cols+x+dx;if(!pass[next]||closed[next])continue;
   if(dx&&dz&&(!pass[z*cols+x+dx]||!pass[(z+dz)*cols+x]))continue;
   if(!segmentClear(layout,p,point(next),radius))continue;
   const cost=costs[id]+spacing*Math.hypot(dx,dz);if(cost>=costs[next])continue;
   costs[next]=cost;parents[next]=id;if(!open.includes(next))open.push(next);
  }
 }
 return null;
}

export function previewPortalNearby(layout,player){
 if(!finite(player)||!worldWalkable(layout,player.x,player.z))return null;
 return layout.portals.filter(p=>p.previewTravel===true&&Math.hypot(p.x-player.x,p.z-player.z)<=3.5).sort((a,b)=>Math.hypot(a.x-player.x,a.z-player.z)-Math.hypot(b.x-player.x,b.z-player.z)||a.id.localeCompare(b.id))[0]??null;
}
export function previewPortalArrival(source,player,target){
 const p=previewPortalNearby(source,player);
 if(!p||p.to!==target?.id)return null;
 const back=target.portals.find(q=>q.previewTravel===true&&q.id===p.id&&q.to===source.id);
 if(!back)return null;
 const inward=target.kind==='cave'?{x:0,z:1}:Math.abs(back.x)>Math.abs(back.z)?{x:-Math.sign(back.x),z:0}:{x:0,z:-Math.sign(back.z)};
 const x=back.x+inward.x*5,z=back.z+inward.z*5;
 return worldWalkable(target,x,z)?{x,z,y:worldSurfaceHeight(target,x,z)}:null;
}
export const PREVIEW_POSITION_KEY='cyberworld-preview-position-v1';
export function readPreviewPosition(storage,generate){
 try{
  const raw=storage.getItem(PREVIEW_POSITION_KEY);if(typeof raw!=='string'||raw.length>512)return null;
  const s=JSON.parse(raw),layout=generate(s?.map);
  if(s?.version!==1||!layout||s.layoutVersion!==layout.version||s.seed!==layout.seed||!worldWalkable(layout,s.x,s.z))return null;
  return {map:layout.id,x:s.x,z:s.z,y:worldSurfaceHeight(layout,s.x,s.z)};
 }catch{return null;}
}
export function savePreviewPosition(storage,layout,player){
 if(!finite(player)||!worldWalkable(layout,player.x,player.z))return false;
 const raw=JSON.stringify({version:1,map:layout.id,layoutVersion:layout.version,seed:layout.seed,x:player.x,z:player.z});
 try{storage.setItem(PREVIEW_POSITION_KEY,raw);}catch{}
 try{return storage.getItem(PREVIEW_POSITION_KEY)===raw;}catch{return false;}
}

export function entryPreviewArrival(layout,entryComplete){
 if(entryComplete!==true||layout?.id!=='village-01')return null;
 const p=layout.portals.find(p=>p.to==='entry'&&p.previewTravel===true);
 if(!p)return null;
 const x=p.x,z=p.z+5;
 return worldWalkable(layout,x,z)?{x,z,y:worldSurfaceHeight(layout,x,z)}:null;
}

export const CAVE_PROGRESS_PREFIX='cyberworld-cave-progress-v1:';
export function createCaveEncounter(layout,storage,canWrite=()=>false){
 if(layout?.kind!=='cave')return null;
 const key=CAVE_PROGRESS_PREFIX+layout.id;
 const enemies=layout.rooms.slice(1).map((r,i)=>({id:r.id,x:r.x,z:r.z,homeX:r.x,homeZ:r.z,patrol:0,repath:0,path:[],yaw:0,maxHP:i===3?100:50,hp:i===3?100:50,phase:'idle',timer:0,collected:false}));
 let hp=100,cooldown=0,dodge=0,dodgeCooldown=0,status='ready',readOnly=false,pathSearches=0,blockedMoves=0;
 function snapshot(){return {version:1,seed:layout.seed,defeated:enemies.filter(e=>e.hp===0).map(e=>e.id),collected:enemies.filter(e=>e.collected).map(e=>e.id)};}
 try{
  const raw=storage.getItem(key);
  if(raw!==null){
   if(typeof raw!=='string'||raw.length>1024)throw Error('invalid cave save');
   const s=JSON.parse(raw),valid=ids=>Array.isArray(ids)&&new Set(ids).size===ids.length&&ids.every(id=>enemies.some(e=>e.id===id));
   if(s?.version!==1||s.seed!==layout.seed||!valid(s.defeated)||!valid(s.collected)||!s.collected.every(id=>s.defeated.includes(id)))throw Error('invalid cave save');
   for(const e of enemies){if(s.defeated.includes(e.id)){e.hp=0;e.phase='dead';}e.collected=s.collected.includes(e.id);}
  }
 }catch{readOnly=true;status='invalid-save';}
 function persist(next){
  if(readOnly)return false;
  if(!canWrite())return true; // practice only; never writes
  const raw=JSON.stringify(next);
  try{storage.setItem(key,raw);}catch{}
  try{if(storage.getItem(key)===raw){status='saved';return true;}}catch{}
  status='save-unconfirmed';readOnly=true;return false;
 }
 const dist=(p,e)=>Math.hypot(p.x-e.x,p.z-e.z);
 const near=(p,filter,range)=>finite(p)&&worldWalkable(layout,p.x,p.z)?enemies.filter(filter).map(e=>({e,d:dist(p,e)})).filter(q=>q.d<=range&&segmentClear(layout,p,q.e,.35)).sort((a,b)=>a.d-b.d||a.e.id.localeCompare(b.e.id))[0]?.e??null:null;
 function strike(p){
  if(hp<=0||cooldown>0||dodge>0||readOnly)return false;
  const e=near(p,e=>e.hp>0,2.5);if(!e)return false;
  const nextHP=Math.max(0,e.hp-25);
  if(nextHP===0){const next=snapshot();next.defeated.push(e.id);if(!persist(next))return false;}
  cooldown=.5;e.hp=nextHP;if(!e.hp){e.phase='dead';e.timer=0;}return true;
 }
 function evade(){if(hp<=0||dodgeCooldown>0||readOnly)return false;dodge=.42;dodgeCooldown=1.1;return true;}
 function collect(p){
  if(hp<=0||readOnly)return false;
  const e=near(p,e=>!e.hp&&!e.collected,2.5);if(!e)return false;
  const next=snapshot();next.collected.push(e.id);if(!persist(next))return false;e.collected=true;return true;
 }
 function change(e,phase){if(e.phase===phase)return;e.phase=phase;e.path=[];e.repath=0;e.timer=0;}
 function moveToward(e,goal,dt,speed){
  if(dist(goal,e)<.18)return true;
  e.repath=Math.max(0,e.repath-dt);
  let next=goal;
  if(!segmentClear(layout,e,goal,.35)){
   if(e.repath===0){e.repath=.75;pathSearches++;e.path=worldFindPath(layout,e,goal,{maxExpanded:2500})?.points.slice(1)??[];}
   while(e.path.length&&dist(e.path[0],e)<.25)e.path.shift();
   next=e.path[0];if(!next)return false;
  }else e.path=[];
  const dx=next.x-e.x,dz=next.z-e.z,d=Math.hypot(dx,dz),step=Math.min(d,dt*speed);
  if(d<.001)return true;
  const x=e.x+dx/d*step,z=e.z+dz/d*step;
  if(!segmentClear(layout,e,{x,z},.35)){blockedMoves++;e.path=[];return false;}
  e.x=x;e.z=z;e.yaw=Math.atan2(dx,dz);return dist(goal,e)<.18;
 }
 function step(dt,p){
  if(!finite(p)||!Number.isFinite(dt)||hp<=0||readOnly||!worldWalkable(layout,p.x,p.z))return;
  dt=Math.max(0,Math.min(.1,dt));if(!dt)return;cooldown=Math.max(0,cooldown-dt);dodge=Math.max(0,dodge-dt);dodgeCooldown=Math.max(0,dodgeCooldown-dt);
  for(const e of enemies){
   if(!e.hp||hp<=0)continue;
   const home={x:e.homeX,z:e.homeZ},distance=dist(p,e),leash=dist(e,home),targetLeash=dist(p,home),visible=distance<=9&&segmentClear(layout,e,p,.35);
   if(e.phase==='warn'||e.phase==='recover'){
    e.timer-=dt;if(e.timer>0)continue;
    if(e.phase==='warn'){if(dist(p,e)<=3.2&&segmentClear(layout,e,p,.35)&&dodge<=0)hp=Math.max(0,hp-(e.maxHP===100?24:16));change(e,'recover');e.timer=1.2;}
    else change(e,'chase');continue;
   }
   if(leash>12||targetLeash>12&&e.phase==='chase')change(e,'return');
   if(e.phase==='return'){if(moveToward(e,home,dt,3)){change(e,'idle');e.timer=.5;}continue;}
   if(visible&&targetLeash<=12)change(e,'chase');
   if(e.phase==='chase'){
    if(distance>12||targetLeash>12){change(e,'return');continue;}
    if(distance<=2.7&&segmentClear(layout,e,p,.35)){change(e,'warn');e.timer=.8;e.yaw=Math.atan2(p.x-e.x,p.z-e.z);continue;}
    moveToward(e,p,dt,e.maxHP===100?2.8:2.4);continue;
   }
   e.timer=Math.max(0,e.timer-dt);if(e.timer>0)continue;
   const angle=e.patrol*Math.PI/2,goal={x:home.x+Math.cos(angle)*1.5,z:home.z+Math.sin(angle)*1.5};
   if(moveToward(e,goal,dt,.8)){e.patrol=(e.patrol+1)%4;e.timer=.5;}
  }
 }
 function retry(){hp=100;cooldown=dodge=dodgeCooldown=0;for(const e of enemies)if(e.hp){e.hp=e.maxHP;change(e,'idle');e.timer=0;e.x=e.homeX;e.z=e.homeZ;e.patrol=0;}}
 return {strike,evade,collect,step,retry,stats:()=>({hp,dodge:dodge>0,ready:!readOnly,status,pathSearches,blockedMoves,defeated:enemies.filter(e=>!e.hp).length,trophies:enemies.filter(e=>e.collected).length,enemies:enemies.map(({path,...e})=>({...e}))})};
}

export function readCaveCareer(storage,generate){
 let xp=0,trophies=0,defeated=0,cleared=0,invalid=0;
 for(let i=1;i<=30;i++){
  const id='cave-'+String(i).padStart(2,'0');
  try{
   const raw=storage.getItem(CAVE_PROGRESS_PREFIX+id);if(raw===null)continue;
   const l=generate(id);if(!l||typeof raw!=='string'||raw.length>1024)throw Error('invalid cave record');
   const s=JSON.parse(raw),ids=l.rooms.slice(1).map(r=>r.id),valid=rows=>Array.isArray(rows)&&rows.length<=ids.length&&new Set(rows).size===rows.length&&rows.every(k=>ids.includes(k));
   if(s?.version!==1||s.seed!==l.seed||!valid(s.defeated)||!valid(s.collected)||!s.collected.every(k=>s.defeated.includes(k)))throw Error('invalid cave record');
   defeated+=s.defeated.length;trophies+=s.collected.length;
   xp+=s.defeated.reduce((n,k)=>n+(k===ids.at(-1)?15:5),0);if(s.defeated.length===ids.length)cleared++;
  }catch{invalid++;}
 }
 return {xp,trophies,defeated,cleared,invalid};
}
