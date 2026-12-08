-- Apply after world-decision.sql. Coordinates are local to a synthetic shard.
BEGIN;
CREATE TABLE world_npc_motion (
 npc_id text PRIMARY KEY REFERENCES world_entity(entity_id),
 world_minute bigint NOT NULL CHECK(world_minute BETWEEN 0 AND 9007199254740991),
 x double precision NOT NULL CHECK(x BETWEEN 0 AND 40),
 z double precision NOT NULL CHECK(z BETWEEN 0 AND 40),
 activity text NOT NULL CHECK(activity IN ('travel','routine','retreat','approach','contact-ready','alert','investigate','wait-target')),
 revision bigint NOT NULL DEFAULT 0 CHECK(revision >= 0)
);
COMMIT;
