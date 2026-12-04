---
name: cyber-tripo-asset-review
description: Prepare Tripo character candidate generation and rigging for CyberWorld and record local GLB comparison videos without sending private data or depending on Tripo at runtime.
---

# Tripo character candidates and animation review

Read the [pinned upstream reference](https://github.com/MeterLong/tripo-skills/blob/ce707a6af60e4ad7804aa1ca355cfeb1171837f4/SKILL.md) for workflow background. The snapshot contains only a skill document, not a runtime or a video renderer. It describes a third-party proxy; don't send files, URLs or user identifiers to that host. The repository has no license file at that revision, so this is a project-specific workflow, not a copied skill.

- **Provider**: use the official Tripo account or the project-specific OhMyGame bridge if already configured and authorized. Consult [official API docs](https://developers.tripo3d.ai/en/docs/animations-rig). No keys in source, command history, chat, client-side code or logs. Check entitlement/cost before one generation. Don't transmit private references without permission for those files and that provider.
- **Build and rig**: start from separate, approved A-pose views; preserve identity, sided costume and all limbs. Generate a textured PBR GLB. Review unrigged head and silhouette before paying for a rig. Check riggability, rig once, then retarget from the rig job (not the original static geometry job). Keep the original GLB separately and preserve provenance. Use the approved project skeleton and clip mapping. Never silently replace the native roll with a jump or missing Idle.
- **Video is separate**: playable animation is skeleton/clip data, not a video. Open `tools/character-review/` from a local HTTP server with the vendor files described there. Load two embedded GLBs, compare with identical framing/light and select the exact clip, or leave bind pose for a turntable. Record WebM. If delivery requires MP4, use FFmpeg and verify output dimensions/duration. Label no-clip turntables as such. Do not use image-to-video artifacts as model acceptance.
- **Promotion**: review geometry at front, ¾, profile and gameplay distance; record moving poses; gate materials/skinning with the CyberWorld skills. Require an original concept/hair/face match and wearable clearance before changing the public model. This workflow adds no hosted feature or build dependency.
