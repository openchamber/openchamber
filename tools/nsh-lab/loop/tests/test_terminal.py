"""python3 -B tools/nsh-lab/loop/tests/test_terminal.py: the terminal's library on a machine, and the Rust tests that need it."""

import contextlib
import hashlib
import io
import os
from pathlib import Path
import runpy
import subprocess
import tempfile
import unittest
from unittest import mock

import test_ownkit

BUILD = runpy.run_path(str(test_ownkit.LOOP.parent / "land/build"))
LINUX, WEB = "x86_64-unknown-linux-gnu", "wasm32-unknown-unknown"


class Library(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.home, self.store, self.package = self.root / "home", self.root / "store", self.root / "repo/packages/nsh/ext/ghostty-term"
        self.home.mkdir()
        self.store.mkdir()
        self.package.mkdir(parents=True)
        (self.package / "build.rs").write_text('const COMMIT: &str = "83fb";\n')

    def pin(self, text, target=LINUX, keep=True):
        name = hashlib.sha256(text.encode()).hexdigest()
        if keep:
            (self.store / name).write_text(text)
        (self.package / "archives.lock").write_text(f"# target sha256 bytes\n\n{target} {name} {len(text)}\n")

    def placed(self):
        BUILD["place_ghostty"](self.root / "repo", self.home, self.store)
        path = self.home / f"ghostty/83fb/{LINUX}/libghostty-vt.a"
        self.assertEqual(BUILD["has_ghostty"](self.root / "repo", self.home), path.exists())
        return path.read_text() if path.exists() else None

    def test_a_checkout_gets_the_library_that_it_pins_itself(self):
        self.pin("one")
        self.assertEqual(self.placed(), "one")
        path = self.home / f"ghostty/83fb/{LINUX}/libghostty-vt.a"
        os.utime(path, (1, 1))
        self.assertEqual((self.placed(), path.stat().st_mtime), ("one", 1))
        self.pin("two")
        self.assertEqual((self.placed(), path.stat().st_mtime > 1), ("two", True))

    def test_one_that_this_machine_does_not_have_leaves_none_that_would_stop_the_build(self):
        self.pin("one")
        self.placed()
        self.pin("lost", keep=False)
        self.assertIsNone(self.placed())
        self.assertTrue((self.home / "ghostty/83fb").is_dir())  # Cargo watches it for the library.
        self.pin("page", target=WEB)
        self.assertIsNone(self.placed())

    def test_a_damaged_library_is_the_same_as_none(self):
        self.pin("whole")
        for kept in self.store.iterdir():
            kept.write_text("who")
        with contextlib.redirect_stdout(io.StringIO()) as output:
            self.assertIsNone(self.placed())
        self.assertIn("damaged", output.getvalue())

    def test_the_library_of_another_ghostty_does_not_count(self):
        self.pin("one")
        self.placed()
        (self.package / "build.rs").write_text('const COMMIT: &str = "9999";\n')
        self.assertFalse(BUILD["has_ghostty"](self.root / "repo", self.home))

    def test_a_checkout_without_the_terminal_is_left_alone(self):
        (self.package / "build.rs").write_text("")
        self.assertIsNone(self.placed())
        self.assertFalse((self.home / "ghostty").exists())

    def test_the_real_lock_can_be_read(self):
        real = test_ownkit.LOOP.parents[2]
        BUILD["place_ghostty"](real, self.home, self.store)
        self.assertEqual(len(list((self.home / "ghostty").iterdir())), 1)


def result(*failed, passed=15):
    lines = [*(f"test {name} ... FAILED" for name in failed), f"test result: x. {passed} passed; {len(failed)} failed; 0 ignored"]
    return (101 if failed else 0), "\n".join(lines)


class Place:
    """Answers with (exit code, output) of each step."""

    def __init__(self, folder, base=result(), mine=result(), compiles=(0, ""), library=True):
        self.folder, self.library, self.base, self.mine, self.compiles, self.built = folder, library, base, mine, compiles, 0
        self.program = folder / "layer/files/target/debug/ghostty-term-tests"
        self.program.parent.mkdir(parents=True, exist_ok=True)
        self.program.unlink(missing_ok=True)
        if base:
            self.program.touch()

    def layers(self):
        return [self.folder, self.folder / "layer"]

    def run(self, command, cwd=None, stdout=None, **_):
        if command.startswith("test -e"):
            return int(not self.library)
        if "cargo test" in command:
            self.built += 1
            code, text = self.compiles
        else:
            code, text = self.base if str(self.program) in command else self.mine
        stdout.write(text.encode())
        return code


class Wide(unittest.TestCase):
    def setUp(self):
        test_ownkit.OwnKit.setUp(self)
        self.worker = test_ownkit.worker(self.root / "kit")

    def ask(self, own=False, **place):
        place, output = Place(self.root, **place), io.StringIO()
        with mock.patch.object(self.worker, "needs_cargo", lambda *_: own), contextlib.redirect_stdout(output):
            return self.worker.terminal_tests(place), place.built, output.getvalue()

    def test_without_own_rust_nothing_compiles(self):
        self.assertEqual(self.ask(), (0, 0, "The terminal's own Rust tests: 15 passed; 0 failed\n"))

    def test_only_what_the_base_passes_counts(self):
        self.assertEqual(self.ask(own=True)[:2], (0, 1))
        self.assertEqual(self.ask(own=True, mine=result("a"))[:2], (1, 1))
        code, _, text = self.ask(own=True, mine=result("a", "b"), base=result("a"))
        self.assertEqual(code, 1)
        self.assertIn("The clean base passes b\n", text)
        code, _, text = self.ask(own=True, mine=result("a"), base=result("a"))
        self.assertEqual(code, 0)
        self.assertIn("not yours", text)
        code, _, text = self.ask(mine=result("a"))
        self.assertEqual(code, 0)
        self.assertIn("test a ... FAILED", text)

    def test_a_run_that_breaks_off_is_no_success(self):
        code, _, text = self.ask(own=True, mine=(124, "running 15 tests"))
        self.assertEqual(code, 1)
        self.assertIn("broke off with 124", text)

    def test_one_killed_for_memory_says_nothing(self):
        killed = self.worker.KILLED, ""
        for place in dict(mine=killed), dict(compiles=killed), dict(mine=result("a"), base=killed):
            self.assertEqual(self.ask(own=True, **place)[0], self.worker.KILLED)
        self.assertEqual(self.ask(mine=killed)[0], self.worker.KILLED)

    def test_tests_that_do_not_compile_count_only_if_the_base_has_them(self):
        broken = 1, "error[E0308]"
        self.assertEqual(self.ask(own=True, compiles=broken)[0], 1)
        self.assertEqual(self.ask(own=True, compiles=broken, base=None)[0], 0)

    def test_it_says_when_they_did_not_run(self):
        for place in dict(library=False), dict(base=None), dict(mine=result(passed=0)):
            code, _, text = self.ask(**place)
            self.assertEqual(code, 0)
            self.assertIn("did not run", text)

    def test_a_place_that_pins_another_library_gets_its_own_before_cargo_runs(self):
        for path, asked in ("packages/nsh/ext/ghostty-term/archives.lock", ["terminal-library"]), ("packages/nsh/ext/openchamber-native/src/lib.rs", []):
            place = mock.Mock(read=lambda path=path: {"unprepared": [path]})
            self.worker.prepare(place)
            self.assertEqual([call.args[0] for call in place.quiet.call_args_list], asked)

    def test_a_commit_from_before_a_step_is_prepared_without_it(self):
        place = mock.Mock(read=lambda: {"unprepared": ["packages/nsh/scripts/nsh-zod.sh"]})
        self.worker.prepare(place)
        (_, command, _), = [call.args for call in place.quiet.call_args_list]
        with tempfile.TemporaryDirectory() as folder:
            self.assertEqual(subprocess.run(["sh", "-c", command], cwd=folder).returncode, 0)
            (Path(folder) / "scripts").mkdir()
            (Path(folder) / "scripts/nsh-zod.sh").write_text("exit 3")
            self.assertEqual(subprocess.run(["sh", "-c", command], cwd=folder).returncode, 3)


if __name__ == "__main__":
    unittest.main()
