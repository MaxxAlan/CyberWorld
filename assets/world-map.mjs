// World topology registry, independent of NPC population allocation.
// IDs are stable planning addresses; "planned" never denotes loaded terrain.
export const WORLD_REGIONS=Object.freeze(Array.from({length:6},(_,i)=>Object.freeze({id:'region-'+String(i+1).padStart(2,'0'),index:i+1})));
const regionID=i=>WORLD_REGIONS[Math.floor(i/5)].id;
const nodeID=(kind,i)=>kind+'-'+String(i+1).padStart(2,'0');
export const WORLD_MAPS=Object.freeze([
 Object.freeze({id:'entry',kind:'entry',region:null,status:'playable',scene:'play.html'}),
 ...Array.from({length:30},(_,i)=>Object.freeze({id:nodeID('village',i),kind:'village',region:regionID(i),status:'planned',scene:null})),
 ...Array.from({length:30},(_,i)=>Object.freeze({id:nodeID('cave',i),kind:'cave',region:regionID(i),status:'planned',scene:null}))
]);
const links=[];
function connect(a,b,kind){links.push(Object.freeze({id:a+'--'+b,a,b,kind,status:'planned'}));}
connect('entry','village-01','white-gate');
for(let i=0;i<30;i++){
 connect(nodeID('village',i),nodeID('cave',i),'cave-entrance');
 if(i<29)connect(nodeID('village',i),nodeID('village',i+1),i%5===4?'regional-road':'road');
}
export const WORLD_LINKS=Object.freeze(links);
const index=new Map(WORLD_MAPS.map(m=>[m.id,m]));
export function worldMap(id){const map=index.get(id);return map?{...map}:null;}
export function worldMapNeighbors(id){if(!index.has(id))return [];return WORLD_LINKS.filter(l=>l.a===id||l.b===id).map(l=>({...l,to:l.a===id?l.b:l.a}));}
export function worldMapRoute(from,to,{planning=false}={}){
 if(!index.has(from)||!index.has(to)||!planning&&(index.get(from).status!=='playable'||index.get(to).status!=='playable'))return null;
 const queue=[from],parent=new Map([[from,null]]);
 for(let i=0;i<queue.length;i++){
  const current=queue[i];if(current===to){const route=[];for(let id=to;id!==null;id=parent.get(id))route.push(id);return route.reverse();}
  for(const edge of worldMapNeighbors(current)){
   if(parent.has(edge.to)||!planning&&(edge.status!=='open'||index.get(edge.to).status!=='playable'))continue;
   parent.set(edge.to,current);queue.push(edge.to);
  }
 }
 return null;
}
export function worldPortalAccess(from,to,entryComplete=false){
 const source=index.get(from),target=index.get(to),edge=worldMapNeighbors(from).find(l=>l.to===to);
 if(!source||!target||!edge)return {ok:false,reason:'not-connected'};
 if(source.status!=='playable'||target.status!=='playable'||edge.status!=='open')return {ok:false,reason:'not-built'};
 if(edge.kind==='white-gate'&&!entryComplete)return {ok:false,reason:'entry-incomplete'};
 return {ok:true,scene:target.scene};
}
export function worldMapStats(){return {regions:WORLD_REGIONS.length,villages:WORLD_MAPS.filter(m=>m.kind==='village').length,caves:WORLD_MAPS.filter(m=>m.kind==='cave').length,playable:WORLD_MAPS.filter(m=>m.status==='playable').length,planned:WORLD_MAPS.filter(m=>m.status==='planned').length,connections:WORLD_LINKS.length,openConnections:WORLD_LINKS.filter(l=>l.status==='open').length};}

export const VILLAGE_GOODS=Object.freeze(['food','wood','ore','medicine']);
export const VILLAGE_STOCK_CAP=240;
export const VILLAGE_INITIAL_COINS=1200;
const villageBasePrices=Object.freeze({food:4,wood:6,ore:10,medicine:12});
export function villageMarketPrice(good,stock){
 if(!Object.hasOwn(villageBasePrices,good)||!Number.isSafeInteger(stock)||stock<0||stock>VILLAGE_STOCK_CAP)return null;
 return Math.max(1,Math.round(villageBasePrices[good]*Math.max(.5,Math.min(3,2-stock/60))));
}
const economyVillages=WORLD_MAPS.filter(m=>m.kind==='village');
const economyRoads=WORLD_LINKS.filter(l=>l.kind==='road'||l.kind==='regional-road');
const goodsRow=n=>Object.fromEntries(VILLAGE_GOODS.map(g=>[g,n]));
// Abstract local economic preview, not live server trade or player inventory.
export function createVillageEconomy(){
 let hour=0,stocks=new Map(economyVillages.map(m=>[m.id,goodsRow(60)])),produced=goodsRow(0),consumed=goodsRow(0),transferred=goodsRow(0);
 let coins=new Map(economyVillages.map(m=>[m.id,VILLAGE_INITIAL_COINS])),tradeValue=0,tradeCount=0,pending=new Map();
 const roadIndex=new Map(economyRoads.map(r=>[r.id,r]));
 const shipmentKey=(road,good)=>road+':'+good;
 const duration=road=>road.kind==='regional-road'?2:1;
 const reserved=(id,g,orders=pending)=>[...orders.values()].reduce((n,o)=>n+(o.buyer===id&&o.good===g?o.amount:0),0);
 const cargo=(g,orders=pending)=>[...orders.values()].reduce((n,o)=>n+(o.good===g?o.amount:0),0);
 const escrow=(orders=pending)=>[...orders.values()].reduce((n,o)=>n+o.amount*o.price,0);
 const total=()=>Object.fromEntries(VILLAGE_GOODS.map(g=>[g,[...stocks.values()].reduce((s,row)=>s+row[g],0)+cargo(g)]));
 function advance(hours){
  if(!Number.isSafeInteger(hours)||hours<=0)return 0;
  const count=Math.min(hours,24,1000000-hour);
  for(let t=0;t<count;t++){
   const tick=hour+1;
   for(const [key,o] of pending)if(o.arrival<=tick){
    stocks.get(o.buyer)[o.good]+=o.amount;
    coins.set(o.seller,coins.get(o.seller)+o.amount*o.price);
    transferred[o.good]+=o.amount;tradeValue+=o.amount*o.price;tradeCount++;pending.delete(key);
   }
   for(const [i,m] of economyVillages.entries()){
    const row=stocks.get(m.id),specialty=VILLAGE_GOODS[Math.floor(i/5)%4];
    for(const g of VILLAGE_GOODS){
     const output=Math.min(VILLAGE_STOCK_CAP-row[g]-reserved(m.id,g),g===specialty?10:2+(i%3));
     row[g]+=output;produced[g]+=output;
     const use=Math.min(row[g],g==='food'?5:g==='medicine'?4-i%3:3);
     row[g]-=use;consumed[g]+=use;
    }
   }
   for(const road of economyRoads){
    const a=stocks.get(road.a),b=stocks.get(road.b);
    for(const g of VILLAGE_GOODS){
     const donor=a[g]>b[g]?a:b,receiver=donor===a?b:a;
     const seller=donor===a?road.a:road.b,buyer=seller===road.a?road.b:road.a;
     const key=shipmentKey(road.id,g);if(pending.has(key))continue;
     const price=villageMarketPrice(g,donor[g]),incoming=reserved(buyer,g);
     const amount=Math.min(8,Math.max(0,donor[g]-60),Math.max(0,60-receiver[g]-incoming),VILLAGE_STOCK_CAP-receiver[g]-incoming,Math.floor(coins.get(buyer)/price));
     if(!amount)continue;
     donor[g]-=amount;coins.set(buyer,coins.get(buyer)-amount*price);
     pending.set(key,{road:road.id,good:g,seller,buyer,amount,price,depart:tick,arrival:tick+duration(road)});
    }
   }
   hour++;
  }
  return count;
 }
 function snapshot(){return {version:3,hour,stocks:economyVillages.map(m=>({id:m.id,...stocks.get(m.id)})),produced:{...produced},consumed:{...consumed},transferred:{...transferred},coins:economyVillages.map(m=>({id:m.id,balance:coins.get(m.id)})),tradeValue,tradeCount,pending:[...pending.values()].map(o=>({...o}))};}
 function restore(raw){
  if(typeof raw!=='string'||raw.length>32768)return false;
  try{const s=JSON.parse(raw);if(![1,2,3].includes(s?.version)||!Number.isSafeInteger(s.hour)||s.hour<0||s.hour>1000000||!Array.isArray(s.stocks)||s.stocks.length!==economyVillages.length)return false;
   const next=new Map();
   for(const row of s.stocks){if(!row||!stocks.has(row.id)||next.has(row.id)||!VILLAGE_GOODS.every(g=>Number.isSafeInteger(row[g])&&row[g]>=0&&row[g]<=VILLAGE_STOCK_CAP))return false;next.set(row.id,Object.fromEntries(VILLAGE_GOODS.map(g=>[g,row[g]])));}
   const nextPending=new Map();
   if(s.version===3){
    if(!Array.isArray(s.pending)||s.pending.length>economyRoads.length*VILLAGE_GOODS.length)return false;
    for(const o of s.pending){
     const road=roadIndex.get(o?.road);
     if(!road||!VILLAGE_GOODS.includes(o.good)||!((o.seller===road.a&&o.buyer===road.b)||(o.seller===road.b&&o.buyer===road.a))||!Number.isSafeInteger(o.amount)||o.amount<1||o.amount>8||!Number.isSafeInteger(o.price)||o.price<villageMarketPrice(o.good,240)||o.price>villageMarketPrice(o.good,61)||!Number.isSafeInteger(o.depart)||o.depart<1||o.depart>s.hour||o.arrival!==o.depart+duration(road)||o.arrival<=s.hour)return false;
     const key=shipmentKey(o.road,o.good);if(nextPending.has(key))return false;
     nextPending.set(key,{road:o.road,good:o.good,seller:o.seller,buyer:o.buyer,amount:o.amount,price:o.price,depart:o.depart,arrival:o.arrival});
    }
   }
   for(const [id,row] of next)for(const g of VILLAGE_GOODS)if(row[g]+reserved(id,g,nextPending)>VILLAGE_STOCK_CAP)return false;
   for(const g of VILLAGE_GOODS){
    if(!['produced','consumed','transferred'].every(k=>Number.isSafeInteger(s[k]?.[g])&&s[k][g]>=0&&s[k][g]<=s.hour*300))return false;
    if([...next.values()].reduce((n,row)=>n+row[g],0)+cargo(g,nextPending)!==1800+s.produced[g]-s.consumed[g])return false;
   }
   const nextCoins=new Map(economyVillages.map(m=>[m.id,VILLAGE_INITIAL_COINS]));
   if(s.version>=2){
    if(!Array.isArray(s.coins)||s.coins.length!==economyVillages.length||!Number.isSafeInteger(s.tradeValue)||s.tradeValue<0||s.tradeValue>s.hour*29*4*8*36||!Number.isSafeInteger(s.tradeCount)||s.tradeCount<0||s.tradeCount>s.hour*29*4)return false;
    const seen=new Set();
    for(const row of s.coins){if(!row||!nextCoins.has(row.id)||seen.has(row.id)||!Number.isSafeInteger(row.balance)||row.balance<0||row.balance>36000)return false;seen.add(row.id);nextCoins.set(row.id,row.balance);}
    if([...nextCoins.values()].reduce((a,b)=>a+b,0)+escrow(nextPending)!==36000)return false;
   }
   coins=nextCoins;pending=nextPending;tradeValue=s.version>=2?s.tradeValue:0;tradeCount=s.version>=2?s.tradeCount:0;
   stocks=next;hour=s.hour;produced=Object.fromEntries(VILLAGE_GOODS.map(g=>[g,s.produced[g]]));consumed=Object.fromEntries(VILLAGE_GOODS.map(g=>[g,s.consumed[g]]));transferred=Object.fromEntries(VILLAGE_GOODS.map(g=>[g,s.transferred[g]]));return true;
  }catch{return false;}
 }
 return {advance,snapshot,restore,stock:id=>stocks.has(id)?{...stocks.get(id)}:null,shipments:id=>[...pending.values()].filter(o=>id==null||o.buyer===id||o.seller===id).map(o=>({...o})),market:id=>stocks.has(id)?{balance:coins.get(id),prices:Object.fromEntries(VILLAGE_GOODS.map(g=>[g,villageMarketPrice(g,stocks.get(id)[g])]))}:null,stats:()=>({hour,villages:stocks.size,roads:economyRoads.length,total:total(),produced:{...produced},consumed:{...consumed},transferred:{...transferred},money:[...coins.values()].reduce((a,b)=>a+b,0)+escrow(),escrow:escrow(),inTransit:Object.fromEntries(VILLAGE_GOODS.map(g=>[g,cargo(g)])),shipments:pending.size,tradeValue,tradeCount})};
}
