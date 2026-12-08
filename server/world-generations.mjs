const YEAR=8760;
const isMinor=r=>r.born===true&&r.age_hours<18*YEAR;
export const MAX_CHILDREN=3;
export const BIRTH_INTERVAL=365;
export function ancestrySets(roots,edges,maxDepth=3){
 if(!Array.isArray(roots)||roots.length>200||!Array.isArray(edges)||edges.length>3000||
   !Number.isInteger(maxDepth)||maxDepth<1||maxDepth>3)throw new RangeError('invalid ancestry snapshot');
 const parents=new Map();
 for(const e of edges){
  if(!parents.has(e.child_id))parents.set(e.child_id,new Set());
  const set=parents.get(e.child_id);set.add(e.parent_id);
  if(set.size>2)throw Error('INVALID_ANCESTRY');
 }
 const result=new Map();
 for(const root of roots){
  const seen=new Set([root]);let frontier=[root];
  for(let depth=0;depth<maxDepth;depth++){
   const next=[];
   for(const id of frontier)for(const p of parents.get(id)||[]){
    if(p===root)throw Error('ANCESTRY_CYCLE');
    if(!seen.has(p)){seen.add(p);next.push(p);}
   }
   frontier=next;
  }
  result.set(root,seen);
 }
 return result;
}
export function unrelated(a,b,ancestry){
 const first=ancestry.get(a),second=ancestry.get(b);
 return a!==b&&!!first&&!!second&&![...first].some(id=>second.has(id));
}
export async function loadAncestry(db,roots){
 if(!roots.length)return new Map();
 const {rows}=await db.query(`WITH RECURSIVE ancestors(child_id,parent_id,depth) AS (
   SELECT r.from_id,r.to_id,1 FROM world_relation r WHERE r.predicate='child-of' AND r.from_id=ANY($1::text[])
   UNION
   SELECT r.from_id,r.to_id,a.depth+1 FROM ancestors a JOIN world_relation r ON r.from_id=a.parent_id AND r.predicate='child-of' WHERE a.depth<3
 ) SELECT DISTINCT child_id,parent_id FROM ancestors LIMIT 3001`,[roots]);
 return ancestrySets(roots,rows);
}
export function birthBudget(living){
 if(!Number.isInteger(living)||living<0||living>200)throw new RangeError('invalid population');
 return living>=200?0:Math.min(2,200-living);
}
// Care uses only parents present in this settled shard; never mint food or water.
// Missing parents are not silently replaced by fictional guardians.
export function provisionChildren(input){
 if(!Array.isArray(input)||input.length>200)throw new RangeError('invalid care batch');
 const rows=input.map(r=>({...r})).sort((a,b)=>a.npc_id.localeCompare(b.npc_id));
 const byId=new Map(rows.map(r=>[r.npc_id,r]));
 if(byId.size!==rows.length||rows.some(r=>!Number.isInteger(r.food)||r.food<0||r.food>1000||!Number.isInteger(r.water)||r.water<0||r.water>10))
  throw Error('INVALID_CARE_STATE');
 const total=k=>rows.reduce((n,r)=>n+r[k],0);
 const before={food:total('food'),water:total('water')},transfers=[];
 for(const child of rows.filter(isMinor)){
  const parents=[...new Set(child.parent_ids||[])].sort().map(id=>byId.get(id)).filter(r=>r&&r!==child&&!isMinor(r)&&r.health>0);
  for(const item of ['food','water']){
   if(child[item]>=2)continue;
   const parent=parents.find(p=>p[item]>=4);
   if(!parent)continue;
   parent[item]--;child[item]++;transfers.push({from:parent.npc_id,to:child.npc_id,item,quantity:1});
  }
 }
 if(total('food')!==before.food||total('water')!==before.water)throw Error('CARE_CONSERVATION');
 return {rows,transfers};
}
