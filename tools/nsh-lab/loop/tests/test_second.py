"""python3 -B tools/nsh-lab/loop/tests/test_second.py"""

import contextlib
import fcntl
from importlib.machinery import SourceFileLoader
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
from types import SimpleNamespace
import unittest
from unittest import mock

import test_ownkit

sys.dont_write_bytecode = True
LOOP = Path(__file__).resolve().parents[1]
loop = SourceFileLoader("loop_client", str(LOOP / "loop")).load_module()
TIP = "a" * 40


class Client(unittest.TestCase):
    """Whose answer the author gets."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.way = Path(folder.name) / "second.sh"
        self.way.write_text("#!/bin/sh\n")
        self.way.chmod(0o755)
        self.asked = []
        for patch in (mock.patch.object(loop, "SECOND", [str(self.way)]), mock.patch.object(loop, "base_of", return_value=TIP), mock.patch.object(loop, "place_there"),
                      mock.patch.object(loop.subprocess, "run", self.offer)):
            patch.start()
            self.addCleanup(patch.stop)
        self.answer = SimpleNamespace(returncode=0, stdout=b'{"room": true}')

    def offer(self, command, **_):
        self.asked.append(command[-1])
        if isinstance(self.answer, BaseException):
            raise self.answer
        return self.answer

    def result(self, work, where=None):
        said = io.StringIO()
        with contextlib.redirect_stdout(said):
            found = loop.on_second("pair", Path("/copy"), where, work)
        return found, said.getvalue()

    def test_a_finished_comparison_counts_also_with_a_difference(self):
        for code in (0, 1):
            self.assertEqual(self.result(lambda to: code)[0], code)
        self.assertIn(f"offer {TIP} pair", self.asked[0])

    def test_a_fixture_that_fails_there_is_read_by_the_server_too(self):
        def reads(*left):
            data = io.BytesIO()
            with tarfile.open(fileobj=data, mode="w") as tar:
                for name, text in (("complete", b"tree"), *((name, b"button\n") for name in left)):
                    entry = tarfile.TarInfo(name)
                    entry.size = len(text)
                    tar.addfile(entry, io.BytesIO(text))
            with mock.patch.object(loop, "send", return_value=0), mock.patch.object(loop, "forget"), mock.patch.object(loop, "call", return_value=SimpleNamespace(stdout=data.getvalue())):
                return self.result(lambda to: loop.reading(Path("/copy"), ["recapture", "button"], "tree", to=to))[0]
        self.assertIsNone(reads("not-read", "failed"))
        self.assertTrue((reads("not-read") / "not-read").exists(), "other fonts are the same on both machines")

    def test_anything_else_goes_to_the_server(self):
        for problem in (SystemExit(loop.KILLED), SystemExit(95), SystemExit(255), SystemExit("moved"), OSError("gone"), ValueError("cut"),
                        subprocess.CalledProcessError(255, "ssh")):
            found, said = self.result(mock.Mock(side_effect=problem))
            self.assertIsNone(found)
            self.assertIn("nothing it printed above counts", said)

    def test_a_machine_without_room_or_an_answer_gets_no_work(self):
        work = mock.Mock()
        for self.answer in (SimpleNamespace(returncode=0, stdout=b'{"room": false}'), SimpleNamespace(returncode=255, stdout=b""),
                            SimpleNamespace(returncode=0, stdout=b"?"), subprocess.TimeoutExpired("ssh", 30)):
            self.assertIsNone(self.result(work)[0])
        work.assert_not_called()

    def test_without_the_file_and_with_on_server_nobody_asks(self):
        self.assertIsNone(self.result(mock.Mock(), "server")[0])
        self.way.chmod(0o644)
        self.assertIsNone(self.result(mock.Mock())[0])
        self.assertEqual(self.asked, [])

    def test_on_second_never_falls_back(self):
        with self.assertRaises(SystemExit) as stopped:
            self.result(mock.Mock(side_effect=SystemExit(95)), "second")
        self.assertEqual(stopped.exception.code, 3)

    def test_an_interruption_is_no_reason_to_begin_again(self):
        with self.assertRaises(KeyboardInterrupt):
            self.result(mock.Mock(side_effect=KeyboardInterrupt))

    def test_only_a_verdict_is_fetched_and_the_places_go(self):
        with mock.patch.object(loop, "send", return_value=loop.KILLED), mock.patch.object(loop, "evidence") as evidence, \
                mock.patch.object(loop, "forget") as forget, self.assertRaises(SystemExit):
            loop.apart("chat", Path("/copy"), ["a.mjs"], {}, "tree", None, ["second"], "version")
        evidence.assert_not_called()
        self.assertEqual(len(forget.call_args_list), 2)


    def either(self, here, there=lambda to: 0, where=None):
        with contextlib.redirect_stdout(io.StringIO()):
            return loop.either("test", Path("/copy"), where, there, here, [3])

    def test_a_command_that_waits_on_the_server_still_goes_over(self):
        self.answer, seen = SimpleNamespace(returncode=0, stdout=b'{"room": false}'), []
        def here():
            seen.append(list(loop.OFFER))
            if loop.OFFER:
                raise loop.Taken
            return 7
        self.assertEqual(self.either(here, lambda to: 1), 1)
        self.assertEqual((seen, len(self.asked)), ([[TIP, "test", "3"]], 1), "the room is kept, so nobody asks again")
        self.assertEqual(loop.OFFERED, [TIP])
        # What breaks off there goes back, and stays.
        self.assertEqual(self.either(here, mock.Mock(side_effect=SystemExit(255))), 7)
        self.assertEqual(seen[1:], [[TIP, "test", "3"], []])
        self.answer = SimpleNamespace(returncode=0, stdout=b'{"room": true}')
        self.assertEqual(self.either(here, mock.Mock(side_effect=SystemExit(loop.UNBUILT))), 7)
        self.assertEqual(seen.pop(), [], "it had room and broke, so it does not go there again")
        self.assertEqual(self.either(here, where="server"), 7)
        self.assertEqual(seen[3:], [[]])

    def test_it_starts_there_on_the_base_it_was_offered_on(self):
        self.addCleanup(loop.OFFERED.clear)
        loop.OFFERED[:] = ["b" * 40]
        for to, base in ((["second"], "b" * 40), (None, TIP)):
            with mock.patch.object(loop, "git", return_value="/nowhere"), mock.patch.object(loop, "call", return_value=SimpleNamespace(returncode=5)) as call, \
                    self.assertRaises(SystemExit):
                loop.send("types_1", Path("/copy"), ["types"], version="tree", to=to)
            self.assertEqual(call.call_args[0][1], ["start", base])

    def test_only_the_server_hears_what_may_go_over(self):
        self.addCleanup(loop.OFFER.clear)
        loop.OFFER[:] = [TIP, "pair", "1"]
        loop.call("chat", ["pair"])
        loop.call("pair_1", ["pair"], to=["second"])
        self.assertEqual(["NSH_LOOP_OFFER" in command for command in self.asked], [True, False])


class Routing(unittest.TestCase):
    """Which tests and type checks may leave the server."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.state = Path(folder.name) / "nsh-loop-chat.json"
        patch = mock.patch.object(loop, "git", return_value=folder.name)
        patch.start()
        self.addCleanup(patch.stop)

    def why(self, verb="test", arguments=("tests/a.test.ts",), changed=("packages/nsh/src/a.ts",)):
        return loop.only_server("chat", verb, list(arguments), changed)

    def test_rust_stays_whatever_the_command(self):
        for path in ("packages/nsh/ext/a/src/lib.rs", "packages/nsh/patches/nsh/a.patch", "packages/nsh/nsh-rust.lock", "packages/nsh/scripts/nsh"):
            for verb in ("pair", "recapture", "test", "types"):
                self.assertIn("Rust", self.why(verb, changed=[path]))
        for path in ("packages/nsh/ext/a/README.md", "packages/nsh/ext/a/api.d.ts", "packages/nsh/ext/a/Cargo.lock", "packages/nsh/scripts/nsh-other.sh"):
            self.assertIsNone(self.why(changed=[path]))

    def test_only_named_files_and_not_many(self):
        for arguments in ([], ["--sure"], ["--all"], ["--affected"], ["a", "--jobs", "2"], ["a"] * (loop.FEW + 1)):
            self.assertIn("named test files", self.why(arguments=arguments))
        self.assertIsNone(self.why(arguments=[*["a"] * loop.FEW, "--sure"]))
        self.assertIsNone(self.why("types", []))

    def test_a_shell_in_the_copys_place_keeps_tests_there_and_not_pairs(self):
        for known in ({"shell": True}, {"tree": "from an older client"}):
            self.state.write_text(json.dumps(known))
            self.assertIn("loop sh", self.why())
            self.assertIsNone(self.why("pair"))
        self.state.write_text('{"shell": false}')
        self.assertIsNone(self.why())
        loop.shelled("chat")
        self.assertIn("loop sh", self.why())

    def test_an_unknown_base_stays(self):
        self.assertIn("base", self.why(changed=None))

    def test_a_result_needs_its_own_verdict(self):
        import tarfile
        def answer(**said):
            data = io.BytesIO()
            with tarfile.open(fileobj=data, mode="w") as tar:
                for name, text in (("verdict.json", json.dumps(said)), ("17/results.json.gz", "report")):
                    entry = tarfile.TarInfo(name)
                    entry.size = len(text)
                    tar.addfile(entry, io.BytesIO(text.encode()))
            return SimpleNamespace(stdout=data.getvalue())
        with mock.patch.object(loop, "send") as send, \
                mock.patch.object(loop, "call") as call, mock.patch.object(loop, "forget") as forget, contextlib.redirect_stdout(io.StringIO()) as said:
            run = lambda: loop.alone("chat", Path("/copy"), "test", ["a"], ["second"], "tree")
            send.return_value, call.return_value = 5, answer(tree="tree", code=5, files=["/there/17"])
            self.assertEqual(run(), 5)
            report = Path(said.getvalue().split(": ")[1].strip())
            self.assertEqual((report / "results.json.gz").read_text(), "report")
            call.return_value = answer(tree="tree", code=5, files=[])
            self.assertEqual(loop.alone("chat", Path("/copy"), "types", [], ["second"], "tree"), 5)
            for wrong in (dict(tree="other", code=5, files=[]), dict(tree="tree", code=0, files=[])):
                call.return_value = answer(**wrong)
                with self.assertRaises(ValueError):
                    run()
            for send.return_value in (loop.KILLED, 4, 95, 255):
                with self.assertRaises(SystemExit):
                    run()
        self.assertEqual(forget.call_count, 8)


class Checks(unittest.TestCase):
    """`loop gate`, whose types may be compared on the second machine."""

    def run_gate(self, types, rest=0, changed=("packages/nsh/src/a.ts",), room=True, aside=False, there=None):
        """The exit code, what ran where, and whether the tree counts as checked."""
        ran = []

        def alone(name, root, verb, arguments, to, tree):
            ran.append("types there")
            if isinstance(types, SystemExit):
                raise types
            return types

        def send(name, root, arguments, version=None):
            ran.append(" ".join(arguments) + (" aside" if name.startswith("pair_") else ""))
            return rest
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / ".openchamber-nsh/land").mkdir(parents=True)
            way = Path(folder) / "second.sh"
            way.write_text("#!/bin/sh\n")
            way.chmod(0o755)
            with contextlib.ExitStack() as patches:
                for patch in (mock.patch.object(loop.Path, "home", return_value=Path(folder)), mock.patch.object(loop, "SECOND", [str(way)]), mock.patch.object(loop, "ASIDE", aside),
                              mock.patch.object(loop, "come_back"), mock.patch.object(loop, "place_there", there or mock.Mock()), mock.patch.object(loop, "forget"), mock.patch.object(loop, "base_of", return_value=TIP),
                              mock.patch.object(loop, "edits", return_value=list(changed)), mock.patch.object(loop, "has_room", return_value=room),
                              mock.patch.object(loop, "alone", alone), mock.patch.object(loop, "send", send), mock.patch.object(loop, "texts", return_value=None), contextlib.redirect_stdout(io.StringIO())):
                    patches.enter_context(patch)
                with self.assertRaises(SystemExit) as stopped:
                    loop.gate("gate", "chat", Path("/copy"), "tree", None, None)
                return stopped.exception.code, ran, (Path(folder) / ".openchamber-nsh/land/gates/tree").exists()

    def test_types_go_over_and_the_rest_stays(self):
        self.assertEqual(self.run_gate(0), (0, ["types there", "gate --typed"], True))
        self.assertEqual(self.run_gate(0, aside=True), (0, ["types there", "gate --typed aside"], True))

    def test_errors_in_types_or_in_the_rest_refuse_the_change(self):
        self.assertEqual(self.run_gate(1), (10, ["types there", "gate --typed"], False))
        self.assertEqual(self.run_gate(0, 10), (10, ["types there", "gate --typed"], False))
        self.assertEqual(self.run_gate(1, 1), (10, ["types there", "gate --typed"], False), "the other checks broke off")
        self.assertEqual(self.run_gate(1, 255), (255, ["types there", "gate --typed"], False), "a server that is gone blames nobody")

    def test_nothing_starts_after_the_signal_that_broke_it_off(self):
        ending = []

        def place_there(root, quiet):
            ending.append(15)
            raise SystemExit(143)
        with mock.patch.object(loop, "ENDING", ending):
            code, ran, passed = self.run_gate(0, there=place_there)
        self.assertEqual((code, ran, passed), (143, [], False))

    def test_the_server_does_all_when_the_second_machine_cannot(self):
        self.assertEqual(self.run_gate(SystemExit(255)), (0, ["types there", "gate"], True))
        self.assertEqual(self.run_gate(0, room=False), (0, ["gate"], True))
        self.assertEqual(self.run_gate(0, changed=["packages/nsh/ext/a/src/lib.rs"]), (0, ["gate"], True))


class Machine(unittest.TestCase):
    """What the second machine takes and keeps."""

    def setUp(self):
        test_ownkit.OwnKit.setUp(self)
        self.worker = test_ownkit.worker(self.root / "kit")
        with mock.patch.dict(sys.modules, worker=self.worker):
            self.second = SourceFileLoader("second_machine", str(LOOP / "second.py")).load_module()
        self.left = 25
        for patch in (mock.patch.object(self.worker, "memory_left", lambda: self.left), mock.patch.object(self.worker.line, "busy", lambda: 0),
                      mock.patch.object(self.second.os, "cpu_count", lambda: 8)):
            patch.start()
            self.addCleanup(patch.stop)
        (self.worker.TIPS / TIP).mkdir(parents=True)
        (self.worker.TIPS / TIP / "tip.json").write_text("{}")
        self.second.build.SLOTS.mkdir(parents=True, exist_ok=True)
        self.worker.MIRRORED.write_text("[]")

    def room(self, tip=TIP, kind="pair"):
        return self.second.offer(tip, kind)

    def asked(self, *arguments):
        said = io.StringIO()
        with contextlib.redirect_stdout(said):
            self.second.asked(TIP, *arguments)
        return json.loads(said.getvalue())["room"]

    def test_offers_count_until_the_command_reserves(self):
        # The room for the fourth is left to a run of tests.
        self.assertEqual([self.room(kind=kind) for kind in ("pair", "pair", "pair", "pair", "recapture", "test", "test")], [True] * 3 + [False] * 2 + [True, False])
        for path in self.second.PROMISES.iterdir():
            os.utime(path, (1, 1))
        self.assertTrue(self.room())

    def test_a_command_that_took_its_room_no_longer_holds_the_promised_one(self):
        self.assertEqual([self.room(kind=kind) for kind in ("test", "pair", "pair")], [True] * 3)
        pair, kinds = SimpleNamespace(name="pair_1", unit="nsh-loop-pair_1"), lambda: sorted(path.name.split("-")[1] for path in self.second.PROMISES.iterdir())
        with mock.patch.object(self.worker.line, "enter", return_value=True):
            for kind, left in (("bundle", ["pair", "pair", "test"]), ("pair", ["pair", "test"]), ("pair", ["pair", "test"])):
                self.worker.wait_for_memory(kind, pair)
                self.assertEqual(kinds(), left)

    def offers(self, *waiting):
        said = io.StringIO()
        with contextlib.redirect_stdout(said):
            self.second.offers(json.dumps(waiting))
        return json.loads(said.getvalue())

    def test_the_line_of_the_server_comes_before_a_later_command(self):
        pair = (TIP, "pair", "1")
        self.assertEqual(self.offers(pair, pair, ("b" * 40, "types", "1"), pair, pair, (TIP, "recapture", "1")), [0, 1, 3])
        for path in self.second.PROMISES.iterdir():
            path.unlink()
        # The line was refused a pair and will ask again. Nobody refused it types here: that tip is not here at all.
        self.assertEqual([self.asked("pair"), self.asked("types")], [False, True])
        os.utime(self.second.WANTED / "pair", (1, 1))
        self.assertTrue(self.asked("pair"))

    def test_a_replay_passes_the_line_once_in_ten_minutes(self):
        self.second.WANTED.mkdir()
        (self.second.WANTED / "pair").touch()
        self.assertEqual([self.asked("pair", "replay") for _ in range(2)], [True, False])
        os.utime(self.second.REPLAYED, (1, 1))
        self.assertTrue(self.asked("pair", "replay"))

    def test_a_refused_run_of_tests_keeps_no_place(self):
        self.second.JUDGES.touch()
        self.left = 0
        for _ in range(3):
            self.assertEqual(self.offers((TIP, "test", "4")), [])
        self.assertEqual(list((self.worker.ROOT / "promised-places").iterdir()), [])
        self.left = 25
        self.assertEqual(self.offers((TIP, "test", "4")), [0])

    def test_the_server_asks_for_its_line_and_tells_who_may_go(self):
        line, other = self.worker.line, mock.Mock()
        self.second.SETTINGS.write_text("{}")
        rows = [("a", dict(offer=[TIP, "pair", "1"])), ("b", dict(offer=None)), ("c", {}), ("d", dict(offer=[TIP, "test", "2"]))]
        line.waiting.mkdir(parents=True)
        (line.waiting / "d").touch()
        line.moved.mkdir(parents=True)
        (line.moved / "old").touch()
        os.utime(line.moved / "old", (1, 1))
        with mock.patch.object(line, "tickets", lambda: rows), mock.patch.object(self.second, "Other", return_value=other):
            other.ask.return_value = "[1]"
            self.second.ask()
            self.assertEqual(json.loads(other.ask.call_args[0][1]), [[TIP, "pair", "1"], [TIP, "test", "2"]])
            self.assertEqual([path.name for path in line.moved.iterdir()], ["d"])
            other.ask.side_effect = subprocess.TimeoutExpired("ssh", 20)
            self.second.ask()
            self.assertEqual(json.loads(other.ask.call_args[0][1]), [[TIP, "pair", "1"]])
        self.assertEqual([path.name for path in line.moved.iterdir()], ["d"])
        self.assertIn("TimeoutExpired", (self.worker.ROOT / "ask-failed").read_text())

    def test_memory_decides_too(self):
        self.left = 5 + 5
        self.assertEqual([self.room(), self.room()], [True, False])

    def test_no_work_for_a_missing_tip_other_fonts_or_a_waiting_command(self):
        self.assertFalse(self.room("b" * 40))
        waiting = dict(need=30, cores=1, since=1, rank=0)
        with mock.patch.object(self.worker.line, "tickets", lambda: [("1", waiting)]):
            self.assertFalse(self.room())
        with mock.patch.object(self.second, "looks", return_value="mine"):
            with self.assertRaises(SystemExit):
                self.second.fit("theirs")
            self.assertFalse(self.room())
            self.second.fit("mine")
        self.assertTrue(self.room())

    def test_a_tip_arrives_whole_and_stays_while_the_server_wants_it(self):
        tip, build = "c" * 40, self.second.build
        for folder in (build.LAYERS, build.KEYS, build.RUNS, build.DECLARATIONS):
            folder.mkdir(parents=True, exist_ok=True)
        (self.second.INCOMING / "tips" / tip).mkdir(parents=True)
        (self.second.INCOMING / "tips" / tip / "layers.json").write_text('["one"]')
        with self.assertRaises(FileNotFoundError):
            self.second.adopt(tip)
        self.assertFalse((self.worker.TIPS / tip).exists())
        (self.second.INCOMING / "layers/one/files").mkdir(parents=True)
        (self.second.INCOMING / "layers/one/lock").touch()
        (build.LAYERS / "one/files").mkdir(parents=True)  # Without its lock: an earlier copy that is not whole.
        self.second.adopt(tip)
        self.assertTrue((build.LAYERS / "one/lock").exists())
        removed = []
        with mock.patch.object(self.worker.subprocess, "run", lambda command, **_: removed.append(Path(command[-1]).name)):
            self.second.keep(tip, TIP)
            self.assertEqual([name for name in removed if TIP in name], [])
            self.second.keep(tip)
        self.assertIn(f".gone-{TIP}", removed)
        self.assertFalse((self.worker.TIPS / TIP).exists())

    def test_the_queues_package_and_its_names_stay_here(self):
        folder, other = self.worker.TIPS / TIP, mock.Mock()
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "layers.json").write_text("[]")
        self.second.send_tip(other, TIP, dict(tips=[], layers=[], hosts=[]))
        self.assertLessEqual({"--exclude=/timed", "--exclude=/symbols"}, set(other.copy.call_args[0]))

    def test_a_run_of_tests_needs_places_in_the_pool(self):
        pool = self.worker.ROOT / "test-pool"
        pool.mkdir(exist_ok=True)
        (pool / "1-left-by-a-killed-run.json").write_text('{"want": 9}')
        with (pool / "2-1.json").open("w") as ticket, (pool / f"{2 * 10**19}-2.json").open("w") as later:
            for file, want in ((ticket, 3), (later, 0)):
                fcntl.flock(file, fcntl.LOCK_EX)
                file.write(json.dumps({"want": want, "held": 0}))
                file.flush()
            self.assertEqual([bool(self.second.places(count)) for count in (4, 2)], [False, True])
            # The second ticket came after that promise, so the run that got it has begun.
            self.assertEqual([bool(self.second.places(count)) for count in (4, 3, 1)], [False, True, False])
        kept = self.worker.ROOT / "promised-places"
        for path in list(kept.iterdir()):
            path.rename(kept / f"1-{path.name.split('-')[1]}")
        self.assertTrue(self.second.places(self.second.POOL))

    def test_no_tests_before_the_records_came_or_long_after(self):
        said = io.StringIO()
        with contextlib.redirect_stdout(said), mock.patch.object(self.second, "offer", return_value=True) as offer:
            self.second.asked(TIP, "test", "1")
            self.second.records("[]")
            self.second.asked(TIP, "test", "1")
            os.utime(self.second.JUDGES, (1, 1))
            self.second.asked(TIP, "test", "1")
            self.second.asked(TIP, "types")
        self.assertEqual([call.args[1] for call in offer.call_args_list], ["test", "types"])
        self.assertEqual(said.getvalue().count("false"), 2)

    def test_a_large_run_asks_for_no_more_than_it_gets(self):
        said = io.StringIO()
        self.second.records("[]")
        with contextlib.redirect_stdout(said), mock.patch.object(self.second, "offer", return_value=True) as offer:
            self.second.asked(TIP, "test", "40")
            self.second.asked(TIP, "test", "3")
            self.second.asked(TIP, "types")
        self.assertEqual([call.args for call in offer.call_args_list], [(TIP, "test"), (TIP, "types")])
        self.assertEqual([json.loads(line)["room"] for line in said.getvalue().splitlines()], [True, False, True])

    def test_marks_of_records_come_and_go_and_start_nothing(self):
        mark = self.worker.TIPS / TIP / "record.json"
        self.second.records(json.dumps([[TIP, "record.json"]]))
        self.assertTrue(mark.exists())
        self.worker.schedule_record()  # On the server this would read the empty mark and fail.
        self.second.records("[]")
        self.assertFalse(mark.exists())

    def test_closing_keeps_only_what_the_next_record_needs(self):
        name = "test_" + "1" * 32
        self.worker.WORK.mkdir(parents=True, exist_ok=True)
        for run, files in (("1", ["results.json.gz", "racy.json"]), ("2", ["results.json.gz"])):
            folder = self.worker.ROOT / "test-reports" / name / run
            folder.mkdir(parents=True)
            for file in files:
                (folder / file).touch()
        self.second.close(name)
        self.assertEqual([path.name for path in (self.worker.ROOT / "test-reports" / name).rglob("*") if path.is_file()], ["racy.json"])

    def test_the_build_server_never_becomes_the_second_machine(self):
        self.second.SETTINGS.write_text("{}")
        with mock.patch.object(sys, "argv", ["second.py", "keep", TIP]), self.assertRaises(SystemExit) as stopped:
            self.second.main()
        self.assertIn("build server", stopped.exception.code)

    def test_a_rust_edit_is_the_servers(self):
        with contextlib.redirect_stdout(io.StringIO()), self.assertRaises(SystemExit) as stopped:
            self.worker.room(None)
        self.assertEqual(stopped.exception.code, self.worker.ELSEWHERE)

    def test_a_client_that_cannot_name_what_was_left_out_gets_nothing_to_store(self):
        class Place:
            folder = self.root / "reading"

            def run(self, _):
                (self.folder / "recapture/not-read").write_text("button\n")
                return 0

            def read(self):
                return {"tree": "tree"}
        Place.folder.mkdir(parents=True)
        for known, code in (({}, 2), ({"NSH_LOOP_PARTLY": "1"}, 0)):
            with mock.patch.object(self.worker, "wait_for_memory"), mock.patch.dict(os.environ, known), contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(self.worker.recapture(Place(), ["button"]), code)
            self.assertEqual((Place.folder / "recapture/complete").exists(), not code)


if __name__ == "__main__":
    unittest.main()
