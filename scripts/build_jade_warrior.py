"""Original Cyber World wearable meshes. Rebuild with Blender 4.3 in background.
Coordinates are expressed as (width, height, front); material and mesh names form the web bind contract.
"""
import math
import sys
from collections import defaultdict
from pathlib import Path
import bpy
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
parts = defaultdict(list)
PI = math.pi
def xyz(p):
    x,h,f=p
    return (x,-f,h)
def material(name,color,metal=0,rough=.48,emission=0):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value=(*color,1)
    p.inputs['Metallic'].default_value=metal
    p.inputs['Roughness'].default_value=rough
    if emission:
        p.inputs['Emission Color'].default_value=(*color,1)
        p.inputs['Emission Strength'].default_value=emission
    m.diffuse_color=(*color,1)
    return m
jade=material('01 / Forged deep jade',(.055,.192,.153),.48,.36)
bright=material('02 / Jade enamel ridges',(.065,.34,.247),.37,.32)
gun=material('03 / Night iron',(.044,.064,.069),.71,.35)
gold=material('04 / Chased temple bronze',(.50,.276,.086),.64,.35)
dark=material('05 / Black tea leather',(.078,.041,.029),.0,.74)
silk=material('06 / Cinnabar silk',(.39,.050,.031),.08,.59)
glass=material('07 / Celadon runes',(.135,.64,.41),.2,.30,.62)
steel=material('08 / Sharpened edge',(.47,.58,.60),.73,.24)
cloth=material('09 / Woven indigo',(.028,.074,.078),.02,.83)
def mesh(group,name,verts,faces,mat,sm=True):
    data=bpy.data.meshes.new(name);data.from_pydata([xyz(v) for v in verts],[],faces);data.update()
    ob=bpy.data.objects.new(name,data);bpy.context.collection.objects.link(ob);data.materials.append(mat)
    for p in data.polygons:p.use_smooth=sm
    parts[group].append(ob);return ob
def tube(group,name,centers,rad,mat,sides=7):
    vs=[];fs=[]
    for i,pt in enumerate(centers):
        p=Vector(pt);a=Vector(centers[min(i+1,len(centers)-1)])-Vector(centers[max(0,i-1)])
        a.normalize(); b=a.cross(Vector((0,1,0)))
        if b.length<.001:b=a.cross(Vector((1,0,0)))
        b.normalize();c=a.cross(b).normalized()
        r=rad if isinstance(rad,(int,float)) else rad[i]
        for j in range(sides):
            t=j*2*PI/sides;vs.append(tuple(p+r*(math.cos(t)*b+math.sin(t)*c)))
    for i in range(len(centers)-1):
        for j in range(sides):
            k=i*sides;j1=(j+1)%sides
            fs.append((k+j,k+j1,k+j1+sides,k+j+sides))
    fs += [tuple(reversed(range(sides))),tuple(range(len(vs)-sides,len(vs)))]
    return mesh(group,name,vs,fs,mat)
def lathe(group,name,rings,mat,n=32,wave=0):
    # rings are (height, x radius, depth radius, centre-front offset)
    vs=[];fs=[]
    for h,xr,fr,offset in rings:
        for i in range(n):
            t=i*2*PI/n
            vs.append((xr*math.cos(t),h+wave*math.cos(t*5),offset+fr*math.sin(t)))
    for i in range(len(rings)-1):
        for j in range(n):
            a=i*n;j1=(j+1)%n;fs.append((a+j,a+j1,a+j1+n,a+j+n))
    fs+=[tuple(reversed(range(n))),tuple(range(len(vs)-n,len(vs)))]
    return mesh(group,name,vs,fs,mat)
def atx(group,name,sgn,rings,mat,n=18):
    # elliptical shell following the length of the source upper/lower arm.
    vs=[];fs=[]
    for x,h,front,rh,rf in rings:
        for j in range(n):
            a=j*2*PI/n
            vs.append((sgn*x,h+rh*math.cos(a),front+rf*math.sin(a)))
    for i in range(len(rings)-1):
        for j in range(n):
            a=i*n;k=(j+1)%n
            fs.append((a+j,a+j+n,a+k+n,a+k))
    fs += [tuple(range(n)),tuple(reversed(range(len(vs)-n,len(vs))))]
    if sgn<0:fs=[tuple(reversed(f)) for f in fs]
    return mesh(group,name,vs,fs,mat)
def lozenge(group,name,x,h,f,w,hh,d,mat):
    v=[(x,h+hh,f),(x+w,h,f),(x,h-hh,f),(x-w,h,f),(x,h,f+d),(x,h,f-d)]
    return mesh(group,name,v,[(0,1,4),(1,2,4),(2,3,4),(3,0,4),(1,0,5),(2,1,5),(3,2,5),(0,3,5)],mat,False)

# Complete helmet: dark lower wrap, contoured jade shell, chased brass seams, lit mask slits.
lathe('Head','Silk throat and mask base',[(1.219,.071,.076,.007),(1.274,.082,.086,.014),(1.36,.111,.112,.019),(1.55,.121,.116,.008),(1.68,.108,.102,0)],cloth,32)
lathe('Head','Jade hood shell',[(1.45,.124,.117,-.014),(1.55,.142,.141,-.022),(1.69,.128,.132,-.023),(1.76,.084,.093,-.024),(1.81,.028,.045,-.035),(1.825,.007,.008,-.042)],jade,40,.002)
lathe('Head','Bronze brow circlet',[(1.552,.143,.142,-.021),(1.57,.145,.144,-.021),(1.589,.142,.141,-.021)],gold,40,.006)
# Sculpted front plates with gapped eyes and no toy-like exposed flesh.
for s in [-1,1]:
    mesh('Head','Chased cheek plate',[(s*.016,1.37,.109),(s*.098,1.41,.074),(s*.126,1.522,.069),(s*.072,1.548,.124),(s*.013,1.524,.142),(s*.028,1.475,.153)],
      [(0,1,5),(1,2,5),(2,3,5),(3,4,5),(4,0,5)],gun,False)
    tube('Head','Mask bronze bead',[(s*.016,1.37,.112),(s*.043,1.425,.146),(s*.091,1.474,.125),(s*.126,1.522,.073)],.0049,gold)
    tube('Head','Celadon eye slit',[(s*.023,1.548,.118),(s*.045,1.552,.121),(s*.071,1.554,.108),(s*.095,1.546,.084)],.0047,glass)
    tube('Head','Helmet crest vein',[(s*.068,1.797,-.030),(s*.108,1.707,-.019),(s*.127,1.627,-.004),(s*.128,1.575,-.079),(s*.095,1.535,-.124)],.004,gold)
    lozenge('Head','Temporal badge',s*.133,1.59,-.004,.014,.039,.017,bright)
lozenge('Head','Crest stone',0,1.615,.119,.030,.065,.022,glass)
tube('Head','Cross crown raised crest',[(0,1.568,.131),(0,1.65,.127),(0,1.735,.083),(0,1.786,.024),(0,1.807,-.051),(0,1.793,-.082),(0,1.737,-.138)],.0069,gold)
for y in [1.41,1.435,1.46]:
    tube('Head','Breath slits',[(-.023,y,.145),(0,y-.006,.151),(.023,y,.145)],.0028,gold,6)

# Ribbed cuirass, mantle collar, and lamellar apron. All joins follow the rig.
lathe('Torso','Wet jade cuirass',[(.84,.151,.115,.008),(.90,.19,.113,.005),(1.006,.23,.145,.006),(1.092,.225,.134,.004),(1.153,.180,.121,-.012),(1.192,.105,.081,-.021)],jade,40,.002)
lathe('Torso','Raised leather collar',[(1.145,.161,.117,-.008),(1.173,.149,.107,-.008),(1.240,.108,.103,-.014),(1.263,.106,.098,-.014)],cloth,40)
lathe('Torso','Collar bullion edge',[(1.241,.109,.104,-.013),(1.253,.109,.104,-.013)],gold,40)
for s in [-1,1]:
    for i in range(4):
        h=.899+i*.065
        tube('Torso','Cuirass embossed fan',[(.020*s,h,.133),(.086*s,h+.025,.153),(.145*s,h+.06,.12),(.194*s,h+.091,.068)],.005,gold if i%2==0 else bright)
    tube('Torso','Cuirass armour piping',[(.07*s,1.17,.079),(.15*s,1.144,.085),(.208*s,1.08,.057),(.212*s,1.009,.043),(.15*s,.884,.076)],.007,gold)
    tube('Torso','Weathered folded sash route',[(.167*s,1.12,-.13),(.183*s,1.057,-.140),(.123*s,.973,-.15),(.082*s,.887,-.126)],.013,silk)
lozenge('Torso','Sun mirror bronze',0,1.015,.150,.076,.094,.032,gold)
lozenge('Torso','Sun mirror jade',0,1.020,.179,.054,.069,.024,bright)
lozenge('Torso','Sun mirror glyph',0,1.020,.202,.019,.032,.012,glass)
lathe('Hips','Crimson storm sash',[(.68,.173,.105,.004),(.705,.190,.113,.001),(.758,.183,.109,.002),(.779,.162,.103,.002)],silk,36,.004)
lathe('Hips','Cast metal belt rim',[(.704,.192,.116,.004),(.72,.193,.118,.004),(.736,.192,.116,.004)],gun,36)
lozenge('Hips','Belt clasp',0,.718,.126,.055,.046,.022,gold)
for i in range(8):
    a=2*PI*i/8
    cx=math.sin(a);cz=math.cos(a)
    for j in range(3):
        h=.670-j*.049
        f=(.121+j*.017)*cz
        x=(.155+j*.018)*cx
        lozenge('Hips','Lacquered tasset overlapping tile',x,h,f,.038,.043,.023,j%2 and jade or gun)
        lozenge('Hips','Tasset inlaid brass pin',x,h+.025,f+.024*cz,.008,.009,.004,gold)

# Layered tapered pauldrons and gauntlets with visible geometry seams.
for side,name in [(-1,'R'),(1,'L')]:
    up='UpperArm'+name;low='LowerArm'+name
    for i in range(3):
        x=.19+i*.043
        atx(up,'Nested shoulder plate',side,[(x,1.17,-.04,.115-i*.012,.117-i*.01),(x+.038,1.175,-.04,.119-i*.012,.123-i*.01),(x+.068,1.169,-.042,.10-i*.008,.106-i*.007)],jade if i!=1 else gun)
        atx(up,'Shoulder engraved binding',side,[(x+.029,1.174,-.04,.119-i*.012,.123-i*.01),(x+.035,1.174,-.04,.121-i*.012,.125-i*.01)],gold)
    atx(low,'Jade scale vambrace',side,[(.575,1.161,-.068,.064,.066),(.601,1.159,-.067,.086,.082),(.677,1.158,-.066,.078,.073),(.756,1.160,-.066,.054,.055),(.776,1.163,-.066,.043,.046)],jade)
    for x,hq in [(.605,.086),(.683,.078),(.758,.055)]:
        atx(low,'Vambrace brass rib',side,[(x,1.160,-.066,hq+.002,hq),(x+.008,1.160,-.066,hq+.004,hq+.003)],gold,14)
    for x in [.625,.658,.69,.724]:
        lozenge(low,'Vambrace celadon pin',side*x,1.201,.003,.010,.015,.008,glass)

for side,name in [(-1,'R'),(1,'L')]:
    shin='LowerLeg'+name
    for i in range(3):
        cy=.142+i*.040
        lozenge(shin,'Overlapping greave plate',side*.168,cy,.082,.043,.045,.028, jade if i%2==0 else gun)
    lozenge(shin,'Etched knee ornament',side*.168,.271,.086,.057,.060,.030,gold)
    lozenge(shin,'Greave cap jade',side*.168,.267,.108,.036,.042,.017,bright)

# Replace the visibly bare low-poly silhouette of the source head and hands.
for side,name in [(-1,'R'),(1,'L')]:
    hand='Palm'+name;foot='Foot'+name
    atx(hand,'Layered leather field glove',side,[(.793,1.157,-.064,.035,.034),(.835,1.164,-.065,.049,.048),(.889,1.164,-.070,.046,.044),(.931,1.157,-.068,.035,.035),(.960,1.151,-.061,.020,.023)],dark,18)
    atx(hand,'Bronze glove wrap',side,[(.819,1.162,-.065,.047,.043),(.831,1.164,-.065,.051,.050),(.837,1.165,-.065,.049,.047)],gold,18)
    for i in range(3):
        x=side*(.868+.020*i)
        lozenge(hand,'Dorsal leather plate',x,1.197,-.059,.016,.011,.019,jade)
    lozenge(hand,'Gilt glove pin',side*.854,1.201,-.040,.011,.011,.011,gold)
    lozenge(foot,'Curved iron toe cap',side*.168,.068,.080,.046,.039,.059,gun)
    tube(foot,'Welt stitching',[(side*.126,.054,.035),(side*.135,.048,.111),(side*.17,.044,.137),(side*.199,.051,.107),(side*.205,.055,.04)],.0038,gold)

# Curved, faceted ceremonial blade. Asset hidden until the mission grants it.
hilt=-.885
tube('PalmR__Weapon','Wrapped weapon handle',[(hilt,1.205,-.075),(hilt,1.154,-.075),(hilt,1.072,-.075)],.018,dark,10)
for i in range(6):
    lozenge('PalmR__Weapon','Handle gilt tie',hilt,1.082+i*.017,-.056,.013,.005,.004,gold)
tube('PalmR__Weapon','Swept bronze guard',[(hilt-.085,1.055,-.068),(hilt-.040,1.072,-.073),(hilt,1.067,-.074),(hilt+.040,1.072,-.073),(hilt+.085,1.055,-.068)],.011,gold,11)
blade=[(1.064,hilt,.031),(1.005,hilt,.036),(.78,hilt+.014,.035),(.52,hilt+.050,.030),(.335,hilt+.096,.004)]
vs=[]
for h,x,w in blade:vs+= [(x-w,h,-.073),(x,h,-.053),(x+w,h,-.073),(x,h,-.092)]
fs=[]
for i in range(len(blade)-1):
    for j in range(4):n=i*4;k=(j+1)%4;fs.append((n+j,n+k,n+4+k,n+4+j))
fs.extend([(0,1,2,3),(16,19,18,17)])
mesh('PalmR__Weapon','Curved ward blade',vs,fs,steel,False)
tube('PalmR__Weapon','Jade fuller',[(-.887,1.04,-.051),(-.876,.829,-.050),(-.847,.62,-.050),(-.804,.47,-.051)],.005,glass)
# The idle clip rotates the wrist out of the T-pose. Orient the visual blade
# down and away from the knees in the game pose instead of through the legs.
grip=Vector(xyz((hilt,1.155,-.075)))
wr=Vector(xyz((.12,-1,0))).rotation_difference(Vector(xyz((-.9665,.2195,.1327))))
for blade_part in parts['PalmR__Weapon']:
    for vtx in blade_part.data.vertices:
        vtx.co=grip+wr@((vtx.co-grip)*.82)

# Recalculate normals, then one combined mesh per named mount with material slots.
for group,objects in parts.items():
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objects:ob.select_set(True)
    bpy.context.view_layer.objects.active=objects[0]
    bpy.ops.object.join()
    result=bpy.context.object;result.name='MOUNT_'+group
    bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT');bpy.ops.mesh.normals_make_consistent(inside=False);bpy.ops.object.mode_set(mode='OBJECT')

out=Path(sys.argv[sys.argv.index('--')+1]) if '--' in sys.argv else Path('assets/jade-warrior-wardrobe.glb')
out.parent.mkdir(parents=True,exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB',export_yup=True,export_animations=False,
                         export_cameras=False,export_lights=False,export_texcoords=False,export_normals=True)
print('WARRIOR_MOUNTS', len(parts), sorted(parts))
