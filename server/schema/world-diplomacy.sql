-- Apply after world-justice.sql with writers stopped.
BEGIN;
CREATE TABLE world_diplomatic_relation (
 first_shard integer NOT NULL REFERENCES world_council(shard),
 second_shard integer NOT NULL REFERENCES world_council(shard),
 trust integer NOT NULL DEFAULT 0 CHECK(trust BETWEEN -100 AND 100),
 last_day bigint NOT NULL CHECK(last_day>=0),
 PRIMARY KEY(first_shard,second_shard), CHECK(first_shard<second_shard)
);
CREATE TABLE world_diplomatic_day (
 first_shard integer NOT NULL,
 second_shard integer NOT NULL,
 world_day bigint NOT NULL CHECK(world_day>=0),
 report jsonb NOT NULL CHECK(jsonb_typeof(report)='object'),
 PRIMARY KEY(first_shard,second_shard,world_day),
 FOREIGN KEY(first_shard,second_shard) REFERENCES world_diplomatic_relation(first_shard,second_shard)
);
COMMIT;
