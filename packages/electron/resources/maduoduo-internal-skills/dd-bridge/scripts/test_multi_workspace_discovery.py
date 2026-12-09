#!/usr/bin/env python3
"""Regression checks for fast multi-workspace session discovery."""

from __future__ import annotations

import time
import unittest
from unittest.mock import patch

import dd_command_router as router


class FakeRuntime:
    name = "cli"

    def __init__(self) -> None:
        self.export_calls = 0
        self.cli_calls = 0

    def available(self) -> bool:
        return True

    def list_server_sessions_for_directory(self, directory: str):
        if directory == r"C:\Users\zjywa":
            return [
                {"session_id": "ses_aurora", "name": "加载欧若拉", "workspace": directory, "updated_at_ms": 20, "control_adapter": "cli"},
                {"session_id": "ses_shrek", "name": "加载Shrek测试用例与cases目录", "workspace": directory, "updated_at_ms": 10, "control_adapter": "cli"},
            ]
        return [{"session_id": "ses_cad", "name": "CAD技能对比、任务进度与修复规范", "workspace": directory, "updated_at_ms": 30, "control_adapter": "cli"}]

    def list_cli_sessions(self):
        self.cli_calls += 1
        return [{"session_id": "ses_unscoped", "name": "Unscoped CLI", "workspace": "unknown", "updated_at_ms": 0}]

    def enrich_sessions(self, sessions, limit=8, force_refresh=False):
        self.export_calls += 1
        return sessions


class FakeDesktop:
    def __init__(self, directory=None, **_kwargs) -> None:
        self.directory = directory

    def available(self) -> bool:
        return True

    def list_sessions(self):
        if self.directory == r"C:\Users\zjywa":
            return [{"session_id": "ses_aurora", "name": "加载欧若拉", "workspace": self.directory, "updated_at_ms": 21, "control_adapter": "desktop"}]
        return [{"session_id": "ses_cad", "name": "CAD技能对比、任务进度与修复规范", "workspace": self.directory, "updated_at_ms": 31, "control_adapter": "desktop"}]


class FakeGlobalRuntime:
    name = "cli"

    def __init__(self, global_sessions=None, status_bundle=None) -> None:
        self.global_sessions = global_sessions or []
        self.status_bundle_map = status_bundle or {}
        self.cli_sessions = []
        self.server_directory_calls = 0
        self.cli_calls = 0

    def available(self) -> bool:
        return True

    def list_server_sessions_global(self, limit=0):
        return [dict(item) for item in self.global_sessions]

    def list_server_sessions_for_directory(self, directory):
        self.server_directory_calls += 1
        return []

    def list_cli_sessions(self):
        self.cli_calls += 1
        return [dict(item) for item in self.cli_sessions]

    def server_status_bundle(self, directory):
        return self.status_bundle_map.get(directory, ({}, {}))

    def enrich_sessions(self, sessions, limit=8, force_refresh=False):
        return sessions


class EmptyDesktop:
    def __init__(self, directory=None, **_kwargs) -> None:
        self.directory = directory

    def available(self) -> bool:
        return False

    def list_sessions(self):
        return []


class GlobalServerDiscoveryTests(unittest.TestCase):
    def test_global_discovery_covers_directories_outside_fixed_list(self) -> None:
        runtime = FakeGlobalRuntime(global_sessions=[
            {"session_id": "ses_round6", "name": "9", "workspace": r"C:\Users\zjywa\Shrek 第6轮优化", "updated_at_ms": 40, "status": "unknown", "discovery_sources": ["server_api"]},
            {"session_id": "ses_round5", "name": "批量运行Creo", "workspace": r"C:\Users\zjywa\Shrek 第5轮优化", "updated_at_ms": 30, "status": "unknown", "discovery_sources": ["server_api"]},
        ])
        fixed = [r"C:\Users\zjywa", r"C:\Users\zjywa\Shrek 第5轮优化"]
        with patch.object(router, "_adapter_for_runtime", return_value=runtime), patch.object(router, "session_discovery_directories", return_value=fixed), patch.object(router, "OpenChamberDesktopAdapter", EmptyDesktop):
            sessions, info = router._combined_sessions({"adapter": "cli"})

        self.assertEqual([item["session_id"] for item in sessions], ["ses_round6", "ses_round5"])
        self.assertTrue(info["server_global_ok"])
        self.assertEqual(runtime.server_directory_calls, 0)
        self.assertEqual(runtime.cli_calls, 0)

    def test_desktop_remains_enhancement_source_for_known_directories(self) -> None:
        runtime = FakeGlobalRuntime(global_sessions=[
            {"session_id": "ses_seen", "name": "Global", "workspace": r"C:\Users\zjywa", "updated_at_ms": 20, "status": "unknown", "discovery_sources": ["server_api"]},
        ])

        class LocalDesktop:
            def __init__(self, directory=None, **_kwargs) -> None:
                self.directory = directory

            def available(self):
                return True

            def list_sessions(self):
                return [{"session_id": "ses_seen", "name": "Global", "workspace": self.directory, "updated_at_ms": 20, "status": "idle", "control_adapter": "desktop"}]

        with patch.object(router, "_adapter_for_runtime", return_value=runtime), patch.object(router, "session_discovery_directories", return_value=[r"C:\Users\zjywa"]), patch.object(router, "OpenChamberDesktopAdapter", LocalDesktop):
            sessions, info = router._combined_sessions({"adapter": "cli"})

        self.assertEqual(info["duplicate_count"], 1)
        self.assertEqual(sessions[0]["discovery_sources"], ["desktop", "server_api"])
        self.assertEqual(sessions[0]["control_adapter"], "desktop")

    def test_unknown_status_is_enriched_by_per_directory_bundle(self) -> None:
        workspace = r"C:\Users\zjywa\Shrek 第6轮优化"
        runtime = FakeGlobalRuntime(
            global_sessions=[
                {"session_id": "ses_running", "name": "运行中", "workspace": workspace, "updated_at_ms": 50, "status": "unknown", "discovery_sources": ["server_api"]},
            ],
            status_bundle={workspace: ({"ses_running": {"type": "busy"}}, {})},
        )
        with patch.object(router, "_adapter_for_runtime", return_value=runtime), patch.object(router, "session_discovery_directories", return_value=[]), patch.object(router, "OpenChamberDesktopAdapter", EmptyDesktop):
            sessions, _info = router._combined_sessions({"adapter": "cli"})

        self.assertEqual(sessions[0]["status"], "executing")
        self.assertEqual(sessions[0]["status_source"], "server_api")

    def test_unknown_status_falls_back_to_recent_activity_label(self) -> None:
        recent_ms = int(time.time() * 1000) - 1000
        runtime = FakeGlobalRuntime(global_sessions=[
            {"session_id": "ses_fresh", "name": "fresh", "workspace": r"C:\Users\zjywa", "updated_at_ms": recent_ms, "status": "unknown", "discovery_sources": ["server_api"]},
        ])
        with patch.object(router, "_adapter_for_runtime", return_value=runtime), patch.object(router, "session_discovery_directories", return_value=[]), patch.object(router, "OpenChamberDesktopAdapter", EmptyDesktop):
            sessions, _info = router._combined_sessions({"adapter": "cli"})

        self.assertEqual(sessions[0]["status"], "recent")
        self.assertEqual(sessions[0]["status_source"], "activity_time")

    def test_cli_fallback_recovers_workspace_from_database(self) -> None:
        runtime = FakeGlobalRuntime()
        runtime.cli_sessions = [{"session_id": "ses_cli", "name": "cli only", "workspace": "unknown", "updated_at_ms": 5, "discovery_sources": ["cli"]}]
        with patch.object(router, "_adapter_for_runtime", return_value=runtime), patch.object(router, "session_discovery_directories", return_value=[]), patch.object(router, "OpenChamberDesktopAdapter", EmptyDesktop), patch.object(router, "_session_directory", return_value=r"D:\projects\new") as db_lookup:
            sessions, info = router._combined_sessions({"adapter": "cli"})

        self.assertEqual(sessions[0]["workspace"], r"D:\projects\new")
        self.assertEqual(info["source_counts"]["cli"], 1)
        db_lookup.assert_called_once_with("ses_cli")

    def test_cli_is_not_used_when_global_source_returns_sessions(self) -> None:
        runtime = FakeGlobalRuntime(global_sessions=[
            {"session_id": "ses_global", "name": "Global", "workspace": r"C:\Users\zjywa", "updated_at_ms": 10, "discovery_sources": ["server_api"]},
        ])
        runtime.cli_sessions = [{"session_id": "ses_cli", "name": "cli", "updated_at_ms": 99, "discovery_sources": ["cli"]}]
        with patch.object(router, "_adapter_for_runtime", return_value=runtime), patch.object(router, "session_discovery_directories", return_value=[]), patch.object(router, "OpenChamberDesktopAdapter", EmptyDesktop):
            sessions, info = router._combined_sessions({"adapter": "cli"})

        self.assertEqual([item["session_id"] for item in sessions], ["ses_global"])
        self.assertEqual(info["source_counts"]["cli"], 0)


class MultiWorkspaceDiscoveryTests(unittest.TestCase):
    def test_combines_directories_deduplicates_and_sorts_without_export(self) -> None:
        runtime = FakeRuntime()
        directories = [r"C:\Users\zjywa", r"C:\Users\zjywa\Shrek 第5轮优化"]
        with patch.object(router, "_adapter_for_runtime", return_value=runtime), patch.object(router, "session_discovery_directories", return_value=directories), patch.object(router, "OpenChamberDesktopAdapter", FakeDesktop):
            sessions, info = router._combined_sessions({"adapter": "cli"})

        self.assertEqual([item["session_id"] for item in sessions], ["ses_cad", "ses_aurora", "ses_shrek"])
        self.assertEqual(sessions[0]["workspace"], directories[1])
        self.assertEqual(sessions[0]["discovery_sources"], ["desktop", "server_api"])
        self.assertEqual(info["total"], 3)
        self.assertEqual(info["shown"], 3)
        self.assertEqual(info["duplicate_count"], 2)
        self.assertEqual(runtime.cli_calls, 0)
        self.assertEqual(runtime.export_calls, 0)

    def test_cli_is_only_used_when_api_sources_are_empty(self) -> None:
        runtime = FakeRuntime()
        runtime.list_server_sessions_for_directory = lambda _directory: []

        class EmptyDesktop(FakeDesktop):
            def list_sessions(self):
                return []

        with patch.object(router, "_adapter_for_runtime", return_value=runtime), patch.object(router, "session_discovery_directories", return_value=[r"C:\workspace"]), patch.object(router, "OpenChamberDesktopAdapter", EmptyDesktop):
            sessions, info = router._combined_sessions({"adapter": "cli"})

        self.assertEqual([item["session_id"] for item in sessions], ["ses_unscoped"])
        self.assertEqual(info["source_counts"]["cli"], 1)

    def test_only_recent_ten_are_shown_after_global_sort(self) -> None:
        runtime = FakeRuntime()
        runtime.list_server_sessions_for_directory = lambda directory: [
            {"session_id": f"ses_{index}", "name": str(index), "workspace": directory, "updated_at_ms": index}
            for index in range(15)
        ]

        class EmptyDesktop(FakeDesktop):
            def list_sessions(self):
                return []

        with patch.object(router, "_adapter_for_runtime", return_value=runtime), patch.object(router, "session_discovery_directories", return_value=[r"C:\workspace"]), patch.object(router, "OpenChamberDesktopAdapter", EmptyDesktop):
            sessions, info = router._combined_sessions({"adapter": "cli"})

        self.assertEqual(len(sessions), 10)
        self.assertEqual(info["total"], 15)
        self.assertEqual([item["updated_at_ms"] for item in sessions], list(range(14, 4, -1)))


if __name__ == "__main__":
    unittest.main()
