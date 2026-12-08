-- Apply after world-healthcare.sql with writers stopped.
BEGIN;
ALTER TABLE world_settlement_building DROP CONSTRAINT world_settlement_building_kind_check;
ALTER TABLE world_settlement_building ADD CONSTRAINT world_settlement_building_kind_check CHECK(kind IN ('house','farm','workshop','well','hall','clinic','school'));
CREATE TABLE world_npc_skill (
 npc_id text PRIMARY KEY REFERENCES world_entity(entity_id),
 literacy integer NOT NULL CHECK(literacy BETWEEN 0 AND 100),
 profession text NOT NULL CHECK(profession IN ('farmer','cook','herbalist','smith','carpenter','weaver','scribe','merchant','guard')),
 experience integer NOT NULL CHECK(experience BETWEEN 0 AND 10000),
 last_hour bigint NOT NULL CHECK(last_hour>=0)
);
COMMIT;
