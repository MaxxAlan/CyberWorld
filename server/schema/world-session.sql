-- Apply after world-graph.sql. No public client may write these tables.
BEGIN;
CREATE TABLE world_session (
 token_digest text PRIMARY KEY CHECK (token_digest ~ '^[0-9a-f]{64}$'),
 player_id text NOT NULL REFERENCES world_entity(entity_id),
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz
);
CREATE INDEX world_session_expiry_idx ON world_session(expires_at);
CREATE INDEX world_session_player_idx ON world_session(player_id);
CREATE TABLE world_quest_progress (
 player_id text NOT NULL REFERENCES world_entity(entity_id),
 issuer_id text NOT NULL REFERENCES world_entity(entity_id),
 quest_id text NOT NULL CHECK (quest_id ~ '^[A-Za-z0-9_-]{1,96}$'),
 ready_minute bigint NOT NULL CHECK (ready_minute >= 0 AND ready_minute <= 9007199254740991),
 PRIMARY KEY(player_id,issuer_id,quest_id)
);
COMMIT;
