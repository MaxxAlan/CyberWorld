---
name: cyber-character-rig
description: Build, bind, weight and verify a deforming character skeleton for CyberWorld; transfer and bake motion for Three.js or Unreal.
---

# Rig, skin and motion

1. In Blender, normalize dimensions and transforms before binding. Record height, feet at ground, export axis and bind pose. Public web uses metres, Y up, visual forward +Z and in-place locomotion driven by the game; check a physical forward feature on the mesh. Unreal uses a separately checked FBX preset. Never compensate a reversed model by reversing input.
2. Build an A-pose deform hierarchy: root → pelvis → spine/neck/head; clavicle through hand/fingers; thigh, knee, ankle and toes. Keep named hand/weapon sockets and keep control/pole bones separate from exported deform joints on the next master rig. Rigify or custom Blender controls are authoring choices, not runtime prerequisites.
3. Skin soft parts with normalized weights and a maximum of four influences per vertex on web. Review shoulders raised, elbows/knees at 90° and deep crouch, both wrists gripping, and head rotation. Correct collapsed volumes, rigid plates crossing joints, fabric pinches and interpenetration. Weight/bind checks do not prove poses look natural.
4. Bake idle, run, roll and sword attack. Author separate walk/stop transitions if needed. Clear in-place motion on web and keep root motion policy explicit for Unreal. For Unreal retarget from the intended source to matching chains, align A-pose, then verify foot contact, stable hips, sockets and animation in the actual editor.
5. Hand the exported GLB and clip/bone mapping to cyber-character-runtime. A connected wardrobe or a static generated mesh is not a new skinned character. Document exactly what deforms and what was only socketed.

References: [Blender glTF export](https://docs.blender.org/manual/en/latest/addons/scene_gltf2.html), [Unreal IK Rig retargeting](https://dev.epicgames.com/documentation/en-us/unreal-engine/ik-rig-animation-retargeting-in-unreal-engine).
