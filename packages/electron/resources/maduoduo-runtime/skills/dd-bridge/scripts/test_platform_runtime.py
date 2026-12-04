#!/usr/bin/env python3
"""Deterministic platform path and lifecycle symmetry checks."""

from __future__ import annotations

import unittest
from pathlib import Path
from unittest.mock import patch

import platform_runtime
import dd_command_router


SCRIPT_DIR = Path(__file__).resolve().parent


class PlatformRuntimeTests(unittest.TestCase):
    def test_status_scripts_resolve_for_each_supported_platform(self) -> None:
        expected = {
            "Windows": ("windows/status-dd-controller.ps1", "windows/status-opencode-server.ps1"),
            "Darwin": ("macos/status-dd-controller.sh", "macos/status-opencode-server.sh"),
            "Linux": ("linux/status-dd-controller.sh", "linux/status-opencode-server.sh"),
        }
        for system, names in expected.items():
            with self.subTest(system=system), patch.object(platform_runtime, "system_name", return_value=system):
                self.assertEqual(platform_runtime.status_script_names(), names)
                for name in names:
                    self.assertTrue((SCRIPT_DIR / name).is_file(), name)

    def test_each_platform_has_symmetric_service_lifecycle_scripts(self) -> None:
        platform_specs = {
            "windows": ("install-{service}-scheduled-task.ps1", "start-{service}.ps1", "stop-{service}.ps1", "status-{service}.ps1", "uninstall-{service}-scheduled-task.ps1"),
            "macos": ("install-{service}-launchagent.sh", "start-{service}.sh", "stop-{service}.sh", "status-{service}.sh", "uninstall-{service}-launchagent.sh"),
            "linux": ("install-{service}-systemd.sh", "start-{service}.sh", "stop-{service}.sh", "status-{service}.sh", "uninstall-{service}-systemd.sh"),
        }
        for platform_name, patterns in platform_specs.items():
            for service in ("dd-controller", "opencode-server"):
                for pattern in patterns:
                    relative = f"{platform_name}/{pattern.format(service=service)}"
                    with self.subTest(path=relative):
                        self.assertTrue((SCRIPT_DIR / relative).is_file(), relative)

    def test_windows_server_uninstaller_preserves_runtime_files(self) -> None:
        path = SCRIPT_DIR / "windows" / "uninstall-opencode-server-scheduled-task.ps1"
        content = path.read_text(encoding="utf-8")
        self.assertIn("Unregister-ScheduledTask", content)
        self.assertNotIn("Remove-Item", content)
        self.assertIn("logs, state, and config were preserved", content)

    def test_windows_async_restart_uses_full_stop_path(self) -> None:
        path = SCRIPT_DIR / "windows" / "restart-dd-controller-async.ps1"
        content = path.read_text(encoding="utf-8")
        self.assertIn('stop-dd-controller.ps1', content)
        self.assertIn('& $StopScript', content)
        self.assertNotIn('Stop-Process -Id ([int]$PidValue) -Force', content)
        self.assertIn('did not remove all controller processes', content)

    def test_router_can_list_sessions_without_persisting_snapshot(self) -> None:
        with patch.object(dd_command_router, "list_sessions", return_value={"ok": True}) as list_sessions:
            result = dd_command_router.route("/dd ls", persist_session_list=False)

        self.assertTrue(result["ok"])
        list_sessions.assert_called_once_with("", "", full=False, persist=False)


if __name__ == "__main__":
    unittest.main()
