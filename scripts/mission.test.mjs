import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeRun, interact, action, tick, move, choose, route} from '../assets/rules.mjs';
const at=(run,step)=>{run.step=step;Object.assign(run,{x:route[step].x,z:route[step].z});};
test('gates require objective; a nearby vocation grants a Warrior permit',()=>{
 const r=makeRun(); assert.equal(interact(r),false);
 for(let i=0;i<30;i++)move(r,0,1,.1);
 assert.ok(r.z<=route[0].limit);
 at(r,0);interact(r);assert.equal(r.step,1);assert.equal(r.vocation,'warrior');
});
test('survive without attacking; chest/training are not skipped',()=>{
 const r=makeRun();at(r,1);interact(r);assert.equal(action(r,'attack'),false);
 for(let i=0;i<140;i++){if(r.fight?.phase==='warn')action(r,'dodge');tick(r,.1);}
 assert.equal(r.step,2);at(r,2);interact(r);assert.equal(r.blade,true);
 at(r,3);interact(r);action(r,'attack');action(r,'dodge');assert.equal(r.step,4);
});
test('boss takes damage only during recovery and rewards the Gate seal',()=>{
 const r=makeRun();r.blade=true;at(r,4);interact(r);assert.equal(action(r,'attack'),false);
 for(let i=0;i<160&&r.step===4;i++){
  if(r.fight.phase==='warn')action(r,'dodge');
  if(r.fight.phase==='open')action(r,'attack');
  tick(r,.1);
 }
 assert.equal(r.step,5);assert.equal(r.seal,true);
});
test('ignore is viable; accept grants only one optional reward',()=>{
 const r=makeRun();at(r,5);interact(r);assert.equal(choose(r,'accept'),true);assert.equal(r.step,6);
 assert.equal(choose(r,'memory'),true);assert.equal(choose(r,'gold'),false);assert.equal(r.reward,'memory');
 at(r,5);interact(r);choose(r,'ignore');assert.equal(r.step,7);
});
test('optional practice can be skipped; no crossing without seal or through gate piers',()=>{
 const r=makeRun();at(r,7);assert.equal(choose(r,'skip'),true);at(r,8);assert.equal(interact(r),false);
 r.seal=true;assert.equal(interact(r),true);assert.equal(r.open,true);
 r.x=3.2;r.z=143;for(let i=0;i<14;i++)move(r,0,1,.1);assert.ok(r.z<144.2);
 r.x=0;for(let i=0;i<14;i++)move(r,0,1,.1);assert.equal(r.complete,true);
});
