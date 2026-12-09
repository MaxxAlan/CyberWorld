// V1.07: PostgreSQL repository boundary. Requires a pg-compatible Pool.
const id = (v) => typeof v === 'string' && /^cw:[a-z]+:[A-Za-z0-9_-]{1,96}$/.test(v);
const uuid = (v) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const fail = (code) => Object.assign(new Error(code), {code});
const integer = (v) => Number.isSafeInteger(v) && v >= 0;
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
async function transaction(pool, work) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const result = await work(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    try { await db.query('ROLLBACK'); } catch {}
    throw error;
  } finally { db.release(); }
}
export function createWorldRepository(pool, {authorize, verifyQuest} = {}) {
  if (!pool?.connect || typeof authorize !== 'function' || typeof verifyQuest !== 'function')
    throw new TypeError('Pool and server-side authorization/quest verification required');
  async function allowed(principal, operation, target) {
    if (await authorize(principal, operation, target) !== true) throw fail('FORBIDDEN');
  }
  return {
    async loadShard(principal, shard) {
      if (!integer(shard) || shard >= 120000) throw fail('BAD_SHARD');
      await allowed(principal, 'read-shard', shard);
      return transaction(pool, async db => {
        const {rows} = await db.query(
          "SELECT entity_id, npc_ordinal, revision, profile FROM world_entity WHERE kind='npc' AND shard=$1 AND COALESCE(profile->>'lifeStatus','alive')<>'dead' ORDER BY npc_ordinal LIMIT 200", [shard]);
        return rows;
      });
    },
    // A single statement provides a consistent bounded graph projection.
    // No raw profile, player relationship, event or social memory leaves the DB.
    async loadShardKnowledge(principal, shard) {
      if (!integer(shard) || shard >= 120000) throw fail('BAD_SHARD');
      await allowed(principal, 'read-shard', shard);
      return transaction(pool, async db => {
        const {rows} = await db.query(`WITH living AS (
          SELECT entity_id,npc_ordinal,revision,profile->>'occupation' AS occupation
          FROM world_entity WHERE kind='npc' AND shard=$1
          AND COALESCE(profile->>'lifeStatus','alive')<>'dead'
          ORDER BY npc_ordinal,entity_id LIMIT 200
        ), relations AS (
          SELECT r.from_id,r.to_id,r.predicate FROM world_relation r
          JOIN living a ON a.entity_id=r.from_id JOIN living b ON b.entity_id=r.to_id
          WHERE r.predicate IN ('knows','partner','child-of','parent-of') AND r.from_id<>r.to_id
          ORDER BY r.from_id,r.predicate,r.to_id LIMIT 801
        ) SELECT COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'id',entity_id,'ordinal',npc_ordinal,'revision',revision::text,
          'occupation',CASE WHEN occupation IN ('guard','herbalist','smith','merchant','carpenter','farmer','scribe','cook','weaver') THEN occupation ELSE 'unknown' END
        ) ORDER BY npc_ordinal,entity_id) FROM living),'[]'::jsonb) AS entities,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('from',from_id,'to',to_id,'kind',predicate)
          ORDER BY from_id,predicate,to_id) FROM relations),'[]'::jsonb) AS relations`,[shard]);
        const row=rows[0];return {entities:row.entities,relations:row.relations.slice(0,800),truncated:row.relations.length>800};
      });
    },
    async updateProfile(principal, entityId, revision, profile) {
      if (!id(entityId) || !integer(revision) || !object(profile) || (Object.hasOwn(profile,'lifeStatus') || Object.hasOwn(profile,'bornHour'))) throw fail('BAD_PROFILE');
      const json = JSON.stringify(profile);
      if (json.length > 65536) throw fail('PROFILE_TOO_LARGE');
      await allowed(principal, 'update-profile', entityId);
      return transaction(pool, async db => {
        const {rows} = await db.query(
          `UPDATE world_entity SET profile=$3::jsonb || CASE WHEN profile ? 'bornHour' THEN jsonb_build_object('bornHour',profile->'bornHour') ELSE '{}'::jsonb END, revision=revision+1 WHERE entity_id=$1 AND revision=$2 AND COALESCE(profile->>'lifeStatus','alive')<>'dead' RETURNING revision`,
          [entityId, revision, json]);
        if (!rows.length) throw fail('REVISION_CONFLICT');
        return rows[0].revision;
      });
    },
    // playerId must come from authenticated server context, never a request body.
    // verifyQuest must check server-owned completion and return a trusted world minute.
    async claimQuest(principal, {playerId, issuerId, questId, eventId}) {
      if (!id(playerId) || !id(issuerId) || typeof questId !== 'string' ||
          !/^[A-Za-z0-9_-]{1,96}$/.test(questId) || !uuid(eventId)) throw fail('BAD_CLAIM');
      await allowed(principal, 'claim-quest', playerId);
      return transaction(pool, async db => {
        // Serialize claims for this player, including concurrent retries.
        const {rows: players} = await db.query(
          "SELECT entity_id FROM world_entity WHERE entity_id=$1 AND kind='player' FOR UPDATE", [playerId]);
        if (!players.length) throw fail('BAD_PLAYER');
        const {rows: issuers} = await db.query(
          "SELECT entity_id FROM world_entity WHERE entity_id=$1 AND kind='npc' AND COALESCE(profile->>'lifeStatus','alive')<>'dead'", [issuerId]);
        if (!issuers.length) throw fail('BAD_ISSUER');
        const keys = [playerId, issuerId, questId];
        const {rows: old} = await db.query(
          'SELECT event_id FROM world_quest_claim WHERE player_id=$1 AND issuer_id=$2 AND quest_id=$3', keys);
        if (old.length) return {claimed:false, eventId:old[0].event_id};
        const minute = await verifyQuest(db, {principal, playerId, issuerId, questId});
        if (!integer(minute)) throw fail('QUEST_NOT_READY');
        await db.query(
          "INSERT INTO world_event(event_id,subject_id,actor_id,kind,world_minute,payload) VALUES($1,$2,$3,'quest-claimed',$4,$5::jsonb)",
          [eventId, playerId, issuerId, minute, JSON.stringify({questId})]);
        await db.query('INSERT INTO world_quest_claim(player_id,issuer_id,quest_id,event_id) VALUES($1,$2,$3,$4)', [...keys,eventId]);
        // Ledger is authoritative. Do not issue an external reward from this response.
        return {claimed:true, eventId};
      });
    }
  };
}
