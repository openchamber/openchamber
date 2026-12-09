#!/usr/bin/env python3
"""No-network regression tests for the UTF-8 Feishu report sender."""

from __future__ import annotations

import io
import json
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import feishu_report_sender as sender


def _config(chat_ids=("oc_allowed",), open_ids=("ou_allowed",)) -> dict:
    return {
        "feishu": {
            "allowed_chat_ids": list(chat_ids),
            "allowed_open_ids": list(open_ids),
        }
    }


def _run(argv: list[str], config: dict, send_result: dict | None = None):
    buffer = io.StringIO()
    with patch.object(sender, "load_config", return_value=config), patch.object(
        sender, "send_text", return_value=send_result or {"ok": True, "http_status": 200, "feishu_code": 0, "body": {"data": {"message_id": "om_test"}}}
    ) as send_text:
        with redirect_stdout(buffer):
            code = sender.main(argv)
    return code, json.loads(buffer.getvalue()), send_text


class ReportSenderTests(unittest.TestCase):
    def test_resolve_target_uses_single_allowlisted_id(self) -> None:
        self.assertEqual(sender._resolve_target("chat_id", None, ["oc_only"]), ("oc_only", None))

    def test_resolve_target_requires_explicit_id_when_ambiguous(self) -> None:
        target, error = sender._resolve_target("chat_id", None, ["oc_a", "oc_b"])
        self.assertIsNone(target)
        self.assertEqual(error, "target_required_when_allowed_chat_id_count_is_2")

    def test_resolve_target_rejects_id_outside_allowlist(self) -> None:
        target, error = sender._resolve_target("chat_id", "oc_other", ["oc_allowed"])
        self.assertIsNone(target)
        self.assertEqual(error, "target_not_in_allowlist")

    def test_read_report_preserves_chinese_utf8(self) -> None:
        with TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "report.txt"
            path.write_text("AI-Shrek 收尾报告：中文完整\n", encoding="utf-8")
            text, error = sender._read_report(path, "utf-8")
        self.assertIsNone(error)
        self.assertEqual(text, "AI-Shrek 收尾报告：中文完整\n")

    def test_read_report_fails_closed_on_invalid_utf8(self) -> None:
        with TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "report.txt"
            path.write_bytes("中文".encode("gbk"))
            text, error = sender._read_report(path, "utf-8")
        self.assertIsNone(text)
        self.assertTrue(error.startswith("report_not_valid_utf-8"))

    def test_read_report_fails_closed_on_replacement_characters(self) -> None:
        with TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "report.txt"
            path.write_text("AI-Shrek \ufffd report", encoding="utf-8")
            text, error = sender._read_report(path, "utf-8")
        self.assertIsNone(text)
        self.assertEqual(error, "report_contains_replacement_characters")

    def test_read_report_rejects_missing_and_empty(self) -> None:
        with TemporaryDirectory() as temp_dir:
            missing, error = sender._read_report(Path(temp_dir) / "nope.txt", "utf-8")
            self.assertIsNone(missing)
            self.assertEqual(error, "report_file_not_found")
            empty_path = Path(temp_dir) / "empty.txt"
            empty_path.write_text(" \n", encoding="utf-8")
            empty, error = sender._read_report(empty_path, "utf-8")
        self.assertIsNone(empty)
        self.assertEqual(error, "report_is_empty")

    def test_dry_run_validates_without_sending(self) -> None:
        with TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "report.txt"
            path.write_text("中文报告\n", encoding="utf-8")
            code, result, send_text = _run(["--file", str(path), "--dry-run"], _config())
        self.assertEqual(code, 0)
        self.assertTrue(result["ok"])
        self.assertTrue(result["dry_run"])
        self.assertTrue(result["target_verified"])
        send_text.assert_not_called()

    def test_send_forwards_exact_chinese_text(self) -> None:
        body = "AI-Shrek 本轮收尾报告\n\n状态：blocked\n"
        with TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "report.txt"
            path.write_text(body, encoding="utf-8")
            code, result, send_text = _run(["--file", str(path)], _config())
        self.assertEqual(code, 0)
        self.assertTrue(result["sent"])
        self.assertEqual(result["message_id"], "om_test")
        self.assertEqual(result["target"], "oc_allowed")
        send_text.assert_called_once_with("chat_id", "oc_allowed", body)

    def test_unauthorized_target_fails_closed(self) -> None:
        with TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "report.txt"
            path.write_text("中文报告\n", encoding="utf-8")
            code, result, send_text = _run(["--file", str(path), "--target", "oc_other"], _config())
        self.assertEqual(code, 2)
        self.assertFalse(result["ok"])
        self.assertEqual(result["error"], "target_not_in_allowlist")
        send_text.assert_not_called()

    def test_bad_file_fails_closed_without_sending(self) -> None:
        with TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "report.txt"
            path.write_bytes("中文".encode("gbk"))
            code, result, send_text = _run(["--file", str(path)], _config())
        self.assertEqual(code, 2)
        self.assertFalse(result["ok"])
        self.assertTrue(result["error"].startswith("report_not_valid_utf-8"))
        send_text.assert_not_called()

    def test_send_failure_reports_http_and_feishu_code(self) -> None:
        failure = {"ok": False, "http_status": 200, "feishu_code": 230001, "error": "message rejected"}
        with TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "report.txt"
            path.write_text("中文报告\n", encoding="utf-8")
            code, result, _ = _run(["--file", str(path)], _config(), send_result=failure)
        self.assertEqual(code, 1)
        self.assertFalse(result["sent"])
        self.assertEqual(result["feishu_code"], 230001)


if __name__ == "__main__":
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(ReportSenderTests)
    outcome = unittest.TextTestRunner(verbosity=2).run(suite)
    print(json.dumps({"ok": outcome.wasSuccessful(), "tests_run": outcome.testsRun}, indent=2))
    raise SystemExit(0 if outcome.wasSuccessful() else 1)
