-- Apply after world-community.sql. Abstract infrastructure, not rendered meshes.
BEGIN;
CREATE TABLE world_settlement_building (
 shard integer NOT NULL CHECK(shard BETWEEN 1 AND 119999),
 kind text NOT NULL CHECK(kind IN ('house','farm','workshop','well','hall')),
 slot integer NOT NULL CHECK(slot BETWEEN 1 AND 50),
 built_day bigint NOT NULL CHECK(built_day>=0),
 PRIMARY KEY(shard,kind,slot)
);
CREATE TABLE world_construction_day (
 shard integer NOT NULL CHECK(shard BETWEEN 1 AND 119999),
 world_day bigint NOT NULL CHECK(world_day>=0),
 report jsonb NOT NULL CHECK(jsonb_typeof(report)='object'),
 PRIMARY KEY(shard,world_day)
);
COMMIT;
