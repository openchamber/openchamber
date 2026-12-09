#!/usr/bin/env python3
"""Regression checks for OpenCode Server API task execution + permission approval."""

from __future__ import annotations

import json
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import opencode_control_adapter as adapter_module
import server_permission as permission
from opencode_control_adapter import OpenCodeCliAdapter

SID = "ses_fe31558abffepcNezPdyNMT0cf"


def _permission_request(patterns: list[str] | None = None) -> dict:
    return {
        "id": "per_1",
        "sessionID": SID,
        "permission": "external_directory",
        "patterns": patterns if patterns is not None else ["D:\\Maduoduo-workspace\\ai-shrek\\runs\\*"],
        "metadata": {},
        "always": ["D:\\Maduoduo-workspace\\*"],
    }


class _ServerRunHarness:
    def __init__(self, test: unittest.TestCase) -> None:
        self.test = test
        self.state = {"busy": True, "completed": False, "replies": [], "permission_served": False, "aborts": 0}
        self.permission_request = _permission_request()
        self.deliver_calls: list[dict] = []

    def fake_http(self, method: str, url: str, body=None, query=None, timeout=None, opencode_server=False):
        if url.endswith("/global/health"):
            return {"ok": True, "status": 200, "data": {}}
        if "/prompt_async" in url:
            return {"ok": True, "status": 204, "data": None}
        if url.endswith("/permission") and method == "GET":
            if self.state["permission_served"]:
                return {"ok": True, "status": 200, "data": []}
            return {"ok": True, "status": 200, "data": [self.permission_request]}
        if "/reply" in url:
            self.state["replies"].append(body)
            self.state["busy"] = False
            self.state["completed"] = True
            self.state["permission_served"] = True
            return {"ok": True, "status": 200, "data": True}
        if url.endswith("/session/status"):
            entry = {"type": "busy" if self.state["busy"] else "idle"}
            return {"ok": True, "status": 200, "data": {SID: entry}}
        if "/abort" in url:
            self.state["aborts"] += 1
            return {"ok": True, "status": 200, "data": True}
        raise AssertionError(f"unexpected http: {method} {url}")

    def fake_export(self, session_id: str, sanitize: bool = False, force_refresh: bool = False) -> dict:
        messages = [{"info": {"role": "user"}, "parts": [{"type": "text", "text": "history"}]}]
        if self.state["completed"]:
            messages.append({"info": {"role": "user"}, "parts": [{"type": "text", "text": "task"}]})
            messages.append({"info": {"role": "assistant", "finish": "stop"}, "parts": [{"type": "text", "text": "done"}]})
        return {"ok": True, "data": {"messages": messages}}

    def run(self, deliverer) -> dict:
        adapter = OpenCodeCliAdapter(allow_send=True)
        adapter_module.set_request_scope("ou", "oc")
        permission.register_card_deliverer(deliverer)
        with patch.object(adapter_module, "_http_json", side_effect=self.fake_http), \
             patch.object(adapter_module, "_permission_poll_seconds", return_value=0.0), \
             patch.object(adapter, "export_session", side_effect=self.fake_export), \
             patch.object(permission, "state_path", return_value=Path(self.test.temp.name) / "sp.json"):
            result = adapter._server_run(SID, "task", None, "C:\\ws")
        permission.register_card_deliverer(None)
        return result


class ServerExecutionTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory(dir=Path.home())
        permission.register_card_deliverer(None)
        permission.register_resolution_notifier(None)

    def tearDown(self) -> None:
        self.temp.cleanup()
        permission.register_card_deliverer(None)
        permission.register_resolution_notifier(None)

    def _approving_deliverer(self, harness: _ServerRunHarness):
        def deliverer(approval: dict) -> dict:
            harness.deliver_calls.append(dict(approval))
            permission.allow_approval(approval["approval_id"], "ou", "oc", mode="once")
            return {"ok": True}
        return deliverer

    def test_approve_once_replies_and_completes(self) -> None:
        harness = _ServerRunHarness(self)
        result = harness.run(self._approving_deliverer(harness))
        self.assertTrue(result["ok"], result)
        self.assertEqual(result["execution_mode"], "server_api")
        self.assertEqual(result["run_report"]["status"], "completed")
        self.assertEqual(len(harness.state["replies"]), 1)
        self.assertEqual(harness.state["replies"][0], {"reply": "once"})
        self.assertEqual(len(result["permission_events"]), 1)
        self.assertTrue(result["permission_events"][0]["reply_ok"])
        self.assertEqual(len(harness.deliver_calls), 1)

    def test_reject_replies_with_reject(self) -> None:
        harness = _ServerRunHarness(self)

        def deliverer(approval: dict) -> dict:
            harness.deliver_calls.append(dict(approval))
            permission.reject_approval(approval["approval_id"], "ou", "oc")
            return {"ok": True}

        result = harness.run(deliverer)
        self.assertTrue(result["ok"], result)
        self.assertEqual(harness.state["replies"][0], {"reply": "reject"})
        self.assertEqual(result["permission_events"][0]["reply"], "reject")

    def test_sensitive_request_is_auto_rejected_without_card(self) -> None:
        harness = _ServerRunHarness(self)
        harness.permission_request = _permission_request(patterns=["C:\\Users\\zjywa\\.ssh\\id_rsa"])

        def deliverer(approval: dict) -> dict:
            harness.deliver_calls.append(dict(approval))
            return {"ok": True}

        result = harness.run(deliverer)
        self.assertTrue(result["ok"], result)
        self.assertEqual(harness.state["replies"][0], {"reply": "reject"})
        self.assertEqual(result["permission_events"][0]["reason"], "sensitive_path")
        self.assertEqual(len(harness.deliver_calls), 0)

    def test_prompt_failure_reports_not_started(self) -> None:
        harness = _ServerRunHarness(self)
        adapter = OpenCodeCliAdapter(allow_send=True)
        adapter_module.set_request_scope("ou", "oc")

        def failing_http(method, url, body=None, query=None, timeout=None, opencode_server=False):
            if "/prompt_async" in url:
                return {"ok": False, "status": 500, "error": "boom"}

        with patch.object(adapter_module, "_http_json", side_effect=failing_http), \
             patch.object(adapter_module, "_permission_poll_seconds", return_value=0.0), \
             patch.object(adapter, "export_session", side_effect=harness.fake_export):
            result = adapter._server_run(SID, "task", None, "C:\\ws")
        self.assertFalse(result["ok"])
        self.assertFalse(result["execution_started"])

    def test_cancel_run_aborts_server_execution(self) -> None:
        adapter = OpenCodeCliAdapter(allow_send=True)
        run = {"run_id": "r1", "session_id": SID, "pid": 0, "mode": "server_api", "status": "running", "started_at": int(time.time())}
        permission_patch = Mock()
        permission_patch.reject_session_approvals.return_value = []
        with patch.object(adapter_module, "_get_active_run", return_value=run), \
             patch.object(adapter_module, "_clear_active_run") as clear, \
             patch.object(adapter_module, "_write_cancel_marker") as marker, \
             patch.object(adapter_module, "_session_directory", return_value="C:\\ws"), \
             patch.object(adapter_module, "server_permission", permission_patch), \
             patch.object(adapter, "_session_busy_on_server", return_value=True), \
             patch.object(adapter, "_abort_server_session", return_value={"ok": True, "status": 200}) as abort:
            result = adapter.cancel_run(SID, "ou", "oc")
        abort.assert_called_once()
        marker.assert_called_once()
        self.assertTrue(result["ok"])
        self.assertEqual(result["method"], "server_abort")
        permission_patch.reject_session_approvals.assert_called_once_with(SID, "user_stop")

    def test_stalled_server_run_is_aborted_and_reported(self) -> None:
        adapter = OpenCodeCliAdapter(allow_send=True)
        adapter_module.set_request_scope("ou", "oc")

        future_ms = int(time.time() * 1000) + 10_000_000
        export_data = {"messages": [
            {"info": {"role": "user"}, "parts": [{"type": "text", "text": "task"}]},
            {"info": {"role": "assistant", "finish": "stop", "time": {"created": 100}}, "parts": [{"type": "text", "text": "PREVIOUS TASK OUTPUT"}]},
            {"info": {"role": "assistant", "finish": None, "time": {"created": future_ms}}, "parts": [
                {"type": "tool", "tool": "write", "state": {"status": "running", "time": {"start": future_ms - 1000}}},
            ]},
        ]}
        with patch.object(adapter_module, "_permission_poll_seconds", return_value=0.0), \
             patch.object(adapter_module, "_server_progress_interval_seconds", return_value=0), \
             patch.object(adapter_module, "_server_stall_timeout_seconds", return_value=0), \
             patch.object(adapter_module, "_http_json", return_value={"ok": True, "status": 204, "data": None}), \
             patch.object(adapter, "_server_session_progress", return_value=(100, 1, 5, 10, 100)), \
             patch.object(adapter, "_handle_pending_permissions", return_value=set()), \
             patch.object(adapter, "_session_busy_on_server", return_value=True), \
             patch.object(adapter, "export_session", return_value={"ok": True, "data": export_data}), \
             patch.object(adapter, "_abort_and_confirm", return_value={"ok": True, "abort": {"ok": True, "status": 200}, "confirmed_idle": True}) as abort:
            result = adapter._server_run(SID, "task", None, "C:\\ws")

        abort.assert_called_once()
        self.assertFalse(result["ok"])
        self.assertTrue(result["stalled"])
        self.assertEqual(result["run_report"]["status"], "stalled")
        self.assertNotIn("PREVIOUS TASK OUTPUT", result["run_report"]["final_text"])
        self.assertEqual(result["run_report"]["stalled_tool"]["tool"], "write")
        self.assertIn("write", result["run_report"]["final_text"])
        self.assertEqual(result["run_report"]["execution_log_preview"], result["run_report"]["final_text"])

    def test_run_progress_detects_message_growth_and_running_tool(self) -> None:
        first = {"info": {"role": "assistant", "time": {"created": 1000}, "tokens": {"input": 5, "output": 0}}, "parts": [{"type": "text", "text": "ab"}]}
        second = {"info": {"role": "assistant", "time": {"created": 1000}, "tokens": {"input": 5, "output": 7}}, "parts": [{"type": "text", "text": "abcdef"}]}
        self.assertGreater(adapter_module._message_progress(second), adapter_module._message_progress(first))
        tool_message = {"info": {"role": "assistant"}, "parts": [
            {"type": "tool", "tool": "write", "state": {"status": "running", "time": {"start": 1234}}},
        ]}
        found = adapter_module._stalled_tool_from_export({"messages": [tool_message]})
        self.assertEqual(found["tool"], "write")
        self.assertEqual(found["start_ms"], 1234)
        done = {"messages": [{"info": {"role": "assistant"}, "parts": [
            {"type": "tool", "tool": "read", "state": {"status": "completed", "time": {"start": 1, "end": 2}}},
        ]}]}
        self.assertIsNone(adapter_module._stalled_tool_from_export(done))

    def test_stalled_tool_detects_abort_interrupted_tools(self) -> None:
        aborted = {"messages": [{"info": {"role": "assistant"}, "parts": [
            {"type": "tool", "tool": "bash", "state": {"status": "error", "error": "Tool execution aborted", "metadata": {"interrupted": True}, "time": {"start": 1000, "end": 5000}}},
            {"type": "tool", "tool": "read", "state": {"status": "error", "error": "Tool execution aborted", "metadata": {"interrupted": True}, "time": {"start": 1000, "end": 5000}}},
        ]}]}
        found = adapter_module._stalled_tool_from_export(aborted)
        self.assertEqual(found["tools"], ["bash", "read"])
        self.assertEqual(found["parallel_count"], 2)
        self.assertEqual(found["duration_seconds"], 4.0)

        normally_failed = {"messages": [{"info": {"role": "assistant"}, "parts": [
            {"type": "tool", "tool": "bash", "state": {"status": "error", "error": "exit code 1", "time": {"start": 1, "end": 2}}},
        ]}]}
        self.assertIsNone(adapter_module._stalled_tool_from_export(normally_failed))

    def test_run_report_scopes_assistant_messages_to_current_run(self) -> None:
        data = {"messages": [
            {"info": {"role": "assistant", "finish": "stop", "time": {"created": 100}}, "parts": [{"type": "text", "text": "OLD TASK OUTPUT"}]},
            {"info": {"role": "assistant", "finish": None, "time": {"created": 500}}, "parts": [{"type": "text", "text": "CURRENT TASK PARTIAL"}]},
        ]}
        scoped = adapter_module._extract_run_report(data, since_ms=400)
        self.assertEqual(scoped["final_text"], "CURRENT TASK PARTIAL")
        unscoped = adapter_module._extract_run_report(data)
        self.assertEqual(unscoped["final_text"], "OLD TASK OUTPUT")

    def test_stall_timeout_default_is_sixty_minutes(self) -> None:
        with patch.dict(adapter_module.os.environ, {}, clear=False):
            adapter_module.os.environ.pop("DD_BRIDGE_SERVER_STALL_TIMEOUT_SECONDS", None)
            self.assertEqual(adapter_module._server_stall_timeout_seconds(), 3600)


if __name__ == "__main__":
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(ServerExecutionTests)
    outcome = unittest.TextTestRunner(verbosity=2).run(suite)
    print(json.dumps({"ok": outcome.wasSuccessful(), "tests_run": outcome.testsRun}, ensure_ascii=False))
    raise SystemExit(0 if outcome.wasSuccessful() else 1)
