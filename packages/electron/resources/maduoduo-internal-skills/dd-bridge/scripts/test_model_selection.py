#!/usr/bin/env python3
"""Regression checks for managed model selection."""

from __future__ import annotations

import unittest
from unittest.mock import Mock, patch

import dd_command_router as router


class FakeAdapter:
    def list_models(self) -> list[str]:
        return [
            "alibaba-token-plan-cn/deepseek-v4-pro",
            "maduoduo-custom-deepseek/deepseek-v4-pro",
            "maduoduo-custom-gpt/gpt-5.6-sol",
        ]


class ModelSelectionTests(unittest.TestCase):
    def setUp(self) -> None:
        self.adapter = FakeAdapter()

    def test_fragment_matches_only_managed_models(self) -> None:
        with patch.object(router, "load_config", return_value={"bridge": {"managed_model_prefixes": ["maduoduo-custom-"]}}):
            result = router._resolve_model(self.adapter, "deepseek")
        self.assertTrue(result["ok"], result)
        self.assertEqual(result["model"], "maduoduo-custom-deepseek/deepseek-v4-pro")

    def test_explicit_model_outside_scope_is_rejected(self) -> None:
        with patch.object(router, "load_config", return_value={"bridge": {"managed_model_prefixes": ["maduoduo-custom-"]}}):
            result = router._resolve_model(self.adapter, "alibaba-token-plan-cn/deepseek-v4-pro")
        self.assertFalse(result["ok"])
        self.assertIn("outside", result["error"])

    def test_invalid_managed_scope_fails_closed(self) -> None:
        with patch.object(router, "load_config", return_value={"bridge": {"managed_model_prefixes": ["missing-"]}}):
            result = router._resolve_model(self.adapter, "deepseek")
        self.assertFalse(result["ok"])
        self.assertIn("matched no available models", result["error"])

    def test_unscoped_explicit_model_remains_supported(self) -> None:
        adapter = FakeAdapter()
        adapter.list_models = Mock(side_effect=AssertionError("model listing must not run"))
        with patch.object(router, "load_config", return_value={"bridge": {"managed_model_prefixes": []}}):
            result = router._resolve_model(adapter, "provider/new-model")
        self.assertTrue(result["ok"], result)
        self.assertEqual(result["model"], "provider/new-model")

    def test_chinese_model_switch_phrases_are_recognized(self) -> None:
        for text, expected in (
            ("设置模型为 gpt-5.6-sol", "gpt-5.6-sol"),
            ("切换模型为 gpt-5.6-sol", "gpt-5.6-sol"),
            ("模型改为 gpt-5.6-sol", "gpt-5.6-sol"),
            ("换成 gpt-5.6-sol", "gpt-5.6-sol"),
            ("用 sol", "sol"),
            ("设置模型为 maduoduo-custom-deepseek/deepseek-v4-pro", "maduoduo-custom-deepseek/deepseek-v4-pro"),
        ):
            self.assertEqual(router._model_switch_query(text), expected, text)
        self.assertEqual(router._model_switch_query("设置模型为  "), "")
        self.assertEqual(router._model_switch_query("检查断点，给出阻塞原因"), "")

    def test_run_action_routes_model_phrase_to_model_command(self) -> None:
        class _Adapter:
            name = "cli"

            def send_internal_command(self, *args, **kwargs):
                raise AssertionError("cli adapter must not use internal commands")

        session = {"session_id": "ses_model_test", "workspace": "C:\\ws"}
        with patch.object(router, "_long_connection_status", return_value={}), \
             patch.object(router, "_adapter_for_session", return_value=_Adapter()), \
             patch.object(router, "_model_command", return_value={"ok": True, "action": "model_override_set"}) as model_command:
            result = router._run_action(session, "设置模型为 gpt-5.6-sol", "ou", "oc")
        model_command.assert_called_once()
        self.assertEqual(model_command.call_args.args[2], "models gpt-5.6-sol")
        self.assertEqual(result["action"], "model_override_set")


if __name__ == "__main__":
    unittest.main(verbosity=2)
