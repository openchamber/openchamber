#!/usr/bin/env python3
"""Regression checks for OpenCode Server API permission approval state."""

from __future__ import annotations

import json
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import server_permission as permission


def _request(session_id: str = "ses_x", permission_id: str = "per_1", patterns: list[str] | None = None) -> dict:
    return {
        "id": permission_id,
        "sessionID": session_id,
        "permission": "external_directory",
        "patterns": patterns if patterns is not None else ["D:\\Maduoduo-workspace\\ai-shrek\\*"],
        "metadata": {},
        "always": ["D:\\Maduoduo-workspace\\*"],
    }


class ServerPermissionTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory(dir=Path.home())
        self.state = Path(self.temp.name) / "server_permissions.json"
        self.patches = [
            patch.object(permission, "state_path", return_value=self.state),
        ]
        for item in self.patches:
            item.start()
        permission.register_card_deliverer(None)
        permission.register_resolution_notifier(None)

    def tearDown(self) -> None:
        for item in reversed(self.patches):
            item.stop()
        self.temp.cleanup()
        permission.register_card_deliverer(None)
        permission.register_resolution_notifier(None)

    def test_create_is_idempotent_and_deterministic(self) -> None:
        record, created = permission.create_or_get_approval(_request(), "ou", "oc")
        self.assertTrue(created)
        self.assertEqual(record["status"], "waiting")
        self.assertEqual(record["approval_id"], permission.approval_id_for("per_1"))
        again, created_again = permission.create_or_get_approval(_request(), "ou", "oc")
        self.assertFalse(created_again)
        self.assertEqual(again["approval_id"], record["approval_id"])

    def test_allow_reject_scope_and_single_decision(self) -> None:
        record, _ = permission.create_or_get_approval(_request(), "ou", "oc")
        approval_id = record["approval_id"]
        self.assertFalse(permission.allow_approval(approval_id, "ou_other", "oc")["ok"])
        self.assertTrue(permission.allow_approval(approval_id, "ou", "oc", mode="once")["ok"])
        self.assertFalse(permission.reject_approval(approval_id, "ou", "oc")["ok"])
        self.assertEqual(permission.claim_reply(approval_id), "once")
        self.assertIsNone(permission.claim_reply(approval_id))

    def test_always_mode_records_response(self) -> None:
        record, _ = permission.create_or_get_approval(_request(), "ou", "oc")
        approval_id = record["approval_id"]
        self.assertTrue(permission.allow_approval(approval_id, "ou", "oc", mode="always")["ok"])
        self.assertEqual(permission.claim_reply(approval_id), "always")

    def test_always_approval_can_be_reused_by_the_same_session(self) -> None:
        record, _ = permission.create_or_get_approval(_request(), "ou", "oc")
        self.assertTrue(permission.allow_approval(record["approval_id"], "ou", "oc", mode="always")["ok"])
        self.assertTrue(permission.has_always_approval_for_session(
            "ses_x", "external_directory", ["D:\\Maduoduo-workspace\\ai-shrek\\case-2\\result.json"],
        ))
        self.assertFalse(permission.has_always_approval_for_session("ses_other", "external_directory", _request()["patterns"]))

    def test_sensitive_and_cross_scope_always_approvals_are_not_reused(self) -> None:
        record, _ = permission.create_or_get_approval(_request(), "ou", "oc")
        self.assertTrue(permission.allow_approval(record["approval_id"], "ou", "oc", mode="always")["ok"])
        self.assertFalse(permission.has_always_approval_for_session(
            "ses_x", "external_directory", ["D:\\Maduoduo-workspace\\.ssh\\id_rsa"], "ou", "oc",
        ))
        self.assertFalse(permission.has_always_approval_for_session(
            "ses_x", "external_directory", _request()["patterns"], "ou_other", "oc",
        ))

    def test_always_pattern_uses_opencode_prefix_semantics(self) -> None:
        # OpenCode returns a directory prefix ending in `*`.
        self.assertTrue(permission._path_pattern_matches(
            r"D:\Maduoduo-workspace\ai-shrek\case-2\result.json",
            r"D:\Maduoduo-workspace\*",
        ))
        self.assertFalse(permission._path_pattern_matches(
            r"D:\Maduoduo-workspace-other\result.json",
            r"D:\Maduoduo-workspace\*",
        ))
        # A non-trailing wildcard still cannot cross a separator.
        self.assertFalse(permission._path_pattern_matches(
            r"D:\ws\a\b\result.json",
            r"D:\ws\*\result.json",
        ))

    def test_sensitive_pattern_wins_over_an_inherited_always(self) -> None:
        record, _ = permission.create_or_get_approval(_request(), "ou", "oc")
        self.assertTrue(permission.allow_approval(record["approval_id"], "ou", "oc", mode="always")["ok"])
        self.assertFalse(permission.has_always_approval_for_session(
            "ses_x", "external_directory", [r"D:\Maduoduo-workspace\.ssh\id_rsa"], "ou", "oc",
        ))

    def test_expired_waiting_resolves_to_reject(self) -> None:
        record, _ = permission.create_or_get_approval(_request(), "ou", "oc")
        approval_id = record["approval_id"]

        def expire(current: dict) -> None:
            for item in current.get("approvals", {}).values():
                item["expires_at"] = int(time.time()) - 1

        from state_store import update_json

        update_json(permission.state_path(), permission._empty_state, expire)
        self.assertEqual(permission.claim_reply(approval_id), "reject")
        self.assertIsNone(permission.claim_reply(approval_id))

    def test_sensitive_pattern_detected(self) -> None:
        record, _ = permission.create_or_get_approval(_request(patterns=["C:\\Users\\zjywa\\.ssh\\id_rsa"]), "ou", "oc")
        sensitive, reason = permission.is_sensitive_approval(record)
        self.assertTrue(sensitive)
        self.assertIn("sensitive", reason)
        safe, _ = permission.create_or_get_approval(_request(permission_id="per_2", patterns=["D:\\Maduoduo-workspace\\x.txt"]), "ou", "oc")
        self.assertFalse(permission.is_sensitive_approval(safe)[0])

    def test_waiting_approvals_scope_filter(self) -> None:
        permission.create_or_get_approval(_request(permission_id="per_a"), "ou", "oc")
        permission.create_or_get_approval(_request(permission_id="per_b"), "ou_other", "oc")
        self.assertEqual(len(permission.waiting_approvals("ou", "oc")), 1)

    def test_announce_requires_deliverer(self) -> None:
        record, _ = permission.create_or_get_approval(_request(), "ou", "oc")
        delivery = permission.announce_approval(record)
        self.assertFalse(delivery["ok"])

    def test_reject_session_approvals(self) -> None:
        permission.create_or_get_approval(_request(permission_id="per_a"), "ou", "oc")
        rejected = permission.reject_session_approvals("ses_x", "user_stop")
        self.assertEqual(len(rejected), 1)
        self.assertFalse(permission.waiting_approvals("ou", "oc"))


if __name__ == "__main__":
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(ServerPermissionTests)
    outcome = unittest.TextTestRunner(verbosity=2).run(suite)
    print(json.dumps({"ok": outcome.wasSuccessful(), "tests_run": outcome.testsRun}, ensure_ascii=False))
    raise SystemExit(0 if outcome.wasSuccessful() else 1)
