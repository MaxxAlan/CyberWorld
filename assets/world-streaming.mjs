// Bounded, deterministic distance-based review interest selection.
// This only controls presentation and local preview simulation, never server state.
export const WORLD_LOD_PROFILES=Object.freeze({
 low:Object.freeze({near:12,far:30,nearCap:12,farCap:24}),
 medium:Object.freeze({near:18,far:44,nearCap:24,farCap:48}),
 high:Object.freeze({near:25,far:65,nearCap:48,farCap:100})
});
export function worldInterest(actors,focus,profile='medium',previous=null){
 const policy=WORLD_LOD_PROFILES[profile]??WORLD_LOD_PROFILES.medium;
 const focused=Number.isFinite(focus?.x)&&Number.isFinite(focus?.z);
 const near=[],far=[],hidden=[];
 const candidates=actors.map(a=>({actor:a,distance:focused?Math.hypot(a.x-focus.x,a.z-focus.z):0})).sort((a,b)=>a.distance-b.distance||a.actor.id.localeCompare(b.actor.id));
 for(const {actor,distance} of candidates){
  const old=previous?.get(actor.id),nearLimit=policy.near+(old==='near'?2:old==='far'?-2:0),farLimit=policy.far+(old==='far'||old==='near'?3:old==='hidden'?-3:0);
  if(distance<=nearLimit&&near.length<policy.nearCap)near.push(actor);
  else if(distance<=farLimit&&far.length<policy.farCap)far.push(actor);
  else hidden.push(actor);
 }
 return {near,far,hidden,levels:new Map([...near.map(a=>[a.id,'near']),...far.map(a=>[a.id,'far']),...hidden.map(a=>[a.id,'hidden'])])};
}

// Frame interval includes CPU, GPU and browser scheduling. This is not GPU timing.
// Use asymmetric hysteresis so slow devices degrade promptly and recover gradually.
export const WORLD_PIXEL_CAPS=Object.freeze({low:.85,medium:1.25,high:1.5});
export function createWorldQuality(initial='medium'){
 const levels=['low','medium','high'];let level=levels.includes(initial)?initial:'medium',mode='auto',elapsed=0,frames=0,bad=0,good=0,average=null,changes=0;
 function reset(){elapsed=0;frames=0;bad=0;good=0;average=null;}
 function setMode(value){if(value!=='auto'&&!levels.includes(value))return false;mode=value;if(mode!=='auto'&&level!==mode){level=mode;changes++;}reset();return true;}
 function sample(ms){
  if(mode!=='auto')return false;
  if(!Number.isFinite(ms)||ms<=0||ms>250){reset();return false;}
  elapsed+=ms;frames++;if(elapsed<1000)return false;
  average=elapsed/frames;elapsed=0;frames=0;
  if(average>28){bad++;good=0;}else if(average<19){good++;bad=0;}else{bad=0;good=0;}
  const i=levels.indexOf(level),next=bad>=2?Math.max(0,i-1):good>=6?Math.min(2,i+1):i;
  if(next===i){if(bad>=2)bad=0;if(good>=6)good=0;return false;}
  level=levels[next];changes++;bad=0;good=0;return true;
 }
 return {setMode,sample,reset,level:()=>level,pixelRatio(dpr=1){return Math.min(Number.isFinite(dpr)&&dpr>0?dpr:1,WORLD_PIXEL_CAPS[level]);},stats:()=>({mode,level,averageMs:average,changes})};
}

export function entryQualityBudget(level){
 return level==='low'?{shadows:false,coarseShadows:true,rainFraction:.25,splashes:false}:
 level==='high'?{shadows:true,coarseShadows:false,rainFraction:1,splashes:true}:
 {shadows:true,coarseShadows:true,rainFraction:.5,splashes:true};
}

// Count-only vegetation LOD: nested deterministic prefixes, no GPU buffer rebuild.
export function vergeQualityCount(capacity,kind,distance,level='high'){
 if(!Number.isInteger(capacity)||capacity<0||!Number.isFinite(distance))return 0;
 const flower=kind!=='grass';
 const near=level==='low'?18:level==='medium'?30:48;
 const far=level==='low'?42:level==='medium'?66:96;
 const density=level==='low'?(flower?0:.35):level==='medium'?(flower?.5:.65):1;
 const scale=distance<=near?density:distance<=far?density*.5:0;
 return Math.min(capacity,Math.ceil(capacity*scale));
}

// Shared immutable primitives, owned by one scene. Mutable or deformed geometry
// must be constructed separately. Exact dimensions preserve local coordinates.
export function createStaticGeometryPool(factories){
 const entries=new Map();let hits=0,misses=0,disposed=false;
 function get(kind,...args){
  if(disposed)throw Error('Geometry pool disposed');
  if(!Object.hasOwn(factories,kind)||!args.every(Number.isFinite))throw Error('Invalid static geometry');
  const key=JSON.stringify([kind,...args]);if(entries.has(key)){hits++;return entries.get(key);}
  const geometry=factories[kind](...args);entries.set(key,geometry);misses++;return geometry;
 }
 return {get,stats:()=>({unique:entries.size,hits,misses,disposed}),dispose(){if(disposed)return;disposed=true;for(const g of entries.values())g.dispose();entries.clear();}};
}

export function worldTextureBudget(level){
 const scale=level==='low'?.5:level==='medium'?.75:1;
 return {scale,anisotropy:level==='low'?1:level==='medium'?2:4};
}
export function createGeometryVariants(clone,transform){
 const variants=new Map();let disposed=false;
 return {get(source){if(disposed)throw Error('Geometry variants disposed');if(variants.has(source))return variants.get(source);const copy=clone(source);try{transform(copy);}catch(e){copy.dispose();throw e;}variants.set(source,copy);return copy;},stats:()=>({unique:variants.size,disposed}),dispose(){if(disposed)return;disposed=true;for(const copy of variants.values())copy.dispose();variants.clear();}};
}

// Optional parallel shader prewarm. A slow or rejected compiler never blocks
// gameplay indefinitely. The caller owns cancellation on context loss.
export async function warmEntryShaders(renderer,scene,camera,deadline){
 if(typeof renderer.compileAsync!=='function'||!renderer.extensions?.has?.('KHR_parallel_shader_compile'))return 'unsupported';
 try{
  const work=Promise.resolve().then(()=>renderer.compileAsync(scene,camera)).then(()=> 'ready',()=> 'failed');
  return await Promise.race([work,deadline]);
 }catch{return 'failed';}
}

// A context loss pauses the current CPU world; only a live, visible context
// may render or run a walking frame. Disposal is terminal.
export function createWorldContextGate(){
 let state='ready',losses=0,restores=0;
 return {lose(){if(state!=='ready')return false;state='lost';losses++;return true;},restore(){if(state!=='lost')return false;state='ready';restores++;return true;},dispose(){state='disposed';},ready:()=>state==='ready',canDraw:hidden=>state==='ready'&&!hidden,stats:()=>({state,losses,restores})};
}
