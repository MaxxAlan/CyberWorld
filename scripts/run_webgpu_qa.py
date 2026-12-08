"""Run the actual WebGPU shader/probe suite in Chromium over loopback."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("webgpu-qa.json"))
    parser.add_argument("--hardware", action="store_true", help="Require a reported non-fallback, non-software WebGPU adapter")
    parser.add_argument("--chromium", help="Optional installed Chromium executable")
    args = parser.parse_args()
    report = {"status": "blocked", "requested_backend": "default" if args.hardware else "swiftshader"}
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(ROOT)))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        from playwright.sync_api import sync_playwright
        flags = ["--enable-unsafe-webgpu"]
        if not args.hardware:
            flags += ["--use-angle=swiftshader", "--use-webgpu-adapter=swiftshader",
                      "--enable-dawn-features=allow_unsafe_apis"]
        with sync_playwright() as p:
            launch = {"headless": True, "args": flags}
            if args.chromium:
                launch["executable_path"] = args.chromium
            else:
                launch["channel"] = "chromium"
            browser = p.chromium.launch(**launch)
            try:
                page = browser.new_page()
                page.on("console", lambda msg: print(msg.text, flush=True) if msg.text.startswith("CWQA ") else None)
                page.goto(f"http://127.0.0.1:{server.server_port}/scripts/", wait_until="domcontentloaded")
                result = page.evaluate("""async (requireHardware) => {
                    const physics = await import('/assets/physics-webgpu.mjs');
                    const suite = await import('/scripts/webgpu_qa.mjs');
                    return suite.runWebGPUQA(physics, {requireHardware, notify: event => console.log('CWQA '+JSON.stringify(event))});
                }""", args.hardware)
                report.update(result)
                report["browser"] = browser.version
            finally:
                browser.close()
    except Exception as exc:
        report.update(status="blocked", reason=str(exc))
    finally:
        server.shutdown()
        server.server_close()
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(report, indent=2, ensure_ascii=False)+"\n", encoding="utf-8")
        print(f"WebGPU QA: {report['status']} ({args.output})", flush=True)
    return 0 if report["status"] == "verified" else 1


if __name__ == "__main__":
    raise SystemExit(main())
