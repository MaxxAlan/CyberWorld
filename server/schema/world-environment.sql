-- Apply after world-logistics.sql with writers stopped.
BEGIN;
CREATE TABLE world_environment_day (
 shard integer NOT NULL CHECK(shard BETWEEN 1 AND 119999),
 world_day bigint NOT NULL CHECK(world_day>=0),
 season text NOT NULL CHECK(season IN ('spring','summer','autumn','winter')),
 weather text NOT NULL CHECK(weather IN ('clear','rain','heat','cold','storm')),
 event text NOT NULL CHECK(event IN ('none','drought','flood','outbreak')),
 PRIMARY KEY(shard,world_day)
);
COMMIT;
