import fcntl
import json
import os
import subprocess
import time
import unittest
from unittest.mock import patch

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


if __name__ == "__main__":
    unittest.main()
