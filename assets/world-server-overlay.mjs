import {validateShardKnowledge} from './world-sync.mjs';
import {worldWalkable,worldSurfaceHeight} from './world-navigation.mjs';
import {worldInterest} from './world-streaming.mjs';
// Explicit review pairing only: not authoritative locations or a geographic binding.
export function serverNpcReviewPositions(layout,raw,shard){
 const data=validateShardKnowledge(raw,shard);if(layout?.kind!=='village'||!data)return null;
 const positions=[];
 for(const e of data.entities){
  const slot=e.ordinal%200,x=[-2,-.65,.65,2][slot%4],z=-38+Math.floor(slot/4)*76/49;
  if(!worldWalkable(layout,x,z))return null;
  positions.push({...e,x,z,y:worldSurfaceHeight(layout,x,z)});
 }
 return positions;
}
export function createServerNpcOverlay(T,scene,layout){
 if(layout?.kind!=='village')return null;
 const geometry=new T.CapsuleGeometry(.26,.8,3,8),material=new T.MeshStandardMaterial({color:0xffffff,roughness:.8});
 const mesh=new T.InstancedMesh(geometry,material,200),temp=new T.Object3D(),color=new T.Color();
 mesh.name='Server identity markers — illustrative positions';mesh.count=0;mesh.frustumCulled=false;scene.add(mesh);
 let disposed=false,positions=[],visible=0,levels=null;
 const colors={guard:0x648ab8,merchant:0xe0b56c,herbalist:0x70ad80,smith:0xb88b73,unknown:0xb7c0c1};
 function update(raw,shard){
  if(disposed)return false;const next=serverNpcReviewPositions(layout,raw,shard);if(!next)return false;
  positions=next;present();return true;
 }
 function present(focus=null,profile='high'){
  if(disposed)return;const selection=focus?worldInterest(positions,focus,profile,levels):null;levels=selection?.levels??null;const actors=selection?[...selection.near,...selection.far]:positions;mesh.count=visible=actors.length;
  actors.forEach((p,i)=>{temp.position.set(p.x,p.y+.66,p.z);temp.updateMatrix();mesh.setMatrixAt(i,temp.matrix);mesh.setColorAt(i,color.setHex(colors[p.occupation]??0x95b7aa));});
  mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
 }
 return {update,present,stats:()=>({count:positions.length,visible,hidden:positions.length-visible,map:layout.id,positionSource:'illustrative',disposed}),dispose(){if(disposed)return;disposed=true;positions=[];scene.remove(mesh);mesh.dispose();geometry.dispose();material.dispose();}};
}
