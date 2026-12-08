"""Package a traceable offline CyberWorld review ZIP from the Pages allowlist."""
import argparse
import base64
from hashlib import sha256, sha512
from io import BytesIO
import json
from pathlib import Path
import re
import subprocess
import sys
import tarfile
from urllib.request import urlopen
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "_site"
THREE = "0.180.0"
RELEASE = f"https://registry.npmjs.org/three/-/three-{THREE}.tgz"
SHA512 = "o+qycAMZrh+TsE01GqWUxUIKR1AL0S8pq7zDkYOQw8GqfX8b8VoCKYUoHbhiX5j+7hr8XsuHDVU6+gkQJQKg9w=="
VENDOR = (
    "LICENSE", "build/three.module.js", "build/three.core.js",
    "examples/jsm/controls/OrbitControls.js", "examples/jsm/loaders/GLTFLoader.js",
    "examples/jsm/utils/BufferGeometryUtils.js",
)

BAT = """@echo off
setlocal
cd /d "%~dp0"
py -3 -c "import sys; sys.exit(sys.version_info < (3, 8))" >nul 2>&1
if not errorlevel 1 (
    py -3 serve_preview.py
    goto :end
)
python -c "import sys; sys.exit(sys.version_info < (3, 8))" >nul 2>&1
if not errorlevel 1 (
    python serve_preview.py
    goto :end
)
echo Python 3.8+ is required. Install it, then open this file again.
pause
exit /b 1
:end
if errorlevel 1 pause
"""
README = """CYBERWORLD | ENTRY MISSION REVIEW (OFFLINE)
Extract the entire archive. Double-click PLAY-WINDOWS.bat (Python 3.8+).
Leave the terminal open. It starts the game at http://127.0.0.1:8765/.
On macOS/Linux: python3 serve_preview.py
Click Play to enter the nine-beat mission. No login and no payment.
WASD/arrows move, E interacts, J strikes, Space dodges, R returns to the objective.
Progress saves locally at completed milestones and choices. Replay after the ending
starts a fresh run. Keep the same browser/profile and local URL to resume.
On touch: hold the direction buttons and tap the action button.
This is a temporary Warrior mesh from the review branch, not final art.
The public site was not modified by packaging this archive.
Artwork source credit: Quaternius Animated Knight Pack (CC0).
https://quaternius.com/packs/knightcharacter.html
See BUILD.json for the review source and bundled Three.js version.
"""


def three_assets(raw):
    if base64.b64encode(sha512(raw).digest()).decode() != SHA512:
        raise ValueError("Three.js npm release integrity does not match the pinned SHA-512")
    with tarfile.open(fileobj=BytesIO(raw), mode="r:gz") as tar:
        output = {}
        for name in VENDOR:
            member = tar.getmember(f"package/{name}")
            if not member.isfile():
                raise ValueError(f"Expected a regular file: {name}")
            output[f"vendor/three/{name}"] = tar.extractfile(member).read()
        return output


def offline_html(raw):
    text = raw.decode("utf-8")
    text = text.replace(f"https://cdn.jsdelivr.net/npm/three@{THREE}/", "./vendor/three/")
    text = re.sub(r'<link\b[^>]*(?:fonts\.googleapis\.com|fonts\.gstatic\.com)[^>]*>', "", text)
    if re.search(r'https://(?:cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)', text):
        raise ValueError("Offline HTML still references a runtime CDN")
    return text.encode("utf-8")


def package(output, commit, raw):
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("Expected a full 40-character source SHA")
    assets = three_assets(raw)
    subprocess.run([sys.executable, str(ROOT / "scripts/validate_public.py")], check=True, cwd=ROOT)
    files = [p for p in SITE.rglob("*") if p.is_file()]
    if len(files) != 24:
        raise ValueError("Unexpected Pages file count; review the allowlist before packaging")
    for p in files:
        data = p.read_bytes()
        assets[p.relative_to(SITE).as_posix()] = offline_html(data) if p.suffix == ".html" else data
    assets["serve_preview.py"] = (ROOT / "scripts/serve_preview.py").read_bytes()
    assets["PLAY-WINDOWS.bat"] = BAT.replace("\n", "\r\n").encode("ascii")
    assets["README-PLAY.txt"] = README.encode("ascii")
    assets["BUILD.json"] = (json.dumps({
        "source_commit": commit, "variant": "offline-review", "three": THREE,
        "files_sha256": {p: sha256(data).hexdigest() for p, data in sorted(assets.items())},
    }, indent=2) + "\n").encode("utf-8")
    output.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(output, "w", compression=ZIP_DEFLATED, compresslevel=9) as zipf:
        for name, data in sorted(assets.items()):
            info = ZipInfo(name, date_time=(2020, 1, 1, 0, 0, 0))
            zipf.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)
    print(f"Packaged {len(assets)} files: {output}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--commit", required=True)
    parser.add_argument("--three-tgz", type=Path)
    args = parser.parse_args()
    if args.three_tgz:
        raw = args.three_tgz.read_bytes()
    else:
        with urlopen(RELEASE, timeout=45) as response:
            raw = response.read(32 * 1024 * 1024 + 1)
    if len(raw) > 32 * 1024 * 1024:
        parser.error("Unexpected Three.js archive size.")
    package(args.output, args.commit, raw)


if __name__ == "__main__":
    main()
