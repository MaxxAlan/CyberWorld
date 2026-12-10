-- Apply after world-disaster.sql with writers stopped.
BEGIN;
ALTER TABLE world_settlement_building DROP CONSTRAINT world_settlement_building_kind_check;
ALTER TABLE world_settlement_building ADD CONSTRAINT world_settlement_building_kind_check CHECK(kind IN ('house','farm','workshop','well','hall','clinic'));
COMMIT;
