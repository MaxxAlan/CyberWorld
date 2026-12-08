-- Apply after world-infrastructure.sql with writers stopped.
BEGIN;
CREATE TABLE world_council (
 shard integer PRIMARY KEY CHECK(shard BETWEEN 1 AND 119999),
 steward_id text REFERENCES world_entity(entity_id),
 treasury integer NOT NULL DEFAULT 0 CHECK(treasury BETWEEN 0 AND 1000000000),
 elected_day bigint NOT NULL DEFAULT 0 CHECK(elected_day>=0),
 revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0)
);
CREATE TABLE world_council_day (
 shard integer NOT NULL REFERENCES world_council(shard),
 world_day bigint NOT NULL CHECK(world_day>=0),
 report jsonb NOT NULL CHECK(jsonb_typeof(report)='object'),
 PRIMARY KEY(shard,world_day)
);
COMMIT;
