// Explicit, bounded development batch; no automatic full-world population.
import pg from 'pg';
import {createWorldSimulation,simulateActiveShards} from './world-simulation.mjs';
const [mode,firstRaw,countRaw,minuteRaw]=process.argv.slice(2);
const digits=s=>typeof s==='string'&&/^\d+$/.test(s);
const first=Number(firstRaw),count=Number(countRaw),minute=Number(minuteRaw);
if(!['materialize','tick'].includes(mode)||!digits(firstRaw)||!digits(countRaw)||
  !Number.isSafeInteger(first)||first<1||!Number.isInteger(count)||count<1||count>64||
  first+count>120000||(mode==='tick'&&(!digits(minuteRaw)||!Number.isSafeInteger(minute)||minute<0))||
  (mode==='materialize'&&minuteRaw!==undefined)||process.argv.length>(mode==='tick'?6:5)||!process.env.DATABASE_URL){
  console.error('Usage: node simulate.mjs materialize FIRST COUNT | tick FIRST COUNT WORLD_MINUTE (DATABASE_URL required; COUNT 1..64)');
  process.exitCode=2;
}else{
  const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:2,
    connectionTimeoutMillis:5000,statement_timeout:10000});
  try{
    const sim=createWorldSimulation(pool);
    const shards=Array.from({length:count},(_,i)=>first+i);
    if(mode==='materialize'){
      for(const s of shards)console.log(JSON.stringify(await sim.materializeShard(s)));
    }else{
      for(const result of await simulateActiveShards(sim,shards,minute,{maxShards:64}))
        console.log(JSON.stringify(result));
    }
  }catch{
    console.error('World simulation batch failed; earlier shard transactions may have committed. Retry safely.');
    process.exitCode=1;
  }finally{await pool.end();}
}
