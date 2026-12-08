-- Apply after world-clock.sql. Trusted simulation writes only.
BEGIN;
CREATE TABLE world_social_memory (
 npc_id text NOT NULL REFERENCES world_entity(entity_id),
 event_id uuid NOT NULL REFERENCES world_event(event_id),
 subject_id text NOT NULL REFERENCES world_entity(entity_id),
 world_minute bigint NOT NULL CHECK(world_minute BETWEEN 0 AND 9007199254740991),
 source text NOT NULL CHECK(source IN ('direct','heard')),
 PRIMARY KEY(npc_id,event_id)
);
CREATE INDEX world_social_memory_recent_idx ON world_social_memory(npc_id,world_minute DESC,event_id DESC);
CREATE TABLE world_social_reputation (
 npc_id text NOT NULL REFERENCES world_entity(entity_id),
 subject_id text NOT NULL REFERENCES world_entity(entity_id),
 score integer NOT NULL CHECK(score BETWEEN -100 AND 100),
 PRIMARY KEY(npc_id,subject_id),
 CHECK(npc_id<>subject_id)
);
COMMIT;
