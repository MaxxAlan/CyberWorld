import {parsePopulationAddress} from './world-population.mjs';
// Trusted simulation boundary; never accept an unverified event from a client.
const weights=Object.freeze({help:8,trade:2,insult:-4,attack:-15});

const entity=/^cw:(npc|player):[A-Za-z0-9_-]{1,96}$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const SOCIAL_MEMORY_LIMIT=64;
export const SOCIAL_FANOUT=4;
export function validateSocialEvent(event){
  if(!event||typeof event.eventId!=='string'||!uuid.test(event.eventId)||
    typeof event.npcId!=='string'||!parsePopulationAddress(event.npcId)||
    typeof event.subjectId!=='string'||!entity.test(event.subjectId)||event.subjectId===event.npcId||
    !Object.hasOwn(weights,event.action)||!Number.isSafeInteger(event.minute)||event.minute<0)
    throw new TypeError('invalid social event');
  return weights[event.action];
}
export function socialDisposition(score){
  if(!Number.isInteger(score)||score< -100||score>100)throw new RangeError('invalid score');
  return score>=40?'trusted':score>=10?'friendly':score<=-40?'hostile':score<=-10?'wary':'neutral';
}
export function chooseWitnesses(npcId,subjectId,neighbors){
  return [...new Set(neighbors.filter(x=>typeof x==='string'&&parsePopulationAddress(x)!==null&&x!==npcId&&x!==subjectId))]
    .sort().slice(0,SOCIAL_FANOUT);
}
export function createWorldSocial(pool){
  if(typeof pool?.connect!=='function')throw new TypeError('database pool required');
  return {
    async record(event){
      const weight=validateSocialEvent(event);
      const {npcId,subjectId,eventId,minute,action}=event;
      const db=await pool.connect();
      try{
        await db.query('BEGIN');
        const {rows:neighbors}=await db.query(
          "SELECT r.to_id FROM world_relation r JOIN world_entity e ON e.entity_id=r.to_id AND e.kind='npc' AND COALESCE(e.profile->>'lifeStatus','alive')<>'dead' WHERE r.from_id=$1 AND r.predicate='knows' AND r.to_id<>$1 AND r.to_id<>$2 ORDER BY r.to_id LIMIT 4",[npcId,subjectId]);
        const heard=chooseWitnesses(npcId,subjectId,neighbors.map(x=>x.to_id));
        const recipients=[npcId,...heard].sort();
        // Consistent lock order serializes memory trimming and reputation changes.
        const {rows:locked}=await db.query(
          "SELECT entity_id,kind FROM world_entity WHERE entity_id=ANY($1::text[]) AND COALESCE(profile->>'lifeStatus','alive')<>'dead' ORDER BY entity_id FOR UPDATE",[...new Set([...recipients,subjectId])]);
        const kinds=new Map(locked.map(x=>[x.entity_id,x.kind]));
        if(recipients.some(id=>kinds.get(id)!=='npc')||!['npc','player'].includes(kinds.get(subjectId)))
          throw new Error('SOCIAL_ENTITY_MISSING');
        const inserted=await db.query(
          "INSERT INTO world_event(event_id,subject_id,actor_id,kind,world_minute,payload) VALUES($1,$2,$3,'social',$4,$5::jsonb) ON CONFLICT(event_id) DO NOTHING",
          [eventId,npcId,subjectId,minute,JSON.stringify({action})]);
        if(!inserted.rowCount){
          // An event UUID must not be reused with different content.
          const {rows}=await db.query('SELECT subject_id,actor_id,kind,world_minute,payload FROM world_event WHERE event_id=$1',[eventId]);
          const old=rows[0];
          if(!old||old.subject_id!==npcId||old.actor_id!==subjectId||old.kind!=='social'||
            Number(old.world_minute)!==minute||old.payload?.action!==action)throw new Error('SOCIAL_EVENT_CONFLICT');
          await db.query('COMMIT');
          return {recorded:false,heard:0};
        }
        await db.query(
          'INSERT INTO world_social_memory(npc_id,event_id,subject_id,world_minute,source) SELECT id,$2,$3,$4,CASE WHEN id=$5 THEN \'direct\' ELSE \'heard\' END FROM unnest($1::text[]) AS t(id)',
          [recipients,eventId,subjectId,minute,npcId]);
        // Reputation changes only with direct evidence, never hearsay.
        await db.query(
          'INSERT INTO world_social_reputation(npc_id,subject_id,score) VALUES($1,$2,$3) ON CONFLICT(npc_id,subject_id) DO UPDATE SET score=GREATEST(-100,LEAST(100,world_social_reputation.score+EXCLUDED.score))',
          [npcId,subjectId,weight]);
        for(const id of recipients)await db.query(
          'DELETE FROM world_social_memory WHERE npc_id=$1 AND event_id IN (SELECT event_id FROM world_social_memory WHERE npc_id=$1 ORDER BY world_minute DESC,event_id DESC OFFSET $2)',
          [id,SOCIAL_MEMORY_LIMIT]);
        await db.query('COMMIT');
        return {recorded:true,heard:heard.length};
      }catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}
      finally{db.release();}
    }
  };
}
