const validShard=s=>Number.isInteger(s)&&s>=1&&s<120000;
export const MAX_ROUTES=128;
export function validateTradeRoutes(routes){
 if(!Array.isArray(routes)||routes.length>MAX_ROUTES)throw new RangeError('invalid trade network');
 const seen=new Set();
 return routes.map(r=>{
  if(!r||!validShard(r.first)||!validShard(r.second)||r.first>=r.second||
   !Number.isInteger(r.capacity)||r.capacity<1||r.capacity>16||
   !Number.isInteger(r.fee)||r.fee<0||r.fee>5||
   Object.keys(r).some(k=>!['first','second','capacity','fee'].includes(k)))throw new TypeError('invalid trade route');
  const key=r.first+':'+r.second;
  if(seen.has(key))throw new TypeError('duplicate trade route');
  seen.add(key);
  return Object.freeze({first:r.first,second:r.second,capacity:r.capacity,fee:r.fee});
 }).sort((a,b)=>a.first-b.first||a.second-b.second);
}
export function parseTradeRoutes(value){
 if(typeof value!=='string'||value.length>32768)throw new TypeError('invalid route configuration');
 return validateTradeRoutes(JSON.parse(value));
}
export function activeTradeRoutes(routes,shards){
 if(!Array.isArray(shards)||shards.length>64||!shards.every(validShard)||new Set(shards).size!==shards.length)throw new RangeError('invalid active shards');
 const active=new Set(shards);
 return validateTradeRoutes(routes).filter(r=>active.has(r.first)&&active.has(r.second));
}
export async function settleTradeNetwork(engine,routes,shards,minute){
 const results=[];
 for(const route of activeTradeRoutes(routes,shards))results.push(await engine.tickPair(route.first,route.second,minute,{route}));
 return results;
}
