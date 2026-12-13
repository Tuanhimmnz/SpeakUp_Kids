import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "prepare_fixture.py"


class FixtureCommandTests(unittest.TestCase):
    def run_command(self, directory):
        return subprocess.run(
            [sys.executable, str(SCRIPT), "--directory", str(directory), "--verify-only"],
            cwd=ROOT, capture_output=True, text=True, timeout=15,
        )

    def test_missing_fixture_does_not_download_in_verify_only_mode(self):
        cache = ROOT / ".cache"
        cache.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=cache) as temporary:
            directory = Path(temporary)
            result = self.run_command(directory)
            self.assertEqual(result.returncode, 1)
            self.assertEqual(result.stderr.strip(), "MISSING_FIXTURE")
            self.assertEqual(list(directory.iterdir()), [])

    def test_mismatched_source_is_rejected_without_overwriting(self):
        cache = ROOT / ".cache"
        cache.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=cache) as temporary:
            directory = Path(temporary)
            source = directory / "jfk.flac"
            source.write_bytes(b"not the upstream fixture")
            result = self.run_command(directory)
            self.assertEqual(result.returncode, 1)
            self.assertEqual(result.stderr.strip(), "FIXTURE_HASH_MISMATCH")
            self.assertEqual(source.read_bytes(), b"not the upstream fixture")
            self.assertFalse((directory / "jfk.wav").exists())

    def test_output_directory_cannot_escape_workspace(self):
        result = self.run_command(ROOT.parent)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stderr.strip(), "DIRECTORY_OUTSIDE_WORKSPACE")


if __name__ == "__main__":
    unittest.main()
