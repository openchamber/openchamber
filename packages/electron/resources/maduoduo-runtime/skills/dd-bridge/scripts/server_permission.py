#!/usr/bin/env python3
"""Permission approval state for OpenCode Server API executions.

When a task runs through the fixed OpenCode Server API, permission requests
(for example external_directory) pause execution instead of being silently
auto-rejected. This module keeps the request-scoped, single-use approval
state that lets a Feishu user approve or reject each request through a card.
All decisions fail closed: unknown, expired, scope-mismatched, already
consumed, or sensitive requests are rejected.
"""

from __future__ import annotations

import hashlib
import json
import re
import time
from pathlib import Path
from typing import Any, Callable

from bridge_config import env, load_config, redact
from path_authorization import extract_paths, is_sensitive_path
from state_store import path_lock, read_json, update_json, write_json

RESPONSE_ONCE = "once"
RESPONSE_ALWAYS = "always"
RESPONSE_REJECT = "reject"
_VALID_RESPONSES = {RESPONSE_ONCE, RESPONSE_ALWAYS, RESPONSE_REJECT}
_DECIDED_STATUSES = {"approved", "rejected", "expired", "consumed"}
METADATA_PREVIEW_LIMIT = 600

CardDeliverer = Callable[[dict[str, Any]], dict[str, Any]]
ResolutionNotifier = Callable[[dict[str, Any], str], None]

_CARD_DELIVERER: CardDeliverer | None = None
_RESOLUTION_NOTIFIER: ResolutionNotifier | None = None


def register_card_deliverer(deliverer: CardDeliverer | None) -> None:
    global _CARD_DELIVERER
    _CARD_DELIVERER = deliverer


def register_resolution_notifier(notifier: ResolutionNotifier | None) -> None:
    global _RESOLUTION_NOTIFIER
    _RESOLUTION_NOTIFIER = notifier


def state_root() -> Path:
    root = Path(load_config()["bridge"]["state_dir"]) / "dd-controller"
    root.mkdir(parents=True, exist_ok=True)
    return root


def state_path() -> Path:
    return state_root() / "server_permissions.json"


def approval_ttl_seconds() -> int:
    try:
        return max(300, int(env("DD_BRIDGE_PERMISSION_APPROVAL_TTL_SECONDS", "1800") or "1800"))
    except ValueError:
        return 1800


def _empty_state() -> dict[str, Any]:
    return {"approvals": {}, "by_permission": {}}


def read_state() -> dict[str, Any]:
    data = read_json(state_path(), _empty_state, validator=lambda value: isinstance(value, dict))
    if not isinstance(data.get("approvals"), dict):
        data["approvals"] = {}
    if not isinstance(data.get("by_permission"), dict):
        data["by_permission"] = {}
    return data


def write_state(data: dict[str, Any]) -> None:
    write_json(state_path(), redact(data))


def scope(open_id: str, chat_id: str) -> str:
    return f"{open_id}|{chat_id}"


def approval_id_for(permission_request_id: str) -> str:
    return "sp_" + hashlib.sha1(permission_request_id.encode("utf-8", errors="replace")).hexdigest()[:16]


def metadata_preview(metadata: Any) -> str:
    if metadata in (None, {}, []):
        return ""
    try:
        text = json.dumps(redact(metadata), ensure_ascii=False, sort_keys=True)
    except (TypeError, ValueError):
        text = str(redact(metadata))
    return text[:METADATA_PREVIEW_LIMIT]


def patterns_of(request: dict[str, Any]) -> list[str]:
    raw_values = request.get("patterns")
    if not isinstance(raw_values, list):
        return []
    values: list[Any] = raw_values
    return [str(item) for item in values if str(item or "").strip()][:24]


def is_sensitive_approval(record: dict[str, Any]) -> tuple[bool, str]:
    patterns = [str(item) for item in (record.get("patterns") or []) if str(item or "").strip()]
    metadata_text = str(record.get("metadata_preview") or "")
    candidates = list(patterns)
    candidates.extend(extract_paths(metadata_text))
    for candidate in candidates:
        base = candidate.rstrip("*?").rstrip("/\\") or candidate
        if is_sensitive_path(candidate) or is_sensitive_path(base):
            return True, f"sensitive path pattern: {candidate}"
    return False, ""


def _expire_record(record: dict[str, Any], now: int) -> bool:
    if record.get("status") == "waiting" and int(record.get("expires_at") or 0) <= now:
        record.update(status="expired", resolution=RESPONSE_REJECT, resolution_reason="ttl_expired", updated_at=now)
        return True
    return False


def create_or_get_approval(
    request: dict[str, Any],
    open_id: str,
    chat_id: str,
    message_id: str = "",
    session_name: str = "",
) -> tuple[dict[str, Any], bool]:
    permission_request_id = str(request.get("id") or "")
    session_id = str(request.get("sessionID") or "")
    if not permission_request_id or not session_id:
        raise ValueError("permission request requires id and sessionID")
    approval_id = approval_id_for(permission_request_id)
    created = False
    result: dict[str, Any] = {}
    now = int(time.time())

    def update(current: dict[str, Any]) -> None:
        nonlocal created, result
        approvals = current.setdefault("approvals", {})
        by_permission = current.setdefault("by_permission", {})
        existing = approvals.get(approval_id) if isinstance(approvals.get(approval_id), dict) else None
        if existing is not None:
            _expire_record(existing, now)
            if existing.get("status") in {"waiting", "approved"}:
                result = dict(existing)
                created = False
                return
        record = {
            "approval_id": approval_id,
            "permission_request_id": permission_request_id,
            "session_id": session_id,
            "session_name": session_name,
            "permission": str(request.get("permission") or "unknown"),
            "patterns": patterns_of(request),
            "metadata_preview": metadata_preview(request.get("metadata")),
            "always_options": [str(item) for item in (request.get("always") or []) if str(item or "").strip()][:8],
            "scope": scope(open_id, chat_id),
            "open_id": open_id,
            "chat_id": chat_id,
            "message_id": message_id,
            "status": "waiting",
            "resolution": None,
            "resolution_reason": None,
            "created_at": now,
            "updated_at": now,
            "expires_at": now + approval_ttl_seconds(),
            "consumed_at": None,
            "card_delivery": None,
        }
        approvals[approval_id] = record
        by_permission[permission_request_id] = approval_id
        result = dict(record)
        created = True

    update_json(state_path(), _empty_state, update, validator=lambda value: isinstance(value, dict))
    return result, created


def get_approval(approval_id: str) -> dict[str, Any] | None:
    with path_lock(state_path()):
        data = read_state()
        record = data.get("approvals", {}).get(approval_id)
        if not isinstance(record, dict):
            return None
        if _expire_record(record, int(time.time())):
            write_state(data)
        return dict(record)


def approval_for_permission(permission_request_id: str) -> dict[str, Any] | None:
    with path_lock(state_path()):
        data = read_state()
        approval_id = data.get("by_permission", {}).get(permission_request_id)
        record = data.get("approvals", {}).get(approval_id) if approval_id else None
        if not isinstance(record, dict):
            return None
        if _expire_record(record, int(time.time())):
            write_state(data)
        return dict(record)


def _decision(approval_id: str, open_id: str, chat_id: str, response: str, reason: str) -> dict[str, Any]:
    if response not in _VALID_RESPONSES:
        return {"ok": False, "error": f"invalid response: {response}"}
    with path_lock(state_path()):
        data = read_state()
        record = data.get("approvals", {}).get(approval_id)
        if not isinstance(record, dict):
            return {"ok": False, "error": "approval request not found"}
        if _expire_record(record, int(time.time())):
            write_state(data)
        if record.get("scope") != scope(open_id, chat_id):
            return {"ok": False, "error": "scope mismatch"}
        if record.get("status") != "waiting":
            return {"ok": False, "error": f"approval already finalized: {record.get('status')}"}
        now = int(time.time())
        record.update(
            status="approved" if response in {RESPONSE_ONCE, RESPONSE_ALWAYS} else "rejected",
            resolution=response,
            resolution_reason=reason,
            decided_at=now,
            updated_at=now,
        )
        write_state(data)
        return {"ok": True, "approval": dict(record)}


def allow_approval(approval_id: str, open_id: str, chat_id: str, mode: str = RESPONSE_ONCE) -> dict[str, Any]:
    response = RESPONSE_ALWAYS if mode == RESPONSE_ALWAYS else RESPONSE_ONCE
    return _decision(approval_id, open_id, chat_id, response, "feishu_card_action")


def reject_approval(approval_id: str, open_id: str, chat_id: str) -> dict[str, Any]:
    return _decision(approval_id, open_id, chat_id, RESPONSE_REJECT, "feishu_card_action")


def decide_without_card(approval_id: str, response: str, reason: str) -> dict[str, Any]:
    """Resolve an approval without a Feishu click (sensitive auto-reject, channel unavailable)."""
    with path_lock(state_path()):
        data = read_state()
        record = data.get("approvals", {}).get(approval_id)
        if not isinstance(record, dict):
            return {"ok": False, "error": "approval request not found"}
        if record.get("status") != "waiting":
            return {"ok": False, "error": f"approval already finalized: {record.get('status')}"}
        if response not in _VALID_RESPONSES:
            return {"ok": False, "error": f"invalid response: {response}"}
        now = int(time.time())
        record.update(
            status="approved" if response in {RESPONSE_ONCE, RESPONSE_ALWAYS} else "rejected",
            resolution=response,
            resolution_reason=reason,
            decided_at=now,
            updated_at=now,
        )
        write_state(data)
        return {"ok": True, "approval": dict(record)}


def claim_reply(approval_id: str) -> str | None:
    """Return the opencode reply for a decided approval exactly once.

    Waiting-but-expired approvals are resolved to reject on claim so the
    adapter loop always gets a fail-closed answer.
    """
    with path_lock(state_path()):
        data = read_state()
        record = data.get("approvals", {}).get(approval_id)
        if not isinstance(record, dict):
            return None
        now = int(time.time())
        _expire_record(record, now)
        if record.get("status") == "consumed":
            write_state(data)
            return None
        if record.get("status") == "waiting":
            write_state(data)
            return None
        response = record.get("resolution") if record.get("resolution") in _VALID_RESPONSES else RESPONSE_REJECT
        record.update(status="consumed", consumed_at=now, updated_at=now)
        write_state(data)
        return str(response)


def expire_now() -> list[dict[str, Any]]:
    expired: list[dict[str, Any]] = []

    def update(current: dict[str, Any]) -> None:
        now = int(time.time())
        for record in current.get("approvals", {}).values():
            if isinstance(record, dict) and _expire_record(record, now):
                expired.append(dict(record))

    update_json(state_path(), _empty_state, update, validator=lambda value: isinstance(value, dict))
    return expired


def waiting_approvals(open_id: str = "", chat_id: str = "") -> list[dict[str, Any]]:
    now = int(time.time())
    result: list[dict[str, Any]] = []

    def update(current: dict[str, Any]) -> dict[str, Any] | None:
        changed = False
        for record in current.get("approvals", {}).values():
            if not isinstance(record, dict):
                continue
            if _expire_record(record, now):
                changed = True
            if record.get("status") == "waiting":
                if open_id and record.get("open_id") not in {"", open_id}:
                    continue
                if chat_id and record.get("chat_id") not in {"", chat_id}:
                    continue
                result.append(dict(record))
        if not changed:
            return None
        return current

    update_json(state_path(), _empty_state, update, validator=lambda value: isinstance(value, dict))
    result.sort(key=lambda item: int(item.get("created_at") or 0))
    return result


def approvals_for_session(session_id: str) -> list[dict[str, Any]]:
    data = read_state()
    records = [
        dict(record)
        for record in data.get("approvals", {}).values()
        if isinstance(record, dict) and str(record.get("session_id") or "") == session_id
    ]
    records.sort(key=lambda item: int(item.get("created_at") or 0))
    return records


def _path_pattern_matches(value: str, pattern: str) -> bool:
    normalized_value = value.replace("/", "\\").lower()
    normalized_pattern = pattern.replace("/", "\\").lower()
    # OpenCode's `always` values are directory prefixes ending in `*` (for
    # example `D:\\workspace\\*`) and are intended to cover that subtree.
    # Treat a trailing wildcard as recursive; sensitive paths are rejected
    # before inheritance, so this cannot widen access to credentials.
    for suffix in ("\\**", "\\*"):
        if normalized_pattern.endswith(suffix):
            prefix = normalized_pattern[: -len(suffix) + 1]
            return len(normalized_value) > len(prefix) and normalized_value.startswith(prefix)
    expression = re.escape(normalized_pattern)
    expression = expression.replace(r"\*\*", ".*")
    expression = expression.replace(r"\*", r"[^\\]*")
    expression = expression.replace(r"\?", r"[^\\]")
    return re.fullmatch(expression, normalized_value) is not None


def has_always_approval_for_session(
    session_id: str,
    permission: str = "",
    patterns: list[str] | None = None,
    open_id: str = "",
    chat_id: str = "",
) -> bool:
    """Return whether a session has an active Feishu "always" decision.

    The OpenCode server creates child sessions for sub-tasks. The server's
    own always decision is scoped to the original session, so the bridge must
    explicitly carry that decision to descendants before showing another card.
    """
    wanted_permission = str(permission or "")
    wanted_patterns = [str(item) for item in (patterns or []) if str(item or "").strip()]
    if is_sensitive_approval({"patterns": wanted_patterns})[0]:
        return False
    now = int(time.time())
    data = read_state()
    for record in data.get("approvals", {}).values():
        if not isinstance(record, dict):
            continue
        if record.get("session_id") != session_id:
            continue
        if open_id and str(record.get("open_id") or "") != open_id:
            continue
        if chat_id and str(record.get("chat_id") or "") != chat_id:
            continue
        if record.get("resolution") != RESPONSE_ALWAYS:
            continue
        if int(record.get("expires_at") or 0) <= now:
            continue
        if wanted_permission and str(record.get("permission") or "") != wanted_permission:
            continue
        allowed_patterns = [
            str(item) for item in (record.get("always_options") or record.get("patterns") or [])
            if str(item or "").strip()
        ]
        if not allowed_patterns:
            continue
        if wanted_patterns and not all(
            any(_path_pattern_matches(item, allowed) for allowed in allowed_patterns)
            for item in wanted_patterns
        ):
            continue
        return True
    return False


def record_card_delivery(approval_id: str, delivery: dict[str, Any]) -> None:
    def update(current: dict[str, Any]) -> None:
        record = current.get("approvals", {}).get(approval_id)
        if isinstance(record, dict):
            record["card_delivery"] = delivery
            record["updated_at"] = int(time.time())

    update_json(state_path(), _empty_state, update, validator=lambda value: isinstance(value, dict))


def announce_approval(approval: dict[str, Any]) -> dict[str, Any]:
    approval_id = str(approval.get("approval_id") or "")
    if _CARD_DELIVERER is None:
        delivery = {"ok": False, "error": "approval channel unavailable"}
    else:
        try:
            delivery = _CARD_DELIVERER(dict(approval))
        except Exception as exc:  # noqa: BLE001
            delivery = {"ok": False, "error": str(exc)}
    if not isinstance(delivery, dict):
        delivery = {"ok": False, "error": "deliverer returned non-dict"}
    record_card_delivery(approval_id, delivery)
    return delivery


def notify_resolution(approval: dict[str, Any], reason: str) -> None:
    if _RESOLUTION_NOTIFIER is None:
        return
    try:
        _RESOLUTION_NOTIFIER(dict(approval), reason)
    except Exception:  # noqa: BLE001
        pass


def reject_session_approvals(session_id: str, reason: str) -> list[str]:
    """Reject every waiting approval of a session (used by stop/abort). Returns claimed approval ids."""
    rejected: list[str] = []
    for record in approvals_for_session(session_id):
        if record.get("status") != "waiting":
            continue
        outcome = decide_without_card(str(record.get("approval_id") or ""), RESPONSE_REJECT, reason)
        if outcome.get("ok"):
            rejected.append(str(record.get("approval_id") or ""))
    return rejected
