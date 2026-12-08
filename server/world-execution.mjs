const validMinute=m=>Number.isSafeInteger(m)&&m>=0;
const clamp=x=>Math.max(0,Math.min(40,x));
const validPos=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.z)&&p.x>=0&&p.x<=40&&p.z>=0&&p.z<=40;
export function npcHome(ordinal){
  if(!Number.isInteger(ordinal)||ordinal<0||ordinal>=24000000)throw new RangeError('invalid ordinal');
  const slot=ordinal%200;
  return {x:2+(slot%20)*1.8,z:2+Math.floor(slot/20)*3.6};
}
function move(pos,target,max=2){
  const dx=target.x-pos.x,dz=target.z-pos.z,d=Math.hypot(dx,dz);
  const factor=d===0?0:Math.min(1,max/d);
  return {x:clamp(pos.x+dx*factor),z:clamp(pos.z+dz*factor)};
}
const result=(pos,activity)=>({...pos,activity});
export function stepNPC({ordinal,action,intent,position,target,minute}){
  if(!validMinute(minute))throw new TypeError('invalid minute');
  const home=npcHome(ordinal),pos=validPos(position)?position:home;
  if(intent==='alert-guard')return result(pos,'alert');
  if(intent==='avoid'){
    if(!validPos(target))return result(pos,'wait-target');
    let dx=pos.x-target.x,dz=pos.z-target.z;
    if(dx===0&&dz===0){dx=ordinal%2?1:-1;dz=0;}
    const d=Math.hypot(dx,dz);
    return result(move(pos,{x:pos.x+dx/d*2,z:pos.z+dz/d*2}),'retreat');
  }
  if(['offer-help','socialize','investigate'].includes(intent)){
    if(!validPos(target))return result(pos,'wait-target');
    if(Math.hypot(pos.x-target.x,pos.z-target.z)<=1.5)
      return result(pos,intent==='investigate'?'investigate':'contact-ready');
    return result(move(pos,target),intent==='investigate'?'investigate':'approach');
  }
  if(intent!=='routine')throw new TypeError('invalid intent');
  const offset={rest:[0,0],prepare:[0,0],work:[3,2],meal:[-2,2],social:[2,-3],patrol:[3*Math.sin(minute/12),3*Math.cos(minute/12)],watch:[0,3]}[action];
  if(!Array.isArray(offset))throw new TypeError('invalid schedule action');
  const goal={x:clamp(home.x+offset[0]),z:clamp(home.z+offset[1])};
  const next=move(pos,goal);
  return result(next,Math.hypot(next.x-goal.x,next.z-goal.z)<1e-8?'routine':'travel');
}
export function createNPCExecutionEngine(pool){
  if(typeof pool?.connect!=='function')throw new TypeError('database pool required');
  return {async tickShard(shard,minute){
    if(!Number.isInteger(shard)||shard<1||shard>=120000||!validMinute(minute))throw new RangeError('invalid tick');
    const db=await pool.connect();
    try{
      await db.query('BEGIN');
      await db.query('SELECT pg_advisory_xact_lock($1::integer,$2::integer)',[1414,shard]);
      const {rows}=await db.query(`SELECT e.entity_id,e.npc_ordinal,s.action,i.intent,i.target_id,
        m.x,m.z,m.world_minute AS motion_minute
        FROM world_entity e JOIN world_npc_state s ON s.entity_id=e.entity_id
        JOIN world_npc_intent i ON i.npc_id=e.entity_id
        LEFT JOIN world_npc_motion m ON m.npc_id=e.entity_id
        WHERE e.kind='npc' AND e.shard=$1 AND e.profile->>'generator'='cw-generated-v1' AND COALESCE(e.profile->>'lifeStatus','alive')<>'dead'
        AND s.world_minute=$2 AND i.world_minute=$2 ORDER BY e.npc_ordinal LIMIT 200`,[shard,minute]);
      const snapshot=new Map(rows.map(row=>[row.entity_id,row]));
      const position=row=>row&&row.motion_minute!==null&&row.motion_minute!==undefined&&
        Number(row.motion_minute)<minute&&validPos(row)?{x:row.x,z:row.z}:null;
      const states=[];
      for(const row of rows){
        if(row.motion_minute!==null&&row.motion_minute!==undefined&&Number(row.motion_minute)>=minute)continue;
        const targetRow=snapshot.get(row.target_id);
        // Only use same-shard positions from a previous tick (at most 5 world minutes old).
        const target=targetRow&&minute-Number(targetRow.motion_minute)<=5?position(targetRow):null;
        states.push({npc_id:row.entity_id,world_minute:minute,...stepNPC({ordinal:row.npc_ordinal,
          action:row.action,intent:row.intent,position:position(row),target,minute})});
      }
      let updated=0;
      if(states.length){
        const res=await db.query(`INSERT INTO world_npc_motion(npc_id,world_minute,x,z,activity)
          SELECT npc_id,world_minute,x,z,activity FROM jsonb_to_recordset($1::jsonb)
          AS r(npc_id text,world_minute bigint,x double precision,z double precision,activity text)
          ON CONFLICT(npc_id) DO UPDATE SET world_minute=EXCLUDED.world_minute,x=EXCLUDED.x,z=EXCLUDED.z,
          activity=EXCLUDED.activity,revision=world_npc_motion.revision+1
          WHERE world_npc_motion.world_minute<EXCLUDED.world_minute`,[JSON.stringify(states)]);
        updated=res.rowCount;
      }
      await db.query('COMMIT');
      return {shard,visited:rows.length,updated};
    }catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}
    finally{db.release();}
  }};
}
export function withNPCExecution(simulation,execution){
  return {async tickShard(shard,minute){
    const decision=await simulation.tickShard(shard,minute);
    const motion=await execution.tickShard(shard,minute);
    return {decision,motion};
  }};
}
