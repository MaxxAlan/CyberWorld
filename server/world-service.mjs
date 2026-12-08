import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import {createWorldRepository} from './world-repository.mjs';
import {createWorldAPI,createSessionAuthenticator,playerWorldPolicy} from './world-api.mjs';
import {createSessionStore,verifyStoredQuest} from './world-session.mjs';
export function buildWorldService(pool,{onError=()=>{}}={}) {
  const sessions=createSessionStore(pool);
  const repository=createWorldRepository(pool,{authorize:playerWorldPolicy,verifyQuest:verifyStoredQuest});
  const handle=createWorldAPI({repository,authenticate:createSessionAuthenticator(sessions.lookup),onError});
  const server=createServer({requestTimeout:15000,headersTimeout:10000,maxHeaderSize:8192},async(req,res)=>{
    const reject=(status,error)=>{
      if(res.destroyed||res.headersSent) return;
      res.writeHead(status,{'content-type':'application/json','cache-control':'no-store','connection':'close'});
      res.end(JSON.stringify({error}));
    };
    try {
      if(!req.url?.startsWith('/')||req.url.startsWith('//')) return reject(400,'BAD_URL');
      const headers=new Headers();
      for(const [key,value] of Object.entries(req.headers)) {
        if(Array.isArray(value)) for(const item of value) headers.append(key,item);
        else if(value!==undefined) headers.set(key,value);
      }
      const bodyAllowed=req.method!=='GET'&&req.method!=='HEAD';
      if(!bodyAllowed && (req.headers['transfer-encoding'] || Number(req.headers['content-length']||0)>0))
        return reject(400,'BAD_BODY');
      const request=new Request('http://localhost'+req.url,{method:req.method,headers,
        ...(bodyAllowed?{body:Readable.toWeb(req),duplex:'half'}:{})});
      const response=await handle(request);
      const out=Object.fromEntries(response.headers);
      if(!req.complete) out.connection='close';
      if(!res.destroyed) {res.writeHead(response.status,out);res.end(Buffer.from(await response.arrayBuffer()));}
    } catch(e) {try{onError(e)}catch{} reject(500,'INTERNAL_ERROR');}
  });
  server.keepAliveTimeout=5000;
  server.maxRequestsPerSocket=100;
  return {server,sessions};
}
