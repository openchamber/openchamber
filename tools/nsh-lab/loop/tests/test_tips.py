import contextlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import test_ownkit

LAST, NEXT = "a" * 40, "b" * 40


class TipTests(unittest.TestCase):
    """Files that sealed tips share."""

    def setUp(self):
        test_ownkit.OwnKit.setUp(self)
        self.w = test_ownkit.worker(self.root / "kit")
        self.last, self.stage = self.w.TIPS / LAST, self.w.TIPS / f".{NEXT}"

    def put(self, tip, path, text, time=1000, mode=0o644):
        file = tip / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text)
        file.chmod(mode)
        os.utime(file, (time, time))
        return file

    def both(self, path, last=("same", 1000), new=("same", 2000)):
        return self.put(self.last, path, *last), self.put(self.stage, path, *new)

    def share(self):
        return self.w.share(self.last, self.stage)

    def test_the_react_build_of_a_base_is_the_one_its_package_names(self):
        """Else a base would quietly be built in another way than the package builds it."""
        web = (Path(__file__).resolve().parents[4] / "packages/web/package.json").read_text()
        self.assertIn(self.w.REACT_BUILD, web)

    def test_the_built_react_page_is_kept_only_while_nothing_it_is_made_of_changed(self):
        git = ["git", "-C", str(self.root / "repo"), "-c", "user.name=t", "-c", "user.email=t@t"]
        subprocess.run(["git", "init", "-q", str(self.root / "repo")], check=True)

        def commit(path, text):
            file = self.root / "repo" / path
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(text)
            subprocess.run([*git, "add", "-A"], check=True)
            subprocess.run([*git, "commit", "-qm", path], check=True)
            return subprocess.check_output([*git, "rev-parse", "HEAD"], text=True).strip()

        last = commit("postcss.config.js", "one")
        self.put(self.w.TIPS / last, "files/repo/packages/web/dist/index.html", "page")
        (self.w.TIPS / "current").write_text(last)
        for path, kept in (("packages/nsh/a.ts", True), ("postcss.config.js", False)):
            stage = self.w.TIPS / f".{path.replace('/', '_')}"
            self.w.reuse(git, commit(path, "two"), stage)
            self.assertEqual((stage / "files/repo/packages/web/dist/index.html").exists(), kept, path)
            subprocess.run([*git, "reset", "-q", "--hard", last], check=True)

    def test_an_equal_file_is_shared_with_the_older_time(self):
        old, new = self.both("files/repo/a.rs")
        self.assertGreater(self.share(), 0)
        self.assertTrue(new.samefile(old))
        self.assertEqual(new.stat().st_mtime, 1000)
        self.assertEqual([path.name for path in new.parent.iterdir()], ["a.rs"])
        self.assertEqual(self.share(), 0)

    def test_what_differs_keeps_its_own_file(self):
        pairs = [self.both("files/repo/text", ("aaaa", 1000), ("bbbb", 1000)), self.both("files/repo/mode", new=("same", 2000, 0o755)),
                 self.both("files/repo/newer", ("same", 3000), ("same", 2000)), self.both("files/repo/empty", ("", 1000), ("", 2000))]
        links = [self.stage / "files/repo/link", self.last / "files/repo/link"]
        for link in links:
            link.symlink_to("text")
        self.put(self.stage, "files/new/only-here", "x")
        times = [new.stat().st_mtime for _, new in pairs]
        self.assertEqual(self.share(), 0)
        self.assertEqual([new.samefile(old) for old, new in pairs], [False] * 4)
        self.assertEqual([new.stat().st_mtime for _, new in pairs], times)
        self.assertTrue(links[0].is_symlink())

    def test_a_tips_own_notes_and_cargos_output_stay_apart(self):
        apart = [self.both(path) for path in ("lock", "layers.json", "files/build/debug/dep", "files/target/debug/dep")]
        shared = [self.both(path) for path in ("site/build/a.js", "files/repo/build/a.js", "template/target/a.js")]
        self.share()
        self.assertEqual([new.samefile(old) for old, new in apart], [False] * 4)
        self.assertEqual([new.samefile(old) for old, new in shared], [True] * 3)

    def test_a_record_starts_when_authors_do_not_wait_or_the_last_one_is_old(self):
        w = self.w
        last = w.baseline(LAST)
        self.assertTrue(w.time_for_record(), "there is none yet")
        self.put(w.ROOT, last.relative_to(w.ROOT), "", time.time() - 3600)
        log = self.root / "waits.jsonl"

        def after(*rows, waiting=()):
            log.write_text("".join(json.dumps(dict(dict(t=time.time() - 60, kind="pair", place="chat", waited=40), **row)) + "\n" for row in rows))
            with patch.object(w.line, "log", log), patch.object(w.line, "tickets", lambda: [("one", row) for row in waiting]):
                return w.time_for_record()
        self.assertTrue(after(dict(waited=20), dict(t=time.time() - 1000), dict(place="replay_1"), dict(place="test_1"), dict(kind="seal"), dict(kind="record")))
        self.assertFalse(after({}))
        log.rename(self.root / "waits-old.jsonl")
        self.assertFalse(after(), "the log was replaced a moment ago")
        (self.root / "waits-old.jsonl").unlink()
        self.assertFalse(after(waiting=[dict(rank=0, since=time.time() - 40)]))
        self.assertTrue(after(waiting=[dict(rank=0, since=time.time() - 5), dict(rank=0, place="test_1", since=time.time() - 900), dict(rank=1, since=time.time() - 900)]))
        os.utime(last, (time.time() - 4 * 3600,) * 2)
        self.assertTrue(after({}))
        crowd = [dict(rank=0, since=time.time() - 40)] * 3
        self.assertTrue(after({}, waiting=crowd[1:]), "few wait")
        self.assertFalse(after(waiting=crowd), "it would take the memory that they wait for")
        os.utime(last, (time.time() - 7 * 3600,) * 2)
        self.assertTrue(after(waiting=crowd), "a day without a record is worse")

    def test_a_base_says_what_it_is_at_while_it_is_being_made(self):
        w = self.w
        self.assertIsNone(w.being_made())
        with w.build.locked(w.ROOT / "seal.lock"):
            self.assertEqual(w.being_made()["step"], "its start")
            w.now_at(NEXT, "React")
            made = w.being_made()
            self.assertEqual((made["commit"], made["step"], made["seconds"] < 5), (NEXT, "React", True))
        self.assertIsNone(w.being_made(), "one that was killed leaves its note behind")

    def test_a_record_that_has_to_wait_leaves_its_task(self):
        w, task = self.w, self.w.TIPS / NEXT / "record.json"
        with patch.object(w.shutil, "disk_usage", lambda _: SimpleNamespace(free=100 * 2**30)), patch.object(w, "unit") as unit, \
                patch.object(w.subprocess, "run", lambda *_, **__: SimpleNamespace(returncode=3)):
            for attempts, ready, started in ((0, False, 0), (1, False, 1), (0, True, 1)):
                self.put(w.TIPS, f"{NEXT}/record.json", json.dumps(dict(previous=LAST, queued=1, attempts=attempts)))
                unit.reset_mock()
                with patch.object(w, "time_for_record", lambda: ready):
                    w.schedule_record()
                self.assertEqual((unit.call_count, task.exists()), (started, True))

    def test_the_clean_base_answers_a_file_once_for_all_copies(self):
        runs = []
        def clean_run(place, tip, missing):
            runs.append(sorted(missing))
            if "broken" in missing:
                sys.exit("no room")
            return {file: dict(results=[], **({"seen": [[5, []]]} if row["flaky"] else {})) for file, row in missing.items() if file != "lost"}
        def ask(name, **files):
            place, report = self.w.Place(self.w.WORK / name, name), self.root / name
            place.folder.mkdir(parents=True), report.mkdir()
            place.save(tip=LAST, tree="t")
            (report / "ask.json").write_text(json.dumps({file: dict(flaky=flaky, results=[]) for file, flaky in files.items()}))
            self.w.clean_answers(place, report)
            return sorted(json.loads((place.folder / "answers.json").read_text()))
        with patch.object(self.w, "clean_run", clean_run), patch.object(self.w.line, "leave"), \
                contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(ask("one", a=False, lost=False), ["a"])
            # A lost file is no answer, and one clean run is none for a file that races.
            self.assertEqual(ask("two", a=False, b=True, lost=False), ["a", "b"])
            self.assertEqual(ask("three", a=True, b=False), ["a", "b"])
            self.assertEqual(ask("four", a=True, broken=False), ["a"])
            # A long question goes in parts. The part that broke off costs no earlier answer, and the next try asks only for the rest.
            with patch.object(self.w, "ASKED_AT_ONCE", 2):
                self.assertEqual(ask("five", b1=False, b2=False, broken=False, c=False, d=False), ["b1", "b2"])
                self.assertEqual(ask("six", b1=False, b2=False, c=False, d=False), ["b1", "b2", "c", "d"])
        self.assertEqual(runs, [["a", "lost"], ["b", "lost"], ["a"], ["broken"], ["b1", "b2"], ["broken", "c"], ["c", "d"]])
        self.assertEqual([(self.root / name / "broken").exists() for name in ("one", "two", "three", "five", "six")], [True, True, False, True, False], "what passed counts in the next run")

    def test_an_answer_cut_short_counts_only_for_the_failures_it_shows(self):
        kept, _ = self.w.kept_answers(LAST, ["a"])
        kept["a"].write_text(json.dumps(dict(results=[], seen=[[1, []]], short=True, shows=["x", "y"])))
        for question, there in ((dict(flaky=True, signs=["x"]), True), (dict(flaky=True, signs=["x", "z"]), False), (dict(flaky=False, signs=["z"]), False),
                                (dict(flaky=True), False)):  # A checkout from before names no failures.
            self.assertEqual("a" in self.w.kept_answers(LAST, {"a": question})[1], there, question)

    def test_an_author_at_work_gets_the_answers_that_are_there_and_the_others_with_the_next_run(self):
        w, runs = self.w, []
        def clean_run(place, tip, missing, holder):
            runs.append((sorted(missing), holder.name == w.clean_name(place), place.reserved if hasattr(place, "reserved") else None))
            return {file: dict(results=[]) for file in missing if file != "mute"}
        place, report = w.Place(w.WORK / "chat", "chat"), self.root / "report"
        place.folder.mkdir(parents=True), report.mkdir()
        place.save(tip=LAST, tree="t")
        def ask(*files):
            (report / "ask.json").write_text(json.dumps({file: dict(flaky=False, results=[]) for file in files}))
            return w.answers_so_far(place, report), sorted(json.loads((place.folder / "answers.json").read_text()))
        self.put(self.last, "tip.json", "{}")
        with patch.object(w, "clean_run", clean_run), patch.object(w, "unit") as unit, contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(ask("a", "b"), ((["a", "b"], []), []))
            name, *_, asks, copy = unit.call_args[0]
            self.assertEqual((name, asks, copy), (f"{place.unit}_asking", "--ask-clean", "chat"))
            unit.side_effect = w.subprocess.CalledProcessError(1, "it still works on the last ones")
            with patch.object(w.time, "sleep"):
                self.assertEqual(ask("a", "c", "mute"), ((["a", "c", "mute"], []), []))
            shutil.rmtree(place.folder)  # The author may close the copy meanwhile.
            w.ask_clean(copy)
            place.folder.mkdir()
            place.save(tip=LAST, tree="t")
            unit.reset_mock(side_effect=True)
            self.assertEqual(ask("a", "c", "mute"), ((["mute"], ["mute"]), ["a", "c"]))
            unit.reset_mock()
            self.assertEqual(ask("a", "b"), (([], []), ["a", "b"]))
            unit.assert_not_called()
        self.assertEqual(runs, [(["a", "b", "c", "mute"], True, None)])

    def test_the_time_of_a_folder_stays(self):
        _, new = self.both("files/repo/a")
        os.utime(new.parent, (1500, 1500))
        self.share()
        self.assertEqual(new.parent.stat().st_mtime, 1500)

    def test_a_shared_file_outlives_the_older_tip(self):
        _, new = self.both("files/repo/a")
        self.share()
        shutil.rmtree(self.last)
        self.assertEqual((new.read_text(), new.stat().st_nlink), ("same", 1))

    def test_the_type_checkers_records_keep_their_own_time(self):
        old, new = self.both("files/repo/packages/ui/.tsbuild/build.tsbuildinfo")
        self.share()
        self.assertFalse(new.samefile(old))
        self.assertEqual(new.stat().st_mtime, 2000)

    def mounts(self, *folders):
        """The shell scripts that mount these places."""
        scripts = []
        for name, value in {"unit": lambda *command: scripts.append(command[command.index("-c") + 1]), "stop_unit": lambda *_: None, "wait_for": lambda *_: None}.items():
            setattr(self.w, name, value)
        for folder in folders:
            place = self.w.Place(folder, folder.name)
            folder.mkdir(parents=True, exist_ok=True)
            place.save(below=[])
            place.mount()
        return scripts

    def test_places_see_the_tips_read_only_and_a_seal_does_not(self):
        chat, own, seal = self.mounts(self.w.WORK / "chat", self.w.WORK / "chat_ownkit", self.stage)
        self.assertIn(f"remount,bind,ro {self.w.TIPS} ", chat)
        self.assertIn(f"remount,bind,ro {self.root} ", own)
        self.assertNotIn("remount", seal)

    def test_a_place_mounted_before_the_guard_is_mounted_again(self):
        chat = self.w.WORK / "chat"
        for guarded, times in ((True, 0), (False, 1)):
            stopped = []
            with patch.object(self.w.Place, "holder", lambda place: 1), patch.object(self.w.Place, "guarded", lambda place, guarded=guarded: guarded), \
                    patch.object(self.w.Place, "stop", lambda place, stopped=stopped: stopped.append(place.name)):
                self.assertEqual((len(self.mounts(chat)), stopped), (times, ["chat"] * times))
                self.assertEqual(self.w.unguarded(), ["chat"] * times)

    def seal(self, fail_while_sharing=False, how="seal", broken=False):
        """The real seal() around a made-up build. Returns what root was asked to do, in order."""
        w, stage, asked, real, popen = self.w, self.stage, [], subprocess.run, subprocess.Popen

        def run(command, **how):
            if command[0] == str(w.BUILD):
                asked.append("build")
                if broken:
                    raise subprocess.CalledProcessError(1, command)
                self.put(stage, "files/repo/a.rs", "same", 2000)
                self.put(stage, f"out/{w.APP}/index.html", "page", 2000)
                (stage / "layers.json").write_text("[]")
            elif command[0] == "git":
                return subprocess.CompletedProcess(command, 1, b"tree")
            elif "--share" in command:
                asked.append(("share", (stage / "built").exists()))
                if fail_while_sharing:
                    w.share(self.last, stage)
                    raise KeyboardInterrupt
                w.share(*map(w.Path, command[command.index("--share") + 1:]))
            elif "chown" in command:
                asked.append(("chown", [w.Path(part).name for part in command[3:5]]))
            elif command[0] != "tar":
                return real([part for part in command if part not in ("sudo", "-n", "--one-file-system")], **how)
            return subprocess.CompletedProcess(command, 0)

        w.build.KEYS.mkdir(parents=True, exist_ok=True)
        patches = []
        try:
            for target, name, value in ((w.subprocess, "run", run), (w.subprocess, "Popen", lambda command, *a, **how: SimpleNamespace(stdout=None) if "archive" in command else popen(command, *a, **how)), (w, "stop_unit", lambda *_: None),
                                        (w, "rust_of", lambda _: "rust"), (w, "has_runner", lambda _: False), (w, "wait_for_ahead", lambda _: None), (w, "schedule_record", lambda: None), (w.line, "enter", lambda *_, **__: None), (w.Place, "mount", lambda _: None),
                                        (w.Place, "stop", lambda _: None), (w.Place, "quiet", lambda place, name, *_: name == "template" and self.put(stage, "template/a.js", "chunk", 2000) and 0)):
                patches.append(patch.object(target, name, value))
                patches[-1].start()
            getattr(w, how)(NEXT)
        finally:
            for change in reversed(patches):
                change.stop()
        return asked

    def published(self):
        old = self.put(self.last, "files/repo/a.rs", "same")
        (self.w.TIPS / "current").write_text(LAST)
        (self.w.WORK / "keeps").mkdir(parents=True)
        (self.w.WORK / "keeps/state.json").write_text(json.dumps({"tip": LAST}))
        return old

    def test_a_seal_shares_last_and_leaves_no_way_to_go_on_in_its_stage(self):
        old = self.published()
        self.assertEqual(self.seal(), ["build", ("chown", ["site", "template"]), ("share", False)])
        self.assertTrue((self.w.TIPS / NEXT / "files/repo/a.rs").samefile(old))
        self.assertEqual((self.w.current_tip(), self.stage.exists()), (NEXT, False))

    def test_a_seal_that_died_while_sharing_starts_from_nothing(self):
        old = self.published()
        with patch.object(self.w.contextlib, "ExitStack", Killed), self.assertRaises(KeyboardInterrupt):
            self.seal(fail_while_sharing=True)
        self.assertTrue((self.stage / "files/repo/a.rs").samefile(old))
        self.assertEqual(self.seal()[0], "build")
        self.assertEqual((old.read_text(), old.stat().st_mtime), ("same", 1000))
        self.assertTrue((self.w.TIPS / NEXT / "files/repo/a.rs").samefile(old))

    def test_nothing_is_shared_while_an_older_mount_can_write_into_tips(self):
        old = self.published()
        with patch.object(self.w, "unguarded", lambda: ["chat"]):
            self.assertEqual(self.seal(), ["build", ("chown", ["site", "template"])])
        self.assertFalse((self.w.TIPS / NEXT / "files/repo/a.rs").samefile(old))

    def test_the_first_seal_of_a_server_has_nothing_to_share_with(self):
        self.assertEqual(self.seal(), ["build", ("chown", ["site", "template"])])
        self.assertEqual(self.w.current_tip(), NEXT)

    def test_a_rehearsal_tells_whether_a_tip_can_be_made_and_leaves_nothing(self):
        self.published()
        self.stage, said = self.w.REHEARSAL, io.StringIO()
        self.put(self.stage, "left", "by one that was broken off")
        with contextlib.redirect_stdout(said):
            self.assertEqual(self.seal(how="rehearse")[0], "build")
            for killed in (True, False):
                with patch.object(self.w, "killed_here", lambda killed=killed: killed), self.assertRaises(subprocess.CalledProcessError):
                    print(f"killed {killed}")
                    self.seal(how="rehearse", broken=True)
        fine, memory, broken = re.split("killed (?:True|False)", said.getvalue())
        self.assertIn(f"\nA base of {NEXT} can be prepared\n", fine)
        self.assertEqual(["This change breaks" in part for part in (fine, memory, broken)], [False, False, True])
        self.assertEqual((self.w.current_tip(), self.stage.exists(), (self.w.TIPS / NEXT).exists()), (LAST, False, False))

    def test_failed_tries_are_counted_until_one_works(self):
        self.published()
        for tries in (1, 2):
            with self.assertRaises(subprocess.CalledProcessError):
                self.seal(broken=True)
            self.assertEqual(json.loads((self.w.ROOT / "seal-failed.json").read_text())["tries"], tries)
        self.seal()
        self.assertFalse((self.w.ROOT / "seal-failed.json").exists())


class RefitTests(unittest.TestCase):
    """A tip made from the last one, with real Git and without a compiler."""

    def setUp(self):
        TipTests.setUp(self)
        self.git = ["git", "-C", str(self.w.LAND / "repo"), "-c", "user.name=t", "-c", "user.email=t@t"]
        (self.w.LAND / "repo").mkdir(parents=True, exist_ok=True)
        subprocess.run([*self.git, "init", "-q"], check=True)

    def commit(self, **files):
        for name, text in files.items():
            path = self.w.LAND / "repo" / name.replace("__", "/")
            path.parent.mkdir(parents=True, exist_ok=True)
            path.unlink(missing_ok=True) if text is None else path.write_text(text)
        subprocess.run([*self.git, "add", "-A"], check=True)
        subprocess.run([*self.git, "commit", "-qm", "x"], check=True)
        return subprocess.run([*self.git, "rev-parse", "HEAD"], stdout=subprocess.PIPE, check=True).stdout.decode().strip()

    def test_only_what_nobody_compiles_is_plain(self):
        first = self.commit(**{"a": "1"})
        for path, plain in (("packages/nsh/src/app/a.tsx", True), ("packages/nsh/units/a/react.json", True), ("packages/nsh/tests/fixtures/a.png", True), ("tools/nsh-lab/loop/worker.py", True),
                            ("packages/nsh/ext/openchamber-native/DOCUMENTATION.md", True), ("packages/nsh/ext/openchamber-native/src/lib.rs", False), ("packages/nsh/patches/nsh/a.patch", False),
                            ("packages/nsh/patches/nsh/a.d.ts", False), ("packages/nsh/nsh.json", False), ("packages/nsh/package.json", False), ("bun.lock", False), ("packages/ui/src/a.ts", False),
                            ("packages/nsh/src/icon.png", False), ("packages/nsh/tools/i18n/codegen.mjs", False), ("packages/nsh/scripts/nsh", False), ("scripts/design/shots.mjs", False), ("scripts/reference/unit-dump.mjs", True), ("scripts/build.mjs", False)):
            with self.subTest(path):
                self.assertEqual(self.w.plain_changes(self.git, first, self.commit(**{path: str(time.time_ns())})) is not None, plain)
                subprocess.run([*self.git, "reset", "-q", "--hard", first], check=True)

    def test_a_tip_takes_what_landed_and_leaves_the_last_one_alone(self):
        w, src = self.w, "packages/nsh/src/"
        first = self.commit(**{src + "same.ts": "same", src + "old.ts": "old", src + "gone/away.ts": "gone"})
        last, real, bundles = w.TIPS / first, subprocess.run, []
        (last / "files/repo").mkdir(parents=True)
        subprocess.run(["cp", "-R", str(w.LAND / "repo/packages"), str(last / "files/repo/")], check=True)
        (last / "site/r00000000001").mkdir(parents=True)
        (last / "site/r00000000001/bundle.js").write_text("old")
        page = {"code": "r00000000001/bundle.js", "chunks": {}, "nativeExports": {"nsh": ["View"]}, "assets": {"src/a.svg": "a"}}
        (last / "site/index.html").write_text(f'<script id="nsh-app">{json.dumps(page)}</script>')
        (last / "layers.json").write_text('["base"]')
        (w.TIPS / "current").write_text(first)
        second = self.commit(**{src + "old.ts": "new", src + "gone/away.ts": None, src + "deep/fresh.ts": "fresh"})
        stage = w.TIPS / f".{second}"

        def run(command, **how):
            command = [part for part in command if part not in ("sudo", "-n", "--one-file-system", "--reflink=auto")]
            if command[:2] == ["cp", "-al"] and sys.platform == "darwin":
                command[1] = "-a"
            return real(command, **how)

        def quiet(place, name, script, *_):
            if name == "take":
                script = script.replace("find ", "true ").replace("sort -zu", "sort -u").replace("dirname -z", "true")
                script = script.replace("xargs -0r rmdir -p --ignore-fail-on-non-empty", "xargs -0 true").replace("xargs -0r rm", "xargs -0 rm").replace("rsync -rlpt --ignore-times --force", "rsync -rlpt --ignore-times")
                real(["bash", "-c", script], cwd=stage / "files/repo", check=True)
            elif name == "gates":
                (place.folder / "logs").mkdir(exist_ok=True)
                (place.folder / "logs/gates.log").write_text('{"entry": [], "chunks": {}}')
            elif name != "early":
                bundles.append(script)
                output = stage / "site" / script.split(f"{stage}/site/")[1].split()[0]
                output.mkdir()
                (output / "bundle.js").write_text(bundle["code"])
                (output / "bundle.json").write_text(json.dumps({"chunks": [], "nativeExports": {"nsh": bundle["names"]}, "watchFiles": bundle["watched"]}))
            return 0

        good = {"code": "old", "names": ["View"], "watched": ["/repo/packages/nsh/src/a.svg", "/repo/packages/nsh/src/old.ts"]}
        with patch.object(w.subprocess, "run", run), patch.object(w.Place, "quiet", quiet), patch.object(w.Place, "mount", lambda _: None), \
                patch.object(w.Place, "close", lambda place: shutil.rmtree(place.folder)), patch.object(w, "template", lambda *_: None), \
                patch.object(w.line, "enter", lambda *_, **__: None), patch.object(w, "publish", lambda site, *_: None), tempfile.TemporaryDirectory() as source:
            # The last tip's package lacks an export, a tag or a picture that the new code uses.
            for more in ({"names": ["View", "Carousel"]}, {"code": 'element("shader")'}, {"watched": ["/repo/packages/nsh/src/new.svg"]}):
                with self.subTest(more):
                    bundle = {**good, **more}
                    self.assertFalse(w.refit(self.git, second, stage, w.Place(stage, "seal"), w.Path(source) / "source", []))
                    self.assertFalse(stage.exists())
                    shutil.rmtree(w.Path(source) / "source")
            bundle, bundles = good, []
            self.assertTrue(w.refit(self.git, second, stage, w.Place(stage, "seal"), w.Path(source) / "source", []))
        read = lambda tip: {str(path.relative_to(tip / "files/repo" / src)): path.read_text() for path in (tip / "files/repo" / src).rglob("*") if path.is_file()}
        self.assertEqual(read(stage), {"same.ts": "same", "old.ts": "new", "deep/fresh.ts": "fresh"})
        self.assertEqual(read(last), {"same.ts": "same", "old.ts": "old", "gone/away.ts": "gone"})
        self.assertEqual(((last / "site/r00000000001/bundle.js").read_text(), (stage / "site/r00000000001").exists(), len(bundles)), ("old", False, 1))
        self.assertEqual((stage / "layers.json").read_text(), '["base"]')
        third = self.commit(**{"packages/nsh/ext/a.rs": "rust"})
        self.assertFalse(w.refit(self.git, third, w.TIPS / f".{third}", None, None, []))

    def test_what_our_rust_takes_from_outside_its_folder_is_not_plain(self):
        package = Path(__file__).resolve().parents[4] / "packages/nsh"
        for source in (package / "ext").rglob("*.rs"):
            if "target" in source.parts:
                continue
            for name in re.findall(r'include_(?:str|bytes)!\(\s*"([^"]+)"', source.read_text()):
                path = os.path.relpath((source.parent / name).resolve(), package.parents[1])
                if not path.startswith("packages/nsh/ext/"):
                    self.assertFalse(self.w.PLAIN.fullmatch(path) and not path.startswith(self.w.COMPILED), path)

    def test_a_landing_with_forgotten_rust_keeps_it(self):
        w = self.w
        w.build.KEYS.mkdir(parents=True, exist_ok=True)
        (w.build.KEYS / "k").write_text("{}")
        os.utime(w.build.KEYS / "k", (0, 0))
        with patch.object(w, "unpack"), patch.object(w, "compiled_rust", return_value=("k", True)), patch.object(w.subprocess, "run"):
            self.assertEqual(w.compile_ahead(NEXT, w.ROOT / "source", w.ROOT / "stage"), 0)
        self.assertGreater((w.build.KEYS / "k").stat().st_mtime, 0)
        self.assertEqual(json.loads((w.ROOT / "ahead.json").read_text()), {"commit": NEXT, "key": "k"})

    def test_the_rust_of_a_landing_that_failed_is_forgotten_first(self):
        w = self.w
        w.build.KEYS.mkdir(parents=True, exist_ok=True)
        (w.build.KEYS / "k").write_text("{}")
        (w.ROOT / "ahead.json").write_text(json.dumps({"commit": LAST, "key": "k"}))
        with patch.object(w, "stop_unit") as stop, patch.object(w.build, "clean_up"), patch.object(w.subprocess, "run"):
            w.forget(NEXT)
            self.assertGreater((w.build.KEYS / "k").stat().st_mtime, 0)
            w.forget(LAST)
        self.assertEqual((w.build.KEYS / "k").stat().st_mtime, 0)
        self.assertEqual(stop.call_args.args, (f"nsh-loop-ahead_{LAST}", f"nsh-loop-rehearse_{LAST}"))


class Killed(contextlib.ExitStack):
    """No cleanup, as after a power cut."""

    def __exit__(self, *_):
        return False


if __name__ == "__main__":
    unittest.main()
