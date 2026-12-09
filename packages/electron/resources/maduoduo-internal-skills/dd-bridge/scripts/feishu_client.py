#!/usr/bin/env python3
"""Small Feishu app bot client for text replies."""

from __future__ import annotations

import json
import os
import threading
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from typing import Any

from bridge_config import load_config, redact


API_BASE = "https://open.feishu.cn/open-apis"
_MAX_ATTEMPTS = 3
_RETRYABLE_HTTP_STATUSES = {429, 500, 502, 503, 504}
_AUTH_FEISHU_CODES = {99991663, 99991664, 99991668}
_token_lock = threading.Lock()
_token_cache: dict[str, Any] = {}


def _normalized_result(http_status: int | None, body: Any = None, error: str | None = None) -> dict[str, Any]:
    feishu_code = body.get("code") if isinstance(body, dict) and "code" in body else None
    ok = http_status is not None and 200 <= http_status < 300 and (feishu_code is None or feishu_code == 0)
    if not ok and error is None:
        if isinstance(body, dict):
            error = str(body.get("msg") or body.get("message") or "Feishu API request failed")
        elif http_status is not None:
            error = f"Feishu API HTTP {http_status}"
        else:
            error = "Feishu API request failed"
    return {
        "ok": ok,
        "status": http_status,
        "http_status": http_status,
        "feishu_code": feishu_code,
        "error": error,
        "body": body,
    }


def _request_with_retries(request_factory: Callable[[], urllib.request.Request], timeout: int) -> dict[str, Any]:
    for attempt in range(_MAX_ATTEMPTS):
        try:
            with urllib.request.urlopen(request_factory(), timeout=timeout) as response:  # noqa: S310 - Feishu API call
                body = parse_body(response.read().decode("utf-8", errors="replace"))
                result = _normalized_result(response.status, body)
        except urllib.error.HTTPError as exc:
            body = parse_body(exc.read().decode("utf-8", errors="replace"))
            result = _normalized_result(exc.code, body)
        except Exception as exc:  # noqa: BLE001
            return _normalized_result(None, error=str(exc))
        if result["http_status"] not in _RETRYABLE_HTTP_STATUSES or attempt == _MAX_ATTEMPTS - 1:
            return result
        time.sleep(0.25 * (2**attempt))
    raise AssertionError("unreachable")


def post_json(url: str, payload: dict[str, Any], headers: dict[str, str] | None = None, timeout: int = 20) -> dict[str, Any]:
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    return _request_with_retries(
        lambda: urllib.request.Request(
            url,
            data=data,
            headers={"Content-Type": "application/json; charset=utf-8", **(headers or {})},
            method="POST",
        ),
        timeout,
    )


def parse_body(body: str) -> Any:
    try:
        return json.loads(body)
    except json.JSONDecodeError:
        return body


def tenant_access_token(force_refresh: bool = False) -> dict[str, Any]:
    config = load_config()["feishu"]
    if not config["app_id"] or not config["app_secret"]:
        return _normalized_result(None, error="FEISHU_APP_ID and FEISHU_APP_SECRET are required")
    cache_key = (config["app_id"], config["app_secret"])
    now = time.monotonic()
    with _token_lock:
        if not force_refresh and _token_cache.get("key") == cache_key and float(_token_cache.get("refresh_at", 0)) > now:
            return {
                "ok": True,
                "status": _token_cache["http_status"],
                "http_status": _token_cache["http_status"],
                "feishu_code": _token_cache["feishu_code"],
                "error": None,
                "tenant_access_token": _token_cache["token"],
                "expire": _token_cache["expire"],
            }
        result = post_json(
            f"{API_BASE}/auth/v3/tenant_access_token/internal",
            {"app_id": config["app_id"], "app_secret": config["app_secret"]},
        )
        body = result.get("body") if isinstance(result.get("body"), dict) else {}
        token = body.get("tenant_access_token")
        if result.get("ok") and token:
            expire = max(0, int(body.get("expire") or 0))
            early_refresh = min(60, max(1, expire // 10))
            _token_cache.update(
                key=cache_key,
                token=token,
                expire=expire,
                refresh_at=time.monotonic() + max(0, expire - early_refresh),
                http_status=result["http_status"],
                feishu_code=result["feishu_code"],
            )
            return {
                "ok": True,
                "status": result["http_status"],
                "http_status": result["http_status"],
                "feishu_code": result["feishu_code"],
                "error": None,
                "tenant_access_token": token,
                "expire": expire,
            }
        return redact({**result, "ok": False, "error": "failed to get tenant_access_token"})


def _is_auth_failure(result: dict[str, Any]) -> bool:
    return result.get("http_status") in {401, 403} or result.get("feishu_code") in _AUTH_FEISHU_CODES


def _authenticated_request(send: Callable[[str], dict[str, Any]]) -> dict[str, Any]:
    token_result = tenant_access_token()
    if not token_result.get("ok"):
        return token_result
    result = send(token_result["tenant_access_token"])
    if _is_auth_failure(result):
        token_result = tenant_access_token(force_refresh=True)
        if not token_result.get("ok"):
            return token_result
        result = send(token_result["tenant_access_token"])
    return result


def _authenticated_post_json(url: str, payload: dict[str, Any], timeout: int = 20) -> dict[str, Any]:
    return redact(
        _authenticated_request(
            lambda token: post_json(url, payload, headers={"Authorization": f"Bearer {token}"}, timeout=timeout)
        )
    )


def _authenticated_multipart(url: str, body: bytes, boundary: str) -> dict[str, Any]:
    return _authenticated_request(
        lambda token: _request_with_retries(
            lambda: urllib.request.Request(
                url,
                data=body,
                headers={
                    "Authorization": f"Bearer {token}",
                    "Content-Type": f"multipart/form-data; boundary={boundary}",
                },
                method="POST",
            ),
            60,
        )
    )


def reply_text(message_id: str, text: str) -> dict[str, Any]:
    payload = {"msg_type": "text", "content": json.dumps({"text": text}, ensure_ascii=False)}
    return _authenticated_post_json(f"{API_BASE}/im/v1/messages/{message_id}/reply", payload)


def reply_card(message_id: str, card: dict[str, Any]) -> dict[str, Any]:
    payload = {"msg_type": "interactive", "content": json.dumps(card, ensure_ascii=False)}
    return _authenticated_post_json(f"{API_BASE}/im/v1/messages/{message_id}/reply", payload)


def add_message_reaction(message_id: str, emoji_type: str = "OK") -> dict[str, Any]:
    payload = {"reaction_type": {"emoji_type": emoji_type}}
    return _authenticated_post_json(f"{API_BASE}/im/v1/messages/{message_id}/reactions", payload)


def send_text(receive_id_type: str, receive_id: str, text: str) -> dict[str, Any]:
    payload = {
        "receive_id": receive_id,
        "msg_type": "text",
        "content": json.dumps({"text": text}, ensure_ascii=False),
    }
    return _authenticated_post_json(f"{API_BASE}/im/v1/messages?receive_id_type={receive_id_type}", payload)


def send_card(receive_id_type: str, receive_id: str, card: dict[str, Any]) -> dict[str, Any]:
    payload = {
        "receive_id": receive_id,
        "msg_type": "interactive",
        "content": json.dumps(card, ensure_ascii=False),
    }
    return _authenticated_post_json(f"{API_BASE}/im/v1/messages?receive_id_type={receive_id_type}", payload)


def upload_file(file_path: str, file_type: str = "stream") -> dict[str, Any]:
    import mimetypes
    file_name = os.path.basename(file_path)
    content_type = mimetypes.guess_type(file_name)[0] or "application/octet-stream"
    boundary = "------DDBridgeFormBoundary"
    parts = []
    parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"file_name\"\r\n\r\n{file_name}\r\n")
    parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"file_type\"\r\n\r\n{file_type}\r\n")
    parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{file_name}\"\r\nContent-Type: {content_type}\r\n\r\n")
    footer = f"\r\n--{boundary}--\r\n"
    body = b""
    for part in parts:
        body += part.encode()
    with open(file_path, "rb") as fh:
        body += fh.read()
    body += footer.encode()
    return _authenticated_multipart(f"{API_BASE}/im/v1/files", body, boundary)


def send_file_message(receive_id_type: str, receive_id: str, file_key: str) -> dict[str, Any]:
    payload = {
        "receive_id": receive_id,
        "msg_type": "file",
        "content": json.dumps({"file_key": file_key}, ensure_ascii=False),
    }
    return _authenticated_post_json(f"{API_BASE}/im/v1/messages?receive_id_type={receive_id_type}", payload)


def upload_image(file_path: str) -> dict[str, Any]:
    import mimetypes
    file_name = os.path.basename(file_path)
    content_type = mimetypes.guess_type(file_name)[0] or "application/octet-stream"
    boundary = "------DDBridgeImageBoundary"
    prefix = (
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"image_type\"\r\n\r\nmessage\r\n"
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"image\"; filename=\"{file_name}\"\r\n"
        f"Content-Type: {content_type}\r\n\r\n"
    ).encode()
    with open(file_path, "rb") as fh:
        body = prefix + fh.read() + f"\r\n--{boundary}--\r\n".encode()
    return _authenticated_multipart(f"{API_BASE}/im/v1/images", body, boundary)


def send_image_message(receive_id_type: str, receive_id: str, image_key: str) -> dict[str, Any]:
    payload = {
        "receive_id": receive_id,
        "msg_type": "image",
        "content": json.dumps({"image_key": image_key}, ensure_ascii=False),
    }
    return _authenticated_post_json(f"{API_BASE}/im/v1/messages?receive_id_type={receive_id_type}", payload)


def deliver_image(chat_id: str, file_path: str) -> dict[str, Any]:
    upload_result = upload_image(file_path)
    body = upload_result.get("body") if isinstance(upload_result.get("body"), dict) else {}
    if not upload_result.get("ok") or not body.get("data", {}).get("image_key"):
        return {"ok": False, "error": f"Image upload failed: {body or upload_result.get('error', 'unknown')}", "upload": upload_result}
    return send_image_message("chat_id", chat_id, body["data"]["image_key"])


def deliver_file(chat_id: str, file_path: str, delivery_kind: str = "file") -> dict[str, Any]:
    if delivery_kind == "image":
        return deliver_image(chat_id, file_path)
    upload_result = upload_file(file_path)
    body = upload_result.get("body") if isinstance(upload_result.get("body"), dict) else {}
    if not upload_result.get("ok") or not body.get("data", {}).get("file_key"):
        return {"ok": False, "error": f"File upload failed: {body or upload_result.get('error', 'unknown')}", "upload": upload_result}
    file_key = body["data"]["file_key"]
    return send_file_message("chat_id", chat_id, file_key)
