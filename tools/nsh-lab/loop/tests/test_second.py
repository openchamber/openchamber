"""python3 -B tools/nsh-lab/loop/tests/test_second.py"""

import contextlib
from importlib.machinery import SourceFileLoader
import io
import json
import os
from pathlib import Path
import subprocess
import sys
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
        for patch in (mock.patch.object(loop, "SECOND", [str(self.way)]), mock.patch.object(loop, "base_of", return_value=TIP),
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


class Machine(unittest.TestCase):
    """What the second machine takes and keeps."""

    def setUp(self):
        test_ownkit.OwnKit.setUp(self)
        self.worker = test_ownkit.worker(self.root / "kit")
        with mock.patch.dict(sys.modules, worker=self.worker):
            self.second = SourceFileLoader("second_machine", str(LOOP / "second.py")).load_module()
        self.left = 25
        for patch in (mock.patch.object(self.worker, "memory_left", lambda: self.left), mock.patch.object(self.worker, "spare", lambda: 5), mock.patch.object(self.worker.line, "busy", lambda: 0),
                      mock.patch.object(self.second.os, "cpu_count", lambda: 8)):
            patch.start()
            self.addCleanup(patch.stop)
        (self.worker.TIPS / TIP).mkdir(parents=True)
        (self.worker.TIPS / TIP / "tip.json").write_text("{}")
        self.second.build.SLOTS.mkdir(parents=True, exist_ok=True)
        self.worker.MIRRORED.write_text("[]")

    def room(self, tip=TIP, kind="pair"):
        said = io.StringIO()
        with contextlib.redirect_stdout(said):
            self.second.offer(tip, kind)
        return json.loads(said.getvalue())["room"]

    def test_offers_count_until_the_command_reserves(self):
        self.assertEqual([self.room() for _ in range(5)], [True] * 4 + [False])
        for path in self.second.PROMISES.iterdir():
            os.utime(path, (1, 1))
        self.assertTrue(self.room())

    def test_memory_decides_too(self):
        self.left = 5 + 3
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

    def test_the_build_server_never_becomes_the_second_machine(self):
        self.second.SETTINGS.write_text("{}")
        with mock.patch.object(sys, "argv", ["second.py", "keep", TIP]), self.assertRaises(SystemExit) as stopped:
            self.second.main()
        self.assertIn("build server", stopped.exception.code)

    def test_a_rust_edit_is_the_servers(self):
        with contextlib.redirect_stdout(io.StringIO()), self.assertRaises(SystemExit) as stopped:
            self.worker.room(None)
        self.assertEqual(stopped.exception.code, self.worker.ELSEWHERE)


if __name__ == "__main__":
    unittest.main()
