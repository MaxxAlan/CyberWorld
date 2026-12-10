-- Apply after world-family.sql. A slot is a location, not a historical identity.
BEGIN;
ALTER TABLE world_family_shard ADD COLUMN reuse_slots boolean NOT NULL DEFAULT false;
ALTER TABLE world_entity ADD COLUMN npc_generation integer NOT NULL DEFAULT 0 CHECK(npc_generation>=0);
ALTER TABLE world_entity DROP CONSTRAINT world_entity_npc_ordinal_key;
DO $migration$
DECLARE constraint_name text;
BEGIN
 SELECT conname INTO STRICT constraint_name FROM pg_constraint
 WHERE conrelid='world_entity'::regclass AND contype='c'
 AND pg_get_constraintdef(oid) LIKE '%npc_ordinal%' AND pg_get_constraintdef(oid) LIKE '%entity_id%';
 EXECUTE format('ALTER TABLE world_entity DROP CONSTRAINT %I',constraint_name);
END; $migration$;
ALTER TABLE world_entity ADD CONSTRAINT world_npc_address_check CHECK (
 (kind='npc' AND npc_ordinal IS NOT NULL AND npc_ordinal BETWEEN 0 AND 23999999 AND
 entity_id=CASE WHEN npc_generation=0 THEN 'cw:npc:'||lpad((npc_ordinal+1)::text,8,'0')
 ELSE 'cw:npc:g'||npc_generation::text||'-'||lpad((npc_ordinal+1)::text,8,'0') END
 AND (npc_generation=0 OR npc_ordinal>=200))
 OR (kind<>'npc' AND npc_ordinal IS NULL AND npc_generation=0));
CREATE UNIQUE INDEX world_npc_history_address_idx ON world_entity(npc_ordinal,npc_generation) WHERE kind='npc';
CREATE UNIQUE INDEX world_npc_live_slot_idx ON world_entity(npc_ordinal) WHERE kind='npc' AND COALESCE(profile->>'lifeStatus','alive')<>'dead';
CREATE INDEX world_npc_live_shard_idx ON world_entity(shard,npc_ordinal) WHERE kind='npc' AND COALESCE(profile->>'lifeStatus','alive')<>'dead';
CREATE OR REPLACE FUNCTION world_guard_family_slot() RETURNS trigger LANGUAGE plpgsql AS $population$
DECLARE lim integer; sid integer; reuse boolean; previous_generation integer; previous_status text;
BEGIN
 IF NEW.kind<>'npc' OR NEW.npc_ordinal IS NULL OR NEW.npc_ordinal<200 THEN RETURN NEW; END IF;
 sid := NEW.npc_ordinal / 200;
 PERFORM pg_advisory_xact_lock(1616,sid);
 SELECT founder_limit,reuse_slots INTO lim,reuse FROM world_family_shard WHERE shard=sid;
 IF NEW.npc_generation>0 THEN
   IF reuse IS DISTINCT FROM true OR NOT (NEW.profile ? 'bornHour') THEN RAISE EXCEPTION 'Generation allocation disabled'; END IF;
   SELECT npc_generation,profile->>'lifeStatus' INTO previous_generation,previous_status
   FROM world_entity WHERE kind='npc' AND npc_ordinal=NEW.npc_ordinal ORDER BY npc_generation DESC LIMIT 1;
   IF previous_status IS DISTINCT FROM 'dead' OR previous_generation IS NULL OR NEW.npc_generation::bigint<>previous_generation::bigint+1
      THEN RAISE EXCEPTION 'Invalid historical generation'; END IF;
 ELSIF lim IS NOT NULL AND NOT reuse AND NEW.npc_ordinal % 200 >= lim AND NOT (NEW.profile ? 'bornHour') THEN
   RAISE EXCEPTION 'Reserved family birth slot';
 END IF;
 RETURN NEW;
END; $population$;
CREATE FUNCTION world_guard_npc_history() RETURNS trigger LANGUAGE plpgsql AS $history$
BEGIN
 IF OLD.kind='npc' THEN
   IF TG_OP='DELETE' THEN RAISE EXCEPTION 'NPC history is immutable'; END IF;
   IF NEW.entity_id<>OLD.entity_id OR NEW.kind<>OLD.kind OR NEW.npc_ordinal IS DISTINCT FROM OLD.npc_ordinal
      OR NEW.npc_generation<>OLD.npc_generation OR (OLD.profile->>'lifeStatus'='dead' AND NEW.profile->>'lifeStatus' IS DISTINCT FROM 'dead')
      THEN RAISE EXCEPTION 'NPC identity or retirement is immutable'; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END; $history$;
CREATE TRIGGER world_npc_history_guard BEFORE UPDATE OR DELETE ON world_entity FOR EACH ROW EXECUTE FUNCTION world_guard_npc_history();
COMMIT;
