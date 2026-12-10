-- Apply after world-social.sql. Intent is not an executed action.
BEGIN;
CREATE TABLE world_npc_intent (
 npc_id text PRIMARY KEY REFERENCES world_entity(entity_id),
 target_id text REFERENCES world_entity(entity_id),
 world_minute bigint NOT NULL CHECK(world_minute BETWEEN 0 AND 9007199254740991),
 intent text NOT NULL CHECK(intent IN ('routine','avoid','alert-guard','offer-help','socialize','investigate')),
 reason text NOT NULL CHECK(reason IN ('schedule','direct-threat','direct-trust','acquaintance','heard-threat')),
 CHECK((intent='routine' AND target_id IS NULL) OR (intent<>'routine' AND target_id IS NOT NULL AND target_id<>npc_id))
);
COMMIT;
