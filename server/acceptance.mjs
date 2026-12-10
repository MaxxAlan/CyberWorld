import pg from 'pg';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {randomBytes,createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {WORLD_MIGRATIONS} from './migration-manifest.mjs';
import {createWorldSimulation,generateNPCShard} from './world-simulation.mjs';
import {createShardScheduler,materializeAcquaintances} from './world-scheduler.mjs';
import {createNPCDecisionEngine,withNPCDecisions} from './world-decision.mjs';
import {createNPCExecutionEngine,withNPCExecution} from './world-execution.mjs';
import {createNPCInteractionEngine,withNPCInteractions} from './world-interaction.mjs';
import {createNPCEconomy,withNPCEconomy} from './world-economy.mjs';
import {createNPCFamily,withNPCFamily} from './world-family.mjs';
import {createCommunityEngine,withCommunity} from './world-community.mjs';
import {createConstructionEngine,withConstruction} from './world-construction.mjs';
import {createGovernanceEngine,withGovernance} from './world-governance.mjs';
import {createJusticeEngine,withJustice} from './world-justice.mjs';
import {createDisasterEngine,withDisasterResponse} from './world-disaster.mjs';
import {createDiplomacyEngine,settleDiplomacy} from './world-diplomacy.mjs';
import {createLogisticsEngine,settleLogistics} from './world-logistics.mjs';
import {createKnowledgeExchange,settleKnowledgeExchange} from './world-knowledge-exchange.mjs';
const url=process.env.WORLD_TEST_DATABASE_URL;
if(!url)throw Error('WORLD_TEST_DATABASE_URL for a disposable PostgreSQL database is required');
const hours=Number(process.env.WORLD_ACCEPTANCE_HOURS??72);
if(!Number.isInteger(hours)||hours<2||hours>720)throw Error('WORLD_ACCEPTANCE_HOURS must be 2..720');
const schema='cw_accept_'+randomBytes(8).toString('hex');
const admin=new pg.Pool({connectionString:url,max:1,connectionTimeoutMillis:5000});
let pool,created=false;
const scalar=async(sql,params=[])=>Number((await pool.query(sql,params)).rows[0].n);
const fingerprint=async()=>{
 const {rows}=await pool.query("SELECT tablename FROM pg_tables WHERE schemaname=$1 ORDER BY tablename",[schema]);
 const hash=createHash('sha256');
 for(const {tablename} of rows){
  assert.match(tablename,/^world_[a-z_]+$/);
  const {rows:[result]}=await pool.query('SELECT md5(COALESCE(string_agg(v,\'\' ORDER BY v),\'\')) AS digest FROM (SELECT to_jsonb(t)::text AS v FROM "'+tablename+'" t) x');
  hash.update(tablename+':'+result.digest+';');
 }
 return hash.digest('hex');
};
try{
 await admin.query('CREATE SCHEMA "'+schema+'"');created=true;
 // Dedicated schema, never delete or modify existing application tables.
 pool=new pg.Pool({connectionString:url,options:'-c search_path='+schema,max:3,connectionTimeoutMillis:5000,statement_timeout:30000});
 const files=(await readdir(new URL('./schema/',import.meta.url))).filter(n=>n.endsWith('.sql')).sort();
 assert.deepEqual([...WORLD_MIGRATIONS].sort(),files,'manifest must cover every SQL migration exactly once');
 for(const name of WORLD_MIGRATIONS){
  const db=await pool.connect();
  try{await db.query(await readFile(new URL('./schema/'+name,import.meta.url),'utf8'));}
  catch(e){await db.query('ROLLBACK');throw Error('Migration failed: '+name,{cause:e});}
  finally{db.release();}
  console.log(JSON.stringify({migration:name,status:'PASS'}));
 }
 const shards=[1,2];
 const base=createWorldSimulation(pool,{survival:true});
 const family=createNPCFamily(pool,{generateShard:generateNPCShard,multigen:true});
 for(const shard of shards){
  assert.equal((await family.seedShard(shard)).founders,180);
  await family.enableReuse(shard);await materializeAcquaintances(pool,shard);
 }
 const decisions=withNPCDecisions(base,createNPCDecisionEngine(pool));
 const motion=withNPCExecution(decisions,createNPCExecutionEngine(pool));
 const social=withNPCInteractions(motion,createNPCInteractionEngine(pool));
 const economy=withNPCEconomy(social,createNPCEconomy(pool,{dynamic:true,survival:true,life:true,multigen:true,infrastructure:true,environment:true,healthcare:true,education:true,research:true}));
 const families=withNPCFamily(economy,family);
 const community=withCommunity(families,createCommunityEngine(pool));
 const construction=withConstruction(community,createConstructionEngine(pool,{healthcare:true,education:true}));
 const civic=withGovernance(construction,createGovernanceEngine(pool));
 const justice=withJustice(civic,createJusticeEngine(pool));
 const simulation=withDisasterResponse(justice,createDisasterEngine(pool));
 const transport=createLogisticsEngine(pool,{reserveManaged:true});
 const diplomacy=createDiplomacyEngine(pool,{travelMinutes:60});
 const knowledge=createKnowledgeExchange(pool);
 const afterTick=async(active,minute)=>({
  deliveries:await settleLogistics(transport,active,minute),
  trades:await settleDiplomacy(diplomacy,active,minute),
  knowledge:await settleKnowledgeExchange(knowledge,active,minute)
 });
 let minute=480;
 const scheduler=createShardScheduler({readMinute:async()=>minute,simulation,shards,afterTick});
 const durations=[];
 for(let i=0;i<hours;i++){
  minute=480+i*60;
  const start=performance.now();
  const result=await scheduler.runOnce();
  durations.push(performance.now()-start);
  assert.equal(result.status,'complete');
  assert.equal(result.results.length,2);
  assert.equal(await scalar("SELECT count(*) AS n FROM (SELECT npc_ordinal FROM world_entity WHERE kind='npc' AND COALESCE(profile->>'lifeStatus','alive')<>'dead' GROUP BY npc_ordinal HAVING count(*)>1) x"),0);
  assert.equal(await scalar("SELECT count(*) AS n FROM (SELECT shard FROM world_entity WHERE kind='npc' AND COALESCE(profile->>'lifeStatus','alive')<>'dead' GROUP BY shard HAVING count(*)>200) x"),0);
 }
 // Restart the scheduler, not just its in-memory guard, at the same minute.
 const before=await fingerprint();
 const replay=createShardScheduler({readMinute:async()=>minute,simulation,shards,afterTick});
 assert.equal((await replay.runOnce()).status,'complete');
 assert.equal(await fingerprint(),before,'persistent replay must leave every table unchanged');
 // Exercise DB-level historical identity guard in a separate unused shard.
 await family.seedShard(3);await family.enableReuse(3);
 const original='cw:npc:00000601',child='cw:npc:g1-00000601';
 await assert.rejects(()=>pool.query("INSERT INTO world_entity(entity_id,kind,npc_ordinal,npc_generation,profile) VALUES($1,'npc',600,1,'{\"bornHour\":1}'::jsonb)",[child]));
 await pool.query("UPDATE world_entity SET profile=jsonb_set(profile,'{lifeStatus}','\"dead\"'::jsonb) WHERE entity_id=$1",[original]);
 await pool.query("INSERT INTO world_entity(entity_id,kind,npc_ordinal,npc_generation,profile) VALUES($1,'npc',600,1,'{\"bornHour\":1}'::jsonb)",[child]);
 await assert.rejects(()=>pool.query("UPDATE world_entity SET profile=profile-'lifeStatus' WHERE entity_id=$1",[original]));
 await assert.rejects(()=>pool.query('DELETE FROM world_entity WHERE entity_id=$1',[original]));
 assert.equal((await family.population(3)).living,180);
 const living=await scalar("SELECT count(*) AS n FROM world_entity WHERE shard IN (1,2) AND kind='npc' AND COALESCE(profile->>'lifeStatus','alive')<>'dead'");
 const historical=await scalar("SELECT count(*) AS n FROM world_entity WHERE shard IN (1,2) AND kind='npc'");
 assert.equal(await scalar('SELECT count(*) AS n FROM world_market_hour'),hours*2);
 assert.equal(await scalar('SELECT count(*) AS n FROM world_council'),2);
 durations.sort((a,b)=>a-b);
 console.log(JSON.stringify({status:'PASS',migrations:WORLD_MIGRATIONS.length,shards:2,hours,initialPopulation:360,living,historical,
  p50TickMs:Math.round(durations[Math.floor(durations.length/2)]),p95TickMs:Math.round(durations[Math.ceil(durations.length*.95)-1]),
  maxTickMs:Math.round(durations.at(-1)),persistentReplay:true,historicalGuard:true}));
}finally{
 if(pool)await pool.end();
 try{if(created)await admin.query('DROP SCHEMA "'+schema+'" CASCADE');}
 finally{await admin.end();}
}
