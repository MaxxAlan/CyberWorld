import pg from 'pg';
import {createNPCFamily} from './world-family.mjs';
import {generateNPCShard} from './world-simulation.mjs';
const shard=Number(process.argv[2]);
if(!process.env.DATABASE_URL||process.argv.length!==3||!Number.isInteger(shard)||shard<1||shard>=120000)
  throw Error('DATABASE_URL and one empty generated shard ID required');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1,connectionTimeoutMillis:5000,statement_timeout:10000});
try{console.log(JSON.stringify(await createNPCFamily(pool,{generateShard:generateNPCShard}).seedShard(shard)));}
finally{await pool.end();}
