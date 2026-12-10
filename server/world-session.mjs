import {randomBytes,createHash} from 'node:crypto';
const digest = token => createHash('sha256').update(token).digest('hex');
const isPlayer = value => typeof value==='string' && /^cw:player:[A-Za-z0-9_-]{1,96}$/.test(value);
export function createSessionStore(pool) {
  if(typeof pool?.query!=='function') throw new TypeError('query pool required');
  return {
    // Trusted admin/account service only. Never expose directly to a client.
    async issue(playerId, ttlSeconds=3600) {
      if(!isPlayer(playerId) || !Number.isInteger(ttlSeconds) || ttlSeconds<60 || ttlSeconds>86400)
        throw new TypeError('invalid player or session TTL');
      const token=randomBytes(32).toString('base64url');
      const {rows}=await pool.query(
        "INSERT INTO world_session(token_digest,player_id,expires_at) SELECT $1,entity_id,clock_timestamp()+$3::integer*interval '1 second' FROM world_entity WHERE entity_id=$2 AND kind='player' RETURNING expires_at",
        [digest(token),playerId,ttlSeconds]);
      if(rows.length!==1) throw new Error('PLAYER_NOT_FOUND');
      return {token,expiresAt:new Date(rows[0].expires_at).getTime()};
    },
    async lookup(hash) {
      if(typeof hash!=='string'||! /^[0-9a-f]{64}$/.test(hash)) return null;
      const {rows}=await pool.query(
        "SELECT s.player_id,s.expires_at FROM world_session s JOIN world_entity e ON e.entity_id=s.player_id AND e.kind='player' WHERE token_digest=$1 AND revoked_at IS NULL AND expires_at>clock_timestamp()",[hash]);
      return rows.length?{playerId:rows[0].player_id,expiresAt:new Date(rows[0].expires_at).getTime(),revoked:false}:null;
    },
    async revoke(hash) {
      if(typeof hash!=='string'||! /^[0-9a-f]{64}$/.test(hash)) return false;
      const result=await pool.query('UPDATE world_session SET revoked_at=clock_timestamp() WHERE token_digest=$1 AND revoked_at IS NULL',[hash]);
      return result.rowCount===1;
    }
  };
}
// Ready rows are produced only by trusted simulation; no client endpoint writes them.
// Runs within the claim transaction after the player row lock.
export async function verifyStoredQuest(db,{playerId,issuerId,questId}) {
  const {rows}=await db.query(
    'SELECT ready_minute FROM world_quest_progress WHERE player_id=$1 AND issuer_id=$2 AND quest_id=$3 FOR UPDATE',
    [playerId,issuerId,questId]);
  if(rows.length!==1) return null;
  const minute=Number(rows[0].ready_minute);
  return Number.isSafeInteger(minute)&&minute>=0?minute:null;
}
