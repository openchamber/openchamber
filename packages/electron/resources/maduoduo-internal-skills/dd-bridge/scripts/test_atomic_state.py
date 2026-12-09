#!/usr/bin/env python3
"""Deterministic concurrency checks for atomic JSON state updates."""

from __future__ import annotations

import json
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

import dd_command_router as router
import feishu_long_connection_client as long_connection
import path_authorization as authorization
import state_store


def run_together(*operations) -> None:
    barrier = threading.Barrier(len(operations))
    errors: list[BaseException] = []

    def invoke(operation) -> None:
        try:
            barrier.wait(timeout=5)
            operation()
        except BaseException as exc:
            errors.append(exc)

    threads = [threading.Thread(target=invoke, args=(operation,)) for operation in operations]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=10)
    if any(thread.is_alive() for thread in threads):
        raise AssertionError("concurrent state operation did not finish")
    if errors:
        raise errors[0]


class AtomicStateTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)

    def tearDown(self) -> None:
        self.temp.cleanup()

    def assert_json_dict(self, path: Path) -> dict:
        data = json.loads(path.read_text(encoding="utf-8"))
        self.assertIsInstance(data, dict)
        return data

    def test_target_json_remains_readable_until_atomic_replace(self) -> None:
        path = self.root / "atomic.json"
        state_store.write_json(path, {"old": True})
        replacement_ready = threading.Event()
        allow_replace = threading.Event()
        real_replace = state_store.os.replace

        def delayed_replace(source, destination) -> None:
            replacement_ready.set()
            if not allow_replace.wait(timeout=5):
                raise TimeoutError("atomic replace was not released")
            real_replace(source, destination)

        with patch.object(state_store.os, "replace", side_effect=delayed_replace):
            writer = threading.Thread(target=state_store.write_json, args=(path, {"new": True}))
            writer.start()
            self.assertTrue(replacement_ready.wait(timeout=5))
            self.assertEqual(self.assert_json_dict(path), {"old": True})
            allow_replace.set()
            writer.join(timeout=5)

        self.assertFalse(writer.is_alive())
        self.assertEqual(self.assert_json_dict(path), {"new": True})

    def test_router_scope_updates_do_not_lose_distinct_keys(self) -> None:
        defaults = self.root / "defaults.json"
        snapshots = self.root / "snapshots.json"
        models = self.root / "models.json"
        count = 24
        with patch.object(router, "_state_path", return_value=defaults), patch.object(router, "_list_state_path", return_value=snapshots), patch.object(router, "_model_state_path", return_value=models):
            run_together(*(lambda index=index: router._set_default(f"ses_{index}", f"ou_{index}", f"oc_{index}") for index in range(count)))
            run_together(*(lambda index=index: router._write_list_snapshot([{"display_index": 1, "session_id": f"ses_{index}"}], f"ou_{index}", f"oc_{index}") for index in range(count)))
            run_together(*(lambda index=index: router._set_model_override(f"ses_{index}", f"provider/model-{index}", f"ou_{index}", f"oc_{index}") for index in range(count)))

        self.assertEqual(len(self.assert_json_dict(defaults)), count)
        self.assertEqual(len(self.assert_json_dict(snapshots)), count)
        self.assertEqual(len(self.assert_json_dict(models)), count)

    def test_status_updates_do_not_lose_distinct_fields(self) -> None:
        status = self.root / "status.json"
        count = 24
        with patch.object(long_connection, "status_path", return_value=status):
            run_together(*(lambda index=index: long_connection.update_status(**{f"field_{index}": index}) for index in range(count)))

        data = self.assert_json_dict(status)
        self.assertEqual({key: data[key] for key in (f"field_{index}" for index in range(count))}, {f"field_{index}": index for index in range(count)})
        self.assertIsInstance(data["updated_at"], int)

    def test_authorization_requests_do_not_lose_distinct_scopes(self) -> None:
        state = self.root / "path_authorizations.json"
        external = self.root / "external"
        external.mkdir()
        paths = []
        for index in range(24):
            path = external / f"input_{index}.txt"
            path.write_text(str(index), encoding="utf-8")
            paths.append(path)

        with patch.object(authorization, "state_path", return_value=state), patch.object(authorization, "workspace_roots", return_value=[]), patch.object(authorization, "guard_enabled", return_value=True):
            run_together(*(lambda index=index: authorization.preflight(str(paths[index]), f"ou_{index}", f"oc_{index}", f"om_{index}") for index in range(len(paths))))

        data = self.assert_json_dict(state)
        requests = data["requests"]
        self.assertEqual(len(requests), len(paths))
        self.assertEqual({item["scope"] for item in requests.values()}, {f"ou_{index}|oc_{index}" for index in range(len(paths))})


if __name__ == "__main__":
    unittest.main()
