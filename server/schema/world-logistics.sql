-- Apply after world-diplomacy.sql with writers stopped.
BEGIN;
CREATE TABLE world_logistics_shipment (
 first_shard integer NOT NULL,
 second_shard integer NOT NULL,
 dispatch_day bigint NOT NULL,
 destination integer NOT NULL REFERENCES world_council(shard),
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 16),
 dispatched_minute bigint NOT NULL CHECK(dispatched_minute>=0),
 arrival_minute bigint NOT NULL CHECK(arrival_minute>dispatched_minute AND arrival_minute<=9007199254740991),
 delivered_minute bigint CHECK(delivered_minute>=arrival_minute),
 PRIMARY KEY(first_shard,second_shard,dispatch_day,destination),
 FOREIGN KEY(first_shard,second_shard,dispatch_day) REFERENCES world_diplomatic_day(first_shard,second_shard,world_day),
 CHECK(destination IN (first_shard,second_shard))
);
CREATE INDEX world_logistics_due_idx ON world_logistics_shipment(destination,arrival_minute,first_shard,second_shard,dispatch_day) WHERE delivered_minute IS NULL;
CREATE TABLE world_food_warehouse (
 shard integer PRIMARY KEY REFERENCES world_council(shard),
 food bigint NOT NULL DEFAULT 0 CHECK(food BETWEEN 0 AND 1000000000)
);
CREATE TABLE world_warehouse_tick (
 shard integer PRIMARY KEY REFERENCES world_council(shard),
 last_minute bigint NOT NULL CHECK(last_minute>=0)
);
CREATE TABLE world_warehouse_report (
 shard integer NOT NULL REFERENCES world_council(shard),
 world_minute bigint NOT NULL CHECK(world_minute>=0),
 report jsonb NOT NULL CHECK(jsonb_typeof(report)='object'),
 PRIMARY KEY(shard,world_minute)
);
COMMIT;
