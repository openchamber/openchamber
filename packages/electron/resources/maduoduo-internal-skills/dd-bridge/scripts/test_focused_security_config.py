#!/usr/bin/env python3
"""Focused regressions for strict session creation and configuration safety."""

from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bridge_config
import dd_feishu_env
import dd_feishu_state
import feishu_cards
import opencode_control_adapter as adapter_module
from opencode_control_adapter import OpenCodeCliAdapter


class _Response:
    status = 200

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, traceback):
        return False

    def read(self):
        return b"{}"


class FocusedSecurityConfigTests(unittest.TestCase):
    @staticmethod
    def _process_env(name, default=""):
        value = os.environ.get(name)
        if value is not None:
            return value, "process_env"
        return default, "default" if default else "missing"

    def test_new_session_fails_closed_without_cli_fallback(self) -> None:
        adapter = OpenCodeCliAdapter()
        failure = {"ok": False, "method": "server_api", "error": "unavailable"}
        with patch.object(adapter, "_create_empty_session_via_server", return_value=failure), patch.object(adapter, "_run") as cli_run:
            result = adapter.create_empty_session("strict")

        self.assertFalse(result["ok"])
        self.assertEqual(result["server_attempt"], failure)
        self.assertNotIn("cli_attempt", result)
        cli_run.assert_not_called()
        self.assertFalse(hasattr(adapter, "_create_empty_session_via_cli"))

    def test_non_loopback_server_is_rejected_before_http_and_password(self) -> None:
        values = {"DD_BRIDGE_ALLOW_REMOTE_OPENCODE_SERVER": "false", "OPENCODE_SERVER_PASSWORD": "must-not-leave"}
        with patch.dict(os.environ, values, clear=False), patch.object(adapter_module.urllib.request, "build_opener") as build_opener:
            result = adapter_module._http_json("GET", "http://example.com/global/health", opencode_server=True)

        self.assertFalse(result["ok"])
        self.assertIn("localhost", result["error"])
        build_opener.assert_not_called()

    def test_remote_opt_in_still_requires_https(self) -> None:
        with patch.dict(os.environ, {"DD_BRIDGE_ALLOW_REMOTE_OPENCODE_SERVER": "true"}, clear=False), patch.object(adapter_module.urllib.request, "build_opener") as build_opener:
            result = adapter_module._http_json("GET", "http://server.example/global/health", opencode_server=True)

        self.assertFalse(result["ok"])
        self.assertIn("requires HTTPS", result["error"])
        build_opener.assert_not_called()

    def test_loopback_accepts_ipv4_ipv6_and_localhost(self) -> None:
        urls = ("http://localhost:4096/global/health", "http://127.0.0.1:4096/global/health", "http://[::1]:4096/global/health")
        for url in urls:
            opener = Mock()
            opener.open.return_value = _Response()
            with self.subTest(url=url), patch.object(adapter_module.urllib.request, "build_opener", return_value=opener):
                result = adapter_module._http_json("GET", url, opencode_server=True)
            self.assertTrue(result["ok"])
            opener.open.assert_called_once()

    def test_remote_https_opt_in_never_receives_server_password(self) -> None:
        opener = Mock()
        opener.open.return_value = _Response()
        environment = {"DD_BRIDGE_ALLOW_REMOTE_OPENCODE_SERVER": "true", "OPENCODE_SERVER_PASSWORD": "local-secret"}
        with patch.dict(os.environ, environment, clear=False), patch.object(adapter_module.urllib.request, "build_opener", return_value=opener):
            result = adapter_module._http_json("GET", "https://server.example/global/health", opencode_server=True)

        self.assertTrue(result["ok"])
        request = opener.open.call_args.args[0]
        self.assertIsNone(request.get_header("Authorization"))

    def test_server_password_is_not_attached_to_non_server_requests(self) -> None:
        captured = []

        def open_request(request, timeout):
            captured.append(request)
            return _Response()

        with patch.dict(os.environ, {"OPENCODE_SERVER_PASSWORD": "local-secret"}, clear=False), patch.object(adapter_module.urllib.request, "urlopen", side_effect=open_request):
            result = adapter_module._http_json("GET", "http://127.0.0.1:57123/health")

        self.assertTrue(result["ok"])
        self.assertIsNone(captured[0].get_header("Authorization"))

    def test_legacy_config_is_ignored_and_card_actions_are_managed(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "config.json"
            path.write_text(json.dumps({
                "bridge": {"requireApproval": True},
                "feishu": {
                    "eventEncryptionEnabled": True,
                    "verifySignature": True,
                    "verificationToken": "verification",
                    "encryptKey": "encryption",
                    "cardActionsEnabled": True,
                },
            }), encoding="utf-8")
            with patch.object(bridge_config, "env_with_source", side_effect=self._process_env), patch.object(bridge_config, "default_state_dir", return_value=Path(temp_dir) / "state"), patch.dict(os.environ, {"DD_BRIDGE_CONFIG": str(path)}, clear=True):
                loaded = bridge_config.load_config_with_sources()
                snapshot = dd_feishu_env.snapshot()
                card_actions_enabled = feishu_cards.card_actions_enabled()

        self.assertNotIn("require_approval", loaded["config"]["bridge"])
        self.assertNotIn("event_encryption_enabled", loaded["config"]["feishu"])
        self.assertNotIn("verify_signature", loaded["config"]["feishu"])
        self.assertNotIn("bridge.require_approval", loaded["sources"])
        self.assertNotIn("feishu.event_encryption_enabled", loaded["sources"])
        self.assertNotIn("feishu.verify_signature", loaded["sources"])
        self.assertEqual(loaded["config"]["feishu"]["verification_token"], "verification")
        self.assertEqual(loaded["config"]["feishu"]["encrypt_key"], "encryption")
        self.assertTrue(loaded["config"]["feishu"]["card_actions_enabled"])
        self.assertTrue(snapshot["feishu"]["card_actions_enabled"])
        self.assertTrue(card_actions_enabled)
        self.assertIn("FEISHU_CARD_ACTIONS_ENABLED", snapshot["managed_env_names"])
        self.assertNotIn("FEISHU_EVENT_ENCRYPTION_ENABLED", snapshot["managed_env_names"])
        self.assertNotIn("FEISHU_VERIFY_SIGNATURE", snapshot["managed_env_names"])

    def test_card_actions_environment_overrides_config(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "config.json"
            path.write_text('{"feishu":{"cardActionsEnabled":false}}', encoding="utf-8")
            environment = {"DD_BRIDGE_CONFIG": str(path), "FEISHU_CARD_ACTIONS_ENABLED": "true"}
            with patch.object(bridge_config, "env_with_source", side_effect=self._process_env), patch.object(bridge_config, "default_state_dir", return_value=Path(temp_dir) / "state"), patch.dict(os.environ, environment, clear=True):
                loaded = bridge_config.load_config_with_sources()

        self.assertTrue(loaded["config"]["feishu"]["card_actions_enabled"])
        self.assertEqual(loaded["sources"]["feishu.card_actions_enabled"], "process_env")

    def test_menu_has_no_nonexistent_local_only_profile(self) -> None:
        with patch.object(dd_feishu_state, "detect_state", return_value={"state": "not_configured"}):
            choices = dd_feishu_state.menu()["choices"]

        self.assertFalse(any("local_only_check" in choice for choice in choices))


if __name__ == "__main__":
    unittest.main()
