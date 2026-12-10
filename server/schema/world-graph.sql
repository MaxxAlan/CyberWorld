-- PostgreSQL reference schema. Run as a migration in an empty development
-- database; no production connection or credentials are included.
BEGIN;
CREATE TABLE world_entity (
 entity_id text PRIMARY KEY,
 kind text NOT NULL CHECK (kind IN ('npc','player','monster','place','faction')),
 npc_ordinal integer UNIQUE,
 shard integer GENERATED ALWAYS AS (npc_ordinal / 200) STORED,
 revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
 profile jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(profile) = 'object'),
 CHECK ((kind = 'npc' AND npc_ordinal IS NOT NULL AND npc_ordinal >= 0 AND npc_ordinal < 24000000
   AND entity_id = 'cw:npc:' || lpad((npc_ordinal + 1)::text,8,'0'))
   OR (kind <> 'npc' AND npc_ordinal IS NULL))
);
CREATE INDEX world_entity_shard_idx ON world_entity(shard,npc_ordinal) WHERE kind = 'npc';
CREATE TABLE world_relation (
 from_id text NOT NULL REFERENCES world_entity(entity_id),
 to_id text NOT NULL REFERENCES world_entity(entity_id),
 predicate text NOT NULL CHECK (length(predicate) BETWEEN 1 AND 64),
 revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
 PRIMARY KEY (from_id,predicate,to_id)
);
CREATE INDEX world_relation_reverse_idx ON world_relation(to_id,predicate,from_id);
CREATE TABLE world_event (
 event_id uuid PRIMARY KEY,
 subject_id text NOT NULL REFERENCES world_entity(entity_id),
 actor_id text REFERENCES world_entity(entity_id),
 kind text NOT NULL CHECK (length(kind) BETWEEN 1 AND 64),
 world_minute bigint NOT NULL CHECK (world_minute >= 0),
 payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object')
);
CREATE INDEX world_event_subject_time_idx ON world_event(subject_id,world_minute DESC,event_id);
CREATE TABLE world_quest_claim (
 player_id text NOT NULL REFERENCES world_entity(entity_id),
 issuer_id text NOT NULL REFERENCES world_entity(entity_id),
 quest_id text NOT NULL,
 event_id uuid NOT NULL UNIQUE REFERENCES world_event(event_id),
 PRIMARY KEY(player_id,issuer_id,quest_id)
);
COMMIT;
-- Service contract: verify entity kinds and authorization server-side.
-- A claim event and claim row must commit in the same transaction; only
-- successful inserts grant a reward. Update revisions with compare-and-swap.
-- The index is logical sharding, not physical table partitioning.
