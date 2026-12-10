-- Apply after world-governance.sql with writers stopped.
BEGIN;
CREATE TABLE world_justice_case (
 event_id uuid PRIMARY KEY REFERENCES world_event(event_id),
 shard integer NOT NULL CHECK(shard BETWEEN 1 AND 119999),
 victim_id text NOT NULL REFERENCES world_entity(entity_id),
 offender_id text NOT NULL REFERENCES world_entity(entity_id),
 guard_id text REFERENCES world_entity(entity_id),
 steward_id text REFERENCES world_entity(entity_id),
 decided_minute bigint NOT NULL CHECK(decided_minute>=0),
 verdict text NOT NULL CHECK(verdict IN ('liable','dismissed')),
 reason text NOT NULL CHECK(reason IN ('verified-attack','no-direct-evidence','offender-unavailable','victim-unavailable','minor-offender')),
 compensation integer NOT NULL CHECK(compensation BETWEEN 0 AND 10),
 CHECK(victim_id<>offender_id),
 CHECK((verdict='liable' AND reason='verified-attack' AND guard_id IS NOT NULL AND steward_id IS NOT NULL) OR
       (verdict='dismissed' AND reason<>'verified-attack' AND compensation=0))
);
CREATE INDEX world_justice_shard_idx ON world_justice_case(shard,decided_minute DESC);
CREATE INDEX world_attack_event_idx ON world_event(subject_id,world_minute,event_id)
 WHERE kind='social' AND payload->>'action'='attack';
COMMIT;
