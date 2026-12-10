"""Static GLB rig-mount and geometry budget checks."""
import json
import struct
from pathlib import Path
root=Path(__file__).resolve().parents[1]
def read(file):
    p=root/'assets'/file
    data=p.read_bytes()
    kind,version,size=struct.unpack_from('<4sII',data)
    length,typ=struct.unpack_from('<I4s',data,12)
    assert kind==b'glTF' and version==2 and size==len(data) and typ==b'JSON'
    return json.loads(data[20:20+length]),len(data)
wardrobe,size=read('jade-warrior-wardrobe.glb')
rig,_=read('warrior-preview.glb')
mounts={n['name'].removeprefix('MOUNT_') for n in wardrobe['nodes'] if n.get('name','').startswith('MOUNT_')}
assert len(mounts)==14
rig_node={rig['nodes'][i]['name'].replace('.', '') for skin in rig['skins'] for i in skin['joints']}
assert {n.split('__')[0] for n in mounts} <= rig_node
tris=sum(wardrobe['accessors'][p['indices']]['count']//3 for m in wardrobe['meshes'] for p in m['primitives'])
assert 1000<tris<15000, tris
assert size<=220*1024, size
assert len(wardrobe.get('materials',[]))>=8
assert all(m.get('alphaMode','OPAQUE')=='OPAQUE' for m in wardrobe['materials'])
print(f'Wardrobe GLB OK: {len(mounts)} bone mounts, {tris:,} triangles, {size:,} bytes.')
