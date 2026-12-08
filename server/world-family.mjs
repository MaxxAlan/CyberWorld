import {loadAncestry,unrelated,birthBudget,MAX_CHILDREN,BIRTH_INTERVAL} from './world-generations.mjs';
import {parsePopulationAddress,generationAddress,nextPopulationSlot,readPopulationSlots,summarizePopulation} from './world-population.mjs';
const YEAR=8760;

export const MAX_UNIONS=4;
export const MAX_BIRTHS=2;
export function nextBirthSlot(shard,occupied,founderLimit=180){
  if(!Number.isInteger(shard)||shard<1||shard>=120000||!Number.isInteger(founderLimit)||founderLimit<2||founderLimit>198)
    throw new RangeError('invalid family shard');
  const used=new Set(occupied);
  for(let i=founderLimit;i<200;i++)if(!used.has(shard*200+i))return shard*200+i;
  return null;
}
export function eligiblePartner(row,{multigen=false}={}){
  return !!row&&parsePopulationAddress(row.npc_id)!==null&&Number.isInteger(row.age_hours)&&row.age_hours>=18*YEAR&&row.age_hours<46*YEAR&&
    row.health>=70&&row.hunger<60&&row.thirst<60&&row.illness<40&&(multigen||row.founder===true);
}
export function chooseUnions(rows,links,{multigen=false,ancestry=null}={}){
  if(!Array.isArray(rows)||rows.length>200||!Array.isArray(links)||links.length>40000)throw new RangeError('invalid family snapshot');
  const available=new Map(rows.filter(r=>eligiblePartner(r,{multigen})&&!r.union_member).map(r=>[r.npc_id,r]));
  const candidates=links.filter(l=>l.first_id<l.second_id&&available.has(l.first_id)&&available.has(l.second_id)&&l.score>=40&&l.reverse_score>=40&&(!multigen||unrelated(l.first_id,l.second_id,ancestry)))
    .sort((a,b)=>Math.min(b.score,b.reverse_score)-Math.min(a.score,a.reverse_score)||a.first_id.localeCompare(b.first_id)||a.second_id.localeCompare(b.second_id));
  const result=[];
  for(const l of candidates){
    if(result.length>=MAX_UNIONS)break;
    if(!available.has(l.first_id)||!available.has(l.second_id))continue;
    available.delete(l.first_id);available.delete(l.second_id);result.push({first_id:l.first_id,second_id:l.second_id});
  }
  return result;
}
export function birthFunding(first,second,{multigen=false}={}){
  if(!eligiblePartner(first,{multigen})||!eligiblePartner(second,{multigen})||first.npc_id===second.npc_id||
    ![first,second].every(r=>Number.isInteger(r.coin)&&r.coin>=10&&Number.isInteger(r.food)&&r.food>=4&&Number.isInteger(r.water)&&r.water>=3))return null;
  return {perParent:{coin:5,food:2,water:1},child:{coin:10,food:4,water:2}};
}
export function childProfile(ordinal,parent,hour,generation=0){
  return {generator:'cw-generated-v1',name:'Resident '+String(ordinal+1).padStart(8,'0')+(generation?' G'+generation:''),
    occupation:parent.occupation,district:parent.district,faction:parent.faction,goal:'grow-and-learn',scheduleOffset:0,bornHour:hour};
}
export function createNPCFamily(pool,{generateShard,multigen=false}={}){
  if(typeof pool?.connect!=='function'||typeof generateShard!=='function')throw new TypeError('pool and generator required');
  async function tx(shard,work){
    if(!Number.isInteger(shard)||shard<1||shard>=120000)throw new RangeError('invalid shard');
    const db=await pool.connect();
    try{await db.query('BEGIN');await db.query('SELECT pg_advisory_xact_lock($1::integer,$2::integer)',[1616,shard]);
      const result=await work(db);await db.query('COMMIT');return result;
    }catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}finally{db.release();}
  }
  return {
    async seedShard(shard){
      return tx(shard,async db=>{
        const existing=await db.query('SELECT entity_id FROM world_entity WHERE shard=$1 LIMIT 1',[shard]);
        if(existing.rows.length)throw Error('FAMILY_SHARD_NOT_EMPTY');
        await db.query('INSERT INTO world_family_shard(shard) VALUES($1)',[shard]);
        const founders=generateShard(shard).slice(0,180);
        const res=await db.query("INSERT INTO world_entity(entity_id,kind,npc_ordinal,profile) SELECT entity_id,'npc',npc_ordinal,profile FROM jsonb_to_recordset($1::jsonb) AS r(entity_id text,npc_ordinal integer,profile jsonb)",[JSON.stringify(founders)]);
        if(res.rowCount!==180)throw Error('FAMILY_SEED_CONFLICT');
        return {shard,founders:180,reserved:20};
      });
    },
    async enableReuse(shard){
      return tx(shard,async db=>{
        await db.query('INSERT INTO world_family_shard(shard,reuse_slots) VALUES($1,true) ON CONFLICT(shard) DO UPDATE SET reuse_slots=true',[shard]);
        return summarizePopulation(shard,await readPopulationSlots(db,shard));
      });
    },
    async population(shard){return tx(shard,async db=>summarizePopulation(shard,await readPopulationSlots(db,shard)));},
    async tickShard(shard,minute){
      if(!Number.isSafeInteger(minute)||minute<0)throw new RangeError('invalid minute');
      const day=Math.floor(minute/1440),hour=Math.floor(minute/60);
      return tx(shard,async db=>{
        const config=await db.query("SELECT founder_limit,COALESCE((to_jsonb(world_family_shard)->>'reuse_slots')::boolean,false) AS reuse_slots FROM world_family_shard WHERE shard=$1",[shard]);
        if(!config.rows.length)return {shard,unions:0,births:0,status:'not-enabled'};
        const tick=await db.query(`INSERT INTO world_family_tick(shard,last_day) VALUES($1,$2)
          ON CONFLICT(shard) DO UPDATE SET last_day=EXCLUDED.last_day WHERE world_family_tick.last_day<EXCLUDED.last_day`,[shard,day]);
        if(!tick.rowCount)return {shard,unions:0,births:0,status:'unchanged'};
        const {rows}=await db.query(`SELECT e.entity_id AS npc_id,e.npc_ordinal,e.profile,a.age_hours,a.illness,a.health,a.hunger,a.thirst,a.coin,a.food,a.water,
          NOT (e.profile ? 'bornHour') AS founder, m.npc_id IS NOT NULL AS union_member
          FROM world_entity e JOIN world_npc_economy a ON a.npc_id=e.entity_id
          LEFT JOIN world_family_member m ON m.npc_id=e.entity_id
          WHERE e.shard=$1 AND e.kind='npc' AND COALESCE(e.profile->>'lifeStatus','alive')<>'dead'
          ORDER BY e.npc_ordinal LIMIT 200`,[shard]);
        const byId=new Map(rows.map(r=>[r.npc_id,r]));
        const {rows:links}=await db.query(`SELECT a.npc_id AS first_id,a.subject_id AS second_id,a.score,b.score AS reverse_score
          FROM world_social_reputation a JOIN world_social_reputation b ON b.npc_id=a.subject_id AND b.subject_id=a.npc_id
          WHERE a.npc_id=ANY($1::text[]) AND a.subject_id=ANY($1::text[]) AND a.npc_id<a.subject_id AND a.score>=40 AND b.score>=40`,[[...byId.keys()]]);
        const advanced=multigen&&config.rows[0].reuse_slots===true;
        const ancestry=advanced?await loadAncestry(db,[...byId.keys()]):null;
        const unions=chooseUnions(rows,links,{multigen:advanced,ancestry});
        for(const p of unions){
          await db.query('INSERT INTO world_family_union(first_id,second_id,formed_day) VALUES($1,$2,$3)',[p.first_id,p.second_id,day]);
          await db.query('INSERT INTO world_family_member(npc_id,first_id,second_id) VALUES($1,$1,$2),($2,$1,$2)',[p.first_id,p.second_id]);
          await db.query("INSERT INTO world_relation(from_id,to_id,predicate) VALUES($1,$2,'partner'),($2,$1,'partner') ON CONFLICT DO NOTHING",[p.first_id,p.second_id]);
        }
        const reuse=config.rows[0].reuse_slots===true;
        const latest=reuse?await readPopulationSlots(db,shard):[];
        const occupied=reuse?[]:(await db.query('SELECT npc_ordinal FROM world_entity WHERE shard=$1 ORDER BY npc_ordinal LIMIT 200',[shard])).rows;
        const used=occupied.map(r=>r.npc_ordinal);
        const {rows:parents}=await db.query(`SELECT u.first_id,u.second_id FROM world_family_union u
          WHERE u.first_id=ANY($1::text[]) AND u.second_id=ANY($1::text[]) AND u.formed_day<=$2-30
          AND ${advanced?'(SELECT count(*) FROM world_family_birth b WHERE b.first_id=u.first_id AND b.second_id=u.second_id)<$3 AND NOT EXISTS(SELECT 1 FROM world_family_birth b WHERE b.first_id=u.first_id AND b.second_id=u.second_id AND b.born_day>$2-$4)':'NOT EXISTS(SELECT 1 FROM world_family_birth b WHERE b.first_id=u.first_id AND b.second_id=u.second_id)'}
          ORDER BY u.first_id,u.second_id`,advanced?[[...byId.keys()],day,MAX_CHILDREN,BIRTH_INTERVAL]:[[...byId.keys()],day]);
        const budget=advanced?birthBudget(summarizePopulation(shard,latest).living):MAX_BIRTHS;
        let births=0;
        for(const p of parents){
          if(births>=budget)break;
          const legacySlot=reuse?null:nextBirthSlot(shard,used,config.rows[0].founder_limit);
          const address=reuse?nextPopulationSlot(shard,latest):legacySlot===null?null:generationAddress(legacySlot);
          if(!address)break;
          const {ordinal,generation,id:childId}=address;
          const first=byId.get(p.first_id),second=byId.get(p.second_id);
          if(advanced&&!unrelated(p.first_id,p.second_id,ancestry))continue;
          const funding=birthFunding(first,second,{multigen:advanced});if(!funding)continue;
          if(reuse)await db.query("INSERT INTO world_entity(entity_id,kind,npc_ordinal,profile,npc_generation) VALUES($1,'npc',$2,$3::jsonb,$4)",[childId,ordinal,JSON.stringify(childProfile(ordinal,first.profile,hour,generation)),generation]);
          else await db.query("INSERT INTO world_entity(entity_id,kind,npc_ordinal,profile) VALUES($1,'npc',$2,$3::jsonb)",[childId,ordinal,JSON.stringify(childProfile(ordinal,first.profile,hour))]);
          const debit=await db.query('UPDATE world_npc_economy SET coin=coin-5,food=food-2,water=water-1,revision=revision+1 WHERE npc_id=ANY($1::text[]) AND coin>=10 AND food>=4 AND water>=3',[[p.first_id,p.second_id]]);
          if(debit.rowCount!==2)throw Error('BIRTH_FUNDING_CONFLICT');
          await db.query('INSERT INTO world_npc_economy(npc_id,coin,food,goods,material,hunger,health,energy,thirst,water,age_hours,illness,last_hour) VALUES($1,10,4,0,0,0,100,100,0,2,0,0,$2)',[childId,hour]);
          await db.query('INSERT INTO world_family_birth(child_id,first_id,second_id,born_day) VALUES($1,$2,$3,$4)',[childId,p.first_id,p.second_id,day]);
          await db.query("INSERT INTO world_relation(from_id,to_id,predicate) VALUES($1,$2,'child-of'),($1,$3,'child-of'),($2,$1,'parent-of'),($3,$1,'parent-of'),($2,$1,'heir'),($3,$1,'heir') ON CONFLICT DO NOTHING",[childId,p.first_id,p.second_id]);
          if(reuse){const previous=latest.findIndex(r=>r.npc_ordinal===ordinal);const living={npc_ordinal:ordinal,npc_generation:generation,dead:false};if(previous<0)latest.push(living);else latest[previous]=living;}
          else used.push(ordinal);
          births++;
        }
        return {shard,unions:unions.length,births,status:'complete'};
      });
    }
  };
}
export function withNPCFamily(simulation,family){return {async tickShard(shard,minute){
  const world=await simulation.tickShard(shard,minute);const population=await family.tickShard(shard,minute);return {world,population};
}};}
