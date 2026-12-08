import {parsePopulationAddress} from './world-population.mjs';
const valid=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max;
const keys=['coin','food','goods','material'];
const totals=rows=>Object.fromEntries(keys.map(k=>[k,rows.reduce((n,r)=>n+r[k],0)]));
const base={food:2,goods:3,material:2};
const reserve={food:3,goods:1,material:1};
const need=(r,item)=>item==='food'?r.food<2:item==='material'?
  ['smith','carpenter','weaver','scribe'].includes(r.occupation)&&r.material<2:
  r.occupation==='merchant'?r.goods<4:r.goods<1&&r.food>=3&&r.coin>=12;
export function marketPrices(rows){
  return Object.fromEntries(Object.keys(base).map(item=>{
    const demand=rows.filter(r=>need(r,item)).length;
    const supply=rows.reduce((n,r)=>n+Math.max(0,r[item]-reserve[item]),0);
    const price=Math.max(1,Math.min(12,Math.round(base[item]*(demand+1)/(supply/4+1))));
    return [item,{price,demand,supply}];
  }));
}
export function stepDynamicEconomy(input,hour,{allocation=null,effects=null,education=null,research=null}={}){
  if(!Array.isArray(input)||input.length>200||!Number.isSafeInteger(hour)||hour<0)throw new RangeError('invalid market batch');
  const seen=new Set();
  const rows=input.map(r=>{
    if(!parsePopulationAddress(r.npc_id)||seen.has(r.npc_id)||!valid(r.coin,1000000)||
      !['food','goods','material'].every(k=>valid(r[k],1000))||!valid(r.hunger,100))throw new TypeError('invalid market row');
    seen.add(r.npc_id);return {...r};
  }).sort((a,b)=>a.npc_id.localeCompare(b.npc_id));
  const before=totals(rows),flows={producedFood:0,consumedFood:0,producedMaterial:0,usedMaterial:0,producedGoods:0};
  for(const r of rows){
    r.hunger=Math.min(100,r.hunger+5);
    if(r.hunger>=15&&r.food>0){r.food--;r.hunger-=15;flows.consumedFood++;}
    // Hungry NPCs prioritize food rather than crafting.
    if(r.action!=='work'||r.hunger>=60||education?.teachers.has(r.npc_id)||research?.researchers.has(r.npc_id))continue;
    const skill=education?.bonus.has(r.npc_id)?1:0;
    if(r.occupation==='farmer'||r.occupation==='cook'){
      const crop=r.occupation==='farmer'?effects?.cropDelta??0:0;
      const n=Math.min(Math.max(0,(allocation?.farm.has(r.npc_id)?4:3)+crop+skill+(r.occupation==='farmer'&&research?.unlocked.has('crop-rotation')?1:0)),1000-r.food);r.food+=n;flows.producedFood+=n;
    }else if(r.occupation==='herbalist'){
      const n=Math.min(3+skill,1000-r.material);r.material+=n;flows.producedMaterial+=n;
    }else if(['smith','carpenter','weaver','scribe'].includes(r.occupation)&&r.material>0&&r.goods<1000){
      const n=Math.min((allocation?.workshop.has(r.npc_id)?2:1)+skill+(research?.unlocked.has('precision-crafting')?1:0),r.material,1000-r.goods);
      r.material-=n;r.goods+=n;flows.usedMaterial+=n;flows.producedGoods+=n;
    }
  }
  const prices=marketPrices(rows),trades=[];
  const offset=rows.length?hour%rows.length:0;
  const rotated=[...rows.slice(offset),...rows.slice(0,offset)];
  // Food first, then input material, then discretionary goods. Hunger is
  // prioritized; rotation breaks ties without permanently favoring low IDs.
  for(const item of ['food','material','goods']){
    const buyers=rotated.filter(r=>need(r,item)).sort((a,b)=>item==='food'?b.hunger-a.hunger:0);
    for(const buyer of buyers){
      if(trades.length>=32)break;
      const price=prices[item].price;
      if(buyer.coin<price||buyer[item]>=1000)continue;
      const seller=rotated.find(r=>r!==buyer&&r[item]>reserve[item]&&r.coin<=1000000-price&&
        (item!=='food'||r.hunger<60));
      if(!seller)continue;
      seller[item]--;buyer[item]++;seller.coin+=price;buyer.coin-=price;
      trades.push({buyer:buyer.npc_id,seller:seller.npc_id,item,quantity:1,price});
    }
  }
  const after=totals(rows);
  if(after.coin!==before.coin||after.food!==before.food+flows.producedFood-flows.consumedFood||
    after.material!==before.material+flows.producedMaterial-flows.usedMaterial||
    after.goods!==before.goods+flows.producedGoods)throw Error('DYNAMIC_ECONOMY_CONSERVATION');
  return {rows,trades,prices,ledger:{before,after,...flows}};
}
