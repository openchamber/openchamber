import contextlib
import io
import os
import signal
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import run
from baseline import affected, publish, read, unsettled
from engine import Lost, check_killed
from pool import Pool, shares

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
            with Pool(folder, "b", 4, 4) as b, Pool(folder, "record_x", 4, 4) as record:
                self.assertIsNotNone(b.take())
                self.assertIsNone(record.take())
                a.give(3)
                self.assertIsNotNone(b.take())
                self.assertIsNone(record.take())
                a.give(3)
                self.assertIsNotNone(record.take())
                self.assertIsNone(b.take())


class LostTests(unittest.TestCase):
    def test_only_a_kill_from_outside_is_a_loss(self):
        for number, word in ((signal.SIGKILL, "memory"), (signal.SIGTERM, "systemd")):
            with self.assertRaisesRegex(Lost, word):
                check_killed(SimpleNamespace(returncode=-number), "test host")
        for code in (0, 1, -signal.SIGABRT, -signal.SIGSEGV):
            check_killed(SimpleNamespace(returncode=code), "test host")

    def play(self, *rounds, arguments=("a.test.ts",), baseline=True, tip="a" * 40):
        """Runs main() with one test file that ends as `rounds` say."""
        passed = dict(name="press", status="Passed", failure=None)
        bad = dict(name="press", status="Failed", failure=dict(message="broken"))
        gone = dict(name="[file]", status="Failed", failure=dict(message="INFRASTRUCTURE: killed"), lost=True)
        left = [dict(passed=passed, bad=bad, gone=gone, other=dict(bad, failure=dict(message="late")))[name] for name in rounds]

        async def once(*_):
            return [dict(left.pop(0))], []

        with tempfile.TemporaryDirectory() as folder, contextlib.redirect_stdout(io.StringIO()) as out:
            before = {"packages/nsh/a.test.ts": dict(results=[passed], deps=[])} if baseline is True else baseline or {}
            (Path(folder) / "changes.json").write_text("[]")
            with patch.dict(os.environ, NSH_TEST_POOL=folder + "/pool", NSH_TEST_REPORTS=folder, NSH_TEST_TIP=tip, NSH_TEST_CHANGES=folder + "/changes.json"), \
                    patch.multiple(run, run=once, read=lambda _, commit: before.get(commit, before), discover=lambda: ["packages/nsh/a.test.ts"],
                                   restore_layouts=lambda _: None, kills=lambda: 0), patch.object(sys, "argv", ["run.py", *arguments]):
                return run.main(), out.getvalue()

    def test_a_lost_file_is_never_an_ordinary_failure(self):
        code, text = self.play("gone")
        self.assertEqual(code, 3)
        self.assertIn("LOST packages/nsh/a.test.ts", text)
        self.assertIn("INFRASTRUCTURE FAILURE", text)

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
        self.assertEqual(self.play("gone", baseline=stored)[0], 3)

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
        flaky = dict(name="press", status="Failed", failure=dict(message="broken"), times=2, failed=2, runs=5, most=1)
        row = dict(results=[dict(name="press", status="Passed", failure=None)], deps=[], flaky=[flaky])
        for rounds, code, often in ((("bad", "bad", "bad"), 5, "3 of 3"), (("bad", "passed", "bad"), 0, "2 of 3"), (("passed",), 0, None)):
            found, text = self.play(*rounds, baseline={"packages/nsh/a.test.ts": row})
            self.assertEqual(found, code)
            self.assertEqual("It failed every time here" in text, code == 5)
            if often:
                self.assertIn(f"failed in {often} runs, 2 of 5 on the clean commit", text)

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

    def test_affected_asks_for_names_while_there_is_no_baseline(self):
        code, text = self.play(arguments=("--affected",), baseline=False)
        self.assertEqual(code, 4)
        self.assertIn("record has not started", text)
        self.assertEqual(self.play("bad", arguments=("--all",), baseline=False)[0], 1)


if __name__ == "__main__":
    unittest.main()
