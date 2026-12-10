# Chư Giới Cyber World — Public Project Showcase

**Chư Giới Cyber World** is a PC-first open-world action RPG in development. This repository is the public-facing project presentation for players, publishers, production partners and prospective supporters.

The page is designed as a compact project pitch, not as a mirror of the private Unreal Engine source repository.

## Explore

- Interactive Three.js 3D mission diorama with sculpted terrain, curved shrine portals, 11 physical class-door silhouettes, anatomy-based character figures, the Rốn Thủ creature, four arena pillars and the mist-courtyard NPC scene.
- Nine authored mission beats, with FULL (~35 min) and QUICK (~19 min) routes.
- Internationalized public UI with English as the default and selectable Vietnamese, Simplified Chinese, Japanese and Korean locales. Locale selection is saved locally and missing catalog entries fall back to English.
- Eleven physical class doors, the Rốn Thủ boss arena, the Giáo Quan choice and the six-tier gate wall.
- A small interaction experiment for accepting or ignoring the first offer and selecting one one-time reward.
- A public summary of the game vision, design pillars, MVP boundary, production snapshot and partner opportunities.

## Run locally

The showcase is a static site. Serve this directory with any static web server:

```bash
python -m http.server 4173
```

Open http://localhost:4173. The 3D map loads Three.js 0.180.0 from a pinned jsDelivr URL. A network connection and WebGL are required for the 3D preview; the project brief and mission information remain readable without it. The language menu starts in English; users can switch locale at any time.

## GitHub Pages

One-time repository setup by an administrator: open **Settings → Pages → Build and deployment**, choose **GitHub Actions** as the source, then run the **Deploy public showcase** workflow from the Actions tab. The workflow validates the HTML, assembles a clean `_site/` artifact and deploys that folder.

## Project snapshot

| Area | Public summary |
|---|---|
| Genre | Open-world action RPG |
| Primary platform | PC-first |
| Engine baseline | Unreal Engine 5.4 |
| Runtime approach | C++ and Blueprint |
| MVP target | Warrior class, one area, combat, NPC quests, one boss, save/load |
| Initial network scope | Solo offline |

The MVP is a **production target**, not a claim that the game is complete or released. The public 3D diorama is a cinematic design reconstruction of the authored Entry Mission layout. Its web geometry is presentation art, not the playable Unreal build, final character/creature assets or a claim that the in-engine implementation is complete.

## Production transparency

Game vision and Entry Mission design are documented. The Unreal project foundation and art/automation pipelines are in production. Playable validation, combat tuning, performance work and external playtesting remain gates before claiming a completed vertical slice.

No funding target, valuation, release date, revenue forecast or investment-return promise is published. Those topics should be discussed with a shared production plan and validated assumptions.

## Partnership

The project welcomes serious enquiries about publishing, distribution, co-development, funding, Unreal engineering, technical art, environment/character production, animation, audio and QA.

[Open a partnership enquiry](https://github.com/MaxxAlan/CyberWorld/issues/new?template=partnership.yml). Please do not post confidential commercial terms or sensitive personal information in a public issue.

## Intellectual property

This repository is public for project presentation and review. No license is granted to reuse the game's name, lore, characters, artwork or other project IP. Contact the project owner before reusing any material.

## Entry Mission web prototype

The rebuilt title page provides a direct **Play → play.html** route. It has no signup, checkout, or download step. It opens a standalone first-person Three.js interpretation of the public nine-beat route; Warrior is the one playable vocation. The optional Instructor reward and practice room can be skipped without locking the exit. The atlas preserves the original public design presentation.

Run `python scripts/validate_public.py`, `node --test scripts/mission.test.mjs`, then `python -m http.server 4173 --directory _site`. Move with WASD or arrows, interact with E, strike with J, dodge with Space; K guards in optional practice. Touch controls are provided. The browser saves completed milestones and choices locally. Reload resumes from the current checkpoint and resets partial combat/training. Replay starts at Awakening.

Art provenance: the landing key art is original generated concept art for this rebuild and is labeled as such on the page. Three.js gameplay uses the existing public scene and new original procedural meshes/textures. No private Unreal content, HoYoverse assets, or third-party game likenesses were used. This is a web vertical slice, not an AAA production deliverable, and is not the complete Unreal game. Character animation, authored audio and handheld hardware performance remain separate gates.

### Avatar and traversal follow-up

The preview now uses a third-person follow camera. WASD and touch inputs are projected onto the camera's horizontal axes; **R** returns to the current objective and resets the camera without removing the weapon, seal or chosen reward. The bundled Warrior is a temporary rigged 3D test asset, not the final Chư Giới character. Original [Animated Knight Pack by Quaternius (CC0)](https://quaternius.com/packs/knightcharacter.html), [source GLB conversion](https://github.com/ilrein/warptracker/blob/main/public/models/knight.glb); unused clips removed, armor recolored and an original cape added at runtime.

### Presentation and interaction pass

The original Warrior rig faces +Z; the adapter no longer rotates the model 180° against movement. Eleven numbered vestibule doors and the six progression tiers have localized in-world signs; only Door 06 (Warrior) is playable. The contextual **E** button is also clickable/tappable and only shows on a valid target. Sound starts after the first movement or click; **Sound** mutes it and remembers the setting. Original Web Audio cues and modest reduced-motion-aware particles are generated on device. Placeholder character/BGM remain distinct from production art and sound.

### Jade Warrior visual slice

`assets/jade-warrior-wardrobe.glb` is an original Blender wardrobe and curved ceremonial blade, not a renamed stock model. Jade, bronze, iron, woven cloak and enamel are separate treatments. Fourteen mounts bind to the existing CC0 animation skeleton and the blade becomes visible after the chest. Rebuild with `blender -b --python scripts/build_jade_warrior.py -- assets/jade-warrior-wardrobe.glb`; validate with `python scripts/validate_wardrobe.py`. The Awakening courtyard also has new pavers, lantern wings, roof tiles and ground cover. The original CC0 mesh remains underneath as the animation body; other NPCs and the boss do not receive a new wardrobe in this slice.

### Character production skills
Project skills live in `.agents/skills/`: [Look development](.agents/skills/cyber-character-lookdev/SKILL.md), [Rig and deformation](.agents/skills/cyber-character-rig/SKILL.md), and [Runtime acceptance](.agents/skills/cyber-character-runtime/SKILL.md). They cover separate proof stages and do not ship on GitHub Pages.

```sh
python scripts/validate_character_rig.py
python -m unittest discover -s scripts -p test_character_rig.py
python scripts/validate_character_rig.py path/to/hero.glb --hero-materials
```

The current public preview uses a CC0 deform skeleton plus the original mounted Jade wardrobe. It passes the preview rig check but intentionally does not meet the mapped hero-material gate. The flags don't grade artwork, skin deformation quality or Unreal import.

Optional tooling: [OhMyGame bridge](.agents/skills/cyber-ohmygame-bridge/SKILL.md) pins the upstream studio workflow for candidate generation, retargeting and playtest capture. The public web build does not depend on the desktop app, a provider or cloud generation.

[Tripo candidate and local video review](.agents/skills/cyber-tripo-asset-review/SKILL.md) separates provider generation/rigging from [local WebM capture](tools/character-review/README.md). It does not use the referenced third-party proxy or ship to GitHub Pages.

[Kiln asset reviews](tools/kiln-asset-review/README.md) are an optional local authoring workflow for generation briefs and evidence-based character acceptance. The built-in dataset contains earlier failed candidates, not provider-generated meshes. Nothing from this tool is shipped to Pages.

### Play the PR build offline

A passing PR check attaches `CyberWorld-Entry-Mission-Review.zip` in GitHub Actions. Extract the complete archive and run `PLAY-WINDOWS.bat` (Python 3.8+), then click **Play**. The launcher serves only loopback on the stable port 8765 so browser saves persist between launches; Three.js is included. No installation of Node or internet is needed to play. The Warrior model is provisional.

To rebuild, run `python scripts/package_preview.py CyberWorld-Entry-Mission-Review.zip --commit <full-source-sha>`. This validates the same public allowlist, verifies the pinned Three.js release bytes and records the SHA-256 of every bundled file. This is a review artifact, not a Pages deployment.

### Landscape art pass (review)

The browser route now has layered karst silhouettes, terraced temple eaves, water and pine stands, a weathered arena colonnade and a distinct White Gate courtyard. The added set dressing uses reusable or instanced geometry and leaves mission coordinates, checkpoints and collision rules intact. This pass does not claim the Warrior has final art or use any private Unreal asset.

### Physics WebGPU validation (review branch)

The GPU physics probes are experimental diagnostics, not the default gameplay
backend. Run the CPU references and browser checks separately:

```sh
node --test scripts/test_physics_webgpu.mjs scripts/test_webgpu_qa.mjs
python -m pip install playwright==1.65.3
python -m playwright install chromium
python scripts/run_webgpu_qa.py --output webgpu-qa-software.json
python scripts/run_webgpu_qa.py --hardware --output webgpu-qa-hardware.json
```

Use `--chromium PATH` to select a compatible installed browser. The first browser
run requests SwiftShader for correctness checks; it does not measure a physical
GPU. Hardware mode rejects reported fallback or known software adapters and
requires explicit adapter metadata for every probe. This is a browser-reported
classification, not independent hardware attestation. Both modes exit nonzero
on blocked or failed checks and save the reason, adapter metadata, shader
diagnostics and case results. The smoke suite uses 48 bodies per probe (cloth:
357 vertices); it is not a large-scene performance benchmark. No gameplay
backend is promoted by these tests automatically.

### Packaged gameplay browser QA

`python scripts/run_gameplay_qa.py review.zip --output gameplay-qa` exercises the
actual offline review archive using Chromium and SwiftShader. The workflow builds
the archive from the pinned Three.js release before testing desktop movement,
checkpoint recovery, mobile touch movement and the interactive pond. Screenshots,
JavaScript errors, checkpoints and backend telemetry are retained as artifacts.
The smoke test checks registered physics modules, but does not exercise every
combat, ragdoll or destruction scenario; CPU fallback is reported separately
from GPU execution. This is not a hardware performance or visual AAA gate.

### Live destruction acceptance

The packaged browser suite includes a controlled destruction fixture and a
separate player-driven case. The latter resumes the armed training checkpoint,
walks to the authored straw effigy using WASD, attacks with J, checks per-swing
durability, fragment emission and checkpoint restoration. Its read-only QA
telemetry exposes the actual animated blade and target positions. The live
case selects the CPU fragment solver to separate animation/contact correctness
from GPU adapter availability; GPU physics execution is covered by its separate
workflow. A failing target search is a failed case, not a successful fallback.

### Additive combat animation review

Use `?comboReview=1&combatReview=1` on the play page to combine the existing
three-strike input chain with bounded torso anticipation, alternating twist,
follow-through and a heavier third-strike pose. The authored sword clip and
mounted weapon remain in use. The layer restores original bone rotations each
frame and returns to neutral at either end of the strike. Damage, timings and
quest progression are unchanged; visual quality still requires browser review.

### Hit-stop review

Enable `hitStopReview=1` to briefly slow gameplay time on confirmed prop hits,
fracture or boss damage (42–65 ms at 15% speed). A 120 ms cooldown prevents
stacking, dodge and checkpoint recovery clear the effect, and reduced-motion
preferences disable it. The GPU scheduler still receives unscaled frame time.
The boss browser case checks the effect separately from damage correctness.

### Full-body combat review

Enable `fullBodyCombat=1` to add reversible pelvis weight transfer and
analytic two-bone IK for both legs and the sword arm while standing and
striking. The original animated foot positions and partly retained sword-hand
trajectory are the targets; joint reach is clamped and grip orientation is
preserved. This is a prototype layer, not ground locking or a production
motion-capture replacement. No controller position or damage is modified.
The training browser case records applied frames and IK residuals.

### Combat presentation review

`combatFX=1` enables a sword ribbon sampled from the animated weapon,
combo-specific ribbon colors and procedural strike sounds (with combo review),
and a bounded camera impulse on confirmed material contacts, fractures and
boss hits. The camera offset is applied after follow-camera smoothing and is
never fed back into the player controller. Reduced motion disables the impulse
and ribbon. Live destruction acceptance now tries both approach directions and
logs per-swing evidence; it still fails if the authored target is not destroyed.

### Integrated combat profile

Use `?combatProfile=1` to opt into the combined combat review: inertial locomotion,
combo inputs, torso and full-body animation, hand/foot IK, sword trail, impact
camera, hit-stop, material destruction, elastic targets and skinned ragdoll.
Explicit feature parameters override the preset; GPU flags remain independent.
The default public play behavior is unchanged pending acceptance. The packaged
browser suite adds a seventh case for combined module initialization, sword IK,
guard, dodge and checkpoint recovery. This is not a claim of completed AAA
assets or hardware performance.

### Walkable platform support

Player height, foot IK, shadow and blade/ground contact now use the authored
practice-court and arena top surfaces, not just the rolling terrain beneath
those meshes. Debris and ragdoll solvers still use their original shared
terrain function; platform-aware CPU/GPU debris support is a separate task.
This corrects a visual/collision height mismatch observed in the V0.62
browser evidence. Live target destruction still requires a passing QA case.

### Shared platform collision heightfield

The CPU worker, CPU fallback and GPU shader height functions use the same
practice-court and arena platform definitions as the avatar. The shader
platform checks are generated from the shared constants. The original analytic
terrain remains available for diagnostics; CPU/GPU parity tests include platform
centres, edges and surrounding terrain. This is a vertical heightfield, not a
complete mesh collider. Live sword destruction remains an independent gate.

### Blade-edge calibration

The mounted weapon contact segment and ribbon now derive both endpoints from
the actual Sharpened edge material vertices in the authored wardrobe GLB,
excluding the handle, guard, pommel and rune meshes. The runtime exposes the
calibration source, vertex count and physical span in read-only QA telemetry.
The live destruction case checks calibration before attempting a real strike.
Missing blade geometry disables the contact segment rather than silently
inventing reach. The live target destruction gate remains unchanged.

### Bounded strike pose sampling review

Enable `strikeSampling=1` to evaluate intermediate animated blade poses at
up to 60 Hz of simulated time, capped at six pose evaluations per render frame.
IK layers are restored and reapplied for each sample. Collision consumes the
same swing ID across all samples; mission time and damage are not multiplied.
The default remains unchanged pending browser acceptance. This improves active
strike sampling but does not reconstruct movement or poses for dropped time.

### Combat acceptance baseline (V0.70)

Verified baseline: `3f4c540bf88044190d3dbbf0ffec63ed7041619e` (V0.68).
Public site, WebGPU execution and packaged browser workflows all passed.
Browser evidence: https://github.com/MaxxAlan/CyberWorld/actions/runs/48105288922
Seven cases passed, including two actual sword strikes against the straw target
(2 → 1 → 0 HP), emitted debris and checkpoint restoration. This proves the
review package, not a public deployment or AAA hardware performance.

The subsequent sampling acceptance adds per-strike frame and sample counters,
requires actual sampled strikes in the destruction case and checks the six-pose
budget in the integrated case. It does not require a particular frame rate.
The latest revision must independently pass all workflows before promotion.

### Warrior material microdetail (V0.71)

The current wardrobe GLB has 14 mounts, 50 primitives, 5,484 vertices and no
TEXCOORD_0 attributes. Enable `warriorMaterials=1` for three reusable procedural
64×64 tiled micro-height maps (woven fabric, leather, metal). Missing UVs receive
planar local-coordinate fallback projections; existing UVs are preserved.
Emissive runes are not bumped. This is a material prototype, not a production
unwrap, high-resolution texture bake, new facial asset or AAA sign-off.
The integrated browser case verifies the generated attributes and map count.

### Refined head geometry (V0.72)

Use `headReview=1&highDetailHead=1` for the optional refined anatomical
blockout: 65 cross sections, 128 segments, 8,322 vertices and 16,640 triangles.
The existing proportions are retained while adding denser jaw, nasal, lip
and cheek detail. Higher resolution eye geometry is shared across the facial
parts. The original helmet and combat rig remain unchanged by default.
Manifold topology and dimensions are checked in unit tests; the integrated
browser case verifies the mounted candidate. This is not a scanned or
artist-sculpted production face and is not AAA visual acceptance.

### Face material lookdev (V0.73)

Enable `headReview=1&highDetailHead=1&faceLookdev=1` for procedural skin/hair
micro-height textures and transparent corneal highlights following the existing
blink and gaze animation. Face UVs are planar review projections and hair
ribbons have explicit UVs. These are local material approximations, not a
photographic skin scan, subsurface scattering solver or strand groom.
The boss browser QA now confirms the recovery generation and restarted warning
phase before waiting for actual lethal ragdoll simulation; no damage is injected.

### Facial morph rig (V0.74)

`facialRig=1` with the head review enables four relative mesh morph targets:
jaw opening, lip rounding, brow tension and eye squint. Localized analytic
deltas preserve mesh topology and the existing skeleton. Breathing, combat
tension and blink channels drive weights; optional `run.viseme.open/round`
accept normalized external viseme values. No audio-to-phoneme or dialogue
synchronization system is implemented yet. This is a procedural expression
prototype, not an anatomical muscle solver or a production facial rig.

### Layered hair groom (V0.75)

`hairGroom=1` in the head review enables 27 layered tapered cards (2,565
vertices, 3,888 triangles), batched in one mesh. Roots remain fixed; a bounded
120 Hz damped response drives the ends with partial head-local ellipsoid
clearance. It is a procedural hair-card prototype, not individual strand
simulation, a full scalp collider or neck/shoulder collision. The integrated
browser suite checks the card geometry count and live motion telemetry.

### V0.76 regression hotfix

V0.75 Public Site CI failed with a duplicate `indices` declaration in the
head/hair construction function. The hair index buffer now has its own name.
Both public and browser workflows check every runtime MJS module for syntax
errors before packaging. The new hair candidate remains opt-in. Neck/shoulder
collision work is deferred until the corrected revision passes acceptance.

### Nape hair collision (V0.77)

The optional `hairCollision=1&hairGroom=1` review adds 12 nape cards to the 27
front groom cards (39 cards, 3,705 vertices). Three capsule proxies follow the
neck/head and upper-arm bones in candidate-local coordinates. Free nape card
vertices receive at most three projection passes; roots are not moved.
Unit tests exercise contact, exact-centre fallback and non-contact points.
Browser QA requires the actual bone proxies to be active. The capsules are
approximations, not skinned armor collisions, self-collision or a strand solver.

### Refined limb anatomy (V0.78)

`anatomyDetail=1&armorReview=1` enables 25 rings × 32 radial segments plus
caps per limb (802 vertices, 1,600 triangles). Bounded angle-dependent
elliptical cross sections approximate muscle belly and joint compression;
the original skeleton and gameplay remain authoritative. Armor review keeps
existing garments and overlays the diagnostic surface. This is not a
production skin-weighted body or biomechanical muscle simulation.

### Weighted joint corrective morphs (V0.79)

The existing GLB contains 2,046 weighted vertices with valid normalized weights.
`jointCorrection=1` derives six optional corrective targets from the actual
upper/lower arm and leg weight overlap on Armor and Boots. The morph offsets
follow bind-space vertex normals, are capped at 12 mm per target at avatar
scale, and driven by the animated bend angle. The source skin weights, mesh
connectivity, and skeleton are preserved. This is a limited volume-loss
correction prototype, not dual-quaternion skinning, a collision solver or
artist-authored corrective shapes. Browser QA checks target counts and motion.

### Rig alias hotfix and armor audit (V0.80)

V0.77 packaged browser QA failed only at the three bone-following hair
colliders gate. The new resolver handles dotted source names and GLTFLoader's
sanitized runtime names and rejects non-bone objects. Hair and weighted joint
correction share that resolver. The existing sampled armor review now records
mesh/proxy counts and audit frames; integrated browser QA requires nonempty
armor coverage. Cross-limb penetration candidates are diagnostics, not a
physical collision correction. No mesh displacement or combat constraints
were added in this hotfix. Full CI acceptance remains required.

### Bounded rigid armor response (V0.81)

The opt-in `armorReview=1&armorResponse=1` mode evaluates rigid armor mesh
translations against sampled opposing limb capsules every 0.2 simulation
seconds. A candidate must reduce total sampled penetration without increasing
sample count or maximum depth; displacement is limited to 25 mm. Each audit
starts from the original local attachment position, preventing accumulation.
Weapon, skeleton, gameplay and source mesh topology are untouched. This is
sampled visual correction only; it may miss unsampled intersections, can
leave residual penetration, and does not model armor-to-armor or torso contact.
Browser acceptance checks bounded/non-worsening metrics, while a controlled
unit fixture requires actual improvement. Visual acceptance is still pending.

### Torso-aware armor response (V0.82)

Opt-in `armorReview=1&armorResponse=1&armorTrunk=1` adds two conservative
trunk-core capsules from animated pelvis, chest and neck landmarks. Forearm,
hand and lower-leg armor samples include these capsules in the existing
bounded translation search; shoulder plates and weapon are excluded to
avoid correcting intentional attachment overlap. Post-response torso coverage,
penetration counts and maximum depth are recorded separately. The existing
25 mm cap and non-worsening candidate requirement are retained.
This is approximate sampled collision against limb and trunk proxies, not
full mesh/mesh collision, armor-to-armor contact or a rigid-body solver.

### Armor part pair review (V0.83)

`armorPairs=1` in the optional armor response review adds conservative
spherical proxies derived from each sampled rigid part's root-local bounds.
Same-limb and same-mount contacts are excluded, and separated proxy pairs
are culled before adding candidates to the 25 mm response search. A global
post-response sphere-pair audit rolls back all offsets if pair count or
maximum depth worsens. This is a conservative proxy heuristic, not exact
mesh-mesh collision or a proof of no intersections. Thin parts can be missed.
Browser QA requires nonempty eligible pairs and bounded final metrics.

### Triangle BVH armor audit (V0.84)

`armorBVH=1` with armor response and pair review builds bounding-volume
hierarchies over actual rigid armor triangles, transformed to avatar-local
space. Triangle SAT includes coplanar separating axes. Before/after audits
count eligible part pairs with surface contact; incomplete traversal or a
worse pair count rolls back translations. The node visit cap is 100,000 per
audit, 200,000 for the before/after pair. This is a surface-intersection audit,
not penetration depth, continuous collision detection, containment testing or
an exact mesh contact solver. Same-limb seams remain excluded. Runtime cost
and visual quality require browser acceptance.

### Temporal armor audit and BVH refit (V0.85)

The BVH retains each rigid part's original split topology, refitting bounds
for each pose instead of repeatedly sorting triangles. Before/after trees
are independent. Optional `armorTemporal=1` samples the linear midpoint
between consecutive accepted audit poses (50,000 node visits maximum per
midpoint). The test fixture detects a crossing missed at both endpoints.
This is a discrete temporal diagnostic, not guaranteed continuous collision
or time-of-impact resolution; rapid motion, curved rotation paths and
intersections between sample times can still be missed. No temporal impulse
is applied to gameplay. Browser performance and visual quality are pending.

### Adaptive temporal armor sampling (V0.86)

`armorAdaptive=1` chooses 1–5 intermediate poses using maximum vertex
travel and a 25 mm target step. All samples share a 50,000-node traversal
budget per interval. Telemetry distinguishes capped spacing, incomplete
traversal and first observed contact fraction. A controlled test catches
an intersection at 1/6 of the interval missed at the midpoint. This is
still discrete linear interpolation, not guaranteed CCD or exact TOI;
no new impulse or gameplay constraint is applied. Browser acceptance
and cost measurements are pending.

### Swept armor interval diagnostic (V0.87)

Optional `armorCCD=1` traverses conservative swept BVH bounds and rejects
linear triangle-motion intervals only on disjoint endpoint projections along
a fixed axis. Remaining intervals subdivide to 1/256 of the audit interval,
reporting possible versus confirmed contact and unresolved budget/tolerance.
A shared 20,000-visit budget limits each audit. Unresolved intervals are not
classified as clear. This conservatively brackets possible contact for linear
vertex paths only, not the true curved skeletal motion between audit poses.
It is diagnostic, not an exact TOI or impulse solver; the first possible
interval is not guaranteed to contain an actual intersection. Browser cost
and visual acceptance remain pending.

### Kinematic armor contact impulse candidates (V0.88)

Optional `armorImpulse=1` estimates relative proxy-centre velocity between
armor audits and computes bounded normal and Coulomb-friction impulse
candidates on eligible overlapping sphere proxies. The unit-inverse-mass
velocity change is capped at 1.5 m/s per visual part and supplies an extra
direction to the existing 25 mm translation search. The non-worsening
sphere/triangle rollback checks remain authoritative. This is not persistent
rigid-body velocity integration, mass calibration, torque or a CCD impulse
response; the skeleton is kinematic. Actual contact counts can be zero in
normal play. Browser QA checks tracking and bounds, and unit tests exercise
nonzero contact and friction. Full visual/CI acceptance remains pending.

### Socket-local angular response (V0.89)

Optional `armorAngular=1` estimates sphere-proxy mass and inertia and sums
contact torque about each armor mesh socket. Damped angular velocity is
capped at 2 rad/s; candidate local rotations are capped at 0.10 rad. A
rotation must preserve sampled contact-count/depth bounds of the translation
candidate. Existing global sphere/triangle rollback restores both position
and rotation. Proxy mass is an estimate, not measured armor mass; this is
not a freely simulated rigid body or a coupled impulse solver. The skeleton
remains kinematic. Unit tests cover torque and damping; browser checks bounds.
Actual contact and accepted rotation counts may be zero in ordinary play.

### Damped socket constraints (V0.90)

Opt-in `armorSocket=1` adds persistent socket-local translation and
rotation spring state with a critically damped analytic constant-target
step. Limits remain 25 mm and 0.10 rad. The smoothed candidate must not
worsen sampled contact bounds relative to rest; otherwise the existing
bounded translation search is retained and spring velocity reset. Rotation
and global sphere/triangle rollback remain authoritative. Tests exercise
bounded displacement, return to rest and timestep partition consistency.
This is a kinematic visual attachment constraint, not a free rigid-body
joint solver. Browser acceptance and visual validation are pending.

### Cosmetic armor audit LOD (V0.91)

Optional `armorLOD=1` passes camera distance and smoothed frame duration
from the mission into armor review. The audit interval is 0.2, 0.4 or
0.6 simulation seconds; attack, guard, dodge and boss warning always
request 0.2 seconds. This reduces nominal audit frequency from 5 to 2.5
or 1.67 Hz without changing authoritative combat. Telemetry records actual
audit wall time, skipped frames and active tier. Angular and socket
integration retain their own bounded timestep. The longer interval can
miss curved motion and delays visual correction. No GPU compute kernel
was added, and measured frame-rate improvement remains unverified.

### Resident WebGPU armor broadphase shadow audit (V0.92)

Optional `armorGPU=1` uploads snapshots of up to 64 real armor sphere
proxies into a resident broadphase session using the shared device lease
and scheduler. The asynchronous result is compared with the CPU reference
for the identical snapshot. Only one request can be pending; unavailable
GPU, parity error or device loss retains the CPU path. Session resources
are released at mission stop. WebGPU acceptance includes empty, sparse and
dense fixtures. This is a shadow parity stage: GPU results do not drive
collision response or replace the CPU audit yet, and no speedup is claimed.
Hardware GPU and multi-character performance remain unverified.

### Resident GPU armor sphere narrowphase (V0.93)

Optional `armorGPUContacts=1` consumes the resident GPU broadphase mask
in a second compute pass, without CPU compaction or intermediate readback.
A fixed 64-by-64 contact table stores normal and penetration for the upper
triangle; noncontacts are zero. CPU reference parity checks the same
snapshot and retains the existing fallback. The table costs 64 KiB at
64 proxies. Runtime shadow results include all proxy pairs, before
attachment exclusions; the authoritative CPU correction is unchanged.
Dedicated WebGPU probes cover empty, coincident, sparse and dense contacts.
No GPU contact solver promotion, exact triangle narrowphase acceleration
or multi-character performance claim is made yet.

### Resident GPU armor impulse gather (V0.94)

`armorGPUSolver=1` adds a third GPU pass gathering bounded normal and
Coulomb-friction velocity changes per proxy from a frozen motion snapshot.
Inactive slots and same-limb groups are excluded; the output is capped at
1.5 m/s per part. All three passes use the same resident buffers, with one
final readback. CPU parity uses the same float32 snapshot and contact table.
The WebGPU fixture requires nonzero contacts and bounded output. This is a
shadow Jacobi-style gather, not iterative rigid-body integration, and
coincident-sphere normals follow the GPU contact convention rather than
the original CPU correction's skip convention. No GPU output is applied to
animation yet. Hardware speedup and multi-character scaling remain untested.

### Guarded GPU armor candidate application (V0.95)

Opt-in `armorGPUApply=1` consumes a fully parity-verified GPU impulse
snapshot once. Results older than 300 ms, reordered colliders, center
movement above 12 mm or radius change above 2 mm are rejected. A nonzero
GPU direction can alter the existing bounded translation search only if
its current sampled count and maximum depth do not exceed the CPU
candidate. Socket and global rollback remain active. Telemetry counts
consumed/stale snapshots, changed candidates, accepted/rolled-back parts
and CPU candidates. The CPU still computes its own candidate and audit;
this is guarded visual application, not a GPU-only solver. Ordinary
play may produce zero accepted GPU offsets. Browser acceptance remains
pending and actual acceleration is not claimed.

### Batched multi-character armor physics benchmark (V0.96)

The independent synthetic avatar-local workload scales from 10 to 200
characters with 16 sphere proxies each. A fused WebGPU kernel performs
sphere contact and bounded impulse gather without dense contact tables.
One dispatch and one final readback per batch are compared with the CPU
reference after a warmup. Three measured snapshots per size report mean,
p50, p95 and maximum elapsed times, parity, contact count and resident
buffer bytes (204,816 bytes at 200 characters). This is an isolated
physics benchmark, not 200 rendered NPCs or inter-character collisions.
Software WebGPU timings are not hardware GPU performance; no production
runtime promotion or FPS claim is made. Results are recorded in WebGPU QA.

### Runtime NPC crowd blockout (V0.97)

`crowdReview=1` creates 200 deterministic entry NPC identities and 3,200
instanced low-poly body parts in one mesh. Animated local part centres
feed the same independent-avatar physics kernel and the visible transforms.
CPU reference runs at 5 Hz; optional `gpuCrowd=1` uses a resident shared
GPU session and applies parity-verified results only within the current
batch generation. Visual displacement is limited to 9 mm. Mission stop
releases the mesh and GPU buffers. Browser QA checks actor/proxy counts
and bounded application. NPCs are decorative review blockouts, not
production rigged characters, navigable AI, dialogue or KG entities.
Placement has not been visually cleared against all scenery; there are no
inter-NPC or environment contacts. No FPS or hardware speedup is claimed.

### Local NPC navigation review (V0.98)

Opt-in `crowdNavigation=1` adds a 20 Hz deterministic local steering
step for the 200 entry NPC blockouts. Guard and resident roles use
bounded patrol patches; nearby neighbors and the player produce yielding
steering through a spatial grid. The center lane is reserved for the
player; speed and patrol extent are limited. Walk animation and heading
follow movement. Browser telemetry counts behavior states, neighbor
checks and speed. Tests cover deterministic replay, limits and a close
pair separating. This is local steering, not a navigation mesh, obstacle
pathfinding, collision-proof placement or meaningful autonomous dialogue.
Actual scenery clearance and visual quality remain unverified.

### V0.99 hotfix

Rename the reserved strict-mode identifier `yield` in local NPC steering; preserve the public `yield` behavior state. V0.98 failed the JavaScript syntax gate, so navigation is not yet accepted. No navmesh claim is made.

### Occupancy-grid NPC pathfinding (V1.00)

Opt-in `crowdPathfinding=1` builds a 0.5 m ground-plane occupancy grid
from selected named scene obstacle meshes, including individual instance
bounds. It reserves the central route, inflates obstacles for clearance,
relocates initial NPC positions to distinct free cells, and hides NPCs
that cannot be safely placed nearby. Four-connected A* replans at most
eight actors per 20 Hz steering step, with a 512-node expansion limit
per search. Movement uses a sampled grid segment guard; blocked actors
may slide along a free axis. Telemetry reports placement, planning and
obstacle stops. This is a conservative 2D grid, not a full triangle
navmesh, terrain-slope solver, or complete collision map. The selected
obstacle list and placement require visual acceptance; not all 200 NPCs
are guaranteed visible. Browser QA pending.

### Entry NPC knowledge graph (V1.01)

Opt-in `crowdKnowledge=1` creates a shared graph over all 200 entry NPC
identities, six districts, two factions and a local player entity. Each
NPC has a deterministic occupation, home, faction, goal, daily schedule,
explicit acquaintance links and a bounded 12-event memory. Runtime checks
nearby player encounters twice per simulation second with a per-NPC
cooldown, and QA exposes the nearest profile and graph counters. The
schedule uses an accelerated local clock; it is not yet driving tasks or
navigation. Profiles and relationships are generated placeholders, not
independently authored biographies. This is an in-memory chapter graph,
not persistent storage, an LLM, or the centralized 24-million-NPC service.
Unit and integrated browser tests cover identity, relation and memory bounds.

### Graph-driven NPC decisions (V1.02)

Opt-in `crowdDecisions=1` evaluates the graph profile, schedule and
recent encounter memory twice per simulation second. Occupations select
local work targets; guard patrol, rest, meal, social and prepare states
provide bounded targets to the existing steering/A* system. Nearby
recognized players trigger acknowledgement or giving way. Action changes
invalidate cached paths and add bounded behavior memories. These are
rule-based decisions and placeholder local destinations; no LLM dialogue,
actual profession economy, or persistent world simulation is implemented.
Browser QA records counts, changes and recognition. No live acceptance
claim is made before CI completes.

### Contextual NPC dialogue review (V1.03)

`crowdDialogue=1` enables a non-modal conversation panel for nearby
placed NPCs. Existing E/touch interaction prioritizes mission objectives;
conversation is available outside combat and mission interactions, and
closes on range loss or recovery. Work, district and memory topics use
actual graph context, with Vietnamese and English text (English fallback
for other locales). Greeting records bounded dialogue memory and future
sessions recognize previous conversation. The UI is not an LLM or free
text chat, and no new quest rewards are invented. Unit tests verify graph
context and isolation. Integrated browser QA checks panel availability;
a live conversation traversal is not yet demonstrated by that test.

### NPC local errand engine (V1.04)

Opt-in `crowdQuests=1` exposes offer, accept and report actions in the
NPC dialogue UI. An issuer's occupation selects a local inspection or
survey errand along the existing main route. Only one active errand is
allowed; observed player proximity advances it to ready, and returning
to the issuing NPC permits exactly one claim. A separate in-memory
reputation counter and bounded graph quest memory record completion,
without modifying main quest rewards or inventory. A non-interactive
tracker shows the current errand. Unit tests cover issuer checks,
location, duplicate claims and rewards. Integrated browser QA verifies
availability, not a complete manual quest traversal. No persistence,
material collection, quest economy, or LLM-generated objectives yet.

### Persistent local entry world (V1.05)

Opt-in `crowdPersist=1` (with crowd knowledge/dialogue/quests enabled)
saves a versioned snapshot of graph memories, quest ledger and monotonic
simulation minute to a separate localStorage key. It saves every five
simulation seconds, after quest transitions and greetings, and on mission
stop. Restore validates size, schema, identity, event time, quest target,
status and reward against a scratch graph before loading. Reputation is
rederived from claimed quests rather than trusting a saved total. Unit
coverage tests round-trip, corrupted data and repeat claims after reload.
Profiles are regenerated deterministically; NPC positions are not saved.
This is client-local, not tamper-resistant or multi-tab transactional,
not a server database. Storage failure retains the in-memory session.
Integrated browser QA checks initialization, not a real reload traversal.

### Global graph addressing and shard routing (V1.06)

Reserve exactly 24,000,000 NPC addresses, `cw:npc:00000001` through
`cw:npc:24000000`, grouped into 120,000 logical shards of 200 identities.
The runtime mounts the existing entry graph as shard zero via stable
legacy aliases; unknown and unloaded identities are distinct states.
The bounded LRU router only loads supplied graphs; it does not fabricate
profiles or persist evicted state. A PostgreSQL reference migration at
`server/schema/world-graph.sql` defines shared NPC/player/monster/place/
faction entities, relation indexes, revision fields, event IDs and unique
quest claims. It is not deployed or executed, and needs server-side
transactions, authorization, shard loading, and performance tests.
The reserved address range is not 24 million created characters.

### Transactional world repository (V1.07)

The server-only `server/world-repository.mjs` introduces bounded shard reads,
profile revision compare-and-swap, and a quest claim ledger transaction.
A PostgreSQL row lock serializes claims per player; retries return the prior
event, and a failed insert rolls back the transaction. Authorization and
server-owned quest verification are mandatory injected dependencies, not
implemented authentication or quest services. The authenticated server must
derive the player ID, and no external inventory reward is granted here.
The public browser package remains unchanged.

Run `node --test scripts/world-repository.test.mjs` for nine mock-client
contract tests (also wired into PR CI). Actual PostgreSQL migration,
concurrent database integration, HTTP service, server-side reward ledger,
and browser synchronization are not yet verified or deployed.

### Authenticated world API boundary (V1.08)

`server/world-api.mjs` provides a Fetch-compatible server handler for
`GET /api/world/shards/:id` and `POST /api/world/quests/claim`.
Opaque bearer sessions are resolved by an injected SHA-256 digest lookup
and checked for expiry and revocation. The player policy permits bounded
shard reads and own-player claims only. Claim identity and event UUID
are server-derived; JSON requests are limited to 8 KiB and reject extra
fields. Shard reads return identity and revision metadata, not raw private
NPC profiles. The API has nine contract tests integrated into PR CI.

This is an unmounted handler, not a deployed service. Session issuance,
persistent session storage, trusted quest progression, rate limits, HTTPS
hosting, browser synchronization and real PostgreSQL acceptance remain
separate gates. No browser behavior or public static artifact is changed.

### Persistent world sessions and HTTP service (V1.09)

Apply `server/schema/world-graph.sql` then `server/schema/world-session.sql`
to an empty development PostgreSQL database using `psql -v ON_ERROR_STOP=1`.
The session store issues 256-bit opaque tokens from trusted server code,
persists SHA-256 digests, checks expiry against database time, and supports
revocation. A server-owned quest progression table supplies locked readiness
rows; clients cannot set them through the API. The HTTP adapter mounts the
V1.08 handler and binds to loopback only by default. For local development,
run `npm install --prefix server`, set `DATABASE_URL` in the environment,
then run `npm start --prefix server` (default port 8787).
No public login/issuance endpoint or account service is added.
The dependency range is not yet lockfile-pinned.

Four new tests cover session contracts, locked quest readiness and a loopback
HTTP shard request with a mocked PostgreSQL client. These are wired into CI;
a live database, migration execution, concurrent claim acceptance, trusted
progression writer, rate limiting, reverse proxy/TLS, and browser integration
remain outstanding. The public game remains unchanged.

### Generated NPC shard simulation (V1.10)

Apply `server/schema/world-simulation.sql` after the previous migrations.
A deterministic versioned generator produces 200 distinct NPC identities
per shard for shards 1–119999 (23,999,800 possible generated profiles).
Shard zero is deliberately reserved for the existing entry graph import.
Materialization is explicitly requested, inserts only missing entities,
and never overwrites existing profiles. Occupations, districts, faction
labels and schedule offsets are synthetic placeholders, not authored
characters or graph relation rows. Daily action state is derived from
a trusted integer world minute; updates reject older or repeated minutes.
Each transaction handles one shard. Active batches are sequential and
limited to at most 64 shards (12,800 identities), with six contract tests.

Development usage after configuring DATABASE_URL and installing server
dependencies: `node server/simulate.mjs materialize 1 2` then
`node server/simulate.mjs tick 1 2 600`. These are explicit one-shot
commands, not a running scheduler. No all-world population, NPC spatial
movement, economy, relation generation, autonomous dialogue, persistent
world clock, browser synchronization or database acceptance is claimed.
The public browser build is unchanged.

### Persistent clock and autonomous shard scheduler (V1.11)

Apply `server/schema/world-clock.sql` after the V1.10 migration.
The clock begins at world minute 480, advances one minute per five seconds
of database time and stores a monotonic high-water mark. Configure one
development scheduler process with DATABASE_URL and WORLD_ACTIVE_SHARDS
(e.g. 1,2), then run `node server/scheduler.mjs`. It ticks existing
materialized shards sequentially, at most 64 per pass, without overlapping
runs. Failed partial batches may retry; already written state rejects
repeated minutes. The process resumes from the persistent clock, skipping
intermediate offline minutes rather than replaying events.

On startup the worker builds symmetric, deterministic district-local
acquaintance links between existing generated NPCs, with at most two
outgoing links per NPC in each generated pass. Inserts never replace
existing relations. Relations are additive; later district changes do not
remove old links. Shard zero remains reserved. Six new contract tests are
wired into CI. No distributed scheduler lease, active-shard discovery,
full-world simulation, dynamic social decisions, or database acceptance is
claimed. The public game remains unchanged.

### Persistent NPC social intelligence (V1.12)

Apply `server/schema/world-social.sql` after the clock migration.
The trusted simulation-only `createWorldSocial(pool).record(event)` records
help, trade, insult and attack events with stable UUIDs. It stores direct
and heard memories separately, keeps the latest 64 memories per NPC, and
shares a direct event with at most four existing acquaintance neighbors
in one hop. Only direct experiences change the per-NPC, per-subject
reputation score (bounded -100 to 100); disposition labels distinguish
hostile, wary, neutral, friendly and trusted. Entity row locks serialize
writes, duplicate UUIDs do not repeat effects and conflicting replays
are rejected. The raw event ledger is retained separately and has no
retention policy yet. Five mock-client contract tests are included in CI.

The module is not wired to real combat, trade or quest events yet; there
is no client endpoint, recursive gossip, NPC decision integration,
distributed queue, reputation decay or production database acceptance.

### Contextual NPC decision engine (V1.13)

Apply `server/schema/world-decision.sql` after the social migration.
Set WORLD_SOCIAL_DECISIONS=1 on the development scheduler to evaluate
contextual intentions after each successful schedule tick. The query
reads at most 200 generated NPCs and eight recent memories per NPC,
including direct reputation and acquaintance links. Recent direct
threats take priority over routine, guards may investigate hearsay,
trusted subjects may receive offers of help, and known contacts may
receive social intentions during social time. Stale and future memories
are excluded. The deterministic selection stores one intent per NPC
with monotonic world minutes, independently of its scheduled action.
Seven contract tests are wired into CI. The seven cases were also
executed from the committed source using a JavaScript assertion harness
with mocked SQL; this is not Node test runner or PostgreSQL acceptance.

These are symbolic intentions, not executed combat, navigation, trade,
dialogue or quest actions. The separate schedule and intent transactions
may complete at different times; retry can recover an incomplete tick.
No spatial proximity checks, actual gameplay event ingestion, real
database acceptance, or public game changes are claimed.

### Shard-local NPC action execution (V1.14)

Apply `server/schema/world-motion.sql` after the decision migration.
Set WORLD_SOCIAL_DECISIONS=1 and WORLD_NPC_EXECUTION=1 on the scheduler.
Each generated NPC has a deterministic home in a synthetic 40-by-40
shard-local coordinate plane. Routine travel, retreat and social approach
move at most two coordinate units per tick; guards can record alert or
investigation activity. A contact-ready state requires an available
same-shard target within 1.5 units. The previous target position must
be no more than five world minutes old; missing targets cause waiting.
Player positions are not available in this engine. Contact-ready is not
a completed interaction, and no combat, economy, social event or reward
is produced automatically. The engine persists monotonic motion states
and uses a transaction-scoped shard advisory lock to serialize execution.
Skipped world minutes are not replayed. Seven new contract tests passed
using a JavaScript assertion harness against the committed source and
mock SQL; Node CI and PostgreSQL integration remain unverified.

These synthetic coordinates are not the authored game map. There is no
navmesh, collision avoidance, real player tracking, browser synchronization
or executed interaction yet. Shard zero and the public game remain unchanged.

### NPC contact and memory exchange (V1.15)

Apply `server/schema/world-contact.sql` after the motion migration.
Enable WORLD_NPC_INTERACTION=1 alongside WORLD_SOCIAL_DECISIONS=1 and
WORLD_NPC_EXECUTION=1. The scheduler now evaluates same-minute NPC
positions and intentions after motion. Nearby eligible NPCs greet each
other, store a direct memory, create mutual acquaintance links and gain
one bounded reputation point per direction. Direct contact takes
precedence over casual social contact; threatening or unavailable
participants are excluded. Each participant can share one recent
non-greeting direct memory; received information stays hearsay and does
not alter reputation. Memories remain bounded at 64 per NPC.

Each shard tick attempts at most 32 candidate pairs and completes at most
eight disjoint contacts, with a 60-world-minute pair cooldown and a
persistent per-shard replay watermark. The entire contact phase commits
or rolls back together under the motion advisory lock. Seven new
contract tests passed using a JavaScript assertion harness against
committed source and mock SQL. Node CI and real PostgreSQL acceptance
are not yet verified. The prototype has no real dialogue, completed help,
economic exchange, player interactions, authored-map collision or
browser synchronization; social relations and event ledger can grow
over time and require a retention policy. Shard zero is unchanged.

### NPC economy and subsistence (V1.16)

Apply `server/schema/world-economy.sql` after the contact migration.
Enable WORLD_NPC_ECONOMY=1 on the scheduler. Each materialized generated
NPC receives an initial endowment of 20 coins and four food units.
Each observed economic hour applies bounded occupation-dependent
production, hunger, consumption and a fixed-price abstract shard market.
Farmers and cooks produce food; several other occupations produce
generic goods. Food and goods transfers conserve money and inventory;
production and consumption are explicitly counted. At most 32 trades
occur per shard hour. Balances, inventory and hunger have explicit caps.
A shard advisory lock, persistent hour watermark and checked atomic
upserts prevent replay and partial settlement. Missed hours are not
replayed and NPCs first appearing mid-hour wait until the next hour.

Seven contract tests passed using a JavaScript assertion harness with
mock SQL against committed source. Node CI and actual PostgreSQL
acceptance remain unverified. The prototype does not yet model wages,
production inputs, merchant resale profit, starvation death, price
formation, trade proximity, durable per-trade ledger, player economy,
or economy-driven NPC intentions. Market access is shard-wide and
deterministic ordering may favor lower IDs. Shard zero and the browser
game remain unchanged.

### Dynamic supply, demand and material economy (V1.17)

Apply `server/schema/world-dynamic-economy.sql` after the economy migration.
Enable WORLD_DYNAMIC_ECONOMY=1 together with WORLD_NPC_ECONOMY=1.
The optional market calculates bounded integer prices (1–12 coins) from
unmet demand and available inventory after production and consumption.
Herbalists produce generic materials; crafts consume one material per
unit of goods. Existing balances remain intact; two material units are
an explicit initial endowment. Severe hunger suppresses scheduled
production and food purchases take priority over materials and goods.
Hourly rotation reduces fixed ID ordering bias. Merchants can acquire
and resell goods but cost basis, realized profit and price spreads are
not yet modeled. The shared hourly watermark prevents duplicate settlement
across both fixed and dynamic modes. Each dynamic settlement stores
prices, transfers and resource-flow totals in an atomic market report.

Seven V1.17 contracts and all seven V1.16 regression contracts passed
using a JavaScript assertion harness with mock SQL against committed source.
Node CI and real PostgreSQL remain unverified. No cross-shard market,
authored production chain, wages, survival-driven movement, player
transactions or browser integration is claimed. Market reports have no
retention policy yet.

### NPC survival and needs (V1.18)

Apply `server/schema/world-survival.sql` after the dynamic economy migration.
Enable WORLD_NPC_SURVIVAL=1 with WORLD_NPC_ECONOMY=1 and
WORLD_DYNAMIC_ECONOMY=1. Generated NPCs persist health, energy, thirst
and water alongside hunger. Severe needs override routine work with
preparation, rest or meal activities; direct threats may still take
precedence. The hourly economy transaction accounts for abstract water
collection and consumption, exertion, deprivation and recovery. Water
flows are explicitly conserved and the existing hourly watermark
prevents duplicate settlement. A zero health state is bounded but does
not cause permanent death. NPCs do not physically navigate to wells.

Seven survival tests and 27 related regression tests passed using a
JavaScript assertion harness against committed source and mock SQL.
Native Node CI, real PostgreSQL migrations, full-world load and browser
gameplay are not yet verified. Shard zero remains unchanged. No disease,
combat injury, death, water market or offline catch-up is implemented.

### NPC ageing, illness, death and estate settlement (V1.19)

Apply `server/schema/world-life.sql` after the survival migration.
Enable WORLD_NPC_LIFE=1 with WORLD_NPC_SURVIVAL=1,
WORLD_NPC_ECONOMY=1 and WORLD_DYNAMIC_ECONOMY=1. Generated NPCs start
with deterministic adult ages (18–60 years); ageing advances once per
observed economic hour. A deterministic abstract illness model is
affected by deprivation and rest. Severe illness damages health;
zero health after survival settlement or reaching age 100 records
death. The original identity and graph history remain allocated.
Retired NPCs are excluded from scheduling, decisions, movement,
contact and market settlement, including when the life flag is off.
Profile replacement cannot erase or set the reserved lifeStatus marker.

A preexisting explicit heir relation can transfer bounded inventory
and coins to a living same-shard participant. Untransferred assets
remain in the retired estate. Death, inheritance, status and the
hourly market report commit in one transaction. No automatic family
creation, birth, replacement identity, disease transmission, physical
corpse, player quest/social-service death checks or all-world population
maintenance is implemented. Historical shard reads still include retired
identities; the client is not yet synchronized. The 24-million address
limit remains unchanged.

Seven V1.19 contracts and 57 related regression contracts passed in
a JavaScript assertion harness against committed source with mock SQL.
Native Node CI, real PostgreSQL migration/concurrency acceptance and
public gameplay are not yet verified.

### Family, ancestry and bounded birth allocation (V1.20)

Apply `server/schema/world-family.sql` after the life migration.
For a new, empty generated shard only, run `node server/seed-family.mjs 1`
with DATABASE_URL (replace 1 with an unused shard ID). This explicitly
allocates 180 founders and reserves 20 unused historical NPC addresses.
Do not use normal full-shard materialization on these shards: a database
trigger guards reserved slots. Existing fully populated shards are not
converted. Enable WORLD_NPC_FAMILY=1 with the life, survival, dynamic
economy and economy flags. Keep those flags enabled for family worlds.

A daily, bounded family phase matches healthy adult founders with mutual
trust into exclusive partnerships (at most four per day), and after
30 world days may allocate at most two children per shard per day.
Each union can produce one child. Parents fund the child's initial coin,
food and water by transfers, and the child's identity, parent links,
inheritance links and assets commit atomically. Newborn age zero is
preserved; under survival scheduling children do not perform routine
work before adulthood. The original 24-million historical ID capacity
is unchanged: dead addresses are never recycled and births stop when
reserved slots are exhausted. This is not a sustainable 24-million
living population allocator. Partnerships are permanent in this prototype,
descendants cannot form new unions, and there is no pregnancy model,
caregiver provisioning, physical family housing, or multi-generation
population replacement yet.

Eight new family contracts and 50 related regression contracts passed
in the JavaScript assertion harness with mock SQL. Native Node CI,
PostgreSQL trigger/migration/concurrency acceptance and public game
integration are unverified. Shard zero is unchanged.

### Generation-aware population slots (V1.21)

Apply `server/schema/world-population.sql` after the corrected family
migration, in a development database with writers stopped. Legacy NPC
IDs remain unchanged. A slot is one of 24,000,000 positions, rather than
a permanent NPC identity. Later generations use IDs such as
`cw:npc:g1-00000201`. A partial unique index allows at most one living
NPC per slot, while historical identities remain permanently distinct.
The original Entry Mission slots cannot be reused. PostgreSQL triggers
guard generation sequence and retirement; a historical NPC cannot be
deleted or revived through normal row writes.

Enable reuse explicitly with `node server/seed-family.mjs 1 reuse` and
inspect the bounded per-shard counters with `node server/seed-family.mjs
1 status`. The family scheduler can then fill unused or retired slots
without recycling historical IDs. Existing populated shards can opt in
without deleting founders. Birth and parent-funded assets remain in the
same transaction, with existing daily limits. Server-side social,
economy, life, family and quest validation recognize new IDs; the shard
API projects living NPCs only. Historical references retain their IDs.

Six population tests and 63 regression contracts passed in a JavaScript
assertion harness with mock SQL. Native Node CI, HTTP integration,
PostgreSQL migrations/triggers/concurrency, and browser rendering of
generation IDs are not verified. This is a capacity and allocation
foundation, not proof of 24 million live NPCs or sustainable population:
the current one-child founder-only union model remains, descendants
cannot yet reproduce, and no global aggregate reconciliation has run.

### Multi-generation population and family care (V1.22)

Apply `server/schema/world-multigeneration.sql` after the population migration,
with writers stopped. Enable WORLD_NPC_MULTIGEN=1 alongside the existing
family, life, survival and economy options. Shards must explicitly enable
slot reuse for the advanced family phase. Adult descendants can now
qualify for partnerships. A bounded three-generation ancestry lookup
blocks unions with shared known ancestors. Existing trust, adulthood,
health and exclusive union requirements remain. Each advanced union can
have at most three children, at least 365 game days apart; the daily
shard birth budget never exceeds the available living slots or two births.
The hourly economic settlement allows living parents to supply one food
and one water unit to children in need, without minting resources.

Seven new generation tests and 42 regression tests passed using the
JavaScript assertion harness and mock SQL. Real PostgreSQL migrations,
concurrent workers, full native CI and browser integration remain
unverified. The kinship check is limited to three recorded generations,
not a complete genetic model. Population replacement is not guaranteed;
there is no remarriage, adoption, cross-shard migration, or calibrated
demographic balance yet. Shard zero remains unchanged.

### Community statistics and district relocation (V1.23)

Apply `server/schema/world-community.sql` after the multigeneration migration.
Set WORLD_NPC_COMMUNITY=1 together with the multigeneration family and
economic flags. The daily community phase runs after family settlement.
It aggregates residents, children, workers, hunger and inventory across
six administrative districts. Up to four eligible adults can relocate
per shard per day according to occupational suitability, crowding and
food availability. Moves require a utility improvement, destination
occupancy below 40, and a 30-day cooldown. Minors, family-bound residents
and residents with low health are excluded. The daily occupancy limit
is a destination admission rule, not a guarantee that previously
generated districts are below that threshold.

The NPC ID, shard, assets and relationship history remain unchanged.
District changes, move history and daily statistics settle atomically
under the shared shard lock. Old or replayed daily ticks are skipped.
A separate read-only helper ranks regional destinations with vacancies;
actual cross-shard movement is not implemented. The district is an
administrative profile field rather than physical map relocation.
No real construction, settlement resource pool, cross-shard migration,
new village maps or global demographic balance is claimed.

Seven community tests and 21 family/population regression tests passed
in the JavaScript assertion harness with mock SQL. Real PostgreSQL,
native CI, scheduler throughput and browser gameplay remain unverified.

### Settlement and infrastructure construction (V1.24)

Apply `server/schema/world-construction.sql` after the community migration.
Enable WORLD_NPC_CONSTRUCTION=1 alongside WORLD_NPC_COMMUNITY=1 and its
family/economy dependencies. A daily phase evaluates housing, farms,
workshops, wells and halls against resident and occupational demand.
It completes at most one affordable building per observed day, prioritizing
water and housing. Healthy adults contribute actual materials and goods
while retaining personal reserves; minors and low-health residents are
excluded. Contributions, the building record and the daily report settle
atomically under the shared shard lock. Replay and older days are skipped.

The infrastructure is a logical registry, not a 3D construction system.
Capacity metrics do not yet modify shelter, production, water collection
or NPC movement. Contributions are automatic (no consent, wages or
ownership simulation); there is no multi-day labor, maintenance or decay.
Seven construction and seven community regression contracts passed in the
JavaScript assertion harness with mock SQL. Native Node CI, PostgreSQL
acceptance and browser gameplay remain unverified.

### Active infrastructure and maintenance (V1.25)

Apply `server/schema/world-infrastructure.sql` after construction, with
writers stopped. Enable WORLD_NPC_INFRASTRUCTURE=1 together with the
construction and multigeneration economic flags. During hourly economy
settlement, operating buildings provide condition-scaled capacity.
Housing prioritizes minors and low-health NPCs; allocation rotates by
hour for tied priorities. Wells prioritize residents preparing water
with higher thirst. Supported farms add one unit of food per work hour,
and workshops permit one additional crafted good while consuming the
corresponding input material. Residents without shelter recover more
slowly, and those without well access collect one water unit rather
than three. Unserved residents retain a baseline means of survival.

Buildings lose two condition points on each observed service day after
construction. Up to eight repairs per shard per day restore twenty
points each, costing one material unit from a healthy adult with
surplus. Capacity is zero below condition 40. Wear, repair contributions,
production and survival are committed in the same hourly transaction;
replays cannot double-charge. Missed days are not replayed. Hall
capacity is reported but has no gameplay effect. Shelter and workplace
access are hourly allocations, not permanent property assignments.
Infrastructure remains abstract: no physical buildings, travel to
facilities, ownership, or labor/maintenance contracts yet.

Seven infrastructure and 35 related regression contracts passed in
the JavaScript assertion harness with mock SQL. Native Node CI,
PostgreSQL integration, long-run population stability and browser
gameplay remain unverified.

### Village governance and public treasury (V1.26)

Apply `server/schema/world-governance.sql` after the infrastructure
migration. Enable WORLD_NPC_GOVERNANCE=1 with the active infrastructure
and upstream economic/community options. Each generated shard has a
persistent council and public treasury. Eligible healthy adult residents
are ranked by incoming trust from living NPCs; the highest ranked
candidate is appointed steward for 30 observed world days, with
replacement when the incumbent becomes ineligible. This is not voting.

The daily settlement taxes five percent of eligible residents' coins
above a reserve of 20, rounded down and capped at five coins per day.
Minors, unhealthy residents and severely hungry residents are exempt.
Up to 12 residents with fewer than two food units and fewer than ten
coins receive up to four coins each, prioritized by hunger and poverty.
The treasury never goes negative; no currency is minted. The shared
shard lock, daily replay guard, checked balance updates and public
ledger preserve atomic transfers. No steward means no tax or relief.

Seven governance and fourteen construction/community regression
contracts passed in the JavaScript assertion harness with mock SQL.
Native Node CI and PostgreSQL integration remain unverified. This is
a prototype fiscal policy, not an election, legal system, treasury-funded
construction, judicial enforcement or real political simulation.
Relief is money, not guaranteed food delivery. Browser gameplay and
the authored Entry Mission are unchanged.

### Evidence-gated justice and restitution (V1.27)

Apply `server/schema/world-justice.sql` after the governance migration.
Enable WORLD_NPC_JUSTICE=1 with WORLD_NPC_GOVERNANCE=1 and its dependencies.
The justice phase examines up to eight previously undecided trusted
server-recorded NPC-on-NPC attack events per shard per tick. Cases need
a healthy adult steward and an independent healthy adult guard, neither
of whom is a party to the case. Missing officials defer the case. Direct
victim memory is required for liability; hearsay alone does not suffice.
Unavailable parties and minor offenders do not incur monetary penalties.
Restitution is at most ten coins per event, preserving five coins for
the liable NPC and respecting the victim's wallet limit. The event UUID
is the unique case key; restitution and verdict commit atomically under
the shared shard lock, with checked balance writes.

Seven justice and twelve governance/social regression contracts passed
in a JavaScript assertion harness with mock SQL against committed source.
Native Node CI and real PostgreSQL migration/concurrency checks remain
unverified. This is rule-based adjudication, not an independent investigation,
trial, arrest, combat or player moderation system. Expired direct memory
can lead to dismissal; cases involving the incumbent steward can remain
deferred until replacement. No appeals, persistent unpaid debts or new
gameplay attack ingestion are implemented. Browser gameplay is unchanged.

### Inter-shard diplomacy and relief trade (V1.28)

Apply `server/schema/world-diplomacy.sql` after the justice migration.
Enable WORLD_NPC_DIPLOMACY=1 with governance and its dependencies.
After all configured active shard phases complete, the regional phase
processes consecutive configured shard-ID pairs. Numeric adjacency is
a prototype routing rule, not physical geography. Both councils must
have completed today's governance phase, and both must have eligible
living stewards. Each pair can settle at most four food units per
observed day. The purchasing council spends two treasury coins per
unit, paid directly to a neighboring adult with surplus food. Actual
food is delivered to a hungry resident; money and food are conserved.
A supplier retains at least five food units. Bilateral trust increases
by one per successful unit, up to 100; trust tiers are neutral, trade
pact and alliance. Strained relations (trust <= -20) block trade, but
this prototype does not autonomously generate negative trust.

Two shard advisory locks are acquired in ascending order. Checked
resident updates, treasury writes, bilateral trust and the daily report
commit together. Pair-day watermarks prevent duplicate settlement.
A failed regional phase can be retried; the scheduler advances its
minute watermark only after that phase completes.

Seven diplomacy contracts and thirteen scheduler/governance regression
contracts passed in a JavaScript assertion harness using mock SQL.
Native Node CI, real PostgreSQL integration and concurrency, full-scale
load and browser gameplay remain unverified. No autonomous faction
formation, negotiated treaties, coalition warfare, physical transport,
or non-neighbor trade network is implemented.

### Configurable regional trade network (V1.29)

Set WORLD_TRADE_ROUTES to a JSON array of route objects, for example
`[{"first":1,"second":8,"capacity":6,"fee":2}]`, with WORLD_NPC_DIPLOMACY=1.
Both endpoint shards must be in WORLD_ACTIVE_SHARDS. The registry accepts
up to 128 unique canonical pairs, with capacity 1–16 food units per
pair per observed day and fee 0–5 coins per unit. Explicit configuration
replaces default consecutive-shard routes; an empty array disables
regional trading. Omitting the configuration retains V1.28 behavior.
The buying treasury pays the supplier's two-coin price plus the route
fee credited to the selling treasury. Actual food and coins are
conserved, respecting reserves, affordability, trust and treasury caps.
Pair locks, existing daily watermarks and atomic checked writes prevent
duplicate settlement even when route configuration changes. The daily
report records route parameters and fees. No new SQL migration is needed.

Six network tests and thirteen diplomacy/scheduler regression tests
passed in the JavaScript assertion harness with mock SQL. Native Node
CI, real PostgreSQL concurrency and public gameplay remain unverified.
Routes are abstract configured links, not physical roads, caravans,
travel times, actual transport labor, or multi-hop cargo routing.

### Durable logistics and community warehouses (V1.30)

Apply `server/schema/world-logistics.sql` after the diplomacy migration
with writers stopped. Enable WORLD_NPC_LOGISTICS=1 with diplomacy.
WORLD_LOGISTICS_TRAVEL_MINUTES sets an abstract travel duration of
1–10080 world minutes (default 60). Existing route capacity and fee
rules remain in force. With logistics disabled, V1.29 instant trade
behavior is unchanged.

Dispatch pays the supplier, credits the route fee, removes the actual
food from the source inventory and records durable cargo in the same
transaction as the pair-day trade ledger. Food is counted as in transit,
not immediately credited to the buyer's residents. A destination-specific
warehouse phase runs before new dispatches and processes up to 64 due
shipments per observed minute. Cargo arrival and warehouse credit are
atomic. Up to 16 hungry residents receive one unit each per observed
minute; unclaimed stock remains in the public warehouse. Full warehouses
defer arrivals rather than destroy cargo. Dead original recipients do
not block delivery. Arrival does not depend on the current route registry,
but requires the destination shard to remain active and logistics enabled.
Keep logistics enabled until all outstanding cargo and warehouse stock
have been resolved. There is no automatic drain mode.

Shipment identities, monotonic warehouse tick guards, shared shard locks
and checked updates protect against replay. Trust increases at dispatch
rather than delivery. Seven logistics and nineteen trade/diplomacy/
scheduler regression contracts passed in the JavaScript assertion harness
with mock SQL. Native Node CI, PostgreSQL integration/concurrency and
public gameplay remain unverified. No physical caravan, multi-hop routes,
transport labor, cargo theft or spoilage is simulated.

### Dynamic environment and regional hazards (V1.31)

Apply `server/schema/world-environment.sql` after the logistics migration
with writers stopped. Enable WORLD_NPC_ENVIRONMENT=1 with active
infrastructure and its prerequisites. Each generated shard has a
deterministic daily environment, a 360-day seasonal cycle, and
three-day hazard episodes. Persisted daily environment records are
authoritative. Seasons and storms modify farming output; drought and
flood reduce water collection and agricultural yields; heat and
drought increase thirst; cold and storm expose active unsheltered
residents to additional health loss. Outbreaks increase the existing
deterministic illness risk, not person-to-person transmission.

Effects are applied within the existing hourly economic transaction
and are recorded in the market ledger. Resource production never
becomes negative, and the established water and economic conservation
checks remain in force. Hourly replay skips duplicate effects.
Seven environment tests and thirty-five infrastructure, economy,
survival and life regression contracts passed in the JavaScript
assertion harness against committed source with mock SQL. Native
Node CI, real PostgreSQL migration/concurrency, calibrated long-run
population resilience and public gameplay remain unverified.
No visual weather, terrain flooding, disease transmission, forecast
API or explicit disaster response behavior is implemented yet.

### Disaster response and emergency reserves (V1.32)

Apply `server/schema/world-disaster.sql` after the environment migration
with writers stopped. Enable WORLD_NPC_DISASTER=1 alongside environment,
governance and logistics. The local emergency phase reads the persisted
daily climate and maintains a shared food reserve target of two units
per resident in normal conditions, four during a hazard or storm.
On an observed midnight hour, it may purchase up to 16 units from
healthy adult residents with surplus stock at two treasury coins per
unit. Missing midnight hours are not replayed. Normal conditions retain
a reserve buffer except for extreme hunger. Emergency rationing releases
up to 16 units per observed hour to hungry residents, prioritizing hunger
and children on ties. Normal distribution is capped at four units.
No currency or food is minted.

The logistics arrival phase stores cargo without bypassing this ration
policy while disaster mode is enabled. Arrivals can be used at the next
observed emergency settlement. Purchases, rationing, treasury and warehouse
balances and the hourly report commit together under the shared shard
lock. Replay and older hours are skipped. The mode requires a persisted
environment day and an existing council. Eight disaster tests and 33
logistics, trade, diplomacy, governance and scheduler regression contracts
passed in the JavaScript assertion harness with mock SQL. Native Node CI,
real PostgreSQL integration/concurrency, long-run resilience and browser
gameplay remain unverified. Physical evacuation, medical treatment,
disaster damage to buildings and dedicated reconstruction are not yet
implemented; normal construction and maintenance remain available.

### Healthcare and district-level disease exposure (V1.33)

Apply `server/schema/world-healthcare.sql` after the disaster migration
with writers stopped. Enable WORLD_NPC_HEALTHCARE=1 alongside the
environment and infrastructure dependencies. Construction can now add
up to four clinics per shard, each providing up to ten treatment slots
per observed hour, scaled by building condition. Clinic construction
uses actual material and goods contributions, and existing maintenance
rules apply. Working healthy adult herbalists act as medical providers,
with up to two patients each per hour. Treatment reduces illness by 25
points and consumes one generic material unit from the provider while
preserving a two-unit reserve. This material is an abstract medicinal
resource, not a separate drug inventory.

Disease exposure is computed from the initial infectious cohort in
each district; resting residents do not contribute to that cohort.
Transmission is deterministic and bounded, with increased risk during
outbreaks. Treatment, exposure, material consumption and mortality
settle under the existing hourly economic transaction and replay guard.
The market ledger records infections and treatments. A V1.31 integration
bug was also corrected: environmental effects now reach survival
settlement, not only farming and illness risk.

Seven healthcare and 49 related regression tests passed in the
JavaScript assertion harness against committed source with mock SQL.
Native Node CI, PostgreSQL migration/concurrency, population resilience
and public gameplay remain unverified. No physical hospital, clinician
training, separate medication economy, spatial transmission, quarantine
enforcement or clinical realism is claimed.

### Education and occupational skills (V1.34)

Apply `server/schema/world-education.sql` after the healthcare migration
with writers stopped. Enable WORLD_NPC_EDUCATION=1 with healthcare and
its prerequisites. Schools are constructed from existing material and
goods reserves, with up to four schools per generated shard and up to
15 condition-scaled places each. Healthy adult scribes on work schedules
can teach up to five school-age children per observed daylight hour.
Pupils aged five through seventeen learn literacy during their existing
rest schedule; they do not acquire occupational work experience.
Teachers forgo goods production in hours when teaching.

Healthy adults gain bounded occupational experience through work and
guard duty. Literacy of at least 60 doubles experience gain; experience
of at least 500 at the start of an hour grants one extra production
unit for supported occupations, with crafting inputs still consumed.
Skill records preserve the NPC identity, literacy and current profession.
Changing profession resets occupational experience, rather than granting
unearned skill. Education writes and market reports share the existing
hourly transaction and monotonic replay protection.

Seven education and 35 related regression contracts passed using a
JavaScript assertion harness against committed source with mock SQL.
Native Node CI, PostgreSQL migration and concurrency, long-run skill
distribution and browser gameplay remain unverified. No physical
school classroom, professional requalification, curriculum, independent
teacher occupation, or explicit parent-to-child knowledge transfer
is implemented. Education is an abstract literacy and experience model.

### Research and civilization technology (V1.35)

Apply `server/schema/world-research.sql` after education with writers
stopped. Enable WORLD_NPC_RESEARCH=1 with education and its prerequisites.
The persistent shard technology tree has three ordered discoveries:
crop rotation (100 points), water management (150), and precision
crafting (200). Operational hall capacity limits research, with at most
four participating adult scribes per observed hour. Healthy experienced
scribes who are not teaching spend one surplus material per research
action for two or three points, retaining two units. Experienced adult
scribes lacking literacy can instead study, spending one surplus
material for up to two literacy points toward 60. Research and study
replace ordinary goods production during that hour.

Unlocks become effective in subsequent hours: crop rotation adds one
farm production unit, water management adds one unit to supported well
collection, and precision crafting adds one unit of potential crafting
output while consuming the corresponding material. Skill, progress,
resource deductions and market reports share the hourly economic
transaction and replay guard. Technology is shared within the shard
and survives individual NPC deaths. No cross-shard knowledge diffusion
or autonomous invention of new technology is implemented.

Six research and 28 related regression contracts passed in the
JavaScript assertion harness using mock SQL against committed source.
Native Node CI, real PostgreSQL migration/concurrency, long-run
technology balance and public gameplay remain unverified.

### Regional knowledge exchange (V1.36)

Apply `server/schema/world-knowledge-exchange.sql` after research with
writers stopped. Enable WORLD_NPC_KNOWLEDGE_EXCHANGE=1 with research
and diplomacy. The regional phase runs after trade on the existing
active route registry (or default consecutive shard pairs). A trade
pact (trust >= 10), current-hour economic settlement in both shards,
and a healthy experienced literate adult scribe in each community
are required. Each pair may settle once per observed day. A community
can buy up to 20 research points toward an eligible technology for
eight treasury coins paid to the source community. Source knowledge
is retained; monetary balances are conserved. Prerequisites apply,
and discoveries made this hour cannot be licensed or used as a
prerequisite until a later hour. Progress, payment and the exchange
report commit atomically under ordered shard locks.

Six knowledge exchange tests and 26 trade, diplomacy, logistics and
scheduler regression contracts passed using the JavaScript assertion
harness with mock SQL. Native Node CI, PostgreSQL migration and
concurrency, long-run civilization balance, and public gameplay are
unverified. Knowledge exchange is abstract licensing, not physical
books, traveling scholars, a negotiated intellectual-property system
or a new work shift. The daily limit is per pair, not per community.

### Development CI hold (V1.42 onward)

Owner-directed policy: do not run GitHub Actions for incremental development.
Keep tests and workflows in source, use `[skip ci]` on development commits,
and run the consolidated acceptance workflows only after the owner explicitly
confirms the V2.0 milestone. A version string alone is not authorization.
The four QA workflows on this development branch are manual-dispatch only;
public deployment remains separate and is not authorized by this hold.
Previously queued runs may still finish. No CI pass is claimed for unchecked revisions.

### V1.43 — Combat readability

Warning and exposed-core meters are derived from the existing fight timer, not an independent clock. The warning ring uses the local terrain height and increases opacity as the warning ends; it is a visual cue, not a new collision radius. Guard is accessible by touch during fights, matching the existing keyboard action. Boss damage effects no longer treat checkpoint reset or a lost fight as victory. Added unit-test contracts; no CI run or visual acceptance is claimed under the V2.0 hold.

### V1.44 — Directional dodge

Hold a movement direction on keyboard or touch while activating dodge to capture a world-space roll direction. The direction is locked for the existing 0.55-second evade and uses 1.2 times walk speed through the same route collision rules, split into small substeps. Neutral dodge stays in place. Ordinary steering is suspended during the roll; loss of input focus cancels displacement without extending the evade timer. The save schema and combat hit timing remain unchanged. Regression tests are staged for the consolidated V2.0 acceptance only; no CI has been requested.

### V1.45 — Locomotion presentation

The default avatar run playback now follows measured displacement speed, filtered in simulation time. A 0.28 m/s start and 0.12 m/s stop threshold prevent Idle/Run flicker from tiny displacements. Direction changes use a shortest-arc exponential turn rather than a frame-dependent linear blend. Dodge remains authoritative, and blocked or recovered movement clears the presentation state. Actual movement, foot IK inputs, collision limits and mission rules are unchanged; the existing optional inertial movement remains independent. The new contracts are staged without CI under the owner-approved V2.0 hold. No new authored animation clips or visual acceptance are claimed.

### V1.46 — Verge rendering and ambient wind

The original 720 deterministic verge plants are grouped into 24-metre sectors on each side of the road. Shared instanced geometries and materials allow off-camera sectors to be frustum-culled; the extra draw calls are a deliberate trade-off and have not been benchmarked. A vertex shader bends grass tips with spatially coherent wind while keeping roots anchored. Wind uses simulation time and is disabled for reduced-motion preferences. Flowers remain static, and bounds are padded for grass motion. No new terrain, lighting or authored art assets are introduced; no hardware performance or visual quality claims are made. Regression contracts are staged under the V2.0 CI hold.

### V1.47 — Local dynamic shadows and regional haze

The mission directional light now tracks a quantized player-centered shadow volume, with a 36 m orthographic footprint and 1024-pixel map. Refresh requests are throttled to at most 20 Hz on desktop or 12 Hz on coarse-pointer devices (actual cadence is frame-quantized). This replaces the prior one-time global shadow refresh. A continuous route-based fog density profile increases haze around the ravine and gardens. Both are presentation-only, with unchanged collision and mission rules. Shadow bias and footprint are initial tuning choices; actual GPU cost, temporal artifacts and visual quality require consolidated acceptance. Tests are staged without CI under the V2.0 hold.

### V1.48 — Local day/night and mist fronts

The browser mission starts at 10:30 and advances a local 24-hour visual clock every 720 seconds of active simulation. Sky, sun direction, key/fill/ambient intensity, fog color and density, and grass wind respond continuously. A repeating 180-second clear/mist front is a presentation prototype, not precipitation or server-authoritative weather. Night light retains a readability floor. The clock is not persisted and pauses with the hidden tab; water texture animation uses the same clock. No NPC schedule, backend world clock, combat or collision changes are included. Added regression contracts without running CI; visual quality and hardware cost remain unverified.

### V1.49 — Rain and surface wetness

The local mist cycle now drives a bounded rain intensity and a delayed surface wetness envelope. A single camera-near line-segment draw renders 384 deterministic rain streaks (192 on coarse-pointer devices); analytic vertex motion avoids per-drop CPU simulation. Reduced-motion preferences disable the visible streaks. Selected stone and moss materials darken and become smoother during wet weather, restoring their original values as the front clears. A procedural filtered-noise rain ambience follows the same weather intensity, respects mute, and is silenced when the tab is hidden. This is presentation only: no storm damage, puddle simulation, terrain rain collisions, thunder, or server weather synchronization. Regression contracts are staged without CI. No rendered or audio acceptance is claimed.

### V1.50 — Storm ambience and ground rain ripples

A deterministic storm front has one distant, smoothly eased sky/ambient lightning glow and a thunder cue 1.6 seconds after its onset. There are no rapid flashes; reduced-motion disables the glow. Clock-crossing checks avoid duplicate thunder and do not replay stale events. A fixed 24-ring desktop / 12-ring touch splash pool places short-lived visual ripples using the existing walkable terrain sampler. Rain drift integrates wind over time rather than multiplying the full clock by current wind. This remains a presentation prototype, not actual puddle accumulation, lightning strikes, electrical damage or fluid interaction. New regression contracts are staged without CI under the V2.0 hold; rendering, audio and performance remain unverified.

### V1.51 — Weather-aware local NPC decisions

The opt-in Entry Mission crowd decision layer consumes the latest client weather frame. Civilian NPCs interrupt daytime tasks at rain intensity 0.65 and return toward their own graph-recorded home positions using the existing navigation constraints. They resume their ordinary schedules when rain falls to 0.35. Guards retain duty, player avoidance retains priority, and resting residents keep their rest schedule. English and Vietnamese work dialogue reflects a rain-retreat decision. This is a home-area retreat prototype, not a verified roofed shelter system; no shelter capacity, server synchronization, persisted weather, or world-population rollout is claimed. Regression contracts are staged under the CI hold.

### V1.52 — Covered roadside bays and NPC reservations

Twelve small authored roofed rest bays provide 48 nominal individual shelter slots. NPCs in the optional graph decision and pathfinding mode reserve reachable slots during rain, respecting their existing side corridor and local patrol bounds. Allocation refreshes at most once every three seconds and preserves existing valid reservations; guards and resting NPCs do not claim slots. Unassigned residents retain the V1.51 home-area retreat fallback. The navigation grid includes the bay posts. Reservation and arrival counts are exposed separately. Actual usable capacity may be lower due to scenery and path constraints; rain rendering is not yet occluded by roofs, and no server schedule synchronization, collision acceptance or visual verification is claimed. Regression contracts are staged under the V2.0 CI hold.

### V1.53 — Shared local world clock

NPC schedules, dialogue memory timestamps, local quest/save timestamps and the visual day/night cycle now use the same monotonic local game minute: two game minutes per active real second, with new sessions starting at 10:30. Existing version-1 NPC world saves retain their absolute saved minute and resume the sky from that time; the save schema is unchanged. The clock advances independently of combat hit stop and pauses in hidden tabs. Weather fronts remain session-relative rather than persisted. Without the optional crowd mode, a lightweight local clock drives the sky alone. This is a browser-local integration, not a server-authoritative clock; no live multiplayer synchronization or real-world acceptance is claimed. Regression contracts are staged without CI.

### V1.54 — Local occupational resource cycle

The optional crowd decision mode now maintains a bounded district resource ledger with eight goods. Every 30 local game minutes, civilian work schedules produce goods through deterministic occupation recipes; processing professions consume inputs, meal periods consume food and record unmet demand. Working merchants transfer up to two food units from surplus districts to deficit districts. Heavy rain pauses production and trade, not consumption. No offline backlog is replayed. The ledger is session-local, resets on reload, and is exposed through crowd QA statistics. It does not alter the existing server economy, save schema, NPC navigation, player inventory or quests. Initial stocks, recipes and caps are prototype tuning decisions. No CI, runtime or economic balance acceptance is claimed.

### V1.55 — Local monetary ledger

Each active NPC begins with 20 local coins and each populated district with 500 treasury coins. Production and guard wages draw from the treasury; three daily meal purchases transfer coins back, while merchants pay for food transfers and retain a commission. Goods prices respond to district stock within bounded multipliers. No currency is minted after initialization, and purchases cannot overdraw accounts. The economy reports wallets, treasuries, price tables, unpaid meal demand, wage totals and up to 128 recent transactions. These are prototype balancing choices for the optional browser-local crowd economy; prices currently use stock as a scarcity proxy rather than a full demand market, and the ledger remains session-only. No player shop, server integration, physical delivery or persistence is included. Regression contracts are added but not executed; no CI is requested until owner approval of V2.0.

### V1.56 — Merchant shop and player inventory

In optional crowd decision + dialogue mode, merchant dialogue exposes a shop with eight goods, quoted buy/sell prices, district stock, player coins and a 40-unit inventory. Purchases and sales move exactly one unit between the player and the district warehouse and transfer coins between the player's initial 60-coin wallet and treasury. Transactions validate current quoted price, schedule, weather, funds and capacity before mutation. A nearby merchant is required through the existing dialogue interaction. Vietnamese and English controls are provided. The local ledger records player transactions; currency conservation includes the player wallet. Player possessions and economic stock are session-only: persistence, item effects, server authorization and physical shops remain future work. Tests are staged, not executed, under the V2.0 CI hold.

### V1.57 — Persistent local economy and inventory

The existing local NPC world persistence mode now writes a version-2 snapshot when the economy is enabled. It includes district stock, NPC wallets, treasury balances, player coins/inventory, counters, the last economy boundary, and the bounded transaction history alongside the existing graph memories and quests. All data is validated in scratch state before restoration, including exact identities, stock limits, inventory capacity and total currency conservation. Legacy version-1 saves remain readable and initialize a fresh economy at the saved clock without replaying old production. A version-2 save opened without the economy or an invalid save is not overwritten. Successful player trades save immediately; periodic saves and hiding the tab also flush the current state. This remains opt-in browser localStorage, requiring the existing crowd persistence/quest/decision configuration; it is not cloud storage, tamper-proof multiplayer persistence, or cross-device sync. Regression contracts added, not run; CI remains held.

### V1.58 — NPC survival needs

The optional local economy now tracks hunger, energy and health for each placed NPC at its existing 30-game-minute simulation boundary. Work consumes energy, rest restores it, meals reduce hunger, and sufficiently hungry residents attempt extra food purchases. Low health can trigger a medicine purchase from existing district stock. Low energy or health interrupts work and merchant activity and adds a recovery decision, with player avoidance retaining priority. All values remain between 0 and 100; no NPC death, disease, combat-health coupling or medical simulation is introduced. Economy snapshot version 2 persists needs and accepts version-1 snapshots with default values, retaining the outer world save format. Currency conservation still applies to treatment purchases. Added regression contracts; no CI or runtime acceptance. Needs rates and thresholds are initial prototype balance choices.

### V1.59 — Local social graph and trust

Existing NPC acquaintance edges and NPC-to-player relationships now have bounded trust scores, interaction counts and last interaction times. Nearby acquaintances socialize during their existing evening schedule when weather permits; no all-pairs scan is introduced. Player greetings raise trust at most once per 30 game minutes, and a successfully claimed one-time errand adds trust. Dialogue displays neutral, familiar, friendly or trusted status in Vietnamese and English. Social state is saved and validated alongside the existing world snapshot; old saves initialize an empty social ledger. Trust does not yet alter prices, faction standings, quest rewards or NPC combat behavior. This is deterministic client-side prototype behavior, not an LLM or server-wide relationship simulation. Regression contracts staged, not executed, under the V2.0 CI hold.

### V1.60 — Faction standing and merchant privileges

The existing Jade Watch and Pilgrim Settlement factions derive their independent player reputation from unique claimed errands in the validated quest ledger. Three claims unlock respected status and a nominal 5% merchant purchase discount; ten unlock honored status and 10%. Integer prices are rounded down without falling below the sell quote. Faction standing is recomputed on load, so no separate reputation counter or save migration is necessary. Nearby NPC dialogue exposes faction standing, and merchant quotes and transactions use the same current standing. This remains an optional local prototype; no faction wars, hostility, territorial control, server authority or political simulation is included. Thresholds and discount levels are provisional balance choices. Regression tests are staged, not run; CI remains held until V2.0 approval.

### V1.61 — District administration and faction reports

Six existing Entry Mission districts receive explicit administrative assignments to the Jade Watch or Pilgrim Settlement. Both factions have a cooperative relationship; local coverage is derived from unique completed errands by members of each faction, with joint coverage tracked separately. NPC dialogue exposes the district authority and report counts, and offers faction-specific watch or supply-report errands at authored main-route locations. These are alternative one-time errands, sharing the existing quest limit and reputation reward, not extra claimable rewards. Legacy standard errands remain valid and all report variants are validated on load. Authority assignments, checkpoint positions and cooperative diplomacy are authored prototype decisions; no dynamic conquest, physical supply delivery, changing diplomatic treaties, or server-side territorial control is included. Tests added but not executed under the V2.0 CI hold.

### V1.62 — Resource-driven district events

The local economy derives district alerts from actual food and medicine stock (food below 12, medicine below 2) and the existing heavy-rain policy. NPC dialogue exposes local alerts and offers an alternative urgent survey tied to the current event. Acceptance rechecks the event and quoted task type, and an accepted survey remains valid even if conditions improve. Event surveys use existing route checkpoints and the same one-time NPC quest reward; their types and targets are validated on restore. Alerts are derived, not saved as a separate ledger. These are provisional thresholds and local survey missions, not physical resource deliveries, autonomous disaster response, or a server event system. Tests added, not executed; CI remains held.

### V1.63 — In-transit supply ledger and direct relief

Merchant food transfers now create a bounded cargo queue instead of instantly crediting the destination. The source inventory and payment change at dispatch; cargo is credited only after sufficient active 30-minute simulation boundaries, with distance-based transit duration and rain delays. Destination capacity and incoming cargo limit dispatch; each merchant has at most one outstanding shipment. Economy snapshot v3 preserves cargo and accepts older snapshots without it. Players can donate one owned food or medicine unit to a district in need through nearby NPC dialogue, with no new currency or duplicate item grant. Arrival and donation records are validated on restore. This is an abstract logistics ledger, not yet rendered caravans, physical escort missions, or multi-user authority. Provisional capacities and travel times are unbalanced. Tests staged but not executed; CI remains held.

### V1.64 — Pooled 3D cargo caravan review

The optional local economy now renders active shipments as low-poly timber carts with cargo crates, wheels, rotating spokes and a walking merchant proxy. The route is a presentation-only interpolation between district checkpoints, with direction-separated roadside lanes and monotonic visual progress that freezes in heavy rain. The existing discrete cargo arrival remains authoritative; visual interpolation can reach a checkpoint before the next delivery tick and may reset to the saved ledger position on reload. Seven shared instanced batches cap visible carts to the nearest 12 (8 on coarse-pointer devices), with no per-cart mesh allocation or new save format. All resources are disposed with the mission. This is a visual prototype, not final character art, obstacle-aware caravan navigation, physical collisions or playable escort quests. Tests staged, not run. CI remains held.

### V1.65 — Caravan avoidance and escort review

Visible carts now use bounded lateral smoothing near the player; this is presentation-only and does not change the authoritative cargo ledger. A nearby visible shipment can be escorted through a small HUD control. The selected caravan receives rendering priority, observed close-range movement contributes to escort progress, and completion requires the actual economy arrival event plus proximity to the destination. Disappearing cargo alone does not complete an escort. The same merchant cannot immediately dispatch another shipment on the arrival tick. Escort results are session-local, with no currency/reputation reward or save migration; there are no ambushes, obstacle-aware route planning, physical cart collisions or combat escort mechanics yet. Tests added but not executed under the CI hold.

### V1.66 — Caravan ambush combat review

An accepted blade-equipped escort now introduces one reusable low-poly beast proxy with chase, telegraphed attack and recovery states. The creature targets the caravan, not the main mission fight, and successful new directional melee strikes within range interrupt it and reduce its 60 HP. Unanswered close attacks reduce escort integrity; completion requires defeating the threat, observing enough travel and receiving the real cargo arrival. The HUD exposes enemy HP, warning state and escort integrity. Story combat, player HP, the cargo stock ledger, and existing mission progression remain independent; a failed escort does not destroy goods. No autonomous guards, physical hitboxes, loot, persistent escort rewards, or AAA monster art are claimed. Values are provisional and regression tests are staged but unexecuted under the V2.0 CI hold.

### V1.67 — Escort guard and funded completion rewards

Blade-equipped escort review now includes a reusable guard proxy that follows the cart, intercepts the ambushing creature, assists with limited damage (never delivers the finishing strike), and absorbs part of up to three attacks. Successful escort completion produces a one-shot event and pays 6 coins (8 at 75% or greater integrity), limited by available receiving district treasury funds. A reward is allowed only against the current live arrival, is deduplicated in memory, and is recorded in the existing validated economy ledger and saved immediately when persistence is enabled. Reload does not recreate arrival events; total currency is conserved. Guard and escort battle states remain session-local. Provisional guard speeds, attack rates and reward values are not balanced; guard and beast models remain low-poly proxies, without obstacle-aware navigation, physics or final animation. Regression tests staged but not run. CI remains held.

### V1.68 — Coordinated escort combat pack

The optional escort encounter now defaults in the browser to a two-creature pack (vanguard and flanker), with a bounded configurable rules capacity of three and a fixed two-proxy render pool. Each creature has independent health, movement, warning and recovery states. A shared attack window limits simultaneous warnings, local separation reduces overlapping creatures, and the guard prioritizes imminent threats near the cargo. Player strikes select one eligible target by range and direction; completion requires all spawned threats defeated and the existing confirmed cargo arrival. The HUD reports enemy count and individual remaining HP. The single-creature rules default remains for earlier regression contracts. No obstacle-aware pathfinding, multiplayer authority, new save format, or final monster assets are included. Values are provisional; regression contracts added but not executed under the V2.0 CI hold.

### V1.69 — Wild monster habitats and respawn review

Enable `wildlifeReview=1` on play.html to review three authored roadside beast habitats. Each creature has a home range, patrol, proximity detection, chase, warning, recovery, return/leash and death/30-second respawn states. Respawns wait until the player is away; only blade-equipped players can encounter wildlife in unlocked route segments. Directional attacks select one creature and enemy strikes respect dodge/guard timers; lethal hits use existing checkpoint recovery without altering quest progress. Story fights, modal choices and active caravan escorts suppress wildlife aggression. Existing low-poly proxy rendering is reused with a fixed three-creature pool and HUD warning. This is a local, optional prototype with no persistent spawn state, loot, obstacle-aware navigation, final character art or hardware performance acceptance. Regression contracts are staged, not run; CI remains held.

### V1.70 — First-clear character progression and loot

The optional `wildlifeReview=1` mode now grants one persistent first-clear reward per authored habitat (35/45/60 XP, plus a collectible fang/hide/beast core). Every 50 XP adds a level and 2 wildlife-only attack points; the story combat rules and economy currency are unchanged. A fixed three-marker pool shows uncollected rewards, which can be picked up nearby using the dedicated HUD button or Interact after story interaction priority. A separately versioned local character snapshot persists claimed habitats and uncollected/collected loot. XP, level and materials are derived from validated records; invalid saves are preserved and duplicate first-clear grants are rejected even after reload. Respawns remain practice encounters, not repeatable XP farms. This is an opt-in client-side prototype with no equipment bonuses, crafting, server authorization, full inventory integration, or runtime acceptance. Thresholds and rewards are provisional. Regression tests staged, not executed; CI remains held.

### V1.71 — Crafting, equipment and rarity review

Wildlife review now includes three finite-material recipes: uncommon fang blade (+4 attack), uncommon hide armor (+3 defense), and rare core blade (+8 attack, requires crafting the fang blade first). Crafting consumes the collected first-clear material and equips the item; owned gear can be equipped or removed, with one weapon and one armor slot. The local character snapshot v2 validates recipe ownership, prerequisites, material budgets and equipped slots, migrating v1 records without gear. Bonuses apply only to wildlife combat, not the story or escort economy. The gear panel is available out of combat and displays recipe costs and rarity. Gear is stat-only: no new weapon or armor mesh, full inventory or crafting-station animation yet. Values are provisional. Regression tests staged, not executed; CI remains held.

### V1.72 — Equipment appearance and weapon effects review

In optional wildlife review, equipped gear now selects reversible, isolated PBR material variants on the existing bone-mounted weapon and armor. Fang blade uses jade-green accents, core blade uses blue-steel and an emissive crystal accent, and hide armor uses brown leather tones and subdued metalness. A small blade-local ornament is attached using the calibrated trail sockets; the original sword mesh, skeleton, mount count, edge endpoints and combat hit detection remain unchanged. Equipped weapon rarity also selects the existing sword-trail tint (reduced-motion behavior retained). Unequipping restores original materials; changes and mission teardown dispose only the owned overlays. Character save schema is unchanged. This is a visual material/ornament prototype, not separate production-grade equipment meshes or verified AAA art. Regression contracts staged but not executed; CI remains held until V2.0 approval.

### V1.73 — Warrior skill progression review

Optional wildlife progression now derives one skill point per gained level, with three skills: Blade Mastery (+3 ATK), Iron Stance (+2 DEF), and Crescent Strike (requires Blade Mastery, Q or HUD button, 160% wildlife attack, wider melee targeting, eight-second cooldown). Skill purchases are restricted to safe gameplay outside combat and validated against earned XP and prerequisites in the character snapshot v3; v1/v2 migrate with unspent points. The current three first-clear encounters yield only two points, so players choose a passive defensive build or the active strike path. Successful skill hits use the existing strike animation and trail, not a new animation clip. Cooldown advances only during active runtime and is session-local; reload resets it, while checkpoint recovery does not. Story and escort combat remain unchanged. Values are provisional and tests were staged but not executed; CI remains held.

### V1.74 — Wildlife combat resources and status effects

The optional wildlife system now tracks 100 MP and 100 stamina. Accepted attacks, dodges and guards near an active wild threat cost 8/18/10 stamina respectively; queued combo strikes are checked before starting. Crescent Strike consumes 25 MP only on a successful cast and grants three seconds of Focus (+15% subsequent wildlife attack). Stamina below 10 triggers 2.5 seconds of Exhaustion (-20% attack and slower stamina recovery), with a short regeneration delay after spending; exhaustion takes priority over Focus. Pools regenerate over active runtime and do not reset on checkpoint recovery. HUD meters and mobile guard availability are integrated; story and escort combat are not charged. Pools and effects are session-local, not saved, and there are no consumables or poison effects yet. Balance values are provisional. Regression contracts added, not executed; CI remains held.

### V1.75 — Consumables and wildlife ailments

Wildlife review now supports non-stacking poison and bleed effects from unguarded grove/gate beast hits, with periodic damage, 25% duration resistance from Iron Stance, pause during story/escort restrictions, and clearing on checkpoint recovery. Existing economic food, medicine and herbs can be consumed from the player's real inventory when the crowd economy is enabled: food restores up to 30 stamina, medicine restores up to 25 HP and clears bleed, and herbs clear poison. Use requires a useful effect, owned item, eligible action state and a shared two-second cooldown. Inventory consumption is recorded and validated in the existing economic ledger, saved immediately when persistence is enabled. Effects, HP and cooldown are session-local; no standalone potion inventory or new skill-tree cleanse spell is introduced. Periodic damage coinciding with a direct hit uses the direct hit for that frame. Values are provisional; tests added but not executed, CI remains held.

### V1.76 — Unified inventory drawer and quick slots

Wildlife review now exposes a responsive inventory drawer (I or HUD button) with category filters for consumables, materials, equipment and skills, item rarity and equipped indicators, currency and economic bag occupancy. The read-only view combines existing character and economy stores without duplicating inventory; crafting/equipping and skill learning reuse their existing controls in the drawer. Three fixed quick slots (1 food, 2 medicine, 3 herbs) use existing validated consumption rules and display real quantities/cooldowns. The drawer opens only when safe, closes if combat starts, and suppresses movement input and combat actions while open; the simulation does not pause. The economy still requires its separate review flags for trade items, coins and the 40-unit trade capacity; hunt materials and crafted gear are not part of that capacity. No drag-and-drop, customizable key bindings, server inventory, or new save migration. Regression contracts staged, not run; CI remains held.

### V1.77 — Configurable quickbar and touch inventory controls

In wildlife inventory review, the Consumables tab now includes three selectable quick slots. Assigning an item already present swaps the previous assignment, empty slots are allowed, and reset restores food/medicine/herbs. The numbered keys and touch buttons share the same live assignment; quantity and eligibility still come from the economic inventory. A separate validated local preference snapshot stores only the three assignments, never items or currency. Invalid preferences fall back to defaults and can be replaced by an explicit user edit. Touch movement input is suppressed while the bag is open. Native select controls provide an accessible alternative to drag-and-drop; browser/touch acceptance has not been performed. Tests staged, not executed; CI remains held.

### V1.78 — Local minimap and unlocked route schematic

Enable `mapReview=1` to show a north-up, player-centered minimap and a larger White Gate route map (M or HUD button). The map projects existing metre coordinates with an equal-axis scale, filters locked route sections, and displays story objectives, available NPC/merchant locations, visible caravans, active quest targets or return issuer, wildlife habitats, and loot where their respective review modes are enabled. It refreshes at approximately 6–7 Hz using canvas, with no new terrain assets, teleportation, navigation mesh or world-map database. The larger map opens outside combat and suppresses movement/actions while open; it closes automatically if combat starts. This is an Entry Mission schematic, not the complete planned CyberWorld map; overlap and touch layout still need visual acceptance. Regression contracts added, not run; CI remains held.

### V1.79 — Map destination tracking and direction cues

The optional route map now offers destination selection for unlocked checkpoints, districts, NPC quests, merchants, visible caravans, wildlife habitats and loot. It defaults to the active story objective; a custom selection follows the live marker and clears if the marker disappears. Both maps draw a dashed straight-line guide, and the minimap shows offscreen direction, distance in metres and nearby state. The textual turn cue is relative to the avatar facing, with the authored +Z-forward convention; the map labels +Z rather than implying a real-world compass north. No route-finding, teleportation, collision-aware path, automatic movement or saved waypoint preference is introduced. The displayed distance is Euclidean, not walkable route length. Tests staged but not executed; CI remains held.

### V1.80 — World Map Engine topology registry

The opt-in route map now includes a World tab backed by a renderer-independent registry: six provisional region IDs, 30 village IDs, 30 cave IDs, one playable Entry Mission, and 60 planned bidirectional connections. Each village has a cave entrance; village roads form a connected planning chain with regional boundaries. The browser displays planned topology and can inspect a schematic route, but runtime access rejects unbuilt destinations and closed portals. Completing Entry Mission does not unlock an unbuilt scene. Region assignments and topology are provisional design data, not 60 authored 3D maps, server-world shard assignments, or a populated simulation. No new world assets or teleportation were added. Regression contracts staged, not executed; CI remains held.

### V1.81 — Deterministic world layout generation

Each of the 60 planned map IDs can now generate versioned, deterministic layout data on demand. Village layouts contain a 33×33 height grid, two crossing roads, 24 non-overlapping provisional building plots, region biome metadata and portal anchors. Cave layouts contain five chambers, four connecting tunnels, floor/ceiling parameters and an entrance anchor. The World tab shows a generated top-down schematic of the selected layout, with a stable seed and summary. Only one layout is generated for the selected preview; there is no full-world scene allocation. These are procedural layouts, not rendered terrain meshes, collision/navigation acceptance, inhabited settlements, authored AAA assets, or playable levels. All portals remain planned, and Entry Mission is the only playable scene. Tests staged, not executed; CI remains held.

### V1.82 — On-demand 3D world layout rendering

Open `world-preview.html?map=village-01` (also linked from the World map tab) to inspect a single generated village or cave with orbit/zoom controls. Village rendering converts the height grid into indexed terrain, samples road strips and batches foundations, walls, hipped roof proxies and doors. Cave rendering is an open cutaway with floor strips, chamber disks and rock rim proxies; it is not an enclosed tunnel mesh. Closed portal markers and spawn indicators are displayed. A single scene lease owns disposable geometry/materials; selecting another map releases the previous lease. Shared instanced geometry, capped DPR, low-power renderer preference and render-on-change reduce allocation and idle work; no measured RAM/VRAM or FPS claim is made. The preview is separate from mission gameplay, uses the same pinned Three.js CDN and needs WebGL. All 60 destinations remain planned in the travel registry; no walkable levels, NPC simulation or portal transitions are enabled. Regression contract staged, not run; CI remains held.

### V1.83 — Local world navigation and walking review

The separate world preview now offers a walking mode with a capsule proxy, follow camera, WASD/arrows and touch movement. Navigation samples the same indexed terrain triangle surface as the renderer, blocks building footprints and closed portal planes, and constrains cave movement to the union of chamber and corridor clearances. Movement uses bounded substeps and axis sliding. A bounded eight-neighbour A* searches the current layout with clearance checks and no diagonal corner cutting, and can display a path to a review destination. Cave rim proxies avoid tunnel openings; visible barriers match closed portal planes. This is a local navigation prototype, not integration with Entry Mission progression, NPC behaviour, full cave collision meshes or multiplayer. No portal is opened. Regression contracts staged for all 60 layouts, not executed; no CI or hardware benchmark was run.

### V1.84 — Village resident scheduling and local NPC navigation review

Each generated village can now instantiate 24 deterministic review residents with stable map-local IDs, home/work/market/social anchors derived from existing plots, and occupations based on workplaces. A local clock advances three game minutes per active walking second; residents follow staggered daily schedules and a bounded round-robin path planner, using the same movement clearance as the player proxy. Two instanced mesh batches render simple residents; switching maps disposes the previous resident lease. The review clock and resident movement run only in walking mode. These are synthetic preview actors, not persistent server NPCs, not additional population allocations, and not proof of 24 million living characters. No inter-NPC collision, dialogue, economy, animated production character art or cave inhabitants are introduced. Regression contracts staged, not executed; CI remains held.

### V1.85 — Village-local knowledge and dialogue review

Generated villages now create a bounded knowledge graph for the 24 local preview actors. Profiles link their actual home and workplace plot IDs, with household and colleague edges, and a player trust score with a 30-game-minute greeting cooldown. Each NPC retains up to eight recent greeting memories while the current village lease is active. The walking preview offers E or a touch Talk button within 2.5 metres, with Vietnamese/English authored dialogue topics (greeting, work, home, relationships and memory). Dialogue locks movement input and closes when the NPC leaves interaction range; the local simulation continues. No LLM inference, server KG synchronization, cross-session memory, global population creation or physical NPC collision is introduced. Tests staged, not run; CI remains held.

### V1.86 — Village-local persistent knowledge review

The village preview now stores a bounded versioned knowledge snapshot per stable map ID in browser localStorage. It records only greeting counts, the eight most recent greeting events per resident and the local simulation clock. Static household/workplace edges regenerate from the deterministic layout; trust derives from validated greeting counts. Restore checks map ID, layout version, seed, known NPC IDs, memory limits, chronological cooldown and clock bounds before applying changes. Invalid saves are preserved rather than overwritten. Greetings persist immediately; leaving walking mode, switching maps and hiding the page save the clock. The 30 villages have isolated local memories, but a returning player can reload the same village's history. NPC positions/path state are regenerated; no server synchronization, cross-region NPC migration or shared multiplayer knowledge has been implemented. Browser storage is not an authoritative security boundary. Regression contracts staged, not executed; CI remains held.

### V1.87 — Authenticated server knowledge projection and client bridge

The existing World API exposes authenticated GET /api/world/shards/:id/knowledge, backed by a single bounded SQL graph projection of up to 200 living NPC identities, revisions and allowlisted occupations plus 800 intra-shard NPC relationships (knows, partner, child-of, parent-of). Private profile fields, player relationships and memories are excluded. The client validates shard/address/revision consistency, duplicate IDs, edge endpoints and response size. The separate world-sync.html inspection page uses a manually supplied existing session token for a same-origin read-only request; it clears the input, does not save tokens or send cross-origin requests, and renders only validated data. The service requires a configured PostgreSQL database and same-origin reverse proxy to the existing HTTP API; no service deployment, database migration, live server connection or authentication issuance was performed here. Preview residents retain their local IDs; no mapping to real server entities, automatic polling, writes, global NPC synchronization or population materialization is introduced. Tests staged, not executed; CI remains held.

### V1.88 — Revision-aware shard review and 3D identity overlay

Repeated authenticated snapshots on the server KG review page are compared in a bounded per-shard client cache. It reports added, revised and absent identities and relationship differences, rejects revision and generation regressions, and retains at most 200 slot high-water records for the current shard. Missing identities are not classified as dead; truncated relationship projections are marked partial. A manually selected generated village can display up to 200 server identities in a separate instanced 3D review overlay. Marker positions are deterministic illustrative slots, not live coordinates or an authoritative village-to-shard binding. The overlay does not reuse local NPC identities or issue writes. Snapshot refresh remains manual and requires an existing session; it downloads a complete bounded projection rather than a wire-level delta or realtime feed. The preview uses the existing pinned Three.js CDN. No production service connection, GPU acceptance or population materialization was performed. Regression contracts added, not executed; CI remains held.

### V1.89 — Distance-based world interest and NPC LOD

Generated-village walking review now exposes low/medium/high distance and count budgets. Local NPC interest is recomputed at approximately 5 Hz, with small hysteresis margins and stable distance/ID ordering. Hidden preview residents retain identity and graph memory but skip movement and path planning; the shared local clock continues, with no offline position catch-up. Nearby proxies use body/head batches, distant proxies a simpler capsule batch, and hidden proxies are not submitted. Walking-mode instance updates are capped at roughly 15 Hz; overview restores all local actors. The separate server identity overlay applies high-profile presentation interest on camera changes; positions remain illustrative and the full bounded snapshot stays in memory. These are local presentation and simulation budgets, not network streaming, shard migration, authoritative population simulation or measured RAM/VRAM savings. Tests staged, not executed; CI remains held.

### V1.90 — Village chunk streaming and resource lifecycle

Village terrain is partitioned into 16 independently owned 24 m × 24 m chunks (8×8 terrain cells each), with building plots assigned once by center. The walking review selects up to 9/12/16 chunks for low/medium/high, retains nearby cached chunks with a small preference margin and reevaluates at approximately 5 Hz. New chunks create indexed terrain geometry and per-chunk instanced building batches; eviction disposes instance buffers and private terrain geometry, preserving shared materials and primitive geometry until scene disposal. Overview restores all 16 chunks. Roads, portals and the small CPU collision/height data remain resident; cave scenes still load as one lease. Distant unloaded terrain can be missing in walking view and shared road strips may extend beyond visible chunks. Chunk partitioning may increase draw calls compared with the prior single-batch renderer. Counters describe resident chunks and resource lifecycle, not measured RAM/VRAM or FPS. No network asset streaming, production assets or cross-map travel is introduced. Regression contracts added, not executed; CI remains held.

### V1.91 — Seam-compatible terrain LOD and distant fallback

Village streaming retains full-resolution 128-triangle terrain chunks near the player and builds an indexed 80-triangle coarse fallback for every evicted chunk. Both LODs preserve all nine original samples on each boundary and derive normals from the shared height grid; coarse interior cells use center fans with boundary midpoints, so neighboring fine/coarse edges share positions and normals. Distant terrain is combined into one mesh and distant building silhouettes into one instanced batch; rebuilding occurs only when the selected chunk set changes. The previous fallback geometry and instance buffers are disposed on replacement. Full-resolution collision data, roads and portals remain unchanged. At low detail the theoretical terrain triangle count is 1,712 instead of 2,048 (9 fine, 7 coarse); this is a geometry count, not a measured FPS gain. Interior coarse surfaces can differ from the collision/road surface, and distant silhouettes omit roof and door detail. Cave rendering remains unchanged. Regression contracts added, not executed; no CI or GPU acceptance was performed.

### V1.92 — Failure-safe village chunk transitions

Chunk streaming stages new fine chunks before evicting the previously visible set. If a loader throws, completed staged resources are released, the previous set and distant fallback remain unchanged, and the next update can retry. Fine-chunk construction delays scene attachment until its batches are built and cleans up attached partial batches and terrain geometry on failure. Temporary peak resource use can increase during transitions; release callbacks are assumed not to throw. The regression covers partial-load rollback, retry, duplicate updates and disposal. An isolated Node test of the cache logic passed; full repository/browser/GPU acceptance was not run because the local environment could not resolve GitHub. No CI was manually triggered. This does not open any planned portal or add network asset streaming.

### V1.93 — Cached render diagnostics and stable streaming fast path

World scene diagnostics now cache mesh and instance counts until a successful chunk membership change or disposal; each snapshot reads chunk stats once. Stable streaming selections skip distant fallback recomputation entirely. The counter returns a defensive copy; callers must not mutate the lease's owned scene topology directly. An isolated Node regression of the counter passed: 601 unchanged reads required one traversal, followed by correct invalidation and disposal counts. Full repository tests, Three.js browser acceptance, measured FPS and GPU memory validation remain unexecuted; local GitHub DNS resolution failed. No manual CI trigger, merge or public deployment.

### V1.94 — Lease-local CPU terrain buffer reuse

Fine and coarse mesh samples are lazily cached in compact Float32/Uint16 buffers, capped at two entries per village chunk (32 total). Reentering a fine chunk reuses its CPU arrays with new geometry attributes; the distant merged mesh reuses cached samples instead of regenerating normals. GPU geometry and instance buffers still follow existing eviction/disposal rules. The cache is scoped to a single map lease, reports typed-array bytes (not total heap or GPU memory), and clears on disposal. The isolated JavaScript regression against synthetic terrain passed (32 unique buffers, 39 hits including a seven-chunk merge, 72960 typed-array bytes); a generated-map regression is added but not executed. No measured FPS, browser acceptance, full repository suite, merge, or public deployment.

### V1.95 — Bounded detached GPU chunk reuse

The village scene keeps at most two recently detached fine-chunk groups, including their geometry and instance resources, within the same map lease. Reentering a cached chunk attaches its existing group instead of rebuilding it. The oldest idle resource is destroyed at capacity; disposal drains both active and idle resources. Idle groups are detached and excluded from scene mesh counts, but their resources can remain allocated. Diagnostics expose idle capacity, hits, misses and evictions; geometry totals include retained resources. This deliberately trades a maximum of two extra idle chunks for less churn; transient staging may use additional resources. Isolated JavaScript lifecycle regression passed (one reuse, one eviction before teardown, four unique resources destroyed exactly once); repository regression added but not executed. No measured GPU memory/FPS, browser acceptance, merge, or public deployment.

### V1.96 — Adaptive preview quality

The generated-world walking review defaults to Auto, starting at low on coarse-pointer devices and medium otherwise. One-second frame-interval windows lower quality after two consecutive averages above 28 ms, raise after six below 19 ms, and reset evidence on long gaps or focus changes. The effective profile drives resident/chunk LOD and pixel ratio caps of 0.85/1.25/1.5, while manual Low/Medium/High bypass adaptation. The overview retains all chunks; adaptive sampling only occurs while walking. Isolated synthetic interval regression passed, with repository regression added but not executed. These are policy thresholds, not measured device FPS, and the coarse-pointer heuristic is not an OS detector. No Android/iOS browser acceptance, main Entry Mission change, full suite, merge or public deployment.

### V1.97 — Adaptive Entry Mission graphics

Primary gameplay uses the frame-interval controller with manual selection. Low disables dynamic shadows, draws 25% of the existing rain capacity and disables splash visuals; Medium uses coarse shadow refresh and 50% rain capacity; High uses the full presentation budget. Device rain capacities and reduced-motion preferences still apply. Unclamped frame intervals inform quality; simulation dt remains capped at 0.1 s. Weather values and gameplay simulation are unaffected by the quality settings. QA exposes effective quality and active rain count. Pages allowlist adds the quality module and four already referenced dependencies; offline package count increases from 24 to 29. Separate world review HTML pages remain outside public packaging. Isolated policy regression and static allowlist count passed; full build, browser/device FPS and GPU tests remain unexecuted. No merge or public deployment.

### V1.98 — Distance-aware vegetation instance budgets

Entry Mission decorative roadside vegetation now uses nested deterministic instance prefixes by effective quality and distance from each 24 m sector. Low uses 35% nearby grass and no flowers; Medium uses 65% grass and 50% flowers; High retains all nearby plants. Distant sectors halve their respective density, then hide beyond the profile radius. Updates occur on a 4 m player-position cell or quality change; all original buffers and conservative bounding spheres are retained, and Three.js frustum culling still applies. No gameplay, navigation or collision changes. QA exposes enabled batches and instance counts before frustum culling, not measured draw calls. Isolated policy checks passed (24 assertions); repository regression added but not executed. Visual popping remains possible at distance thresholds. No measured FPS/VRAM, browser acceptance, merge or public deployment.

### V1.99 — Shared static geometry and startup allocation cleanup

Entry Mission shares immutable exact-dimension box, sphere, cylinder and torus primitives within one scene, retaining distinct geometry for deformed tubes and other custom meshes. Removed the unused box bevel branch, which constructed a second box and an unrendered EdgesGeometry. 13 world-art instanced batches share one unit-box geometry instead of allocating individual identical geometries. Shared primitives are disposed on non-persisted pagehide; individual meshes must not dispose or mutate pooled geometry. QA exposes pool hits and unique geometry counts. Isolated JavaScript lifecycle regression passed (100 repeated lookups reuse one object, three distinct geometries disposed exactly once). The static batch count is not a measured GPU allocation or FPS gain. Draw-call count, texture resolution and material shading are unchanged. Full repository/browser/GPU tests, merge and public deployment remain unexecuted.

### V2.00 — Startup texture budget and shared UV isolation

Four procedural world textures retain the original deterministic generation sequence, but are downsampled before GPU upload according to startup quality (Low 50% linear size, Medium 75%, High 100%; anisotropy 1/2/4). Quality changes during play do not regenerate these textures. The aggregate base-level texel count is 51,200 / 115,200 / 204,800 respectively; this is not measured VRAM, and original CPU canvas generation still occurs. The UV projection pass now clones each unique source geometry once before modification, protecting V1.99 shared primitives from mutation; affected objects share the projected variant. World textures and projected variants are released at existing non-persisted page teardown. Isolated policy and lifecycle regression and JavaScript syntax compilation of the modified runtime files passed. Repository test added but not executed; no full build/browser/GPU acceptance, FPS benchmark, merge or deployment.

### V2.01 — Optional parallel shader startup prewarm

Entry Mission uses the actual gameplay camera for an optional Three.js compileAsync pass while the loading screen remains visible, only when KHR_parallel_shader_compile is reported. A 1.5 s deadline, unsupported capability, or compile failure allows normal startup; the deadline is a wait limit, not cancellation of driver work or a guarantee of zero stutter. Context loss during preparation prevents mission start. QA exposes the result. Isolated mock regression passed for ready, unsupported, failed and timeout; syntax compilation passed for changed runtime JavaScript. Attempted broader public-module audit exceeded the connector call limit; full repository and actual WebGL/phone acceptance, measured startup/FPS, merge and public deployment remain unverified.

### V2.02 — Public review dependency closure

The Entry Mission map-review link previously targeted a page omitted from the static package. The public allowlist now includes both world review HTML pages and seven required modules, increasing the manifest from 28 to 37 paths (38 including .nojekyll). The validator additionally checks relative HTML href/src/poster/srcset links and literal document-relative model and review links in the two relevant JavaScript modules. The server KG review explicitly states that static/offline packages lack its authenticated same-origin World API. No server data or credentials are included. A manual static graph comparison of 67 known local dependency edges against the revised manifest passed; actual Python validator execution, binary packaging, browser tests and public deployment have not run. No CI manually triggered or merge performed.

### V2.03 — Staged map replacement and initialization cleanup

World Preview stages a new layout and resident lease before retiring the current map. If staging fails, the existing lease remains active and the map selector returns to its current ID. Initial fine-chunk allocation failure now aborts scene creation rather than returning a partial village. World and resident constructors release tracked resources on initialization errors; a resident failure also releases its staged world. The approach temporarily holds two map leases, so peak resource use may increase. Isolated stage lifecycle tests (invalid map, resident allocation failure, cave and village success) and JavaScript syntax compilation (static imports stripped) passed. Full Node repository suite remains unexecuted: the container has Node 22 but GitHub DNS resolution failed. No browser, GPU, actual allocation-failure injection, merge or public deployment.

### V2.04 — World Preview context-loss pause and restore

The review preserves the active CPU map, walking position and resident state on WebGL context loss, saves resident progress, clears held input, closes dialogue and stops drawing/animation. Map and movement controls are disabled while the context is lost. On a browser restoration event it resizes and resumes the previous walking mode without resetting the player; the restored WebGL resources rely on Three.js context restoration. A reload control preserves the selected map in the URL, but not the exact walking position. Terminal disposal rejects subsequent restoration events. Isolated context-state regression and syntax compilation with static imports stripped passed. Actual WebGL loss/restore, full suite, Entry Mission context recovery, FPS and mobile device acceptance remain untested; no merge, deployment or manual CI trigger.

### V2.05 — Entry Mission context-loss pause and recovery

The main game now uses the shared context gate. During context loss, mission frames are cancelled, held movement input is cleared, weather audio is silenced, resident state is saved where available, and the HUD becomes inert behind a reload-from-checkpoint overlay. CPU mission state remains in memory; restoring the browser context rebuilds the procedural warrior reflection, refreshes graphics settings and resumes the existing mission loop without intentionally resetting progress. The fallback reload uses the existing checkpoint persistence, not a full combat-frame save. The startup gate also prevents mission start while the context is lost. Repeated gate transitions and syntax compilation (static imports stripped) passed; browser/driver restoration, actual gameplay continuity, mobile tests and full repository tests are not verified. No merge, public deployment or manual CI trigger.

### V2.06 — Retryable checkpoint persistence and lifecycle flush

Checkpoint writes now mark a payload committed only after localStorage succeeds. The same failed payload retries after a two-second interval; a changed payload or lifecycle flush may retry immediately. Successful identical payloads are not rewritten; replay removes the checkpoint. On visibility hide, pagehide, WebGL loss after startup, and explicit mission stop, the game flushes earned mission progress plus enabled character, quickbar and resident saves. Invalid character and quickbar records are not overwritten by the automatic flush. QA exposes checkpoint write/failure/dirty status. Existing separate save schemas and opt-in character/world features remain unchanged; there is no atomic multi-key transaction, cloud sync, exact combat-frame recovery, or guarantee of saving on abrupt process termination. Isolated synthetic storage failure/retry regression (10 assertions) and syntax compilation passed; full repository and browser storage tests, merge and deployment remain unverified. No manual CI trigger.

### V2.07 — Redundant checkpoint and corruption recovery

The legacy checkpoint key retains its original schema. A redundant backup stores the checkpoint payload with a non-cryptographic FNV-1a checksum; a valid primary always takes precedence, with fallback to a validated backup on missing or invalid primary. Entry Mission repairs a recovered checkpoint through the existing retry writer. Both landing restart and in-game replay clear backup before primary, preventing resurrection after a successful reset. A backup write is required before primary commit, so storage quota errors can delay saving; the retry writer reports failures. This is not an atomic multi-key transaction or tamper-proof protection, and a structurally valid altered primary is not detected. Character, quickbar and world saves are not covered by this checkpoint backup. Isolated tests against the actual rules source passed (8 checks); syntax compilation with static imports stripped passed. Full repository/browser/storage and mobile acceptance, merge and public deployment remain unverified. No manual CI trigger.

### V2.08 — Redundant character and local world persistence

Character inventory/equipment/learned skills, quickbar and enabled Entry Mission NPC world/economy/quest saves now have bounded checksum-protected redundant copies. Existing primary keys and schemas remain unchanged, with domain-specific restore validation for both primary and backup. The next successful normal save or lifecycle flush repairs a recovered record and migrates legacy primary-only data. Identical character/quickbar writes are deduplicated within the current session. Automatic flush still avoids invalid character/quickbar records; explicit quickbar edits may replace an invalid record. The local world store retains its existing invalid-record protection. This is not atomic cross-domain persistence, cloud sync or tamper protection; redundancy adds localStorage usage and may fail under quota pressure. Separate World Preview village saves are not included. Isolated actual schema tests passed (12 checks across three stores) and changed runtime syntax compiled with imports stripped; no full repository/browser/device acceptance, merge, deployment or manual CI trigger.

### V2.09 — Per-village redundant local saves and guarded map switching

All 30 generated village previews use individual bounded save sessions and checksum-protected backups with the existing village schema validation (layout ID/version/seed, clock and bounded greeting history). Walking saves periodically every 15 simulated frame seconds, greetings save immediately, and existing visibility/context/page-exit flushes remain. A failed pending save blocks map switching rather than silently dropping progress. Invalid records are not overwritten automatically; storage failure is reported and other villages are never evicted. Per-record payload cap is 65,536 characters; backup envelopes add overhead, and browser quota is not guaranteed. Actual generated layouts and resident simulation were exercised in isolated JavaScript across all 30 villages (122 checks, 60 keys in mock storage); syntax compiled with static imports stripped. This is not a server KG backup or exact actor-position recovery. Full browser/device acceptance and repository suite, merge and public deployment remain unverified. No manual CI trigger.

### V2.10 — Village resident pose persistence

Village save schema v2 includes each of the 24 local residents' exact X/Z coordinates, yaw and activity. Restore validates complete unique identities, finite coordinates, walkability, orientation and activity before committing knowledge; elevation is recomputed from terrain. Old v1 saves preserve clock and memories and restore spawn poses. Navigation paths are regenerated from the restored positions and schedule, rather than trusting persisted paths; off-screen time is not simulated. The resident render review immediately resynchronizes instance transforms after restore. Existing bounded redundant storage remains compatible. Isolated actual generated-layout simulation and schema regression across all 30 villages passed (181 checks, 360 moved resident instances, maximum sample 2654 payload characters). Full repository/browser/device tests, server population persistence, merge and public deployment remain unverified; no manual CI trigger.

### V2.11 — Bounded offline village clock

Saved village records carry a wall-clock timestamp without changing the v2 pose schema. On reload or re-entry to a village, elapsed time since its saved timestamp advances the local simulation clock at the existing three game minutes per real second, capped at 1,440 game minutes per restore. Legacy records and future/invalid timestamps grant no catch-up. NPC activities are recomputed from the schedule; their saved positions, orientation and knowledge remain intact, and paths are replanned during subsequent walking. No historical events, rewards or movement are replayed. A successful save updates the timestamp to avoid replaying the same interval, and forced lifecycle flushes can refresh it after one second. This is local wall-clock approximation, not server-authoritative time or continuous simulation, and does not catch up a still-open suspended tab without reloading the village. Isolated actual module checks passed (187 checks across 30 villages, including clock boundary cases); full repository/browser/device acceptance, merge and public deployment remain unverified. No manual CI trigger.

### V2.12 — Local village economy preview

All 30 village records now participate in a deterministic four-good stock simulation over 29 planned adjacent village roads. Hourly production and consumption are bounded by stock and capacity (240 per good); neighbor transfers move existing stock and cannot create goods. The preview displays the selected village's inventory and persists a separate bounded checksummed economy snapshot. One economy hour corresponds to 20 seconds of wall time, with a maximum 24-hour catch-up per update; a valid save anchor prevents repeating the same interval. These are abstract local stocks and planned-road transfers, not live caravans, player trades, global/server economy or open portals. Isolated source checks passed (608 assertions, 2,400 simulated hours), including conservation, bounds, schema rejection and backup recovery. Browser/real device and full repo tests, merge and public deployment remain unverified; no manual CI trigger.

### V2.13 — Local market pricing and treasury settlement

Village preview stock quotes vary with supply relative to a 60-unit target, with bounded integer prices. Each village starts with 1,200 coins (36,000 total); neighboring stock transfers now settle buyer/seller treasury balances and cannot exceed the buyer's funds. Medicine demand varies by village to allow shortages and exchanges. Save schema v2 validates all 30 treasury balances and conservation, migrates v1 stock/history with newly initialized treasuries, and exposes local price and treasury information in World Preview. Isolated checks (716 assertions, 2,400 hours) passed, with 7199 paid transfers and 29433 coins exchanged cumulatively. The simulation is still local abstract settlement over planned roads, not actual merchant agents, caravans, player currency or a synchronized server economy. Browser/mobile/full suite unverified; no merge, deployment or manual CI trigger.

### V2.14 — Bounded shipment orders and escrow

Village trades now dispatch shipment orders rather than teleporting stock. One order per road/good can be active; local roads take one economic hour, regional roads two. Buyer funds are held in escrow until delivery; seller stock is removed at dispatch and incoming warehouse capacity is reserved. Settled trade counters update on arrival. Save schema v3 validates routes, identities, quantity, timing, reserve capacity, goods and money including cargo and escrow, and migrates settled v1/v2 records. World Preview shows relevant orders, destination and remaining hours. Isolated checks passed (19230 assertions, 2,400 hours, peak 24 concurrent orders, 1890 deliveries). This is a deterministic order simulation, not rendered caravans, individual merchant NPCs or server-authoritative transport; full browser/device and repository acceptance, merge and public deployment remain unverified. No manual CI trigger.

### V2.15 — Shipment cart and merchant proxies

World Preview projects each active shipment's departure and arrival phases onto the local central road, stopping short of the closed portal. The inter-map route is still abstract. Five shared instanced batches represent cart beds, wheels, colored cargo, merchant bodies and heads, capped at eight visible orders per village. Walking mode updates transforms at 10 Hz; overview refreshes on map load and restoration. Staged map replacement disposes the old cargo lease and failed staging releases the new world. The economy stays authoritative and visual projections cannot create or settle orders. Isolated checks passed (20709 assertions, 6305 sampled visible poses over 30 villages, peak 4 visible carts in the sample); a mock Three.js resource lifecycle disposed 14 resources exactly once. Actual WebGL visuals, collisions, unique merchant identities, inter-map travel and full browser/device tests are not verified. No merge, public deployment or manual CI trigger.

### V2.16 — Route merchant identities and local trade knowledge

The 29 planned village roads and four cargo categories define 116 stable local merchant profiles, with route and commodity relationships and a bounded per-profile delivery, units and value ledger. The v4 economy schema persists and validates these counters; v1–v3 migrations retain the aggregate trade history but start new per-merchant counters. Merchant cart proxies resolve their profile via the same route/good identity. Nearby players can read greeting, route, active cargo and history dialogue; proximity is checked against the visible merchant proxy and dialogue closes when it leaves range. Walking refreshes economy orders every simulated frame second rather than every 15 seconds. No player trade or global NPC identity allocation is introduced. Isolated source checks passed (707 assertions, 116 profiles, 25 with deliveries in 2,400 hours); syntax checks passed with imports stripped. Actual WebGL/UI interaction and full suite unverified; no merge, deployment or manual CI trigger.

### V2.17 — Local player wallet and merchant trade

World Preview merchants broker sales from the current village warehouse, not from cargo in transit. The player starts with up to 100 coins transferred from village treasuries, has a 40-unit-per-good inventory cap, and can buy/sell one item through the proximity-gated UI. Model transactions validate quantity, price, shipment departure, stock, treasury, wallet and reserved capacity. Economy schema v5 includes the player wallet and inventory in conservation checks. Older saves fund the wallet from available treasury balances rather than minting money. Transactions persist through the existing redundant economy save; failed writes roll back in-memory trade and mark the prior state for repair. Multi-key storage is not atomic and simultaneous tabs are not coordinated. This is separate from Entry Mission inventory, not server trading. Isolated checks passed (516 assertions including simulated storage failures); syntax compiled with imports stripped. Actual UI/WebGL/mobile and full suite unverified; no merge, deployment or manual CI trigger.

### V2.18 — Cross-map read-only adventure profile

Entry inventory and World Preview expose one cross-map profile presentation for mission checkpoint, warrior equipment and skills, quickbar data (available in the profile object), and the separate economy wallets/inventories. Entry uses live state when enabled, with saved data as reference otherwise. Village wallet reads in Entry validate the full village economy; Entry wallet reads in World Preview validate only a bounded projection, not the full Entry world save. Existing redundant saves are read without mutation, copying assets or combining spendable balances. No new profile storage key, currency transfer, shared mutable inventory or portal transition is introduced. Isolated checks (11 assertions) and changed runtime syntax passed; actual browser/mobile and full suite remain unverified. No merge, public deployment or manual CI trigger.

### V2.19 — Isolated cross-region transfer protocol

A review-only transfer journal holds two regional accounts, conserved asset totals and the most recent 32 receipts in one canonical storage record. Requests use monotonic sequence IDs, reject stale/conflicting requests, insufficient funds and inventory limits, and verify storage readback even when the write throws. Old receipts cannot be replayed after eviction. Invalid records are not overwritten by initialization. The protocol is deliberately not connected to Entry or World Preview balances, because existing regional writers enforce separate monetary invariants. The single-key design avoids partial updates inside the review record, but does not coordinate concurrent tabs or provide cryptographic integrity or server durability; an uncertain readback must be reconciled before retry. Isolated synthetic storage and ledger checks passed (215 assertions), syntax compiled with imports stripped. No live transfer, browser/mobile/full-suite acceptance, merge, deployment or manual CI trigger.

### V2.20 — Native economy clearing adapter

The cross-region review stages real Entry economy v3 and village economy v5 snapshots, using native restore validators before committing both into one canonical review record. Treasury/warehouse clearing matches player debits/credits with opposite movements in the first sorted Entry district and village-01 reserves, respecting funds, stock, inventory and pending cargo capacity. This is settlement, not physical cargo movement. Replay receipts and readback verification protect single-writer review operations. The caller supplies the Entry actor roster; this adapter is not the live gameplay authority, does not automatically import independent saves, and cannot safely coexist with their writers. Concurrent tabs and browser durability remain unresolved. Isolated native-model checks passed (172 assertions); syntax compiled with imports stripped. No full repository/browser/mobile acceptance, merge, deployment or manual CI trigger.

### V2.21 — Exclusive village economy writer

World Preview acquires an origin-scoped exclusive Web Lock before loading the village economy. A second tab or unsupported/denied lock runs a frozen read-only economy snapshot and cannot advance the clock, save economic state or trade. UI disables buying and selling and shows the lock status. The lock releases on pagehide or boot failure; a restored back-forward cache page reloads to reacquire and read fresh state. Reopening the read-only page is required for takeover. The standalone model API retains its default writable mode for existing tests, while World Preview explicitly supplies the lock guard. This does not lock Entry saves, village resident records, older clients, direct localStorage access or the regional clearing review. Isolated lock and session tests (12 assertions) and syntax passed; actual browser Web Locks/BFCache, mobile and full-suite acceptance remain unverified. No live inter-region transfer, merge, public deployment or manual CI trigger.

### V2.22 — Shared adventure save writer and navigation handoff

Entry and World Preview now contend for the existing origin-scoped Web Lock. Entry checkpoint, character, quickbar and NPC-world writes are guarded; village resident saves use the same ownership check as the economy. Landing restart obtains a short-lived lock before deleting a checkpoint. Entry map review opens World Preview in the same tab; pagehide attempts to flush before releasing ownership, and BFCache restoration reloads. Non-owning Entry sessions are explicitly unsaved practice; village navigation is allowed without persistence, while trade stays disabled. Unsupported browsers cannot persist these gameplay changes. This is cooperative locking, not a server transaction or a guarantee that a failed/unflushed write survives navigation; older clients and direct storage edits remain outside the guard. Isolated mock-lock tests (11 assertions) and syntax checks passed; actual browser handoff, full suite and mobile acceptance unverified. No live cross-region transfer, merge, public deployment or manual CI trigger.

### V2.23 — Canonical regional world storage

Entry NPC-world/economy and village economy now use one versioned storage envelope. The first guarded write copies the four legacy primary/backup records without deleting them; subsequent writes update one region's primary and backup together in a single setItem, preserving the other region. Native validators still determine whether a regional payload is valid. The wrapper verifies exact readback, rejects writes without ownership, and never falls back to stale legacy records after the canonical key exists. Profile readers use the same adapter. Other save keys remain independent. Isolated migration, actual village session and simulated write-failure checks passed (14 assertions); changed module syntax passed. Outer envelope corruption disables both regional reads (inner backup only handles payload corruption); legacy retention increases quota usage, and older clients do not honor the envelope. No live asset transfer, browser/mobile/full-suite acceptance, merge, deployment or manual CI trigger.

### V2.24 — Guarded canonical regional clearing

Eligible Entry inventory sessions (character, NPC economy, quests and persistence enabled, existing valid village economy save, exclusive writer lock) can submit confirmed coin/food/wood/medicine transfers. The native Entry world and village economy are validated, cleared through local reserves, and both primary/backup pairs plus a receipt are written in one canonical envelope revision. A stale expected revision rejects replay; an unconfirmed envelope write blocks subsequent canonical writes until reload. Entry applies the committed economy to its live model. The UI is Entry-only; World Preview must reopen to read new balances. This is local treasury/warehouse settlement, not physical inter-region transport or a unified wallet. Isolated native model and failure tests passed (12 assertions), syntax compiled with imports stripped. Actual browser UI, full 200-NPC scene, mobile and full repo suite unverified. No merge, public deployment or manual CI trigger.

### V2.25 — Village-side clearing and bounded receipts

Entry saves include a bounded roster captured before NPC movement, so the village-side clearing path can reconstruct the original graph and native economy validators without guessing the active scene layout. The World Preview profile exposes confirmed bidirectional transfers and applies the committed village snapshot immediately. Existing Entry saves without the roster require reopening and saving the eligible Entry session first. Both profiles show the last 32 transfer receipts, retained across ordinary saves. Isolated native-model checks passed (57 assertions, four assets round-tripped and 48 transfers); source syntax passed with imports stripped. The roster is local save data, not authenticated server identity. Actual 200-NPC scene, UI, browser/mobile and full-suite acceptance remain unverified. No merge, deployment or manual CI trigger.

### V2.26 — Local preview portals and position saves

All 59 village/cave preview connections support explicit nearby travel (F or touch button) in both directions. Global planned topology and White Gate remain unchanged; preview thresholds are interaction markers and retain collision planes. Arrival is five meters inward from the reciprocal gate. The guarded writer saves the destination before retiring the previous scene, saves walking position periodically and at lifecycle events, and validates map/seed/layout and walkability on reload. Map dropdown remains a review shortcut; read-only sessions can travel without persistence. Isolated checks passed (595 assertions, 118 directed links); syntax passed with imports stripped. Actual browser/UI, mobile, combat, Entry gate and full suite remain unverified; no merge, deployment or manual CI trigger.

### V2.27 — White Gate preview handoff

Completing Entry enables a travel action that requires the exclusive writer and verified completed checkpoint. World Preview checks the saved checkpoint again, opens the local White Gate interaction and stages a walkable arrival at village-01. The reciprocal gate flushes village records and position before returning to Entry's completed checkpoint. The global registry remains planned, and direct review links still allow layout inspection independently of mission completion. Local saves are not authenticated progression. Isolated checks (12 assertions) and syntax passed; actual browser navigation, WebGL, mobile, full suite and public deployment remain unverified. No merge or manual CI trigger.

### V2.28 — Cave encounter gameplay review

Four stationary encounter proxies per generated cave (three 50 HP enemies and one 100 HP elite), proximity strikes, telegraphed enemy hits, timed dodge immunity, death/retry and collectible trophy markers. Defeat and collection IDs persist per cave under the existing writer guard, with readback and fail-closed behavior. Non-owning sessions are practice only. Trophies are cave-local completion counters, not Entry equipment or spendable rewards. HP and partial enemy damage reset on reopening; no moving monster AI, directional attack, animations or final models. Isolated native logic passed (696 assertions, 120 defeated and collected); syntax compiled with imports stripped. Actual browser/WebGL/mobile and full suite unverified. No merge, deployment or manual CI trigger.

### V2.29 — Cave enemy movement and bounded pursuit

Cave enemies patrol local waypoints, detect line-of-sight targets, chase within a home leash, telegraph attacks, recover and return. Movement uses collision-checked segments and bounded A* fallback (repath cooldown, max 2500 expanded nodes). Strikes and enemy hits require a clear walkable segment. Render proxies follow enemy positions and trophies drop at the defeat position during the current session; persisted defeat/collection IDs restore at home on reload. Isolated simulations passed (17730 assertions, 120 enemies across 30 caves), including pursuit, walkability, return, and trophy persistence. No full browser, mobile or GPU acceptance; visuals remain proxies, no crowd avoidance or animation rigs. No merge, deployment or manual CI trigger.

### V2.30 — Derived cave career and character inventory

Saved defeat IDs award 5 XP for regular enemies and 15 for elite enemies, capped at 900 XP over all 30 caves. Collected IDs appear as non-spendable cave trophies in the character materials view. Both profiles show career totals; World Preview updates after combat actions and Entry reads the saved career at session start. No second XP or trophy ledger is written, and practice-only progress cannot grant persistent rewards. Existing skill point budget remains hunt-only to preserve older character save validation; cave XP contributes to level and attack but not skill points. Invalid cave saves are excluded and counted. Isolated checks passed (578 assertions, 120 kills and trophies); syntax passed with imports stripped. No shared consumable rewards, crafting with trophies, actual browser/mobile/full-suite acceptance, merge, deployment or manual CI trigger.
