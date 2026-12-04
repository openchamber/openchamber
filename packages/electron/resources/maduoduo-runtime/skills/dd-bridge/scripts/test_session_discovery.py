#!/usr/bin/env python3
"""Deterministic regression checks for session discovery."""

from __future__ import annotations

import unittest
import sys
import tempfile
import json
import subprocess
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import opencode_control_adapter as adapter_module
from opencode_control_adapter import OpenChamberDesktopAdapter, OpenCodeCliAdapter, UnavailableOpenCodeAdapter, _active_descendants, _extract_session_metadata, _merge_discovered_sessions, _normalize_server_session, get_adapter
import dd_command_router as router
from report_summary import report_sections
from dd_command_router import _preferred_sessions
from feishu_cards import compact_card, sessions_card
from feishu_long_connection_client import _success_status_values, card_for_result


class FakeCli:
    def __init__(self, server_sessions=None, cli_sessions=None, available=True):
        self.server_sessions = server_sessions or []
        self.cli_sessions = cli_sessions or []
        self.is_available = available
        self.calls = []

    def available(self):
        return self.is_available

    def enrich_sessions(self, sessions, limit=8, force_refresh=False):
        self.calls.append("enrich")
        return [dict(item, control_adapter="cli") for item in sessions]

    def list_server_sessions(self):
        self.calls.append("server")
        return self.server_sessions

    def list_cli_sessions(self):
        self.calls.append("cli")
        return self.cli_sessions


class FakeDesktop:
    directory = "C:\\workspace"

    def __init__(self, sessions=None, available=True):
        self.sessions = sessions or []
        self.is_available = available
        self.list_called = False

    def available(self):
        return self.is_available

    def list_sessions(self):
        self.list_called = True
        return self.sessions


class SessionDiscoveryTests(unittest.TestCase):
    def test_report_sections_keep_next_steps_from_final_text(self) -> None:
        sections = report_sections(
            "任务整体完成。\n\n## 完成情况\n- 已完成 A\n\n## 验证\n- 通过 B\n\n## 下一步工作建议（按依赖顺序）\n1. 先做 C",
            "无",
        )

        self.assertEqual(sections["conclusion"], "任务整体完成。")
        self.assertIn("已完成 A", sections["completed"])
        self.assertIn("通过 B", sections["verification"])
        self.assertIn("先做 C", sections["next"])

    def test_next_step_request_is_detected_as_a_focused_intent(self) -> None:
        self.assertTrue(router._is_next_step_request("给出下一步工作建议"))
        self.assertTrue(router._is_next_step_request("重复一下，下一步建议。"))
        self.assertFalse(router._is_next_step_request("继续执行下一步工作"))

    def test_next_step_report_does_not_render_historical_sections(self) -> None:
        reply = router.format_reply({
            "ok": True,
            "next_steps_only": True,
            "run_report": {
                "status": "completed",
                "finish": "stop",
                "final_text": "历史总结\n\n## 完成情况\n- 历史完成项\n\n## 下一步工作建议\n1. 只做这个动作",
                "context": {},
            },
        })

        self.assertIn("下一步：", reply)
        self.assertIn("只做这个动作", reply)
        self.assertNotIn("历史完成项", reply)

    def test_execution_report_is_sectioned_instead_of_hard_cut(self) -> None:
        reply = router.format_reply({
            "ok": True,
            "run_report": {
                "status": "completed",
                "finish": "stop",
                "final_text": "任务已经完成。\n\n## 下一步\n1. 继续处理关键问题",
                "context": {},
            },
        })

        self.assertIn("结论：", reply)
        self.assertIn("下一步：", reply)
        self.assertIn("继续处理关键问题", reply)

    def test_tail_action_parses_default_recent_and_full_modes(self) -> None:
        self.assertEqual(router._parse_tail_action("tail"), ("final", 20, None))
        self.assertEqual(router._parse_tail_action("tail 3"), ("recent", 3, None))
        self.assertEqual(router._parse_tail_action("tail full"), ("full", 10, None))
        self.assertEqual(router._parse_tail_action("tail 50")[2], "tail 数量必须是 1-10")

    def test_tail_reply_prefers_last_assistant_and_preserves_long_text_edges(self) -> None:
        text = "A" * 2500 + "\nFINAL-RESULT\n" + "B" * 2500
        reply = router.format_reply({
            "ok": True,
            "session_id": "ses_tail",
            "session": {"name": "Tail test", "status": "idle"},
            "tail_mode": "final",
            "messages": [
                {"role": "user", "text": "old task"},
                {"role": "assistant", "text": "old result"},
                {"role": "assistant", "text": text},
            ],
        })

        self.assertIn("中间内容省略", reply)
        self.assertIn("A" * 100, reply)
        self.assertIn("B" * 100, reply)
        self.assertNotIn("old result", reply)
        self.assertIn("tail 3", reply)

    def test_tail_reply_honors_requested_message_count(self) -> None:
        reply = router.format_reply({
            "ok": True,
            "tail_mode": "recent",
            "tail_requested_lines": 3,
            "messages": [{"role": "assistant", "text": str(index)} for index in range(5)],
        })

        self.assertNotIn("assistant：\n0", reply)
        self.assertIn("assistant：\n2", reply)
        self.assertIn("assistant：\n4", reply)

    def test_ok_go_approves_and_continues_instead_of_forwarding_literal_text(self) -> None:
        session = {"session_id": "ses_target", "control_adapter": "cli"}
        adapter = Mock()
        with patch.object(router, "_long_connection_status", return_value={"runtime_config": {}}), patch.object(router, "_adapter_for_session", return_value=adapter), patch.object(router, "_send_to_session", return_value={"ok": True}) as send:
            result = router._run_action(session, "ok, go", "ou_test", "oc_test")

        self.assertTrue(result["ok"])
        send.assert_called_once_with(
            adapter,
            "ses_target",
            "I approve the proposed plan. Continue with the next execution step now.",
            "ou_test",
            "oc_test",
        )

    def test_cli_run_keeps_windows_metacharacters_in_one_argv_item(self) -> None:
        adapter = OpenCodeCliAdapter()
        task = 'literal & | > < ^ % ! ( ) " text'
        completed = subprocess.CompletedProcess([], 0, "ok", "")
        with patch.object(adapter_module.shutil, "which", return_value=r"C:\OpenCode\opencode.exe"), patch.object(adapter_module.platform, "system", return_value="Windows"), patch.object(adapter_module.subprocess, "run", return_value=completed) as run:
            result = adapter._run(["run", "--session", "ses_safe", task])

        self.assertEqual(result.returncode, 0)
        argv = run.call_args.args[0]
        self.assertIsInstance(argv, list)
        self.assertEqual(argv[-1], task)
        self.assertIs(run.call_args.kwargs["shell"], False)

    def test_cli_rejects_windows_shell_shim(self) -> None:
        adapter = OpenCodeCliAdapter()
        with patch.object(adapter_module.shutil, "which", return_value=r"C:\OpenCode\opencode.cmd"), patch.object(adapter_module.platform, "system", return_value="Windows"):
            with self.assertRaisesRegex(RuntimeError, "unsafe shell shim"):
                adapter._command(["models"])

    def test_desktop_run_report_uses_final_text(self) -> None:
        adapter = OpenChamberDesktopAdapter()
        session = {"session_id": "ses_desktop", "workspace": "C:\\workspace", "model": "provider/model"}
        response = {"ok": True, "data": {"messages": [{"info": {"role": "assistant"}, "parts": [{"type": "text", "text": "desktop final"}]}]}}
        with patch.object(adapter, "get_session", return_value=session), patch.object(adapter_module, "_http_json", return_value=response):
            result = adapter.send_input("ses_desktop", "task")

        self.assertEqual(result["run_report"]["final_text"], "desktop final")
        self.assertNotIn("final_conclusion", result["run_report"])

    def test_unknown_adapter_configuration_fails_explicitly(self) -> None:
        with patch.object(adapter_module, "env", side_effect=lambda name, default=None: "mystery" if name == "OPENCODE_CONTROL_ADAPTER" else default):
            adapter = get_adapter()

        self.assertIsInstance(adapter, UnavailableOpenCodeAdapter)
        self.assertFalse(adapter.send_input("ses_one", "task")["ok"])
        self.assertIn("unknown OPENCODE_CONTROL_ADAPTER", adapter.error)

    def test_runtime_unknown_adapter_does_not_fall_back_to_mock(self) -> None:
        adapter = router._adapter_for_runtime({"adapter": "mystery"})

        self.assertIsInstance(adapter, UnavailableOpenCodeAdapter)
        self.assertEqual(adapter.name, "unavailable")

    def test_mock_discovery_fallback_does_not_require_cli_methods(self) -> None:
        class DiscoveryOnly:
            name = "mock"

            def available(self):
                return True

        sessions, info = _preferred_sessions(DiscoveryOnly(), FakeDesktop(available=False))

        self.assertEqual(sessions, [])
        self.assertEqual(info["active_source"], "cli")
        self.assertEqual(info["control_adapter"], "mock")

    def test_server_discovery_source_is_not_cli_control_source(self) -> None:
        session = _normalize_server_session({"id": "ses_server", "title": "Server"})

        self.assertEqual(session["session_source"], "server_api")
        self.assertEqual(session["control_adapter"], "cli")

    def test_empty_sessions_render_as_an_intentional_list(self) -> None:
        result = {"ok": True, "sessions": [], "session_sources": {"active_source": "desktop", "shown": 0, "total": 0}}

        reply = router.format_reply(result)
        card = card_for_result(result)

        self.assertIn("当前没有可显示的 Session", reply)
        self.assertNotIn('"sessions"', reply)
        self.assertIsNotNone(card)
        self.assertIn("未发现码多多 session", json.dumps(card, ensure_ascii=False))

    def test_compact_no_op_says_no_compression_is_needed(self) -> None:
        result = {"ok": True, "action": "compact_session", "session_id": "ses_empty", "no_op": True, "note": "Session is already empty."}

        reply = router.format_reply(result)
        serialized = json.dumps(compact_card(result), ensure_ascii=False)

        self.assertIn("无需压缩", reply)
        self.assertNotIn("unknown/unknown", reply)
        self.assertIn("无需压缩", serialized)
        self.assertNotIn("unknown/unknown", serialized)

    def test_lifecycle_forms_use_runtime_adapter_for_desktop_session(self) -> None:
        class CapableAdapter:
            name = "cli"

            def create_empty_session(self, title=None, template_session=None):
                return {"ok": True, "action": "new_empty_session", "new_session_id": "ses_new", "new_session": {"session_id": "ses_new"}}

            def send_input(self, session_id, text, model=None):
                return {"ok": True, "session_id": session_id, "sent": text}

            def compact_session(self, session_id):
                return {"ok": True, "action": "compact_session", "session_id": session_id, "no_op": True}

            def rollover_session(self, session_id, title=None):
                return {"ok": True, "action": "rollover_session", "old_session_id": session_id, "new_session_id": "ses_rollover"}

        runtime = CapableAdapter()
        desktop_session = {"session_id": "ses_desktop", "display_index": 1, "name": "Desktop", "control_adapter": "desktop"}
        status = {"runtime_config": {"adapter": "cli", "cli_headless_send_enabled": True}}
        with tempfile.TemporaryDirectory() as temp_dir, patch.object(router, "_state_path", return_value=Path(temp_dir) / "defaults.json"), patch.object(router, "_list_state_path", return_value=Path(temp_dir) / "snapshots.json"), patch.object(router, "_long_connection_status", return_value=status), patch.object(router, "_adapter_for_runtime", return_value=runtime), patch.object(router, "_session_by_id", return_value=(desktop_session, runtime)), patch.object(router, "_target_by_index", return_value=(desktop_session, None)), patch.object(router, "_default_session", return_value=(desktop_session, None)):
            stable = router.route("/dd session ses_desktop rollover", "ou", "oc")
            indexed = router.route("/dd 1 compact", "ou", "oc")
            default = router.route("compact", "ou", "oc")
            new = router.route("/dd 1 new", "ou", "oc")

        self.assertEqual(stable["new_session_id"], "ses_rollover")
        self.assertTrue(indexed["no_op"])
        self.assertTrue(default["no_op"])
        self.assertEqual(new["new_session_id"], "ses_new")

    def test_list_snapshot_keeps_index_stable_when_activity_order_changes(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            state_path = Path(temp_dir) / "snapshots.json"
            shown = [
                {"display_index": 1, "session_id": "ses_creo", "name": "Creo audit", "control_adapter": "cli"},
                {"display_index": 2, "session_id": "ses_dd", "name": "DD maintenance", "control_adapter": "cli"},
            ]
            with patch.object(router, "_list_state_path", return_value=state_path):
                router._write_list_snapshot(shown, "ou_test", "oc_test")
                target = router._snapshot_target(1, "ou_test", "oc_test")

            self.assertEqual(target["session_id"], "ses_creo")

    def test_list_snapshots_are_isolated_by_feishu_scope(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            state_path = Path(temp_dir) / "snapshots.json"
            with patch.object(router, "_list_state_path", return_value=state_path):
                router._write_list_snapshot([{"display_index": 1, "session_id": "ses_a"}], "ou_a", "oc_a")
                router._write_list_snapshot([{"display_index": 1, "session_id": "ses_b"}], "ou_b", "oc_b")
                target_a = router._snapshot_target(1, "ou_a", "oc_a")
                target_b = router._snapshot_target(1, "ou_b", "oc_b")

            self.assertEqual(target_a["session_id"], "ses_a")
            self.assertEqual(target_b["session_id"], "ses_b")

    def test_desktop_is_the_only_discovery_source_when_available(self) -> None:
        desktop = FakeDesktop([{"session_id": "ses_desktop", "updated_at_ms": 3}])
        cli = FakeCli(server_sessions=[{"session_id": "ses_server", "updated_at_ms": 2}], cli_sessions=[{"session_id": "ses_cli", "updated_at_ms": 1}])

        sessions, info = _preferred_sessions(cli, desktop)

        self.assertEqual([item["session_id"] for item in sessions], ["ses_desktop"])
        self.assertEqual(info["active_source"], "desktop")
        self.assertFalse(info["fallback_used"])
        self.assertEqual(cli.calls, [])

    def test_full_discovery_enriches_only_requested_candidates(self) -> None:
        desktop = FakeDesktop([{"session_id": "ses_desktop", "updated_at_ms": 3}])
        cli = FakeCli()

        _preferred_sessions(cli, desktop, enrich_limit=1)

        self.assertEqual(cli.calls, ["enrich"])

    def test_server_api_takes_over_when_desktop_is_unavailable(self) -> None:
        desktop = FakeDesktop(available=False)
        cli = FakeCli(server_sessions=[{"session_id": "ses_server", "updated_at_ms": 2}], cli_sessions=[{"session_id": "ses_cli", "updated_at_ms": 1}])

        sessions, info = _preferred_sessions(cli, desktop)

        self.assertEqual([item["session_id"] for item in sessions], ["ses_server"])
        self.assertEqual(info["active_source"], "server_api")
        self.assertEqual(cli.calls, ["server"])

    def test_server_api_takes_over_when_desktop_returns_no_sessions(self) -> None:
        desktop = FakeDesktop([])
        cli = FakeCli(server_sessions=[{"session_id": "ses_server", "updated_at_ms": 2}])

        sessions, info = _preferred_sessions(cli, desktop)

        self.assertEqual([item["session_id"] for item in sessions], ["ses_server"])
        self.assertEqual(info["active_source"], "server_api")
        self.assertTrue(info["fallback_used"])
        self.assertEqual(cli.calls, ["server"])

    def test_cli_takes_over_only_when_desktop_and_server_are_unavailable(self) -> None:
        desktop = FakeDesktop(available=False)
        cli = FakeCli(cli_sessions=[{"session_id": "ses_cli", "updated_at_ms": 1}])

        sessions, info = _preferred_sessions(cli, desktop)

        self.assertEqual([item["session_id"] for item in sessions], ["ses_cli"])
        self.assertEqual(info["active_source"], "cli")
        self.assertEqual(cli.calls, ["server", "cli"])

    def test_context_states_distinguish_empty_calculating_available_and_unavailable(self) -> None:
        with patch.object(adapter_module, "env", side_effect=lambda name, default="": "256000" if name == "OPENCODE_CONTEXT_WINDOW" else ""):
            empty = _extract_session_metadata({"messages": []})
            calculating = _extract_session_metadata({"messages": [{"info": {"role": "assistant", "tokens": {"total": 0}}, "parts": []}]})
            available = _extract_session_metadata({"messages": [{"info": {"role": "assistant", "finish": "stop", "tokens": {"total": 128000}}, "parts": []}]})
            unavailable = _extract_session_metadata({"messages": [{"info": {"role": "user"}, "parts": [{"type": "text", "text": "hello"}]}]})

        self.assertEqual((empty["context_state"], empty["context_used_tokens"]), ("empty", 0))
        self.assertEqual((calculating["context_state"], calculating["context_used_tokens"]), ("calculating", None))
        self.assertEqual((available["context_state"], available["context_usage_percent"]), ("available", 50.0))
        self.assertEqual(unavailable["context_state"], "unavailable")

    def test_active_child_promotes_top_level_parent(self) -> None:
        raw = [
            {"id": "parent"},
            {"id": "child", "parentID": "parent"},
            {"id": "grandchild", "parentID": "child"},
        ]

        result = _active_descendants(raw, {"grandchild": {"type": "busy"}})

        self.assertEqual(result["parent"], ["grandchild"])

    def test_success_status_clears_previous_report_fields(self) -> None:
        values = _success_status_values({"text": "/dd ls"}, {"ok": True}, 2)

        self.assertIsNone(values["last_success_session_id"])
        self.assertIsNone(values["last_success_finish"])
        self.assertIsNone(values["last_success_context"])

    def test_success_status_records_target_for_query_and_task(self) -> None:
        query = _success_status_values({"text": "tail"}, {"ok": True, "target_session_id": "ses_query"}, 2)
        task = _success_status_values({"text": "go"}, {"ok": True, "target_session_id": "ses_task", "run_report": {"status": "completed", "finish": "stop", "context": {"used_tokens": 10}}}, 3)

        self.assertEqual(query["last_command_session_id"], "ses_query")
        self.assertIsNone(query["last_task_session_id"])
        self.assertEqual(task["last_task_session_id"], "ses_task")

    def test_card_buttons_use_stable_session_ids_and_context_labels(self) -> None:
        sessions = [
            {"display_index": 1, "session_id": "ses_stable", "name": "Busy", "mode": "build", "status": "executing", "last_activity": "12:00", "context_state": "calculating"},
        ]
        with patch("feishu_cards.card_actions_enabled", return_value=True):
            card = sessions_card(sessions, sources={"active_source": "desktop", "shown": 1, "total": 1})
        serialized = json.dumps(card, ensure_ascii=False)

        self.assertIn("context：`计算中`", serialized)
        self.assertIn("/dd session ses_stable tail", serialized)

    def test_export_cache_reuses_success_and_force_refresh_bypasses_it(self) -> None:
        class RecordingAdapter(OpenCodeCliAdapter):
            def __init__(self):
                super().__init__()
                self.calls = 0

            def _run(self, args, timeout=None):
                self.calls += 1
                return subprocess.CompletedProcess(args, 0, json.dumps({"messages": []}), "")

        adapter_module._invalidate_session_caches()
        adapter = RecordingAdapter()
        adapter.export_session("ses_cache")
        adapter.export_session("ses_cache")
        adapter.export_session("ses_cache", force_refresh=True)

        self.assertEqual(adapter.calls, 2)

    def test_cache_invalidation_removes_target_export(self) -> None:
        class RecordingAdapter(OpenCodeCliAdapter):
            def __init__(self):
                super().__init__()
                self.calls = 0

            def _run(self, args, timeout=None):
                self.calls += 1
                return subprocess.CompletedProcess(args, 0, json.dumps({"messages": []}), "")

        adapter_module._invalidate_session_caches()
        adapter = RecordingAdapter()
        adapter.export_session("ses_invalidate")
        adapter_module._invalidate_session_caches("ses_invalidate")
        adapter.export_session("ses_invalidate")

        self.assertEqual(adapter.calls, 2)

    def test_rollover_seed_waits_for_next_instruction(self) -> None:
        class RecordingAdapter(OpenCodeCliAdapter):
            def __init__(self):
                super().__init__()
                self.sent = []

            def get_session(self, session_id):
                return {"session_id": session_id, "name": "Source"}

            def send_input(self, session_id, text, model=None):
                self.sent.append((session_id, text))
                if session_id == "ses_source":
                    return {"ok": True, "run_report": {"final_text": "## 用户目标\n继续任务"}}
                return {"ok": True}

            def create_empty_session(self, title=None, template_session=None):
                return {"ok": True, "method": "server_api", "new_session_id": "ses_new", "title": title, "new_session": {"session_id": "ses_new"}}

        adapter = RecordingAdapter()
        result = adapter.rollover_session("ses_source")

        self.assertTrue(result["ok"], result)
        seed = adapter.sent[1][1]
        self.assertIn("不要执行摘要中的下一步", seed)
        self.assertIn("不要修改文件", seed)
        self.assertIn("不要调用任何工具", seed)
        self.assertIn("等待下一条指令", seed)

    def test_server_session_wins_sorting_and_sources_are_merged(self) -> None:
        server = _normalize_server_session({
            "id": "ses_current",
            "title": "Current session",
            "directory": "C:\\workspace",
            "time": {"updated": 2000},
        })
        cli = [{
            "session_id": "ses_old",
            "name": "Old session",
            "updated_at_ms": 1000,
            "discovery_sources": ["cli"],
        }, {
            "session_id": "ses_current",
            "name": "Current session",
            "updated_at_ms": 0,
            "discovery_sources": ["cli"],
        }]

        result = _merge_discovered_sessions([server], cli)

        self.assertEqual([item["session_id"] for item in result], ["ses_current", "ses_old"])
        self.assertEqual(result[0]["display_index"], 1)
        self.assertEqual(result[0]["discovery_sources"], ["server_api", "cli"])

    def test_duplicate_server_results_are_collapsed(self) -> None:
        item = _normalize_server_session({"id": "ses_one", "title": "One", "time": {"updated": 1234}})

        result = _merge_discovered_sessions([item, dict(item)])

        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["discovery_sources"], ["server_api"])

    def test_project_worktrees_dedupes_and_excludes_global(self) -> None:
        projects = [
            {"id": "global", "worktree": "/"},
            {"id": "p1", "worktree": "D:\\HK\\shrek"},
            {"id": "p2", "worktree": "d:\\hk\\shrek"},
            {"id": "p3", "worktree": ""},
            {"id": "p4"},
        ]

        result = adapter_module._project_worktrees(projects)

        self.assertEqual(result, ["D:\\HK\\shrek"])

    def test_global_server_sessions_includes_dynamic_worktree_sessions(self) -> None:
        queried_directories = []

        def fake_http(method, url, body=None, query=None, timeout=None, opencode_server=False):
            if url.endswith("/project"):
                return {"ok": True, "status": 200, "data": [
                    {"id": "global", "worktree": "/"},
                    {"id": "p1", "worktree": "D:\\HK\\shrek"},
                    {"id": "p2", "worktree": "d:\\hk\\shrek"},
                ]}
            if url.endswith("/session"):
                directory = (query or {}).get("directory")
                if directory:
                    queried_directories.append(directory)
                    return {"ok": True, "status": 200, "data": [
                        {"id": "ses_worktree", "title": "Worktree", "directory": directory, "time": {"updated": 3000}},
                    ]}
                return {"ok": True, "status": 200, "data": [
                    {"id": "ses_global", "title": "Global", "directory": "C:\\Users\\Administrator", "time": {"updated": 2000}},
                ]}
            raise AssertionError(f"unexpected http: {method} {url}")

        with patch.object(adapter_module, "_http_json", side_effect=fake_http):
            result = adapter_module._list_global_server_sessions()

        ids = {item["session_id"] for item in result}
        self.assertIn("ses_worktree", ids)
        self.assertIn("ses_global", ids)
        self.assertEqual(queried_directories, ["D:\\HK\\shrek"])


if __name__ == "__main__":
    unittest.main()
