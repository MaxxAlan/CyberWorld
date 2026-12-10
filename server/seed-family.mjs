import pg from 'pg';
import {createNPCFamily} from './world-family.mjs';
import {generateNPCShard} from './world-simulation.mjs';
const mode=process.argv[3]||'seed';
const shard=Number(process.argv[2]);
if(!process.env.DATABASE_URL||(process.argv.length<3||process.argv.length>4)||!['seed','reuse','status'].includes(mode)||!Number.isInteger(shard)||shard<1||shard>=120000)
  throw Error('DATABASE_URL and one generated shard ID and optional seed/reuse/status required');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1,connectionTimeoutMillis:5000,statement_timeout:10000});
try{const family=createNPCFamily(pool,{generateShard:generateNPCShard});console.log(JSON.stringify(await (mode==='seed'?family.seedShard(shard):mode==='reuse'?family.enableReuse(shard):family.population(shard))));}
finally{await pool.end();}
