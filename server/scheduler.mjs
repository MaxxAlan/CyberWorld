import {createKnowledgeExchange,settleKnowledgeExchange} from './world-knowledge-exchange.mjs';
import {createDisasterEngine,withDisasterResponse} from './world-disaster.mjs';
import {createLogisticsEngine,settleLogistics} from './world-logistics.mjs';
import {parseTradeRoutes,settleTradeNetwork} from './world-trade-network.mjs';
import {createDiplomacyEngine,settleDiplomacy} from './world-diplomacy.mjs';
import {createJusticeEngine,withJustice} from './world-justice.mjs';
import {createGovernanceEngine,withGovernance} from './world-governance.mjs';
import {createConstructionEngine,withConstruction} from './world-construction.mjs';
import {createCommunityEngine,withCommunity} from './world-community.mjs';
import pg from 'pg';
import {setTimeout as delay} from 'node:timers/promises';
import {createNPCFamily,withNPCFamily} from './world-family.mjs';
import {generateNPCShard,createWorldSimulation} from './world-simulation.mjs';
import {createPersistentClock,createShardScheduler,materializeAcquaintances} from './world-scheduler.mjs';
import {createNPCDecisionEngine,withNPCDecisions} from './world-decision.mjs';
import {createNPCExecutionEngine,withNPCExecution} from './world-execution.mjs';
import {createNPCInteractionEngine,withNPCInteractions} from './world-interaction.mjs';
import {createNPCEconomy,withNPCEconomy} from './world-economy.mjs';
const raw=process.env.WORLD_ACTIVE_SHARDS||'';
const shards=/^[1-9][0-9]{0,5}(,[1-9][0-9]{0,5})*$/.test(raw)?raw.split(',').map(Number):[];
if(!process.env.DATABASE_URL||!shards.length||shards.length>64||
  shards.some(s=>s>=120000)||new Set(shards).size!==shards.length)
  throw new Error('DATABASE_URL and WORLD_ACTIVE_SHARDS (1..64 distinct generated shard IDs) required');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:2,
  connectionTimeoutMillis:5000,statement_timeout:10000});
const controller=new AbortController();
process.on('SIGINT',()=>controller.abort());process.on('SIGTERM',()=>controller.abort());
pool.on('error',()=>console.error('Scheduler database pool error'));
try{
  const survival=process.env.WORLD_NPC_SURVIVAL==='1';
  const life=process.env.WORLD_NPC_LIFE==='1';
  if(life&&!survival)throw new Error('Life cycle requires survival');
  if(survival&&(process.env.WORLD_DYNAMIC_ECONOMY!=='1'||process.env.WORLD_NPC_ECONOMY!=='1'))throw new Error('Survival requires dynamic NPC economy');
  const baseSimulation=createWorldSimulation(pool,{survival});
  const execute=process.env.WORLD_NPC_EXECUTION==='1';
  const social=process.env.WORLD_SOCIAL_DECISIONS==='1';
  if(execute&&!social)throw new Error('NPC execution requires social decisions');
  const decisionSimulation=social?withNPCDecisions(baseSimulation,createNPCDecisionEngine(pool)):baseSimulation;
  const interact=process.env.WORLD_NPC_INTERACTION==='1';
  if(interact&&!execute)throw new Error('NPC interaction requires execution');
  const motionSimulation=execute?withNPCExecution(decisionSimulation,createNPCExecutionEngine(pool)):decisionSimulation;
  const socialSimulation=interact?withNPCInteractions(motionSimulation,createNPCInteractionEngine(pool)):motionSimulation;
  const economy=process.env.WORLD_NPC_ECONOMY==='1';
  const dynamic=process.env.WORLD_DYNAMIC_ECONOMY==='1';
  if(dynamic&&!economy)throw new Error('Dynamic economy requires NPC economy');
  const family=process.env.WORLD_NPC_FAMILY==='1';
  const multigen=process.env.WORLD_NPC_MULTIGEN==='1';
  if(multigen&&!family)throw new Error('Multigeneration requires family');
  if(family&&!life)throw new Error('Family requires NPC life cycle');
  const infrastructure=process.env.WORLD_NPC_INFRASTRUCTURE==='1';
  if(infrastructure&&process.env.WORLD_NPC_CONSTRUCTION!=='1')throw new Error('Infrastructure requires construction');
  const environment=process.env.WORLD_NPC_ENVIRONMENT==='1';
  if(environment&&!infrastructure)throw new Error('Environment requires active infrastructure');
  const healthcare=process.env.WORLD_NPC_HEALTHCARE==='1';
  if(healthcare&&!environment)throw new Error('Healthcare requires environment');
  const education=process.env.WORLD_NPC_EDUCATION==='1';
  if(education&&!healthcare)throw new Error('Education requires healthcare');
  const research=process.env.WORLD_NPC_RESEARCH==='1';
  if(research&&!education)throw new Error('Research requires education');
  const economicSimulation=economy?withNPCEconomy(socialSimulation,createNPCEconomy(pool,{dynamic,survival,life,multigen,infrastructure,environment,healthcare,education,research})):socialSimulation;
  const familySimulation=family?withNPCFamily(economicSimulation,createNPCFamily(pool,{generateShard:generateNPCShard,multigen})):economicSimulation;
  const community=process.env.WORLD_NPC_COMMUNITY==='1';
  if(community&&!multigen)throw new Error('Community requires multigeneration family');
  const communitySimulation=community?withCommunity(familySimulation,createCommunityEngine(pool)):familySimulation;
  const construction=process.env.WORLD_NPC_CONSTRUCTION==='1';
  if(construction&&!community)throw new Error('Construction requires community');
  const constructionSimulation=construction?withConstruction(communitySimulation,createConstructionEngine(pool,{healthcare,education})):communitySimulation;
  const governance=process.env.WORLD_NPC_GOVERNANCE==='1';
  if(governance&&!infrastructure)throw new Error('Governance requires active infrastructure');
  const civicSimulation=governance?withGovernance(constructionSimulation,createGovernanceEngine(pool)):constructionSimulation;
  const justice=process.env.WORLD_NPC_JUSTICE==='1';
  if(justice&&!governance)throw new Error('Justice requires governance');
  const justiceSimulation=justice?withJustice(civicSimulation,createJusticeEngine(pool)):civicSimulation;
  const diplomacy=process.env.WORLD_NPC_DIPLOMACY==='1';
  if(diplomacy&&!governance)throw new Error('Diplomacy requires governance');
  const tradeRoutes=process.env.WORLD_TRADE_ROUTES===undefined?null:parseTradeRoutes(process.env.WORLD_TRADE_ROUTES);
  if(tradeRoutes&&!diplomacy)throw new Error('Trade routes require diplomacy');
  const logistics=process.env.WORLD_NPC_LOGISTICS==='1';
  if(logistics&&!diplomacy)throw new Error('Logistics requires diplomacy');
  const disaster=process.env.WORLD_NPC_DISASTER==='1';
  if(disaster&&(!environment||!logistics||!governance))throw new Error('Disaster response requires environment, logistics and governance');
  const simulation=disaster?withDisasterResponse(justiceSimulation,createDisasterEngine(pool)):justiceSimulation;
  const travelMinutes=logistics?Number(process.env.WORLD_LOGISTICS_TRAVEL_MINUTES||60):null;
  const transport=logistics?createLogisticsEngine(pool,{reserveManaged:disaster}):null;
  const exchange=process.env.WORLD_NPC_KNOWLEDGE_EXCHANGE==='1';
  if(exchange&&(!research||!diplomacy))throw new Error('Knowledge exchange requires research and diplomacy');
  const knowledge=exchange?createKnowledgeExchange(pool):null;
  const regional=diplomacy?createDiplomacyEngine(pool,{travelMinutes}):null;
  const scheduler=createShardScheduler({readMinute:createPersistentClock(pool),
    simulation,shards,maxShards:64,afterTick:regional?async(active,minute)=>{
      const deliveries=transport?await settleLogistics(transport,active,minute):null;
      const trades=tradeRoutes?await settleTradeNetwork(regional,tradeRoutes,active,minute):await settleDiplomacy(regional,active,minute);
      const transfers=knowledge?await settleKnowledgeExchange(knowledge,active,minute,tradeRoutes):null;
      return knowledge?{deliveries,trades,knowledge:transfers}:transport?{deliveries,trades}:trades;
    }:null});
  // Existing materialized entities only; never silently populate a shard.
  for(const shard of shards){
    if(controller.signal.aborted)break;
    console.log(JSON.stringify(await materializeAcquaintances(pool,shard)));
  }
  while(!controller.signal.aborted){
    try{
      const result=await scheduler.runOnce();
      if(result.status==='complete')console.log(JSON.stringify(result));
    }catch{console.error('World scheduler tick failed; retrying next interval');}
    try{await delay(5000,undefined,{signal:controller.signal});}
    catch(e){if(e.name!=='AbortError')throw e;}
  }
}catch{console.error('World scheduler initialization failed');process.exitCode=1;}
finally{await pool.end();}
