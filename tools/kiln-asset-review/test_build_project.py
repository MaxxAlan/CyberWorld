import tempfile
import unittest
from pathlib import Path

from kiln_ai.datamodel import Project
from build_project import AXES, build, decision


class TestReleaseGate(unittest.TestCase):
    def setUp(self):
        self.checks = dict.fromkeys(AXES, ("pass", "Fixture evidence for this axis."))

    def test_failure_beats_unknown(self):
        self.checks["identity"] = ("fail", "Changed face.")
        self.checks["rig_and_motion"] = ("unverified", "No roll capture.")
        self.assertEqual(decision(self.checks), "revise")

    def test_missing_motion_cannot_pass(self):
        self.checks["rig_and_motion"] = ("unverified", "Nothing observed.")
        self.assertEqual(decision(self.checks), "insufficient_evidence")

    def test_all_pass_still_only_human_review(self):
        self.assertEqual(decision(self.checks), "ready_for_human_review")

    def test_missing_axis_is_invalid(self):
        del self.checks["publication_rights"]
        with self.assertRaises(ValueError):
            decision(self.checks)

    def test_native_kiln_project_and_no_overwrite(self):
        with tempfile.TemporaryDirectory() as root:
            path = build(Path(root))
            tasks = Project.load_from_file(path).tasks()
            self.assertEqual(sorted(len(t.runs()) for t in tasks), [1, 2])
            self.assertTrue(all(t.output_json_schema for t in tasks))
            with self.assertRaises(FileExistsError):
                build(Path(root))


if __name__ == "__main__":
    unittest.main()
