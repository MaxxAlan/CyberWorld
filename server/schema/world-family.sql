-- Apply after world-life.sql. Historical addresses remain unique forever.
BEGIN;
CREATE TABLE world_family_shard (
 shard integer PRIMARY KEY CHECK(shard BETWEEN 1 AND 119999),
 founder_limit integer NOT NULL DEFAULT 180 CHECK(founder_limit BETWEEN 2 AND 198)
);
CREATE TABLE world_family_union (
 first_id text NOT NULL REFERENCES world_entity(entity_id),
 second_id text NOT NULL REFERENCES world_entity(entity_id),
 formed_day bigint NOT NULL CHECK(formed_day>=0),
 PRIMARY KEY(first_id,second_id), CHECK(first_id<second_id)
);
CREATE TABLE world_family_member (
 npc_id text PRIMARY KEY REFERENCES world_entity(entity_id),
 first_id text NOT NULL, second_id text NOT NULL,
 FOREIGN KEY(first_id,second_id) REFERENCES world_family_union(first_id,second_id),
 CHECK(npc_id=first_id OR npc_id=second_id)
);
CREATE TABLE world_family_birth (
 child_id text PRIMARY KEY REFERENCES world_entity(entity_id),
 first_id text NOT NULL, second_id text NOT NULL,
 born_day bigint NOT NULL CHECK(born_day>=0),
 FOREIGN KEY(first_id,second_id) REFERENCES world_family_union(first_id,second_id),
 UNIQUE(first_id,second_id),
 CHECK(child_id<>first_id AND child_id<>second_id)
);
CREATE TABLE world_family_tick (
 shard integer PRIMARY KEY CHECK(shard BETWEEN 1 AND 119999),
 last_day bigint NOT NULL CHECK(last_day>=0)
);
-- Prevent normal full-shard generation from occupying reserved birth addresses.
CREATE FUNCTION world_guard_family_slot() RETURNS trigger LANGUAGE plpgsql AS $family$
DECLARE lim integer; sid integer;
BEGIN
 IF NEW.kind <> 'npc' OR NEW.npc_ordinal IS NULL OR NEW.npc_ordinal<200 THEN RETURN NEW; END IF;
 sid := NEW.npc_ordinal / 200;
 PERFORM pg_advisory_xact_lock(1616,sid);
 SELECT founder_limit INTO lim FROM world_family_shard WHERE shard=sid;
 IF lim IS NOT NULL AND NEW.npc_ordinal % 200 >= lim AND NOT (NEW.profile ? 'bornHour') THEN
   RAISE EXCEPTION 'Reserved family birth slot';
 END IF;
 RETURN NEW;
END; $family$;
CREATE TRIGGER world_family_slot_guard BEFORE INSERT ON world_entity
 FOR EACH ROW EXECUTE FUNCTION world_guard_family_slot();
COMMIT;
