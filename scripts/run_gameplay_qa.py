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
                                                       ("desktop-training", False, 3), ("desktop-boss", False, 4)]:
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
                            page.goto(url, wait_until="domcontentloaded", timeout=60000)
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
                                # Deliberately take damage in a new encounter, without state injection.
                                page.keyboard.press("r")
                                page.wait_for_function("!window.__cwQA.phase && !window.__cwQA.ragdoll.active", timeout=30000)
                                page.keyboard.press("e")
                                page.wait_for_function("window.__cwQA.ragdoll.active && window.__cwQA.ragdoll.steps > 0", timeout=120000)
                                check("lethal_hit_activates_ragdoll", True)
                                case["ragdoll_evidence"] = state()["ragdoll"]
                                page.screenshot(path=str(out / "desktop-boss-ragdoll.png"), timeout=30000)
                                page.keyboard.press("r")
                                page.wait_for_function("!window.__cwQA.ragdoll.active && document.querySelector('#cwHP').value === 100", timeout=30000)
                                check("recover_clears_ragdoll_and_restores_hp", True)
                            case["final"] = state()
                            # CPU fallback is functional but not evidence of GPU gameplay.
                            case["gpu_backends"] = {key: case["final"][key].get("backend") for key in ("cloth", "water", "ragdoll", "softBody")}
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
            report["status"] = "verified" if len(report["cases"]) == 4 and all(c["pass"] for c in report["cases"]) else "failed"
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
