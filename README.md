<div align="center">

# CHƯ GIỚI · CYBER WORLD

**Beyond the White Gate.**

An open-world action RPG in development, built around exploration, combat, player choice and an evolving society of autonomous characters.

[**PLAY WEB DEMO**](https://maxxalan.github.io/CyberWorld/) · [World Atlas](https://maxxalan.github.io/CyberWorld/atlas.html) · [World Preview](https://maxxalan.github.io/CyberWorld/world-preview.html)

![CyberWorld — original concept key art, not gameplay](assets/hero.webp)

![Status](https://img.shields.io/badge/Status-In%20Development-176b60) ![Genre](https://img.shields.io/badge/Genre-Action%20RPG-333333) ![Platform](https://img.shields.io/badge/Platform-Web%20%7C%20PC-333333)

</div>

## The world

Awaken beneath the mountain, discover your vocation, face the guardian Rốn Thủ and cross the White Gate. Beyond it lies the foundation of a world where inhabitants work, trade, form relationships and respond to changing circumstances.

CyberWorld aims to make NPCs participants in the world rather than static quest dispensers. The long-term design combines authored storytelling with systemic simulation and character-level knowledge graphs.

## Play the Entry Mission

The standalone browser chapter requires no account, payment or installation. It presents nine authored story beats with full and quick routes (design estimates: approximately 35 and 19 minutes).

- Discover eleven vocation doors; Warrior is the currently playable vocation.
- Recover your weapon, learn combat and confront Rốn Thủ.
- Accept the Instructor's optional reward or leave without it.
- Explore the White Gate and regional world preview systems.

| Action | Desktop |
| --- | --- |
| Move | WASD / arrow keys |
| Interact | E |
| Attack | J |
| Dodge | Space |
| Guard in practice | K |
| Recover position | R |

Touch controls are available. A WebGL-capable browser is required for 3D gameplay. Some experimental systems are opt-in; mobile performance and device compatibility remain under validation.

## Development scope

| System | Current scope |
| --- | --- |
| Entry Mission | Browser vertical-slice prototype, checkpoints and combat |
| Character | Warrior rig, original Jade wardrobe and experimental animation/material systems |
| World | Deterministic village and cave layouts, navigation and streaming previews |
| NPCs | Local schedules, relationships, knowledge and server-side simulation foundations |
| Economy | Local markets, merchants, trade, inventories and experimental regional settlement |
| Caves | Encounter, pursuit, trophy and progression prototypes |
| Persistence | Browser saves, recovery and cooperative writer locking |
| Physics | CPU implementations and experimental WebGPU diagnostics |

Features in this repository may be review-only, gated or incomplete. The presence of source code does not establish production readiness or successful end-to-end integration.

## World-scale ambition

| Design target | Scope |
| --- | --- |
| NPC identity space | 24,000,000 reserved addresses |
| Entry population | 200 NPCs target |
| Regional layouts | 30 villages and 30 caves |
| Character intelligence | Individual knowledge graphs and shared world relationships |
| Long-term platform | PC-first action RPG with a browser experience |

The reserved NPC address space is **not** a claim of 24 million instantiated, concurrent or independently verified AI characters. Large-scale simulation, server capacity and production assets require separate acceptance.

## Technology

| Layer | Implementation |
| --- | --- |
| Web experience | HTML, CSS, JavaScript modules, Three.js |
| Rendering and physics research | WebGL, WebGPU, workers, adaptive quality |
| Asset production | Blender, GLB/glTF, procedural geometry |
| World service | Node.js 22+, PostgreSQL |
| Native game direction | Unreal Engine 5.4, C++ and Blueprint |

This public repository contains the browser experience, simulation foundations and development tooling. It is not the private Unreal Engine source repository.

## Run locally

```bash
git clone https://github.com/MaxxAlan/CyberWorld.git
cd CyberWorld
python -m http.server 4173
```

Open [localhost:4173](http://localhost:4173). The browser preview may require internet access for pinned rendering dependencies.

Validate and assemble the public build:

```bash
python scripts/validate_public.py
node --test scripts/mission.test.mjs
python -m http.server 4173 --directory _site
```

An offline review archive can be assembled using [package_preview.py](scripts/package_preview.py). The optional [world service](server/) is separate from the standalone browser entry point.

## Repository

| Path | Purpose |
| --- | --- |
| [index.html](index.html) | Public landing page |
| [play.html](play.html) | Entry Mission runtime |
| [atlas.html](atlas.html) | World and mission presentation |
| [world-preview.html](world-preview.html) | Regional exploration review |
| [world-sync.html](world-sync.html) | World synchronization review |
| [assets/](assets/) | Runtime modules, art and models |
| [server/](server/) | World simulation and persistence service |
| [scripts/](scripts/) | Validation, packaging and automated tests |
| [tools/](tools/) | Asset production and review tools |
| [.agents/skills/](.agents/skills/) | Project-specific production workflows |

## Roadmap

- Stabilize the integrated browser gameplay loop, including regional travel and recovery.
- Complete production-quality character, creature, environment, animation and audio assets.
- Validate NPC intelligence, economy and persistence across increasingly large populations.
- Establish reproducible browser, mobile, hardware and server performance evidence.
- Integrate validated systems into the long-term native game production pipeline.

CyberWorld is an ambitious project targeting AAA-quality presentation, not a released AAA game. No commercial release date or production-scale performance guarantee has been announced.

## Development history and contact

For engineering history, see [commits](https://github.com/MaxxAlan/CyberWorld/commits/main/), [pull requests](https://github.com/MaxxAlan/CyberWorld/pulls) and [issues](https://github.com/MaxxAlan/CyberWorld/issues). Earlier technical development logs remain available in the Git history of README.md.

Publishing, co-development, technical art, animation, audio and QA enquiries are welcome through the [partnership form](https://github.com/MaxxAlan/CyberWorld/issues/new?template=partnership.yml). Do not post confidential information in public issues.

## Intellectual property

© CyberWorld project / MaxxAlan. All rights reserved in original project IP. Public access does not grant permission to reuse the game's name, lore, characters, artwork or proprietary materials.

The provisional Warrior animation body uses the [Quaternius Animated Knight Pack (CC0)](https://quaternius.com/packs/knightcharacter.html); third-party components retain their respective licenses. The original landing key art is generated concept artwork, not a gameplay screenshot.

---

<div align="center">

**CHƯ GIỚI · CYBER WORLD**

[Enter the world](https://maxxalan.github.io/CyberWorld/)

</div>
