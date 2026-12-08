-- Apply after world-construction.sql with writers stopped.
BEGIN;
ALTER TABLE world_settlement_building
 ADD COLUMN condition integer NOT NULL DEFAULT 100 CHECK(condition BETWEEN 0 AND 100),
 ADD COLUMN serviced_day bigint CHECK(serviced_day>=0);
COMMIT;
