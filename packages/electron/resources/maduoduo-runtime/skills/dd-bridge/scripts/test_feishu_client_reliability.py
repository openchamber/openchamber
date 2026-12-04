#!/usr/bin/env python3
"""No-network regression tests for Feishu API reliability."""

from __future__ import annotations

import json
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import call, patch

import feishu_client


class FakeResponse:
    def __init__(self, status: int, payload: dict) -> None:
        self.status = status
        self.payload = payload

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self) -> bytes:
        return json.dumps(self.payload).encode()


class FeishuClientReliabilityTests(unittest.TestCase):
    def setUp(self) -> None:
        feishu_client._token_cache.clear()

    def test_success_requires_http_2xx_and_zero_feishu_code(self) -> None:
        responses = [
            FakeResponse(200, {"code": 0, "data": {"message_id": "om_test"}}),
            FakeResponse(200, {"code": 230001, "msg": "message rejected"}),
            FakeResponse(204, {}),
        ]
        with patch.object(feishu_client.urllib.request, "urlopen", side_effect=responses):
            success = feishu_client.post_json("https://example.invalid", {})
            api_failure = feishu_client.post_json("https://example.invalid", {})
            no_code = feishu_client.post_json("https://example.invalid", {})

        self.assertTrue(success["ok"])
        self.assertEqual(success["status"], 200)
        self.assertEqual(success["http_status"], 200)
        self.assertEqual(success["feishu_code"], 0)
        self.assertIsNone(success["error"])
        self.assertFalse(api_failure["ok"])
        self.assertEqual(api_failure["http_status"], 200)
        self.assertEqual(api_failure["feishu_code"], 230001)
        self.assertEqual(api_failure["error"], "message rejected")
        self.assertTrue(no_code["ok"])
        self.assertIsNone(no_code["feishu_code"])

    def test_retries_temporary_statuses_with_bounded_backoff(self) -> None:
        for temporary_status in (429, 503):
            with self.subTest(status=temporary_status), patch.object(
                feishu_client.urllib.request,
                "urlopen",
                side_effect=[FakeResponse(temporary_status, {"code": 1}), FakeResponse(200, {"code": 0})],
            ) as urlopen, patch.object(feishu_client.time, "sleep") as sleep:
                result = feishu_client.post_json("https://example.invalid", {})
            self.assertTrue(result["ok"])
            self.assertEqual(urlopen.call_count, 2)
            sleep.assert_called_once_with(0.25)

        with patch.object(
            feishu_client.urllib.request,
            "urlopen",
            side_effect=[FakeResponse(500, {}) for _ in range(3)],
        ) as urlopen, patch.object(feishu_client.time, "sleep") as sleep:
            result = feishu_client.post_json("https://example.invalid", {})
        self.assertFalse(result["ok"])
        self.assertEqual(urlopen.call_count, 3)
        self.assertEqual(sleep.call_args_list, [call(0.25), call(0.5)])

    def test_token_cache_uses_expire_and_lock(self) -> None:
        config = {"feishu": {"app_id": "cli_test", "app_secret": "secret"}}
        request_started = threading.Event()
        release_request = threading.Event()
        calls = 0

        def fake_post_json(*_args, **_kwargs):
            nonlocal calls
            calls += 1
            request_started.set()
            release_request.wait(1)
            return feishu_client._normalized_result(
                200, {"code": 0, "tenant_access_token": "token-1", "expire": 120}
            )

        with patch.object(feishu_client, "load_config", return_value=config), patch.object(
            feishu_client, "post_json", side_effect=fake_post_json
        ), patch.object(feishu_client.time, "monotonic", return_value=100.0):
            with ThreadPoolExecutor(max_workers=4) as executor:
                futures = [executor.submit(feishu_client.tenant_access_token) for _ in range(4)]
                self.assertTrue(request_started.wait(1))
                release_request.set()
                results = [future.result() for future in futures]

        self.assertEqual(calls, 1)
        self.assertTrue(all(result["tenant_access_token"] == "token-1" for result in results))
        self.assertEqual(feishu_client._token_cache["refresh_at"], 208.0)

        with patch.object(feishu_client, "load_config", return_value=config), patch.object(
            feishu_client,
            "post_json",
            return_value=feishu_client._normalized_result(
                200, {"code": 0, "tenant_access_token": "token-2", "expire": 120}
            ),
        ) as post_json, patch.object(feishu_client.time, "monotonic", return_value=209.0):
            refreshed = feishu_client.tenant_access_token()
        self.assertEqual(refreshed["tenant_access_token"], "token-2")
        post_json.assert_called_once()

    def test_auth_failure_refreshes_and_replays_at_most_once(self) -> None:
        tokens = [
            {"ok": True, "tenant_access_token": "old"},
            {"ok": True, "tenant_access_token": "new"},
        ]
        auth_failure = feishu_client._normalized_result(200, {"code": 99991663, "msg": "token expired"})
        success = feishu_client._normalized_result(200, {"code": 0})
        with patch.object(feishu_client, "tenant_access_token", side_effect=tokens) as token, patch.object(
            feishu_client, "post_json", side_effect=[auth_failure, success]
        ) as post_json:
            result = feishu_client.send_text("chat_id", "oc_test", "hello")
        self.assertTrue(result["ok"])
        self.assertEqual(token.call_args_list, [call(), call(force_refresh=True)])
        self.assertEqual(post_json.call_count, 2)
        self.assertIn("Bearer old", post_json.call_args_list[0].kwargs["headers"]["Authorization"])
        self.assertIn("Bearer new", post_json.call_args_list[1].kwargs["headers"]["Authorization"])

        with patch.object(feishu_client, "tenant_access_token", side_effect=tokens) as token, patch.object(
            feishu_client, "post_json", side_effect=[auth_failure, auth_failure]
        ) as post_json:
            result = feishu_client.send_text("chat_id", "oc_test", "hello")
        self.assertFalse(result["ok"])
        self.assertEqual(token.call_count, 2)
        self.assertEqual(post_json.call_count, 2)

    def test_file_and_image_uploads_preserve_multipart_apis(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "sample.png"
            path.write_bytes(b"fixture")
            with patch.object(
                feishu_client, "tenant_access_token", return_value={"ok": True, "tenant_access_token": "token"}
            ), patch.object(
                feishu_client.urllib.request,
                "urlopen",
                side_effect=[
                    FakeResponse(200, {"code": 0, "data": {"file_key": "file_test"}}),
                    FakeResponse(200, {"code": 0, "data": {"image_key": "image_test"}}),
                ],
            ) as urlopen:
                file_result = feishu_client.upload_file(str(path))
                image_result = feishu_client.upload_image(str(path))

        self.assertTrue(file_result["ok"])
        self.assertTrue(image_result["ok"])
        requests = [item.args[0] for item in urlopen.call_args_list]
        self.assertTrue(requests[0].full_url.endswith("/im/v1/files"))
        self.assertTrue(requests[1].full_url.endswith("/im/v1/images"))
        self.assertIn(b'name="file_type"', requests[0].data)
        self.assertIn(b'name="image_type"', requests[1].data)


if __name__ == "__main__":
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(FeishuClientReliabilityTests)
    outcome = unittest.TextTestRunner(verbosity=2).run(suite)
    print(json.dumps({"ok": outcome.wasSuccessful(), "tests_run": outcome.testsRun}, indent=2))
    raise SystemExit(0 if outcome.wasSuccessful() else 1)
