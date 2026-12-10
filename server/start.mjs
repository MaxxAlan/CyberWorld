import pg from 'pg';
import {buildWorldService} from './world-service.mjs';
const connectionString=process.env.DATABASE_URL;
const port=Number(process.env.PORT||8787);
if(!connectionString||!Number.isInteger(port)||port<1||port>65535)
  throw new Error('DATABASE_URL and a valid PORT are required');
const pool=new pg.Pool({connectionString,max:10,connectionTimeoutMillis:5000,
  idleTimeoutMillis:30000,statement_timeout:5000});
pool.on('error',()=>console.error('World database pool error'));
try {
  await pool.query('SELECT token_digest FROM world_session LIMIT 0');
  await pool.query('SELECT ready_minute FROM world_quest_progress LIMIT 0');
  await pool.query('SELECT entity_id FROM world_entity LIMIT 0');
  await pool.query('SELECT event_id FROM world_quest_claim LIMIT 0');
} catch {
  await pool.end();
  throw new Error('World database unavailable or migrations missing');
}
const {server}=buildWorldService(pool,{onError:()=>console.error('World request failed')});
server.on('error',async()=>{console.error('World HTTP listener failed');await pool.end();process.exitCode=1;});
server.listen(port,'127.0.0.1',()=>console.log('World service listening on loopback port '+port));
let stopping=false;
function stop(){
  if(stopping) return;
  stopping=true;
  server.close(async()=>{await pool.end();});
  server.closeIdleConnections();
  const deadline=setTimeout(()=>{server.closeAllConnections();},10000);
  deadline.unref();
}
process.on('SIGTERM',stop);
process.on('SIGINT',stop);
