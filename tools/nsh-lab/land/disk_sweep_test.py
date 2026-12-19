"""`python3 -B disk_sweep_test.py`: what the sweep deletes and what it leaves alone."""

import fcntl
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import unittest

SWEEP = Path(__file__).resolve().parent / "disk_sweep.py"
EVERYTHING = "999999"


@unittest.skipUnless(sys.platform == "linux", "the sweep runs on the Linux worker only")
class Sweep(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, self.root, ignore_errors=True)

    def cache(self, path, idle, size=60, lock=".cargo-build-lock"):
        folder = self.root / path
        (folder / "build").mkdir(parents=True)
        if lock:
            (folder / lock).touch()
        (folder / "build/object.o").write_bytes(os.urandom(size << 20))
        for item in (folder / "build", *([folder / lock] if lock else []), folder):
            os.utime(item, (time.time() - idle * 60,) * 2)
        return folder / "build/object.o"

    def sweep(self, *args):
        return subprocess.run([sys.executable, "-B", str(SWEEP), str(self.root), *args], check=True,
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL).stdout.decode()

    def test_a_full_disk_takes_idle_caches_and_nothing_else(self):
        idle, recent = self.cache("a/cache/build/debug", 60), self.cache("b/target/debug", 5, lock=".cargo-lock")
        kept = self.cache("lab/target/debug", 600)
        source = self.cache("a/src/build-like", 600, lock=None)
        self.sweep("--floor", EVERYTHING, "--urgent", "0", "--keep", "lab")
        self.assertEqual([path.exists() for path in (idle, recent, kept, source)], [False, True, True, True])
        self.assertTrue((self.root / "a/cache/build/debug/.cargo-build-lock").exists())

    def test_an_urgent_sweep_takes_recent_caches_but_not_one_in_a_build(self):
        recent, building = self.cache("a/target/debug", 5), self.cache("b/target/debug", 600)
        with (self.root / "b/target/debug/.cargo-build-lock").open("r+") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.assertIn("in use, kept", self.sweep("--floor", "0", "--urgent", EVERYTHING))
        self.assertEqual([recent.exists(), building.exists()], [False, True])

    def test_the_cap_counts_per_work_folder_and_takes_the_oldest(self):
        old, new, other = self.cache("a/x/debug", 90), self.cache("a/y/debug", 30), self.cache("b/x/debug", 900)
        self.sweep("--floor", "0", "--urgent", "0", "--cap", "0.08")
        self.assertEqual([old.exists(), new.exists(), other.exists()], [False, True, True])

    def test_a_separate_output_folder_counts_as_a_cache(self):
        output = self.root / "a/target/debug"
        (output / "examples").mkdir(parents=True)
        (output / "app").write_bytes(os.urandom(60 << 20))
        for path in (output / ".cargo-lock", output / "examples", output):
            path.touch()
            os.utime(path, (time.time() - 36000,) * 2)
        self.sweep("--floor", EVERYTHING)
        self.assertFalse((output / "app").exists())

    def test_bundles_stay_while_fresh_or_while_a_test_runs(self):
        fresh, tested, idle = (self.root / name / ".nsh/test/build/bundle" for name in "abc")
        for bundle in (fresh, tested, idle):
            bundle.parent.mkdir(parents=True)
            bundle.write_bytes(os.urandom(60 << 20))
            for path in (bundle, bundle.parent):
                os.utime(path, (time.time() - 36000,) * 2)
        os.utime(fresh)
        process = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)", str(tested.parents[1])])
        try:
            self.sweep("--floor", EVERYTHING, "--urgent", EVERYTHING)
            self.assertEqual([bundle.exists() for bundle in (fresh, tested, idle)], [True, True, False])
        finally:
            process.kill()
            process.wait()

    def test_a_cache_that_disappears_is_skipped(self):
        sys.path.insert(0, str(SWEEP.parent))
        import disk_sweep
        self.assertFalse(disk_sweep.delete(self.root / "gone"))

    def test_links_are_not_followed(self):
        with tempfile.TemporaryDirectory() as outside:
            target = Path(outside) / "debug"
            shutil.copytree(self.cache("a/target/debug", 600).parents[1], target)
            (self.root / "b").mkdir()
            (self.root / "b/link").symlink_to(outside)
            self.sweep("--floor", EVERYTHING)
            self.assertTrue((target / "build/object.o").exists())

    def test_a_program_running_from_the_cache_keeps_it(self):
        self.cache("a/target/debug", 600)
        program = self.root / "a/target/debug/app"
        shutil.copy("/bin/sleep", program)
        os.utime(program.parent, (time.time() - 36000,) * 2)
        process = subprocess.Popen([str(program), "60"])
        try:
            self.sweep("--floor", EVERYTHING, "--urgent", EVERYTHING)
            self.assertTrue(program.exists())
        finally:
            process.kill()
            process.wait()


if __name__ == "__main__":
    unittest.main()
