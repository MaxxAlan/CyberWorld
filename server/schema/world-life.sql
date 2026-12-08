-- Apply after world-survival.sql. Birth allocation is intentionally separate.
BEGIN;
ALTER TABLE world_npc_economy
 ADD COLUMN age_hours integer NOT NULL DEFAULT 0 CHECK(age_hours BETWEEN 0 AND 1051200),
 ADD COLUMN illness integer NOT NULL DEFAULT 0 CHECK(illness BETWEEN 0 AND 100);
CREATE TABLE world_npc_death (
 npc_id text PRIMARY KEY REFERENCES world_entity(entity_id),
 world_hour bigint NOT NULL CHECK(world_hour>=0),
 cause text NOT NULL CHECK(cause IN ('deprivation','illness','age')),
 heir_id text REFERENCES world_entity(entity_id),
 transferred jsonb NOT NULL CHECK(jsonb_typeof(transferred)='object'),
 CHECK(heir_id IS NULL OR heir_id<>npc_id)
);
COMMIT;
