"""Exercise the packaged Entry Mission in Chromium, not isolated solvers."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading
from zipfile import ZipFile

FLAGS = ["--enable-unsafe-webgpu", "--use-angle=swiftshader",
         "--use-webgpu-adapter=swiftshader", "--enable-dawn-features=allow_unsafe_apis"]
QUERY = "?qa=1&gpuCape=1&gpuRagdoll=1&gpuFragments=1&gpuSoftBody=1&gpuWater=1&adaptivePhysics=1&motionReview=1"
SAVE = "cyberworld.entry.save.v1"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", type=Path)
    parser.add_argument("--output", type=Path, default=Path("gameplay-qa"))
    args = parser.parse_args()
    out = args.output.resolve()
    out.mkdir(parents=True, exist_ok=True)
    report = {"status": "blocked", "scope": "offline packaged gameplay, software WebGL/WebGPU; not hardware FPS", "cases": []}
    server = None
    try:
        from tempfile import TemporaryDirectory
        from playwright.sync_api import sync_playwright
        with TemporaryDirectory() as folder:
            # Only consume the trusted, locally built review package.
            with ZipFile(args.package) as archive:
                archive.extractall(folder)
            root = Path(folder)
            report["build"] = json.loads((root / "BUILD.json").read_text(encoding="utf-8"))["source_commit"]
            server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=folder))
            threading.Thread(target=server.serve_forever, daemon=True).start()
            url = f"http://127.0.0.1:{server.server_port}/play.html{QUERY}"
            with sync_playwright() as p:
                browser = p.chromium.launch(channel="chromium", headless=True, args=FLAGS)
                report["browser"] = browser.version
                try:
                    for name, mobile, checkpoint in [("desktop-entry", False, None), ("mobile-water", True, 5),
                                                       ("desktop-training", False, 3), ("desktop-boss", False, 4),
                                                       ("destruction-fixture", False, 3), ("desktop-destruction", False, 3),
                                                       ("combat-integrated", False, 3)]:
                        case = {"name": name, "pass": False, "checks": {}, "errors": [], "warnings": [], "requests_failed": []}
                        report["cases"].append(case)
                        context = browser.new_context(viewport={"width": 420 if mobile else 960, "height": 820 if mobile else 640},
                                                      is_mobile=mobile, has_touch=mobile, device_scale_factor=1,
                                                      reduced_motion="no-preference")
                        # Prevent external requests: test the exact packaged dependency bytes.
                        context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(f"http://127.0.0.1:{server.server_port}/") else route.abort())
                        if checkpoint is not None:
                            save = {"v": 1, "step": checkpoint, "offer": None, "reward": None, "open": False, "complete": False}
                            context.add_init_script(f"localStorage.setItem({json.dumps(SAVE)}, {json.dumps(json.dumps(save))});")
                        page = context.new_page()
                        page.on("pageerror", lambda error: case["errors"].append(str(error)))
                        page.on("console", lambda msg: case["warnings"].append(msg.text[:1500]) if msg.type in ("warning", "error") else None)
                        page.on("requestfailed", lambda req: case["requests_failed"].append({"url": req.url, "failure": req.failure}))
                        def check(key, value):
                            case["checks"][key] = bool(value)
                            if not value:
                                raise AssertionError(key)
                        def state():
                            return page.evaluate("window.__cwQA || null")
                        def held(key, condition):
                            page.locator("#mapStage").focus()
                            page.keyboard.down(key)
                            try:
                                page.wait_for_function(condition, timeout=30000)
                            finally:
                                page.keyboard.up(key)
                        try:
                            case_url = url if name != "desktop-destruction" else url.replace("gpuFragments=1", "gpuFragments=0&voronoiPhysics=1")
                            if name == "desktop-destruction":
                                case_url += "&strikeSampling=1"
                            if name == "desktop-boss":
                                case_url += "&hitStopReview=1&combatFX=1"
                            elif name == "desktop-training":
                                case_url += "&fullBodyCombat=1&combatReview=1"
                            elif name == "combat-integrated":
                                case_url += "&combatProfile=1&strikeSampling=1&warriorMaterials=1&headReview=1&highDetailHead=1&faceLookdev=1&facialRig=1&hairGroom=1&hairCollision=1&bodyReview=1&armorReview=1&anatomyDetail=1&jointCorrection=1&armorResponse=1&armorTrunk=1&armorPairs=1&armorBVH=1&armorTemporal=1&armorAdaptive=1&armorCCD=1&armorImpulse=1&armorAngular=1&armorSocket=1&armorLOD=1&armorGPU=1&armorGPUContacts=1&armorGPUSolver=1&armorGPUApply=1&crowdReview=1&gpuCrowd=1&crowdNavigation=1&crowdPathfinding=1&crowdKnowledge=1&crowdDecisions=1&crowdDialogue=1&crowdQuests=1&crowdPersist=1"
                            page.goto(case_url, wait_until="domcontentloaded", timeout=60000)
                            page.wait_for_function("window.__cwQA && document.querySelector('#cwBoot').hidden", timeout=90000)
                            start = state()
                            case["initial"] = start
                            check("rendered_mission", page.locator("#mapStage canvas").count() > 0 and page.locator("#cwHud").is_visible())
                            check("skinned_avatar", start["avatar"] and start["mounts"] > 0)
                            check("all_physics_modules_registered", all(start.get(k) is not None for k in ["cloth", "ragdoll", "destruction", "softBody", "water"]))
                            check("adaptive_mode", start["adaptivePhysics"])
                            page.wait_for_function("window.__cwQA.cloth.steps > 0", timeout=30000)
                            if name == "desktop-entry":
                                z = start["z"]
                                held("w", f"window.__cwQA.z > {z + 0.5}")
                                check("forward_W", state()["z"] > z)
                                x = state()["x"]
                                held("d", f"window.__cwQA.x < {x - 0.35}")
                                check("screen_right_D", state()["x"] < x)
                                page.keyboard.press("r")
                                page.wait_for_function("window.__cwQA.step === 0 && Math.abs(window.__cwQA.z-16) < 0.15", timeout=30000)
                                check("checkpoint_R", True)
                                # Losing focus releases motion; OS auto-repeat must not re-arm it.
                                page.locator("#mapStage").focus()
                                z = state()["z"]
                                page.keyboard.down("w")
                                try:
                                    page.wait_for_function(f"window.__cwQA.z > {z + 0.2}", timeout=30000)
                                    page.evaluate("window.dispatchEvent(new Event('blur'))")
                                    page.wait_for_function("window.__cwQA.locomotion.speed < 0.001", timeout=30000)
                                    stopped = state()["z"]
                                    page.keyboard.down("w")  # Playwright marks a repeated down as repeat=true.
                                    page.wait_for_timeout(500)
                                    check("blur_repeat_does_not_restart_motion", abs(state()["z"] - stopped) < 0.05)
                                finally:
                                    page.keyboard.up("w")
                                held("w", f"window.__cwQA.z > {stopped + 0.2}")
                                check("fresh_key_restarts_motion", state()["z"] > stopped + 0.2)
                                # Use real browser mouse input, not direct camera-state injection.
                                canvas = page.locator("#mapStage canvas").bounding_box()
                                px, py = canvas["x"] + canvas["width"] * .5, canvas["y"] + canvas["height"] * .58
                                page.mouse.move(px, py)
                                page.mouse.wheel(0, -240)
                                page.wait_for_function("window.__cwQA.cameraZoom < 3.9", timeout=15000)
                                check("camera_wheel_zoom", state()["cameraZoom"] < 3.9)
                                page.mouse.move(px, py)
                                page.mouse.down()
                                try:
                                    page.mouse.move(px + 50, py + 35, steps=4)
                                finally:
                                    page.mouse.up()
                                page.wait_for_function("window.__cwQA.cameraYaw < -.1 && window.__cwQA.cameraZoom > 3.5", timeout=15000)
                                check("camera_drag", True)
                                page.keyboard.press("r")
                                page.wait_for_function("window.__cwQA.cameraYaw === 0 && window.__cwQA.cameraZoom === 4.1", timeout=15000)
                                check("camera_recovery_home", True)
                            elif name == "mobile-water":
                                check("checkpoint_resume", start["step"] == 5 and start["weapon"])
                                # Real touch input through Chromium, not an injected mission-state change.
                                pad = page.locator('[data-cw-dir="left"]')
                                pad.scroll_into_view_if_needed()
                                rect = pad.bounding_box()
                                check("touch_pad_visible", rect is not None and pad.is_visible())
                                cdp = context.new_cdp_session(page)
                                cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": rect["x"]+rect["width"]/2, "y": rect["y"]+rect["height"]/2}]})
                                try:
                                    page.wait_for_function("window.__cwQA.x > 5.7", timeout=40000)
                                finally:
                                    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
                                check("touch_left_movement", state()["x"] > 5.7)
                                # At the pond's reachable western edge, move south to generate ripples.
                                held("s", "window.__cwQA.z < 111.8")
                                page.wait_for_function("window.__cwQA.water.awake && window.__cwQA.water.steps > 0 && window.__cwQA.water.maxWave > 0", timeout=40000)
                                check("water_footstep_response", True)
                            elif name == "desktop-training":
                                check("training_checkpoint", start["step"] == 3 and start["weapon"])
                                page.locator("#mapStage").focus()
                                page.keyboard.press("j")
                                page.wait_for_function("window.__cwQA.attack === 0 && window.__cwQA.fullBodyCombat?.frames > 0", timeout=30000)
                                body = state()["fullBodyCombat"]
                                check("combat_weight_transfer_applied", body["frames"] > 0 and not body["active"])
                                check("combat_ik_residual_bounded", 0 <= body["maxResidual"] < .05)
                                case["full_body_evidence"] = body
                                page.keyboard.press("e")
                                page.keyboard.press("j")
                                page.keyboard.press("Space")
                                page.wait_for_function("window.__cwQA.step === 4", timeout=30000)
                                check("strike_and_dodge_complete_training", True)
                                saved = page.evaluate(f"JSON.parse(localStorage.getItem({json.dumps(SAVE)}))")
                                check("training_progress_persisted", saved["step"] == 4)
                            elif name == "desktop-boss":
                                check("boss_checkpoint", start["step"] == 4 and start["weapon"])
                                page.locator("#mapStage").focus()
                                page.keyboard.press("e")
                                page.wait_for_function("window.__cwQA.phase === 'warn'", timeout=60000)
                                page.keyboard.press("Space")
                                page.wait_for_function("window.__cwQA.phase === 'open'", timeout=60000)
                                check("dodge_prevents_damage", page.locator("#cwHP").evaluate("(el) => el.value") == 100)
                                page.keyboard.press("j")
                                page.wait_for_function("document.querySelector('#cwBoss').value === 75", timeout=30000)
                                check("strike_damages_exposed_boss", True)
                                page.wait_for_function("window.__cwQA.hitStop.count > 0 && window.__cwQA.hitStop.slowed > 0", timeout=30000)
                                check("boss_hit_stop_consumes_time", state()["hitStop"]["enabled"])
                                case["hit_stop_evidence"] = state()["hitStop"]
                                check("boss_camera_impulse", state()["impactCamera"]["events"] > 0)
                                # Deliberately take damage in a new encounter, without state injection.
                                recovery_count = state()["recoveries"]
                                page.keyboard.press("r")
                                page.wait_for_function("n => window.__cwQA.recoveries > n && !window.__cwQA.phase && !window.__cwQA.ragdoll.active && Math.abs(window.__cwQA.z - 79) < .1", arg=recovery_count, timeout=30000)
                                page.locator("#mapStage").focus()
                                page.keyboard.press("e")
                                page.wait_for_function("window.__cwQA.phase === 'warn'", timeout=60000)
                                check("lethal_encounter_restarted", True)
                                page.wait_for_function("window.__cwQA.ragdoll.active && window.__cwQA.ragdoll.steps > 0", timeout=120000)
                                check("lethal_hit_activates_ragdoll", True)
                                case["ragdoll_evidence"] = state()["ragdoll"]
                                page.screenshot(path=str(out / "desktop-boss-ragdoll.png"), timeout=30000)
                                page.keyboard.press("r")
                                page.wait_for_function("!window.__cwQA.ragdoll.active && document.querySelector('#cwHP').value === 100", timeout=30000)
                                check("recover_clears_ragdoll_and_restores_hp", True)
                                check("recovery_clears_hit_stop", state()["hitStop"]["remaining"] == 0)
                            elif name == "destruction-fixture":
                                # Controlled blade poses with real packaged modules and Three meshes.
                                # This is integration coverage, not a player-driven sword animation.
                                evidence = page.evaluate("""async () => {
                                    const T = await import('three');
                                    const {createWeaponContact} = await import('./assets/feedback.mjs');
                                    const {createDestruction} = await import('./assets/destruction.mjs');
                                    const {createSoftBodyReview} = await import('./assets/softbody.mjs');
                                    const scene = new T.Scene();
                                    const material = new T.MeshStandardMaterial();
                                    const geometry = new T.SphereGeometry(.32, 18, 12);
                                    geometry.scale(1, 1.4, .85);
                                    const straw = new T.Mesh(geometry, material);
                                    straw.name = 'Practice target | straw effigy';
                                    straw.position.set(0, 1.38, 0);
                                    const binding = new T.Mesh(new T.BoxGeometry(.45, .12, .45), material);
                                    binding.name = 'Practice target | binding';
                                    binding.position.set(0, 1.25, 0);
                                    scene.add(straw, binding);
                                    const entries = [straw, binding].map((o, i) => {
                                        const b = new T.Box3().setFromObject(o);
                                        return {o, id: ['straw','binding'][i], min: b.min.toArray(), max: b.max.toArray()};
                                    });
                                    const destruction = createDestruction(T, scene, entries, true, true,
                                        true, true, true, true, true, true, true, false, false);
                                    const soft = createSoftBodyReview(T, entries, id => destruction.alive(id));
                                    const contact = createWeaponContact(entries, id => destruction.alive(id),
                                        id => destruction.groupKey(id));
                                    const blade = {base: [-.7,1.3,0], tip: [.7,1.3,0]};
                                    const floor = () => 0;
                                    try {
                                        const first = contact.step(blade, .28, floor);
                                        destruction.hit(first); soft.hit(first);
                                        soft.step(1/60);
                                        const afterFirst = destruction.stats();
                                        const elastic = soft.stats();
                                        const repeated = contact.step(blade, .14, floor);
                                        destruction.hit(repeated);
                                        const afterRepeat = destruction.stats();
                                        contact.step(blade, 0, floor);
                                        const second = contact.step(blade, .28, floor);
                                        const broken = destruction.hit(second);
                                        soft.hit(second); soft.step(1/60);
                                        const afterBreak = destruction.stats();
                                        const hidden = !straw.visible && !binding.visible;
                                        contact.step(blade, 0, floor);
                                        const afterDeadHit = contact.step(blade, .28, floor);
                                        let ground = 0, contacts = 0, peakActive = 0;
                                        // Simulate beyond the 1.25 s lifetime, not exactly at its floating-point boundary.
                                        for (let i=0; i<180; i++) {
                                            destruction.step(1/120, floor, [0,0,0]);
                                            const f = destruction.stats().fracture;
                                            ground += f.collision.ground || 0;
                                            contacts += f.collision.contacts || 0;
                                            peakActive = Math.max(peakActive, f.active);
                                        }
                                        const expired = destruction.stats().fracture.active === 0;
                                        destruction.reset(); soft.reset(); contact.reset();
                                        const reset = destruction.stats();
                                        return {firstHits:first.length, afterFirst, elastic,
                                            repeatedHits:repeated.length, afterRepeat, broken:broken.length,
                                            afterBreak, hidden, afterDeadHit:afterDeadHit.length, ground,
                                            contacts, peakActive, expired, reset, visible:straw.visible && binding.visible};
                                    } finally {
                                        soft.dispose(); destruction.dispose();
                                        geometry.dispose(); binding.geometry.dispose(); material.dispose();
                                    }
                                }""")
                                case["destruction_evidence"] = evidence
                                check("one_group_hit_per_swing", evidence["firstHits"] == 1 and evidence["afterFirst"]["health"]["straw"] == 1)
                                check("elastic_surface_deforms", evidence["elastic"]["active"] > 0 and evidence["elastic"]["maxDisplacement"] > 0)
                                check("repeat_contact_no_extra_damage", evidence["repeatedHits"] == 0 and evidence["afterRepeat"]["health"]["straw"] == 1)
                                check("second_swing_breaks_straw_group", evidence["broken"] == 1 and evidence["afterBreak"]["destroyed"] == 1 and evidence["hidden"])
                                check("destroyed_group_ignores_blade", evidence["afterDeadHit"] == 0)
                                check("fracture_emits_bounded_fragments", 0 < evidence["peakActive"] <= evidence["afterBreak"]["fracture"]["capacity"])
                                check("fragments_interact_with_ground", evidence["ground"] > 0)
                                check("fragments_expire", evidence["expired"])
                                check("reset_restores_target", evidence["visible"] and evidence["reset"]["health"]["straw"] == 2 and evidence["reset"]["fracture"]["active"] == 0)
                            elif name == "desktop-destruction":
                                check("armed_checkpoint", start["step"] == 3 and start["weapon"])
                                calibration = start["weaponCalibration"]
                                check("authored_blade_calibrated", calibration["source"] == "authored-edge" and calibration["vertices"] > 2 and .2 < calibration["span"] < 1.2)
                                case["weapon_calibration"] = calibration
                                targets = [t for t in start["destructionTargets"]
                                           if t["name"] == "Practice target | straw effigy"]
                                target = min(targets, key=lambda t: abs(t["position"][0]) + abs(t["position"][2] - 37))
                                target_id = target["id"]
                                tx, _, tz = target["position"]
                                case["target"] = target
                                def health(snapshot):
                                    return snapshot["destruction"]["health"][target_id]
                                def settle():
                                    page.wait_for_function(
                                        "Math.hypot(window.__cwQA.locomotion.velocity.x, window.__cwQA.locomotion.velocity.z) < .04",
                                        timeout=30000)
                                def move_axis(axis, goal):
                                    pos = state()[axis]
                                    if abs(pos - goal) <= .25:
                                        return
                                    positive = goal > pos
                                    key = ("a" if positive else "d") if axis == "x" else ("w" if positive else "s")
                                    held(key, f"window.__cwQA.{axis} {'>=' if positive else '<='} {goal}")
                                    settle()
                                def swing():
                                    before = state()
                                    page.locator("#mapStage").focus()
                                    page.keyboard.press("j")
                                    page.wait_for_function(f"window.__cwQA.attackStarts > {before['attackStarts']}", timeout=30000)
                                    page.wait_for_function("window.__cwQA.attack === 0", timeout=30000)
                                    after = state()
                                    case.setdefault("swings", []).append({
                                        "x": before["x"], "z": before["z"], "facing": before["facing"], "ground": before["ground"],
                                        "blade": after["blade"], "hp_before": health(before),
                                        "hp_after": health(after), "weapon_contacts": after["weaponContact"]["total"],
                                        "last": after["weaponContact"]["last"],
                                        "contacts": after["weaponContact"]["recent"],
                                        "blade_samples": after["bladeSamples"]})
                                    sampling = after["strikeSampling"]
                                    case["swings"][-1]["sampling"] = sampling
                                    check("active_strike_sampled", sampling["frames"] > 0 and sampling["samples"] >= sampling["frames"])
                                    check("bounded_strike_sampling", 1 <= sampling["maxPerFrame"] <= 6)
                                    check("one_damage_per_swing", 0 <= health(before) - health(after) <= 1)
                                    return after
                                initial_hp = health(start)
                                check("authored_straw_durability", initial_hp == 2)
                                move_axis("z", tz + 2.8)
                                check("practice_platform_ground", state()["ground"] >= .27 and state()["ground"] >= state()["baseTerrain"])
                                # Approach from either side of the target; keep actual
                                # input and damage checks, never inject a successful hit.
                                for side in (1, -1):
                                    if health(state()) == 0:
                                        break
                                    for offset in (0, -.65, .65):
                                        if health(state()) == 0:
                                            break
                                        move_axis("z", tz + side * 2.8)
                                        move_axis("x", tx + offset)
                                        for distance in (1.2, .65, .15):
                                            move_axis("z", tz + side * distance)
                                            after = swing()
                                            if health(after) < initial_hp and health(after) > 0:
                                                after = swing()
                                            if health(after) == 0:
                                                break
                                print(json.dumps({"live_destruction_swings": case.get("swings", []),
                                                  "target": target}, ensure_ascii=False), flush=True)
                                broken = state()
                                case["live_destruction_evidence"] = broken["destruction"]
                                check("actual_animated_weapon_contact", broken["weaponContact"]["total"] > start["weaponContact"]["total"])
                                check("actual_target_destroyed", health(broken) == 0 and broken["destruction"]["destroyed"] > 0)
                                check("live_fragments_emitted", broken["destruction"]["fracture"]["emitted"] > 0)
                                page.screenshot(path=str(out / "desktop-destruction-hit.png"), timeout=30000)
                                page.keyboard.press("r")
                                page.wait_for_function(
                                    "id => window.__cwQA.destruction.health[id] === 2 && window.__cwQA.destruction.fracture.active === 0",
                                    arg=target_id, timeout=30000)
                                check("live_checkpoint_restores_target", True)
                            elif name == "combat-integrated":
                                check("profile_enabled", start["combatProfile"])
                                material = start["materialReview"]
                                check("warrior_microdetail_loaded", material["enabled"] and material["meshes"] > 0 and material["uvGenerated"] > 0 and material["textureCount"] == 3)
                                head = start["headMesh"]
                                check("refined_head_loaded", head is not None and head["highDetail"] and head["vertices"] == 8322 and head["triangles"] == 16640)
                                check("face_materials_loaded", head["lookdev"] and head["textureCount"] == 2 and head["corneas"] == 2)
                                check("facial_morph_targets_loaded", head["facialRig"] and head["morphTargets"] == 4)
                                check("layered_hair_groom_loaded", head["hairGroom"] and head["hairCards"] == 39 and head["hairVertices"] == 3705)
                                check("integrated_modules", all(start.get(k) is not None for k in
                                      ["combo", "fullBodyCombat", "combatReview", "handIK", "footIK", "weaponTrail",
                                       "weaponContact", "destruction", "softBody", "ragdoll"]))
                                check("integrated_feedback", start["hitStop"]["enabled"] and start["impactCamera"]["enabled"])
                                page.locator("#mapStage").focus()
                                page.keyboard.press("j")
                                page.wait_for_function("window.__cwQA.attackStarts > 0", timeout=30000)
                                page.wait_for_function("window.__cwQA.attack === 0", timeout=30000)
                                first = state()
                                crowd = first["crowd"]
                                check("runtime_crowd_pose_batch", crowd is not None and crowd["actors"] == 200 and crowd["proxies"] == 3200 and crowd["frames"] > 1 and crowd["batches"] > 0 and crowd["cpuBatches"] == crowd["batches"] and crowd["maxOffset"] <= .009001 and crowd["gpuVerified"] <= crowd["batches"])
                                nav = crowd["navigation"]
                                check("runtime_crowd_navigation", nav is not None and nav["steps"] > 0 and nav["walking"] + nav["waiting"] + nav["yielding"] == 200 and nav["checks"] < 39800 and nav["maxSpeed"] <= 1.250001)
                                path = crowd["pathfinding"]
                                check("runtime_crowd_pathfinding", path is not None and path["placed"] > 0 and path["placed"] + path["unplaced"] == 200 and path["obstacles"] > 0 and 0 < path["blockedCells"] < path["cells"] and path["planned"] > 0)
                                kg = crowd["knowledge"]
                                check("runtime_npc_knowledge_graph", kg is not None and kg["npcs"] == 200 and kg["nodes"] == 209 and kg["edges"] >= 400 and kg["ticks"] > 0 and 0 <= kg["maxMemory"] <= kg["memoryLimit"] == 12)
                                decision = crowd["decisions"]
                                check("runtime_npc_graph_decisions", decision is not None and decision["ticks"] > 0 and sum(decision["counts"].values()) == 200 and decision["changed"] > 0 and decision["recognized"] <= 200)
                                dialogue = crowd["dialogue"]
                                check("runtime_npc_dialogue_available", dialogue is not None and dialogue["turns"] >= dialogue["sessions"] and page.locator(".cwNpcDialogue").count() == 1)
                                quests = crowd["quests"]
                                check("runtime_npc_quest_engine", quests is not None and quests["reputation"] == quests["claimed"] and quests["issued"] <= 200 and page.locator(".cwNpcQuest").count() == 1)
                                persistence = crowd["persistence"]
                                check("runtime_npc_world_persistence", persistence is not None and persistence["status"] in ["empty", "saved", "restored", "invalid", "unavailable"] and persistence["writes"] >= 0)
                                world_graph = crowd["globalGraph"]
                                check("runtime_global_graph_routing", world_graph is not None and world_graph["capacity"] == 24000000 and world_graph["shards"] == 120000 and world_graph["loadedShards"] == 1 and world_graph["loadedNPCs"] == 200)
                                sampling = first["strikeSampling"]
                                check("integrated_strike_sampling", sampling["frames"] > 0 and sampling["frames"] <= sampling["samples"] <= 6 * sampling["frames"] and 1 <= sampling["maxPerFrame"] <= 6)
                                check("facial_rig_animated", first["headMesh"]["rigFrames"] > 0 and 0 < first["headMesh"]["maxJawOpen"] <= 1)
                                check("hair_groom_animated", first["headMesh"]["hairFrames"] > 0 and 0 < first["headMesh"]["maxHairMotion"] <= 1)
                                check("bone_following_hair_colliders", first["headMesh"]["hairCollision"] and first["headMesh"]["hairColliders"] == 3 and first["headMesh"]["hairCollisionFrames"] > 0)
                                correction = first["jointCorrection"]
                                check("weighted_joint_correction", correction is not None and correction["meshes"] == 2 and correction["targets"] == 6 and correction["affectedVertices"] > 100 and correction["frames"] > 0 and 0 < correction["maxWeight"] <= 1 and correction["maxDisplacement"] <= .012)
                                body = first["bodyReview"]
                                check("refined_body_anatomy", body is not None and body["anatomyDetail"] and body["frames"] > 1 and body["torso"]["valid"] and all(body[k]["valid"] and body[k]["vertices"] == 802 for k in ["armL", "armR", "legL", "legR"]))
                                armor = body["armor"]
                                check("armor_cross_limb_audit", armor["proxyCount"] == 4 and armor["meshCount"] > 0 and armor["sampledVertices"] > 0 and armor["frames"] > 0)
                                trunk_armor = body["armorTrunk"]
                                check("armor_trunk_coverage", trunk_armor is not None and trunk_armor["proxyCount"] == 2 and trunk_armor["meshCount"] > 0 and trunk_armor["sampledVertices"] > 0 and trunk_armor["frames"] > 0)
                                pairs = body["armorPairs"]
                                check("armor_part_pair_coverage", pairs is not None and pairs["frames"] > 0 and pairs["parts"] > 1 and pairs["eligible"] > 0 and pairs["after"] <= pairs["before"] and pairs["afterDepth"] <= pairs["beforeDepth"] + 1e-8)
                                bvh = body["armorBVH"]
                                check("armor_triangle_bvh_coverage", bvh is not None and bvh["frames"] > 0 and bvh["parts"] > 1 and bvh["triangles"] > 0 and bvh["eligible"] > 0 and bvh["complete"] and bvh["visits"] <= 200000 and bvh["after"] <= bvh["before"])
                                temporal = body["armorTemporal"]
                                check("armor_temporal_sample_coverage", temporal is not None and temporal["frames"] > 1 and temporal["intervals"] > 0 and temporal["visits"] <= 50000 and temporal["complete"])
                                check("adaptive_armor_temporal_budget", temporal["adaptive"] and 1 <= temporal["samples"] <= 5 and temporal["travel"] >= 0 and (temporal["firstContact"] is None or 0 < temporal["firstContact"] < 1))
                                ccd = body["armorCCD"]
                                check("swept_armor_interval_coverage", ccd is not None and ccd["intervals"] > 0 and ccd["eligible"] > 0 and 0 < ccd["visits"] <= 20000 and ccd["confirmed"] <= ccd["possible"] and (ccd["first"] is None or 0 <= ccd["first"][0] <= ccd["first"][1] <= 1))
                                impulse = body["armorImpulse"]
                                check("bounded_armor_contact_impulse", impulse is not None and impulse["frames"] > 1 and impulse["trackedParts"] > 1 and impulse["maxVelocityChange"] <= 1.500001 and 0 <= impulse["frictionImpulse"] <= .35 * impulse["normalImpulse"] + 1e-8)
                                angular = body["armorAngular"]
                                check("bounded_armor_angular_response", angular is not None and angular["frames"] > 1 and angular["trackedParts"] > 1 and 0 < angular["minMass"] <= angular["maxMass"] <= 2 and angular["maxOmega"] <= 2.000001 and angular["maxAngle"] <= .100001 and angular["accepted"] <= angular["candidates"])
                                socket = body["armorSocket"]
                                check("bounded_armor_socket_spring", socket is not None and socket["frames"] > 1 and socket["tracked"] > 1 and socket["accepted"] + socket["rejected"] == socket["tracked"] and socket["maxTranslation"] <= .025001 and socket["maxRotation"] <= .100001)
                                lod = body["armorLOD"]
                                check("armor_lod_audit_telemetry", lod is not None and lod["audits"] > 1 and lod["skippedFrames"] > 0 and lod["interval"] in [.2, .4, .6] and 0 <= lod["lastMs"] <= lod["maxMs"] <= lod["totalMs"])
                                gpu_armor = body["armorGPU"]
                                check("armor_gpu_safe_fallback", gpu_armor is not None and gpu_armor["status"] in ["opening", "ready", "cpu-fallback"] and gpu_armor["verified"] + gpu_armor["failed"] <= gpu_armor["submitted"])
                                check("armor_gpu_contact_shadow", gpu_armor["narrowphase"] and gpu_armor["contacts"] <= gpu_armor["pairs"] and (gpu_armor["contactError"] is None or gpu_armor["contactError"] <= 3e-5 or gpu_armor["status"] == "cpu-fallback"))
                                check("armor_gpu_impulse_shadow", gpu_armor["solver"] and gpu_armor["solverVerified"] <= gpu_armor["submitted"] and (gpu_armor["solverError"] is None or gpu_armor["solverError"] <= 2e-4 or gpu_armor["status"] == "cpu-fallback"))
                                check("armor_gpu_application_guard", gpu_armor["apply"] and gpu_armor["consumed"] <= gpu_armor["verified"] and gpu_armor["acceptedParts"] + gpu_armor["rolledBackParts"] <= gpu_armor["appliedParts"] and gpu_armor["cpuParts"] > 0)
                                response = body["armorResponse"]
                                check("bounded_armor_response", response is not None and response["frames"] > 0 and response["maxOffset"] <= .0250001 and response["afterPairs"] <= response["beforePairs"] and response["afterDepth"] <= response["beforeDepth"] + 1e-8)
                                check("integrated_sword_ik_applied", first["fullBodyCombat"]["frames"] > 0)
                                check("integrated_sword_ik_recovered", not first["fullBodyCombat"]["active"])
                                page.keyboard.press("k")
                                page.wait_for_function("window.__cwQA.handIK.weight > .1", timeout=30000)
                                check("integrated_guard_ik", True)
                                page.keyboard.press("Space")
                                page.wait_for_function("window.__cwQA.combo.index === 0 && window.__cwQA.combo.queued === 0", timeout=30000)
                                check("integrated_dodge_clears_combo", True)
                                page.keyboard.press("r")
                                page.wait_for_function("window.__cwQA.attack === 0 && window.__cwQA.hitStop.remaining === 0", timeout=30000)
                                check("integrated_checkpoint_reset", state()["step"] == 3)
                            case["final"] = state()
                            # CPU fallback is functional but not evidence of GPU gameplay.
                            case["gpu_backends"] = {key: case["final"][key].get("backend") for key in ("cloth", "water", "ragdoll")}
                            case["gpu_backends"]["softBody"] = case["final"]["softBody"].get("backends", {})
                            case["gpu_backends"]["fragments"] = (case["final"]["destruction"].get("fracture") or {}).get("gpu")
                            if "ragdoll_evidence" in case:
                                case["gpu_backends"]["ragdoll"] = case["ragdoll_evidence"].get("backend")
                            check("no_unhandled_js_errors", not case["errors"])
                            case["pass"] = True
                        except Exception as exc:
                            case["reason"] = str(exc)
                            case["final"] = state() if not page.is_closed() else None
                        finally:
                            try:
                                page.screenshot(path=str(out / f"{name}.png"), timeout=30000)
                            except Exception as exc:
                                case["screenshot_error"] = str(exc)
                            print(json.dumps({"case": name, "pass": case["pass"], "checks": case["checks"], "reason": case.get("reason"), "gpu_backends": case.get("gpu_backends")}), flush=True)
                            context.close()
                finally:
                    browser.close()
            report["status"] = "verified" if len(report["cases"]) == 7 and all(c["pass"] for c in report["cases"]) else "failed"
            server.shutdown()
            server.server_close()
            server = None
    except Exception as exc:
        report["reason"] = str(exc)
    finally:
        if server is not None:
            server.shutdown()
            server.server_close()
        (out / "report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False)+"\n", encoding="utf-8")
        print(f"Gameplay QA: {report['status']}", flush=True)
    return 0 if report["status"] == "verified" else 1


if __name__ == "__main__":
    raise SystemExit(main())
