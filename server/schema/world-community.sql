-- Apply after world-multigeneration.sql. Administrative districts, not physical maps.
BEGIN;
CREATE TABLE world_community_day (
 shard integer NOT NULL CHECK(shard BETWEEN 1 AND 119999),
 world_day bigint NOT NULL CHECK(world_day>=0),
 report jsonb NOT NULL CHECK(jsonb_typeof(report)='object'),
 PRIMARY KEY(shard,world_day)
);
CREATE TABLE world_residence_move (
 npc_id text NOT NULL REFERENCES world_entity(entity_id),
 world_day bigint NOT NULL CHECK(world_day>=0),
 from_district text NOT NULL CHECK(from_district IN ('market','fields','workshops','residences','watchpost','commons')),
 to_district text NOT NULL CHECK(to_district IN ('market','fields','workshops','residences','watchpost','commons')),
 PRIMARY KEY(npc_id,world_day),
 CHECK(from_district<>to_district)
);
CREATE INDEX world_residence_move_recent_idx ON world_residence_move(npc_id,world_day DESC);
COMMIT;
