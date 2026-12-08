-- Apply after world-dynamic-economy.sql. Existing economic balances are preserved.
BEGIN;
ALTER TABLE world_npc_economy
 ADD COLUMN health integer NOT NULL DEFAULT 100 CHECK(health BETWEEN 0 AND 100),
 ADD COLUMN energy integer NOT NULL DEFAULT 100 CHECK(energy BETWEEN 0 AND 100),
 ADD COLUMN thirst integer NOT NULL DEFAULT 0 CHECK(thirst BETWEEN 0 AND 100),
 ADD COLUMN water integer NOT NULL DEFAULT 4 CHECK(water BETWEEN 0 AND 10);
COMMIT;
