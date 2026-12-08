-- Apply after world-research.sql with writers stopped.
BEGIN;
CREATE TABLE world_knowledge_exchange_day (
 first_shard integer NOT NULL,
 second_shard integer NOT NULL,
 world_day bigint NOT NULL CHECK(world_day>=0),
 world_hour bigint NOT NULL CHECK(world_hour>=0 AND world_hour/24=world_day),
 report jsonb NOT NULL CHECK(jsonb_typeof(report)='object'),
 PRIMARY KEY(first_shard,second_shard,world_day),
 FOREIGN KEY(first_shard,second_shard) REFERENCES world_diplomatic_relation(first_shard,second_shard),
 CHECK(first_shard<second_shard)
);
COMMIT;
