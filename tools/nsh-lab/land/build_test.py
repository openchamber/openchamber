#!/usr/bin/env python3
"""Runs `build` with a stand-in compiler. Needs Linux and sudo without a password: run it on the worker.

  python3 -B build_test.py
"""

import contextlib
import fcntl
import gzip
import hashlib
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
from unittest import mock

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


class Replaced(unittest.TestCase):
    def test_only_what_the_newest_programs_are_made_of_stays(self):
        with tempfile.TemporaryDirectory() as folder:
            files, now, build = Path(folder), time.time(), runpy.run_path(str(HERE / "build"))
            def unit(output, crate, own, hours, below=(), name="lib"):
                note = files / "build" / output / "build" / crate / own / "fingerprint" / f"{name}.json"
                note.parent.mkdir(parents=True)
                number = lambda text: int.from_bytes(text.encode().ljust(8, b"."), "little")
                note.write_text(json.dumps(dict(target=1, profile=1, compile_kind=0, deps=[[0, "x", False, number(other)] for other in below])))
                note.with_suffix("").write_text(number(own).to_bytes(8, "little").hex())
                os.utime(note, (now - hours * 3600,) * 2)
            def record(output, name, hours):
                part = files / "build" / output / "incremental" / name / "s-1"
                part.mkdir(parents=True)
                os.utime(part, (now - hours * 3600,) * 2)
            unit("debug", "crc", "crc", 200)
            unit("debug", "serde", "serde1", 200), unit("debug", "serde", "serde2", 200)
            unit("debug", "nsh-core", "core1", 9, ["crc", "serde1"]), unit("debug", "nsh-core", "core2", 1, ["crc", "serde2"])
            unit("debug", "app", "app1", 9, ["core1"]), unit("debug", "app", "app2", 1, ["core2"]), unit("debug", "app", "test1", 8, ["core2"], "test")
            unit("debug", "tool", "tool", 200)
            unit("web", "host", "host", 200), unit("wasm/web", "page", "page", 1, ["host"])
            record("debug", "nsh_core-a", 9), record("debug", "nsh_core-b", 1.1), record("debug", "tool-a", 200)
            gone = {str(path.relative_to(files / "build")) for path in build["replaced"](files)}
        self.assertEqual(gone, {"debug/build/serde/serde1", "debug/build/nsh-core/core1", "debug/build/app/app1", "debug/build/tool/tool",
                                "debug/incremental/nsh_core-a", "debug/incremental/tool-a"})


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

    def test_a_long_chain_becomes_one_layer_that_shows_the_same(self):
        slots = self.root / "nsh-slots"
        chains = []
        for number in range(6):
            source = self.source("s", rust=f"r{number}")
            (source / f"packages/nsh/ext/more{number}.rs").touch()  # Most like the one before it.
            self.assertEqual(self.build(source, "check")[0], 0)
            chains.append(max((path.stat().st_mtime, len(json.loads(path.read_text())["layers"])) for path in (slots / "keys").glob("[!.]*"))[1])
        self.assertEqual(chains, [3, 1, 2, 3, 1, 2])
        # The one layer is the base now: the newer ones stand on it.
        newest = max((slots / "keys").glob("[!.]*"), key=lambda path: path.stat().st_mtime)
        self.assertEqual((slots / "base").read_text(), json.loads(newest.read_text())["layers"][-1])
        self.compiled.write_text("")
        self.assertEqual(self.build(self.source("s", rust="r0"), "check")[0], 0)  # Compiled in the oldest layer of the chain.
        self.assertEqual(self.compiled.read_text(), "")

    def test_layers_are_not_made_one_over_another_builds_result(self):
        self.assertEqual(self.build(self.source("s", rust="r1"), "check")[0], 0)
        build = runpy.run_path(str(self.root / "land/build"))
        key = max((self.root / "nsh-slots/keys").glob("[!.]*"), key=lambda path: path.stat().st_mtime)
        before = key.read_text()
        now, old = json.loads(before)["layers"], (self.root / "nsh-slots/base").read_text()
        with contextlib.ExitStack() as held:
            self.assertEqual(build["one_layer"](key.name, now[1:], held), now[1:])
            self.assertEqual(key.read_text(), before)
            [flat] = build["one_layer"](key.name, now, held)
            key.unlink()
            build["clean_up"]()
            self.assertTrue((self.root / "nsh-slots/layers" / flat).exists())
            for path in (self.root / "nsh-slots/keys").glob("[!.]*"):
                path.unlink()
        build["clean_up"]()
        # As the base it stays, and the base before it goes.
        self.assertEqual([(self.root / "nsh-slots/layers" / layer).exists() for layer in (flat, old)], [True, False])

    def test_old_patched_sources_go_but_not_those_a_checkout_uses(self):
        build, home = runpy.run_path(str(self.root / "land/build")), self.root / "land/cache/nsh"
        made = {}
        for top in ("nsh-patched-0.9.0", "opencode-rune-patched"):
            for number in range(8):
                path = home / top / (f"{number}" * 64)
                (path / "crates").mkdir(parents=True)
                made[top, number] = path
                time.sleep(0.02)  # The time that counts is the kernel's.
            (home / top / "current").mkdir()
        for part, number in (("land/repo", 0), ("land/warm/repo", 1)):
            config = self.root / part / "packages/nsh/.cargo/config.toml"
            config.parent.mkdir(parents=True)
            config.write_text(f'nsh-core = {{ path = "{made["nsh-patched-0.9.0", number]}/crates/nsh-core" }}')
        build["drop_old_sources"]()
        self.assertTrue(all(path.exists() for path in made.values()), "all are new")
        for lock in ("land/lock", "land/warm/compile.lock"):
            with build["locked"](self.root / lock):
                build["drop_old_sources"](age=0)
                self.assertTrue(all(path.exists() for path in made.values()), f"{lock} is held")
        (home / ".gone-trees" / made["nsh-patched-0.9.0", 2].name / "left").mkdir(parents=True)
        build["drop_old_sources"](age=0)
        self.assertEqual([number for (top, number), path in made.items() if top.startswith("nsh") and path.exists()], [0, 1, 4, 5, 6, 7])
        self.assertEqual([number for (top, number), path in made.items() if top.startswith("open") and path.exists()], [0, 1, 4, 5, 6, 7])
        self.assertTrue(all((home / top / "current").exists() for top in ("nsh-patched-0.9.0", "opencode-rune-patched")))
        self.assertFalse((home / ".gone-trees").exists())

    def test_the_queues_cache_loses_what_newer_builds_replaced(self):
        build = runpy.run_path(str(self.root / "land/build"))
        cache, layer, asked = self.root / "land/cache", self.root / "land/warm/cache/files", []
        old, shared, live = (cache / "build/debug/build/nsh-base" / name for name in ("old", "shared", "live"))
        for path in (old, shared, live, layer / shared.relative_to(cache)):
            path.mkdir(parents=True)
        names = build["drop_replaced"].__globals__
        names.update(replaced=lambda folder, above: asked.append(folder) or {old, shared}, LOW_DISK_GIB=0)
        build["drop_replaced"]()
        self.assertEqual(asked, [], "enough is free")
        names["LOW_DISK_GIB"] = 2**20
        for lock in ("land/lock", "land/warm/verify.lock", "land/replaced.lock"):
            with build["locked"](self.root / lock):
                build["drop_replaced"]()
        (self.root / "land/warm/adopting").touch()
        build["drop_replaced"]()
        self.assertEqual(asked, [], "a round may read it")
        (self.root / "land/warm/adopting").unlink()
        build["drop_replaced"]()
        self.assertEqual([path.exists() for path in (old, shared, live)], [False, True, True])
        build["drop_replaced"]()
        self.assertEqual(asked, [cache], "once an hour")

    def test_a_cache_in_use_keeps_the_newest_build_of_every_program(self):
        build, day = runpy.run_path(str(self.root / "land/build")), 86400
        cache, layer = self.root / "cache", self.root / "layer"
        def unit(root, crate, name, own, below, days, target=1):
            folder = root / "build/debug/build" / crate / name
            (folder / "fingerprint").mkdir(parents=True)
            note = folder / f"fingerprint/lib-{crate}.json"
            note.write_text(json.dumps({"deps": [[0, "", False, number] for number in below], "target": target, "profile": 1, "compile_kind": 0}))
            note.with_suffix("").write_text(own.to_bytes(8, "little").hex())
            os.utime(note, (time.time() - days * day,) * 2)
            return folder
        engine, host = unit(cache, "engine", "a", 1, [], 5), unit(cache, "host", "a", 2, [1], 5)
        old_host, other_host = unit(cache, "host", "b", 3, [], 6), unit(cache, "host", "c", 4, [], 6, target=2)
        read, web = unit(cache, "base", "a", 5, [], 5), unit(cache, "web", "a", 6, [], 0)
        base = unit(cache, "base", "b", 7, [], 4)
        self.assertEqual(build["replaced"](cache), {engine, host, old_host, other_host, read, base})
        unit(layer, "web", "b", 8, [5], 0)
        self.assertEqual(build["replaced"](cache, above=layer), {old_host, other_host})
        self.assertEqual(build["replaced"](cache, above=self.root / "none"), {old_host, other_host, read})
        self.assertTrue(web.exists())

    def test_a_tip_shares_what_another_has_just_the_same(self):
        build = runpy.run_path(str(self.root / "land/build"))
        new, old, older, aside = (self.root / name for name in ("new", "old", "older", "aside"))
        def file(root, name, data, at=5, mode=0o644):
            path = root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data * 5000)
            path.chmod(mode)
            os.utime(path, ns=(at, at))
            return path
        aside.mkdir()
        below = file(old, "s-1/a.o", b"a")
        moved, lowest = file(new, "s-2/a.o", b"a"), file(new, "low", b"l")
        bottom = file(older, "low", b"l")
        apart = [file(new, "other", b"b"), file(new, "later", b"a", at=6), file(new, "program", b"a", at=8, mode=0o755)]
        file(old, "later", b"a", at=7), file(old, "program", b"a", at=8)
        (new / "link").symlink_to("low")
        twice = new / "twice"
        twice.hardlink_to(lowest)
        os.utime(moved.parent, ns=(9, 9))
        build["share"](new, [old, older], aside)
        self.assertTrue(moved.samefile(below) and lowest.samefile(bottom) and twice.samefile(bottom))
        self.assertEqual(moved.parent.stat().st_mtime_ns, 9)
        self.assertEqual([path.stat().st_nlink for path in apart], [1, 1, 1])
        self.assertEqual((moved.read_bytes(), apart[0].read_bytes()), (b"a" * 5000, b"b" * 5000))
        self.assertEqual((sorted(path.name for path in new.rglob("*")), list(aside.iterdir())), (["a.o", "later", "link", "low", "other", "program", "s-2", "twice"], []))
        build["share"](new, [old, older], aside)

    def test_a_base_that_no_kept_rust_stands_on_gives_its_place_to_the_newest(self):
        for number in range(2):
            self.assertEqual(self.build(self.source("s", rust=f"r{number}"), "check")[0], 0)
        slots, build = self.root / "nsh-slots", runpy.run_path(str(self.root / "land/build"))
        *others, older, newest = sorted((slots / "keys").glob("[!.]*"), key=lambda path: path.stat().st_mtime)
        for path in others:
            path.unlink()
        for name in ("beside", "under", "upper", "lost"):
            (slots / "layers" / name / "files").mkdir(parents=True)
            (slots / "layers" / name / "lock").touch()
        (slots / "layers/lost/files").rmdir()
        def left(base, old, new, age=3600):
            (slots / "base").write_text(base)
            os.utime(slots / "base", (time.time() - age,) * 2)
            for key, layers in ((older, old), (newest, new)):
                saved, at = json.loads(key.read_text()), key.stat()
                key.write_text(json.dumps({**saved, "layers": layers}))
                os.utime(key, ns=(at.st_atime_ns, at.st_mtime_ns))
            build["clean_up"]()
            return (slots / "base").read_text(), (slots / "layers/beside").exists()
        self.assertEqual(left("beside", ["beside", "empty"], ["upper", "under", "empty"]), ("beside", True), "an older one stands on it")
        self.assertEqual(left("beside", ["under"], ["upper", "under"], age=-60), ("beside", True), "it was made after them")
        (slots / "layers/other/files").mkdir(parents=True)
        with (slots / "layers/beside/lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_SH)
            self.assertEqual(left("beside", ["other", "empty"], ["upper", "under", "empty"]), ("under", True), "a build shows it now")
        self.assertEqual(left("beside", ["under"], ["lost"]), ("under", False), "the newest is damaged")
        self.assertTrue((slots / "layers/under").exists())
        (slots / "layers/beside/files").mkdir(parents=True)
        self.assertEqual(left("beside", ["empty"], ["empty"]), ("beside", True), "there is nothing better")

    def test_flat_folders_are_what_an_overlay_shows(self):
        layers = [self.root / f"layers/{name}" for name in ("old", "middle", "new")]
        show = '''mount -t overlay overlay -o "lowerdir=$1" "$2" && cd "$2" && find . -printf "%p %y %m %U %s %T@ %l\\n" | sort'''
        def write(number, script):
            """Through a mount, so that the kernel writes down what was deleted."""
            upper, work, there = layers[number], self.root / "work", self.root / "there"
            for folder in (upper, work, there, self.root / "nothing"):
                folder.mkdir(parents=True, exist_ok=True)
            lower = ":".join(map(str, [*reversed(layers[:number]), self.root / "nothing"]))
            subprocess.run(["sudo", "-n", "unshare", "-m", "bash", "-ec", f'mount -t overlay overlay -o "lowerdir={lower},upperdir={upper},workdir={work}" {there}; cd {there}; {script}'], check=True)
            subprocess.run(["sudo", "-n", "rm", "-rf", str(work)], check=True)
        write(0, "mkdir -p a/b gone again file2folder; echo 1 > a/b/one; echo 2 > a/two; echo 3 > gone/x; echo 4 > again/old; echo 5 > folder2file; echo 6 > file2folder/f; ln -s two a/link; chmod 700 a/b; chown 1234 a/two; ln a/two a/same")
        write(1, "rm -r gone again a/link; mkdir again; echo new > again/new; echo changed > a/two; rm folder2file; mkdir folder2file; echo 7 > folder2file/g; rm -r file2folder; echo 8 > file2folder")
        write(2, "rm a/b/one; mkdir gone; echo back > gone/y; touch -d @1000 a")
        lower, flat, there = ":".join(map(str, reversed(layers))), self.root / "flat", self.root / "there"
        subprocess.run(["sudo", "-n", sys.executable, "-B", str(self.root / "land/build"), "--flatten", str(flat), *map(str, reversed(layers))], check=True)
        seen = [subprocess.run(["sudo", "-n", "unshare", "-m", "bash", "-c", show, "_", folders, str(there)], stdout=subprocess.PIPE, check=True, text=True).stdout
                for folders in (lower, f"{flat}:{self.root / 'nothing'}")]
        self.assertIn("again/new", seen[0])
        self.assertNotIn("again/old", seen[0])
        self.assertEqual(seen[1], seen[0])

    def test_layers_nobody_uses_are_deleted(self):
        for number in range(14):
            self.assertEqual(self.build(self.source("s", rust=f"r{number}"), "check")[0], 0)
        slots = self.root / "nsh-slots"
        kept = {layer for path in (slots / "keys").glob("[!.]*") for layer in json.loads(path.read_text())["layers"]} | {"empty", (slots / "base").read_text()}
        self.assertEqual({path.name for path in (slots / "layers").iterdir()}, kept)
        self.assertLessEqual(len(list((slots / "keys").glob("[!.]*"))), 12)
        self.assertEqual(list((slots / "runs").iterdir()), [])


class Compressed(unittest.TestCase):
    """The copies that the preview gets after a landing."""

    def test_a_copy_belongs_to_its_file_and_comes_from_an_older_landing_if_that_one_had_the_same(self):
        with tempfile.TemporaryDirectory() as folder:
            old, new = Path(folder, "old"), Path(folder, "new")
            for root, own in ((old, "1"), (new, "2")):
                (root / "site").mkdir(parents=True)
                (root / "receipt.json").write_text("{}")
                (root / "site/same.js").write_text("same();\n" * 500)
                (root / "site/other.js").write_text(f"other({own});\n" * 500)  # The same name and size.
                (root / "site/small.js").write_text(own)
                (root / "site/random.bin").write_bytes(os.urandom(3000))
                (root / "site/index.html").write_text("a page\n" * 500)

            def compress(root):
                return subprocess.run(["node", str(Path(__file__).with_name("compress.mjs")), str(root)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            self.assertIn("4 compressed, 0 taken", compress(old).stdout)
            self.assertIn("2 compressed, 2 taken", compress(new).stdout)
            self.assertIn("0 compressed, 0 taken", compress(new).stdout)
            self.assertEqual(sorted(path.name for path in (new / "site").iterdir()),
                             ["index.html", "other.js", "other.js.br", "other.js.gz", "random.bin", "same.js", "same.js.br", "same.js.gz", "small.js"])
            for name in ("same.js", "other.js"):
                self.assertEqual(gzip.decompress((new / f"site/{name}.gz").read_bytes()), (new / "site" / name).read_bytes())
            self.assertEqual((new / "site/same.js.br").stat().st_ino, (old / "site/same.js.br").stat().st_ino)
            shutil.rmtree(new)
            self.assertEqual((compress(new).returncode, compress(new).stdout), (0, ""), "deleted by a newer landing")

    def test_a_compile_starts_the_long_commands_of_the_one_before(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            (root / "bin").mkdir()
            (root / "tmp").mkdir()
            (root / "scripts").mkdir()
            (root / "scripts/nsh").write_text("settings")
            (root / "env.sh").write_text("")
            (root / "bin/cargo").write_text(f'#!/bin/sh\necho "$PWD|$PATH|$MARK|$*" >> {root}/ran\n')
            (root / "bin/cargo").chmod(0o755)
            path = f"{root}/bin:{os.environ['PATH']}"
            source = Path(__file__).with_name("worker.sh").read_text()
            functions = source[source.index("remember_cargo() {"):source.index("# The copy that stands in the checkout's place here")]

            def run(script, mark):
                return subprocess.run(["bash", "-c", f"set -euo pipefail\n{functions}\n{script}"], cwd=root, check=True, stdout=subprocess.PIPE, text=True,
                                      env={"PATH": path, "L": str(root), "NSH_LAND_ROOT": str(root), "TMPDIR": str(root / "tmp"), "MARK": mark}).stdout
            self.assertIn("No command is known yet", run("remember_cargo; cargo_ahead web; cargo_ahead test", "none"))
            web, host = "build -p app-web --profile web", "build -p nsh-app-openchamber-native-test"
            run(f"""remember_cargo; export PATH="$TMPDIR/cargo:$PATH"; cd bin
                cargo metadata; cargo {web}; cargo {host}; cargo {host} --bin nsh-app-openchamber-native-describe""", "first")
            self.assertEqual(sorted(os.listdir(root / "ahead")), ["test.json", "web.json"])
            before = (root / "ran").read_text().splitlines()
            self.assertEqual(len(before), 4)
            (root / "ran").unlink()
            run("remember_cargo; cargo_ahead web; cargo_ahead test", "second")
            # The same folder and environment too, or Cargo compiles for nothing.
            self.assertEqual((root / "ran").read_text().splitlines(), [line.replace("|build ", "|build --locked ") for line in before[1:3]])
            self.assertEqual(before[1], f"{root}/bin|{path}|first|{web}")
            (root / "scripts/nsh").write_text("other settings")
            self.assertEqual(run("remember_cargo; cargo_ahead web", "third").strip(), "The settings of the compile are others now")

    def test_a_speculative_compile_does_one_thing_at_a_time(self):
        source = Path(__file__).with_name("worker.sh").read_text()
        function = source[source.index("compile() {"):source.index("# New Rust takes the seal")]
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "repo/packages/nsh").mkdir(parents=True)

            def ran(layer, fails="-"):
                (root / "ran").write_text("")
                script = f"""set -euo pipefail
L=$1 layer=$2 commit=one
begin_rust() {{ :; }}
end_rust() {{ echo done >> "$L/ran"; }}
remember_cargo() {{ :; }}
step() {{ echo "+$1 ${{CARGO_BUILD_JOBS:-}}" >> "$L/ran"; sleep 0.2; echo "-$1" >> "$L/ran"; [[ $1 != {fails} ]]; }}
{function}
compile rust"""
                code = subprocess.run(["bash", "-c", script, "_", str(root), layer], check=False).returncode
                return code, (root / "ran").read_text().splitlines()

            code, lines = ran("spec")
            self.assertEqual((code, lines.pop()), (0, "done"))
            names = [line[1:].split()[0] for line in lines[::2]]
            self.assertEqual(names, ["install", "packages", "prepare", "native-check-alone", "test-host-alone", "package-alone"])
            self.assertEqual([line[1:] for line in lines[1::2]], names, "each ended before the next one began")
            self.assertTrue(all(line.endswith(" 8") for line in lines[6::2]))
            for step in ("native-check-alone", "package-alone"):
                code, lines = ran("spec", step)
                self.assertEqual((code, "done" in lines), (65, False), step)
            code, lines = ran("warm")
            self.assertEqual((code, lines[-1]), (0, "done"))
            self.assertLess(lines.index("+package "), lines.index("-native-check"), "for the queue they go side by side")

    def test_of_two_layers_one_goes_into_the_cache_whole(self):
        """The real locks, mounts and merges. A commit is called like its Rust, and compiling it leaves a file of that name."""
        source = Path(__file__).with_name("worker.sh").read_text()
        functions = source[source.index("said() {"):source.index("# Every change of our Rust or the engine leaves its own copy")]
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            script = root / "script.sh"
            script.write_text(f"""set -euo pipefail
L=$NSH_LAND_ROOT verb=$1 commit=$2 layer=${{NSH_LAND_LAYER:-warm}}
{functions}
rust_of() {{ echo "$1"; }}
trim_cache() {{ :; }}
verify() {{ [[ $commit != bad ]] || return 1; touch "$L/cache/$commit"; echo "$commit" > "$L/cache/rust"; }}
case $verb in
  fill) if [[ -n ${{NSH_LAND_ABOVE:-}} ]]; then verify; else
    mkdir -p "$L/$layer"/{{cache,dot}}/{{files,work}}; cp "$L/cache/rust" "$L/$layer/below"
    above "$L/repo" fill "$commit"; echo "$commit" > "$L/$layer/rust"; fi ;;
  verify) if [[ -n ${{NSH_LAND_ABOVE:-}} ]]; then verify; else run_round parent gate "${{3:-}}"; fi ;;
  unspeculate) drop_spec ;;
esac
""")

            def run(*words, layer="warm"):
                return subprocess.run(["bash", str(script), *words], env={**os.environ, "NSH_LAND_ROOT": str(root), "NSH_LAND_LAYER": layer}, check=True, stdout=subprocess.PIPE, text=True).stdout

            def holds():
                return sorted(path.name for path in (root / "cache").iterdir() if path.name != "rust"), (root / "cache/rust").read_text().strip(), [name for name in ("warm", "spec") if (root / name / "cache").exists()]

            def start():
                for name in ("cache", "warm", "spec", "repo"):
                    subprocess.run(["sudo", "-n", "rm", "-rf", str(root / name)], check=True)
                (root / "cache").mkdir()
                (root / "repo/packages/nsh/.nsh").mkdir(parents=True)
                (root / "cache/rust").write_text("old\n")
                run("fill", "one")
                run("fill", "both", layer="spec")
                self.assertEqual(holds(), ([], "old", ["warm", "spec"]))

            start()
            run("verify", "one", "check")
            self.assertFalse((root / "warm/landed").exists())
            for _ in range(2):  # And another round with the same Rust.
                self.assertIn("compiled already", run("verify", "one"))
                self.assertEqual((holds(), (root / "warm/landed").exists()), (([], "old", ["warm", "spec"]), True))
            self.assertIn("compiled already", run("verify", "both"))
            self.assertEqual((holds(), (root / "warm/landed").exists()), ((["both"], "both", []), False))
            start()  # Other Rust lands in between.
            run("verify", "one")
            self.assertNotIn("compiled already", run("verify", "other"))
            self.assertEqual(holds(), (["one", "other"], "other", []))
            start()  # The second one is refused, the first one has landed.
            run("verify", "one")
            run("unspeculate", "-")
            self.assertEqual(holds(), ([], "old", ["warm"]))
            run("verify", "one")
            self.assertEqual(holds(), (["one"], "one", []))
            start()  # The first one is refused, and the next compile takes its layer.
            run("unspeculate", "-")
            self.assertEqual((holds(), (root / "warm/landed").exists()), (([], "old", ["warm"]), False))
            start()  # Killed while the second one went into the cache.
            run("verify", "one")
            (root / "spec/adopting").touch()
            run("verify", "both")
            self.assertEqual(holds(), (["both"], "both", []))
            start()  # The same, and then its author leaves: what is half in the cache goes in whole.
            run("verify", "one")
            (root / "spec/adopting").touch()
            run("unspeculate", "-")
            self.assertEqual(holds(), ([], "old", ["warm", "spec"]))
            self.assertNotIn("compiled already", run("verify", "other"))
            self.assertEqual(holds(), (["both", "other"], "other", []))
            start()  # A speculative compile that failed leaves no layer behind.
            (root / "spec/rust").unlink()
            run("verify", "one")
            self.assertEqual(holds(), (["one"], "one", []))

    def test_packages_for_other_platforms_are_seen_by_their_command(self):
        build = runpy.run_path(str(HERE / "build"))
        with tempfile.TemporaryDirectory() as folder:
            script = Path(folder).resolve() / "build"
            script.write_text("import time\ntime.sleep(60)\n")
            look = build["separate_builds"]
            with mock.patch.dict(look.__globals__, LAND=script.parent, LINE=script.parent / "line"):
                for words, seen in ((["--reason", "macos-windows"], True), (["--keep"], False)):
                    other = subprocess.Popen([sys.executable, str(script), *words])
                    self.addCleanup(other.wait)
                    self.addCleanup(other.kill)
                    time.sleep(0.5)
                    self.assertEqual((other.pid in look(), other.pid in look(waiting=True)), (seen, False))
                    if seen:
                        (script.parent / "line/place").mkdir(parents=True)
                        (script.parent / f"line/place/1.000-{other.pid}").touch()
                        self.assertEqual(look(waiting=True), {other.pid})

    def test_only_what_makes_a_base_has_one_prepared_before_the_landing(self):
        source = Path(__file__).with_name("worker.sh").read_text()
        functions = source[source.index("BASE_MAKERS="):source.index("rehearse() {")]
        with tempfile.TemporaryDirectory() as folder:
            repo = Path(folder) / "repo"
            loop = repo / "tools/nsh-lab/loop"
            loop.mkdir(parents=True)

            def git(*args):
                return subprocess.run(["git", "-c", "user.name=a", "-c", "user.email=a@b", *args], cwd=repo, check=True, stdout=subprocess.PIPE, text=True).stdout.strip()

            def makers(*edited, gone=()):
                for name in edited:
                    (loop / name).write_text("new")
                for name in gone:
                    (loop / name).unlink()
                git("add", "-A")
                git("commit", "-qm", "x")
                said = subprocess.run(["bash", "-c", f"set -euo pipefail\n{functions}\nL={folder} commit=HEAD\nbase_makers {first}"], check=True, stdout=subprocess.PIPE, text=True).stdout
                git("reset", "-q", "--hard", first)
                return [Path(line).name for line in said.splitlines()]
            git("init", "-q")
            for name in ("play.mjs", "pages.mjs", "worker.py", "sweep.py"):
                (loop / name).write_text("old")
            git("add", "-A")
            git("commit", "-qm", "x")
            first = git("rev-parse", "HEAD")
            self.assertEqual(makers("play.mjs", "sweep.py"), [])
            self.assertEqual(makers("play.mjs", "pages.mjs", "worker.py"), ["pages.mjs", "worker.py"])
            self.assertEqual(makers("side.mjs", gone=["play.mjs"]), ["play.mjs", "side.mjs"], "the kit is installed whole")

    def test_a_base_that_was_made_beside_the_rounds_is_known_by_its_files(self):
        source = Path(__file__).with_name("worker.sh").read_text()
        functions = source[source.index("BASE_MAKERS="):source.index("rehearse() {")] + source[source.index("base_files() {"):source.index("rehearse_beside() {")]
        with tempfile.TemporaryDirectory() as folder:
            repo = Path(folder) / "repo"
            (repo / "packages/nsh/patches/nsh-compiler").mkdir(parents=True)

            def key(name, text):
                (repo / "packages/nsh" / name).write_text(text)
                for words in (["add", "-A"], ["-c", "user.name=a", "-c", "user.email=a@b", "commit", "-qm", "x"]):
                    subprocess.run(["git", *words], cwd=repo, check=True)
                return subprocess.run(["bash", "-c", f"set -euo pipefail\n{functions}\nL={folder} commit=HEAD\nbase_files"], check=True, stdout=subprocess.PIPE, text=True).stdout
            subprocess.run(["git", "init", "-q"], cwd=repo, check=True)
            first = key("nsh.json", "{}")
            self.assertRegex(first, r"^[0-9a-f]{64}\n$")
            self.assertEqual((key("other.ts", "a"), key("patches/nsh-compiler/a.md", "a")), (first, first))
            (repo / "tools/nsh-lab/loop").mkdir(parents=True)
            self.assertNotEqual(player := key("../../tools/nsh-lab/loop/play.mjs", "a"), first)
            self.assertEqual(key("../../tools/nsh-lab/loop/play.mjs", "b"), player)
            self.assertNotEqual(key("patches/nsh-compiler/a.patch", "a"), first)

    def test_what_fails_on_the_branch_too_refuses_nobody(self):
        source = Path(__file__).with_name("worker.sh").read_text()
        functions = source[source.index("lines_of() {"):source.index("# Keep the per-file landing rule when tests")]
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            (root / "bin").mkdir()
            (root / "bin/bun").write_text("#!/bin/sh\n")
            (root / "bin/bun").chmod(0o755)
            (root / "repo").mkdir()
            env = {**os.environ, "PATH": f"{root}/bin:{os.environ['PATH']}", "L": str(root)}

            def git(*args):
                return subprocess.run(["git", "-c", "user.name=a", "-c", "user.email=a@b", *args], cwd=root / "repo", check=True, stdout=subprocess.PIPE, text=True).stdout.strip()

            def commit(**files):
                for name, text in files.items():
                    (root / "repo" / name).write_text(text)
                git("add", "-A")
                git("commit", "-qm", "x", "--allow-empty")
                return git("rev-parse", "HEAD")

            def round(parent, head, mode="small"):
                """One round whose steps say what stands in a file, and fail if anything does."""
                shutil.rmtree(root / "logs", ignore_errors=True)
                (root / "logs").mkdir()
                git("checkout", "-qf", head)
                return subprocess.run(["bash", "-c", f"""set -euo pipefail
{functions}
logs=$L/logs parent={parent} gate={parent} mode={mode} tests='' failed=0
for name in types package; do step $name bash -c "cat $name; ! grep -q . $name" || failed=1; done
((failed)) || exit 0
if fails_on_branch; then exit 75; fi
exit 1"""], cwd=root / "repo", env=env, stdout=subprocess.PIPE, text=True)
            git("init", "-q")
            broken = commit(types="old.ts(3,1): error\n", package="")
            same, worse = commit(types="old.ts(9,1): error\n"), commit(types="old.ts(3,1): error\nnew.ts(1,1): error\n")
            self.assertEqual(round(broken, worse).returncode, 1, "it adds an error")
            self.assertEqual(round(broken, same, "check").returncode, 1, "a check says all there is")
            first = round(broken, same)
            self.assertEqual(first.returncode, 75, first.stdout)
            self.assertIn("BROKEN ON THE BRANCH: types", first.stdout)
            again = round(broken, same)
            self.assertEqual(again.returncode, 0, again.stdout)
            self.assertIn("known types", again.stdout)
            self.assertEqual(round(broken, worse).returncode, 1, "also once the branch's own is known")
            whole = commit(types="", package="")
            self.assertEqual(round(whole, same).returncode, 1, "the branch is whole")
            unpacked = commit(package="no\n")
            self.assertEqual(round(unpacked, unpacked).returncode, 1, "nothing to publish")

    def test_only_a_compile_of_the_engines_own_crates_counts_as_heavy(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            source = Path(__file__).with_name("worker.sh").read_text()
            function = source[source.index("kind_of_warm() {"):source.index("# In a checkout: before and after its Rust compiles.")]
            def patch(crate, text="a"):
                return f"--- a/crates/{crate}/src/lib.rs\n+++ b/crates/{crate}/src/lib.rs\n@@ -1 +1 @@\n-{text}\n+new\n"
            base, patches = "packages/nsh/", "packages/nsh/patches/nsh/"
            files = {base + "nsh.json": "{}", base + "scripts/nsh": "settings", base + "ext/app/lib.rs": "app", patches + "crates": "sums",
                     patches + "series": "page.patch\ncore.patch\n../outside.patch\n", patches + "page.patch": patch("nsh-platform-web"),
                     patches + "core.patch": patch("nsh-core"), base + "patches/outside.patch": patch("nsh-core")}

            def kind(changed=(), cache=("build", "stamps")):
                shutil.rmtree(root, ignore_errors=True)
                (root / "cache").mkdir(parents=True)
                if "build" in cache:
                    (root / "cache/build").mkdir()
                if "stamps" in cache:
                    (root / "cache/stamps").write_text(json.dumps({name: [hashlib.sha256(text.encode()).hexdigest(), 1] for name, text in files.items()}))
                for name, text in {**files, **dict(changed)}.items():
                    if text is not None:
                        (root / "repo" / name).parent.mkdir(parents=True, exist_ok=True)
                        (root / "repo" / name).write_text(text)
                return subprocess.run(["bash", "-c", f'{function}\nkind_of_warm "$1"', "_", str(root / "repo")], env={**os.environ, "L": str(root)},
                                      stdout=subprocess.PIPE, text=True, check=True).stdout.strip()

            def added(name, text):
                return {patches + "series": files[patches + "series"] + name + "\n", os.path.normpath(patches + name): text}
            light = ({}, {base + "ext/app/lib.rs": "new"}, {base + "nsh.json": "[]"}, {patches + "page.patch": patch("nsh-platform-web", "b")},
                     added("more.patch", patch("nsh-platform-web")), added("mac.patch", patch("nsh-platform-macos")))
            heavy = ({patches + "core.patch": patch("nsh-core", "b")}, {base + "patches/outside.patch": patch("nsh-core", "b")}, added("more.patch", patch("nsh-base")),
                     added("../more.patch", patch("nsh-core")), {patches + "series": "page.patch\n../outside.patch\n"}, {patches + "crates": "others"}, {base + "scripts/nsh": "others"},
                     {patches + "series": "page.patch\n../outside.patch\n", patches + "core.patch": None})
            for changed in light:
                self.assertEqual(kind(changed), "warm", changed)
            for changed in heavy:
                self.assertEqual(kind(changed), "warm-engine", changed)
            for cache in (["build"], ["stamps"]):
                self.assertEqual(kind(cache=cache), "warm-engine", "nothing is compiled yet")


if __name__ == "__main__":
    unittest.main()
