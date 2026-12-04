// Only the publicly implemented vocation is named; other doors retain stable IDs.
const pack={
 en:{door:'Door',war:'Warrior',locked:'Unavailable',preview:'Playable',tiers:['White','Red','Gold','Violet','Jade','Obsidian'],gate:'Gate'},
 vi:{door:'Cửa',war:'Chiến Binh',locked:'Chưa mở',preview:'Chơi được',tiers:['Trắng','Đỏ','Vàng','Tím','Ngọc','Obsidian'],gate:'Cổng'},
 'zh-CN':{door:'门',war:'战士',locked:'未开放',preview:'可游玩',tiers:['白','红','金','紫','翡翠','黑曜石'],gate:'门'},
 ja:{door:'扉',war:'戦士',locked:'未開放',preview:'プレイ可',tiers:['白','赤','金','紫','翡翠','黒曜石'],gate:'門'},
 ko:{door:'문',war:'전사',locked:'미개방',preview:'플레이 가능',tiers:['백색','적색','금색','보라색','비취','흑요석'],gate:'관문'}
};
export function createSigns(T,layer,language){
 const tr=pack[language]??pack.en, marks=[], projected=new T.Vector3(),local=new T.Vector3();
 const add=(ident,title,sub,x,y,z,type,color)=>{
  const e=document.createElement('div');e.className='world-sign';e.dataset.sign=ident;e.dataset.kind=type;e.hidden=true;if(color)e.style.setProperty('--sign',color);
  const main=document.createElement('b');main.textContent=title;const line=document.createElement('small');line.textContent=sub;
  e.append(main,line);layer.append(e);marks.push({e,p:new T.Vector3(x,y,z-.22),type,line});
 };
 for(let i=0;i<11;i++){const warrior=i===5;add('vocation-'+(i+1),tr.door+' '+String(i+1).padStart(2,'0')+(warrior?' · '+tr.war:''),warrior?tr.preview:tr.locked,(i-5)*3.04,3.75,22,'vocation',warrior?'#b1e6c7':null);}
 const tierColors=['#fff4dc','#ff9e89','#efcb82','#d4a3ec','#8fe0cb','#c3b8ae'];
 const range=['1–4','5–8','9–10','11–14','15–19','20'];
 const name=n=>language==='vi'?tr.gate+' '+tr.tiers[n]:tr.tiers[n]+' '+tr.gate;
 add('white-entry',name(0),'01 · Lv 1–4',0,5.1,145,'entry',tierColors[0]);
 for(let i=0;i<6;i++)add('tier-'+(i+1),name(i),String(i+1).padStart(2,'0')+' · Lv '+range[i],-25+i*10,4.95,185,'tier',tierColors[i]);
 function update(camera,run){
  camera.updateMatrixWorld(true);
  for(const m of marks){
   const visible=m.type==='vocation'?run.z<23&&run.step<2:m.type==='entry'?run.z>110&&run.z<145:m.type==='tier'?run.open:false;
   if(!visible){m.e.hidden=true;continue;}
   local.copy(m.p).applyMatrix4(camera.matrixWorldInverse);
   projected.copy(m.p).project(camera);
   const shown=local.z<-.8&&Math.abs(projected.x)<.96&&projected.y>-.87&&projected.y<.82;
   m.e.hidden=!shown;if(!shown)continue;
   m.e.style.left=((projected.x+1)*50)+'%';m.e.style.top=((1-projected.y)*50)+'%';
   if(m.type==='vocation')m.e.dataset.far=String(Math.abs(run.x-m.p.x)>5.5);
  }
 }
 return {update,count:marks.length};
}
