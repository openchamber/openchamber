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
from baseline import affected, publish, read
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

    def play(self, *rounds, arguments=("a.test.ts",), baseline=True):
        """Runs main() with one test file that ends as `rounds` say."""
        passed = dict(name="press", status="Passed", failure=None)
        bad = dict(name="press", status="Failed", failure=dict(message="broken"))
        gone = dict(name="[file]", status="Failed", failure=dict(message="INFRASTRUCTURE: killed"), lost=True)
        left = [dict(passed=passed, bad=bad, gone=gone)[name] for name in rounds]

        async def once(*_):
            return [dict(left.pop(0))], []

        with tempfile.TemporaryDirectory() as folder, contextlib.redirect_stdout(io.StringIO()) as out:
            before = {"packages/nsh/a.test.ts": dict(results=[passed], deps=[])} if baseline is True else baseline or {}
            (Path(folder) / "changes.json").write_text("[]")
            with patch.dict(os.environ, NSH_TEST_POOL=folder + "/pool", NSH_TEST_REPORTS=folder, NSH_TEST_TIP="a" * 40, NSH_TEST_CHANGES=folder + "/changes.json"), \
                    patch.multiple(run, run=once, read=lambda *_: before, discover=lambda: ["packages/nsh/a.test.ts"],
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

    def test_failures_decide_the_exit_code_in_one_run(self):
        self.assertEqual(self.play("bad")[0], 1)
        self.assertEqual(self.play("passed")[0], 0)

    def test_affected_asks_for_names_while_there_is_no_baseline(self):
        code, text = self.play(arguments=("--affected",), baseline=False)
        self.assertEqual(code, 4)
        self.assertIn("record has not started", text)
        self.assertEqual(self.play("bad", arguments=("--all",), baseline=False)[0], 1)


if __name__ == "__main__":
    unittest.main()
