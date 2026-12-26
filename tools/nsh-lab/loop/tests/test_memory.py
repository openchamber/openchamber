"""python3 -B tools/nsh-lab/loop/tests/test_memory.py"""

import contextlib
import io
import json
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
worker.wait_for_memory(sys.argv[3], SimpleNamespace(name="big", unit="nsh-loop-big"))
print("held", flush=True)
sys.stdin.read()
"""


class MemoryTests(unittest.TestCase):
    """`left` is what a new command finds beside what stays free, and `busy` the processors in use, of 32."""

    def setUp(self):
        test_ownkit.OwnKit.setUp(self)
        self.worker = test_ownkit.worker(self.root / "kit")
        self.line, self.left, self.busy, self.said, self.now = self.worker.line, 20, 0, io.StringIO(), None
        for patch in (mock.patch.object(self.worker, "memory_left", lambda: self.left + self.worker.admission.TIGHT),
                      mock.patch.object(self.line, "busy", lambda: self.busy), mock.patch.object(self.worker.admission.os, "cpu_count", lambda: 32),
                      contextlib.redirect_stderr(self.said)):
            patch.__enter__()
            self.addCleanup(patch.__exit__, None, None, None)

    def test_two_commands_measure_times_and_the_shortest_goes_next(self):
        line, admission, now = self.line, self.worker.admission, time.time()
        self.assertEqual(line.timing_line(), [])
        line.timings.mkdir(parents=True)
        others = []
        def comes(name, since, **row):
            path = line.timings / f"{since:017.3f}-{name}"
            path.write_text(json.dumps({**dict(place=name, scenario="a.mjs", plays=10, since=since, turn=None), **row}))
            others.append(path.open())
            admission.fcntl.flock(others[-1], admission.fcntl.LOCK_EX)
        self.addCleanup(lambda: [file.close() for file in others])
        line.history.mkdir(parents=True)
        (line.history / "timings.json").write_text(json.dumps([dict(scenario="a.mjs", play=60), dict(scenario="b.mjs", play=1)]))
        (line.timings / f"{now - 999:017.3f}-killed").write_text("{}")
        comes("first", now - 500, began=now - 480)
        self.assertEqual([row["start"] for _, row in line.timing_line()], [0])
        self.assertEqual(len(list(line.timings.iterdir())), 1, "a killed one leaves the line")
        comes("second", now - 400, turn=now - 399)
        comes("long", now - 300)
        comes("short", now - 200, plays=0.1)
        comes("starved", now - 3700, plays=99)
        self.assertEqual([row["place"] for _, row in line.timing_line()], ["first", "second", "starved", "short", "long"])
        others.pop().close()
        path = line.timings / f"{now - 100:017.3f}-older-kit"
        path.write_text(json.dumps(dict(place="older-kit", scenario="a.mjs", plays=99, since=now - 100)))
        with path.open() as file:
            admission.fcntl.flock(file, admission.fcntl.LOCK_EX)
            self.assertEqual([row["place"] for _, row in line.timing_line()], ["first", "second", "long", "short", "older-kit"], "both kits agree on the order")
        rested = mock.Mock()
        place, said, over = SimpleNamespace(name="mine", rest=rested), io.StringIO(), []
        def nap(seconds):  # Whoever waits looks again; the first one ends meanwhile, then the third.
            self.assertFalse(list(line.waiting.glob("*")) + list(line.reserved.glob("*")), "it holds nothing in the line for memory")
            over.append([round(row["start"], -1) for _, row in line.timing_line()])
            others.pop(-1 if len(over) == 1 else 0).close()  # First the short one, then one of the two that run.
        with mock.patch.object(admission.time, "sleep", nap), contextlib.redirect_stdout(said):
            line.timing_turn(place, "b.mjs", 27)
        self.assertEqual(over, [[0, 0, 120, 130, 150], [0, 0, 120, 150]])
        self.assertEqual(rested.call_count, 2, "its place stays mounted")
        self.assertIn("number 2 of 3 in this line, starts in about 2 min. Shorter ones go before it, but not once it has waited 60 min", said.getvalue())
        with mock.patch.object(line, "timing_line", side_effect=AssertionError):
            line.timing_turn(place, "b.mjs", 27)  # It starts again after a pause and keeps its turn.
        line.timing_began(place)
        self.assertEqual([row["place"] for _, row in line.timing_line() if "began" in row], ["mine"])
        self.assertEqual([(row["place"], bool(row["turn"])) for _, row in line.timing_line()], [("second", True), ("mine", True), ("long", False)])
        place.timed_turn[2]["began"] -= 54
        line.timing_done(place)
        self.assertEqual(line.past("timings")[-1], dict(scenario="b.mjs", play=2.0))
        place.timed_turn[0].close()
        self.assertEqual([row["place"] for _, row in line.timing_line()], ["second", "long"])

    def test_a_timing_that_only_waits_gives_an_old_base_up(self):
        w, line, old = self.worker, self.line, set()
        place = SimpleNamespace(name="mine", rest=lambda: None, read=lambda: {"tip": "a"})
        def waits(moves, old_for=0):
            """Its exit code and what it says, or None while it waits on."""
            said, slept = io.StringIO(), []
            def nap(_):
                slept.append(1)
                if len(slept) > 2:
                    raise InterruptedError
            since = time.time() - 9000
            place.timed_turn, place.old_since = None, time.time() - old_for if old_for else None
            with mock.patch.object(w, "too_old", lambda tip: old), mock.patch.object(line, "timing_line", lambda: [("one", {}), ("two", {}), *((path.name, {"start": 60}) for path in line.timings.glob("[!.]*"))]), mock.patch.object(w.admission.time, "sleep", nap), contextlib.redirect_stdout(said):
                try:
                    line.timing_turn(place, "a.mjs", 1, since, w.waits_on_old(place, moves))
                except InterruptedError:
                    code = None
                except SystemExit as end:
                    code = end.code
            self.assertEqual(place.timed_turn[2]["since"], since, "it keeps its place in the line")
            place.timed_turn[0].close()
            place.timed_turn[1].unlink()
            return code, said.getvalue()
        self.assertIsNone(waits(True)[0], "nobody needs the room")
        old.add("layer")
        self.assertEqual(waits(True)[0], w.LEFT)
        self.assertIsNone(waits(False)[0], "the wait before the base was old does not count")
        code, said = waits(False, w.TIMING_HOLDS + 1)
        self.assertEqual(code, 2)
        self.assertIn("NOT TIMED", said)

    def test_an_engine_test_that_ran_nothing_is_no_success(self):
        w, said = self.worker, io.StringIO()
        place = w.Place(w.WORK / "engine", "engine")
        place.folder.mkdir(parents=True)

        def played(code, output, *arguments):
            def run(command, cwd, stdout, **_):
                self.assertIn("cargo test -p nsh-base --test base 'two words'", command)
                stdout.write(output.encode())
                return code
            said.seek(said.truncate(0))
            with mock.patch.object(place, "run", run), mock.patch.object(w, "room"), contextlib.redirect_stdout(said):
                return w.engine_test(place, ["nsh-base", "-q", "--test", "base", "two words", *arguments])
        ran = "warning: noise\n     Running tests/base\ntest a ... ok\ntest result: ok. {} passed; 0 failed; 0 ignored\n"
        self.assertEqual(played(0, ran.format(2)), 0)
        self.assertIn("ok nsh-base: 2 tests", said.getvalue())
        self.assertNotIn("noise", said.getvalue())
        self.assertEqual(played(0, ran.format(0)), 1)
        self.assertIn("NO TEST RAN", said.getvalue())
        self.assertEqual(played(0, "a: test\n", "--", "--list"), 0)
        self.assertEqual(played(101, "error: no\n"), 1)
        self.assertIn("error: no", said.getvalue())
        self.assertEqual(played(w.KILLED, ""), w.KILLED)
        with mock.patch.object(place, "reserved", (0, 0, dict(kind="rust", stood=True)), create=True):
            self.assertEqual(played(101, ran.format(2)), w.KILLED, "a pause can make a test late")
            self.assertEqual(played(101, "error: no\n"), 1, "but no error of the compiler")
        manifest = place.folder / "files/tmp/engine-tests/crates/nsh-base/Cargo.toml"
        manifest.parent.mkdir(parents=True)
        manifest.write_text('[[test]]\nname = "whole"\npath = "tests/whole.rs"\nrequired-features = ["bundle"]\n')
        output = "     Running unittests src/lib.rs (x)\ntest result: ok. 3 passed; 0 failed\n"
        self.assertEqual([w.left_out(place, "nsh-base", rest, text) for rest, text in (([], output), (["--tests"], output), (["--test", "base"], output), ([], output + "     Running tests/whole.rs (y)\n"))],
                         [["tests/whole.rs (add --features bundle)"]] * 2 + [[], []])

    def past(self, kind, *rows):
        self.line.history.mkdir(parents=True, exist_ok=True)
        (self.line.history / f"{kind}.json").write_text(json.dumps([dict(zip(("place", "peak", "cores", "at"), row)) for row in rows]))

    def holder(self, kind="pair"):
        other = subprocess.Popen([sys.executable, "-B", "-c", HOLDER, str(self.root / "kit"), str(Path(test_ownkit.__file__).parent), kind],
                                 stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        for close in (other.stdout.close, other.stdin.close, other.wait, other.kill):
            self.addCleanup(close)
        self.assertEqual(other.stdout.readline(), "held\n")
        return other

    def row(self, need, cores=1, waited=0, rank=0):
        return dict(need=need, cores=cores, since=time.time() - waited, rank=rank)

    def turn(self, gib, cores, *rows, running=9):
        return self.line.turn((gib, cores, running), rows[:-1], rows[-1])

    def test_a_large_test_run_grows_only_while_nobody_waits(self):
        a, place = self.worker.admission, SimpleNamespace(name="big", unit="nsh-loop-big", size={"test": 3}, grows=True)
        self.past("test", *[("other", 7.5, 3, 10)] * 6)
        self.left = 4
        self.worker.wait_for_memory("test", place)
        self.addCleanup(self.line.leave, place)
        _, path, row, *_ = place.reserved
        told = lambda: json.loads((self.line.live / path.name).read_text())
        self.assertEqual((told()["need"], told()["bundles"], self.worker.told_bundles(place)), (a.STEADY, a.BUNDLES, [f"{self.worker.BUNDLES_AT}={self.line.live / path.name}"]))
        def looks(left, *tickets, waited=0):
            self.left = left
            with mock.patch.object(self.line, "tickets", lambda: [("a", dict(rank=rank, since=time.time() - waited)) for rank in tickets]):
                self.line.bundles(path.name, row)
            return row["bundles"], self.line.running()[0]["need"], round(self.line.room()[0], 1)
        # Others see what it took at once, so no two take the same room.
        self.assertEqual(looks(20), (3, 4, 16))
        self.assertEqual([looks(20)[0] for _ in range(3)], [4, 4, 4])
        self.assertEqual(looks(8), (4, 5, 3))
        self.assertEqual(looks(20, a.REPLAY, a.RECORD)[0], 4)
        self.assertEqual(looks(20, a.ORDINARY), (2, 3, 17))
        looks(20)
        self.assertEqual(looks(20, a.REPLAY, waited=61)[0], 2, "it stands with the others by now")
        self.assertEqual(looks(6.9)[0], 3 if 6.9 - 3 >= a.BUNDLE + a.LANE else 2)
        looks(20)
        self.assertEqual(looks(2)[0], 2, "less is free than was promised")
        self.line.leave(place)
        self.assertEqual(self.worker.told_bundles(place), [])
        (self.line.history / "test.json").write_text(json.dumps([dict(place=name, peak=peak, cores=1, at=1, stood=True) for name, peak in (("big", 6.5), ("other", 8))]))
        self.left = 20
        self.worker.wait_for_memory("test", place)
        self.assertEqual(place.reserved[2]["need"], 6.5, "the next try after a pause")
        self.line.leave(place)
        self.past("test", *[("other", 7.5, 3, 10)] * 6)
        place.grows = False
        self.left = 20
        self.worker.wait_for_memory("test", place)
        self.assertEqual((place.reserved[2]["need"], self.worker.told_bundles(place)), (7.5, []))

    def test_the_cache_is_room_and_the_smaller_limit_counts(self):
        real = test_ownkit.worker(self.root / "kit")
        for limit, anon, free, left in ((34, 20, 30, 13.07), (34, 20, 5, 5), ("max", 20, 30, 30)):
            texts = {"memory.max": str(limit * 2**30 if limit != "max" else limit) + "\n", "memory.stat": STAT.format(anon * 2**30)}
            with mock.patch.object(Path, "read_text", lambda path: texts[path.name]), mock.patch.object(real.build, "free_memory", lambda: free):
                self.assertAlmostEqual(real.memory_left(), left, 1)

    def test_the_gate_checks_other_packages_only_when_they_changed(self):
        place, asked = self.worker.Place(self.root / "gate", "gate"), []
        place.folder.mkdir()
        place.save(tip="a", tree="b")
        for paths, how, waits in ((["packages/nsh/src/a.tsx", "tools/nsh-lab/loop/loop", "packages/ui/README.md"], "--ratchet-only", []),
                                  (["packages/nsh/src/a.tsx", "packages/ui/src/a.tsx"], "--fast", ["gate"]), (["packages/nsh-other/a.ts"], "--fast", ["gate"])):
            (place.folder / "changes.json").write_text(json.dumps(paths))
            waited = []
            with mock.patch.object(self.worker, "types", lambda place: 0), mock.patch.object(self.worker, "wait_for_memory", lambda kind, place: waited.append(kind)), \
                    mock.patch.object(self.worker, "changed_files", lambda place, how: asked.append(how) or 0), contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(self.worker.gate(place), 0)
            self.assertEqual((asked.pop(), waited), (how, waits))

    def test_the_loop_and_a_round_choose_the_same_check(self):
        source = Path(__file__).resolve().parents[2] / "land/worker.sh"
        choose = "how_to_check() {" + source.read_text().split("\nhow_to_check() {", 1)[1].split("\n}\n", 1)[0] + "\n}\n"
        port = ["packages/nsh/src/a b.tsx", "tools/nsh-lab/loop/loop", "docs/ї.md"]
        rows = [(port, "--ratchet-only"), ([], "--fast")] + [([*port, path], "--fast") for path in (
            "scripts/a.mjs", "package.json", "bun.lock", "tsconfig.json", "packages/ui/tsconfig.json", "packages/web/server/a.js", "packages/nsh-other/a.ts")]
        for paths, how in rows:
            script = "set -euo pipefail; CHANGED=$1; git() { echo \"$CHANGED\"; }; " + choose + "how_to_check a b"
            said = subprocess.run(["bash", "-c", script, "bash", "\n".join(paths)], stdout=subprocess.PIPE, check=True).stdout.decode().strip()
            self.assertEqual((said, "--fast" if self.worker.reaches_others(paths) else "--ratchet-only"), (how, how), paths)
        failed = subprocess.run(["bash", "-c", "git() { echo packages/nsh/a.ts; return 128; }; set -euo pipefail; " + choose + "how_to_check a b"], stdout=subprocess.PIPE, check=True)
        self.assertEqual(failed.stdout.decode().strip(), "--fast")

    def test_a_lint_that_passed_is_not_made_again_for_the_same_files(self):
        place, made, codes = self.worker.Place(self.root / "lint", "lint"), [], [1, 0, 0]
        place.folder.mkdir()
        with mock.patch.object(self.worker, "changed_files", lambda place, how: made.append(how) or codes[len(made) - 1]), contextlib.redirect_stdout(io.StringIO()):
            for tree, times in (("b", 1), ("b", 2), ("b", 2), ("c", 3)):
                place.save(tip="a", tree=tree)
                self.worker.lint(place)
                self.assertEqual(len(made), times)

    def test_others_pass_a_big_command_for_five_minutes(self):
        big, small = self.row(6, waited=290), self.row(3)
        self.assertTrue(self.turn(4, 9, big, small))
        # The next one in the line stays too, and holds nobody up whom the first one lets pass.
        self.assertTrue(self.turn(4, 9, big, self.row(5, waited=200), small))
        # One that fits starts in a moment, so its room is gone.
        self.assertFalse(self.turn(4, 9, big, self.row(2), small))
        big["since"] -= 11
        self.assertFalse(self.turn(4, 9, big, small))
        quick = dict(small, quick=True)
        self.assertTrue(self.turn(4, 9, big, quick), "a short one passes for longer")
        self.assertFalse(self.turn(4, 9, dict(big, since=time.time() - 901), quick))
        self.assertFalse(self.turn(4, 9, dict(big, kind="tip"), quick))
        self.assertFalse(self.turn(4, 9, dict(big, kind="seal"), quick), "everybody waits for a new base")
        self.assertTrue(self.turn(9, 9, big, small))

    def test_a_short_command_is_known_by_the_last_of_its_kind_and_size(self):
        self.assertIsNone(self.line.quick("test", 1), "nothing is known yet")
        self.line.history.mkdir(parents=True, exist_ok=True)
        rows = [dict(place=f"p{n}", peak=1, cores=1, at=1, size=size, seconds=seconds) for size, seconds in ((1, 40), (3, 600)) for n in range(5)]
        (self.line.history / "test.json").write_text(json.dumps(rows))
        self.assertEqual([self.line.row("test", "a", size=size)["quick"] for size in (1, 2, 3)], [True, None, False])

    def test_all_that_run_for_a_while_keep_no_more_than_five_together(self):
        rows = [dict(kind="types", need=4, units=[], since=time.time() - 60) for _ in range(8)]
        self.assertEqual(self.line.still_to_come(rows), 5)
        self.assertEqual(self.line.still_to_come([*rows, dict(rows[0], past=True)]), 5)
        self.assertEqual(self.line.still_to_come(rows[:3]), 4, "the one that may take most")
        self.assertEqual(self.line.still_to_come([*rows, dict(rows[0], since=time.time())]), 9, "one that has just started counts in full")

    def test_long_ones_leave_room_for_the_next_short_one(self):
        long, quick = dict(self.row(5), quick=False, yields=240), dict(self.row(3), quick=True)
        self.assertFalse(self.turn(7.9, 32, long))
        self.assertTrue(self.turn(8, 32, long))
        self.assertTrue(self.turn(3, 32, quick))
        self.assertTrue(self.turn(8, 32, long, quick), "both start")
        self.assertTrue(self.turn(5, 32, dict(long, since=time.time() - 241)), "not for ever")
        self.assertTrue(self.turn(5, 32, dict(long, rank=self.worker.admission.TIP)))
        self.assertTrue(self.turn(1, 32, long, running=0))

    def test_short_ones_go_first_but_not_the_work_nobody_waits_for(self):
        self.line.history.mkdir(parents=True, exist_ok=True)
        rows = [dict(place=f"p{n}", peak=1, cores=1, at=1, size=1, seconds=40) for n in range(5)]
        (self.line.history / "test.json").write_text(json.dumps(rows))
        self.assertEqual([self.line.row("test", name, size=1)["quick"] for name in ("chat", "test_ab", "replay_ab", "record_ab")], [True, True, False, False])
        self.line.waiting.mkdir(parents=True, exist_ok=True)
        with contextlib.ExitStack() as open_tickets:
            for name, waited, more in (("a", 200, dict(quick=False)), ("b", 5, dict(quick=True)), ("c", 230, {}), ("d", 1, dict(rank=-1)), ("e", 90, dict(quick=True))):
                file = open_tickets.enter_context((self.line.waiting / name).open("w"))
                self.worker.admission.fcntl.flock(file, self.worker.admission.fcntl.LOCK_EX)
                file.write(json.dumps({**self.row(1, waited=waited), **more}))
                file.flush()
            self.assertEqual([name for name, _ in self.line.tickets()], ["d", "e", "b", "c", "a"])

    def test_a_long_one_that_waited_goes_before_new_short_ones(self):
        self.line.waiting.mkdir(parents=True, exist_ok=True)
        with contextlib.ExitStack() as open_tickets:
            for name, row in (("long", dict(self.row(7, waited=910), quick=False)), ("record", self.row(8, waited=1300, rank=1)), ("short", dict(self.row(1, waited=5), quick=True))):
                file = open_tickets.enter_context((self.line.waiting / name).open("w"))
                self.worker.admission.fcntl.flock(file, self.worker.admission.fcntl.LOCK_EX)
                file.write(json.dumps(row))
                file.flush()
            names, rows = zip(*self.line.tickets())
        self.assertEqual(names, ("record", "long", "short"))
        self.assertFalse(self.turn(4, 32, *rows))
        self.assertTrue(self.turn(16, 32, *rows))
        # After four minutes it goes first where it fits, and short ones still pass where it does not.
        long, short = dict(self.row(7, waited=250), quick=False, yields=240), rows[-1]
        self.assertFalse(self.turn(7, 32, long, short))
        self.assertTrue(self.turn(4, 32, long, short))
        # A ticket of an older kit is judged as that kit does, or both would wait for each other.
        old = {key: value for key, value in long.items() if key != "yields"}
        self.assertFalse(self.turn(7, 32, old))
        self.assertTrue(self.turn(7, 32, old, short))

    def test_commands_of_authors_and_replays_yield_for_less(self):
        admission = self.worker.admission
        for name, yields in (("chat", admission.YIELD), ("replay_ab", admission.YIELD), ("record_ab", admission.PATIENT)):
            row = dict(self.line.row("test", name, since=time.time() - 300, size=3), quick=False, need=8)
            self.assertEqual((row["yields"], self.turn(8, 32, row)), (yields, yields == admission.YIELD), name)

    def test_who_goes_first_and_who_does_not(self):
        rows = [dict(place=f"p{n}", peak=1, cores=1, at=1, size=None, seconds=20) for n in range(5)]
        self.line.history.mkdir(parents=True, exist_ok=True)
        (self.line.history / "types.json").write_text(json.dumps(rows))
        for more, lent, quick in (({}, False, True), ({"background": True}, False, False), ({}, True, None)):
            place, kept = SimpleNamespace(name="p", **more), []
            with mock.patch.object(self.line, "lent", lambda: lent), mock.patch.object(self.line, "reserve", lambda _, row, __: kept.append((row["quick"], row["yields"] == self.worker.admission.PATIENT))):
                self.assertTrue(self.line.enter("types", place, []))
            self.assertEqual(kept, [(quick, bool(more))])
        (self.line.history / "recapture.json").write_text(json.dumps([{**row, "seconds": 200} for row in rows]))
        self.left = 2
        with self.holder(), mock.patch.object(self.line, "still_to_come", lambda _: 0):
            self.assertFalse(self.line.fits("recapture"))
            with mock.patch.object(self.line, "lent", lambda: True):
                self.assertTrue(self.line.fits("recapture"), "an offer promises what the start then finds")

    def test_nobody_passes_a_new_tip(self):
        self.assertFalse(self.turn(4, 9, dict(self.row(6), kind="tip"), self.row(2)))
        for waited, passes in ((50, True), (70, False)):
            for more in ({}, dict(quick=True)):
                self.assertIs(self.turn(4, 9, dict(self.row(6, waited=waited), kind="seal"), {**self.row(2), **more}), passes, (waited, more))
        # The base that takes half a minute passes one that compiles, and everybody passes a compile that no landing waits for.
        self.assertTrue(self.turn(4, 9, dict(self.row(6, waited=70), kind="seal"), dict(self.row(2), kind="tip")))
        for more in ({}, dict(quick=True)):
            self.assertTrue(self.turn(4, 9, dict(self.row(6, waited=290), kind="seal", early=True), {**self.row(2), **more}))
            self.assertFalse(self.turn(4, 9, dict(self.row(6, waited=310), kind="seal", early=True), {**self.row(2), **more}))

    def test_pairs_together_have_a_limit_and_who_waits_for_it_holds_nobody_up(self):
        def turn(pairs, *rows):
            return self.line.turn((20, 32, 9, pairs), rows[:-1], rows[-1])
        pair, test = dict(self.row(3), kind="pair"), dict(self.row(3), kind="test")
        self.assertTrue(turn(3, pair))
        self.assertFalse(turn(2.9, pair))
        self.assertFalse(turn(5, pair, pair), "both would be over it")
        old = dict(pair, since=time.time() - 9999)
        self.assertTrue(turn(2, old, dict(test, need=20)), "nothing is kept for one over the limit")
        self.assertFalse(turn(2, old, dict(pair, need=1)), "the next pair does not pass it")
        self.assertTrue(turn(2, dict(old, rank=0.5), dict(pair, need=1)), "but a replay holds no author up")
        self.assertTrue(turn(0, dict(pair, timed=True)), "timings have a line of their own")
        tickets = [("a", old), ("b", dict(pair, need=1)), ("c", test)]
        with mock.patch.object(self.line, "tickets", lambda: tickets), mock.patch.object(self.line, "for_pairs", lambda _: 2):
            self.assertEqual([name for name, _ in self.line.in_need()], ["c"])
        self.assertEqual([name for name, _ in self.line.in_need()], [])
        self.holder("pair")
        most, room = self.worker.admission.PAIRS, self.line.room()
        held = self.line.running()[0]["need"]
        self.assertAlmostEqual(room[3], most - held)
        self.assertEqual(self.line.for_pairs([dict(kind="pair", need=3, timed=True)]), most)
        (self.worker.build.SLOTS / "pair-memory").write_text("30\n")
        self.assertAlmostEqual(self.line.for_pairs(self.line.running()), 30 - held)
        (self.worker.build.SLOTS / "pair-memory").unlink()
        self.line.lent = lambda: True
        self.assertEqual(self.line.room()[3], float("inf"))

    def test_a_pair_over_the_limit_says_so_and_does_not_count_as_waiting_for_memory(self):
        self.holder("pair")
        place, said = SimpleNamespace(name="chat", unit="nsh-loop-chat"), io.StringIO()
        limit = mock.patch.object(self.worker.admission, "PAIRS", 3)
        def rest(_):
            limit.stop()  # The other pair is over.
        limit.start()
        self.addCleanup(mock.patch.stopall)
        with mock.patch.object(self.worker.admission.time, "sleep", rest), contextlib.redirect_stdout(said), contextlib.redirect_stderr(said):
            self.worker.line.enter("pair", place, [])
        self.worker.line.leave(place)
        self.assertIn("Waiting for other comparisons, which all together may reserve 3 GiB", said.getvalue())
        self.assertIn("GiB are left for comparisons. Comparisons wait longer", said.getvalue())
        self.assertNotIn("open page", said.getvalue())
        self.assertTrue(json.loads(self.worker.line.log.read_text().splitlines()[-1])["pairs"])

    def test_processors_count_too_but_never_stop_everything(self):
        self.assertFalse(self.turn(20, 1, self.row(1, 2)))
        self.assertTrue(self.turn(20, 2, self.row(1, 2)))
        self.assertFalse(self.turn(20, 3, self.row(1, 2), self.row(1, 2)))
        self.assertTrue(self.turn(20, -9, self.row(1, 2), running=3))

    def test_what_a_command_takes_is_learned(self):
        self.assertEqual(self.line.usual("pair", "chat"), self.worker.admission.USUAL["pair"])
        self.past("pair", *((f"p{n}", n / 10, n, 10 * n) for n in range(10)), ("chat", 5, 2, 7), ("small", 0.1, 2, 7))
        self.assertEqual(self.line.usual("pair", "new"), (0.9, 4, 80))
        self.assertEqual(self.line.usual("pair", "chat")[0], 5)
        self.assertEqual(self.line.usual("pair", "small")[0], 0.5)
        self.past("pair", *((f"p{n}", 3 + n % 2, 2, 1) for n in range(10)))
        rows = [{**row, "size" if number % 4 < 2 else "sides": 2 + number % 2} for number, row in enumerate(self.line.past("pair"))]
        (self.line.history / "pair.json").write_text(json.dumps(rows))
        self.assertEqual([self.line.usual("pair", "new", size)[0] for size in (None, 1, 2, 3)], [4, 4, 3, 4], "one side is not known yet")
        for before, need in ((None, 4.8), (1, 4.8), (2, 4.8), (3, 3)):
            (self.line.history / "pair.json").write_text(json.dumps([{**rows[0], "place": "chat", "peak": 4.8, "size": before}, *rows]))
            self.assertEqual(self.line.usual("pair", "chat", 2)[0], need, before)
        self.past("pair", *((f"p{n}", 1, 32, 1) for n in range(9)))
        self.assertEqual(self.line.usual("pair", "new")[1], 16)

    def test_a_test_run_reserves_by_its_size(self):
        names = [f"{number}.test.tsx" for number in range(11)]
        runs = (names[:1], names[:3], names[:4], names[:10], names, ["--affected"], ["--record", "a"], ["unit:a"] * 5)
        self.assertEqual([self.worker.size_of(files) for files in runs], [1, 1, 2, 2, 3, 3, 3, 1])
        rows = [dict(place=f"p{n}", peak=peak, cores=1, at=1, size=size) for size, peak in ((1, 0.9), (2, 1.1), (3, 3.5)) for n in range(5)]
        self.line.history.mkdir(parents=True, exist_ok=True)
        (self.line.history / "test.json").write_text(json.dumps(rows))
        self.assertEqual([self.line.row("test", "new", size=size)["need"] for size in (1, 2, 3, None)], [0.9, 1.1, 3.5, 3.5])
        one = dict(place="big", peak=8, cores=1, at=1, size=3)
        for more, need in (([one], 3.5), ([one, one], 8), ([one] + rows[-5:], 3.5)):
            (self.line.history / "test.json").write_text(json.dumps(rows + more))
            self.assertEqual(self.line.row("test", "new", size=3)["need"], need, len(more))
        self.assertEqual(self.line.row("test", "big", size=3)["need"], 8, "what it took itself counts")

    def test_a_compile_reserves_by_what_it_makes_and_whose_rust_was_edited(self):
        place, seen = SimpleNamespace(folder=self.root, size={"pair": 3}, read=lambda: {"rust": "tip"}), []
        def compiles(*made):
            with self.worker.compiling(place, *made) as stale:
                self.assertTrue(stale)
            return seen.pop()
        with mock.patch.object(self.worker, "needs_cargo", lambda *_: True), mock.patch.object(self.worker, "tip_rust", lambda _: "tip"), contextlib.redirect_stdout(io.StringIO()), \
                mock.patch.object(self.worker, "rust_of", lambda _: "edited"), mock.patch.object(self.worker, "room", lambda place: seen.append(place.size)):
            self.assertEqual([compiles(*made) for made in (self.worker.DECLARATIONS, self.worker.TEST_HOST, ())], [{"pair": 3, "rust": size} for size in (1, 2, 2)])
            for path, size in (("packages/nsh/ext/a.rs", 1), ("packages/ui/a.ts", None), ("packages/web/a.ts", None), ("packages/nsh/tools/web-api/tsconfig.json", None), ("bun.lock", None)):
                own = self.root / "files/repo" / path
                own.parent.mkdir(parents=True, exist_ok=True)
                own.touch()
                self.assertEqual(compiles(*self.worker.DECLARATIONS)["rust"], size, path)
                self.worker.shutil.rmtree(self.root / "files")
            for path, size in (("ext/a.rs", 2), ("patches/nsh/series", 3), ("nsh-rust.lock", 3), ("nsh.json", 3), ("ext/ours/Cargo.toml", 3), ("scripts/nsh-patches.sh", 3)):
                own = self.root / "files/repo/packages/nsh" / path
                own.parent.mkdir(parents=True, exist_ok=True)
                own.touch()
                self.assertEqual([compiles(*made)["rust"] for made in (self.worker.TEST_HOST, ())], [size, size], path)
                self.worker.shutil.rmtree(self.root / "files")

    def test_a_run_without_names_reserves_for_the_files_it_chose(self):
        for files, size in ((["a.test.tsx"], 1), ([f"{number}.test.tsx" for number in range(11)], 3), ([], None), (4, None)):
            place, sizes = mock.MagicMock(), []
            place.run.return_value = 0
            with mock.patch.object(self.worker, "chosen", return_value=files), mock.patch.object(self.worker, "compiling", lambda *_: contextlib.nullcontext(False)), \
                    mock.patch.object(self.worker, "runner", side_effect=lambda place, names, *_: sizes.append((names, place.size["test"])) or 3), \
                    mock.patch.object(self.worker, "arrived"), mock.patch.object(self.worker, "finished"), contextlib.redirect_stdout(io.StringIO()) as said:
                place.folder = self.root
                (self.root / "changes.json").write_text('["packages/nsh/nobody-reads-it.ts"]')
                code = self.worker.test(place, [])
            self.assertEqual(sizes, [(files, size)] if size else [])
            self.assertEqual(code, 3 if size else files or 0)
            self.assertEqual("NO TEST RAN: no NSH test reads what you changed (packages/nsh/nobody-reads-it.ts)" in said.getvalue(), files == [])

    def test_one_that_once_took_everything_still_starts(self):
        self.past("test", *((f"p{n}", 1, 1, 1) for n in range(9)), ("chat", 28, 2, 7))
        need = self.line.row("test", "chat")["need"]
        self.assertEqual(need, 8.5)
        # Beside open pages it takes what else stays free, when nothing else runs.
        self.assertTrue(self.turn(4.5, 32, self.row(need), running=0))
        self.assertFalse(self.turn(4.5, 32, self.row(need), running=1))
        self.assertFalse(self.turn(4.4, 32, self.row(need), running=0))

    def test_records_and_replays_do_not_wait_for_ever(self):
        rows = {"1": self.row(1, waited=100), "2-old": self.row(8, waited=1300, rank=1), "2-new": self.row(8, waited=1100, rank=1), "0": self.row(1),
                "1-replay": self.row(3, waited=50, rank=0.5), "1-late": self.row(3, waited=610, rank=0.5), "1-soon": self.row(3, waited=70, rank=0.5)}
        self.line.waiting.mkdir(parents=True)
        files = []
        for name, row in rows.items():
            files.append((self.line.waiting / name).open("w"))
            self.worker.fcntl.flock(files[-1], self.worker.fcntl.LOCK_EX)
            files[-1].write(json.dumps(row))
            files[-1].flush()
        self.assertEqual([name for name, _ in self.line.tickets()], ["2-old", "1-late", "1", "1-soon", "0", "1-replay", "2-new"])
        for file in files:
            file.close()
        self.assertEqual((self.line.tickets(), list(self.line.waiting.iterdir())), ([], []))

    def test_a_running_command_is_measured_and_remembered(self):
        held, seconds = [1.5], [0]
        place = SimpleNamespace(name="chat", unit="nsh-loop-chat")
        with mock.patch.object(self.worker, "unit_memory", lambda _: held[0]), mock.patch.object(self.worker, "unit_seconds", lambda _: seconds.append(seconds[-1] + 3) or seconds[-1]):
            self.worker.wait_for_memory("types", place)
            deadline = time.time() + 20
            while time.time() < deadline and place.reserved[2].get("seconds", 0) < 2:
                threading.Event().wait(0.1)
            [row] = self.line.running()
            self.assertEqual((row["peak"], round(row["using"])), (1.5, 3))
            self.line.leave(place)
        [row] = self.line.past("types")
        self.assertEqual((row["place"], row["peak"], round(row["cores"])), ("chat", 1.5, 3))
        # Two measurements at least: one before the second second is over and one after it.
        self.assertEqual((row["curve"][:2], row["seconds"] >= 2, row["need"]), ([1.5, 1.5], True, 3))
        self.assertEqual((self.line.running(), list(self.line.live.iterdir())), ([], []))

    def test_a_profiled_pair_is_not_remembered(self):
        for profiled, remembered in ((True, 0), (False, 1)):
            place = SimpleNamespace(name="chat", unit="nsh-loop-chat", no_example=profiled)
            with mock.patch.object(self.worker, "unit_memory", lambda _: 5):
                self.worker.wait_for_memory("pair", place)
                place.reserved[2].update(peak=5, seconds=9, total=9, curve=[5])
                self.line.leave(place)
            self.assertEqual((len(self.line.past("pair")), self.line.running()), (remembered, []))

    def test_heavy_and_light_compiles_of_the_queue_reserve_apart(self):
        others = [(f"tip{number}", 3, 2, 9) for number in range(9)]
        self.past("seal", *others, ("warm", 2.6, 2, 9))
        self.assertEqual([self.line.usual("seal", name)[0] for name in ("warm", "warm-engine", "tip")], [3, 7, 3], "the heavy one is not known yet")
        self.past("seal", *others, ("warm", 2.6, 2, 9), ("warm-engine", 0.6, 2, 9))
        self.assertEqual([self.line.usual("seal", name)[0] for name in ("warm", "warm-engine")], [3, 7], "one that failed early says nothing")
        self.past("seal", *others, ("warm-engine", 7.8, 2, 9))
        self.assertEqual(self.line.usual("seal", "warm-engine")[0], 7.8)

    def test_a_paused_command_is_remembered_only_if_it_took_more_than_promised(self):
        for peak, kept in ((2, []), (13, [(13, 3, [])])):
            place = SimpleNamespace(name="chat", unit="nsh-loop-chat")
            self.worker.wait_for_memory("types", place)
            place.reserved[2].update(peak=peak, need=5, seconds=100, still=90, total=30, curve=[peak], stood=True)
            with mock.patch.object(self.worker, "freeze", lambda *_: None):
                self.line.leave(place)
            self.assertEqual([(row["peak"], row["cores"], row["curve"]) for row in self.line.past("types")], kept)
        others = [dict(place=f"other{number}", peak=3, cores=2, at=9, size=None) for number in range(9)]
        self.line.history.joinpath("types.json").write_text(json.dumps([*others, *self.line.past("types"), *self.line.past("types")]))
        self.assertEqual([self.line.usual("types", name)[0] for name in ("chat", "other1")], [self.worker.admission.MOST, 3], "only its own copy reserves more")

    def test_what_is_still_to_come(self):
        """All that is left of the reservation in the first seconds, a part of it later, and always the most that one may take."""
        held = {}
        row = {**self.row(4), "units": ["a", "b"]}
        old = {**row, "since": row["since"] - 21}
        with mock.patch.object(self.worker, "unit_memory", lambda name: held.get(name, 0)):
            self.assertEqual([self.line.still_to_come([row] * several) for several in (0, 1, 3)], [0, 4, 12])
            held.update(a=1, b=1)
            self.assertEqual([self.line.still_to_come([old] * several) for several in (1, 4, 8)], [2, 2, 4])
            self.assertEqual(self.line.still_to_come([row, *[old] * 4]), 4)
            self.assertEqual([self.line.still_to_come([{**old, "kind": kind}] * 4) for kind in ("rust", "seal", "record", "pair")], [4, 4, 4, 2])
            self.assertEqual([self.line.still_to_come([{**old, **more}] * 8) for more in ({"paused": 1}, {"resumed": time.time() - 5}, {"resumed": time.time() - 25})], [16, 16, 4])
            self.assertEqual([self.line.still_to_come([{**old, "kind": "seal", "past": True}] * several) for several in (1, 8)], [0.5, 4])
            held["a"] = 9
            self.assertEqual(self.line.still_to_come([row]), 0)

    def test_a_command_that_the_lab_stopped_starts_again_by_itself(self):
        killed, place = self.worker.KILLED, SimpleNamespace(name="p")
        def run(verb, ends, why="the lab stopped this command"):
            left = iter(ends)
            def command(*_):
                code = next(left)
                self.worker.spoiled(place)
                if code == "exit":  # A step inside the command ends it like this.
                    sys.exit(killed)
                return code
            with mock.patch.object(self.worker, "command", command), mock.patch.object(self.worker.line, "no_result", lambda *_: why), \
                    mock.patch.object(self.worker.line, "leave"), contextlib.redirect_stdout(io.StringIO()):
                return self.worker.to_the_end(place, verb, []), len(list(left))
        self.assertEqual(run("pair", [killed, "exit", 10, 0]), (10, 1))
        self.assertEqual(run("test", [killed] * 5), (killed, 2), "not without end")
        self.assertEqual(run("test", [1, 0]), (1, 1), "a failure stays one")
        self.assertEqual(run("test", [killed, 0], None), (killed, 1), "what the kernel stopped may need more than there is")
        self.assertEqual(run("sh", [killed, 0]), (killed, 1), "nobody knows what a shell command did already")

    def test_a_new_base_tells_the_others_when_its_large_steps_are_over(self):
        place = SimpleNamespace(name="seal", unit="seal", rank=None)
        self.worker.line.past_peak(place)  # Without a reservation there is nothing to tell.
        with mock.patch.object(self.worker, "unit_memory", lambda name: 1):
            self.line.enter("seal", place, ["seal"])
            self.addCleanup(self.line.leave, place)
            before = self.line.still_to_come(self.line.running())
            self.line.past_peak(place)
            end = time.time() + 5
            while time.time() < end and not any("past" in row for row in self.line.running()):
                time.sleep(0.1)
            self.assertAlmostEqual(self.line.still_to_come(self.line.running()), before / 4)

    def test_commands_that_start_together_fit_with_all_their_peaks(self):
        with mock.patch.object(self.worker, "unit_memory", lambda name: 0):
            for self.left, need in ((25, 2.8), (30, 6), (16, 1.5)):
                rows = []
                while len(rows) < 100 and self.line.room()[0] - self.line.still_to_come(rows) >= need:
                    rows.append({**self.row(need), "units": ["a"]})
                self.assertGreater(len(rows), 1)
                self.assertLessEqual(len(rows) * need, self.left)

    def test_the_newest_commands_pause_while_memory_runs_out(self):
        now = [1000.0]
        def command(kind, since, **more):
            return dict(kind=kind, place=kind, since=since, peak=1, using=1, pauses=kind not in self.worker.admission.NEVER, **more)
        rows = [command("rust", 1), command("types", 2), command("pair", 3), command("pages", 4), command("gate", 2.5)]
        old_kit = dict(kind="rust", place="old", since=9)
        self.line.live.mkdir(parents=True)
        def second(left, later=1):
            now[0] += later
            self.left = left - self.worker.admission.TIGHT  # The fake machine adds it.
            with mock.patch.object(self.line, "running", lambda: [*map(dict, rows), old_kit]), mock.patch.object(self.worker.admission.time, "time", lambda: now[0]):
                for row in rows:
                    self.line.paused(row["place"], row)
            return [row["place"] for row in rows if "paused" in row]
        self.assertEqual(second(4), [])
        self.assertEqual(second(3.9), ["gate"], "the newest, but not the pair, open pages or a kit that can't")
        self.assertEqual(second(3.7), ["gate"], "it shrinks no further")
        self.assertEqual(second(3.2), ["rust", "types", "gate"], "a fast fall holds several at once")
        self.assertEqual(second(5.9), ["rust", "types", "gate"])
        self.assertEqual(second(6), ["types", "gate"], "the oldest goes on first")
        self.assertEqual(second(9), ["types", "gate"], "the next one only when that shows")
        self.assertEqual(second(9, 5), ["gate"])
        self.assertEqual(second(3.5), ["gate"], "nor does one that just went on pause again at once")
        self.assertEqual(second(3.5, 5), ["types", "gate"], "after a rise the guard works as before")
        self.assertEqual(second(5, 115), ["types"], "it may hold what others wait for")
        self.assertFalse([row for row in rows if "stopped" in row])
        second(0.5)
        self.assertEqual([row["place"] for row in rows if "stopped" in row], ["types"])
        rows[:] = [command("rust", 0), *(command("types", since, paused=now[0]) for since in (1, 2, 3))]
        self.assertEqual([len(second(3.9, later)) for later in (121, 1, 5, 5)], [2, 2, 1, 0], "after a long pause too they go on one by one")
        rows[:] = [command("types", 1, paused=now[0]), command("pages", 2)]
        old_kit["kind"] = "pages"
        self.assertEqual(second(1.5), [], "nothing else runs")
        rows[:] = [command("pair", 1), command("record", 2)]
        self.assertEqual(second(3.9), ["pair"], "a record never does")
        said = [json.loads(line)["now"] for line in self.line.log.with_name("pauses.jsonl").read_text().splitlines()]
        self.assertEqual((said[:4], said.count("stopped")), (["paused"] * 3 + ["goes on"], 1))
        self.line.log = self.root / "full/disk"
        self.assertEqual(second(9, 5), [], "a log that can't be written keeps nobody")

    def test_a_pause_reaches_the_units_and_ends_with_the_command(self):
        frozen, place, pause = {}, SimpleNamespace(name="chat", unit="nsh-loop-chat"), [True]
        def until(still):
            deadline = time.time() + 20
            while time.time() < deadline and frozen.get("nsh-loop-chat_command") is not still:
                threading.Event().wait(0.1)
            self.assertIs(frozen.get("nsh-loop-chat_command"), still)
        with mock.patch.object(self.worker, "freeze", frozen.__setitem__), mock.patch.object(self.line, "paused", lambda *_: pause[0]):
            for ends in (lambda: pause.__setitem__(0, False), lambda: self.line.leave(place)):
                pause[0] = True
                self.worker.wait_for_memory("types", place)
                until(True)
                row = place.reserved[2]
                threading.Event().wait(1.5)
                self.assertGreaterEqual(row["still"], 1)
                ends()
                until(False)
            self.assertIn("stands still until others end", self.said.getvalue())
            self.assertEqual(self.line.past("types"), [], "a pause is no part of a curve")
            # A killed one can't let its units go on, so whoever looks next does.
            (self.line.reserved / "1-dead").write_text(json.dumps(dict(units=["nsh-loop-chat_command"])))
            frozen["nsh-loop-chat_command"] = True
            self.line.running()
            self.assertIs(frozen["nsh-loop-chat_command"], False)

    def test_a_command_in_whose_unit_the_lab_itself_runs_never_pauses(self):
        with mock.patch.object(Path, "read_text", lambda _: "0::/user.slice/nshbuilds.slice/nsh-loop-tip_1.service\n"):
            self.assertEqual([self.worker.admission.holds_me(unit) for unit in ("nsh-loop-tip_1", "nsh-loop-tip_1_command", "nsh-loop-tip")], [True, False, False])
        for mine in (True, False):
            place = SimpleNamespace(name="chat", unit="nsh-loop-chat")
            with mock.patch.object(self.worker.admission, "holds_me", lambda _: mine):
                self.worker.wait_for_memory("tip", place)
            self.assertIs(place.reserved[2]["pauses"], not mine)
            self.line.leave(place)

    def test_a_failure_after_a_pause_is_no_result(self):
        place = self.worker.Place(self.root / "work/chat", "chat")
        place.folder.mkdir(parents=True)
        def run(code, ended=True, **row):
            place.reserved = None, None, row, None, None
            with mock.patch.object(place, "inside", lambda *command: command), contextlib.redirect_stdout(io.StringIO()) as said, \
                    mock.patch.object(self.worker.subprocess, "run", lambda *_, **__: ended and (place.folder / "ended").write_text("exit-code") and None or SimpleNamespace(returncode=code)):
                return place.run("true"), "KILLED FOR MEMORY" in said.getvalue()
        self.assertEqual(run(1, kind="pair", stood=True), (3, True))
        self.assertEqual(run(0, kind="pair", stood=True), (0, False))
        self.assertEqual(run(1, kind="types", stood=True), (1, False), "a compiler's errors don't come from a pause")
        self.assertEqual(run(1, ended=False, kind="types", stood=True), (3, True), "the pause met its last moment")
        self.assertEqual([run(code, kind="types", stopped=True) for code in (1, 0)], [(3, True)] * 2, "systemd calls a stopped unit a success")
        self.assertEqual(run(1, kind="pair"), (1, False))

    def test_an_answer_of_the_clean_base_after_a_pause_is_not_kept(self):
        worker, name = self.worker, self.worker.clean_name(SimpleNamespace(name="chat"))
        folder = worker.WORK / name
        def ran(*_, **__):
            answers = worker.ROOT / "test-reports" / name / "1/answers.json"
            answers.parent.mkdir(parents=True)
            answers.write_text('{"a": 1}')
            return 0
        def opened(*_):
            folder.mkdir(parents=True)
            return SimpleNamespace(folder=folder, read=lambda: {"tip": "tip"}, run=ran, close=lambda: worker.shutil.rmtree(folder))
        worker.WORK.mkdir(parents=True, exist_ok=True)
        with mock.patch.object(worker, "open_place", opened), contextlib.redirect_stdout(io.StringIO()):
            for more, answers in (({}, {"a": 1}), ({"stood": True}, {}), ({"stopped": True}, {})):
                place = SimpleNamespace(name="chat", read=lambda: {"tip": "tip"}, reserved=(None, None, {"kind": "test", **more}, None, None))
                self.assertEqual(worker.clean_run(place, "tip", {}), answers, more)

    def test_what_was_let_in_counts_until_its_process_ends(self):
        other = self.holder("types_ui")
        gib, cores, running, _ = self.line.room()
        self.assertEqual((gib, running), (14, 1))
        self.assertEqual(cores, 32 - self.worker.admission.USUAL["types_ui"][1])
        other.kill()
        other.wait()
        self.assertEqual(self.line.room(), [20, 32, 0, self.worker.admission.PAIRS])
        self.assertEqual(list(self.line.reserved.iterdir()), [])

    def test_a_record_leaves_its_processors_to_the_others(self):
        self.busy = 30
        rows = [dict(kind="record", since=0, cores=8, using=12, need=8, units=[]), dict(kind="pair", since=0, cores=8, using=1, need=0, units=[])]
        with mock.patch.object(self.line, "running", lambda: rows):
            self.assertEqual(self.line.room()[1], 14)
            rows[1]["since"] = time.time()
            self.assertEqual(self.line.room()[1], 7)

    def test_the_rank_of_replays_and_records(self):
        found = [self.line.row(kind, name)[key] for kind, name in (("pair", "replay_1"), ("rust", "replay_1"), ("test", "chat"), ("test", "record_1"), ("types", "record_1")) for key in ("rank", "kind")]
        self.assertEqual(found, [0.5, "pair", 0.5, "rust", 0, "test", 1, "record", 0, "types"])

    def test_a_new_tip_goes_before_everybody(self):
        ranks = [self.line.row(kind, name)["rank"] for kind, name in (("tip", "seal"), ("seal", "ahead"), ("pair", "chat"), ("test", "record_1"))]
        self.assertEqual(ranks, sorted(ranks))
        self.assertLess(ranks[1], ranks[2])

    def test_the_next_step_of_a_command_takes_the_place_of_the_last(self):
        place = SimpleNamespace(name="chat", unit="nsh-loop-chat")
        for kind in ("rust", "pair", "test"):
            self.worker.wait_for_memory(kind, place)
            self.assertEqual([row["kind"] for row in self.line.running()], [kind])
        # While it waits for the next one it keeps nothing, or two such commands could wait for each other.
        self.left, seen = -7, []
        def pause(_):
            seen.append(self.line.running())
            self.left = 20
        with mock.patch.object(self.worker.admission.time, "sleep", pause):
            self.worker.wait_for_memory("types", place)
        self.assertEqual(seen, [[]])

    def test_the_line_in_its_order(self):
        """The oldest first, replays after them, records last, and a pair with the turn it had for its first step."""
        self.left, order, threads = -4, [], []
        def reserve(place, mine, units):
            order.append(place.name)
            self.left -= 2
        places = [SimpleNamespace(name=name, unit="nsh-loop-x") for name in ("second", "third", "record_1", "replay_1", "first")]
        places[-1].since = time.time() - 50
        with mock.patch.object(self.worker.admission.os, "getpid", lambda: threading.get_ident()), mock.patch.object(self.line, "reserve", reserve), \
                mock.patch.object(self.line, "usual", lambda *_: (2, 1, 1)), mock.patch.object(self.worker.admission.time, "sleep", lambda _: threading.Event().wait(0.01)):
            for number, place in enumerate(places):
                threads.append(threading.Thread(target=self.worker.wait_for_memory, args=("test", place)))
                threads[-1].start()
                for _ in range(500):
                    if len(self.line.tickets()) > number:
                        break
                    threading.Event().wait(0.01)
                threading.Event().wait(0.02)
            for number in range(5):
                self.left = -2
                for _ in range(500):
                    if len(order) > number:
                        break
                    threading.Event().wait(0.01)
            for thread in threads:
                thread.join(10)
        self.assertEqual(order, ["first", "second", "third", "replay_1", "record_1"])
        self.assertEqual(self.line.tickets(), [])
        self.assertEqual(len(self.line.log.read_text().splitlines()), 5)

    def test_a_command_leaves_the_line_for_the_second_machine(self):
        self.left, asked = -7, []
        (self.worker.ROOT / "second.json").write_text("{}")
        def ask():
            asked.extend(row["offer"] for _, row in self.line.tickets())
            if len(asked) == 3:
                self.line.moved.mkdir()
                (self.line.moved / self.line.tickets()[0][0]).touch()
        place = SimpleNamespace(name="chat", unit="nsh-loop-chat")
        with mock.patch.object(self.worker, "ask_second", ask), mock.patch.object(self.worker.admission.time, "sleep", lambda _: None), \
                mock.patch.dict(self.worker.os.environ, NSH_LOOP_OFFER="tip pair 1"):
            with self.assertRaises(SystemExit) as gone:
                self.worker.wait_for_memory("pair", place)
            self.assertEqual((gone.exception.code, asked), (self.worker.TAKEN, [["tip", "pair", "1"]] * 3))
            self.assertEqual((self.line.tickets(), self.line.running(), list(self.line.moved.iterdir())), ([], [], []))
            self.assertTrue(json.loads(self.line.log.read_text())["moved"])
            # Only the step that the offer is for may go: this one has a compiler here and none there.
            self.left = 20
            self.assertTrue(self.worker.wait_for_memory("rust", place))
        self.assertEqual(len(asked), 3)

    def test_a_wait_tells_why_every_30_s_and_at_its_end(self):
        self.left, now = -7, [1000.0]
        def tick(_):
            now[0] += 10
            self.left = 20 if now[0] > 1065 else -7
        with mock.patch.object(self.worker.admission.time, "sleep", tick), mock.patch.object(self.worker.admission.time, "time", lambda: now[0]):
            self.worker.wait_for_memory("types_ui", SimpleNamespace(name="chat", unit="nsh-loop-chat"))
        said = self.said.getvalue()
        self.assertEqual(said.count("not hung: number 1 of 1; this needs 6.0 GiB and"), 3, said)
        self.assertIn("Started after 70s of waiting, 100% of it for memory", said)
        row = json.loads(self.line.log.read_text())
        self.assertEqual((row["waited"], row["memory"], row["turn"], row["idle"], row["line"]), (70, 1, 0, 1, 1))

    def test_a_wait_ends_when_nobody_reads_it(self):
        self.left = -7
        class Gone(io.StringIO):
            def write(self, _):
                raise BrokenPipeError
        with contextlib.redirect_stderr(Gone()), self.assertRaises(BrokenPipeError):
            self.worker.wait_for_memory("pair", SimpleNamespace(name="chat", unit="nsh-loop-chat"))
        self.assertEqual(list(self.line.waiting.iterdir()), [])

    def test_whether_a_command_would_start(self):
        self.left = 7
        self.assertTrue(self.worker.fits("pair"))
        self.assertTrue(self.worker.fits("pair", SimpleNamespace(name="chat"), ["pair"]))
        self.assertFalse(self.worker.fits("pair", promised=["pair", "pair"]))
        # The second machine may still have a promise from before kinds were in their names.
        self.assertTrue(self.worker.fits("pair", promised=["2", "2"]))
        self.assertEqual((self.line.running(), self.line.tickets()), ([], []))

    def test_the_load_of_the_processors(self):
        real, seen = test_ownkit.worker(self.root / "kit"), iter([(100, 1000), (150, 1100), (150, 1100), (250, 1200), (300, 1300)])
        now = [1000.0]
        module = real.admission
        with mock.patch.object(module, "ticks", lambda: next(seen)), mock.patch.object(module.os, "cpu_count", lambda: 32), \
                mock.patch.object(module.time, "time", lambda: now[0]), mock.patch.object(module.time, "sleep", lambda _: None):
            real.line.build.SLOTS.mkdir(parents=True, exist_ok=True)
            self.assertEqual(real.line.busy(), 16)
            now[0] += 1
            self.assertEqual(real.line.busy(), 16)
            now[0] += 4
            self.assertEqual(real.line.busy(), 32)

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
                steps.append((" ".join(map(str, command)), [row["kind"] for row in self.line.running()]))
                self.sizes = [row["size"] for row in self.line.running()]
                ended = next(str(part) for part in command if str(part).startswith("ExecStopPost=")).split("> ")[1].rstrip("'")
                Path(ended).write_text(self.ended + "\n")
                return subprocess.CompletedProcess(command, int(self.ended == "oom-kill" and "__prepare_host__" in steps[-1][0]))
            systemd.side_effect = run
            with mock.patch.object(place, "inside", lambda *command: command):
                self.ended = "success"
                self.assertEqual(self.worker.test(place, ["a.test.tsx", "--sure"]), 0)
                (_, _), (host, compiling), (runner, testing) = steps
                self.assertIn("__prepare_host__", host)
                self.assertNotIn("OOMPolicy", host)
                self.assertIn("tests/run.py a.test.tsx", runner)
                self.assertNotIn("CPUWeight", runner)
                self.assertEqual((compiling, testing, self.sizes), (["rust"], ["test"], [1]))
                self.ended = "oom-kill"
                with self.assertRaises(SystemExit) as stopped:
                    self.worker.test(place, ["a.test.tsx", "--sure"])
                self.assertEqual(stopped.exception.code, self.worker.KILLED)

    def test_the_limit_comes_back_after_a_restart(self):
        for found, set_again in ((None, True), ("max", True), (str((self.worker.build.MEMORY_GIB - 2) * 2**30), True), (str(self.worker.build.MEMORY_GIB * 2**30), False)):
            folder = self.root / f"slice-{found}"
            if found:
                folder.mkdir()
                (folder / "memory.max").write_text(found + "\n")
            with mock.patch.object(self.worker, "slice_folder", lambda: folder), mock.patch.object(self.worker.build, "limit_memory") as limit:
                self.worker.keep_limit()
            self.assertEqual(limit.called, set_again, found)

    def test_a_smaller_machine_keeps_the_limit_of_its_unit_file(self):
        for total, calls in ((31.3, 0), (47.6, 1)):
            with mock.patch.object(self.worker.build, "free_memory", lambda name: total), mock.patch.object(self.worker.build.subprocess, "run") as run:
                self.worker.build.limit_memory()
            self.assertEqual(run.call_count, calls, total)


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

    def test_a_shell_command_that_takes_too_long_is_stopped_and_says_so(self):
        asked, run = [], self.place.run
        with mock.patch.object(self.place, "run", lambda command, longest, **how: asked.append(longest) or run(command, longest=longest, **how)), contextlib.redirect_stderr(self.said):
            for command, code, ended, expected in (("find -L . /", 1, "timeout", self.worker.STOPPED_LATE), ("false", 1, "exit-code", 1), ("true", 0, "success", 0),
                                                   ("python3 -B tools/nsh-lab/loop/sweep.py --report", 0, "success", 0),
                                                   ("NSH_TEST_NATIVE=1 python3 -B tools/nsh-lab/loop/tests/run.py a.test.tsx", 0, "success", 0),
                                                   ("nsh check && cargo test --lib names", 0, "success", 0)):
                self.said.truncate(0)
                self.assertEqual(self.run_unit(code, ended, lambda: self.worker.shell(self.place, command)), expected)
                self.assertEqual("STOPPED after 5 minutes" in self.said.getvalue(), ended == "timeout")
        self.assertEqual(asked, ["5min", "5min", "5min", "90min", "30min", "30min"])

    def test_a_shell_command_has_a_limit_of_its_own_and_names_it(self):
        limits, run = [], self.place.run
        with mock.patch.object(self.place, "run", lambda command, limits=(), _limits=limits, **how: _limits.extend(limits) or run(command, limits=limits, **how)):
            self.assertEqual(self.run_unit(1, "oom-kill", lambda: self.worker.shell(self.place, "node graph.js")), self.worker.KILLED)
        self.assertIn(f"MemoryMax={self.worker.SHELL_GIB}G", limits)
        self.assertIn("one command in sh or inspect may hold", self.said.getvalue())
        self.assertNotIn("Run the same command again", self.said.getvalue())

    def test_no_unit_may_take_the_whole_machine(self):
        started = []
        with mock.patch.object(self.worker.subprocess, "run", lambda command, **_: started.append(command) or mock.Mock(returncode=0)), \
                mock.patch.object(self.place, "inside", lambda *command, **_: list(command)):
            self.worker.unit("nsh-loop-x", "true")
            self.place.run("true", limits=("-p", "MemoryMax=3G"))
        most = [[part for part in command if part.startswith("MemoryMax=")] for command in started]
        self.assertEqual(most, [[f"MemoryMax={self.worker.UNIT_GIB}G"], [f"MemoryMax={self.worker.UNIT_GIB}G", "MemoryMax=3G"]], "the last one counts")

    def pair(self, arguments=("a.mjs",), rust=("tip", "tip"), **replaced):
        """`worker.pair` with nothing real under it, and in which order it did what."""
        order = []
        steps = dict(stop_unit=None, start_stands=None, stands_ready=None, lost_stand=None, wait_for_memory=None, show=None)
        with contextlib.ExitStack() as patched:
            for name in steps:
                def step(*given, _name=name, **_):
                    order.append(_name)
                    does = replaced.get(_name)
                    return does(*given) if callable(does) else does
                patched.enter_context(mock.patch.object(self.worker, name, step))
            for name, does in (("rust_of", lambda _: rust[0]), ("tip_rust", lambda _: rust[1]), ("described", lambda _: True)):
                patched.enter_context(mock.patch.object(self.worker, name, does))
            patched.enter_context(mock.patch.object(self.place, "run", lambda *_, limits: self.assertEqual(limits, self.worker.timed(self.place)) or order.append("play") or replaced.get("code", 0)))
            return self.worker.pair(self.place, list(arguments)), order

    def test_only_what_measures_time_goes_before_others(self):
        self.place.save(tree="new")
        (self.place.folder / "changes.json").write_text("[]")
        for name, processors, weight in (("chat", 32, ["CPUWeight=1000"]), ("chat", 8, ["CPUWeight=300"]), ("replay_ab", 32, [])):
            self.place.name = name
            with mock.patch.object(self.worker.os, "cpu_count", lambda: processors), mock.patch.object(self.worker, "unit") as unit, \
                    mock.patch.object(self.place, "inside", lambda *command, through: command):
                self.worker.start_stands(self.place, ["react", "nsh"])
            self.assertEqual([[part for part in call.args if str(part).startswith("CPUWeight")] for call in unit.call_args_list], [weight] * 2)

    def test_the_servers_start_while_the_page_is_bundled(self):
        self.place.save(tree="new", shown="old")
        self.assertEqual(self.pair(), (0, ["stop_unit", "wait_for_memory", "start_stands", "show", "stands_ready", "play", "stop_unit"]))
        # Cargo needs more memory than they leave.
        self.assertEqual(self.pair(rust=("edited", "tip")), (0, ["stop_unit", "show", "wait_for_memory", "start_stands", "stands_ready", "play", "stop_unit"]))
        self.place.save(tree="new", shown="new")
        self.assertNotIn("show", self.pair()[1])

    def test_each_app_of_a_pair_needs_its_server(self):
        asked = []
        for sides in ("react,nsh", "react,nsh,tip"):
            self.pair(("a.mjs", "--sides", sides), wait_for_memory=lambda kind, _: asked.append(kind), start_stands=lambda _, sides: asked.append(sides))
            self.assertEqual(asked, ["pair", sides.split(",")])
            asked.clear()
        with self.assertRaises(SystemExit):
            self.pair(("a.mjs", "--sides", "react,../nsh"))
        with self.assertRaises(SystemExit):
            self.pair(("a.mjs", "--sides", "react,react"))

    def test_a_profile_is_marked_for_the_line_and_named_after_the_play(self):
        for arguments, named in ((("a.mjs", "--profile"), 1), (("a.mjs",), 0)):
            with mock.patch.object(self.worker, "name_profile") as name, mock.patch.object(self.worker, "optimized", lambda *_: (None, None, "slow")), \
                    mock.patch.object(self.worker, "quick_engines", lambda *_: ({}, "")), contextlib.redirect_stdout(self.said):
                self.pair(arguments, wait_for_memory=lambda _, place: self.assertEqual(place.profiled, bool(named)))
            self.assertEqual(name.call_count, named)

    def named(self, mine="mine", tip="mine", before=None, compiled="mine", key="a" * 64, level=None):
        """Which apps of a pair on the loop's own engines get names, and what it says of those engines."""
        reference, tips = "before_" + "0" * 32, self.worker.TIPS / ("0" * 40)
        tips.mkdir(parents=True, exist_ok=True)
        (tips / "tip.json").write_text(json.dumps({"rust": tip}))
        (tips / "layers.json").write_text(json.dumps(["a" * 12 + "-1", "b" * 12 + "-2"]))
        other = self.worker.Place(self.worker.WORK / reference, reference)
        other.folder.mkdir(exist_ok=True)
        other.state.unlink(missing_ok=True)
        other.save(tip="0" * 40, **({"rust": before} if before else {}))
        self.place.state.unlink(missing_ok=True)
        self.place.save(tip="0" * 40, reference=reference, rust=compiled, **({"level": level} if level else {}))
        for folder in (tips, other.folder, self.place.folder):
            (folder / "site").mkdir(exist_ok=True)
            (folder / "site/index.html").write_text('<script id="nsh-app">{"wasm": "nsh.aa.wasm"}</script>')
            (folder / "site/nsh.aa.wasm").write_text("engine")
        with mock.patch.object(self.worker, "rust_of", lambda _: mine), mock.patch.object(self.place, "inside", lambda *_: ["echo", key]):
            sites, said = self.worker.quick_engines(self.place, ["react", "before", "nsh", "tip"])
        self.assertEqual(list(sites), ["before", "nsh", "tip"])
        return [side for side, site in sites.items() if site], said

    def test_only_an_app_with_the_rust_of_the_place_is_given_to_be_named(self):
        self.assertEqual(self.named()[0], ["before", "nsh", "tip"])
        self.assertEqual(self.named(mine="edited", compiled="edited")[0], ["nsh"])
        self.assertEqual(self.named(before="older")[0], ["nsh", "tip"])
        self.assertEqual(self.named(mine="edited", compiled="edited", before="edited")[0], ["before", "nsh"])

    def test_the_level_of_optimization_is_named_only_if_it_is_certain(self):
        self.assertIn("opt-level 0", self.named()[1])
        for case in (dict(key="c" * 64), dict(mine="edited", compiled="edited")):
            self.assertNotIn("opt-level 0", self.named(**case)[1])
            self.assertIn("nsh: Engine nsh.aa.wasm, 0.0 MB, opt-level not certain", self.named(**case)[1])
        self.assertIn("nsh: Engine nsh.aa.wasm, 0.0 MB, opt-level 0", self.named(mine="edited", compiled="edited", level="0")[1], "the place noted it when it compiled")
        self.assertNotIn("opt-level 0", self.named(mine="edited", level="0")[1], "the note is of other Rust")
        said = self.named(level="7", key="c" * 64)[1].splitlines()
        self.assertEqual([line.split(", ")[-1] for line in said], ["opt-level not certain", "opt-level 7", "opt-level not certain"], "the note is of this place's own build")
        said = self.named(level="7")[1].splitlines()
        self.assertEqual([line.split(", ")[-1] for line in said], ["opt-level 0", "opt-level 7", "opt-level 0"])
        own = self.place.folder / "files/repo/packages/nsh" / self.worker.RUNTIME
        own.parent.mkdir(parents=True)
        own.write_text("")
        self.assertIn("nsh: Engine nsh.aa.wasm, 0.0 MB, opt-level not certain", self.named()[1])

    def test_a_pair_whose_page_does_not_build_says_so(self):
        self.place.save(tree="new", shown="old")
        for code, found in ((1, self.worker.UNBUILT), (self.worker.KILLED, None), (self.worker.ELSEWHERE, None)):
            def show(*_):
                raise SystemExit(code)
            if found:
                self.assertEqual(self.pair(show=show)[0], found)
            else:
                with self.assertRaises(SystemExit) as stopped:
                    self.pair(show=show)
                self.assertEqual(stopped.exception.code, code)

    def test_a_pair_without_one_of_its_servers_is_no_diff(self):
        self.assertEqual(self.pair(code=10)[0], 10)
        for code in (10, 11):
            self.assertEqual(self.pair(code=code, lost_stand=self.worker.STOPPED)[0], self.worker.STOPPED)
        # A server that goes after the last play took nothing from it.
        self.assertEqual(self.pair(code=0, lost_stand=self.worker.STOPPED)[0], 0)
        self.assertEqual(self.pair(stands_ready=self.worker.KILLED)[0], self.worker.KILLED)

    def test_why_a_server_stopped(self):
        """systemd calls the unit stopped a moment before it has written why."""
        stand = self.place.folder / "stands/nsh"
        stand.mkdir(parents=True)
        for ended, code in (("oom-kill", self.worker.KILLED), ("exit-code", self.worker.STOPPED)):
            self.said.truncate(0)
            (stand / "ended").unlink(missing_ok=True)
            threading.Timer(0.3, (stand / "ended").write_text, (ended + "\n",)).start()
            with mock.patch.object(self.worker.subprocess, "run", return_value=SimpleNamespace(returncode=3)), contextlib.redirect_stdout(self.said):
                self.assertEqual(self.worker.lost_stand(self.place, ["nsh"]), code)
            self.assertEqual("KILLED FOR MEMORY" in self.said.getvalue(), ended == "oom-kill")
        with mock.patch.object(self.worker.subprocess, "run", return_value=SimpleNamespace(returncode=0)):
            self.assertIsNone(self.worker.lost_stand(self.place, ["nsh"]))

    def test_the_second_try_of_a_stopped_test_runs_it(self):
        """The row of the first try would otherwise stop each look at the checkout that comes before the tests."""
        def runs(kernel=False):
            seen = []
            def leave(place):
                place.reserved = None
            def runner(place, files, *_):
                place.reserved = 0, 0, {"kind": "test", **({} if seen or kernel else {"stopped": True})}
                seen.append(files)
                return self.run_unit(1 if kernel else 0, "oom-kill" if kernel else "success", lambda: place.run("true"))
            with mock.patch.object(self.worker, "runner", runner), mock.patch.object(self.worker.line, "leave", leave), mock.patch.object(self.worker, "finished"), mock.patch.object(self.worker, "old_page"), \
                    mock.patch.object(self.worker, "compiling", lambda *_: contextlib.nullcontext(False)):
                return self.run_unit(0, "success", lambda: self.worker.to_the_end(self.place, "test", ["a.test.tsx"])), seen
        self.assertEqual(runs(), (0, [["a.test.tsx"]] * 2))
        self.assertEqual(runs(kernel=True), (self.worker.KILLED, [["a.test.tsx"]]))

    def test_a_check_of_the_shared_ui_asks_for_more(self):
        for path, kind in (("packages/nsh/src/a.ts", "types"), ("packages/ui/src/a.ts", "types_ui")):
            (self.place.folder / "changes.json").write_text(json.dumps([path]))
            with mock.patch.object(self.worker, "needs_cargo", lambda *_: False), mock.patch.object(self.worker, "wait_for_memory") as asked, \
                    mock.patch.object(self.place, "run", return_value=0), contextlib.redirect_stdout(self.said):
                self.worker.types(self.place)
            asked.assert_called_once_with(kind, self.place)

    def test_types_and_tests_pass_a_kill_on(self):
        (self.place.folder / "changes.json").write_text("[]")
        with mock.patch.object(self.worker, "needs_cargo", lambda *_: False):
            self.assertEqual(self.run_unit(1, "oom-kill", lambda: self.worker.types(self.place)), self.worker.KILLED)
            self.assertNotIn("FAILED", self.said.getvalue())
            self.assertEqual(self.run_unit(1, "oom-kill", lambda: self.worker.test(self.place, ["packages/ui/a.test.ts"])), self.worker.KILLED)
            self.assertIn("KILLED packages/ui/a.test.ts", self.said.getvalue())


if __name__ == "__main__":
    unittest.main()
