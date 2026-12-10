-- Apply after world-education.sql with writers stopped.
BEGIN;
CREATE TABLE world_shard_technology (
 shard integer NOT NULL CHECK(shard BETWEEN 1 AND 119999),
 technology text NOT NULL CHECK(technology IN ('crop-rotation','water-management','precision-crafting')),
 progress integer NOT NULL CHECK(progress BETWEEN 0 AND 1000),
 unlocked_hour bigint CHECK(unlocked_hour>=0),
 last_hour bigint NOT NULL CHECK(last_hour>=0),
 PRIMARY KEY(shard,technology),
 CHECK(unlocked_hour IS NULL OR unlocked_hour<=last_hour)
);
COMMIT;
