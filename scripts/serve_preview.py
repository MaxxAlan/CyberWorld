"""Serve the extracted review build on loopback, then open it in a browser."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import webbrowser


class PreviewHandler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".mjs": "text/javascript",
        ".glb": "model/gltf-binary",
        ".webp": "image/webp",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", default=8765, type=int)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    folder = Path(__file__).resolve().parent
    if not (folder / "index.html").is_file():
        parser.error("Extract the complete preview ZIP before launching.")
    handler = partial(PreviewHandler, directory=str(folder))
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    except OSError as e:
        parser.exit(1, f"Cannot open the preview on port {args.port}: {e}. Close the other preview window and retry.\n")
    with server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"CyberWorld review: {url}", flush=True)
        print("Ctrl+C to stop. Do not close this window while playing.", flush=True)
        if not args.no_browser:
            webbrowser.open_new_tab(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
