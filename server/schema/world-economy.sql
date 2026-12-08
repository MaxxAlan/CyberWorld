-- Apply after world-contact.sql. All amounts are integer game units.
BEGIN;
CREATE TABLE world_npc_economy (
 npc_id text PRIMARY KEY REFERENCES world_entity(entity_id),
 coin integer NOT NULL CHECK(coin BETWEEN 0 AND 1000000),
 food integer NOT NULL CHECK(food BETWEEN 0 AND 1000),
 goods integer NOT NULL CHECK(goods BETWEEN 0 AND 1000),
 hunger integer NOT NULL CHECK(hunger BETWEEN 0 AND 100),
 last_hour bigint NOT NULL CHECK(last_hour>=0),
 revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0)
);
CREATE TABLE world_economy_tick (
 shard integer PRIMARY KEY CHECK(shard BETWEEN 1 AND 119999),
 last_hour bigint NOT NULL CHECK(last_hour>=0)
);
COMMIT;
