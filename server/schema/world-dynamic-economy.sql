-- Apply after world-economy.sql. Existing balances remain intact.
BEGIN;
ALTER TABLE world_npc_economy ADD COLUMN material integer NOT NULL DEFAULT 2 CHECK(material BETWEEN 0 AND 1000);
CREATE TABLE world_market_hour (
 shard integer NOT NULL CHECK(shard BETWEEN 1 AND 119999),
 world_hour bigint NOT NULL CHECK(world_hour>=0),
 report jsonb NOT NULL CHECK(jsonb_typeof(report)='object'),
 PRIMARY KEY(shard,world_hour)
);
COMMIT;
