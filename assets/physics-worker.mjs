import {advanceFragments} from './fracture.mjs';
import {missionTerrainHeight} from './physics-worker-client.mjs';
globalThis.onmessage=({data:job})=>{
 const stats=advanceFragments(job.bodies,job.dt,missionTerrainHeight,job.options);
 globalThis.postMessage({id:job.id,bodies:job.bodies,stats});
};
