-- Apply after world-graph.sql and world-session.sql.
BEGIN;
CREATE TABLE world_npc_state (
 entity_id text PRIMARY KEY REFERENCES world_entity(entity_id),
 world_minute bigint NOT NULL CHECK(world_minute BETWEEN 0 AND 9007199254740991),
 action text NOT NULL CHECK(action IN ('rest','prepare','work','meal','social','patrol','watch')),
 revision bigint NOT NULL DEFAULT 0 CHECK(revision >= 0)
);
COMMIT;
