#!/usr/bin/env python3
"""Runs `build` with a stand-in compiler. Needs Linux and sudo without a password: run it on the worker.

  python3 -B build_test.py
"""

import json
import os
from pathlib import Path
import shutil
import signal
import runpy
import subprocess
import sys
import tempfile
import time
import unittest

HERE = Path(__file__).resolve().parent
# Compiles ext/ once per content, like Cargo. `slow` in a source makes it take long.
NSH = """#!/bin/bash
set -e
if [ -e patches/engine.patch ]; then
  engine="$CARGO_BUILD_BUILD_DIR/engine-$(sha256sum < patches/engine.patch | cut -c1-12)"
  if [ ! -e "$engine" ]; then echo "engine $(cat patches/engine.patch)" >> "$COMPILED"; echo compiled > "$engine"; fi
fi
rust=$(cat ext/lib.rs | sha256sum | cut -c1-12); out="$CARGO_BUILD_BUILD_DIR/$1-$rust"
if [ ! -e "$out" ]; then echo "$1 $(cat ext/lib.rs)" >> "$COMPILED"; sleep 1; echo compiled > "$out"; fi
if grep -q slow src/app.tsx; then echo $$ > "$COMPILED.pid"; sleep 60; fi
if grep -q broken src/app.tsx; then echo "type error"; exit 1; fi
if [ "$1" = package ]; then mkdir -p "$5"; cp src/app.tsx "$5/"; ls src > "$5/files"; fi
echo "1 passed, 0 failed"
"""
BUN = """#!/bin/bash
if [ "$1" = install ]; then mkdir -p node_modules/.bin; printf '#!/bin/sh\\necho start >> "$TYPES"; sleep 0.3; echo end >> "$TYPES"\\n' > node_modules/.bin/tsc; chmod +x node_modules/.bin/tsc; fi
"""


@unittest.skipUnless(sys.platform == "linux", "needs overlay mounts")
class Builds(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(dir=Path.home()))
        self.addCleanup(lambda: subprocess.run(["sudo", "-n", "rm", "-rf", str(self.root)], check=True))
        land = self.root / "land"
        (land / "bin").mkdir(parents=True)
        text = (HERE / "build").read_text()
        # The pause between two compilers is for real ones, which take their memory late.
        quick = text.replace("COMPILE_PAUSE = 14, 30", "COMPILE_PAUSE = 1, 0")
        self.assertNotEqual(quick, text)
        (land / "build").write_text(quick)
        (land / "bin/bun").write_text(BUN)
        (land / "bin/bun").chmod(0o755)
        self.compiled = self.root / "compiled"
        self.compiled.touch()
        (land / "env.sh").write_text(f'export PATH="{land}/bin:$PATH" COMPILED={self.compiled} TYPES={self.root}/types\n')
        code, text = self.build(self.source("first"), "--base")
        self.assertEqual(code, 0, text)
        self.compiled.write_text("")

    def source(self, name, app="app", rust="one"):
        source = self.root / name
        for file, text in {"bun.lock": "", "package.json": "{}", "packages/nsh/nsh.json": "{}", "packages/nsh/nsh-rust.lock": "",
                           "packages/nsh/scripts/nsh": NSH, "packages/nsh/ext/lib.rs": rust, "packages/nsh/src/app.tsx": app,
                           "packages/nsh/ext/ghostty-term/build.rs": ""}.items():
            (source / file).parent.mkdir(parents=True, exist_ok=True)
            (source / file).write_text(text)
        (source / "packages/nsh/scripts/nsh").chmod(0o755)
        return source

    def start(self, source, *args):
        return subprocess.Popen([sys.executable, str(self.root / "land/build"), str(source), *args], stdout=subprocess.PIPE,
                                stderr=subprocess.STDOUT, text=True, env={**os.environ, "NSH_BUILD_SCOPE": "1"})

    def build(self, source, *args):
        process = self.start(source, *args)
        text = process.communicate()[0]
        return process.returncode, text

    def package(self, source):
        out = source.with_name(source.name + "-out")
        code, text = self.build(source, "--out", str(out), "package")
        self.assertEqual(code, 0, text)
        return (out / "app.tsx").read_text(), (out / "files").read_text().split()

    def test_a_layer_keeps_the_records_of_our_own_rust_only(self):
        build = runpy.run_path(str(HERE / "build"))
        output = self.root / "output"
        for path in ("debug/incremental/nsh_core-1/s", "wasm32-unknown-unknown/web/incremental/nsh_base-1/s", "debug/incremental/openchamber_native-1/s", "debug/incremental/nsh_app_x-1/s", "debug/build/nsh_core-1/s"):
            (output / path).mkdir(parents=True)
        build["drop_engine_records"](output)
        self.assertEqual(sorted(str(path.relative_to(output)) for path in output.rglob("s")),
                         ["debug/build/nsh_core-1/s", "debug/incremental/nsh_app_x-1/s", "debug/incremental/openchamber_native-1/s"])

    def test_a_change_without_rust_compiles_nothing(self):
        self.assertEqual(self.package(self.source("a", app="mine"))[0], "mine")
        self.assertEqual(self.compiled.read_text(), "")

    def test_new_rust_compiles_once_for_everybody_who_has_it(self):
        sources = [self.source(f"s{number}", app=f"app {number}", rust="two") for number in range(3)]
        outs = [self.root / f"o{number}" for number in range(3)]
        running = [self.start(source, "--out", str(out), "package") for source, out in zip(sources, outs)]
        self.assertEqual([process.communicate() and process.returncode for process in running], [0, 0, 0])
        self.assertEqual([(out / "app.tsx").read_text() for out in outs], ["app 0", "app 1", "app 2"])
        self.assertEqual(self.compiled.read_text(), "package two\n")

    def test_new_rust_starts_from_the_compiled_rust_most_like_it(self):
        for name, rust, engine in (("a", "two", "new"), ("b", "other", "old"), ("c", "three", "new"), ("d", "four", "old")):
            source = self.source(name, rust=rust)
            (source / "packages/nsh/patches").mkdir()
            (source / "packages/nsh/patches/engine.patch").write_text(engine)
            self.assertEqual(self.build(source, "check")[0], 0)
        self.assertEqual([line for line in self.compiled.read_text().splitlines() if line.startswith("engine")], ["engine new", "engine old"])

    def test_a_failed_step_does_not_hide_the_next_one(self):
        source = self.source("a")
        nsh = source / "packages/nsh/scripts/nsh"
        nsh.write_text(NSH + 'if [ "$2" = tests/bad.test.ts ]; then exit 1; fi\n')
        code, text = self.build(source, "test=tests/bad.test.ts", "test=tests/good.test.ts")
        self.assertEqual(code, 1, text)
        self.assertIn("FAILED test tests/bad.test.ts", text)
        self.assertIn("ok test tests/good.test.ts", text)

    def test_other_rust_dependencies_compile_again(self):
        self.build(self.source("a"), "check")
        source = self.source("b")
        (source / "packages/nsh/nsh-rust.lock").write_text("new")
        code, text = self.build(source, "check")
        self.assertEqual(code, 0, text)
        self.assertIn("nobody built this Rust yet", text)

    def test_nothing_of_another_build_stays(self):
        other = self.source("other", rust="two")
        (other / "packages/nsh/src/theirs.tsx").write_text("theirs")
        self.assertEqual(self.package(other)[1], ["app.tsx", "theirs.tsx"])
        self.assertEqual(self.package(self.source("mine", rust="two"))[1], ["app.tsx"])

    def test_a_broken_change_fails_and_leaves_its_compiled_rust(self):
        code, text = self.build(self.source("bad", app="broken", rust="two"), "check")
        self.assertEqual(code, 1, text)
        self.assertIn("type error", text)
        self.assertEqual(self.build(self.source("good", rust="two"), "check")[0], 0)
        self.assertEqual(self.compiled.read_text(), "check two\n")

    def stopped(self, number, *steps, again=False):
        process = self.start(self.source("slow", app="slow"), *(steps or ["check"]))
        pid = Path(f"{self.compiled}.pid")
        while not pid.exists():
            time.sleep(0.1)
        process.send_signal(number)
        if again:
            # What is mounted gets a second signal when the first one ends its caller.
            subprocess.run(["pkill", f"-{number}", "-f", f"{self.root}/land/build --mounted"], check=False)
        process.communicate(timeout=20)
        for _ in range(50):
            if not Path(f"/proc/{pid.read_text().strip()}").exists():
                return
            time.sleep(0.1)
        self.fail("the compiler still runs")

    def test_a_stopped_build_stops_its_compiler(self):
        self.stopped(signal.SIGTERM)

    def test_a_stopped_build_stops_the_steps_that_run_side_by_side(self):
        self.stopped(signal.SIGTERM, "--out", str(self.root / "out"), "package", "test=a.test.tsx", again=True)

    def test_a_killed_build_stops_its_compiler(self):
        self.stopped(signal.SIGKILL)
        self.assertEqual(self.package(self.source("a", app="mine"))[0], "mine")

    def test_the_same_build_started_again_replaces_the_first(self):
        source = self.source("slow", app="slow")
        first = self.start(source, "check")
        pid = Path(f"{self.compiled}.pid")
        while not pid.exists():
            time.sleep(0.1)
        (source / "packages/nsh/src/app.tsx").write_text("quick")
        code, text = self.build(source, "check")
        self.assertEqual(code, 0, text)
        first.communicate(timeout=20)
        self.assertEqual(first.returncode, 130)

    def test_type_checks_run_one_at_a_time(self):
        running = [self.start(self.source(f"t{number}"), "types") for number in range(3)]
        for process in running:
            text = process.communicate()[0]
            self.assertEqual(process.returncode, 0, text)
        words = (self.root / "types").read_text().split()
        self.assertGreaterEqual(len(words), 12)
        self.assertEqual(words, ["start", "end"] * (len(words) // 2))

    def test_builds_wait_for_a_place(self):
        (self.root / "nsh-slots/places").write_text("1")
        first = self.start(self.source("slow", app="slow"), "check")
        pid = Path(f"{self.compiled}.pid")
        while not pid.exists():
            time.sleep(0.1)
        second = self.start(self.source("next"), "check")
        time.sleep(3)
        self.assertIsNone(second.poll())
        (self.root / "nsh-slots/places").write_text("2")
        text = second.communicate(timeout=20)[0]
        self.assertEqual(second.returncode, 0, text)
        first.terminate()
        first.communicate(timeout=20)

    def test_fewer_places_count_the_builds_that_run(self):
        first = self.start(self.source("slow", app="slow"), "check")
        pid = Path(f"{self.compiled}.pid")
        while not pid.exists():
            time.sleep(0.1)
        (self.root / "nsh-slots/places").write_text("1")
        second = self.start(self.source("next"), "check")
        time.sleep(3)
        self.assertIsNone(second.poll())
        first.terminate()
        first.communicate(timeout=20)
        text = second.communicate(timeout=20)[0]
        self.assertEqual(second.returncode, 0, text)

    def test_the_build_that_waits_longest_goes_first(self):
        (self.root / "nsh-slots/compile-places").write_text("1")
        first = self.start(self.source("first-slow", app="slow", rust="two"), "check")
        while "Building after" not in first.stdout.readline():
            self.assertIsNone(first.poll())
        # Waits for the first one's Rust, and joins the line only when that ends.
        oldest = self.start(self.source("oldest", rust="two"), "--out", str(self.root / "oldest-out"), "package")
        self.assertIn("same Rust", oldest.stdout.readline())
        later = [self.start(self.source(f"later{number}", rust=f"r{number}"), "check") for number in range(6)]
        time.sleep(2)
        # One takes the place and one stands first while the oldest is still on its way; then it is its turn.
        first.terminate()
        first.communicate(timeout=20)
        self.assertEqual(oldest.communicate(timeout=60) and oldest.returncode, 0)
        for process in later:
            self.assertEqual(process.communicate(timeout=60) and process.returncode, 0)
        order = [line.split()[1] for line in self.compiled.read_text().splitlines()]
        self.assertLessEqual(order.index("two", 1), 3, order)

    def test_builds_with_the_same_ui_share_its_declarations(self):
        bun = BUN.replace("echo end", 'mkdir -p packages/ui/.tsbuild; [ -e packages/ui/.tsbuild/made ] || echo made >> "$TYPES"; touch packages/ui/.tsbuild/made; echo end')
        (self.root / "land/bin/bun").write_text(bun)
        def source(name, ui):
            made = self.source(name)
            (made / "bun.lock").write_text("new, so it installs")
            (made / "packages/ui/src").mkdir(parents=True)
            (made / "packages/ui/src/a.ts").write_text(ui)
            return made
        for name, ui in (("a", "one"), ("b", "one"), ("c", "two"), ("d", "one")):
            code, text = self.build(source(name, ui), "check")
            self.assertEqual(code, 0, text)
        self.assertEqual((self.root / "types").read_text().split().count("made"), 2)

    def test_a_build_that_compiles_nothing_passes_the_line_of_big_ones(self):
        (self.root / "nsh-slots/compile-places").write_text("3")
        big = [self.start(self.source(f"big{number}", app="slow", rust=f"r{number}"), "check") for number in range(3)]
        for process in big:
            while "Building after" not in process.stdout.readline():
                self.assertIsNone(process.poll())
        fourth = self.start(self.source("fourth", rust="r4"), "check")
        code, text = self.build(self.source("small"), "--out", str(self.root / "out"), "package")
        self.assertEqual(code, 0, text)
        self.assertIsNone(fourth.poll())
        big[0].terminate()
        text = fourth.communicate(timeout=20)[0]
        self.assertEqual(fourth.returncode, 0, text)
        for process in big:
            process.terminate()
            process.communicate(timeout=20)

    def test_a_killed_type_check_fails_the_build(self):
        (self.root / "land/bin/bun").write_text(BUN.replace("echo start", "kill -9 $$; echo start"))
        source = self.source("a")
        (source / "bun.lock").write_text("new, so it installs")
        code, text = self.build(source, "check")
        self.assertEqual(code, 1, text)

    def test_layers_nobody_uses_are_deleted(self):
        for number in range(14):
            self.assertEqual(self.build(self.source("s", rust=f"r{number}"), "check")[0], 0)
        slots = self.root / "nsh-slots"
        kept = {layer for path in (slots / "keys").glob("[!.]*") for layer in json.loads(path.read_text())["layers"]} | {"empty", (slots / "base").read_text()}
        self.assertEqual({path.name for path in (slots / "layers").iterdir()}, kept)
        self.assertLessEqual(len(list((slots / "keys").glob("[!.]*"))), 12)
        self.assertEqual(list((slots / "runs").iterdir()), [])


if __name__ == "__main__":
    unittest.main()
