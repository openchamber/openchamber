import contextlib
import fcntl
import importlib.util
import io
import json
import os
import subprocess
import tempfile
import shutil
import time
from types import SimpleNamespace
import unittest
from unittest import mock

import sys
import tarfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from findings import findings
import test_ownkit
from baseline import borrow
from test_replay import loop


class FindingsTests(unittest.TestCase):
    def test_only_what_failed_is_shown(self):
        found = findings("""▶ type-check
no type errors
▶ lint
ui lint:   ! rule(old): an old warning
ui lint:   1 | its code
ui lint:   x rule(new): an error
ui lint:   2 | broken
ui lint:   ! rule(old): another warning
▶ ratchet
  no-comments: 2 → 3 (grew in a.ts)
▶ file size
  No file over the limit grew.
✗ Failed: lint, ratchet
""")
        self.assertEqual(found, ["ui lint:   x rule(new): an error", "ui lint:   2 | broken", "▶ ratchet", "  no-comments: 2 → 3 (grew in a.ts)", "✗ Failed: lint, ratchet"])


    def test_a_lint_failure_without_a_cross_is_shown_in_its_own_words(self):
        found = findings("""▶ lint
web lint:   ! rule(old): an old warning
web lint:   1 | its code
web lint: server/a.js: server and CLI code is TypeScript
▶ file size
  No file over the limit grew.
✗ Failed: lint
""")
        self.assertIn("web lint: server/a.js: server and CLI code is TypeScript", found)
        self.assertNotIn("web lint:   1 | its code", found)


class BaseTests(unittest.TestCase):
    """A place on an older tip than the newest."""

    def setUp(self):
        test_ownkit.OwnKit.setUp(self)
        self.w = test_ownkit.worker(self.root / "kit")
        self.repo = self.w.LAND / "repo"
        self.repo.mkdir()
        self.git("init", "-q")
        self.tips = []
        for path in ("first.ts", "mine.ts", "other.ts", "packages/nsh/ext/a.rs"):
            (self.repo / path).parent.mkdir(parents=True, exist_ok=True)
            (self.repo / path).write_text("x")
            self.git("add", ".")
            self.git("commit", "-qm", path)
            self.tips.append(self.git("rev-parse", "HEAD"))
            tip = self.w.TIPS / self.tips[-1]
            tip.mkdir(parents=True)
            (tip / "tip.json").write_text(json.dumps(dict(tree=self.git("rev-parse", "HEAD^{tree}"))))
        self.newest(3)
        (self.root / "test-results").mkdir()
        self.w.Place.mount = lambda place: None

    def git(self, *arguments):
        return subprocess.check_output(["git", "-c", "user.name=t", "-c", "user.email=t@t", *arguments], cwd=self.repo).decode().strip()

    def newest(self, number):
        (self.w.TIPS / "current").write_text(self.tips[number])

    def open(self, name="chat", base=None, changes=()):
        place = self.w.open_place(name, base)
        (place.folder / "changes.json").write_text(json.dumps(list(changes)))
        return place

    def test_a_place_stays_on_its_tip_when_another_change_lands(self):
        for name in ("chat", "chat_ownkit"):
            self.newest(0)
            self.open(name)
            self.newest(3)
            self.assertEqual(self.open(name).read()["tip"], self.tips[0])

    def test_a_new_place_starts_under_the_copys_own_commit(self):
        self.assertEqual(self.open("old", self.tips[1]).read()["tip"], self.tips[1])
        for name, base in (("none", None), ("unsealed", "a" * 40), ("odd", "../current")):
            self.assertEqual(self.open(name, base).read()["tip"], self.tips[3])

    def test_an_interrupted_transfer_still_stops(self):
        self.open().save(copying=True)
        with self.assertRaisesRegex(SystemExit, "interrupted transfer"):
            self.open()

    def test_a_place_pins_its_tip(self):
        self.open("old", self.tips[1])
        with mock.patch.object(self.w.subprocess, "run") as run:
            self.w.prune_tips(self.tips[3])
        self.assertEqual({call.args[0][-1] for call in run.call_args_list}, {str(self.w.TIPS / f".gone-{self.tips[n]}") for n in (0, 2)})

    def test_the_line_counts_landings_and_names_shared_files(self):
        self.assertIsNone(self.w.behind(self.open("new")))
        line = self.w.behind(self.open("old", self.tips[0], ["mine.ts", "elsewhere.ts"]))
        self.assertIn("3 landings behind", line)
        self.assertIn("1 of the files you edited: mine.ts.", line)
        self.assertIn("1 landing behind", line := self.w.behind(self.open("close", self.tips[2], ["mine.ts"])))
        self.assertIn("None of them changed a file you edited", line)
        self.newest(2)
        self.assertIsNone(self.w.behind(self.open("ahead", self.tips[3])), "its commit is newer than what is prepared")

    def test_a_rewritten_branch_or_a_git_failure_does_not_stop_the_command(self):
        place = self.open("old", self.tips[1])
        self.git("checkout", "-q", "--orphan", "rewritten")
        self.git("commit", "-qm", "rewritten")
        (self.w.TIPS / "current").write_text(self.git("rev-parse", "HEAD"))
        self.assertIn("not an ancestor", self.w.behind(place))
        self.git("checkout", "-q", "--detach", self.tips[0])
        self.git("commit", "-q", "--allow-empty", "-m", "beside")
        (self.w.TIPS / "current").write_text(self.git("rev-parse", "HEAD"))
        self.assertIn("not an ancestor", self.w.behind(place))
        (self.w.TIPS / "current").write_text("c" * 40)
        self.assertIn("unknown: git ended with 128", self.w.behind(place))
        (self.w.TIPS / self.tips[1] / "skipped").touch()
        with mock.patch.object(self.w, "landed", side_effect=subprocess.CalledProcessError(128, "git")):
            self.assertIsNone(self.w.nearest_record(place, self.tips[1]))

    def test_only_a_tip_without_a_record_borrows_the_nearest_one(self):
        place, tip = self.open("old", self.tips[2]), self.tips[2]
        for number in (0, 1):
            self.w.baseline(self.tips[number]).touch()
        self.assertEqual(self.w.nearest_record(place, tip)["commit"], self.tips[1], "nothing says why this one has no record")
        for state, answers in (("record.json", []), ("skipped", [tip])):
            (self.w.TIPS / tip / state).touch()
            for commit in answers and self.tips:
                (self.w.ROOT / "test-answers" / commit).mkdir(parents=True)
            self.assertEqual(self.w.nearest_record(place, tip), dict(commit=self.tips[1], changes=["other.ts"], answers=answers))
            if state == "record.json":
                (self.w.TIPS / tip / state).unlink()
        self.w.baseline(tip).touch()
        self.assertIsNone(self.w.nearest_record(place, tip))

    def test_failures_are_compared_with_the_commit_under_the_edits_and_not_with_the_places(self):
        w, (old, _, other, rust) = self.w, self.tips
        place = self.open("chat", old, ["mine.ts", "other.ts", "edit.ts"])
        self.assertEqual(w.own_base(place), (old, place.folder / "changes.json"), "a client that does not say so")
        place.save(base=other)
        (place.folder / "own-changes.json").write_text('["edit.ts"]')
        w.baseline(old).touch()
        ran = []
        with mock.patch.object(place, "run", side_effect=lambda command, **_: ran.append(command) or 0), mock.patch.object(w, "wait_for_memory"):
            w.runner(place, ["a.test.ts"], old, False)
            w.runner(place, ["--record", old], old, False)
        self.assertIn(f"NSH_TEST_TIP={other} NSH_TEST_CHANGES={place.folder}/own-changes.json", ran[0])
        self.assertIn(f"NSH_TEST_TIP={old} NSH_TEST_CHANGES={place.folder}/changes.json", ran[1])
        # `other` is not prepared yet: a place on the older one becomes its checkout.
        (w.TIPS / other / "tip.json").unlink()
        (w.TIPS / other).rmdir()
        self.assertEqual(w.nearest_record(place, other), dict(commit=old, changes=["mine.ts", "other.ts"], answers=[]))
        # A runner from before this would call every failure the author's.
        with mock.patch.object(place, "run", return_value=1), mock.patch.object(w, "compiling", side_effect=InterruptedError), contextlib.redirect_stdout(io.StringIO()) as said:
            with self.assertRaises(InterruptedError):
                w.test(place, ["a.test.ts", "--sure"])
            self.assertEqual((w.own_base(place)[0], "too old to compare" in said.getvalue()), (old, True))
            place.save(base=other)
            w.MIRRORED.touch()
            self.assertEqual(w.test(place, ["a.test.ts", "--sure"]), w.ELSEWHERE)
            w.MIRRORED.unlink()
        moved = []

        def put(clean, incoming, gone, tree):
            moved.append((clean.read()["tip"], sorted(str(path.relative_to(incoming / "files")) for path in (incoming / "files").rglob("*") if path.is_file()), gone, tree))
        with mock.patch.object(w, "put", put), mock.patch.object(w, "needs_cargo", lambda *_: compiles), mock.patch.object(w, "wait_for_memory"), \
                mock.patch.object(w.Place, "run", return_value=1) as run, mock.patch.object(w.Place, "close", lambda clean: w.shutil.rmtree(clean.folder)), \
                contextlib.redirect_stdout(io.StringIO()) as said:
            for compiles, runs in ((False, 1), (True, 0)):
                run.reset_mock()
                self.assertEqual(w.clean_run(place, other, {}), {})
                self.assertEqual(run.call_count, runs)
            self.assertIn("not compiled yet", said.getvalue())
            self.assertEqual(moved, [(old, ["mine.ts", "other.ts"], [], self.git("rev-parse", f"{other}^{{tree}}"))] * 2)
            moved.clear()
            w.clean_run(place, rust, {})
            self.assertEqual(moved, [], "one that is ready needs nothing")

    def test_the_client_asks_for_the_base_of_the_copy_and_a_replay_for_the_tip_it_plays_on(self):
        for name, on in (("chat", None), ("pair_" + "0" * 32, None), ("replay_" + "0" * 32, "c" * 40)):
            asked = []
            with mock.patch.object(loop, "git", return_value=str(self.root)), mock.patch.object(loop, "base_of", return_value="b" * 40), \
                    mock.patch.object(loop, "call", side_effect=lambda name, arguments, **_: asked.append(arguments) or SimpleNamespace(returncode=1)), \
                    self.assertRaises(SystemExit):
                loop.send(name, self.root, ["show"], version="t", on=on)
            self.assertEqual(asked, [["start", on or "b" * 40]])

    def test_only_a_command_that_ran_in_the_place_starts_its_idle_time_again(self):
        state = self.root / "nsh-loop-chat.json"
        for code, again in ((0, True), (loop.NO_ROOM, False), (loop.TAKEN, False), (255, False)):
            state.write_text(json.dumps(dict(tree="t", tip="b" * 40, shell=False)))
            os.utime(state, (1, 1))
            with mock.patch.object(loop, "git", return_value=str(self.root)), mock.patch.object(loop, "base_with_rust", side_effect=lambda root, tip: tip), \
                    mock.patch.object(loop, "package", return_value=(b"", [], [])), \
                    mock.patch.object(loop, "call", return_value=SimpleNamespace(returncode=code)):
                self.assertEqual(loop.send("chat", self.root, ["show"], version="t"), code)
            self.assertEqual(state.stat().st_mtime > 1, again, code)


class LandedRustTests(unittest.TestCase):
    """A copy whose files have Rust that landed after the tip of its place."""

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(temp.name)
        self.git("init", "-q")
        self.old, self.text, self.rust, self.later, self.other = [self.commit(path) for path in ("a.ts", "b.ts", "packages/nsh/ext/a.rs", "c.ts", "packages/nsh/ext/b.rs")]
        self.git("update-ref", "refs/remotes/origin/port/nsh", self.other)
        self.asked = []

    def git(self, *arguments):
        return subprocess.check_output(["git", "-c", "user.name=t", "-c", "user.email=t@t", *arguments]).decode().strip()

    def commit(self, path):
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        Path(path).write_text("x")
        self.git("add", ".")
        self.git("commit", "-qm", path)
        return self.git("rev-parse", "HEAD")

    def test_only_edits_on_the_copys_own_commit_are_called_the_authors(self):
        self.git("checkout", "-q", self.later)
        Path("mine.ts").write_text("mine")
        data, _, _ = loop.package(Path.cwd(), self.git("rev-parse", f"{self.old}^{{tree}}"), loop.tree_now(), {}, self.old)
        with tarfile.open(fileobj=io.BytesIO(data)) as tar:
            request = json.load(tar.extractfile("request.json"))
        self.assertEqual((request["base"], request["own"]), (self.later, ["mine.ts"]))
        self.assertEqual(request["changes"], ["b.ts", "c.ts", "mine.ts", "packages/nsh/ext/a.rs"])

    def base(self, under, tip, *answers, age=60):
        self.git("checkout", "-q", under)
        answers = iter(answers)

        def worker(command, input, **how):
            # What `call` really passes on, because subprocess refuses some of it together.
            self.assertNotIn("stdin", how)
            self.asked.append(command[-1])
            answer = next(answers)
            if not answer:
                return SimpleNamespace(returncode=255, stdout=b"")
            sealed, coming = answer
            return SimpleNamespace(returncode=0, stdout=json.dumps(dict(sealed=sealed, coming=coming, age=age)))
        real = subprocess.run
        run = lambda command, **how: worker(command, **how) if command[0] == "worker" else real(command, **how)
        with mock.patch.object(loop, "WORKER", ["worker"]), mock.patch.object(loop.subprocess, "run", run), mock.patch.object(loop.time, "sleep"), mock.patch.dict(loop.WAITED, clear=True), contextlib.redirect_stdout(io.StringIO()):
            return loop.base_with_rust(Path("chat"), tip)

    def test_an_update_goes_to_the_newest_tip_that_is_ready(self):
        self.git("checkout", "-q", "--detach", self.other)
        self.git("commit", "-q", "--allow-empty", "-m", "beside the branch")
        beside = self.git("rev-parse", "HEAD")
        for sealed, found in (([self.later, self.text], self.later), ([beside, self.rust], self.rust), ([self.old], None), ([], None)):
            answer = json.dumps(dict(sealed=sealed, coming=self.other, age=0))
            with self.subTest(sealed), mock.patch.object(loop, "WORKER", ["sh", "-c", f"echo '{answer}'"]):
                self.assertEqual(loop.prepared(self.text, self.other), found)

    def test_a_place_with_the_same_rust_stays_and_asks_nobody(self):
        self.assertEqual([self.base(self.text, self.old), self.base(self.later, self.rust), self.asked], [self.old, self.rust, []])

    def test_a_sealed_tip_with_the_rust_is_taken_and_an_older_one_first(self):
        self.assertEqual(self.base(self.rust, self.old, ([self.rust, self.old], self.rust)), self.rust)
        self.assertEqual(self.base(self.later, self.old, ([self.other, self.rust, self.old], self.other)), self.rust)
        self.assertEqual(self.base(self.rust, self.old, ([self.other, self.later, self.old], self.other)), self.later)

    def test_it_waits_for_the_tip_that_is_being_sealed(self):
        self.assertEqual(self.base(self.rust, self.old, ([self.old], self.rust), ([self.rust, self.old], self.rust)), self.rust)

    def test_a_lost_connection_is_no_answer(self):
        self.assertEqual(self.base(self.rust, self.old, None, ([self.old], self.rust), None, ([self.rust, self.old], self.rust)), self.rust)

    def test_a_seal_that_hangs_is_not_waited_for(self):
        self.assertEqual(self.base(self.rust, self.old, ([self.old], self.rust), age=2000), self.old)

    def test_a_tip_without_that_rust_is_not_waited_for(self):
        self.assertEqual(self.base(self.rust, self.old, ([self.other, self.old], self.other)), self.old)
        self.assertEqual(self.base(self.rust, self.old, ([self.old], self.other)), self.old)


class UpdateTests(unittest.TestCase):
    """`loop update` as a whole, with real Git and a worker that only answers."""
    git = LandedRustTests.git
    commit = LandedRustTests.commit

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.addCleanup(os.chdir, os.getcwd())
        home = Path(temp.name).resolve()
        copy = home / ".openchamber-nsh/land/copies/chat"
        copy.mkdir(parents=True)
        os.chdir(copy)
        self.git("init", "-q")
        self.one, self.two, self.three = [self.commit(path) for path in ("a.ts", "b.ts", "c.ts")]
        self.git("remote", "add", "origin", str(copy))
        self.git("update-ref", "refs/heads/port/nsh", self.three)
        self.home = mock.patch.dict(os.environ, HOME=str(home))
        self.home.start()
        self.addCleanup(self.home.stop)
        self.state = copy / ".git/nsh-loop-chat.json"

    def update(self, on, *arguments, sealed, place=None, refuse=()):
        """The commit under the files, what the worker was asked, the exit code and whether the client still knows its place."""
        self.git("checkout", "-q", "--detach", on)
        self.state.write_text(json.dumps(dict(tip=place or on)))
        answers, asked = iter(sealed), []

        def call(name, rest, **_):
            if rest == ["tips"]:
                return SimpleNamespace(returncode=0, stdout=json.dumps(dict(sealed=next(answers))))
            asked.append(rest[1:])
            return SimpleNamespace(returncode=int(rest[1] in refuse))
        with mock.patch.object(loop, "call", call), mock.patch.object(sys, "argv", ["loop", "update", *arguments]), contextlib.redirect_stdout(io.StringIO()), self.assertRaises(SystemExit) as end:
            loop.main()
        return self.git("rev-parse", "HEAD"), asked, end.exception.code or 0, self.state.exists()

    def test_edits_move_to_the_newest_base_that_is_ready(self):
        Path("mine.ts").write_text("mine")
        self.assertEqual(self.update(self.one, sealed=[[self.two, self.one]]), (self.two, [[self.two]], 0, False))
        self.assertEqual((Path("mine.ts").read_text(), Path("b.ts").exists(), Path("c.ts").exists()), ("mine", True, False))
        self.assertEqual(self.update(self.two, "--latest", sealed=[]), (self.three, [[self.three]], 0, False))

    def test_edits_that_only_the_queue_can_put_together_move_too(self):
        self.git("checkout", "-q", "--detach", self.one)
        Path("b.ts").write_text("mine and theirs")
        blob = self.git("hash-object", "-w", "b.ts")
        self.git("read-tree", self.two)
        self.git("update-index", "--cacheinfo", f"100644,{blob},b.ts")
        tree = self.git("write-tree")
        self.git("read-tree", self.one)
        Path("b.ts").write_text("mine")
        asked = []

        def land(*arguments):
            asked.append(arguments[0])
            if arguments[0] == "together":
                # Not from a commit of the copy itself, or its edits would be lost.
                self.assertEqual((arguments[1], arguments[3]), (self.one, self.two))
            return SimpleNamespace(returncode=0, stdout=tree + "\n", stderr="")
        committed = self.commit("own.ts")
        with mock.patch.object(loop, "land", land):
            self.assertEqual(self.update(committed, sealed=[[self.two, self.one]], place=self.one)[0], self.two)
        self.assertEqual((asked, Path("b.ts").read_text(), Path("c.ts").exists()), (["together", "kept"], "mine and theirs", False))

    def test_marks_move_the_edit_and_wait_for_git_add(self):
        self.git("checkout", "-q", "--detach", self.two)
        Path("b.ts").write_text("mine")
        Path("marked").write_text("<<<<<<< both")
        both = self.git("hash-object", "-w", "marked")
        Path("marked").unlink()
        self.git("read-tree", self.three)
        self.git("update-index", "--cacheinfo", f"100644,{both},b.ts")
        tree = self.git("write-tree")
        self.git("read-tree", self.two)
        asked = []

        def land(*arguments):
            asked.append(arguments[:2])
            return SimpleNamespace(returncode=0, stdout=f"{tree}\nb.ts\n", stderr="")
        real = loop.git
        with mock.patch.object(loop, "land", land), mock.patch.object(loop, "git", lambda *arguments, **more: "" if arguments[0] == "merge-tree" else real(*arguments, **more)):
            moved = self.update(self.two, "--marks", sealed=[], place=self.two)[0]
        self.assertEqual((moved, asked), (self.three, [("together", "--marks")]), "no word about earlier proofs yet")
        self.assertEqual((Path("b.ts").read_text(), Path("c.ts").exists()), ("<<<<<<< both", True))
        self.assertEqual([line.split()[2] for line in self.git("ls-files", "-u").splitlines()], ["1", "2", "3"])
        self.git("add", "b.ts")
        self.assertEqual(self.git("ls-files", "-u"), "")

    def test_without_a_newer_base_nothing_moves_and_an_archive_is_still_made(self):
        self.assertEqual(self.update(self.three, sealed=[[self.two]], place=self.one), (self.three, [[self.one]], 0, True))
        self.assertEqual(self.update(self.three, "--archive", sealed=[[self.two]], place=self.one), (self.three, [[self.one, "--archive"]], 0, False))
        self.git("checkout", "-q", "--detach", self.two)
        mine = self.commit("mine.ts")
        self.assertEqual(self.update(mine, sealed=[[self.two]], place=self.two), (mine, [[self.two]], 0, True))

    def come_back(self, hours, on=None, codes=(0,), moves=True, leaves=True, **answer):
        """The commit under the files, how often the worker was asked, and the age of what the client knows in hours, if it still does."""
        self.git("checkout", "-q", "--detach", on or self.one)
        self.state.write_text(json.dumps(dict(tip=self.one)))
        os.utime(self.state, (time.time() - hours * 3600,) * 2)
        asked, codes = [], list(codes)

        def call(name, rest, **_):
            asked.append(rest)
            return SimpleNamespace(returncode=codes.pop(0) if codes else 0, stdout=json.dumps(answer))
        with mock.patch.object(loop, "call", call), mock.patch.object(loop.time, "sleep"), contextlib.redirect_stdout(io.StringIO()):
            loop.come_back(Path.cwd(), moves, leaves)
        return self.git("rev-parse", "HEAD"), asked.count(["tips", "here"]), round((time.time() - self.state.stat().st_mtime) / 3600) if self.state.exists() else None

    def test_a_waiting_timing_moves_its_copy_and_keeps_its_place_in_the_line(self):
        scenario, landed = Path.cwd() / "scenarios/a.mjs", {}
        scenario.parent.mkdir()
        def leave(*_, **__):
            loop.MERGED.clear()
            if landed:
                scenario.write_text("as it landed")
                (scenario.parent / "new.mjs").write_text("a new neighbour")
                self.git("add", "scenarios")
                loop.MERGED[:] = [self.git("write-tree")]
                scenario.write_text("edited meanwhile")
            return bool(landed)
        for trees, moves, options, asks, sends in (
                (["before"], True, [], 1, [("before", "moves"), ("after", "moves")]),
                (["before"], False, [], 1, [("before", "moves"), ("before", "stays")]),
                (["edited"], True, [], 0, [("before", "moves"), ("before", "stays")]),
                (["before"], False, ["--release"], 1, [("before", "stays"), ("before", "stays")])):
            sent, trees = [], iter(trees)
            landed.update({"moves": 1}) if moves else landed.clear()
            scenario.write_text("as it was")
            kept = tempfile.mkdtemp()
            self.addCleanup(shutil.rmtree, kept)
            def send(name, root, arguments, extra, tree):
                if tree != "before":
                    self.assertEqual(([tree], extra["new.mjs"].read_text()), (loop.MERGED, "a new neighbour"))
                    tree = "after"
                sent.append((tree, loop.TIMING[1]))
                self.assertEqual((loop.TIMING[0], extra["a.mjs"].read_text()), (100, "as it landed" if tree == "after" else "as it was"))
                scenario.write_text("edited since")
                return loop.LEFT if len(sent) == 1 else 0
            with mock.patch.object(loop, "send", send), mock.patch.object(loop, "leave_base", side_effect=leave) as left, mock.patch.object(loop, "tree_now", lambda: next(trees)), mock.patch.object(loop.time, "monotonic", lambda: 100):
                self.assertEqual(loop.in_line(Path.cwd().name, Path.cwd(), ["a.mjs", "--timing", *options], {"a.mjs": scenario}, "before", Path(kept))[:2], (0, (loop.MERGED or ["before"])[0]))
            self.assertEqual((sent, left.call_count), (sends, asks))
        loop.TIMING[1] = "stays"
        with mock.patch.object(loop, "WORKER", ["worker"]), mock.patch.object(loop.subprocess, "run") as run, mock.patch.object(loop.time, "monotonic", lambda: 160):
            loop.call("one", ["pair", "a.mjs"])
            self.assertIn("NSH_LOOP_TIMING='60 stays' exec", run.call_args.args[0][1])
            loop.call("one", ["tips", "here"])
            self.assertNotIn("NSH_LOOP_TIMING", run.call_args.args[0][1])
        loop.TIMING.clear()

    def test_a_copy_whose_place_was_closed_moves_to_a_ready_base(self):
        Path("mine.ts").write_text("mine")
        gone = dict(place=False, sealed=[self.two])
        self.assertEqual(self.come_back(0.2, codes=[1], **gone), (self.one, 1, 0), "no answer stops nobody whose place must still be there")
        Path(".git/nsh-loop-chat.asked").touch()
        self.assertEqual(self.come_back(0.2, **gone), (self.one, 0, 0))
        Path(".git/nsh-loop-chat.asked").unlink()
        self.assertEqual(self.come_back(0.2, **gone), (self.one, 1, 0), "a landing closed its place")
        self.assertEqual(self.come_back(0.2, moves=False, **gone), (self.one, 0, 0))
        self.assertEqual(self.come_back(13, place=True, sealed=[self.two]), (self.one, 1, 0))
        self.assertEqual(self.come_back(13, sealed=[self.two]), (self.one, 1, 0), "a worker that does not say so")
        self.assertEqual(self.come_back(13, leaves=False, place=True, leave=True, sealed=[self.two]), (self.one, 1, 0), "`land finish` moves only a copy that has to")
        self.assertEqual(self.come_back(13, place=False, sealed=[self.two, self.one]), (self.one, 1, None), "its base is still there")
        for how in (dict(moves=False), dict(codes=[255] * 4), dict(codes=[1])):
            with self.assertRaises(SystemExit):
                self.come_back(13, **how, **gone)
            self.assertEqual((self.git("rev-parse", "HEAD"), self.state.exists()), (self.one, True))
        self.assertEqual(self.come_back(13, codes=[255, 255], **gone), (self.two, 3, None))
        self.assertEqual(Path("mine.ts").read_text(), "mine")
        self.git("checkout", "-q", "--detach", self.one)
        self.assertEqual(self.come_back(0.25, **gone), (self.two, 1, None), "the server may close it after 15 minutes")
        with mock.patch.object(sys, "argv", ["loop", "_ready"]), mock.patch.object(loop, "come_back") as asked:
            loop.main()
        loop.WORKING.pop().close()
        asked.assert_called_once_with(Path.cwd(), leaves=False)

    def leave(self, on=None, shell=False, code=0, **how):
        self.git("checkout", "-q", "--detach", on or self.one)
        Path(".git/nsh-loop-chat.asked").unlink(missing_ok=True)
        self.state.write_text(json.dumps(dict(tip=self.one, shell=shell)))
        asked = []

        def call(name, rest, **_):
            asked.append(rest)
            return SimpleNamespace(returncode=code if rest[0] == "advance" else 0, stdout=json.dumps(dict(dict(place=True, leave=True, sealed=[self.two]), **how)))
        with mock.patch.object(loop, "call", call), mock.patch.object(loop.time, "sleep"), contextlib.redirect_stdout(io.StringIO()) as out:
            loop.working(Path.cwd())
            moved = loop.come_back(Path.cwd())
        loop.WORKING.pop().close()
        return self.git("rev-parse", "HEAD"), moved, [rest for rest in asked if rest[0] == "advance"], out.getvalue()

    def test_a_copy_that_waits_for_an_engine_to_measure_stays_on_its_base(self):
        spec = importlib.util.spec_from_file_location("land_for_names", Path(loop.__file__).parent.parent / "land/land.py")
        land = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(land)
        asked = Path.home() / ".openchamber-nsh/land/early" / land.asked_by(Path(loop.git("rev-parse", "--show-toplevel")), True).name
        asked.parent.mkdir(parents=True)
        ready = asked.with_suffix(".ready")
        for mark in (asked, ready):
            mark.write_text("{}")
            head, moved, calls, said = self.leave(crowded=False)
            self.assertEqual((head, moved, calls), (self.one, False, []))
            self.assertIn("land engine", said)
            self.assertEqual(self.come_back(13, place=False, crowded=False, sealed=[self.two])[0], self.one)
            full = self.one if mark == asked else self.two
            self.assertEqual(self.leave(crowded=True)[0], full, "only one that still waits stays whatever the disk")
            self.assertEqual(self.come_back(13, on=self.one, place=False, crowded=True, sealed=[self.two])[0], full)
            mark.unlink()
        ready.write_text("{}")
        os.utime(ready, (time.time() - 3700,) * 2)
        self.assertEqual(self.leave(crowded=False)[:2], (self.two, True), "an hour after it was ready")

    def test_a_copy_at_work_leaves_a_base_that_has_to_go(self):
        Path("mine.ts").write_text("mine")
        head, moved, asked, said = self.leave()
        self.assertEqual((head, moved, asked, self.state.exists()), (self.two, True, [["advance", self.two, "--keep-own-kit"]], False))
        self.assertIn("Read files again", said)
        self.assertEqual(Path("mine.ts").read_text(), "mine")
        self.assertEqual(self.leave(sealed=[self.one])[:3], (self.one, False, []), "nothing newer is ready")
        self.assertNotIn("Read files", self.leave(sealed=[self.one])[3])
        with self.assertRaises(SystemExit) as stopped:
            self.leave(code=255)
        self.assertIn("Run loop update", str(stopped.exception.code))
        self.assertEqual(self.git("rev-parse", "HEAD"), self.two)

    def test_a_copy_that_cannot_move_stays_and_says_why(self):
        head, moved, asked, said = self.leave(shell=True)
        self.assertEqual((head, moved, asked, "loop sh" in said), (self.one, False, [], True))
        self.assertTrue("in ten minutes" in said and "loop saved" in said and "loop inspect" in said)
        self.assertEqual(self.leave(shell=True, crowded=False)[:2], (self.one, False), "with enough disk it may stay")
        self.assertEqual(self.leave(shell=True, sealed=[self.one])[1], False, "nothing newer is ready, and the warning still counts")
        with Path(".git/nsh-loop-chat.lock").open("a") as other:
            fcntl.flock(other, fcntl.LOCK_SH)
            self.assertEqual(self.leave(shell=True)[:3], (self.one, False, []), "another command works in it")
        head, moved, asked, said = self.leave(shell=True)
        self.assertEqual((head, moved, len(asked)), (self.two, True, 1), "it was told")
        self.assertFalse(self.leave(shell=True)[1], "warned again after a move")
        self.state.with_suffix(".told").write_text(self.two)
        self.assertFalse(self.leave(shell=True)[1], "that warning was for another base")
        self.state.with_suffix(".told").unlink()
        self.git("checkout", "-q", "--detach", self.one)
        mine = self.commit("mine.ts")
        head, moved, asked, said = self.leave(on=mine)
        self.assertEqual((head, moved, asked, "commits" in said), (mine, False, [], True))
        Path("b.ts").write_text("mine")
        head, moved, asked, said = self.leave()
        self.assertEqual((head, moved, asked, "Overlapping" in said, Path("b.ts").read_text()), (self.one, False, [], True, "mine"))
        Path("b.ts").unlink()
        with Path(".git/nsh-loop-chat.lock").open("a") as other:
            fcntl.flock(other, fcntl.LOCK_SH)
            self.assertEqual(self.leave(), (self.one, False, [], ""), "another command works in it")
            # Nor after a rest that cost it its base.
            self.git("checkout", "-q", "--detach", self.one)
            loop.working(Path.cwd())
            self.assertEqual(self.come_back(13, place=False, sealed=[self.two]), (self.one, 1, None))
        self.assertEqual(self.come_back(13, place=False, sealed=[self.two]), (self.two, 1, None))
        with Path(".git/nsh-loop-chat.lock").open("a") as other:
            fcntl.flock(other, fcntl.LOCK_SH | fcntl.LOCK_NB)  # Others may work in it again.
        loop.WORKING.pop().close()

    def test_commits_and_merges_of_a_copy_stay(self):
        self.git("checkout", "-q", "--detach", self.one)
        mine = self.commit("mine.ts")
        self.assertEqual(self.come_back(13, on=mine, place=False, sealed=[self.two]), (mine, 1, None))
        self.git("checkout", "-q", "--detach", self.one)
        Path(".git/MERGE_HEAD").write_text(self.two + "\n")
        self.state.write_text(json.dumps(dict(tip=self.one)))
        os.utime(self.state, (time.time() - 13 * 3600,) * 2)
        with mock.patch.object(loop, "call", return_value=SimpleNamespace(returncode=0, stdout=json.dumps(dict(place=False, sealed=[self.two])))), contextlib.redirect_stdout(io.StringIO()):
            self.assertTrue(loop.come_back(Path.cwd()))
        self.assertEqual((self.git("rev-parse", "HEAD"), Path(".git/MERGE_HEAD").exists(), self.state.exists()), (self.one, True, False))

    def test_an_inspection_does_not_make_a_rested_copy_look_used(self):
        self.state.write_text(json.dumps(dict(tip=self.one, shell=False)))
        os.utime(self.state, (time.time() - 13 * 3600,) * 2)
        loop.shelled("chat")
        self.assertTrue(json.loads(self.state.read_text())["shell"])
        self.assertGreater(time.time() - self.state.stat().st_mtime, 12 * 3600)

    def test_work_on_the_second_machine_keeps_the_place(self):
        self.state.write_text(json.dumps(dict(tip=self.one)))
        way = Path("second.sh")
        way.touch(0o755)
        for hours, code, asked in ((0.05, 0, 0), (0.5, 0, 1), (2, 255, 8)):
            os.utime(self.state, (time.time() - hours * 3600,) * 2)
            call = mock.Mock(return_value=SimpleNamespace(returncode=code, stdout='{"place": true, "sealed": []}'))
            with mock.patch.object(loop, "SECOND", [str(way)]), mock.patch.object(loop, "call", call), mock.patch.object(loop.time, "sleep"), contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(loop.on_second("pair", Path.cwd(), None, lambda _: 7, promised=True), 7)
            self.assertEqual(call.call_count, asked)

    def test_edits_that_overlap_stop_the_return_until_they_are_merged(self):
        self.git("checkout", "-q", "--detach", self.one)
        Path("b.ts").write_text("mine")
        with self.assertRaises(SystemExit) as stopped:
            self.come_back(13, place=False, sealed=[self.two])
        self.assertIn("Overlapping", str(stopped.exception.code))
        self.assertEqual((Path("b.ts").read_text(), self.state.exists()), ("mine", True))

    def test_a_base_that_was_deleted_meanwhile_is_replaced_by_the_next(self):
        self.assertEqual(self.update(self.one, sealed=[[self.two], [self.three]], refuse=[self.two]), (self.three, [[self.two], [self.three]], 0, False))


class BorrowTests(unittest.TestCase):
    """What a record of an older commit says on a tip that has none."""

    def row(self, *deps):
        return dict(results=[dict(name="press", status="Passed", failure=None)], deps=list(deps))

    def borrow(self, landed, changes, files=("a", "b", "c")):
        recorded = {"a": self.row("a.ts"), "b": self.row("b.ts"), "c": self.row("c.ts"), "gone": self.row("a.ts")}
        rows, reached, unknown = borrow(set(files), recorded, set(landed), set(changes))
        return set(rows), reached, unknown

    def test_only_files_that_the_landings_left_alone_are_compared(self):
        self.assertEqual(self.borrow(["b.ts"], ["a.ts"]), ({"a", "c"}, {"a"}, {"b"}))

    def test_a_landed_source_that_may_import_the_edit_brings_its_tests(self):
        """The record is older than that import."""
        layout, before = "units/dialog/react.dark.layout.json", os.getcwd()
        with tempfile.TemporaryDirectory() as folder:
            os.chdir(folder)
            self.addCleanup(os.chdir, before)
            Path("c.ts").write_text("export {}")
            for text, edit, found in (('import x from "./a"', "a.ts", {"a", "b"}), ('import x from "~/ui/a.js"', "a.ts", {"a", "b"}), ("the a in a comment", "a.ts", {"a"}),
                                      ('import x from "../ui/list"', "ui/list/index.ts", {"b"}), (f'import x from "../../{layout}"', layout, {"b"}),
                                      (f'import x from "../../{layout}"', layout.replace("dialog", "menu"), set())):
                Path("b.ts").write_text(text)
                self.assertEqual(self.borrow(["b.ts", "c.ts", "gone.ts", "theme.json"], [edit])[1], found, text)
            os.chdir(before)

    def test_landed_rust_makes_everything_unknown_and_selects_nothing_more(self):
        for landed in ("packages/nsh/ext/a.rs", "packages/nsh/patches/nsh/0001.patch", "bun.lock"):
            self.assertEqual(self.borrow([landed], ["a.ts"]), (set(), {"a"}, {"a", "b", "c"}))

    def test_a_test_from_a_landing_is_unknown_and_the_authors_own_is_not(self):
        self.assertEqual(self.borrow(["landed"], ["mine"], ("a", "landed", "mine")), ({"a"}, {"landed", "mine"}, {"landed"}))


if __name__ == "__main__":
    unittest.main()
