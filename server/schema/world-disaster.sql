-- Apply after world-environment.sql with writers stopped.
BEGIN;
CREATE TABLE world_disaster_hour (
 shard integer NOT NULL REFERENCES world_council(shard),
 world_hour bigint NOT NULL CHECK(world_hour>=0),
 report jsonb NOT NULL CHECK(jsonb_typeof(report)='object'),
 PRIMARY KEY(shard,world_hour)
);
COMMIT;
