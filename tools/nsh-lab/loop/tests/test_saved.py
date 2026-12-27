import contextlib
import fcntl
import hashlib
import io
import json
import lzma
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import run
import test_ownkit


class SavedTests(unittest.TestCase):
    """The archives of loop update, in a root of their own."""

    def setUp(self):
        test_ownkit.OwnKit.setUp(self)
        self.w = test_ownkit.worker(self.root / "kit")
        self.w.TIPS.mkdir(exist_ok=True)
        real = subprocess.run

        def run(command, **how):
            """Without sudo, and without the one option a Mac's rm lacks."""
            return real([part for part in command if part not in ("sudo", "-n", "--one-file-system")], **how)

        for change in (patch.object(self.w, "stop_unit", lambda *_: None), patch.object(self.w, "pages_run", lambda _: False), patch.object(self.w.build, "clean_up", lambda: self.cleaned.append(1)),
                       patch.object(self.w.subprocess, "run", run)):
            change.start()
            self.addCleanup(change.stop)
        self.cleaned = []
        self.w.LEAST_INCREMENTAL = 0
        self.free = 500
        disk = patch.object(self.w.shutil, "disk_usage", lambda _: SimpleNamespace(free=self.free * 2**30))
        disk.start()
        self.addCleanup(disk.stop)

    def make(self, copy, hours, shell=False, used=None, state=True):
        now = time.time()
        folder = self.root / "saved" / copy / f"0123456789-{int((now - hours * 3600) * 1e9)}"
        (folder / "files").mkdir(parents=True)
        if state:
            (folder / "state.json").write_text(json.dumps({"tip": "0" * 40, "shell": shell}))
            (folder / "used").touch()
            at = now - (hours if used is None else used) * 3600
            os.utime(folder / "used", (at, at))
        return folder

    def test_a_step_stands_on_what_the_copy_compiled_for_the_same_files(self):
        w = self.w
        (w.WORK / "chat").mkdir(parents=True)
        (w.TIPS / "a").mkdir()
        (w.TIPS / "a/layers.json").write_text("[]")
        under = w.Place(w.WORK / "chat", "chat")
        under.save(tip="a", tree="t1", shown="t1", rust="own", package="own", compiled={"tree": "t1", "made": ["types", "host"]})
        (under.folder / "site").mkdir()
        (under.folder / "site/index.html").write_text("page")
        host = under.folder / "files" / w.TEST_HOST[0]
        host.parent.mkdir(parents=True)
        name, said = f"pair_{'0' * 32}", io.StringIO()
        with patch.object(w.Place, "mount", lambda _: None), patch.object(w, "rust_of", lambda _: "own"), patch.object(w, "tip_rust", lambda _: "tip"), patch.object(w, "room", lambda _: self.fail("it compiles")):
            for state, tree in (({}, "t2"), ({"shell": True}, "t1"), ({"shell": False, "compiled": None}, "t1")):
                before = under.read()
                under.save(**state)
                with self.assertRaises(SystemExit):
                    w.open_beside(name, "chat", tree)
                under.save(**before)
            under.save(shell=False)
            with self.assertRaises(SystemExit):
                w.open_beside(name, "chat", "t1")  # Its test host is gone, and the base's would run in its place.
            host.touch()
            with patch.object(w.Place, "mount", side_effect=OSError), self.assertRaises(OSError):
                w.open_beside(name, "chat", "t1")
            self.assertFalse((w.WORK / name).exists())
            with contextlib.redirect_stdout(said):
                w.open_beside(name, "chat", "t1")
            place = w.Place(w.WORK / name, name)
            self.assertEqual(json.loads(said.getvalue()), {"tree": "t1", "tip": "a"})
            self.assertEqual((place.layers(), "package" in place.read(), (place.folder / "site/index.html").read_text()), ([under.folder, w.TIPS / "a"], False, "page"))
            for made in (w.DECLARATIONS, w.TEST_HOST):
                with w.compiling(place, *made) as stale:
                    self.assertFalse(stale)
            self.assertTrue(w.described(place))
        # An author's next command waits for this place, so it goes soon after its client is gone, and not while its command waits for memory.
        (place.folder / "used").touch()
        self.assertTrue(place.is_used("chat"))
        os.utime(place.folder / "used", (0, time.time() - 600))
        self.assertFalse(place.is_used("chat"))
        with (w.WORK / f".{name}.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.assertTrue(place.is_used("chat"))
        # Its reports are the copy's, so what passed in a run that broke off does not run again.
        tested = f"test_{'1' * 32}"
        with patch.object(w.Place, "mount", lambda _: None), patch.object(w, "rust_of", lambda _: "own"), contextlib.redirect_stdout(said):
            w.open_beside(tested, "chat", "t1")
        (w.ROOT / "test-reports/chat/1").mkdir()
        self.assertTrue((w.ROOT / "test-reports" / tested / "1").is_dir())
        w.Place(w.WORK / tested, tested).close()
        self.assertEqual([path.name for path in (w.ROOT / "test-reports").iterdir()], ["chat"])
        self.assertTrue(under.set_aside())
        self.assertIsNone(under.read()["compiled"])

    def test_the_sweep_keeps_shell_work_a_day_and_the_rest_three_hours(self):
        gone = [self.make("a", 4), self.make("a", 25, shell=True), self.make("a", 5, state=False)]
        kept = [self.make("a", 2), self.make("a", 23, shell=True), self.make("a", 30, shell=True, used=1), self.make("a", 6, used=1), self.make("a", 1, state=False)]
        self.w.sweep()
        self.assertEqual([folder.exists() for folder in gone], [False] * 3)
        self.assertEqual([folder.exists() for folder in kept], [True] * 5)

    def test_a_copy_in_use_is_skipped(self):
        busy = self.make("busy", 50)
        with (self.w.WORK / ".busy.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.w.sweep()
            self.assertTrue(busy.exists())
        self.w.sweep()
        self.assertFalse(busy.parent.exists())

    def test_a_bad_archive_does_not_stop_the_sweep(self):
        bad, good = self.make("a", 50), self.make("b", 40)
        (bad / "state.json").write_text("{")
        self.w.sweep()
        self.assertEqual((bad.exists(), good.exists(), self.cleaned), (True, False, [1]))
        with patch.object(self.w.Place, "close", side_effect=SystemExit("busy")):
            self.make("b", 40)
            self.w.sweep()
        self.assertEqual(self.cleaned, [1, 1])

    def test_a_copy_lists_and_deletes_only_its_own(self):
        mine, other, longer = self.make("chat", 1), self.make("chat-tools", 1), self.make("chat", 2)
        self.assertEqual(self.w.archives("chat"), [longer, mine])
        for arguments in (["--delete"], ["--delete", other.name], ["--delete", "../chat-tools"], ["--delete", "*"], ["x"]):
            with self.assertRaises(SystemExit):
                self.w.saved_places("chat", arguments)
        self.w.saved_places("chat", ["--delete", mine.name])
        self.assertEqual((mine.exists(), longer.exists()), (False, True))
        self.w.saved_places("chat", ["--delete", "--all"])
        self.assertEqual((longer.parent.exists(), other.exists()), (False, True))

    def test_a_refused_size_does_not_break_the_list(self):
        self.make("a", 1)
        with patch.object(self.w.subprocess, "run", lambda *_, **__: subprocess.CompletedProcess([], 1, b"")), patch("builtins.print") as said:
            self.assertEqual(self.w.saved_places("a", []), 0)
        self.assertIn("size unknown", said.call_args[0][0])

    def filled(self, name, idle, remeasured=False, shell=False):
        """A place with Cargo output and unpacked layouts over a tip that holds the versioned archive."""
        tip, nsh = self.w.TIPS / ("0" * 40), "files/repo/packages/nsh"
        lines = {scheme: json.dumps(dict(unit="button", scheme=scheme, source="react", nodes=[1])) + "\n" for scheme in ("dark", "light")}
        packed = tip / "files/repo" / self.w.ARCHIVE
        packed.parent.mkdir(parents=True, exist_ok=True)
        packed.write_bytes(lzma.compress("".join(lines.values()).encode()))
        (tip / "layers.json").write_text("[]")
        folder = self.w.WORK / name
        for path, text in (("files/build/debug/a.o", "x"), ("files/target/unit.json", "x"), (f"{nsh}/units/button/react.dark.layout.json", lines["dark"]),
                           (f"{nsh}/units/button/react.light.layout.json", '{"nodes":[2]}' if remeasured else lines["light"]),
                           (f"{nsh}/.nsh/react-layouts.digest", hashlib.sha256(packed.read_bytes()).hexdigest()),
                           ("files/repo/edited.ts", "x"), ("state.json", json.dumps({"tip": "0" * 40, "shell": shell})), ("used", "")):
            (folder / path).parent.mkdir(parents=True, exist_ok=True)
            (folder / path).write_text(text)
        at = time.time() - idle * 3600
        os.utime(folder / "used", (at, at))
        return folder

    def left(self, folder):
        return sorted(str(path.relative_to(folder / "files")) for path in (folder / "files").rglob("*") if path.is_file())

    def saved(self, folder):
        place = self.w.Place(folder, folder.name).archive(self.root / "saved" / folder.name)
        with contextlib.redirect_stdout(io.StringIO()) as said:
            place.slim()
        return place.folder, said.getvalue()

    def test_the_sweep_drops_cargos_output_of_idle_places_only(self):
        idle, used, busy = self.filled("idle", 2.1), self.filled("used", 1.9), self.filled("busy", 9)
        before = self.left(used)
        with (self.w.WORK / ".busy.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.w.sweep()
        self.assertEqual(self.left(idle), [path for path in before if not path.startswith(("build/", "target/"))])
        self.assertEqual([self.left(folder) for folder in (used, busy)], [before] * 2)
        self.assertEqual(list(self.w.WORK.glob("*/.cargo-aside-*")), [])

    def test_after_twelve_hours_a_place_goes_and_only_a_shells_work_stays_for_a_day(self):
        kept, busy, gone, shell = self.filled("kept", 11.9), self.filled("busy", 30), self.filled("gone", 12.1), self.filled("shell", 13, shell=True)
        cut = self.filled("cut", 13)
        (cut / "state.json").write_text(json.dumps({"tip": "0" * 40, "copying": True}))
        with (self.w.WORK / ".busy.lock").open("a") as lock, contextlib.redirect_stdout(io.StringIO()) as out, contextlib.redirect_stderr(io.StringIO()):
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.w.sweep()
        self.assertEqual([folder.exists() for folder in (kept, busy, gone, shell, cut)], [True, True, False, False, False])
        self.assertEqual({path.parent.name for path in (self.root / "saved").glob("*/*")}, {"shell", "cut"})
        self.assertEqual(out.getvalue(), "")
        self.w.sweep()  # Its day starts when the place goes and not with the last command there.
        self.assertEqual(len(list((self.root / "saved/shell").iterdir())), 1)

    size = 10

    def layers(self, tips, current, keys=()):
        """Sealed tips, each a letter for a commit, with the names of the layers under them. How many versions stay has tests of its own."""
        self.w.KEPT_SETS = 99
        for tip, under in tips.items():
            (self.w.TIPS / (tip * 40)).mkdir(exist_ok=True)
            (self.w.TIPS / (tip * 40) / "layers.json").write_text(json.dumps([*under, "base"]))
        (self.w.TIPS / "current").write_text(current * 40)
        slots = self.root / "slots"
        slots.mkdir()
        (slots / "base").write_text("base")
        (slots / "keys").mkdir()
        (slots / "keys/one").write_text(json.dumps({"layers": list(keys)}))
        size = patch.object(self.w, "layers_size", lambda: self.size)
        size.start()
        self.addCleanup(size.stop)
        for tip in tips:
            (self.w.TIPS / (tip * 40) / "tip.json").touch()
        work = patch.object(self.w, "at_work", return_value=False)
        work.start()
        self.addCleanup(work.stop)
        for name, path in (("SLOTS", slots), ("BASE", slots / "base"), ("KEYS", slots / "keys")):
            change = patch.object(self.w.build, name, path)
            change.start()
            self.addCleanup(change.stop)

    def on(self, folder, tip):
        state = json.loads((folder / "state.json").read_text())
        (folder / "state.json").write_text(json.dumps({**state, "tip": tip * 40}))
        return folder

    def tip_of(self, folder):
        return json.loads((folder / "state.json").read_text())["tip"][0]

    def go(self):
        with contextlib.redirect_stderr(io.StringIO()) as said:
            self.w.let_layers_go(lambda text: print(text, file=sys.stderr))
        return said.getvalue()

    def test_too_many_old_layers_go_from_archives_first_and_then_from_who_rested_longest(self):
        self.layers({"a": ["1", "2"], "b": ["3", "4"], "c": ["5", "6"], "d": ["7", "8"]}, "d", keys=["7", *"stuvwxyz"])
        archive = self.on(self.make("x", 1, shell=True), "a")
        long, short, busy = self.on(self.filled("long", 6, shell=True), "b"), self.on(self.filled("short", 3), "c"), self.on(self.filled("busy", 1), "c")
        with patch.object(self.w, "MOST_OLD_LAYERS", 6):
            self.assertEqual(self.go(), "", "layers of the keys and of the newest base do not count")
        with patch.object(self.w, "MOST_OLD_LAYERS", 4):
            self.go()
            self.assertEqual((self.tip_of(archive), long.exists(), short.exists()), ("d", True, True))
            self.assertEqual(json.loads((archive / "state.json").read_text())["was"], "a" * 40)
        with patch.object(self.w, "MOST_OLD_LAYERS", 2):
            self.go()
        self.assertEqual((long.exists(), short.exists(), busy.exists()), (False, True, True))
        [kept] = (self.root / "saved/long").iterdir()
        self.assertEqual((self.tip_of(kept), (kept / "files/repo/edited.ts").exists()), ("d", True))
        self.free = 70
        self.go()
        self.assertTrue(short.exists(), "somebody at work holds the same layers, so closing it frees nothing")
        os.utime(busy / "used", (time.time() - 3 * 3600,) * 2)
        self.go()
        self.assertEqual((short.exists(), busy.exists()), (False, False))

    def test_copies_at_work_leave_old_bases_when_the_layers_take_too_much(self):
        self.layers({"a": ["1", "2"], "b": ["7", "3"], "c": ["7"], "d": ["7"]}, "d")
        leaving = lambda: sorted(tip[0] for tip in json.loads(self.w.LEAVING.read_text()))
        rested = self.on(self.filled("rested", 3), "a")
        self.go()
        self.assertEqual((leaving(), rested.exists()), ([], True))
        old = self.w.TIPS / ("b" * 40) / "tip.json"
        os.utime(old, (time.time() - 5 * 3600,) * 2)
        self.go()
        self.assertEqual(leaving(), ["b"], "one with layers that no newer base has must not get old")
        for size, free in ((70, 500), (0, 69)):
            self.size, self.free = size, free
            self.go()
            self.assertEqual((leaving(), rested.exists()), (["a", "b"], False))

    def test_a_sweep_starts_when_new_rust_is_published_or_the_disk_is_short_and_lets_go_before_it_counts(self):
        self.layers({"a": ["1"], "b": ["1"], "c": ["1"], "d": ["7"]}, "a")
        started = []
        def prune(commit):
            if commit[0] == "b":
                (self.w.TIPS / ("a" * 40) / "layers.json").unlink()
        with patch.object(self.w, "schedule_record"), patch.object(self.w, "prune_tips", prune), patch.object(self.w, "has_runner", lambda _: False), \
                patch.object(self.w.subprocess, "run", lambda command, **_: started.append(command[-1])):
            self.w.publish_tip("b" * 40, self.w.TIPS / "stage")
            self.assertEqual(started, [], "the same Rust frees nothing")
            self.w.publish_tip("d" * 40, self.w.TIPS / "stage")
            self.assertEqual(started, ["nsh-disk-sweep.service"])
            os.utime(self.w.ROOT / "sweep-asked", (time.time() - 600,) * 2)
            with contextlib.redirect_stdout(io.StringIO()), patch.object(sys, "argv", ["worker.py", "chat", "tips"]):
                self.free = 70
                self.w.main()
                self.assertEqual(len(started), 1)
                self.free = 69
                self.w.main()
                self.w.main()
            self.assertEqual(len(started), 2, "not again with every command")
        rested, order = self.on(self.filled("rested", 0.8), "c"), []
        for name in ("next", "third", "fourth"):
            (self.w.build.KEYS / name).write_text(json.dumps({"layers": [name]}))
        def count(*_):
            order.append(rested.exists())
            return 90
        with patch.object(self.w, "layers_size", count), patch.object(self.w, "gib_of", count), patch.object(self.w.build, "clean_up"), \
                contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            self.w.sweep()
        self.assertEqual(set(order), {False}, "a count takes minutes, so the place has gone before it")

    def test_only_the_two_newest_versions_of_compiled_rust_stay_unless_somebody_works_on_an_older_one(self):
        self.layers({"a": ["1"], "b": ["2"], "c": ["3"], "e": ["3"], "d": ["7"]}, "d")
        self.w.KEPT_SETS = 2
        for hours, tip in enumerate("ecba", 1):  # `d` is the newest. `e` and `c` stand on one version.
            os.utime(self.w.TIPS / (tip * 40) / "tip.json", (time.time() - hours * 60,) * 2)
        places = {tip: self.on(self.filled(f"on-{tip}", 0.8), tip) for tip in "abce"}
        busy = self.on(self.filled("busy", 0.1), "b")
        self.go()
        self.assertEqual(sorted(tip[0] for tip in json.loads(self.w.LEAVING.read_text())), ["a", "b"])
        self.assertEqual({tip: place.exists() for tip, place in places.items()}, {"a": False, "b": True, "c": True, "e": True}, "`b` stays as long as somebody works there")
        os.utime(busy / "used", (time.time() - 3000,) * 2)
        self.go()
        self.assertEqual((places["b"].exists(), busy.exists(), places["c"].exists()), (False, False, True))

    def test_kept_rust_that_nobody_built_for_90_minutes_makes_no_base_recent(self):
        self.layers({"a": ["1"], "b": ["2"], "d": ["7"]}, "d")
        self.w.KEPT_SETS, keys = 2, self.w.build.KEYS
        (keys / "one").unlink()
        for age, (name, under) in enumerate([("tip", ["7"]), ("next", ["2"]), ("asked", ["4"]), ("old", ["1"])]):
            (keys / name).write_text(json.dumps({"layers": under}))
            os.utime(keys / name, (time.time() - age * 2400,) * 2)
        os.utime(self.w.TIPS / ("a" * 40) / "tip.json", (time.time() - 600,) * 2)
        self.go()
        self.assertEqual({path.name for path in keys.glob("[!.]*")}, {"tip", "next", "asked"})
        self.assertEqual(json.loads(self.w.LEAVING.read_text()), ["a" * 40])

    def test_over_the_ceiling_a_place_goes_after_a_short_rest_unless_its_pages_run(self):
        self.layers({"a": ["1"], "b": ["2"], "d": ["7"]}, "d")
        short, shown, busy = self.on(self.filled("short", 0.8), "a"), self.on(self.filled("shown", 0.8), "b"), self.on(self.filled("busy", 0.2), "d")
        with patch.object(self.w, "pages_run", lambda place: place.name == "shown"):
            self.free = 70
            self.go()
            self.assertTrue(short.exists(), "with enough free disk only after two hours")
            self.free = 69
            self.go()
            self.assertEqual([folder.exists() for folder in (short, shown, busy)], [False, True, True])
            os.utime(shown / "used", (time.time() - 3 * 3600,) * 2)
            self.go()
        self.assertFalse(shown.exists(), "nobody looks at pages after two hours")

    def test_a_forgotten_trial_of_a_kit_does_not_keep_old_layers_when_the_disk_is_low(self):
        self.layers({"a": ["1", "2"], "b": ["3"], "d": ["7"]}, "d")
        archive = self.on(self.make("x", 1, shell=True), "a")
        rested, used = self.on(self.filled("gone_ownkit", 0.8, shell=True), "a"), self.on(self.filled("busy_ownkit", 0.2), "b")
        self.free = 70
        self.go()
        self.assertEqual((rested.exists(), self.tip_of(archive)), (True, "a"), "with enough free disk only after two hours")
        self.free = 69
        with patch.object(self.w, "at_work", lambda place: place.name == "gone_ownkit"):
            self.go()
        self.assertEqual((rested.exists(), self.tip_of(archive)), (True, "a"), "its command outlived the worker that held the lock")
        self.go()
        self.assertEqual((rested.exists(), used.exists(), self.tip_of(archive)), (False, True, "d"))
        self.assertFalse((self.root / "saved/gone_ownkit").exists(), "a trial is disposable, also with what a shell left there")

    def test_over_the_ceiling_the_oldest_rust_is_forgotten_but_not_the_newest_two(self):
        self.layers({"a": ["1"], "d": ["7"]}, "d")
        keys, counted = self.w.build.KEYS, []
        (keys / "one").unlink()

        def fill():
            for age, (name, under) in enumerate([("new", ["8"]), ("next", ["6"]), ("tip", ["7"]), ("wanted", ["5"]), ("old", ["4"]), ("oldest", ["1", "3"])]):
                (keys / name).write_text(json.dumps({"layers": under}))
                os.utime(keys / name, (time.time() - age * 3600,) * 2)
        left = lambda: {path.name for path in keys.glob("[!.]*")}
        place = self.on(self.filled("chat", 0.1), "a")
        change = patch.object(self.w, "gib_of", lambda layers: counted.append(layers) or 12 * len(layers - {"base", "empty"}))
        change.start()
        self.addCleanup(change.stop)
        fill()
        self.go()
        self.assertEqual((len(left()), counted), (6, []), "under the ceiling nothing is counted or forgotten")
        self.size = 90
        self.go()  # Seven layers of 12 GiB: without the oldest five are left.
        self.assertEqual(left(), {"new", "next", "tip", "wanted", "old"})
        self.assertEqual((json.loads(self.w.LEAVING.read_text()), place.exists()), (["a" * 40], True), "copies on it move in the same sweep")
        with patch.object(self.w, "CEILING", 1), self.w.build.locked(keys / ".wanted.wanted", fcntl.LOCK_EX):
            self.go()
        self.assertEqual(left(), {"new", "next", "tip", "wanted"}, "a build uses it, and the newest base stands on the other")
        fill()
        (keys / "new").write_text(json.dumps({"layers": ["8", "3", "1"]}))
        os.utime(keys / "new", (time.time(),) * 2)
        self.go()
        self.assertEqual(left(), {"new", "next", "tip", "oldest"}, "newer Rust stands on the oldest, so forgetting that frees nothing")

    def test_an_archive_goes_while_its_copy_works(self):
        self.layers({"a": ["1", "2"], "d": ["7"]}, "d")
        archive = self.on(self.make("chat", 1, shell=True), "a")
        name = archive.parent.name
        with patch.object(self.w, "MOST_OLD_LAYERS", 0), (self.w.WORK / f".{name}.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.go()
        self.assertEqual(self.tip_of(archive), "d")

    def test_only_those_leave_whose_leaving_frees_a_layer(self):
        self.layers({"a": ["1", "2"], "b": ["3", "4"], "d": ["7"]}, "d")
        archive = self.on(self.make("x", 1, shell=True), "a")
        six, five, three = self.on(self.filled("six", 6), "a"), self.on(self.filled("five", 5), "b"), self.on(self.filled("three", 3), "a")
        with patch.object(self.w, "MOST_OLD_LAYERS", 2):
            self.go()
        self.assertEqual((self.tip_of(archive), six.exists(), five.exists(), three.exists()), ("a", True, False, True))
        with patch.object(self.w, "MOST_OLD_LAYERS", 0), (self.w.WORK / ".three.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.go()
            self.assertEqual((self.tip_of(archive), six.exists()), ("a", True), "one of them is in use, so the layers stay anyway")

    def test_old_bases_go_when_the_disk_is_short_though_newer_ones_need_their_layers(self):
        self.layers({"a": ["7"], "b": ["7"], "c": ["7"], "d": ["7"], "e": ["7"]}, "e")
        self.w.MOST_OLD_LAYERS = 0
        archive, beside = self.on(self.make("x", 1, shell=True), "a"), self.on(self.make("y", 1, shell=True), "b")
        rested, busy = self.on(self.filled("rested", 3), "a"), self.on(self.filled("busy", 0.1), "b")
        recorded = self.on(self.make("z", 1, shell=True), "c")
        (self.w.TIPS / ("c" * 40) / "record.json").write_text(json.dumps({"queued": 1, "attempts": 0, "previous": "b" * 40}))
        newest = self.on(self.filled("newest", 3), "e")
        self.free = 80
        self.go()
        self.assertEqual((self.tip_of(archive), rested.exists()), ("a", True), "with enough free disk they stay as they were")
        self.free = 79
        self.go()
        self.assertEqual([self.tip_of(folder) for folder in (archive, beside, recorded)], ["e", "b", "c"], "of the other two tips somebody still needs the base")
        self.assertEqual([folder.exists() for folder in (rested, busy, newest)], [False, True, True])
        self.w.prune_free_tips("e" * 40)
        self.assertEqual(sorted(tip.name[0] for tip in self.w.TIPS.iterdir() if tip.is_dir()), ["b", "c", "e"])

    def test_an_archive_that_is_read_keeps_no_base_but_its_own(self):
        self.layers({"a": ["1"], "b": ["1"], "d": ["7"]}, "d")
        alone, read = self.on(self.make("x", 1, shell=True), "a"), self.on(self.make("y", 1, shell=True), "b")
        self.free = 79
        with (self.w.WORK / ".saved_y.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.go()
        self.assertEqual((self.tip_of(alone), self.tip_of(read)), ("d", "b"))

    def test_a_place_in_use_keeps_its_layers(self):
        self.layers({"a": ["1", "2"], "d": ["7"]}, "d")
        place = self.on(self.filled("chat", 5), "a")
        with patch.object(self.w, "MOST_OLD_LAYERS", 1), (self.w.WORK / ".chat.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.go()
            self.assertTrue(place.exists())

    def test_a_deletion_that_failed_stops_nothing_and_is_done_by_the_next_sweep(self):
        idle, saved, run = self.filled("idle", 3), self.make("a", 1), self.w.subprocess.run
        (saved / ".cargo-aside-1").mkdir()
        fail = lambda command, **how: subprocess.CompletedProcess(command, 1, b"", b"refused") if "rm" in command else run(command, **how)
        with patch.object(self.w.subprocess, "run", fail), contextlib.redirect_stderr(io.StringIO()) as said:
            self.w.sweep()
        self.assertEqual((self.cleaned, len(list(idle.glob(".cargo-aside-*"))), said.getvalue().count("refused")), ([1], 1, 2))
        self.assertFalse((idle / "files/build").exists())
        self.w.sweep()
        self.assertEqual([*idle.glob(".cargo-aside-*"), *saved.glob(".cargo-aside-*")], [])
        with patch.object(self.w.Place, "stop", side_effect=SystemExit("stuck")):
            self.w.sweep()
        self.assertEqual(self.cleaned, [1] * 3)

    def test_files_that_agents_keep_beside_the_checkout_stay(self):
        idle, saved = self.filled("idle", 3), self.make("a", 1)
        names = ("dropped-frames.json", "dropped-1", ".cargo-aside-notes")
        for folder in (idle, saved):
            for name in names:
                (folder / name).write_text("mine")
        self.w.sweep()
        self.assertFalse((idle / "files/build").exists())
        folder, _ = self.saved(self.filled("chat", 0))
        self.assertEqual([(place / name).exists() for place in (idle, saved) for name in names], [True] * 6)

    def test_the_message_says_when_cargos_output_could_not_go(self):
        with patch.object(self.w.Place, "set_aside", side_effect=OSError("busy")):
            _, said = self.saved(self.filled("chat", 0))
        self.assertIn("Kept the previous place for about", said)

    def test_a_layout_archive_cannot_name_files_outside_the_units(self):
        folder = self.filled("chat", 0)
        line = json.dumps(dict(unit="../outside", scheme="dark")) + "\n"
        (self.w.TIPS / ("0" * 40) / "files/repo" / self.w.ARCHIVE).write_bytes(lzma.compress(line.encode()))
        outside = folder / "files/repo/packages/nsh/outside/react.dark.layout.json"
        outside.parent.mkdir()
        outside.write_text(line)
        saved, _ = self.saved(folder)
        self.assertIn("repo/packages/nsh/outside/react.dark.layout.json", self.left(saved))

    def test_the_sweep_leaves_stdout_to_the_command_it_runs_in(self):
        self.filled("idle", 3)
        self.make("a", 50)
        with contextlib.redirect_stdout(io.StringIO()) as out, contextlib.redirect_stderr(io.StringIO()) as said, patch.object(self.w, "at_work", return_value=False):
            self.w.sweep()
        self.assertEqual((out.getvalue(), said.getvalue().count("\n")), ("", 2))

    def test_the_idle_time_starts_when_a_command_ends(self):
        folder = self.filled("chat", 3)
        with patch.object(self.w.Place, "inside", lambda *_: []), patch.object(self.w.subprocess, "run", lambda *_, **__: subprocess.CompletedProcess([], 0)):
            self.w.Place(folder, "chat").run("true")
        self.assertLess(time.time() - (folder / "used").stat().st_mtime, 60)

    def test_an_archive_leaves_out_what_can_be_made_again(self):
        folder, said = self.saved(self.filled("chat", 0))
        self.assertEqual(self.left(folder), ["repo/edited.ts"])
        self.assertIn("without Cargo's output", said)
        self.assertEqual(list(folder.glob(".cargo-aside-*")), [])

    # As Cargo left them in real places on Dec 23.
    CARGO = ("build/debug/.cargo-lock", "build/debug/.cargo-build-lock", "build/debug/incremental/a/dep.o", "build/debug/build/unit/1/out", "build/describe/.cargo-lock",
             "build/wasm32-unknown-unknown/web/.cargo-build-lock", "build/wasm32-unknown-unknown/web/incremental/b", "target/debug/.cargo-lock",
             "target/debug/nsh-app", "target/debug/nsh-app.d", "target/debug/deps/x.rlib", "target/debug/.fingerprint/x/f", "target/wasm32-unknown-unknown/web/.cargo-lock",
             "target/wasm32-unknown-unknown/web/app.wasm", "target/wasm32-unknown-unknown/web/app.d")
    MINE = ("build/debug/notes.txt", "build/my-build/result", "build/my-build/incremental/x", "target/debug/trace.json", "target/debug/my/deps/x", "target/list", "repo/edited.ts")

    def shelled(self, name, idle):
        folder = self.filled(name, idle, shell=True)
        for path in (*self.CARGO, *self.MINE):
            (folder / "files" / path).parent.mkdir(parents=True, exist_ok=True)
            (folder / "files" / path).write_text("x")
        return folder

    def test_after_a_shell_only_what_cargo_makes_goes(self):
        # `filled` puts two files there that Cargo doesn't make.
        mine = sorted([*self.MINE, "build/debug/a.o", "target/unit.json"])
        idle, used = self.shelled("idle", 2.1), self.shelled("used", 1.9)
        with contextlib.redirect_stderr(io.StringIO()) as said:
            self.w.sweep()
            self.w.sweep()
        self.assertEqual([path for path in self.left(idle) if not path.startswith("repo/packages")], mine)
        self.assertEqual(said.getvalue().count("Dropped the Cargo output of idle"), 1)
        self.assertTrue(set(self.CARGO) <= set(self.left(used)))
        folder, said = self.saved(self.shelled("chat", 0))
        self.assertEqual(self.left(folder), mine)
        self.assertIn("without Cargo's output for about 24 h", said)

    def test_a_link_in_place_of_cargos_folder_leads_nowhere(self):
        """Somebody linked `target` to the tip's or to another copy's."""
        folder, other = self.shelled("chat", 3), self.shelled("other", 0)
        before = self.left(other)
        for name in ("build", "target"):
            shutil.rmtree(folder / "files" / name)
            (folder / "files" / name).symlink_to(other / "files" / name)
        with contextlib.redirect_stderr(io.StringIO()):
            self.w.sweep()
            self.w.Place(folder, "chat").archive(self.root / "saved/chat").slim()
        self.assertEqual(self.left(other), before)

    def test_a_folder_with_nothing_of_the_authors_goes_whole(self):
        folder = self.shelled("chat", 3)
        shutil.rmtree(folder / "files/build/my-build")
        for path in ("build/debug/notes.txt", "build/debug/a.o"):
            (folder / "files" / path).unlink()
        (folder / "files/build/.rustc_info.json").write_text("{}")
        # A name that fits two rules is taken once.
        (folder / "files/target/debug/nsh-app.wasm").write_text("x")
        (folder / "files/target/debug/nsh-app.wasm.d").write_text("x")
        self.w.sweep()
        self.assertFalse((folder / "files/build").exists())
        self.assertEqual(sorted(path.name for path in (folder / "files/target").iterdir()), ["debug", "list", "unit.json"])
        self.assertEqual(sorted(path.name for path in (folder / "files/target/debug").iterdir()), ["my", "trace.json"])

    def test_what_a_failed_drop_had_moved_goes_too(self):
        folder, rename = self.shelled("chat", 3), Path.rename
        def failing(path, target):
            if "target" in path.parts:
                raise OSError("busy")
            return rename(path, target)
        with patch.object(Path, "rename", failing), contextlib.redirect_stderr(io.StringIO()) as said:
            self.w.sweep()
        self.assertIn("Could not clean up the place chat", said.getvalue())
        self.assertEqual(list(folder.glob(".cargo-aside-*")), [])

    def test_a_link_out_of_cargos_folder_is_left_alone(self):
        folder, outside = self.shelled("chat", 3), self.root / "outside"
        (outside / "deps").mkdir(parents=True)
        (outside / ".cargo-lock").write_text("")
        (folder / "files/target/linked").symlink_to(outside)
        shutil.rmtree(folder / "files/target/debug/deps")
        (folder / "files/target/debug/deps").symlink_to(outside / "deps")
        self.w.sweep()
        self.assertTrue((outside / "deps").is_dir() and (outside / ".cargo-lock").exists() and (folder / "files/target/debug/deps").is_symlink())

    def test_a_test_in_an_archive_finds_its_layouts(self):
        for remeasured in (False, True):
            folder, _ = self.saved(self.filled(f"chat-{remeasured}".lower(), 0, remeasured))
            # What the overlay shows there: the archive's own files over the tip's.
            merged = self.root / f"merged-{remeasured}"
            shutil.copytree(self.w.TIPS / ("0" * 40) / "files/repo", merged)
            shutil.copytree(folder / "files/repo", merged, dirs_exist_ok=True)
            nsh = merged / "packages/nsh"
            shutil.copy(Path(__file__).resolve().parents[4] / "packages/nsh/tools/test-layouts/unpack.py", nsh / "tools/test-layouts")
            (nsh / ".nsh").mkdir(exist_ok=True)
            with patch.object(run, "NSH", nsh):
                run.restore_layouts([])
            layouts = {path.name: json.loads(path.read_text())["nodes"] for path in (nsh / "units/button").iterdir()}
            self.assertEqual(layouts, {"react.dark.layout.json": [1], "react.light.layout.json": [2] if remeasured else [1]})

    def test_a_broken_layout_archive_does_not_stop_the_update(self):
        for number, content in enumerate((b"broken", lzma.compress(b'["no layout"]\n'), lzma.compress(b'{"unit":1,"scheme":"dark"}\n'))):
            place = self.filled(f"chat-{number}", 0)
            (self.w.TIPS / ("0" * 40) / "files/repo" / self.w.ARCHIVE).write_bytes(content)
            folder, said = self.saved(place)
            self.assertEqual(len(self.left(folder)), 4)
            self.assertIn("Kept the previous place", said)

    def test_a_move_keeps_what_only_a_shell_made(self):
        place = self.filled("chat", 0)
        (place / "files/repo").mkdir(parents=True, exist_ok=True)
        (place / "files/repo/from-the-shell.txt").write_text("only here")
        self.w.Place(place, "chat").save(shell=True)
        (self.w.TIPS / ("1" * 40)).mkdir()
        (self.w.TIPS / ("1" * 40) / "tip.json").write_text("{}")
        self.main("chat", "advance", "1" * 40, "--keep-own-kit")
        kept = [*(self.w.ROOT / "saved/chat").glob("*/files/repo/from-the-shell.txt")]
        self.assertEqual([path.read_text() for path in kept], ["only here"])

    def test_the_update_deletes_outside_the_lock_of_all_copies(self):
        self.filled("chat", 0)
        (self.w.TIPS / ("1" * 40)).mkdir()
        (self.w.TIPS / ("1" * 40) / "tip.json").write_text("{}")
        free = []

        def discard(place):
            with self.w.build.locked(self.root / "publish.lock", fcntl.LOCK_EX | fcntl.LOCK_NB) as taken:
                free.append(bool(taken))
        with patch.object(self.w.Place, "discard", discard), patch.object(sys, "argv", ["worker.py", "chat", "advance", "1" * 40]):
            self.assertEqual(self.w.main(), 0)
        self.assertEqual(free, [True])


    def compiled(self, folder):
        return (folder / "files/build").exists()

    def test_with_little_disk_the_place_that_rested_longest_gives_its_output_up_first(self):
        places = [self.filled(name, idle) for name, idle in (("b", 1), ("a", 1.9), ("c", 0.5), ("used", 0.3), ("busy", 1.5))]
        frees = iter((60, 60, 70, 90))
        with patch.object(self.w.shutil, "disk_usage", lambda _: SimpleNamespace(free=next(frees) * 2**30)), (self.w.WORK / ".busy.lock").open("a") as lock, \
                contextlib.redirect_stderr(io.StringIO()):
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.w.drop_rested(lambda: self.w.shutil.disk_usage("").free >= 80 * 2**30)
        self.assertEqual([self.compiled(place) for place in places], [False, False, True, True, True])
        for self.free, used in ((70, True), (69, False)):  # 18 minutes are a rest only when it gets tight.
            with contextlib.redirect_stderr(io.StringIO()):
                self.w.sweep()
            self.assertEqual([self.compiled(place) for place in places], [False, False, False, used, False])

    def test_compiling_waits_for_disk_and_counts_what_others_were_promised(self):
        mine, asked, others = self.w.Place(self.make_place("mine"), "mine"), [], [dict(disk=8)]
        slept = []

        def sleep(_):
            slept.append(1)
            others.clear()
        with patch.object(self.w, "wait_for_memory", lambda kind, place, disk, enough: enough() and not asked.append((kind, disk))), patch.object(self.w.time, "sleep", sleep), \
                patch.object(self.w.line, "running", lambda: others), contextlib.redirect_stderr(io.StringIO()) as said:
            self.free = 59
            self.w.room(mine)
            (mine.folder / "files/build").mkdir(parents=True)
            self.free = 53
            self.w.room(mine)
        self.assertEqual((asked, len(slept)), ([("rust", 5), ("rust", 3)], 1))
        self.assertIn("4 GiB are missing", said.getvalue())

    def test_the_layer_of_a_landing_is_in_the_reserve_already(self):
        mine = self.w.Place(self.make_place("mine"), "mine")
        for free, running, starts in ((59, [dict(kind="seal", disk=14)], True), (58, [dict(kind="seal", disk=14)], False), (55, [dict(kind="seal", disk=0)], True), (67, [dict(kind="seal", disk=14), dict(kind="rust", disk=8)], True),
                                      (66, [dict(kind="seal", disk=14), dict(kind="rust", disk=8)], False), (59, [dict(kind="spec", disk=14)], True), (72, [dict(kind="seal", disk=14)] * 2, False)):
            self.free = free
            with patch.object(self.w, "wait_for_memory", return_value=True), patch.object(self.w.line, "running", lambda: running), \
                    patch.object(self.w, "drop_rested") as dropped, patch.object(self.w.time, "sleep", side_effect=InterruptedError), contextlib.redirect_stderr(io.StringIO()):
                with contextlib.suppress(InterruptedError):
                    self.w.room(mine)
            self.assertEqual(dropped.called, not starts, (free, running))

    def with_kinds(self, name, *kinds):
        """A copy with incremental output of (kind, crate, MiB), the oldest first."""
        place = self.w.Place(self.filled(name, 0), name)
        made = []
        for number, (kind, crate, size) in enumerate(kinds):
            made.append(place.folder / "files/build" / kind / "incremental" / crate)
            made[-1].mkdir(parents=True)
            (made[-1] / "s.o").write_bytes(b"x" * size * 2**20)
            os.utime(made[-1], (number, number))
            (made[-1].parents[1] / ".cargo-lock").touch()
        return place, made

    def test_a_copy_keeps_only_what_the_compiler_wrote_last(self):
        kinds = [("debug", "nsh_base-0aaaaaaaaaaaa", 3), ("wasm32-unknown-unknown/web", "nsh_base-0bbbbbbbbbbbb", 3), ("debug", "nsh_base-0cccccccccccc", 3),
                 ("debug", "notes", 9)]
        place, made = self.with_kinds("chat", *kinds)
        with patch.object(self.w, "INCREMENTAL", 7 / 1024), patch.object(self.w.Place, "holder", return_value=None):
            self.assertAlmostEqual(place.trim(), 3 / 1024, places=3)
            self.assertEqual(place.trim(), 0)
        self.assertEqual([path.exists() for path in made], [False, True, True, True])
        self.assertTrue((place.folder / "files/build/debug/a.o").exists())

    def test_a_mounted_copy_is_trimmed_through_its_mount(self):
        place, _ = self.with_kinds("chat", ("debug", "nsh_base-0aaaaaaaaaaaa", 2), ("debug", "nsh_base-0bbbbbbbbbbbb", 2))
        run, asked = subprocess.run, []
        with patch.object(self.w, "INCREMENTAL", 0), patch.object(self.w.Place, "holder", return_value=77), \
                patch.object(self.w.subprocess, "run", lambda command, **kw: run(command, **kw) if command[0] == "du" else asked.append(command) or SimpleNamespace(returncode=0)):
            place.trim()
        self.assertEqual(asked, [["sudo", "-n", "nsenter", "--mount=/proc/77/ns/mnt", "rm", "-rf", "--one-file-system",
                                  str(self.w.MOUNT / "build/debug/incremental/nsh_base-0aaaaaaaaaaaa")]])

    def test_whoever_waits_for_disk_trims_the_copies_in_use(self):
        kinds = [("debug", f"nsh_base-0{letter * 12}", 2) for letter in "ab"]
        (_, used), (_, busy), (_, outlived), (mine, own) = (self.with_kinds(name, *kinds) for name in ("used", "busy", "outlived", "mine"))
        self.free = 52
        with patch.object(self.w, "INCREMENTAL", 0), patch.object(self.w.Place, "holder", return_value=None), \
                patch.object(self.w, "at_work", lambda place: place.name == "outlived"), (self.w.WORK / ".busy.lock").open("a") as lock, \
                contextlib.redirect_stderr(io.StringIO()) as said:
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.w.trim_others(lambda: False, mine)
        self.assertEqual([path[0].exists() for path in (used, busy, outlived, own)], [False, True, True, True])
        self.assertIn("old incremental output of used", said.getvalue())

    def test_the_sweep_trims_copies_in_use_whatever_is_free(self):
        for self.free in (200, 70):
            _, made = self.with_kinds(f"used-{self.free}", ("debug", "nsh_base-0aaaaaaaaaaaa", 2), ("debug", "nsh_base-0bbbbbbbbbbbb", 2))
            with patch.object(self.w, "INCREMENTAL", 0), patch.object(self.w, "LEAST_INCREMENTAL", 0), patch.object(self.w.Place, "holder", return_value=None), \
                    patch.object(self.w, "at_work", return_value=False), contextlib.redirect_stderr(io.StringIO()):
                self.w.sweep()
            self.assertEqual([path.exists() for path in made], [False, True], "the crate that is being edited stays")

    def test_a_copy_over_the_cap_rests_shorter(self):
        for cap, left in ((4, True), (-1, False)):
            place = self.filled("engine", 0.3)
            with patch.object(self.w, "COPY_CAP", cap), contextlib.redirect_stderr(io.StringIO()):
                self.w.drop_rested(lambda: False)
            self.assertEqual(self.compiled(place), left)

    def test_finished_crates_count_for_what_a_copy_may_take(self):
        kinds = [("debug", f"nsh_base-0{letter * 12}", 2) for letter in "abcd"]
        for finished, left in ((0, 4), (4, 2), (20, 1)):
            place, made = self.with_kinds(f"chat-{finished}", *kinds)
            (place.folder / "files/build/debug/deps").mkdir(parents=True, exist_ok=True)
            (place.folder / "files/build/debug/deps/big.rlib").write_bytes(b"x" * finished * 2**20)
            limits = patch.multiple(self.w, INCREMENTAL=9 / 1024, COPY_CAP=9 / 1024, LEAST_INCREMENTAL=2.5 / 1024)
            with limits, patch.object(self.w.Place, "holder", return_value=None):
                place.trim()
            self.assertEqual([path.exists() for path in made], [False] * (4 - left) + [True] * left, finished)

    def test_each_tip_shares_once_with_those_on_the_same_layers(self):
        names = {letter * 40: layers for letter, layers in zip("abcde", ("x", "x", "y", "x", "x"))}
        for number, (name, layers) in enumerate(names.items()):
            (self.w.TIPS / name).mkdir(parents=True, exist_ok=True)
            (self.w.TIPS / name / "layers.json").write_text(layers)
            os.utime(self.w.TIPS / name / "layers.json", (number, number))
        asked, codes = [], [0, 1, 0, 0]
        def run(command, **_):
            at = command.index("--share")
            asked.append((Path(command[at + 1]).parent.name[0], [Path(path).parent.name[0] for path in command[at + 3:]]))
            return SimpleNamespace(returncode=codes.pop(0), stderr="gone")
        with patch.object(self.w.subprocess, "run", run), contextlib.redirect_stderr(io.StringIO()) as said:
            self.w.share_tips()
            self.w.share_tips()
            self.w.share_tips()
        self.assertEqual(asked, [("b", ["a"]), ("d", ["a", "b"]), ("e", ["a", "b"]), ("d", ["a", "b"])])
        self.assertIn("Could not share", said.getvalue())

    def test_a_copy_whose_change_has_landed_gives_its_output_up_at_once(self):
        text = b"landed"
        blob = hashlib.sha1(b"blob %d\0" % len(text) + text).hexdigest()
        def landed(*arguments):
            return "".join(f"100644 blob {blob}\t{path}\0" for path in arguments[arguments.index("--") + 1:] if path != "gone")
        names = dict(same={"a": text}, edited={"a": b"mine"}, more={"a": text, "gone": b"new"}, deleted={"gone": None}, whiteout={"gone": b"-----"}, probed={"a": text}, shell={"a": text}, busy={"a": text}, looked={"a": text}, untouched={})
        for name, files in names.items():
            folder = self.filled(name, 0)
            (folder / "changes.json").write_text(json.dumps(list(files)))
            for path, data in files.items():
                if data is not None:
                    (folder / "files/repo").mkdir(parents=True, exist_ok=True)
                    (folder / "files/repo" / path).write_bytes(data)
        self.w.Place(self.w.WORK / "shell", "shell").save(shell=True)
        with patch.object(self.w, "landed", landed), patch.object(self.w, "current_tip", lambda: "a" * 40), patch.object(self.w.Place, "stop"), \
                patch.object(self.w, "at_work", lambda place: place.name == "busy"), patch.object(self.w, "pages_run", lambda place: place.name == "looked"), \
                patch.object(self.w, "probing", lambda place: place.name == "probed"), patch.object(self.w.build, "is_deleted", lambda found: found.st_size == 5), \
                contextlib.redirect_stderr(io.StringIO()):
            self.w.drop_landed()
        kept = {name for name in names if (self.w.WORK / name / "files/build").exists()}
        self.assertEqual(kept, {"edited", "more", "shell", "busy", "looked", "probed", "untouched"})

    def test_a_copy_that_cannot_be_trimmed_ends_nobody_elses_command(self):
        mine, _ = self.with_kinds("mine")
        self.with_kinds("broken", ("debug", "nsh_base-0aaaaaaaaaaaa", 1))
        with patch.object(self.w.Place, "trim", side_effect=FileNotFoundError("gone")), patch.object(self.w, "at_work", return_value=False), \
                contextlib.redirect_stderr(io.StringIO()) as said:
            self.w.trim_others(lambda: False, mine)
        self.assertIn("Could not trim broken", said.getvalue())

    def test_a_new_engine_patch_asks_for_a_whole_compile(self):
        mine, asked = self.w.Place(self.filled("mine", 0), "mine"), []
        self.free = 90
        with patch.object(self.w, "wait_for_memory", lambda kind, place, disk, enough: not asked.append(disk)), patch.object(self.w.line, "running", list):
            self.w.room(mine)
            (mine.folder / "files/repo/packages/nsh/patches").mkdir()
            self.w.room(mine)
        self.assertEqual(asked, [3, 5])

    def test_a_landing_asks_for_a_small_layer_on_the_same_engine(self):
        package = self.root / "source/packages/nsh"
        (package / "ext").mkdir(parents=True)
        (package / "patches").mkdir()
        for name in ("nsh.json", "nsh-rust.lock", "ext/a.rs"):
            (package / name).write_text("1")
        self.w.build.KEYS.mkdir(parents=True, exist_ok=True)
        def room():
            return self.w.layer_room(self.root / "source")
        (package / "scripts").mkdir()
        (package / "scripts/nsh").write_text("1")
        self.assertEqual(room(), 14)
        files = self.w.build.rust_files(self.root / "source")
        key = self.w.build.KEYS / self.w.build.rust_key(files)
        def compiled(*steps):
            key.write_text(json.dumps(dict(layers=["a"], steps=steps, files=files)))
        compiled("check", "package", "test")
        self.assertEqual(room(), 14)  # Its layer is gone.
        (self.w.build.LAYERS / "a/files").mkdir(parents=True)
        (package / "ext/a.rs").write_text("2")
        compiled("check")
        self.assertEqual(room(), 14)  # A build that failed.
        compiled("check", "package", "test")
        self.assertEqual(room(), 8)
        with patch.dict(self.w.build.PROFILE, OTHER="1"):
            self.assertEqual(room(), 14)
        for name in ("nsh-rust.lock", "nsh.json", "scripts/nsh"):
            (package / name).write_text("2")
            self.assertEqual(room(), 14, name)
            (package / name).write_text("1")

    def test_an_archive_keeps_no_pages(self):
        place = self.filled("a", 1)
        for path in ("site/index.html", "files/repo/packages/nsh/.nsh/rust-describe/web-runtime/nsh-browser.wasm"):
            (place / path).parent.mkdir(parents=True)
            (place / path).write_text("x")
        linked, tip = self.filled("b", 1), self.root / "a-tip"
        (tip / "web-runtime").mkdir(parents=True)
        (linked / "files/repo/packages/nsh/.nsh/rust-describe").symlink_to(tip)
        self.saved(linked)
        self.assertTrue((tip / "web-runtime").exists())
        folder, _ = self.saved(place)
        self.assertEqual([(folder / name).exists() for name in ("site", "files/repo/packages/nsh/.nsh/rust-describe/web-runtime", "files/repo/edited.ts")], [False, False, True])

    def test_an_old_archive_keeps_no_sources_of_engines_but_where_somebody_wrote(self):
        old, late, read = self.make("a", 4, shell=True), self.make("b", 2, shell=True), self.make("c", 9, shell=True, used=1)
        mounted, broken = self.make("d", 4, shell=True), self.make("e", 4, shell=True)
        engine, hashes = "files/nsh/nsh-patched-0.9.0", [letter * 64 for letter in "abcdefgh"]
        script = [f"{engine}/{hashes[0]}", f"files/nsh/opencode-rune-patched/{hashes[0]}"]
        others = [f"{engine}/current", "files/nsh/mine-patched/notes", *(f"{engine}/{name}" for name in hashes[1:])]
        for archive in (old, late, read, mounted, broken):
            for tree in (*script, *others):
                (archive / tree / "crates/core").mkdir(parents=True)
                (archive / tree / "crates/core/lib.rs").write_text("x")
        outside = self.root / "outside" / hashes[0]
        outside.mkdir(parents=True)
        (outside / "a").write_text("x")
        (old / "files/nsh/linked-patched").symlink_to(outside.parent)
        before = {path: path.stat().st_mtime for path in old.rglob("*")}
        shutil.rmtree(old / others[8] / "crates")
        time.sleep(1.2)
        edited, added, removed, moved, below, marked, _ = (old / tree / "crates/core" for tree in others[2:])
        (edited / "lib.rs").write_text("mine")
        os.utime(edited / "lib.rs", (before[edited / "lib.rs"],) * 2)  # As a copy that keeps the time does.
        # The overlay brings one file of the tip's tree up when it is edited, with its folders and their times.
        tree = below.parents[1]
        shutil.rmtree(tree)
        below.mkdir(parents=True)
        (below / "lib.rs").write_text("mine")
        for folder in (below, below.parent, tree):
            os.utime(folder, (before[folder],) * 2)
        for path in (marked.parents[1], *marked.parents[1].rglob("*")):
            path.chmod(0o700)  # Gives everything one new time.
        (added / "notes").write_text("mine")
        (removed / "lib.rs").unlink()
        (moved / "lib.rs").rename(moved / "other.rs")
        there = lambda archive: {tree for tree in (*script, *others) if (archive / tree).exists()}
        def walk(tree, onerror, real=os.walk):
            yield from real(tree)
            if broken in Path(tree).parents:
                onerror(PermissionError())
        with patch.object(self.w, "MAKES_SOURCES", 1), patch.object(self.w.Place, "holder", lambda place: place.folder == mounted), patch.object(self.w.os, "walk", walk):
            self.w.sweep()
        self.assertEqual(there(old), set(others))
        for archive in (late, read, mounted, broken):
            self.assertEqual(there(archive), {*script, *others})
        self.assertTrue((outside / "a").exists())
        with patch.object(self.w, "MAKES_SOURCES", 0):
            self.w.sweep()
        self.assertEqual(there(mounted), {*script, *others}, "even the script takes some time")

    def test_compiling_takes_the_disk_of_a_place_at_rest_and_gives_up_in_the_end(self):
        rested, mine = self.filled("rested", 1), self.w.Place(self.make_place("mine"), "mine")
        self.free = 52
        clock = [time.time()]
        with patch.object(self.w, "wait_for_memory"), patch.object(self.w.time, "sleep", lambda _: clock.append(clock[-1] + 400)), \
                patch.object(self.w.line, "running", list), patch.object(self.w.time, "time", lambda: clock[-1]), \
                contextlib.redirect_stderr(io.StringIO()) as said, self.assertRaises(SystemExit) as stopped:
            self.w.room(mine)
        self.assertEqual((stopped.exception.code, self.compiled(rested)), (self.w.NO_ROOM, False))
        self.assertIn("3 GiB are missing after 15 minutes", said.getvalue())

    def test_whoever_waited_for_memory_looks_at_the_disk_again(self):
        mine, frees = self.w.Place(self.make_place("mine"), "mine"), iter((60, 52, 60, 60))
        place_in_line = []

        def enter(kind, place, disk, enough):
            place_in_line.append(enough())
            return place_in_line[-1]
        with patch.object(self.w, "wait_for_memory", enter), patch.object(self.w.line, "running", list), \
                patch.object(self.w.shutil, "disk_usage", lambda _: SimpleNamespace(free=next(frees) * 2**30)):
            self.w.room(mine)
        self.assertEqual(place_in_line, [False, True])

    def test_open_pages_keep_their_place(self):
        shown = self.filled("shown", 1)
        self.free = 60
        with patch.object(self.w, "pages_run", return_value=True), contextlib.redirect_stderr(io.StringIO()):
            self.w.sweep()
        self.assertTrue(self.compiled(shown))

    def main(self, *arguments):
        with patch.object(sys, "argv", ["worker.py", *arguments]):
            self.assertEqual(self.w.main(), 0)

    def test_after_a_landing_only_what_a_shell_left_is_kept(self):
        plain, shell, own = self.filled("plain", 0), self.filled("shell", 0, shell=True), self.filled("shell_ownkit", 0)
        for name in ("plain", "shell"):
            self.main(name, "close", "--landed")
        self.assertEqual([plain.exists(), shell.exists(), own.exists()], [False, False, True])
        self.assertEqual([len(list((self.root / "saved" / name).glob("*"))) for name in ("plain", "shell")], [0, 1])

    def test_a_move_to_landed_rust_keeps_the_own_kit(self):
        own, tip = self.filled("chat_ownkit", 0), "1" * 40
        self.filled("chat", 0)
        (self.w.TIPS / tip).mkdir()
        (self.w.TIPS / tip / "tip.json").write_text("{}")
        self.main("chat", "advance", tip, "--keep-own-kit")
        self.assertEqual((own.exists(), (self.w.WORK / "chat").exists()), (True, False))

    def make_place(self, name):
        folder = self.w.WORK / name
        folder.mkdir(parents=True)
        return folder

    def test_a_place_of_one_command_goes_an_hour_after_its_client(self):
        names = [f"{kind}_{'a' * 32}" for kind in ("pair", "recapture", "before", "bisect", "replay")]
        gone = [self.filled(name, 1.1) for name in names]
        kept = [self.filled("pair_" + "b" * 32, 0.9), self.filled("chat", 1.1), self.filled("before_" + "b" * 32, 5)]
        (kept[0] / "state.json").write_text(json.dumps({"tip": "0" * 40, "reference": kept[2].name}))
        with contextlib.redirect_stderr(io.StringIO()):
            self.w.sweep()
        self.assertEqual([folder.exists() for folder in (*gone, *kept)], [False] * 5 + [True] * 3)


class SkippedRecordTests(unittest.TestCase):
    def setUp(self):
        test_ownkit.OwnKit.setUp(self)
        self.w = test_ownkit.worker(self.root / "kit")
        (self.root / "test-results").mkdir(exist_ok=True)

    def queue(self, *jobs):
        for number, (name, previous, attempts) in enumerate(jobs):
            folder = self.w.TIPS / (name * 40)
            folder.mkdir(parents=True)
            (folder / "record.json").write_text(json.dumps({"previous": previous * 40, "queued": number, "attempts": attempts}))

    def left(self):
        return {path.parent.name[0]: json.loads(path.read_text())["previous"][0] for path in self.w.TIPS.glob("*/record.json")}

    def test_the_newest_tip_takes_over_the_changes_of_those_that_never_started(self):
        self.queue(("b", "a", 1), ("c", "b", 0), ("d", "c", 0), ("e", "d", 0))
        self.w.skip_superseded()
        self.assertEqual(self.left(), {"b": "a", "e": "b"})
        self.assertEqual((self.w.TIPS / ("c" * 40) / "skipped").read_text(), "e" * 40)
        self.w.skip_superseded()
        self.assertEqual(self.left(), {"b": "a", "e": "b"})

    def test_started_records_and_those_with_a_first_stage_stay(self):
        self.queue(("b", "a", 0), ("c", "b", 2), ("d", "c", 0))
        self.w.baseline("b" * 40).touch()
        self.w.skip_superseded()
        self.assertEqual(self.left(), {"b": "a", "c": "b", "d": "c"})

    def test_an_interrupted_skip_is_finished_later(self):
        self.queue(("b", "a", 0), ("c", "a", 0))
        self.w.skip_superseded()
        self.assertEqual(self.left(), {"c": "a"})


if __name__ == "__main__":
    unittest.main()
