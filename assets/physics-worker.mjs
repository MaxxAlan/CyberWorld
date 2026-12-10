import {advanceFragments} from './fracture.mjs';
import {missionTerrainHeight,packPhysicsBodies,unpackPhysicsBodies} from './physics-worker-client.mjs';
globalThis.onmessage=({data:job})=>{
 const binary=job.buffer instanceof ArrayBuffer;
 const bodies=binary?unpackPhysicsBodies(job.buffer):job.bodies;
 const stats=advanceFragments(bodies,job.dt,missionTerrainHeight,job.options);
 if(binary){const buffer=packPhysicsBodies(bodies);globalThis.postMessage({id:job.id,buffer,stats},[buffer]);}
 else globalThis.postMessage({id:job.id,bodies,stats});
};
