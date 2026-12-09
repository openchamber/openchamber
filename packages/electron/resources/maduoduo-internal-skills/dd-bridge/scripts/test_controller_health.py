#!/usr/bin/env python3
"""Deterministic controller heartbeat and truthful-health checks."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import bridge_health
import dd_command_router as router
import dd_onboarding
import feishu_long_connection_client as controller
import platform_runtime


class ControllerHealthTests(unittest.TestCase):
    def test_process_matches_excludes_supervisor_command_lines(self) -> None:
        processes = [
            {"ProcessId": 1, "CommandLine": "python feishu_long_connection_client.py"},
            {"ProcessId": 2, "CommandLine": "python dd_controller_supervisor.py --script feishu_long_connection_client.py"},
        ]
        completed = Mock(stdout=json.dumps(processes))
        with patch.object(platform_runtime, "is_windows", return_value=True), patch.object(platform_runtime.subprocess, "run", return_value=completed):
            matches = platform_runtime.process_matches("feishu_long_connection_client.py", exclude=("dd_controller_supervisor.py",))
        self.assertEqual([item["ProcessId"] for item in matches], [1])

    def _write_status(self, root: Path, heartbeat_at: int = 990) -> None:
        state = root / "long-connection"
        state.mkdir(parents=True)
        (state / "dd-controller.pid").write_text("123", encoding="ascii")
        (state / "status.json").write_text(json.dumps({
            "connected": True,
            "heartbeat_at": heartbeat_at,
            "updated_at": heartbeat_at,
            "controller_pid": 123,
            "runtime_config": {"adapter": "cli"},
        }), encoding="utf-8")

    def _read_status(self, root: Path, command_line: str) -> dict:
        config = {"bridge": {"state_dir": str(root)}}
        process = {"ProcessId": 123, "CommandLine": command_line}
        with patch.object(router, "load_config", return_value=config), patch.object(router.time, "time", return_value=1000), patch("platform_runtime.process_by_pid", return_value=process):
            return router._long_connection_status()

    def test_connected_requires_fresh_heartbeat_and_matching_process(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            self._write_status(root)
            status = self._read_status(root, "python feishu_long_connection_client.py")
        self.assertTrue(status["connected"])
        self.assertEqual(status["heartbeat_age_seconds"], 10)
        self.assertTrue(status["process_identity_ok"])

    def test_heartbeat_executor_updates_timestamp_and_process_identity(self) -> None:
        stop = Mock()
        stop.is_set.side_effect = [False, True]
        with patch.object(controller, "update_status") as update_status, patch.object(controller.time, "time", return_value=1000), patch.object(controller.os, "getpid", return_value=123):
            controller.heartbeat_executor(stop)
        update_status.assert_called_once_with(heartbeat_at=1000, controller_pid=123)
        stop.wait.assert_called_once_with(15)

    def test_stale_heartbeat_is_not_connected(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            self._write_status(root, heartbeat_at=900)
            status = self._read_status(root, "python feishu_long_connection_client.py")
        self.assertTrue(status["reported_connected"])
        self.assertFalse(status["connected"])
        self.assertFalse(status["heartbeat_fresh"])

    def test_wrong_process_identity_is_not_connected(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            self._write_status(root)
            status = self._read_status(root, "python unrelated.py")
        self.assertFalse(status["connected"])
        self.assertFalse(status["process_identity_ok"])

    def test_bridge_health_uses_active_desktop_adapter_not_cli(self) -> None:
        desktop = Mock()
        desktop.name = "desktop"
        desktop.available.return_value = True
        desktop.server_health.return_value = {"available": True}
        desktop.list_models.return_value = []
        healthy = {"connected": True, "heartbeat_age_seconds": 2, "heartbeat_fresh": True, "process_identity_ok": True, "age_seconds": 2}
        config = {"bridge": {"state_dir": "ignored"}, "feishu": {"app_id": "x", "app_secret": "x", "allowed_open_ids": ["x"], "allowed_chat_ids": ["x"]}}
        with patch.object(bridge_health, "load_config", return_value=config), patch.object(bridge_health, "_state_root", return_value=Path("ignored")), patch.object(bridge_health, "_read_json", return_value={"runtime_config": {"adapter": "desktop"}}), patch.object(bridge_health, "_long_connection_status", return_value=healthy), patch.object(bridge_health, "_adapter_for_runtime", return_value=desktop), patch.object(bridge_health, "_combined_sessions", return_value=([], {"total": 0})), patch.object(bridge_health, "detect_state", return_value={"state": "connected"}), patch.object(bridge_health.OpenCodeCliAdapter, "available", return_value=False), patch.object(bridge_health, "process_matches", return_value=[]), patch.object(bridge_health, "service_status", return_value={}):
            result = bridge_health.probe()
        self.assertTrue(result["ok"])
        self.assertEqual(result["opencode"]["adapter"], "desktop")
        self.assertFalse(result["opencode"]["cli_available"])

    def test_bridge_health_rejects_mock_and_unavailable_adapters(self) -> None:
        config = {"bridge": {"state_dir": "ignored"}, "feishu": {"app_id": "x", "app_secret": "x", "allowed_open_ids": ["x"], "allowed_chat_ids": ["x"]}}
        healthy = {"connected": True, "heartbeat_age_seconds": 2, "heartbeat_fresh": True, "process_identity_ok": True, "age_seconds": 2}
        for name in ("mock", "unavailable"):
            adapter = Mock()
            adapter.name = name
            adapter.available.return_value = True
            adapter.server_health.return_value = {"available": True}
            adapter.list_models.return_value = []
            with self.subTest(adapter=name), patch.object(bridge_health, "load_config", return_value=config), patch.object(bridge_health, "_state_root", return_value=Path("ignored")), patch.object(bridge_health, "_read_json", return_value={"runtime_config": {"adapter": name}}), patch.object(bridge_health, "_long_connection_status", return_value=healthy), patch.object(bridge_health, "_adapter_for_runtime", return_value=adapter), patch.object(bridge_health, "_combined_sessions", return_value=([], {"total": 0})), patch.object(bridge_health, "detect_state", return_value={"state": "connected"}), patch.object(bridge_health.OpenCodeCliAdapter, "available", return_value=True), patch.object(bridge_health, "process_matches", return_value=[]), patch.object(bridge_health, "service_status", return_value={}):
                result = bridge_health.probe()
            self.assertFalse(result["ok"])
            self.assertFalse(result["opencode"]["adapter_available"])

    def test_onboarding_rejects_stale_reported_connection(self) -> None:
        adapter = Mock()
        adapter.name = "cli"
        adapter.available.return_value = True
        adapter.server_health.return_value = {"available": True}
        status = {"connected": False, "reported_connected": True, "heartbeat_fresh": False, "process_identity_ok": True, "runtime_config": {"adapter": "cli"}}
        config = {"bridge": {"state_dir": "ignored"}}
        with patch.object(dd_onboarding, "load_config", return_value=config), patch.object(dd_onboarding, "_long_connection_status", return_value=status), patch.object(dd_onboarding, "_adapter_for_runtime", return_value=adapter), patch.object(dd_onboarding, "process_matches", return_value=[]), patch.object(dd_onboarding, "service_status", return_value={}):
            result = dd_onboarding.check_services()
        self.assertFalse(result["ok"])
        self.assertFalse(result["controller_runtime"]["connected"])


if __name__ == "__main__":
    unittest.main()
