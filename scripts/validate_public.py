from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
import posixpath
import re
import shutil

ROOT = Path(__file__).resolve().parents[1]
HTML = ROOT / "play.html"
OUTPUT = ROOT / "_site"
source = HTML.read_text(encoding="utf-8")

class IdCollector(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = []

    def handle_starttag(self, tag, attrs):
        value = dict(attrs).get("id")
        if value:
            self.ids.append(value)

parser = IdCollector()
parser.feed(source)
duplicates = sorted({value for value in parser.ids if parser.ids.count(value) > 1})
assert not duplicates, f"Duplicate HTML ids: {duplicates}"

required = [
    "Entry Mission", "M-00", "M-08", "Rốn Thủ", "Giáo Quan",
    "Chấp nhận", "Phớt lờ", "Obsidian", "35", "19",
    "Unreal Engine 5.4", "PARTNERS"
]
missing = [token for token in required if token.casefold() not in source.casefold()]

assert not missing, f"Public showcase contract missing: {missing}"

# Internationalization contract: English is the deterministic default; every visible
# locale key must exist in the English catalog so missing translations never leak.
assert '<html lang="en">' in source, "Public default locale must be English"
assert 'id="languageSelect"' in source, "Missing language selector"
assert 'let currentLocale="en"' in source, "English must remain the deterministic runtime default"
assert "function applyLocale()" in source, "Missing locale application function"
assert "if(typeof updateFlow===\"function\")updateFlow()" in source, "Mission timeline must refresh on locale change"
assert "if(activeScene && $(\"modal\").classList.contains(\"open\"))openScene(activeScene)" in source, "Open mission modal must refresh on locale change"
assert "function renderNpcDecision()" in source and "npcChoice!==null" in source, "NPC decision must persist and become one-time"
assert "localStorage.setItem" in source and "localStorage.getItem" in source, "Locale preference must persist locally"
for locale in ("en:{", "vi:{", '"zh-CN":{', "ja:{", "ko:{"):
    assert locale in source, f"Missing locale catalog: {locale}"
locale_keys = set(re.findall(r'data-i18n(?:-aria)?="([^"]+)"', source))
missing_locale_keys = [
    key for key in sorted(locale_keys)
    if not re.search(r'["\']' + re.escape(key) + r'["\']\s*:', source)
]
assert not missing_locale_keys, f"Missing English translations for UI keys: {missing_locale_keys}"
assert len(locale_keys) >= 50, f"Expected broad UI localization coverage, found {len(locale_keys)} keys"

modules = re.findall(r'<script type="module">(.*?)</script>', source, flags=re.S)
assert len(modules) == 1, f"Expected one inline module, found {len(modules)}"
Path("/tmp/cyberworld-public-inline.mjs").write_text(modules[0], encoding="utf-8")

if OUTPUT.exists():
    shutil.rmtree(OUTPUT)
OUTPUT.mkdir(parents=True)
landing = (ROOT / "index.html").read_text(encoding="utf-8")
assert 'id="playLink"' in landing and 'href="./play.html"' in landing
assert 'id="cwHud"' in source and 'mission.start()' in source
allow = ("index.html", "atlas.html", "play.html", "assets/landing.css", "assets/landing.mjs",
         "assets/play.css", "assets/rules.mjs", "assets/mission.mjs", "assets/art.mjs", "assets/feedback.mjs", "assets/signs.mjs", "assets/avatar.mjs", "assets/warrior-preview.glb", "assets/jade-warrior-wardrobe.glb",
         "assets/hero.webp", "assets/hero-mobile.webp", "assets/ragdoll.mjs",
         "assets/destruction.mjs", "assets/softbody.mjs", "assets/fracture.mjs",
         "assets/physics-worker-client.mjs", "assets/physics-worker.mjs", "assets/physics-webgpu.mjs",
         "assets/cargo.mjs", "assets/map-review.mjs", "assets/world-map.mjs", "assets/world-generation.mjs", "assets/world-streaming.mjs",
         "world-preview.html", "world-sync.html", "assets/world-render.mjs",
         "assets/world-navigation.mjs", "assets/world-chunks.mjs", "assets/world-residents.mjs",
         "assets/world-knowledge.mjs", "assets/world-sync.mjs", "assets/world-server-overlay.mjs")
# Audit static and literal dynamic relative JavaScript imports, including
# transitive module dependencies. Fail before publishing a broken site.
allowed = set(allow)
imports = re.compile(r"""(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)['"]([^'"]+)['"]""")
for name in allow:
    if not name.endswith((".mjs", ".js", ".html")):
        continue
    data = (ROOT / name).read_text(encoding="utf-8")
    for specifier in imports.findall(data) + re.findall(r"""new\s+URL\(\s*['\"]([^'\"]+)['\"]\s*,\s*import\.meta\.url""", data):
        if not specifier.startswith(("./", "../")):
            continue
        dependency = posixpath.normpath(str(PurePosixPath(name).parent / specifier))
        assert dependency in allowed, f"Missing deployment dependency: {name} -> {dependency}"
# Public document-relative links are separate from module-relative imports.
class LocalLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []

    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key in ("href", "src", "poster") and value:
                self.links.append(value)
            elif key == "srcset" and value:
                self.links.extend(part.strip().split()[0] for part in value.split(",") if part.strip())

def check_document_link(owner, value):
    if not value.startswith(("./", "../")):
        return
    path = re.split(r"[?#]", value, maxsplit=1)[0]
    if not path or path in ("./", "../"):
        return
    dependency = posixpath.normpath(str(PurePosixPath(owner).parent / path))
    assert dependency in allowed, f"Missing public link: {owner} -> {dependency}"

for name in allow:
    if name.endswith(".html"):
        link_parser = LocalLinks()
        link_parser.feed((ROOT / name).read_text(encoding="utf-8"))
        for value in link_parser.links:
            check_document_link(name, value)

# These URLs are assigned from JavaScript but resolved against play.html,
# not the importing module. Check literal destinations even with query parameters.
for name, owner in (("assets/map-review.mjs", "play.html"), ("assets/avatar.mjs", "play.html")):
    data = (ROOT / name).read_text(encoding="utf-8")
    for value in re.findall(r"""['"]((?:\./|\.\./)[^'"\s<>]+?\.(?:html|glb|gltf)(?:\?[^'"\s<>]*)?)['"]""", data):
        check_document_link(owner, value)

for name in allow:
    out = OUTPUT / name
    out.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(ROOT / name, out)
assert not (OUTPUT / ".git").exists()
(OUTPUT / ".nojekyll").touch()

print(
    f"Validated {len(parser.ids)} unique IDs, {len(required)} public contract markers, "
    f"one inline ES module; assembled {OUTPUT}."
)
