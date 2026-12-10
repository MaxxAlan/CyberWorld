"""Regression tests for the preview rig validator in CI."""
import json
from pathlib import Path
import struct
import tempfile
import unittest

from validate_character_rig import read_glb, validate


BASELINE = Path(__file__).resolve().parents[1] / "assets/warrior-preview.glb"


class RigTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.asset = Path(self.tmp.name) / "preview.glb"
        self.doc, self.data = read_glb(BASELINE)

    def write(self):
        meta = json.dumps(self.doc).encode()
        meta += b" " * (-len(meta) % 4)
        self.asset.write_bytes(struct.pack("<4sIII4s", b"glTF", 2, 28+len(meta)+len(self.data),
                                           len(meta), b"JSON") + meta +
                               struct.pack("<I4s", len(self.data), b"BIN\x00") + self.data)

    def test_preview(self):
        joints, vertices, clips = validate(BASELINE)
        self.assertGreater(joints, 20)
        self.assertGreater(vertices, 100)
        self.assertEqual(clips, 4)

    def test_no_release_pbr_yet(self):
        with self.assertRaisesRegex(ValueError, "hero material missing"):
            validate(BASELINE, hero_materials=True)

    def test_missing_bone(self):
        next(n for n in self.doc["nodes"] if n.get("name") == "Head")["name"] = "NotHead"
        self.write()
        with self.assertRaisesRegex(ValueError, "missing required bones"):
            validate(self.asset)

    def test_no_roll(self):
        self.doc["animations"] = [a for a in self.doc["animations"] if a["name"] != "Roll"]
        self.write()
        with self.assertRaisesRegex(ValueError, "missing clips.*Roll"):
            validate(self.asset)

    def test_zero_skin_weights(self):
        weight = self.doc["meshes"][0]["primitives"][0]["attributes"]["WEIGHTS_0"]
        a = self.doc["accessors"][weight]
        v = self.doc["bufferViews"][a["bufferView"]]
        at = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        zero = {5121: 4, 5123: 8, 5126: 16}[a["componentType"]]
        self.data = self.data[:at] + bytes(zero) + self.data[at+zero:]
        self.write()
        with self.assertRaisesRegex(ValueError, "non-normalized weights"):
            validate(self.asset)


if __name__ == "__main__":
    unittest.main()
