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

        for change in (patch.object(self.w, "stop_unit", lambda *_: None), patch.object(self.w.build, "clean_up", lambda: self.cleaned.append(1)),
                       patch.object(self.w.subprocess, "run", run)):
            change.start()
            self.addCleanup(change.stop)
        self.cleaned = []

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
        with contextlib.redirect_stdout(io.StringIO()) as out, contextlib.redirect_stderr(io.StringIO()) as said:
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

    def test_the_update_deletes_outside_the_lock_of_all_copies(self):
        self.filled("chat", 0)
        (self.w.TIPS / "current").write_text("1" * 40)
        free = []

        def discard(place):
            with self.w.build.locked(self.root / "publish.lock", fcntl.LOCK_EX | fcntl.LOCK_NB) as taken:
                free.append(bool(taken))
        with patch.object(self.w.Place, "discard", discard), patch.object(sys, "argv", ["worker.py", "chat", "advance", "1" * 40]):
            self.assertEqual(self.w.main(), 0)
        self.assertEqual(free, [True])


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
