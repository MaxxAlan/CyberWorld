-- Apply after world-population.sql with writers stopped.
BEGIN;
ALTER TABLE world_family_birth DROP CONSTRAINT world_family_birth_first_id_second_id_key;
CREATE INDEX world_family_birth_parents_idx ON world_family_birth(first_id,second_id,born_day DESC);
CREATE INDEX world_family_birth_first_parent_idx ON world_family_birth(first_id);
CREATE INDEX world_family_birth_second_parent_idx ON world_family_birth(second_id);
-- Existing family unions remain permanent historical records.
COMMIT;
