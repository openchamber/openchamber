import contextlib
import hashlib
import io
import json
import os
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import run
from baseline import affected, classify, gate_failures, publish, racy, read, save, unsettled
import engine
from engine import Lost, check_killed
from pool import LANDING, RECORD, Pool, shares

HOLD = """
import sys, time
sys.path.insert(0, sys.argv[1])
from pool import Pool
with Pool(sys.argv[2], "other", int(sys.argv[3]), 4) as pool:
    for _ in range(int(sys.argv[3])): pool.take()
    print(pool.state["held"], flush=True)
    time.sleep(60)
"""


def other(folder, want):
    child = subprocess.Popen([sys.executable, "-B", "-c", HOLD, str(Path(__file__).parent), folder, str(want)], stdout=subprocess.PIPE)
    return child, int(child.stdout.readline())


class PoolTests(unittest.TestCase):
    def test_parts_are_equal_and_nothing_is_left_unused(self):
        self.assertEqual(shares([10]), [10])
        self.assertEqual(shares([10, 10]), [8, 8])
        self.assertEqual(shares([10, 1]), [10, 1])
        self.assertEqual(shares([10, 10, 10]), [6, 5, 5])
        self.assertEqual(shares([1] * 18), [1] * 16 + [0, 0])
        self.assertEqual(shares([10, 10, 10, 10], 16, [4, 0, 0, 0]), [4, 4, 4, 4])
        self.assertEqual(shares([10, 2, 10], 16, [4, 0, 0]), [7, 2, 7])

    def test_a_full_pool_says_who_runs_and_a_dead_run_frees_it(self):
        with tempfile.TemporaryDirectory() as folder:
            child, held = other(folder, 4)
            try:
                self.assertEqual(held, 4)
                with Pool(folder, "mine", 2, 4) as mine:
                    self.assertEqual(mine.take(), {"position": 1, "waiting": 1, "busy": "other (4)"})
                    with Pool(folder, "later", 2, 4) as later:
                        self.assertEqual(later.take()["position"], 2)
                        child.kill()
                        child.wait()
                        self.assertIsNone(mine.take())
                        self.assertIsNone(later.take())
                        self.assertIsNone(mine.take())
                        self.assertIsNone(later.take())
                        self.assertEqual(mine.take()["position"], 0)
            finally:
                child.kill()
                child.wait()
                child.stdout.close()

    def test_a_running_run_leaves_the_last_place_to_a_waiting_one(self):
        with tempfile.TemporaryDirectory() as folder, Pool(folder, "a", 4, 4) as a:
            for _ in range(3):
                self.assertIsNone(a.take())
            with Pool(folder, "b", 4, 4) as b:
                self.assertIsNotNone(a.take())
                self.assertIsNone(b.take())
                a.give(3)
                self.assertIsNone(b.take())

    def test_the_recorder_gets_its_part_before_everybody(self):
        self.assertEqual(shares([10] * 11, 16, [0] * 10 + [8]), [1] * 8 + [0, 0, 8])
        with tempfile.TemporaryDirectory() as folder, Pool(folder, "a", 4, 4) as a:
            for _ in range(3):
                self.assertIsNone(a.take())
            with Pool(folder, "b", 4, 4) as b, Pool(folder, RECORD + "x", 4, 4) as record:
                self.assertIsNotNone(b.take())
                self.assertIsNone(record.take())
                a.give(3)
                self.assertIsNotNone(b.take())
                self.assertIsNone(record.take())
                a.give(3)
                self.assertIsNotNone(record.take())
                self.assertIsNone(b.take())

    def test_a_landing_gets_half_of_the_places_first(self):
        with tempfile.TemporaryDirectory() as folder, Pool(folder, "a", 16, 16) as a:
            while a.take() is None:
                pass
            self.assertEqual(a.state["held"], 16)
            with Pool(folder, "b", 16, 16) as b, Pool(folder, LANDING, 16, 16) as landing, Pool(folder, RECORD + "x", 16, 16) as record:
                for run in [landing] * 8 + [record] * 4:
                    a.give(16)
                    self.assertIsNotNone(b.take())
                    self.assertIsNone(run.take())
                a.give(16)
                self.assertIsNone(b.take())
                self.assertEqual((landing.state["held"], record.state["held"]), (8, 4))


class UnreadTests(unittest.TestCase):
    def test_only_a_reader_that_left_counts(self):
        read_end, write_end = os.pipe()
        with os.fdopen(write_end, "w") as output, tempfile.TemporaryFile() as file:
            self.assertFalse(run.unread(output))
            os.close(read_end)
            self.assertTrue(run.unread(output))
            self.assertFalse(run.unread(file))
        self.assertFalse(run.unread(io.StringIO()))

    def test_a_run_nobody_reads_gives_its_places_back(self):
        started = []

        async def once(*_):
            started.append(1)
            return [], []

        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, NSH_TEST_POOL=folder), \
                patch.multiple(run, run=once, unread=lambda _: len(started) == 2), self.assertRaisesRegex(SystemExit, "is gone"):
            run.asyncio.run(run.suite(["a", "b", "c", "d"], 1, 1))
        self.assertEqual(len(started), 2)
        self.assertEqual(list(Path(folder).glob("*.json")), [])

    def test_a_run_notes_what_each_result_was_made_of(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for name in ("host", "bundler", ".nsh/rust/description.json", "a.ts", "b.ts"):
                (root / name).parent.mkdir(parents=True, exist_ok=True)
                (root / name).write_text(name)

            async def once(file, *_):
                return [dict(name="works", status="Passed", failure=None, elapsed=time.time())], [file.name, f"packages/nsh/.nsh/tmp{time.time()}/a.run.js", *(["optional.md"] if file.name == "b.ts" else [])]

            with patch.dict(os.environ, NSH_TEST_POOL=str(root / "pool"), LOOP_WORK=str(root / "work/copy")), \
                    patch.multiple(run, run=once, ROOT=root, NSH=root, HOST=root / "host", COMPILER=root / "bundler", TOOLS=root / "tools"):
                for text, optional in (("one", False), ("one", False), ("two", False), ("two", True)):
                    (root / "a.ts").write_text(text)
                    if optional:
                        (root / "optional.md").write_text("now here")
                    self.assertEqual(set(run.asyncio.run(run.suite(["a.ts", "b.ts"], 1, 1))), {"a.ts", "b.ts"})
            rows = [json.loads(line) for line in (root / "test-inputs.jsonl").read_text().splitlines()]
        self.assertEqual([(row["file"], row["copy"], row["passed"]) for row in rows], [("a.ts", "copy", True), ("b.ts", "copy", True)] * 4)
        self.assertEqual([[len({row[key] for row in rows if row["file"] == file}) for key in ("inputs", "result")] for file in ("a.ts", "b.ts")], [[2, 1], [2, 1]])

    def test_only_a_few_files_bundle_at_once_and_then_all_run_together(self):
        for copy, most in (("chat", run.BUNDLING), (None, 8)):
            state = dict(bundling=0, running=0, bundled=0, ran=0)

            async def once(file, _, opened):
                def more(key, number, top):
                    state[key] += number
                    state[top] = max(state[top], state[key])
                more("bundling", 1, "bundled")
                more("running", 1, "ran")
                await run.asyncio.sleep(0.02)
                more("bundling", -1, "bundled")
                if file.name != "never":  # A file that fails before it has a page must not keep the place.
                    opened()
                    opened()
                    await run.asyncio.sleep(0.3)
                more("running", -1, "ran")
                return [], []

            with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, NSH_TEST_POOL=folder), patch.multiple(run, run=once):
                os.environ.pop("LOOP_WORK", None)
                if copy:
                    os.environ["LOOP_WORK"] = f"{folder}/{copy}"
                report = run.asyncio.run(run.suite(["never", *map(str, range(11))], 8, 1))
            self.assertEqual((len(report), state["bundled"], state["ran"]), (12, most, 8), copy or "a landing")

    def test_a_long_run_says_how_far_it_is(self):
        async def once(*_):
            await run.asyncio.sleep(0.05)
            return [], []

        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, NSH_TEST_POOL=folder), \
                patch.multiple(run, run=once, TOLD_EVERY=0.02), contextlib.redirect_stdout(io.StringIO()) as said:
            report = run.asyncio.run(run.suite(["a", "b", "c"], 1, 1))
        self.assertEqual(len(report), 3)
        self.assertIn("0 of 3 files done", said.getvalue())
        self.assertIn("2 of 3 files done", said.getvalue())


class OpeningTests(unittest.TestCase):
    def host(self, events, replied=lambda: None):
        """A made-up test host that asks for these."""
        class Host:
            returncode, stdin = 0, SimpleNamespace(write=lambda _: replied())

            async def wait(self):
                return 0

            async def communicate(self):
                return None, None

            @property
            async def stderr(self):
                for event in events:
                    yield json.dumps(event).encode()

        async def drain():
            return None

        async def spawn(*_, **__):
            host = Host()
            host.stdin.drain = drain
            return host
        return spawn

    def test_a_learned_page_is_ready_before_the_host_starts_the_tests(self):
        did, built = [], {}

        async def build(event, *_):
            did.append(event["kind"])
            return dict(built=built.get(event["kind"], "js"))

        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            for name in ("a.test.tsx", "App"):
                (root / name).touch()
            test, app = (dict(nsh_test="build", kind=kind, entry=str(root / entry)) for kind, entry in (("test_file", "a.test.tsx"), ("app", "App")))
            result = dict(nsh_test="result", result=dict(name="works", status="Passed", failure=None))
            learns = ["test_file", "replied", "app", "opened", "replied"]
            with patch.multiple(engine, ROOT=root, ENTRIES=root / "entries", build=build):
                for events, broken, expected in (
                        ([test, app, result], {}, learns), ([test, app, result, app], {}, ["test_file", "app", "replied", "opened", "replied", "app", "opened", "replied"]),
                        ([test, result], dict(test_file="failed"), ["test_file", "replied"]),
                        # The file opens no page any more: it has bundled one for nothing once, and then it is forgotten.
                        ([test, result], {}, ["test_file", "app", "replied", "opened"]), ([test, result], {}, ["test_file", "replied"]), ([test, app, result], {}, learns)):
                    did.clear()
                    built.clear()
                    built.update(broken)
                    with patch.object(engine, "spawn", self.host(events, lambda: did.append("replied"))):
                        run.asyncio.run(engine.execute(root / "a.test.tsx", root, [], set(), [], lambda: did.append("opened")))
                    self.assertEqual(did, expected)
                # One that names a deleted app learns the new one.
                entry = next((root / "entries").iterdir())
                for old in ("{}", json.dumps(dict(app, entry="Gone"))):
                    entry.write_text(old)
                    with patch.object(engine, "spawn", self.host([test, app, result])):
                        run.asyncio.run(engine.execute(root / "a.test.tsx", root, [], set(), [], lambda: None))
                    self.assertEqual(json.loads(entry.read_text())["entry"], "App")

    def test_the_place_is_free_once_the_page_is_bundled(self):
        """The real `execute` with a made-up test host."""
        result = dict(nsh_test="result", result=dict(name="works", status="Passed", failure=None))
        test_file, app = (dict(nsh_test="build", kind=kind, entry="x") for kind in ("test_file", "app"))
        for name, text, events, expected in (
                ("a.test.tsx", "", [test_file, app, result], ["test_file", "app", "opened"]),
                ("a.test.tsx", "", [test_file, result, app, result], ["test_file", "app", "opened"]),  # Its first test needs no page.
                ("a.test.ts", 'await open("x")', [test_file, result, app], ["test_file", "app", "opened"]),
                ("a.test.ts", "", [test_file, result], ["test_file", "opened"]), ("a.test.tsx", "", [test_file, result], ["test_file"])):
            did = []

            async def build(event, *_):
                did.append(event["kind"])
                return {}

            with tempfile.TemporaryDirectory() as folder, patch.multiple(engine, spawn=self.host(events), build=build):
                file = Path(folder) / name
                file.write_text(text)
                run.asyncio.run(engine.execute(file, Path(folder), [], set(), [], lambda: did.append("opened")))
            self.assertEqual(did, expected, name)

    def test_the_page_of_the_first_test_is_bundled_before_its_time_runs(self):
        did, shown = [], []

        async def build(event, file, work, found):
            did.append((event["kind"], Path(event["entry"]).name))
            if broken and event["kind"] == "app" and len(did) < 2:
                raise RuntimeError("does not compile")
            found.add(Path(event["entry"]))
            return Path(event["entry"]).name

        with tempfile.TemporaryDirectory() as folder, patch.multiple(engine, ROOT=Path(folder).resolve(), ENTRIES=Path(folder) / "entries", build=build):
            root = Path(folder).resolve()
            for name in ("App", "Other", "a.test.tsx"):
                (root / name).touch()
            asks = lambda name: dict(nsh_test="build", kind="app", entry=str(root / name))
            for opens, broken, expected in (("App", False, ["App"]), ("App", False, ["App"]), ("Other", False, ["App", "Other"]), ("Other", False, ["Other"]), ("Other", True, ["Other", "Other"])):
                did.clear()
                ahead, found = engine.Ahead(root / "a.test.tsx", root), set()

                async def play():
                    await ahead.build()
                    shown.append(len(did))
                    return await ahead.take(asks(opens), found)
                self.assertEqual(run.asyncio.run(play()), opens)
                self.assertEqual(([name for _, name in did], found), (expected, {root / opens}))
            self.assertEqual(shown, [0, 1, 1, 1, 1])  # The first run of a file learns, the others know.
            (root / "Other").unlink()
            did.clear()
            run.asyncio.run(engine.Ahead(root / "a.test.tsx", root).build())
            self.assertEqual(did, [])


class BundlingTests(unittest.TestCase):
    def test_the_worker_says_how_many_pages_are_bundled_at_once(self):
        with tempfile.TemporaryDirectory() as folder:
            told, most = Path(folder) / "told", []
            told.write_text('{"bundles": 3}')

            async def once(file, timeout, opened):
                most.append(gate[0].now)
                await run.asyncio.sleep(0.01)
                if len(most) == 6:
                    told.write_text('{"bundles": 1}')
                elif len(most) == 12:
                    told.unlink()
                opened()
                return [], []
            gate, real = [], run.Bundling
            with patch.dict(os.environ, NSH_TEST_POOL=folder + "/pool", NSH_TEST_BUNDLES=str(told), LOOP_WORK="copy"), patch.object(run, "run", once), \
                    patch.object(run, "Bundling", lambda size: gate.append(real(size)) or gate[-1]):
                report = run.asyncio.run(run.suite([f"packages/nsh/{number}.test.ts" for number in range(16)], 10, 1))
        self.assertEqual((len(report), max(most[:6]), max(most[10:]), gate[0].now), (16, 3, 1, 0), most)
        self.assertEqual(real(4).limit(), 4, "without a word from the worker as before")


class LostTests(unittest.TestCase):
    flakes = None

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        noted = patch.object(run, "FLAKES", Path(folder.name) / "flakes")
        noted.start()
        self.addCleanup(noted.stop)

    def test_only_a_kill_from_outside_is_a_loss(self):
        for number, word in ((signal.SIGKILL, "memory"), (signal.SIGTERM, "systemd")):
            with self.assertRaisesRegex(Lost, word):
                check_killed(SimpleNamespace(returncode=-number), "test host")
        for code in (0, 1, -signal.SIGABRT, -signal.SIGSEGV):
            check_killed(SimpleNamespace(returncode=code), "test host")

    def play(self, *rounds, kills=(0,), arguments=("a.test.ts",), baseline=True, tip="a" * 40, landed=None, state="skipped", changes=(), ask=False, answers=None, races=(), earlier=None):
        """Runs main() with one test file that ends as `rounds` say. With `landed` the tip has no record, and those paths changed
        since the record of commit b. `kills` is the count of the kernel after each round. `state` says whether its own was skipped or is still to come."""
        passed = dict(name="press", status="Passed", failure=None)
        bad = dict(name="press", status="Failed", failure=dict(message="broken"))
        gone = dict(name="[file]", status="Failed", failure=dict(message="INFRASTRUCTURE: killed"), lost=True)
        left = [dict(passed=passed, bad=bad, gone=gone, other=dict(bad, failure=dict(message="late")), limit=dict(bad, failure=dict(message="the test did not end in 30 s")), blank=dict(bad, failure=dict(message="the app rendered nothing in 5 s")), over=dict(bad, name="[file]", failure=dict(message="file exceeded 360s")), both=[bad, gone])[name] for name in rounds]

        ran = []
        async def once(*_):
            ran.append(1)
            end = left.pop(0)
            return [dict(item) for item in end] if isinstance(end, list) else [dict(end)], []

        with tempfile.TemporaryDirectory() as folder, contextlib.redirect_stdout(io.StringIO()) as out:
            before = {"packages/nsh/a.test.ts": dict(results=[passed], deps=[])} if baseline is True else baseline or {}
            (Path(folder) / "changes.json").write_text(json.dumps(changes))
            nearest = dict(NSH_TEST_ASK="1") if ask else {}
            racing = dict(racy=lambda *_: (set(races), {})) if races else {}
            if answers is not None:
                (Path(folder) / "answers.json").write_text(json.dumps(answers))
                nearest["LOOP_WORK"], report = folder, Path(folder) / "one"
                report.mkdir()
                (report / "ask.json").write_text(json.dumps({"packages/nsh/a.test.ts": {}}))
                save(report / "results.json.gz", {"packages/nsh/a.test.ts": dict(results=[dict(left.pop(0))], seconds=1, deps=[])})
                arguments = (*arguments, "--answered", str(report))
            if landed is not None:
                mark = Path(folder) / "tips" / tip / (state or "")
                if state:
                    mark.parent.mkdir(parents=True)
                    mark.touch()
                (Path(folder) / "nearest.json").write_text(json.dumps(dict(commit="b" * 40, changes=landed, answers=list(earlier or {}))))
                for commit, row in (earlier or {}).items():
                    kept = Path(folder) / "test-answers" / commit / f"{hashlib.sha256(b'packages/nsh/a.test.ts').hexdigest()[:20]}.json"
                    kept.parent.mkdir(parents=True)
                    kept.write_text(json.dumps(row))
                nearest, before = dict(nearest, NSH_TEST_NEAREST=folder + "/nearest.json"), {"b" * 40: before, tip: {}}
            with patch.dict(os.environ, NSH_TEST_POOL=folder + "/pool", NSH_TEST_REPORTS=folder, NSH_TEST_TIP=tip, NSH_TEST_CHANGES=folder + "/changes.json", **nearest), \
                    patch.multiple(run, TOOLS=run.TOOLS if landed is None else Path(folder) / "tools", FLAKES=self.flakes or Path(folder) / "flakes", run=once, read=lambda _, commit: before.get(commit, before), discover=lambda: ["packages/nsh/a.test.ts"],
                                   restore_layouts=lambda _: None, kills=lambda: kills[min(len(ran), len(kills)) - 1] if ran else 0, idle=lambda: True, queued=lambda: False, **racing), patch.object(sys, "argv", ["run.py", *arguments]):
                code = run.main()
                self.asked = next((json.loads(path.read_text()) for path in Path(folder).glob("*/*/ask.json")), None)
                return code, out.getvalue()

    def test_a_lost_file_is_never_an_ordinary_failure(self):
        code, text = self.play("gone", "passed")
        self.assertEqual((code, "Running 1 lost files again" in text, "LOST" in text), (0, True, False), text)
        code, text = self.play("gone", "gone")
        self.assertEqual(code, 3)
        self.assertIn("LOST packages/nsh/a.test.ts", text)
        self.assertIn("INFRASTRUCTURE FAILURE", text)

    def test_a_commit_that_nothing_has_prepared_yet_compares_with_the_record_before_it(self):
        known = {"packages/nsh/a.test.ts": dict(results=[dict(name="press", status="Failed", failure=dict(message="broken"))], deps=["b.ts"])}
        for changes, expected in ((["b.ts"], 0), ([], 0)):
            for arguments in (("a.test.ts",), ("--affected",)):
                code, text = self.play("bad", baseline=known, changes=changes, landed=["other.ts"], state=None, arguments=arguments, ask=True)
                self.assertEqual((code, "no NSH test reads" in text or "KNOWN" in text or not changes), (expected, True), text)
        self.assertEqual(self.play("bad", baseline=known, changes=["b.ts"], landed=["b.ts"], state=None, arguments=("a.test.ts",), ask=True)[0], 0, "it failed before too")
        self.assertEqual(self.play("other", baseline=known, changes=["b.ts"], landed=["b.ts"], state=None, arguments=("a.test.ts",), ask=True)[0], run.ASKS)

    def test_a_second_try_explains_only_the_kills_before_it(self):
        self.assertEqual(self.play("gone", "passed", kills=(1, 1))[0], 0)
        code, text = self.play("gone", "passed", kills=(1, 2))
        self.assertEqual((code, "(1 killed for memory)" in text), (3, True), text)
        code, text = self.play("both", "passed")
        self.assertEqual((code, "A test had failed in 1 of them before. One that passes now fails sometimes: packages/nsh/a.test.ts" in text), (0, True), text)
        code, text = self.play("gone", "other", baseline={"packages/nsh/a.test.ts": dict(results=[dict(name="another", status="Passed", failure=None)], deps=[])}, arguments=("a.test.ts",))
        self.assertIn("Test did not run", text)

    def test_a_record_retries_a_lost_file_and_stores_a_second_loss_as_not_run(self):
        file, tip = "packages/nsh/a.test.ts", "a" * 40
        for rounds, names in ((("gone", "passed"), ["press"]), (("gone", "gone"), ["[file]"])):
            with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, NSH_TEST_BASELINES=folder):
                code, text = self.play(*rounds, arguments=("--record", tip), baseline=False)
                self.assertEqual(code, 0)
                self.assertIn("lost files again", text)
                stored = read(Path(folder), tip)
                self.assertEqual([item["name"] for item in stored[file]["results"]], names)
        self.assertEqual(affected({file}, stored, []), {file})
        # Nothing to compare with, so no repeats either.
        code, text = self.play("bad", baseline=stored)
        self.assertEqual(code, 1)
        self.assertIn("UNKNOWN packages/nsh/a.test.ts ›", text)
        self.assertNotIn("NEW packages", text)
        self.assertNotIn("KNOWN packages", text.replace("UNKNOWN", ""))
        self.assertEqual(self.play("gone", "gone", baseline=stored)[0], 3)

    def test_a_skipped_tip_compares_with_the_last_record_before_it(self):
        file = "packages/nsh/a.test.ts"
        bad = dict(name="press", status="Failed", failure=dict(message="broken"))
        rows = {file: dict(results=[bad], deps=["packages/nsh/read.ts"])}
        code, text = self.play("bad", baseline=rows, landed=["packages/nsh/other.ts"])
        self.assertEqual(code, 0)
        self.assertIn(f"\nKNOWN {file}", text)
        code, text = self.play("other", "other", "other", baseline=rows, landed=["packages/nsh/other.ts"])
        self.assertEqual(code, 1)
        self.assertIn(f"\nNEW {file}", text)
        # Something the file reads landed since: the same failure to the word is known all the same, another one is not decided.
        code, text = self.play("bad", baseline=rows, landed=["packages/nsh/read.ts"])
        self.assertEqual((code, f"\nKNOWN {file}" in text, "fails on the base bbbbbbbbbb too" in text), (0, True, True))
        # One round only: a repeat would find no second one.
        for ending, once, label in (("other", {}, "UNKNOWN"), ("other", dict(NSH_TEST_ONCE="1"), "NEW?")):
            with patch.dict(os.environ, once):
                code, text = self.play(ending, baseline=rows, landed=["packages/nsh/read.ts"])
            self.assertEqual((code, f"\n{label} {file}" in text, f"\nKNOWN {file}" in text, f"\nNEW {file}" in text), (1, True, False, False))
        hold = dict(name="hold", status="Passed", failure=None)
        code, text = self.play("bad", baseline={file: dict(rows[file], results=[bad, hold])}, landed=["packages/nsh/read.ts"])
        self.assertEqual((code, f"\nKNOWN {file}" in text, "Test did not run: hold" in text), (1, True, True))
        # The clean base of a later landing showed it.
        tip, late, passed = "a" * 40, dict(results=[dict(bad, failure=dict(message="late"))], deps=[]), dict(results=[dict(bad, status="Passed", failure=None)], deps=[])
        for ending, earlier, known in (("other", {tip: late}, "aaaaaaaaaa"), ("other", {"c" * 40: late}, None), ("other", {"d" * 40: late, "c" * 40: late}, "dddddddddd"),
                                       # The last run of the clean base decides, so a repair counts.
                                       ("bad", {tip: passed}, None), ("bad", {"c" * 40: passed}, None), ("bad", {"c" * 40: dict(results=[bad], deps=[])}, "cccccccccc")):
            code, text = self.play(ending, baseline=rows, landed=["packages/nsh/read.ts"], earlier=earlier)
            self.assertEqual((code, f"\nKNOWN {file}" in text, f"fails on the base {known} too" in text), (0, True, True) if known else (1, False, False), (ending, earlier))
        # A landing worked on this very component, and may have repaired it: a landing needs the answer, the author sees it as known.
        for landed in ([file], ["packages/nsh/units/a/registration.md"]):
            again = dict(baseline={file: dict(rows[file], deps=landed)}, landed=landed)
            code, text = self.play("bad", **again)
            self.assertEqual((code, f"\nUNKNOWN {file}" in text), (1, True), landed)
            with patch.dict(os.environ, NSH_TEST_ONCE="1"):
                code, text = self.play("bad", **again)
                self.assertEqual((code, f"\nKNOWN {file}" in text, "but its component landed since" in text), (0, True, True), landed)
                self.assertEqual((self.play("bad", ask=True, **again)[0], list(self.asked)), (run.ASKS, [file]))
        self.assertEqual(self.play("passed", baseline=rows, landed=["packages/nsh/read.ts"])[0], 0)

    def test_a_landed_component_takes_its_other_test_files_along(self):
        red = dict(results=[dict(name="press", status="Failed", failure=dict(message="broken"))], deps=[])
        rows = {f"packages/nsh/tests/ui/{name}.test.tsx": red for name in ("git-header", "git-header-menus", "git-headers")}
        found = run.remembered(rows, set(rows), rows, dict(commit="b" * 40, changes=["packages/nsh/units/git-header/registration.md"]), set(), "a" * 40)
        self.assertEqual({Path(file).name for file, row in found.items() if row["open"]}, {"git-header.test.tsx", "git-header-menus.test.tsx"})

    def test_an_answer_cut_short_keeps_what_the_record_saw_come_and_go(self):
        file, late = "packages/nsh/a.test.ts", dict(name="press", status="Failed", failure=dict(message="late"))
        green = [dict(late, status="Passed", failure=None)]
        rows = {file: dict(results=green, flaky=[dict(late, times=2, failed=2, runs=5, most=1)], deps=["packages/nsh/read.ts"])}
        for short, label in ((dict(short=True), "KNOWN-FLAKY"), ({}, None)):
            with tempfile.TemporaryDirectory() as folder, patch.object(run, "TOOLS", Path(folder) / "tools"):
                kept = Path(folder) / "test-answers" / ("a" * 40) / f"{hashlib.sha256(file.encode()).hexdigest()[:20]}.json"
                kept.parent.mkdir(parents=True)
                kept.write_text(json.dumps(dict(results=green, deps=[], **short)))
                found = run.remembered({file: dict(results=[late])}, {file}, rows, dict(commit="b" * 40, changes=[], answers=["a" * 40]), set(), "a" * 40)
            self.assertEqual([found for _, found in run.classify([late], found[file])], [label])

    def test_a_failure_nobody_knows_is_asked_on_the_clean_base(self):
        file, late = "packages/nsh/a.test.ts", dict(name="press", status="Failed", failure=dict(message="late"))
        passed, bad = dict(late, status="Passed", failure=None), dict(late, failure=dict(message="broken"))
        flaky = dict(results=[passed], flaky=[dict(bad, times=2, failed=2, runs=5, most=1)], deps=["packages/nsh/read.ts"])
        known = dict(baseline={file: dict(flaky, flaky=[])}, landed=["packages/nsh/read.ts"])
        code, text = self.play("bad", ask=True, **known)
        self.assertEqual((code, self.asked[file]["flaky"], "UNKNOWN" in text), (run.ASKS, False, False))
        self.play("bad", ask=True, races=[file], **known)
        self.assertEqual((self.asked[file]["flaky"], self.asked[file]["rare"]), (True, False))
        self.play("bad", ask=True, landed=known["landed"], baseline={file: flaky})
        self.assertEqual((self.asked[file]["flaky"], self.asked[file]["rare"]), (True, True))
        for endings, code in ((["passed"], 0), (["gone", "gone"], 3)):
            self.assertEqual((self.play(*endings, ask=True, **known)[0], self.asked), (code, None))
        # The record shows the same failure, so nobody has to ask.
        same = {file: dict(results=[bad], deps=["packages/nsh/read.ts"])}
        self.assertEqual((self.play("bad", ask=True, landed=known["landed"], baseline=same)[0], self.asked), (0, None))
        self.assertEqual((self.play("other", ask=True, landed=known["landed"], baseline=same)[0], list(self.asked)), (run.ASKS, [file]))
        # An author at work gets one run of each file, whatever is known about it.
        with patch.dict(os.environ, NSH_TEST_ONCE="1"):
            for answers, code, label in (({file: dict(results=[passed])}, 1, "NEW"), ({}, 1, "NEW?"), ({file: dict(flaky, seen=[[3, [passed]], [2, [bad]]])}, 0, "KNOWN-FLAKY")):
                found, text = self.play("bad", answers=answers, **known)
                self.assertEqual((found, f"\n{label} {file}" in text, "Running 1 files again" in text), (code, True, False), label)
            code, text = self.play("other")
            self.assertEqual((code, "NEW" in text, "again" in text), (1, True, False))
        # What the clean base did there decides, and a failure of the edit is repeated as always.
        for rounds, answers, code, label in ((("bad",), {file: dict(results=[bad])}, 0, "KNOWN"), (("bad", "bad", "bad"), {file: dict(results=[passed])}, 1, "NEW"),
                                             (("bad", "passed", "bad"), {file: dict(results=[late])}, 5, "UNSTABLE"), (("bad",), {}, 1, "UNKNOWN"),
                                             (("bad", "bad", "passed"), {file: dict(flaky, seen=[[3, [passed]], [2, [bad]]])}, 0, "KNOWN-FLAKY")):
            found, text = self.play(*rounds, answers=answers, **known)
            self.assertEqual(found, code, label)
            self.assertIn(f"\n{label} {file}", text)
            self.assertNotIn("Comparing with", text)
        found, text = self.play("bad", "bad", "bad", answers={file: dict(results=[passed], seen=[[5, [passed]]])}, landed=known["landed"], baseline={file: flaky})
        self.assertIn("5 clean runs on your base did not", text)
        # A known failure doesn't hide that the edit keeps another test from running.
        other = dict(passed, name="hold")
        code, text = self.play("bad", answers={file: dict(results=[bad, other])}, **known)
        self.assertEqual((code, "Test did not run: hold" in text), (1, True))
        # A record that finished meanwhile knows more than one clean run.
        code, text = self.play("bad", "bad", "passed", answers={file: dict(results=[passed])}, baseline={file: flaky})
        self.assertEqual((code, f"KNOWN-FLAKY {file}" in text), (0, True))

    def test_the_clean_base_repeats_a_file_that_races(self):
        file, bad = "packages/nsh/a.test.ts", dict(name="press", status="Failed", failure=dict(message="broken"))
        passed, killed, late = dict(bad, status="Passed", failure=None), dict(name="[file]", status="Failed", failure=dict(message="timeout")), dict(bad, failure=dict(message="late"))
        for flaky, rounds, seen in ((False, [passed], None), (True, [bad, bad], 2), ("rare", [bad, bad, passed, passed, bad], 5), (True, [bad, passed, passed, passed, passed], 5), (True, [late, late, passed, passed, bad], 5), (True, [passed, bad, bad, bad, bad], 5), (True, [passed, killed, passed, passed, passed], 4), (False, [killed], "none")):
            left = list(rounds)

            async def suite(files, *_):
                return {name: dict(results=[left.pop(0)], seconds=1, deps=[]) for name in files}
            with tempfile.TemporaryDirectory() as folder, patch.object(run, "suite", suite):
                run.answer({file: dict(flaky=bool(flaky), rare=flaky == "rare", results=[bad], signs=["own"])}, SimpleNamespace(jobs=1, timeout=1), Path(folder))
                rows = json.loads((Path(folder) / "answers.json").read_text())
            self.assertEqual((left, sum(times for times, _ in rows[file].get("seen", [])) or None if rows else "none"), ([], seen))
            # Enough for whoever asks about this failure, and the worker sees that for which ones.
            self.assertEqual(rows and rows[file].get("shows"), sorted(["own", *run.signs([bad])]) if seen == 2 else {} if not rows else None)
        # One that comes and goes for an author runs until the clean base has shown the same test fail, eight times at most.
        for rounds in ([bad], [late, passed], [passed, late], [passed, passed, passed, bad], [passed] * 8):
            left = list(rounds)

            async def suite(files, *_):
                return {name: dict(results=[left.pop(0)], seconds=1, deps=[]) for name in files}
            with tempfile.TemporaryDirectory() as folder, patch.object(run, "suite", suite):
                run.answer({file: dict(flaky=True, rare=True, unsteady=True, results=[bad], signs=["own"])}, SimpleNamespace(jobs=1, timeout=1), Path(folder))
                found = json.loads((Path(folder) / "answers.json").read_text())[file]
            self.assertEqual((left, sum(times for times, _ in found["seen"]), found.get("short", False)), ([], len(rounds), len(rounds) == 2), rounds)
        self.assertEqual(rows, {})
        self.assertEqual((len(run.signs([bad, bad])), set(run.signs([bad])) < set(run.signs([bad, bad])), set(run.signs([late])) & set(run.signs([bad]))), (2, True, set()))
        # A kill that no file reports leaves no answer of that round.
        killed, left = iter([0, 1, 1, 1]), [bad, passed]
        with tempfile.TemporaryDirectory() as folder, patch.multiple(run, suite=suite, kills=lambda: next(killed)):
            run.answer({file: dict(flaky=False, results=[bad])}, SimpleNamespace(jobs=1, timeout=1), Path(folder))
            self.assertEqual(json.loads((Path(folder) / "answers.json").read_text())[file]["results"], [passed])

    def test_a_tip_without_a_record_gets_a_verdict_of_every_affected_file(self):
        rows = {"packages/nsh/a.test.ts": dict(results=[dict(name="press", status="Passed", failure=None)], deps=[])}
        for landed, changes, runs in ((["bun.lock"], ["bun.lock"], True), (["bun.lock"], ["packages/nsh/other.ts"], False), (["packages/nsh/ext/a.rs"], ["packages/nsh/other.ts"], False)):
            for state in ("skipped", "record.json", "tip.json", None):  # Passed over, still to come, neither, and not even prepared.
                found, text = self.play(*["passed"] * runs, arguments=("--affected", "--wide"), baseline=rows, landed=landed, changes=changes, state=state)
                self.assertEqual((found, "Running 1 of 1 files" in text), (0, runs), text)
                self.assertNotIn("loop update", text)
        # What the record cannot tell the clean base has to.
        self.assertEqual(self.play("bad", arguments=("--affected", "--wide"), baseline=rows, landed=["bun.lock"], changes=["bun.lock"], ask=True)[0], run.ASKS)
        self.assertEqual(list(self.asked), ["packages/nsh/a.test.ts"])
        # A file that passes with fewer tests than before: the edit stopped one, or a landing removed it.
        file, press, hold = "packages/nsh/a.test.ts", *(dict(name=name, status="Passed", failure=None) for name in ("press", "hold"))
        case = dict(arguments=("--affected", "--wide"), baseline={file: dict(results=[press, hold], deps=["bun.lock"])}, landed=["bun.lock"], changes=["bun.lock"])
        self.assertEqual(self.play("passed", ask=True, **case)[0], run.ASKS)
        self.assertEqual(list(self.asked), [file])
        # Also a test that only a later landing brought. A landing that removed one settles it.
        for before, later, code in ([press], [press, hold], run.ASKS), ([press, hold], [press], 0):
            again = {**case, "baseline": {file: dict(results=before, deps=["bun.lock"])}}
            self.assertEqual(self.play("passed", ask=True, earlier={"c" * 40: dict(results=later, deps=[])}, **again)[0], code)
        with patch.dict(os.environ, NSH_TEST_ONCE="1"):
            self.assertIn(f"UNKNOWN {file}", self.play("passed", **case)[1])
        for answers, code, said in ({}, 1, "UNKNOWN"), ({file: dict(results=[press, hold])}, 1, "NEW"), ({file: dict(results=[press])}, 0, None):
            found, text = self.play(*["passed"] * 3, answers=answers, **case)
            self.assertEqual((found, "Test did not run: hold" in text, f"{said} {file}" in text), (code, bool(code), bool(code)), text)
        self.assertEqual(self.play("bad", baseline=rows, landed=["bun.lock"])[0], 1)

    def test_an_edit_that_reaches_every_test_runs_the_closest_of_them_whatever_landed(self):
        # A change with Rust once ran nothing at all, because other Rust had landed since the last record.
        rows = {"packages/nsh/a.test.ts": dict(results=[dict(name="press", status="Passed", failure=None)], deps=[])}
        for state in ("skipped", "record.json"):
            for ending, code in (("passed", 0), ("bad", 1)):
                found, text = self.play(ending, arguments=("--affected",), baseline=rows, landed=["packages/nsh/ext/a.rs"], changes=["packages/nsh/ext/b.rs"], state=state)
                self.assertEqual((found, "Running 1 of 1 files" in text), (code, True))

    def test_a_test_that_only_a_landing_leads_to_runs(self):
        self.addCleanup(os.chdir, os.getcwd())
        with tempfile.TemporaryDirectory() as folder:
            os.chdir(folder)
            lib = Path("packages/ui/src/lib")
            lib.mkdir(parents=True)
            (lib / "format.ts").write_text('import { pad } from "./newhelper";')
            (lib / "newhelper.ts").write_text("")
            rows = {"packages/nsh/a.test.ts": dict(results=[dict(name="press", status="Passed", failure=None)], deps=[str(lib / "format.ts")])}
            for edit, ran in (("newhelper.ts", True), ("nobody.ts", False)):
                code, text = self.play(*["passed"] * ran, arguments=("--affected",), baseline=rows, landed=[str(lib / "format.ts")], changes=[str(lib / edit)])
                self.assertEqual((code, "Running 1 of 1 files" in text), (0, ran), text)

    def test_a_tip_whose_record_is_still_to_come_borrows_too(self):
        file = "packages/nsh/a.test.ts"
        bad = dict(name="press", status="Failed", failure=dict(message="broken"))
        rows = {file: dict(results=[bad], deps=["packages/nsh/read.ts"])}
        code, text = self.play("bad", baseline=rows, landed=["packages/nsh/other.ts"], state="record.json")
        self.assertEqual(code, 0)
        self.assertIn("has no record yet. Comparing with bbbbbbbbbb", text)
        self.assertIn(f"\nKNOWN {file}", text)
        self.assertEqual(self.play("bad", baseline=rows, landed=["packages/nsh/read.ts"], state="record.json")[0], 0)
        self.assertEqual(self.play("other", baseline=rows, landed=["packages/nsh/read.ts"], state="record.json")[0], 1)

    def test_a_borrowed_record_that_is_not_done_says_so(self):
        rows = {"packages/nsh/a.test.ts": dict(results=[dict(name="press", status="Passed", failure=None)], deps=[])}
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, NSH_TEST_BASELINES=folder):
            self.assertNotIn("still repeating", self.play("passed", baseline=rows, landed=[])[1])
            unsettled(Path(folder), "b" * 40).touch()
            self.assertIn("still repeating", self.play("passed", baseline=rows, landed=[])[1])

    def test_tests_that_finished_before_the_kill_are_not_stored(self):
        rows = [dict(name="press", status="Passed", failure=None), dict(name="[file]", status="Failed", failure={"message": "x"}, lost=True)]
        with tempfile.TemporaryDirectory() as folder:
            publish(Path(folder), "b" * 40, {"f": dict(results=rows, deps=[])})
            self.assertEqual(read(Path(folder), "b" * 40)["f"]["results"], rows[1:])
            with self.assertRaises(ValueError):
                publish(Path(folder), "c" * 40, {"f": dict(results=[dict(name="[file]", status="Failed", failure={"message": "x"})], deps=[])})

    def test_a_failure_is_never_silent_whatever_the_repeats_say(self):
        for rounds, code, word in ((("bad", "bad", "bad"), 1, "NEW"), (("bad", "passed", "bad"), 5, "UNSTABLE"), (("bad", "passed", "passed"), 5, "1 of 3 runs")):
            found, text = self.play(*rounds)
            self.assertEqual(found, code)
            self.assertIn(word, text)
        self.assertEqual(self.play("passed")[0], 0)

    def test_a_loss_in_a_repeat_ends_as_a_loss(self):
        code, text = self.play("bad", "gone", "gone", "bad")
        self.assertEqual(code, 3)
        self.assertIn("NEW packages/nsh/a.test.ts", text)
        code, text = self.play("bad", "gone", "bad", "bad")
        self.assertEqual(code, 1)
        self.assertNotIn("INFRASTRUCTURE", text)

    def test_a_recorded_flake_that_always_fails_here_is_no_success(self):
        for rounds, clean, code, often, chance in ((("bad",) * 4, 20, 5, "4 of 4", "your edit most likely made it worse"), (("bad",) * 9, 5, 5, "9 of 9", "your edit most likely made it worse"), (("bad", "bad", "bad", "passed"), 5, 0, "3 of 4", None),
                                                   (("bad", "passed", "bad"), 20, 0, "2 of 3", None), (("passed",), 20, 0, None, None)):
            flaky = dict(name="press", status="Failed", failure=dict(message="broken"), times=2, failed=2, runs=clean, most=1)
            row = dict(results=[dict(name="press", status="Passed", failure=None)], deps=[], flaky=[flaky])
            found, text = self.play(*rounds, baseline={"packages/nsh/a.test.ts": row})
            self.assertEqual(found, code)
            self.assertEqual("It failed every time here" in text, bool(chance))
            self.assertIn(chance or "", text)
            if often:
                self.assertIn(f"failed in {often} runs, 2 of {clean} on the clean commit", text)

    def test_a_failure_that_the_clean_base_showed_once_runs_until_it_is_clear(self):
        """On 25 December one test failed three times in a row on a busy machine and in 1 of 5 clean runs. It was NEW, and a landing stopped."""
        file, passed, broken = "packages/nsh/a.test.ts", dict(name="press", status="Passed", failure=None), dict(name="press", status="Failed", failure=dict(message="broken"))
        clean = lambda message, times: dict(results=[passed], deps=[], seconds=1, seen=[[times, [dict(broken, failure=dict(message=message))]], [5 - times, [passed]]])
        always = dict(clean("broken", 1), seen=[[1, [broken]], [4, [dict(broken, failure=dict(message="another"))]]])
        for rounds, row, code, said in ((("bad",) * 3 + ("passed",), clean("broken", 1), 0, "RACES"), (("bad",) * 6, clean("broken", 1), 1, "NEW"), (("bad", "passed", "passed"), clean("broken", 1), 0, "RACES"),
                                        (("bad",) * 3, clean("another", 1), 1, "NEW"), (("bad",) * 3, clean("broken", 0), 1, "NEW"), (("bad",) * 3, always, 1, "NEW")):
            found, text = self.play(*rounds, baseline=False, answers={file: row})
            self.assertEqual((found, f"{said} {file}" in text), (code, True), (rounds, text))
        # With a record it comes and goes too, and then the clean base is asked, or somebody saw it there.
        self.assertEqual(self.play(*("bad",) * 3, "passed", baseline={file: clean("broken", 1)}, ask=True)[0], run.ASKS)

    def test_what_came_and_went_on_the_clean_base_is_known_to_all(self):
        file, bad = "packages/nsh/a.test.ts", dict(name="press", status="Failed", failure=dict(message="broken"))
        passed, always, late = dict(bad, status="Passed", failure=None), dict(bad, name="always"), dict(bad, name="late", failure=dict(message="the test did not end in 30 s"))
        with tempfile.TemporaryDirectory() as folder:
            self.flakes = Path(folder) / "flakes"
            with patch.object(run, "FLAKES", self.flakes):
                run.note_clean({file: [dict(results=[bad, always, late]), dict(results=[passed, always, dict(late, status="Passed", failure=None)])]})
            self.assertEqual([(row["name"], row["copy"]) for row in map(json.loads, self.flakes.read_text().splitlines())], [("press", run.CLEAN)])
            code, text = self.play("bad", "passed", "passed", ask=True)
            self.assertEqual((code, "it came and went in the clean base too" in text), (0, True), text)
            self.assertEqual(self.play("other", "passed", "passed", ask=True)[0], run.ASKS, "another failure of the same test")

    def test_what_counts_as_a_time_limit(self):
        for expected, messages in ((True, ("the test did not end in 30 s", "the test did not end in 1500 ms", "beforeEach: beforeEach did not end in 30 s", "file exceeded 360s",
                                           "the app rendered nothing in 5 s", "beforeAll: the app rendered nothing in 5 s", "the host did not take the step in 10 s",
                                           "the window did not answer in 10 s", "the app's clock did not get there in 5 s",
                                           "the engine did not take up a 100 ms move of the manual clock in 10000 ms (it was busy or stalled)",
                                           "the engine took up a 100 ms move of the manual clock and did not finish it in 20000 ms")),
                                   (False, ("the condition never held in 5000 ms; on screen: []", "expected 134 to be less than or equal to 2",
                                            "the app threw: Error: The server did not answer in 10 s", "expected \"the test did not end in 5 s\" to be \"\""))):
            for message in messages:
                self.assertEqual(run.limited(dict(failure=dict(message=message + "\n  at a"))), expected, message)

    def test_a_time_limit_that_the_file_keeps_when_it_runs_again_is_no_failure(self):
        for rounds, code, word in ((("limit", "passed"), 0, "SLOW UNDER LOAD packages/nsh/a.test.ts › press"), (("limit", "limit", "limit", "limit"), 1, "NEW"),
                                   (("limit", "bad", "bad", "bad"), 1, "broken"), (("blank", "passed"), 0, "SLOW UNDER LOAD"), (("blank", "blank", "blank", "blank"), 1, "NEW"), (("bad", "limit", "passed"), 5, "UNSTABLE"), (("limit", "limit", "limit", "passed"), 0, "SLOW")):
            found, text = self.play(*rounds)
            self.assertEqual((found, word in text), (code, True), (rounds, text))
        with patch.dict(os.environ, NSH_TEST_ONCE="1"):
            self.assertEqual((self.play("limit", "passed")[0], self.play("limit", "bad")[0]), (0, 1))
        # What the quick second run of a whole file showed is not the slow machine's.
        with patch.multiple(run, SLOWER=0, LONGER=0):
            self.assertEqual(self.play("limit", "bad", "passed", "passed")[0], 0)
        report = {"a": dict(results=[dict(name="[file]", status="Failed", failure=dict(message="file exceeded 360s"))], seconds=360, deps=[])}
        broken = [dict(name="press", status="Failed", failure=dict(message="expected 0 to be 1"))]
        with patch.object(run, "calmly", lambda *_: {"a": dict(results=broken, seconds=20, deps=[])}):
            run.unhurried(report, {}, None)
        self.assertEqual((report["a"]["results"], report["a"]["again"]), (broken, dict(press=20)))
        self.assertEqual(self.play("over", "passed")[0], 0)
        # A process killed for memory in the second run says nothing about the others.
        self.assertEqual(self.play("limit", "gone", "passed", "passed", kills=(0, 1, 1, 1))[0], 0)
        # The clean commit never ends in time either, so nobody has to look again.
        known = {"packages/nsh/a.test.ts": dict(results=[dict(name="press", status="Failed", failure=dict(message="the test did not end in 30 s"))], deps=[])}
        self.assertEqual(self.play("limit", baseline=known)[0], 0)

    def test_what_only_the_much_slower_first_run_showed_is_the_machine(self):
        good, bad = (dict(name="press", status=status, failure=failure) for status, failure in (("Passed", None), ("Failed", dict(message="expected 0 to be 1"))))
        for times, runs, left in (([60, 20, 30], [bad, good, good], 0), ([40, 20, 30], [bad, good, good], 1), ([3, 1, 1], [bad, good, good], 1), ([60, 20, 30], [bad, bad, good], 2), ([60, 20], [bad, good], 1)):
            report, shown = {"a": dict(results=[runs[0]], seconds=times[0])}, {"a": [[item] for item in runs]}
            run.excuse(report, shown, {"a": times}, {"a": dict(results=[good])})
            # The failure of the quick second run is not the slow machine's.
            quick = {"a": dict(results=[bad], seconds=60, again=dict(press=20))}
            run.excuse(quick, {"a": [[bad], [good], [good]]}, {"a": [60, 20, 20]}, {"a": dict(results=[good])})
            self.assertEqual(quick["a"]["results"], [bad])
            self.assertEqual((sum(bool(item["failure"]) for found in shown["a"] for item in found), report["a"]["results"], "slow" in report["a"]), (left, shown["a"][0], not left), times)

    def test_the_tool_says_whose_a_failure_is_that_comes_and_goes(self):
        file, passed = "packages/nsh/a.test.ts", dict(name="press", status="Passed", failure=None)
        late = dict(passed, status="Failed", failure=dict(message="another way"))
        rounds = ("bad", "passed", "bad")
        self.assertEqual((self.play(*rounds, ask=True)[0], self.asked[file]["unsteady"]), (run.ASKS, True))
        self.assertEqual((self.play("bad", "bad", "bad", ask=True)[0], self.asked), (1, None), "a steady one is new")
        for seen, code, words in (([[7, [passed]], [1, [late]]], 0, "Not yours: it failed in 1 of 8 runs on the clean base too"), ([[8, [passed]]], 5, "in none of 8 on the clean base, so it counts as yours")):
            found, text = self.play(*rounds, answers={file: dict(results=[passed], seen=seen)})
            self.assertEqual((found, words in text), (code, True), text)
        # Never green here, so nothing that happens elsewhere excuses it.
        for more in ({}, dict(answers={file: dict(results=[passed], seen=[[7, [passed]], [1, [dict(late, failure=dict(message="third"))]]])})):
            found, text = self.play("bad", "other", "bad", **more)
            self.assertEqual((found, f"\nNEW {file}" in text, "RACES" in text), (1, True, False), text)
        # A second question only when the worker can still ask it.
        for more, code in ((dict(NSH_TEST_MORE="1"), run.ASKS), ({}, 5)):
            with patch.dict(os.environ, more):
                self.assertEqual(self.play(*rounds, answers={file: dict(results=[passed])})[0], code)
        with tempfile.TemporaryDirectory() as folder:
            self.flakes = Path(folder) / "flakes"
            line = lambda copy, **more: json.dumps(dict(dict(t=run.time.time(), copy=copy, file=file, name="press"), **more)) + "\n"
            for lines, code in (([line("one"), line("one-2")], 5), ([line("one"), line("two", t=0)], 5), ([line("one"), "broken\n", line("two")], 0)):
                self.flakes.write_text("".join(lines))
                found, text = self.play(*rounds, answers={})
                self.assertEqual((found, len(self.flakes.read_text().splitlines())), (code, len(lines) + 1), text)

    def test_an_interrupted_second_stage_is_visible_and_can_be_completed(self):
        tip, file = "a" * 40, "packages/nsh/a.test.ts"
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, NSH_TEST_BASELINES=folder), patch.object(run, "affected", lambda files, *_: files):
            marker, before = unsettled(Path(folder), tip), dict(results=[dict(name="press", status="Passed", failure=None)], deps=[])
            with patch.object(run, "settle", side_effect=RuntimeError), self.assertRaises(RuntimeError):
                self.play("bad", arguments=("--record", tip))
            self.assertTrue(marker.exists())
            first = read(Path(folder), tip)
            self.assertIn("still repeating files", self.play("passed")[1])
            # play() answers every read with one value, and here the two commits differ.
            with patch.object(run, "settle", wraps=run.settle) as settle:
                code, text = self.play("passed", "bad", "passed", "passed", arguments=("--record", tip), baseline={"b" * 40: {file: before}, tip: first}, tip="b" * 40)
            self.assertEqual((code, settle.call_count, marker.exists()), (0, 1, False))
            self.assertIn("Resuming", text)
            row = read(Path(folder), tip)[file]
            self.assertEqual((row["results"][0]["status"], row["flaky"][0]["failed"], row["flaky"][0]["runs"]), ("Passed", 2, 5))

    def test_a_record_repeats_what_changed_and_keeps_what_only_sometimes_fails(self):
        tip = "a" * 40
        for rounds, status, flaky in ((("bad", "passed", "bad", "passed", "passed"), "Passed", 1), (("bad", "passed", "passed", "passed", "passed"), "Passed", 0), (("bad", "bad"), "Failed", 0), (("passed",), "Passed", 0)):
            with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, NSH_TEST_BASELINES=folder), patch.object(run, "affected", lambda files, *_: files):
                self.assertEqual(self.play(*rounds, arguments=("--record", tip))[0], 0)
                row = read(Path(folder), tip)["packages/nsh/a.test.ts"]
            self.assertEqual((row["results"][0]["status"], len(row.get("flaky", []))), (status, flaky))

    def test_resuming_adds_to_the_runs_carried_from_earlier_tips(self):
        tip, file = "a" * 40, "packages/nsh/a.test.ts"
        results = [dict(name="press", status="Passed", failure=None)]
        rows = {file: dict(results=results, deps=[], seen=[[6, results]])}
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, NSH_TEST_BASELINES=folder):
            unsettled(Path(folder), tip).touch()
            (Path(folder) / "racy.json").write_text(json.dumps(dict(files=[file], calm={})))
            code, text = self.play("bad", "passed", "bad", "passed", arguments=("--record", tip), baseline={"b" * 40: rows, tip: rows}, tip="b" * 40)
            row = read(Path(folder), tip)[file]
        self.assertEqual((code, sum(times for times, _ in row["seen"]), row["flaky"][0]["times"], row["flaky"][0]["runs"]), (0, 10, 2, 10))

    def test_a_rare_second_way_gets_more_rounds_until_it_is_seen_twice(self):
        tip = "a" * 40
        for rounds, ways in ((["bad", "other", "bad", "bad", "bad", "bad", "other"], 1), (["bad", "other"] + ["bad"] * 11, 0)):
            with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, NSH_TEST_BASELINES=folder), patch.object(run, "affected", lambda files, *_: files):
                self.assertEqual(self.play(*rounds, arguments=("--record", tip))[0], 0)
                row = read(Path(folder), tip)["packages/nsh/a.test.ts"]
            self.assertEqual((row["results"][0]["failure"]["message"], len(row.get("ways", []))), ("broken", ways))
            if ways:
                code, text = self.play("other", baseline={"packages/nsh/a.test.ts": row})
                self.assertEqual(code, 0)
                self.assertIn("one of 2 recorded ways", text)

    def test_a_lab_without_any_record_says_that_it_is_the_labs_fault(self):
        code, text = self.play(arguments=("--affected",), baseline=False)
        self.assertEqual(code, 4)
        self.assertIn("a fault of the lab, not of your edit", text)
        self.assertNotIn("loop update", text)
        self.assertEqual(self.play("bad", arguments=("--all",), baseline=False)[0], 1)


class RaceTests(unittest.TestCase):
    """What the record learns about files that race, over several tips."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder, self.runs = Path(folder.name), 0
        self.args = SimpleNamespace(jobs=1, timeout=1)
        self.state(["race"])

    def state(self, files, **calm):
        (self.folder / "racy.json").write_text(json.dumps(dict(files=files, calm=calm)))

    def listed(self):
        return json.loads((self.folder / "racy.json").read_text())["files"]

    def row(self, text=None):
        return dict(results=[dict(name="press", status="Failed" if text else "Passed", failure=dict(message=text) if text else None)], deps=["dep"])

    def settle(self, complete, report, baseline, *rounds, queued=False, idle=True):
        """`rounds` give the message of each repeat, None for a pass."""
        left = list(rounds)

        async def suite(files, *_):
            text = left.pop(0)
            self.runs += len(files)
            if text == "lost":
                return {file: dict(results=[dict(name="[file]", status="Failed", failure=dict(message="x"), lost=True)], deps=[]) for file in files}
            return {file: self.row(text) for file in files}

        complete = {**complete, **report}
        with patch.multiple(run, suite=suite, queued=lambda: queued, idle=lambda: idle), contextlib.redirect_stdout(io.StringIO()):
            run.settle(complete, report, baseline, self.args, self.folder, self.folder / "reports")
        self.assertEqual(left, [])
        return complete

    def test_one_sighting_per_tip_adds_up_while_the_inputs_stay(self):
        first = self.settle({"race": self.row()}, {}, {"race": self.row()}, None, "late", None, None)
        self.assertNotIn("flaky", first["race"])
        second = self.settle(first, {}, first, None, None, "late", None)
        flaky, = second["race"]["flaky"]
        self.assertEqual((flaky["times"], flaky["runs"], second["race"]["deps"]), (2, 9, ["dep"]))

    def test_changed_inputs_start_afresh_and_always_repeat(self):
        old = self.settle({"race": self.row()}, {}, {"race": self.row()}, "late", "late", None, None)
        self.assertEqual(len(old["race"]["flaky"]), 1)
        new = self.settle(old, {"race": self.row()}, old, "late", None, None, None)
        self.assertNotIn("flaky", new["race"])
        self.assertEqual(sum(times for times, _ in new["race"]["seen"]), 5)

    def test_a_busy_machine_repeats_only_what_may_be_broken(self):
        old = self.settle({"race": self.row()}, {}, {"race": self.row()}, "late", "late", None, None)
        old["other"] = self.row()
        self.runs = 0
        # Known to race and with changed inputs: no repeat if it came out as before, and its flaky failure keeps its name.
        rows = self.settle(old, {"race": self.row()}, old, idle=False)
        self.assertEqual(self.runs, 0)
        self.assertEqual(gate_failures(self.row("late")["results"], rows["race"]), 0)
        # A flaky failure in the first run never becomes the result, or the gate would allow another one in its place.
        for queued, repeats in ((True, [None]), (False, [None] * 4)):
            rows = self.settle(old, {"race": self.row("late")}, old, *repeats, queued=queued, idle=False)
            self.assertEqual(rows["race"]["results"][0]["status"], "Passed")
        # Two red runs hide it, but the evidence stays for the next record.
        rows = self.settle(old, {"race": self.row("late")}, old, "late", queued=True)
        rows = self.settle(rows, {"race": self.row()}, rows, None, queued=True)
        self.assertEqual(gate_failures(self.row("late")["results"], rows["race"]), 0)
        # A file that came out differently repeats whatever the machine does. One that never raced needs one repeat, one that did all of them.
        self.runs = 0
        rows = self.settle(old, {"race": self.row("new"), "other": self.row("new")}, old, *["new"] * 4, idle=False)
        self.assertEqual([rows[file]["results"][0]["status"] for file in ("race", "other")], ["Failed", "Failed"])
        self.assertEqual(self.runs, 5)
        # So does a new file that fails.
        rows = self.settle(old, {"fresh": self.row("once")}, old, None, None, None, None, idle=False)
        self.assertEqual(rows["fresh"]["results"][0]["status"], "Passed")
        # With the machine idle again it has its repeats, and only they count.
        rows = self.settle(rows, {"race": self.row()}, old, None, None, None, None)
        self.assertNotIn("flaky", rows["race"])

    def test_flakes_of_other_code_count_until_the_file_has_five_runs_of_its_own(self):
        old = self.settle({"race": self.row()}, {}, {"race": self.row()}, "late", "late", None, None)
        rows = self.settle(old, {"race": self.row()}, old, idle=False)
        self.assertEqual(gate_failures(self.row("late")["results"], rows["race"]), 0)
        rows = self.settle(rows, {}, rows, None, None, None, None)
        self.assertEqual((gate_failures(self.row("late")["results"], rows["race"]), rows["race"].keys() & {"earlier", "moved"}), (1, set()))
        # Repeats that were lost are no runs.
        rows = self.settle(old, {"race": self.row("late")}, old, *["lost"] * 4, idle=False)
        self.assertIn("earlier", rows["race"])

    def test_repeats_stop_when_the_machine_gets_busy(self):
        rows, answers = {f"race{number:03}": self.row() for number in range(run.BATCH * 2)}, [True, False]
        self.state(sorted(rows))
        with patch.object(run, "idle", lambda: answers.pop(0)):
            async def suite(files, *_):
                self.runs += len(files)
                return {file: self.row() for file in files}
            with patch.multiple(run, suite=suite, queued=lambda: False), contextlib.redirect_stdout(io.StringIO()) as out:
                run.settle(rows, {}, dict(rows), self.args, self.folder, self.folder / "reports")
        self.assertEqual((self.runs, answers), (run.BATCH, []))
        self.assertIn("The machine is busy", out.getvalue())

    def test_a_record_names_what_broke_and_whose_change_can_have_done_it(self):
        baseline = {"a": self.row(), "b": self.row("old"), "c": self.row(), "d": self.row()}
        baseline["a"]["deps"] = ["read.ts"]
        report = {"a": dict(self.row("new"), deps=["read.ts"]), "b": self.row("old"), "c": self.row(), "new": dict(self.row("new"), deps=["fresh.ts"]),
                  "d": dict(results=[dict(name="[file]", status="Failed", failure=dict(message="x"), lost=True)], deps=[])}
        (self.folder / "landed.json").write_text(json.dumps([["1", ["read.ts"]], ["2", ["else.ts"]], ["3", ["fresh.ts", "new"]]]))
        args = SimpleNamespace(record="f" * 40, changes=str(self.folder / "changes.json"))
        Path(args.changes).write_text("[]")
        with patch.dict(os.environ, NSH_TEST_TIP="e" * 40), contextlib.redirect_stdout(io.StringIO()):
            run.tell(self.folder, args, report, report, baseline, set(report))
        told = json.loads((self.folder / f"{args.record}.new.json").read_text())
        self.assertEqual((told["commit"], told["previous"]), ("f" * 40, "e" * 40))
        self.assertEqual(told["failures"], [dict(file="a", name="press", cause="new", runs=1, commits=["1"]), dict(file="new", name="press", cause="new", runs=1, commits=["3"])])
        with patch.dict(os.environ, NSH_TEST_TIP="e" * 40), contextlib.redirect_stdout(io.StringIO()):
            run.tell(self.folder, args, baseline, baseline, baseline, set(baseline))
        self.assertEqual(json.loads((self.folder / f"{args.record}.new.json").read_text())["failures"], [])

    def test_blame_for_a_runner_and_for_the_archive_of_captures(self):
        baseline = {file: self.row() for file in ("a", "b")}
        baseline["a"]["deps"], baseline["b"]["deps"] = ["read.ts"], ["b.layout.json"]
        report = {file: dict(baseline[file], results=self.row("new")["results"]) for file in baseline}
        args = SimpleNamespace(record="f" * 40, changes=str(self.folder / "changes.json"))
        def blamed(landed, changes, report=report):
            (self.folder / "landed.json").write_text(json.dumps(landed))
            Path(args.changes).write_text(json.dumps(changes))
            with contextlib.redirect_stdout(io.StringIO()):
                run.tell(self.folder, args, report, report, baseline, set(baseline))
            return [item["commits"] for item in json.loads((self.folder / f"{args.record}.new.json").read_text())["failures"]]
        landed = [["1", ["read.ts"]], ["2", [self.RUNNER]]]
        self.assertEqual(blamed(landed, []), [["1", "2"], ["2"]])
        self.assertEqual(blamed(landed, [], {"a": report["a"]}), [["1"]])
        self.assertEqual(blamed([["1", [run.ARCHIVE]]], ["b.layout.json"]), [[], ["1"]])

    def test_an_edit_of_the_runner_notes_no_races(self):
        directory = self.folder / "reports/copy/1"
        directory.mkdir(parents=True)
        run.note_races({"a": [self.row("late")["results"]]}, {"a"}, {"a": self.row()}, {self.RUNNER}, directory)
        self.assertFalse((directory / "racy.json").exists())

    def record(self, ending):
        """A whole record of 200 files after a landing that changed the runner."""
        files = {f"packages/nsh/f{number:03}.test.ts" for number in range(200)}
        baseline, played = {file: self.row() for file in files}, []
        async def once(path, *_):
            played.append(path.name)
            return self.row(ending)["results"], ["dep", f"packages/nsh/.nsh/tmp{len(played)}/{path.name}.run.js"]
        (self.folder / "changes.json").write_text(json.dumps([self.RUNNER]))
        (self.folder / "landed.json").write_text(json.dumps([["1", [self.RUNNER]]]))
        with patch.dict(os.environ, NSH_TEST_POOL=str(self.folder / "pool"), NSH_TEST_REPORTS=str(self.folder / "reports"), NSH_TEST_TIP="a" * 40,
                        NSH_TEST_BASELINES=str(self.folder), NSH_TEST_CHANGES=str(self.folder / "changes.json")), \
                patch.multiple(run, run=once, read=lambda *_: baseline, discover=lambda: files, restore_layouts=lambda _: None, kills=lambda: 0, idle=lambda: True, queued=lambda: False), \
                patch.object(sys, "argv", ["run.py", "--record", "f" * 40]), contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(run.main(), 0)
        self.assertFalse(unsettled(self.folder, "f" * 40).exists())
        return played, read(self.folder, "f" * 40), json.loads((self.folder / f"{'f' * 40}.new.json").read_text())["failures"]

    def test_a_run_without_a_verdict_goes_on_where_it_was(self):
        files = [f"packages/nsh/{name}.test.ts" for name in "abcd"]
        reports, work = self.folder / "reports", self.folder / "work"
        work.mkdir()
        (self.folder / "changes.json").write_text("[]")
        def play(ends, *arguments, tree="t", shell="0", killed=0):
            """The names of the files that ran. `ends`: how some of them end, where None stops the whole run."""
            played = []
            async def once(path, *_):
                name = path.name[0]
                if name in ends and ends[name] is None:
                    raise KeyboardInterrupt
                played.append(name)
                row = self.row(ends.get(name))["results"]
                return [dict(row[0], lost=True)] if ends.get(name) == "lost" else row, []
            (work / "state.json").write_text(json.dumps(dict(tip="p", tree=tree)))
            with patch.dict(os.environ, NSH_TEST_POOL=str(self.folder / "pool"), NSH_TEST_REPORTS=str(reports), NSH_TEST_TIP="a" * 40, LOOP_WORK=str(work), NSH_TEST_SHELL=shell,
                            NSH_TEST_BASELINES=str(self.folder), NSH_TEST_CHANGES=str(self.folder / "changes.json"), NSH_TEST_ONCE="1"), \
                    patch.multiple(run, run=once, read=lambda *_: {file: self.row() for file in files}, discover=lambda: files, restore_layouts=lambda _: None, kills=lambda: killed,
                                   note_inputs=lambda *_: None, COMPILER=self.folder / "bundler", idle=lambda: True, queued=lambda: False), \
                    patch.object(sys, "argv", ["run.py", "--jobs", "1", *(arguments or ["--all"])]), contextlib.redirect_stdout(io.StringIO()) as out:
                try:
                    code = run.main()
                except KeyboardInterrupt:
                    code = None
            return "".join(sorted(played)), code, out.getvalue()
        stopped = {"b": "late", "d": None}
        self.assertEqual(play(stopped)[:2], ("abc", None))
        ran, _, text = play({"d": None})
        self.assertEqual((ran, f"run again. One that passes now fails sometimes: {files[1]}" in text), ("b", True), "what failed runs again")
        ran, code, text = play({})
        self.assertEqual((ran, code), ("d", 0), text)
        self.assertIn("4 files in", text)
        self.assertEqual(play({})[0], "abcd", "a verdict ends it")
        newest = max(reports.glob("work/*"), key=lambda path: int(path.name))
        (newest / "broken").touch()
        self.assertEqual(play({})[:2], ("", 0), "the worker says that the lab spoiled the verdict")
        for other in (dict(tree="edited"), dict(shell="1"), dict(shell="")):
            play(stopped)
            self.assertEqual(play({}, **other)[0], "abcd", other)
        play(stopped)
        self.assertEqual(play({}, "a.test.ts")[0], "a", "a file that somebody names runs")
        self.assertEqual(play({"d": "lost"})[:2], ("bdd", 3), "the named file came between")
        self.assertEqual(play({})[:2], ("d", 0))
        self.assertEqual(play({}, killed=1)[1], 3)
        self.assertEqual(play({})[0], "abcd", "a kill that no file explains may have hit any")
        journal = self.folder / "reports/work/9999999999999999999"
        journal.mkdir()
        (journal / "run.json").write_text(json.dumps(["p", "t", [], None]))
        (journal / "results.partial.jsonl").write_text(json.dumps([files[0], dict(self.row(), seconds=1)]) + '\n["packages/nsh/b.te')
        self.assertEqual(play({})[0], "bcd", "a line that was cut off")

    def test_a_whole_record_after_a_new_runner(self):
        played, stored, failures = self.record(None)
        self.assertEqual((len(played) < 60, len(stored), failures), (True, 200, []))
        played, stored, failures = self.record("worse")
        self.assertEqual((len(set(played)), len(stored), len(failures)), (200, 200, 200))
        self.assertEqual({tuple(item["commits"]) for item in failures}, {("1",)})

    def test_a_new_runner_runs_everything_only_if_its_sample_differs_twice(self):
        files = {f"f{number:03}" for number in range(200)}
        baseline = {file: self.row() for file in files}
        chosen = affected(files, baseline, {self.RUNNER})
        self.assertLess(len(chosen), 60)
        for odd, again, rest in ((None, None, 0), ("x", None, 0), ("x", "x", len(files - chosen))):
            report = {file: self.row() for file in chosen}
            report[min(chosen)] = self.row(odd)

            async def suite(names, *_):
                return {file: self.row(again) for file in names}
            with patch.multiple(run, suite=suite), contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(len(run.sampled(report, baseline, {self.RUNNER}, files, self.args, set())), rest)

    RUNNER = "tools/nsh-lab/loop/tests/run.py"

    def remember(self, report, old, *changes):
        with contextlib.redirect_stdout(io.StringIO()):
            run.remember(report, old, set(changes), set(report))
        return report["race"]

    def test_a_new_runner_keeps_what_the_same_code_was_seen_to_do(self):
        old = self.settle({"race": self.row()}, {}, {"race": self.row()}, "late", "late", None, None)
        names = lambda row, key="flaky": [(item["failure"]["message"], item["times"], item["runs"]) for item in row.get(key, [])]
        self.assertEqual(names(self.remember({"race": self.row()}, old, self.RUNNER)), [("late", 2, 6)])
        # Changed code starts afresh, whether or not the runner changed with it.
        for changes in (["dep"], ["dep", self.RUNNER], ["bun.lock", self.RUNNER]):
            self.assertNotIn("flaky", self.remember({"race": self.row()}, old, *changes))
        # Another tip waits, so nothing repeats, and the next runner change finds the evidence too.
        report = {"race": self.row()}
        self.remember(report, old, self.RUNNER)
        rows = self.settle({}, report, old, queued=True)
        self.assertEqual(names(rows["race"]), [("late", 2, 6)])
        self.assertEqual(names(self.remember({"race": self.row()}, rows, self.RUNNER)), [("late", 2, 7)])
        # One sighting before and one after are two.
        old = self.settle({"race": self.row()}, {}, {"race": self.row()}, "late", None, None, None)
        self.assertEqual(names(self.remember({"race": self.row("late")}, old, self.RUNNER), "ways"), [])
        report = {"race": self.row("late")}
        self.remember(report, old, self.RUNNER)
        self.assertEqual(names(self.settle({}, report, old, None, None, None, None)["race"]), [("late", 2, 10)])

    def test_what_the_new_runner_shows_decides_the_result(self):
        old = self.settle({"race": self.row()}, {}, {"race": self.row()}, None, None, None, None)
        report = {"race": self.row("always")}
        self.remember(report, old, self.RUNNER)
        row = self.settle({}, report, old, "always", "always", "always", "always")["race"]
        self.assertEqual((row["results"][0]["status"], row.get("flaky"), row.get("ways")), ("Failed", None, None))
        self.assertEqual([label for _, label in classify(self.row("always")["results"], row)], ["KNOWN"])

    def test_a_failure_that_was_the_usual_one_stays_known_when_another_shows_up(self):
        old = self.settle({"race": self.row("usual")}, {}, {"race": self.row()}, "usual", "usual", "other", "other")
        row = self.remember({"race": self.row("other")}, old, self.RUNNER)
        self.assertEqual([label for _, label in classify(self.row("usual")["results"], row)], ["KNOWN"])

    def test_what_a_new_runner_repairs_is_no_flaky_failure(self):
        """It failed always and passes now. If it comes back, a landing did that."""
        old = self.settle({"race": self.row("broken")}, {}, {"race": self.row()}, "broken", "broken", "broken", "broken")
        report = {"race": self.row()}
        self.remember(report, old, self.RUNNER)
        rows = self.settle({}, report, old, None, None, None, None)
        self.assertNotIn("flaky", rows["race"])
        self.assertEqual(gate_failures(self.row("broken")["results"], rows["race"]), 1)
        # Seen again under the new runner, it only sometimes fails.
        report = {"race": self.row()}
        self.remember(report, old, self.RUNNER)
        rows = self.settle({}, report, old, "broken", None, None, None)
        self.assertEqual(gate_failures(self.row("broken")["results"], rows["race"]), 0)

    def test_enough_runs_of_the_new_runner_replace_the_earlier_ones(self):
        rows = self.settle({"race": self.row()}, {}, {"race": self.row()}, "late", "late", None, None)
        report = {"race": self.row()}
        self.remember(report, rows, self.RUNNER)
        rows = self.settle({}, report, rows, *[None] * 4)
        for repeats in [4] * 6 + [1]:
            self.assertEqual(len(rows["race"]["flaky"]), 1)
            rows = self.settle(rows, {}, rows, *[None] * repeats)
        self.assertEqual(rows["race"].keys() & {"flaky", "earlier"}, set())
        self.assertEqual(rows["race"]["seen"][0][0], run.ENOUGH)

    def test_repeats_end_with_enough_runs_and_wait_for_other_tips(self):
        rows = {"race": self.row()}
        rows = self.settle(rows, {}, rows, queued=True)
        for repeats in [4] * 7 + [1]:
            rows = self.settle(rows, {}, rows, *[None] * repeats)
        self.assertEqual(rows["race"]["seen"][0][0], run.ENOUGH)
        self.assertEqual(len(rows["race"]["seen"]), 1)
        self.settle(rows, {}, rows)
        # The same holds for a file the landing changed, whether or not it was known to race.
        self.settle({}, {"race": self.row(), "calm": self.row()}, {"race": self.row("old"), "calm": self.row("old")}, "late", queued=True)
        self.assertEqual(self.listed(), ["calm", "race"])

    def test_a_file_outside_the_list_is_left_alone_until_it_races(self):
        rows = {"calm": self.row(), "race": dict(self.row(), seen=[[run.ENOUGH, self.row()["results"]]])}
        self.assertEqual(self.settle(rows, {}, rows), rows)
        self.settle(rows, {"calm": self.row("new")}, rows, None, None, None, None)
        self.assertEqual(self.listed(), ["calm", "race"])

    def test_an_agent_notes_only_files_its_edit_does_not_reach(self):
        directory = self.folder / "reports/copy/1"
        directory.mkdir(parents=True)
        baseline = {file: self.row() for file in ("a", "b", "c")}
        baseline["b"]["deps"] = ["edited"]
        runs = dict(a=[self.row("late")["results"]], b=[self.row("late")["results"]], c=[self.row()["results"]])
        run.note_races(runs, set(baseline), baseline, {"edited"}, directory)
        self.assertEqual(json.loads((directory / "racy.json").read_text()), ["a"])
        self.assertLessEqual({"a", "race"}, racy(self.folder, self.folder / "reports")[0])

    def test_a_note_that_makes_no_sense_is_ignored(self):
        for number, text in enumerate(("42", "[[1]]", "{", "null")):
            note = self.folder / f"reports/copy/{number}/racy.json"
            note.parent.mkdir(parents=True)
            note.write_text(text)
        (self.folder / "reports/copy/dir/racy.json").mkdir(parents=True)
        self.assertIn("race", racy(self.folder, self.folder / "reports")[0])
        (self.folder / "racy.json").write_text("42")
        rows = {"race": self.row()}
        self.settle(rows, {}, rows)

    def test_a_file_that_always_agrees_leaves_until_somebody_sees_it_race(self):
        rows = {"race": dict(self.row(), seen=[[run.ENOUGH - 2, self.row()["results"]]])}
        rows = self.settle(rows, {}, rows, None, None)
        self.assertEqual(self.listed(), [])
        self.settle(rows, {"race": self.row()}, rows)
        note = self.folder / "reports/copy/1/racy.json"
        note.parent.mkdir(parents=True)
        note.write_text('["race"]')
        os.utime(note, (time.time() + 1,) * 2)  # The clock of a file can lag behind the other one.
        self.assertIn("race", racy(self.folder, self.folder / "reports")[0])
        os.utime(note, (1, 1))
        self.assertNotIn("race", racy(self.folder, self.folder / "reports")[0])

    def test_a_tip_waits_when_a_second_record_is_queued(self):
        with patch.object(run, "TOOLS", self.folder / "tools"):
            self.assertFalse(run.queued())
            for name, waits in (("a", False), ("b", True)):
                (self.folder / "tips" / name).mkdir(parents=True)
                (self.folder / "tips" / name / "record.json").touch()
                self.assertEqual(run.queued(), waits)


if __name__ == "__main__":
    unittest.main()
