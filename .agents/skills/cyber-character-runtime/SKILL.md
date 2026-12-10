---
name: cyber-character-runtime
description: Validate a CyberWorld character GLB, clips, skin and load budget in Three.js, then playtest the entire Entry Mission.
---

# Runtime character acceptance

1. Read the character record and verify source license/budget. Run `python scripts/validate_character_rig.py <candidate.glb>` for a candidate that uses the preview's rig ABI; remaps or new skeletons must update the contract and loader explicitly. A pass checks the supported GLB layout, weights, bind matrices, names and motion tracks, not deformation quality.
2. Use `--hero-materials` to additionally require UVs and base color, packed metal/roughness and normal maps on skinned materials. Passing map presence is not material approval. Run `python scripts/validate_wardrobe.py` if rigid attachments changed.
3. Load through the same GLTFLoader/Mixer as the mission. Inspect front/profile and chase camera stills plus video of Idle → Run → Roll → Attack → Idle; inspect knees, elbows, neck, cape, hair and hand grip. Verify W moves toward camera forward and visual chest faces displacement even after turning; S, strafe, drag and touch remain correct.
4. Play from Play to White Gate using only real controls, exercise camera, interaction labels, equipment and restart. Verify load failures are visible and can retry, no privacy or publication regressions. Record WebGL platform, device, sizes, frame times and failure cases. Desktop Chromium software rendering is not phone or GTX performance, nor Unreal acceptance.
5. Source, concept, static validation, motion QA and publication are separate statuses. Do not promote a preview to release solely because checks passed.

Reference: [Three.js Animation System](https://threejs.org/manual/pages/animation-system.html).
