---
name: cyber-ohmygame-bridge
description: Use the reviewed OhMyGame studio workflow as optional tooling for generating or retargeting CyberWorld character candidates, while keeping Blender and Three.js release checks independent.
---

# OhMyGame bridge for CyberWorld

Upstream: [WhiteTowerAI/ohmygame](https://github.com/WhiteTowerAI/ohmygame/tree/af8e9830e58de5388bc457a0ce6abb42ff27a6db), Apache-2.0. This bridge contains project-specific instructions, not a vendored app or runtime dependency. Do not run upstream setup scripts automatically.

1. **Discover**: Only use `ohmygame-studio` if available from the already connected user-owned desktop app. Read the project ID and verify the preview targets CyberWorld review. If missing, continue Blender and local Three.js; do not start a provider job, make up tool results, change desktop settings or put credentials in Git. The [official MCP guide](https://github.com/WhiteTowerAI/ohmygame/blob/af8e9830e58de5388bc457a0ce6abb42ff27a6db/docs/external-agents.md) describes the Windows Settings → MCP Server → Connect option.
2. **Prepare**: Keep original references local. Prepare uncluttered, matched orthographic views of the same approved design. Supply front, left, back and right separately when supported. When only front and one side exist, do not mirror the design: this Warrior has armor and fur asymmetry. State exactly which files, provider, scope and spend ceiling the user has approved before any upload or credit-spending call.
3. **Generate once, review before rigging**: If approved and available, request a textured PBR candidate via the existing tools (`generate_3d_asset`, then job status). Keep generation and rigging separate; a generated mesh or automatic rig is not a release. Keep provider output in a private staging folder. Inspect visual silhouette, face likeness and material response without baking the reference lighting into base color. Check output rights before putting anything in the public repository.
4. **Rig and retarget**: Only send an approved geometry revision to `animate_3d_asset`. Keep Blender as the editable source and run the deformation checklist; signature and clip naming differ from CyberWorld's existing runtime. Retarget explicit Idle, Run, Roll and attack; no silent fallback to Idle. Validate with `python scripts/validate_character_rig.py path/to/hero.glb --hero-materials` after mapping the rig.
5. **Capture and verify**: Use the upstream open → act → capture → close pattern on the review build. If the desktop is unavailable, use local Chromium; collect front, ¾/profile, actual chase camera and the same animation poses before and after with matched lighting. Record observed pose/frame, loads, and unresolved art gaps. A game renderer reading a GLB does not establish visual parity.
6. **Release stays separate**: Do not install this into the public demo, make purchases, send internal media to a service, change GitHub Pages, or publish via OhMyGame as part of this workflow.
