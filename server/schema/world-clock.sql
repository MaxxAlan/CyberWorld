-- Apply after world-simulation.sql. A five-second real interval is one world minute.
BEGIN;
CREATE TABLE world_clock (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 origin_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 origin_minute bigint NOT NULL DEFAULT 480 CHECK(origin_minute >= 0),
 world_minute bigint NOT NULL DEFAULT 480 CHECK(world_minute BETWEEN origin_minute AND 9007199254740991)
);
INSERT INTO world_clock(singleton) VALUES(true);
COMMIT;
