-- Apply after world-motion.sql. Unordered pair cooldown; no player claims.
BEGIN;
CREATE TABLE world_npc_contact (
 first_id text NOT NULL REFERENCES world_entity(entity_id),
 second_id text NOT NULL REFERENCES world_entity(entity_id),
 last_minute bigint NOT NULL CHECK(last_minute BETWEEN 0 AND 9007199254740991),
 PRIMARY KEY(first_id,second_id),
 CHECK(first_id<second_id)
);
CREATE TABLE world_contact_tick (
 shard integer PRIMARY KEY CHECK(shard BETWEEN 1 AND 119999),
 last_minute bigint NOT NULL CHECK(last_minute BETWEEN 0 AND 9007199254740991)
);
COMMIT;
