"""Validate the entry mission's embedded GLB rig contract (standard library only)."""
import argparse
import json
import math
from pathlib import Path
import struct
import sys

REQUIRED = {"Hips", "Torso", "Neck", "Head", "UpperArm.L", "UpperArm.R",
            "LowerArm.L", "LowerArm.R", "Palm.L", "Palm.R", "UpperLeg.L",
            "UpperLeg.R", "LowerLeg.L", "LowerLeg.R", "Foot.L", "Foot.R"}
CLIPS = {"Idle", "Run", "Roll", "Run_swordAttack"}
COMPONENT = {5121: "B", 5123: "H", 5126: "f"}
DIM = {"SCALAR": 1, "VEC4": 4, "MAT4": 16, "VEC3": 3}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_glb(path):
    raw = path.read_bytes()
    require(len(raw) >= 28 and struct.unpack_from("<4sII", raw) == (b"glTF", 2, len(raw)),
            "invalid GLB 2 header")
    n, tag = struct.unpack_from("<I4s", raw, 12)
    require(tag == b"JSON" and 28+n <= len(raw), "invalid JSON chunk")
    doc = json.loads(raw[20:20+n])
    size, tag = struct.unpack_from("<I4s", raw, 20+n)
    require(tag == b"BIN\x00" and 28+n+size == len(raw), "invalid embedded BIN chunk")
    return doc, raw[28+n:]


def validate(path, hero_materials=False):
    doc, data = read_glb(path)
    require(len(doc["buffers"]) == 1 and not doc["buffers"][0].get("uri"), "expected embedded geometry")
    require(all(not image.get("uri") for image in doc.get("images", [])), "expected embedded images")
    nodes = doc["nodes"]

    def accessor(index):
        a = doc["accessors"][index]
        v = doc["bufferViews"][a["bufferView"]]
        require("sparse" not in a and v["buffer"] == 0, "unsupported sparse/external accessor")
        read = struct.Struct("<" + COMPONENT[a["componentType"]] * DIM[a["type"]])
        offset = a.get("byteOffset", 0)
        stride = v.get("byteStride", read.size)
        count = a["count"]
        base = v.get("byteOffset", 0)
        require(count > 0 and offset >= 0 and stride >= read.size and base >= 0 and
                offset+(count-1)*stride+read.size <= v["byteLength"] and
                base+v["byteLength"] <= len(data), "accessor outside buffer view")
        return a, [read.unpack_from(data, base+offset+i*stride) for i in range(count)]

    skinned = [node for node in nodes if "skin" in node and "mesh" in node]
    require(skinned, "no skinned mesh")
    vertices = 0
    animated_joints = set()
    for node in skinned:
        skin = doc["skins"][node["skin"]]
        joints = skin["joints"]
        names = [nodes[i].get("name") for i in joints]
        require(len(joints) == len(set(joints)) and len(names) == len(set(names)), "duplicate joints")
        require(REQUIRED <= set(names), f"missing required bones: {sorted(REQUIRED - set(names))}")
        bind, transforms = accessor(skin["inverseBindMatrices"])
        require(bind["type"] == "MAT4" and bind["componentType"] == 5126 and
                len(transforms) == len(joints) and all(all(map(math.isfinite, m)) for m in transforms),
                "invalid inverse bind matrices")
        animated_joints.update(joints)
        for p in doc["meshes"][node["mesh"]]["primitives"]:
            attrs = p["attributes"]
            ji, jrows = accessor(attrs["JOINTS_0"])
            wi, wrows = accessor(attrs["WEIGHTS_0"])
            require(ji["componentType"] in (5121, 5123) and not ji.get("normalized") and
                    ji["type"] == wi["type"] == "VEC4" and "JOINTS_1" not in attrs and
                    "WEIGHTS_1" not in attrs, "expected up to four influences per vertex")
            require(len(jrows) == len(wrows) == doc["accessors"][attrs["POSITION"]]["count"],
                    "weight/position counts mismatch")
            divisor = {5121: 255, 5123: 65535, 5126: 1}[wi["componentType"]]
            require(divisor == 1 or wi.get("normalized"), "integer skin weights must be normalized")
            for js, ws in zip(jrows, wrows):
                require(all(0 <= j < len(joints) for j in js) and
                        all(math.isfinite(w) and 0 <= w <= divisor for w in ws) and
                        abs(sum(ws)/divisor - 1) <= .005, "invalid joint index or non-normalized weights")
            if hero_materials:
                m = doc.get("materials", [])[p["material"]]
                pbr = m.get("pbrMetallicRoughness", {})
                require("TEXCOORD_0" in attrs and "baseColorTexture" in pbr and
                        "metallicRoughnessTexture" in pbr and "normalTexture" in m,
                        f"hero material missing UV/base color/metal-rough/normal: {m.get('name')}")
            vertices += len(wrows)

    clips = {a["name"]: a for a in doc.get("animations", [])}
    require(CLIPS <= clips.keys(), f"missing clips: {sorted(CLIPS - clips.keys())}")
    for name in sorted(CLIPS):
        clip = clips[name]
        has_motion = False
        for c in clip["channels"]:
            if c["target"].get("node") not in animated_joints:
                continue
            s = clip["samplers"][c["sampler"]]
            _, times = accessor(s["input"])
            _, rows = accessor(s["output"])
            factor = 3 if s.get("interpolation") == "CUBICSPLINE" else 1
            require(len(rows) == len(times)*factor and all(math.isfinite(t[0]) for t in times) and
                    all(b[0] > a[0] for a, b in zip(times, times[1:])) and
                    all(all(map(math.isfinite, row)) for row in rows), f"invalid bone track in {name}")
            pose = rows[1::3] if factor == 3 else rows
            has_motion |= any(any(abs(x-y) > 1e-5 for x, y in zip(pose[0], row)) for row in pose[1:])
        require(has_motion, f"no changing bone pose in {name}")
    return len(animated_joints), vertices, len(CLIPS)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("glb", nargs="?", type=Path,
                     default=Path(__file__).resolve().parents[1] / "assets/warrior-preview.glb")
    cli.add_argument("--hero-materials", action="store_true")
    args = cli.parse_args()
    try:
        joints, vertices, clips = validate(args.glb, args.hero_materials)
    except (ValueError, OSError, KeyError, IndexError, struct.error, TypeError) as e:
        print(f"FAIL: {args.glb.name}: {e}", file=sys.stderr)
        return 1
    print(f"PASS: {args.glb.name}: {joints} joints, {vertices} weighted vertices, {clips} animated clips")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
