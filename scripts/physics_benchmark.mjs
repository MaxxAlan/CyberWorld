import {performance} from 'node:perf_hooks';
import {advanceFragments,voronoiConvex,fractureSites,fragmentAngularState} from '../assets/fracture.mjs';
// Synthetic CPU benchmark; does not measure WebGL or FPS.
const v=[[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]];
const idx=[0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,3,7,6,3,6,2,0,4,7,0,7,3,1,2,6,1,6,5];
const make=dense=>Array.from({length:48},(_,i)=>({p:[(i%8)*(dense?.27:2),1+Math.floor(i/8)*.29,Math.sin(i)*.15],v:[Math.sin(i)*2,0,Math.cos(i)],radius:.15+(i%3)*.02,invMass:1,bounce:.3,drag:.7,angular:fragmentAngularState()}));
function scenario(dense,options){
 const bodies=make(dense),timings=[];let candidates=0,baseline=0,ccdChecks=0,ccdBroadphaseChecks=0,ccdEvents=0,ccdCapped=0,contacts=0,sleeping=0;
 for(let i=0;i<120;i++){
  const start=performance.now(),s=advanceFragments(bodies,1/60,()=>0,options);
  timings.push(performance.now()-start);candidates+=s.candidates;baseline+=s.baseline;ccdChecks+=s.ccdChecks??0;ccdBroadphaseChecks+=s.ccdBroadphaseChecks??0;ccdEvents+=s.ccdEvents??0;ccdCapped+=s.ccdCapped??0;contacts+=s.contacts;sleeping=s.sleeping;
 }
 timings.sort((a,b)=>a-b);
 if(!bodies.every(b=>[...b.p,...b.v,...b.angular.q,...b.angular.omega].every(Number.isFinite)))throw Error('Non-finite body');
 return {meanMs:timings.reduce((a,b)=>a+b,0)/timings.length,p95Ms:timings[Math.floor(timings.length*.95)],candidates,baseline,ccdChecks,ccdBroadphaseChecks,ccdEvents,ccdCapped,contacts,sleeping};
}
const report={};
for(const dense of [false,true]){
 const key=dense?'dense':'spread';
 report[key]={baseline:scenario(dense,{}),optimized:scenario(dense,{optimized:true,sleep:true,angular:true}),hashCCD:scenario(dense,{optimized:true,sleep:true,angular:true,ccd:true,broadphase:'hash'}),ccd:scenario(dense,{optimized:true,sleep:true,angular:true,ccd:true})};
}
const start=performance.now();let split;
for(let i=0;i<10;i++){split=voronoiConvex(v,idx,fractureSites(v));if(!split)throw Error('Invalid Voronoi split');}
report.voronoi={cells:split.cells.length,meanMs:(performance.now()-start)/10,volume:split.audits.reduce((n,a)=>n+a.volume,0)};
console.log(JSON.stringify(report,null,2));
