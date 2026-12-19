#!/usr/bin/env python3
"""Which slot a build takes, and that two builds never share one. Run: python3 -B build_test.py"""

import importlib.machinery
import importlib.util
from pathlib import Path
import tempfile
import threading
import unittest

loader = importlib.machinery.SourceFileLoader("build", str(Path(__file__).with_name("build")))
build = importlib.util.module_from_spec(importlib.util.spec_from_loader("build", loader))
loader.exec_module(build)


class Slots(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        build.SLOTS, build.COUNT, build.WAIT_FOR_SAME_RUST = self.root / "slots", 2, 0

    def test_the_slot_with_the_same_rust_comes_first(self):
        with build.take_slot("a") as (first, _), build.take_slot("b") as (second, _):
            (first / "rust-key").write_text("a")
            (second / "rust-key").write_text("b")
        for key, slot in (("a", first), ("b", second), ("a", first)):
            with build.take_slot(key) as (taken, _):
                self.assertEqual(taken, slot)

    def test_a_build_waits_while_all_slots_are_busy(self):
        taken = threading.Event()

        def third():
            with build.take_slot("c"):
                taken.set()

        with build.take_slot("a") as (first, _):
            with build.take_slot("b") as (second, _):
                self.assertNotEqual(first, second)
                waiter = threading.Thread(target=third)
                waiter.start()
                self.assertFalse(taken.wait(1.5))
            self.assertTrue(taken.wait(10))
        waiter.join()

    def test_only_rust_changes_the_key(self):
        package = self.root / "src/packages/nsh"
        for name in ("ext/term/src/lib.rs", "src/app.tsx", "patches/nsh/a.md"):
            (package / name).parent.mkdir(parents=True, exist_ok=True)
            (package / name).write_text("one")
        before = build.rust_key(self.root / "src")
        (package / "src/app.tsx").write_text("two")
        (package / "patches/nsh/a.md").write_text("two")
        self.assertEqual(build.rust_key(self.root / "src"), before)
        (package / "ext/term/src/lib.rs").write_text("two")
        self.assertNotEqual(build.rust_key(self.root / "src"), before)


if __name__ == "__main__":
    unittest.main()
