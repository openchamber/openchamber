#!/usr/bin/env python3
"""No-network regression checks for native Feishu image delivery."""

from __future__ import annotations

import json
import tempfile
from pathlib import Path
from unittest.mock import patch

import dd_command_router
import feishu_client
import feishu_long_connection_client
from feishu_cards import _safe_report_text


class FakeResponse:
    status = 200

    def __init__(self, payload: dict) -> None:
        self.payload = payload

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self) -> bytes:
        return json.dumps(self.payload).encode()


def main() -> None:
    with tempfile.TemporaryDirectory(dir=Path.home()) as workspace_dir:
        workspace = Path(workspace_dir)
        image_path = workspace / "dd-bridge-image-delivery-test.png"
        image_path.write_bytes(b"\x89PNG\r\n\x1a\nfixture")
        allow_bases = [workspace, Path(tempfile.gettempdir()) / "opencode"]
        with patch.object(dd_command_router, "_file_allow_bases", return_value=allow_bases):
            route = dd_command_router._file_command(str(image_path))
            assert route.get("ok") and route.get("delivery_kind") == "image", route

            requests = []

            def fake_urlopen(request, timeout=0):
                requests.append((request, timeout))
                if request.full_url.endswith("/im/v1/images"):
                    return FakeResponse({"code": 0, "data": {"image_key": "img_test"}})
                raise AssertionError(f"unexpected urlopen request: {request.full_url}")

            def fake_post_json(url, payload, headers=None, timeout=20):
                assert url.endswith("/im/v1/messages?receive_id_type=chat_id"), url
                assert payload["msg_type"] == "image", payload
                assert json.loads(payload["content"])["image_key"] == "img_test", payload
                return {"ok": True, "status": 200, "body": {"code": 0}}

            with patch.object(feishu_client, "tenant_access_token", return_value={"ok": True, "tenant_access_token": "redacted"}), patch.object(feishu_client.urllib.request, "urlopen", side_effect=fake_urlopen), patch.object(feishu_client, "post_json", side_effect=fake_post_json):
                delivered = feishu_client.deliver_file("oc_test", str(image_path), delivery_kind="image")
            assert delivered.get("ok"), delivered
            assert requests and requests[0][0].full_url.endswith("/im/v1/images")

            task_result = {
                "run_report": {
                    "final_text": f"截图已生成：[current-screen.png]({image_path})",
                    "execution_log_preview": "",
                }
            }
            attachment = feishu_long_connection_client.image_attachment_for_result("把当前电脑屏幕的截图发给我", task_result)
            assert attachment and attachment.get("file_path") == str(image_path.resolve()), attachment
            exact_request = feishu_long_connection_client.image_attachment_for_result("把当前屏幕截一张图发给我", task_result)
            assert exact_request and exact_request.get("file_path") == str(image_path.resolve()), exact_request
            direct_request = feishu_long_connection_client.image_attachment_for_result("直接发图给我，不要给地址", task_result)
            assert direct_request and direct_request.get("file_path") == str(image_path.resolve()), direct_request
            assert feishu_long_connection_client.image_attachment_for_result("告诉我截图路径", task_result) is None
            safe_text = _safe_report_text(task_result["run_report"]["final_text"])
            assert "](D:\\" not in safe_text and "本地文件" in safe_text, safe_text

            with tempfile.TemporaryDirectory() as tmp:
                blocked = Path(tmp) / "blocked.png"
                blocked.write_bytes(b"fixture")
                rejected = dd_command_router._file_command(str(blocked))
                assert rejected.get("ok") is False and "允许范围" in rejected.get("error", ""), rejected

            opencode_temp = Path(tempfile.gettempdir()) / "opencode"
            opencode_temp.mkdir(parents=True, exist_ok=True)
            temp_image = opencode_temp / "dd-bridge-screen-test.png"
            temp_image.write_bytes(b"\x89PNG\r\n\x1a\nfixture")
            try:
                temp_route = dd_command_router._file_command(str(temp_image))
                assert temp_route.get("ok") and temp_route.get("delivery_kind") == "image", temp_route
                temp_result = {"run_report": {"final_text": f"截图：{temp_image}", "execution_log_preview": ""}}
                temp_attachment = feishu_long_connection_client.image_attachment_for_result("把当前屏幕截图发给我", temp_result)
                assert temp_attachment and temp_attachment.get("file_path") == str(temp_image.resolve()), temp_attachment
            finally:
                temp_image.unlink(missing_ok=True)

            with tempfile.TemporaryDirectory() as tmp:
                blocked_image = Path(tmp) / "blocked-screen.png"
                blocked_image.write_bytes(b"fixture")
                blocked_result = {"run_report": {"final_text": f"截图：{blocked_image}", "execution_log_preview": ""}}
                blocked_attachment = feishu_long_connection_client.image_attachment_for_result("把当前屏幕截图发给我", blocked_result)
                assert blocked_attachment and blocked_attachment.get("ok") is False, blocked_attachment
                assert "允许范围" in blocked_attachment.get("error", ""), blocked_attachment
    print(json.dumps({"ok": True, "workspace_image": True, "opencode_temp_image": True, "native_image_upload": True, "native_image_message": True, "task_image_auto_delivery": True, "attachment_rejection_visible": True, "local_link_sanitized": True, "outside_root_rejected": True}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
