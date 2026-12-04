#!/usr/bin/env python3
"""Deterministic regression checks for path authorization security."""

from __future__ import annotations

import json
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import dd_command_router
import feishu_long_connection_client
import path_authorization as authorization


class PathAuthorizationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory(dir=Path.home())
        self.root = Path(self.temp.name)
        self.workspace = self.root / "workspace"
        self.external = self.root / "external"
        self.workspace.mkdir()
        self.external.mkdir()
        self.state = self.root / "state.json"
        self.copies = self.workspace / "authorized_inputs"
        self.real_workspace_roots = authorization.workspace_roots
        self.patches = [
            patch.object(authorization, "state_path", return_value=self.state),
            patch.object(authorization, "copy_root", return_value=self.copies),
            patch.object(authorization, "workspace_roots", return_value=[self.workspace]),
            patch.object(authorization, "guard_enabled", return_value=True),
        ]
        for item in self.patches:
            item.start()

    def tearDown(self) -> None:
        for item in reversed(self.patches):
            item.stop()
        self.temp.cleanup()

    def request_for(self, paths: list[Path]):
        text = "process\n" + "\n".join(str(path) for path in paths)
        request = authorization.preflight(text, "ou_test", "oc_test", "om_test")
        self.assertIsNotNone(request)
        return request

    def test_resolved_ancestry_rejects_prefix_sibling(self) -> None:
        sibling = self.root / "workspace-evil" / "data.txt"
        sibling.parent.mkdir()
        sibling.write_text("x", encoding="utf-8")
        self.assertFalse(authorization.is_under(str(sibling), self.workspace))
        with patch.object(dd_command_router, "_file_allow_bases", return_value=[self.workspace]):
            result = dd_command_router._file_command(str(sibling))
        self.assertFalse(result["ok"])

    def test_natural_language_workspace_file_request_routes_to_file(self) -> None:
        skill_dir = self.workspace / "skill-backup-manager" / "skills" / "ai-shrek"
        skill_dir.mkdir(parents=True)
        skill_file = skill_dir / "SKILL.md"
        skill_file.write_text("# AI-Shrek", encoding="utf-8")
        text = f"把 {skill_dir}\\ 下的SKILL.md 发给我"

        parsed = dd_command_router.explicit_file_request_path(text)
        self.assertEqual(Path(parsed or ""), skill_file)
        self.assertIsNone(authorization.preflight(parsed or "", "ou_test", "oc_test"))
        with patch.object(dd_command_router, "_file_allow_bases", return_value=[self.workspace]):
            result = dd_command_router.route(text, "ou_test", "oc_test")
        self.assertTrue(result["ok"], result)
        self.assertEqual(result["action"], "send_file")
        self.assertEqual(Path(result["file_path"]), skill_file.resolve())
        self.assertEqual(result["delivery_kind"], "file")

    def test_workspace_root_requires_absolute_environment_path(self) -> None:
        with patch.object(authorization, "env", side_effect=lambda name, default="": "relative-workspace" if name == "MADUODUO_WORKSPACE" else default):
            with self.assertRaisesRegex(ValueError, "absolute path"):
                authorization.default_workspace_root()

    def test_workspace_root_has_safe_home_fallback(self) -> None:
        with patch.object(authorization, "env", side_effect=lambda _name, default="": default), patch.object(authorization.platform, "system", return_value="Windows"):
            self.assertEqual(authorization.default_workspace_root(), Path.home() / "Maduoduo-workspace")

    def test_allowed_roots_use_platform_path_separator(self) -> None:
        first = self.root / "allowed-one"
        second = self.root / "allowed-two"
        value = os.pathsep.join((str(first), str(second)))

        def fake_env(name: str, default: str = "") -> str:
            if name == "MADUODUO_WORKSPACE":
                return str(self.workspace)
            if name == "DD_BRIDGE_ALLOWED_PATH_ROOTS":
                return value
            return default

        with patch.object(authorization, "env", side_effect=fake_env):
            self.assertEqual(self.real_workspace_roots(), [self.workspace, first, second])

        with patch.object(authorization, "env", side_effect=lambda name, default="": str(self.workspace) if name == "MADUODUO_WORKSPACE" else "relative-root" if name == "DD_BRIDGE_ALLOWED_PATH_ROOTS" else default):
            with self.assertRaisesRegex(ValueError, "absolute paths"):
                self.real_workspace_roots()

    def test_file_allow_bases_are_computed_for_each_request(self) -> None:
        first = self.root / "first"
        second = self.root / "second"
        with patch.object(dd_command_router, "workspace_roots", side_effect=[[first], [second]]):
            self.assertEqual(dd_command_router._file_allow_bases()[0], first)
            self.assertEqual(dd_command_router._file_allow_bases()[0], second)

    def test_read_once_is_request_bound_and_consumed_once(self) -> None:
        source = self.external / "input.txt"
        source.write_text("input", encoding="utf-8")
        request = self.request_for([source])
        self.assertTrue(authorization.allow_request_once(request["request_id"], "ou_test", "oc_test")["ok"])
        first = authorization.claim_request_continuation(request["request_id"], "allow_read_once")
        second = authorization.claim_request_continuation(request["request_id"], "allow_read_once")
        self.assertTrue(first["ok"])
        self.assertFalse(second["ok"])
        self.assertIsNotNone(authorization.preflight(str(source), "ou_test", "oc_test", create_request=False))
        self.assertIsNone(authorization.preflight(str(source), "ou_test", "oc_test", create_request=False, authorization_request_id=request["request_id"], continuation_nonce=first["continuation_nonce"]))

    def test_expired_and_finalized_requests_cannot_continue(self) -> None:
        source = self.external / "input.txt"
        source.write_text("input", encoding="utf-8")
        expired = self.request_for([source])
        authorization.update_request(expired["request_id"], expires_at=int(time.time()) - 1)
        self.assertFalse(authorization.allow_request_once(expired["request_id"], "ou_test", "oc_test")["ok"])

        request = self.request_for([source])
        authorization.allow_request_once(request["request_id"], "ou_test", "oc_test")
        authorization.claim_request_continuation(request["request_id"], "allow_read_once")
        authorization.finalize_request(request["request_id"], True)
        self.assertFalse(authorization.claim_request_continuation(request["request_id"], "allow_read_once")["ok"])

    def test_copy_rejects_symlink_directory_and_limits(self) -> None:
        directory_request = self.request_for([self.external])
        self.assertFalse(authorization.copy_request_to_workspace(directory_request["request_id"], "ou_test", "oc_test")["ok"])

        source = self.external / "source.txt"
        source.write_text("x", encoding="utf-8")
        link = self.external / "link.txt"
        try:
            link.symlink_to(source)
        except OSError:
            link = None
        if link is not None:
            link_request = self.request_for([link])
            self.assertFalse(authorization.copy_request_to_workspace(link_request["request_id"], "ou_test", "oc_test")["ok"])

        files = []
        for index in range(21):
            path = self.external / f"f{index}.txt"
            path.write_text("x", encoding="utf-8")
            files.append(path)
        count_request = self.request_for(files)
        self.assertFalse(authorization.copy_request_to_workspace(count_request["request_id"], "ou_test", "oc_test")["ok"])

        large = self.external / "large.bin"
        large.write_bytes(b"x")
        size_request = self.request_for([large])
        real = authorization.os.lstat(large)
        oversized = Mock(st_mode=real.st_mode, st_size=authorization.MAX_COPY_FILE_BYTES + 1)
        with patch.object(authorization.os, "lstat", return_value=oversized):
            result = authorization.copy_request_to_workspace(size_request["request_id"], "ou_test", "oc_test")
        self.assertFalse(result["ok"])

        aggregate_files = []
        for index in range(3):
            path = self.external / f"aggregate{index}.bin"
            with path.open("wb") as handle:
                handle.seek(18 * 1024 * 1024 - 1)
                handle.write(b"x")
            aggregate_files.append(path)
        aggregate_request = self.request_for(aggregate_files)
        aggregate_result = authorization.copy_request_to_workspace(aggregate_request["request_id"], "ou_test", "oc_test")
        self.assertFalse(aggregate_result["ok"])
        self.assertIn("50 MB", aggregate_result["error"])

    def test_copy_is_collision_safe_and_rewritten_task_must_pass_preflight(self) -> None:
        first_dir = self.external / "one"
        second_dir = self.external / "two"
        first_dir.mkdir()
        second_dir.mkdir()
        first = first_dir / "same.txt"
        second = second_dir / "same.txt"
        first.write_text("first", encoding="utf-8")
        second.write_text("second", encoding="utf-8")
        request = self.request_for([first, second])
        result = authorization.copy_request_to_workspace(request["request_id"], "ou_test", "oc_test")
        self.assertTrue(result["ok"], result)
        destinations = [item["destination"] for item in result["copied"]]
        self.assertEqual(len(set(destinations)), 2)
        self.assertEqual([Path(path).read_text(encoding="utf-8") for path in destinations], ["first", "second"])

        with patch.object(feishu_long_connection_client, "route", return_value={"ok": True}) as route, patch.object(feishu_long_connection_client, "deliver_card_action_result", return_value={"ok": True}):
            continued = feishu_long_connection_client.continue_authorized_request(result["request"], text=result["text"], action_name="copy_to_workspace")
        self.assertTrue(continued["ok"], continued)
        route.assert_called_once()

    def test_continuation_fails_closed_when_source_disappears(self) -> None:
        source = self.external / "input.txt"
        source.write_text("input", encoding="utf-8")
        request = self.request_for([source])
        authorization.allow_request_once(request["request_id"], "ou_test", "oc_test")
        source.unlink()
        with patch.object(feishu_long_connection_client, "route") as route:
            result = feishu_long_connection_client.continue_authorized_request(request, action_name="allow_read_once")
        self.assertFalse(result["ok"])
        route.assert_not_called()
        self.assertEqual(authorization.get_request(request["request_id"])["status"], "finalized")


if __name__ == "__main__":
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(PathAuthorizationTests)
    outcome = unittest.TextTestRunner(verbosity=2).run(suite)
    print(json.dumps({"ok": outcome.wasSuccessful(), "tests_run": outcome.testsRun}, ensure_ascii=False))
    raise SystemExit(0 if outcome.wasSuccessful() else 1)
