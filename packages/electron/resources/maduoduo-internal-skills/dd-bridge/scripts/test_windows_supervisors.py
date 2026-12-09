#!/usr/bin/env python3
"""Deterministic tests for truthful Windows supervisor lifecycle behavior."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import dd_controller_supervisor as supervisor


class FakeProcess:
    def __init__(self, pid: int, polls: list[int | None]) -> None:
        self.pid = pid
        self.polls = polls
        self.terminated = False

    def poll(self) -> int | None:
        return self.polls.pop(0) if len(self.polls) > 1 else self.polls[0]

    def terminate(self) -> None:
        self.terminated = True


class WindowsSupervisorTests(unittest.TestCase):
    def test_process_identity_checks_executable_and_command_markers(self) -> None:
        valid = {"ExecutablePath": r"C:\Python312\python.exe", "CommandLine": r'python.exe C:\skill\dd_controller_supervisor.py --state-root C:\state'}
        with patch.object(supervisor, "_process_info", return_value=valid):
            self.assertTrue(supervisor._process_is(12, r"C:\Python312\python.exe", ("dd_controller_supervisor.py", "--state-root", r"C:\state")))
            self.assertFalse(supervisor._process_is(12, r"C:\Python312\python.exe", ("feishu_long_connection_client.py",)))
            self.assertFalse(supervisor._process_is(12, r"C:\Other\python.exe", ("dd_controller_supervisor.py",)))

    def test_stale_pid_file_is_removed(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "service.pid"
            path.write_text("123", encoding="ascii")
            with patch.object(supervisor, "_process_is", return_value=False):
                self.assertIsNone(supervisor._read_live_pid(path, "python.exe", ("service.py",)))
            self.assertFalse(path.exists())

    def test_restart_uses_bounded_exponential_backoff_and_separate_pids(self) -> None:
        children = [FakeProcess(101, [1]), FakeProcess(102, [1]), FakeProcess(103, [1]), FakeProcess(104, [1])]
        sleeps: list[float] = []
        with tempfile.TemporaryDirectory() as temp, patch.object(supervisor.signal, "signal", return_value=Mock()):
            state = Path(temp)
            result = supervisor.supervise(
                ["child"], {}, state, popen=Mock(side_effect=children),
                monotonic=Mock(side_effect=[0, 0, 0, 0, 0, 0, 0, 0]), sleep=sleeps.append,
                max_backoff=2, launch_limit=4,
            )
            self.assertEqual(result, 0)
            self.assertEqual(sleeps, [1.0, 2.0, 2])
            self.assertFalse((state / "dd-controller.pid").exists())
            self.assertFalse((state / "dd-controller-supervisor.pid").exists())

    def test_backoff_resets_after_stable_run(self) -> None:
        children = [FakeProcess(201, [1]), FakeProcess(202, [1]), FakeProcess(203, [1])]
        sleeps: list[float] = []
        with tempfile.TemporaryDirectory() as temp, patch.object(supervisor.signal, "signal", return_value=Mock()):
            supervisor.supervise(
                ["child"], {}, Path(temp), popen=Mock(side_effect=children),
                monotonic=Mock(side_effect=[0, 1, 2, 102, 103, 104]), sleep=sleeps.append,
                stable_seconds=60, launch_limit=3,
            )
        self.assertEqual(sleeps, [1.0, 1.0])

    def test_supervise_passes_working_directory_to_child(self) -> None:
        child = FakeProcess(401, [0])
        popen = Mock(return_value=child)
        with tempfile.TemporaryDirectory() as temp, patch.object(supervisor.signal, "signal", return_value=Mock()):
            supervisor.supervise(
                ["child"], {}, Path(temp), popen=popen, sleep=lambda _seconds: None,
                launch_limit=1, cwd=r"C:\neutral",
            )
        self.assertEqual(popen.call_args.kwargs["cwd"], r"C:\neutral")

    def test_graceful_signal_terminates_child_tree(self) -> None:
        handlers: dict[int, object] = {}
        child = FakeProcess(301, [None])

        def install(sig: int, handler: object) -> object:
            handlers[sig] = handler
            return Mock()

        def trigger(_seconds: float) -> None:
            handlers[supervisor.signal.SIGTERM](supervisor.signal.SIGTERM, None)  # type: ignore[operator]

        with tempfile.TemporaryDirectory() as temp, patch.object(supervisor.signal, "signal", side_effect=install), patch.object(supervisor, "_terminate_tree") as terminate:
            supervisor.supervise(["child"], {}, Path(temp), popen=Mock(return_value=child), sleep=trigger)
        terminate.assert_called_with(child)


if __name__ == "__main__":
    unittest.main()
