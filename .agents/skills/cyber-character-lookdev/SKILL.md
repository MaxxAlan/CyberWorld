---
name: cyber-character-lookdev
description: Design and review CyberWorld characters from source references, production turnarounds and PBR materials. Use when creating or replacing faces, bodies, hair, costumes or hero art.
---

# Character look development

1. Start with authorized references. Record provenance and public-use scope in the character record; private images and textures stay outside the public checkout. Keep generated concept art labeled as concept, not gameplay.
2. Establish a neutral head sheet (front, ¾, profile) and full-body A-pose front/side/back. For the Warrior, preserve a tapered face, narrow reddish-brown eyes, an angular brow and swept auburn hair. Compare eye height, nose/chin projection, silhouette and profile before choosing an iteration. Concept turnarounds are guides, not dimensions or textures to project blindly.
3. Sculpt body/head and retopologize with deformation loops around eyes, mouth, shoulders, elbows, hips and knees. Separate scalp cards, soft fabric and rigid armor. Review a clay pass before adding details.
4. Paint/bake separate base color, normal and roughness/metalness maps: skin isn't metal and needs controlled specular and nonuniform roughness; leather/cloth scatter highlights; exposed metal and worn edges can be metallic. No baked hero lighting in base color. Use Blender's glTF export rules for tangent-space normal and packed roughness/metalness; keep the editable master outside the public deploy.
5. Review an evenly lit close-up and ¾ head, full-body back/front and gameplay distance under the actual mission's lighting. Review black levels, oil/plastic sheen, silhouette, hair aliasing and consistent face across angles. Record images, revision and verdict. Passing automated checks or making a beautiful key visual does not pass look development.

References: [Blender glTF export](https://docs.blender.org/manual/en/latest/addons/scene_gltf2.html). Anatomy is a proportion and joint reference. Topview, Diorama and Build 3D Game Rooms are useful for staging; Thrixel static output is not a deform rig. Visualization can communicate proportions but doesn't validate skinning.
