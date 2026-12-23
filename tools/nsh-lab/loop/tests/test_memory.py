"""python3 -B tools/nsh-lab/loop/tests/test_memory.py"""

import contextlib
import io
import os
from pathlib import Path
import subprocess
import sys
import threading
import time
from types import SimpleNamespace
import unittest
from unittest import mock

import test_ownkit

STAT = "anon {}\nfile 9000000000\nkernel 2000000000\nshmem 0\nslab_reclaimable 1000000000\n"

# Another command that was let in and still runs.
HOLDER = """
import sys
from pathlib import Path
from types import SimpleNamespace
sys.path.insert(0, sys.argv[2])
import test_ownkit
worker = test_ownkit.worker(Path(sys.argv[1]))
worker.memory_left = lambda: 99
place = SimpleNamespace(name="big", unit="nsh-loop-big")
worker.wait_for_memory("pair", place)
print("held", flush=True)
sys.stdin.read()
"""


class MemoryTests(unittest.TestCase):
    def setUp(self):
        test_ownkit.OwnKit.setUp(self)
        self.worker = test_ownkit.worker(self.root / "kit")
        self.left, self.said = 20, io.StringIO()
        for patch in (mock.patch.object(self.worker, "memory_left", lambda: self.left), mock.patch.object(self.worker.time, "sleep", self.sleep),
                      contextlib.redirect_stderr(self.said)):
            patch.__enter__()
            self.addCleanup(patch.__exit__, None, None, None)
        self.pause = lambda: None

    def sleep(self, _):
        self.pause()

    def wait(self, kind="pair", name="chat"):
        self.worker.wait_for_memory(kind, SimpleNamespace(name=name, unit=f"nsh-loop-{name}"))

    def test_the_cache_is_room_and_the_smaller_limit_counts(self):
        mock.patch.stopall()
        real = test_ownkit.worker(self.root / "kit")
        for limit, anon, free, left in ((34, 20, 30, 13.07), (34, 20, 5, 5), ("max", 20, 30, 30)):
            texts = {"memory.max": str(limit * 2**30 if limit != "max" else limit) + "\n", "memory.stat": STAT.format(anon * 2**30)}
            with mock.patch.object(Path, "read_text", lambda path: texts[path.name]), mock.patch.object(real.build, "free_memory", lambda: free):
                self.assertAlmostEqual(real.memory_left(), left, 1)

    def test_a_command_waits_until_there_is_room_for_its_peak(self):
        self.left, waits = 5, []
        def pause():
            waits.append(1)
            self.left = 6 if len(waits) == 3 else 5
        self.pause = pause
        self.wait()
        self.assertEqual(len(waits), 3)
        self.assertEqual(self.said.getvalue().count("Waiting for memory for 0s, not hung: this needs 6 GiB, and 5.0 are left"), 1)

    def test_what_was_let_in_keeps_its_peak_until_its_process_ends(self):
        """However long that takes: a pair starts its server for minutes, and Chrome and rustc peak after that."""
        held, waits = {}, []
        other = subprocess.Popen([sys.executable, "-B", "-c", HOLDER, str(self.root / "kit"), str(Path(test_ownkit.__file__).parent)],
                                 stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        self.addCleanup(other.stdout.close)
        self.addCleanup(other.stdin.close)
        self.addCleanup(other.kill)
        self.assertEqual(other.stdout.readline(), "held\n")
        self.pause = lambda: (waits.append(1), setattr(self, "left", 20))
        def waited(left):
            self.left = left
            waits.clear()
            self.wait(name="other")
            return bool(waits)
        with mock.patch.object(self.worker, "unit_memory", lambda name: held.get(name, 0)), mock.patch.object(self.worker.time, "time", lambda: 10**10):
            self.assertEqual((waited(11), waited(12)), (True, False))
            # What it holds already is missing from what is left, so it counts once.
            held.update({"nsh-loop-big_command": 3, "nsh-loop-big-pages": 1})
            self.assertEqual((waited(7), waited(8)), (True, False))
            held["nsh-loop-big_command"] = 9
            self.assertEqual((waited(5), waited(6)), (True, False))
            held.clear()
            other.kill()
            other.wait()
            self.assertFalse(waited(6))
        self.assertEqual([path.name for path in self.worker.RESERVED.iterdir()], [f"{os.getpid()}-other"])

    def test_the_next_step_of_a_command_takes_the_place_of_the_last(self):
        place = SimpleNamespace(name="chat", unit="nsh-loop-chat")
        self.left = 6
        for kind in ("rust", "pair", "test"):
            self.worker.wait_for_memory(kind, place)
            self.assertEqual(self.worker.still_to_come(), self.worker.NEEDS[kind])
        # While it waits for the next one it keeps nothing, or two such commands could wait for each other.
        self.left, seen = 0, []
        self.pause = lambda: (seen.append(self.worker.still_to_come()), setattr(self, "left", 6))
        self.worker.wait_for_memory("types", place)
        self.assertEqual(seen, [0])

    def test_the_test_host_is_compiled_on_the_part_for_rust(self):
        test_ownkit.shutil.rmtree(self.root / "work", ignore_errors=True)
        folder = self.root / "work/chat"
        folder.mkdir(parents=True)
        (folder / "changes.json").write_text("[]")
        steps, place = [], self.worker.Place(folder, "chat")
        place.save(tree="t", tip="0" * 40)
        with mock.patch.object(self.worker, "needs_cargo", lambda *_: True), mock.patch.object(self.worker, "nearest_record", lambda *_: None), \
                mock.patch.object(self.worker.shutil, "disk_usage", lambda _: SimpleNamespace(free=2**40)), contextlib.redirect_stdout(io.StringIO()), \
                mock.patch.object(self.worker, "old_page"), mock.patch.object(self.worker.subprocess, "run") as systemd:
            def run(command, **_):
                steps.append((" ".join(map(str, command)), self.worker.still_to_come()))
                ended = next(str(part) for part in command if str(part).startswith("ExecStopPost=")).split("> ")[1].rstrip("'")
                Path(ended).write_text(self.ended + "\n")
                return subprocess.CompletedProcess(command, int(self.ended == "oom-kill" and "__prepare_host__" in steps[-1][0]))
            systemd.side_effect = run
            with mock.patch.object(place, "inside", lambda *command: command):
                self.ended = "success"
                self.assertEqual(self.worker.test(place, ["a.test.tsx"]), 0)
                (_, _), (host, compiling), (runner, testing) = steps
                self.assertIn("__prepare_host__", host)
                self.assertNotIn("OOMPolicy", host)
                self.assertIn("tests/run.py a.test.tsx", runner)
                self.assertEqual((compiling, testing), (6, 2))
                self.ended = "oom-kill"
                with self.assertRaises(SystemExit) as stopped:
                    self.worker.test(place, ["a.test.tsx"])
                self.assertEqual(stopped.exception.code, self.worker.KILLED)

    def test_the_order_is_that_of_arrival_with_a_landing_ahead(self):
        self.left, order = 0, []
        self.pause = lambda: threading.Event().wait(0.02)
        def run(name):
            self.wait(name=name)
            order.append(name)
        threads = []
        with mock.patch.object(self.worker.os, "getpid", lambda: threading.get_ident()), mock.patch.object(self.worker, "reserve"), \
                mock.patch.object(self.worker.build.time, "sleep", lambda _: threading.Event().wait(0.02)):
            for name in ("first", "second", "third", "replay_" + "0" * 32):
                threads.append(threading.Thread(target=run, args=(name,)))
                threads[-1].start()
                threading.Event().wait(0.1)
            self.left = 6
            for thread in threads:
                thread.join(10)
        self.assertEqual(order[0], "first")
        self.assertEqual([name for name in order if not name.startswith("replay_")], ["first", "second", "third"])
        self.assertEqual(order[1][:7], "replay_")


class KilledTests(unittest.TestCase):
    def setUp(self):
        test_ownkit.OwnKit.setUp(self)
        self.worker = test_ownkit.worker(self.root / "kit")
        folder = self.root / "work/chat"
        folder.mkdir()
        self.place, self.said = self.worker.Place(folder, "chat"), io.StringIO()
        self.place.save(tree="t", tip="0" * 40, shown="t")

    def run_unit(self, code, ended, call):
        """`call` with a systemd that ends the unit so."""
        def systemd(command, **_):
            target = next(part for part in command if str(part).startswith("ExecStopPost=")).split("> ")[1].rstrip("'")
            if ended:
                Path(target).write_text(ended + "\n")
            return subprocess.CompletedProcess(command, code)
        with mock.patch.object(self.worker.subprocess, "run", systemd), mock.patch.object(self.place, "inside", lambda *command: command), \
                mock.patch.object(self.worker, "wait_for_memory"), contextlib.redirect_stdout(self.said):
            return call()

    def test_only_a_kill_for_memory_is_called_one(self):
        for code, ended, expected in ((1, "oom-kill", self.worker.KILLED), (1, "exit-code", 1), (0, "success", 0), (10, "exit-code", 10), (1, "", 1)):
            self.assertEqual(self.run_unit(code, ended, lambda: self.place.run("true")), expected)
            self.assertEqual("KILLED FOR MEMORY" in self.said.getvalue(), ended == "oom-kill")
            self.said.truncate(0)
        with self.assertRaises(SystemExit) as stopped:
            self.run_unit(1, "oom-kill", lambda: self.place.quiet("bundle", "true"))
        self.assertEqual((stopped.exception.code, "FAILED" in self.said.getvalue()), (self.worker.KILLED, False))

    def test_a_pair_without_its_server_is_no_diff(self):
        def pair(code, ended, running):
            def start(place, kind):
                (place.folder / "pages-ended").write_text(ended)
            with mock.patch.object(self.worker, "stop_unit"), mock.patch.object(self.worker, "start_pages", start), mock.patch.object(self.worker, "pages_run", lambda _: running):
                self.said.truncate(0)
                return self.run_unit(code, "exit-code", lambda: self.worker.pair(self.place, ["a.mjs"])), self.said.getvalue()
        self.assertEqual(pair(10, "", True), (10, ""))
        self.assertEqual(pair(0, "", True)[0], 0)
        for code in (10, 11):
            found, said = pair(code, "oom-kill", False)
            self.assertEqual(found, self.worker.KILLED)
            self.assertIn("KILLED FOR MEMORY: the kernel stopped the server", said)
        found, said = pair(10, "exit-code", False)
        self.assertEqual((found, "KILLED FOR MEMORY" in said, "says nothing about your edit" in said), (self.worker.KILLED, False, True))

    def test_types_and_tests_pass_a_kill_on(self):
        with mock.patch.object(self.worker, "needs_cargo", lambda *_: False):
            self.assertEqual(self.run_unit(1, "oom-kill", lambda: self.worker.types(self.place)), self.worker.KILLED)
            self.assertNotIn("FAILED", self.said.getvalue())
            self.assertEqual(self.run_unit(1, "oom-kill", lambda: self.worker.test(self.place, ["packages/ui/a.test.ts"])), self.worker.KILLED)
            self.assertIn("KILLED packages/ui/a.test.ts", self.said.getvalue())


if __name__ == "__main__":
    unittest.main()
