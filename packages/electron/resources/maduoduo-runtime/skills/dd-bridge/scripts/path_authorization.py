#!/usr/bin/env python3
"""Path preflight and Feishu approval state for headless tasks."""

from __future__ import annotations

import hashlib
import os
import platform
import re
import shutil
import stat
import time
from pathlib import Path
from typing import Any

from bridge_config import env, load_config, redact
from state_store import path_lock, read_json, update_json, write_json


WINDOWS_PATH_RE = re.compile(r"[A-Za-z]:\\[^\r\n`\"'<>|]+")
POSIX_SEGMENT = r"[^\s`\"'<>|，。；;、,)\]\}）】]+"
POSIX_PATH_RE = re.compile(rf"(?:~(?:/{POSIX_SEGMENT})*|/(?:Users|Volumes|tmp|data|home|root|mnt|opt|var)(?:/{POSIX_SEGMENT})+)")
DEFAULT_TTL_SECONDS = 7200
MAX_COPY_FILE_BYTES = 20 * 1024 * 1024
MAX_COPY_FILES = 20
MAX_COPY_TOTAL_BYTES = 50 * 1024 * 1024


def guard_enabled() -> bool:
    return env("DD_BRIDGE_PATH_GUARD_ENABLED", "true").strip().lower() in {"1", "true", "yes", "on"}


def state_root() -> Path:
    root = Path(load_config()["bridge"]["state_dir"]) / "dd-controller"
    root.mkdir(parents=True, exist_ok=True)
    return root


def state_path() -> Path:
    return state_root() / "path_authorizations.json"


def copy_root() -> Path:
    root = default_workspace_root() / "dd-bridge" / "authorized_inputs"
    root.mkdir(parents=True, exist_ok=True)
    return root


def default_workspace_root() -> Path:
    configured = env("MADUODUO_WORKSPACE", "").strip()
    if configured:
        root = Path(configured).expanduser()
        if not root.is_absolute():
            raise ValueError("MADUODUO_WORKSPACE must be an absolute path")
        return root
    system = platform.system()
    if system == "Linux":
        opencode_working_dir = env("OPENCODE_WORKING_DIR", "")
        if opencode_working_dir:
            return Path(opencode_working_dir).expanduser()
        return Path("/data/dd-bridge/workspaces") if Path("/data").exists() else Path.home() / "maduoduo-workspace"
    return Path.home() / "Maduoduo-workspace"


def workspace_roots() -> list[Path]:
    roots = [default_workspace_root()]
    extra = env("DD_BRIDGE_ALLOWED_PATH_ROOTS", "")
    for item in extra.split(os.pathsep):
        if not item.strip():
            continue
        root = Path(item.strip()).expanduser()
        if not root.is_absolute():
            raise ValueError("DD_BRIDGE_ALLOWED_PATH_ROOTS entries must be absolute paths")
        roots.append(root)
    return roots


def read_state() -> dict[str, Any]:
    return _read_state_unlocked()


def _read_state_unlocked() -> dict[str, Any]:
    data = read_json(state_path(), lambda: {"requests": {}, "grants": []}, validator=lambda value: isinstance(value, dict))
    data.setdefault("requests", {})
    data.setdefault("grants", [])
    if not isinstance(data["requests"], dict):
        data["requests"] = {}
    if not isinstance(data["grants"], list):
        data["grants"] = []
    return data


def write_state(data: dict[str, Any]) -> None:
    write_json(state_path(), redact(data))


def normalize_path_text(path: str) -> str:
    value = path.strip().strip("`\"'，。；;,.、)]}）】")
    return value.rstrip()


def extract_paths(text: str) -> list[str]:
    paths: list[str] = []
    seen: set[str] = set()
    for match in [*WINDOWS_PATH_RE.findall(text), *POSIX_PATH_RE.findall(text)]:
        candidate = normalize_path_text(match)
        if candidate.startswith("~"):
            candidate = str(Path(candidate).expanduser())
        if candidate and candidate.lower() not in seen:
            seen.add(candidate.lower())
            paths.append(candidate)
    return paths


def extract_windows_paths(text: str) -> list[str]:
    return extract_paths(text)


def is_under(path: str, root: Path) -> bool:
    try:
        Path(path).resolve().relative_to(root.resolve())
        return True
    except (OSError, ValueError):
        return False


def is_workspace_path(path: str) -> bool:
    return any(is_under(path, root) for root in workspace_roots())


def is_sensitive_path(path: str) -> bool:
    values = [path]
    try:
        values.append(str(Path(path).resolve()))
    except OSError:
        pass
    sensitive_parts = [
        "\\.ssh",
        "\\appdata\\",
        "\\library\\keychains",
        "\\library\\application support",
        "\\credentials",
        "\\token",
        "\\.env",
        "\\etc\\shadow",
        "\\etc\\sudoers",
        "\\root\\.config\\opencode\\opencode.json",
        "\\dd-bridge\\config",
    ]
    return any(part in value.lower().replace("/", "\\") for value in values for part in sensitive_parts)


def path_info(path: str) -> dict[str, Any]:
    exists = os.path.exists(path)
    readable = False
    kind = "missing"
    if exists:
        kind = "dir" if os.path.isdir(path) else "file"
        readable = os.access(path, os.R_OK)
    return {
        "path": path,
        "exists": exists,
        "kind": kind,
        "symlink": Path(path).is_symlink(),
        "readable": readable,
        "workspace_path": is_workspace_path(path),
        "sensitive": is_sensitive_path(path),
    }


def scope(open_id: str, chat_id: str) -> str:
    return f"{open_id}|{chat_id}"


def grant_matches(grant: dict[str, Any], path: str, open_id: str, chat_id: str, request_id: str = "", continuation_nonce: str = "") -> bool:
    if grant.get("scope") != scope(open_id, chat_id):
        return False
    if int(grant.get("expires_at") or 0) <= int(time.time()):
        return False
    if not request_id or grant.get("request_id") != request_id or grant.get("continuation_nonce") != continuation_nonce:
        return False
    if not grant.get("consumed"):
        return False
    granted_paths = grant.get("paths") if isinstance(grant.get("paths"), list) else [grant.get("path")]
    return any(
        granted_path and (path.lower() == str(granted_path).lower() or is_under(path, Path(str(granted_path))))
        for granted_path in granted_paths
    )


def has_grant(path: str, open_id: str, chat_id: str, request_id: str = "", continuation_nonce: str = "", data: dict[str, Any] | None = None) -> bool:
    current = data if data is not None else read_state()
    return any(grant_matches(grant, path, open_id, chat_id, request_id, continuation_nonce) for grant in current.get("grants", []) if isinstance(grant, dict))


def request_id_for(text: str, open_id: str, chat_id: str) -> str:
    raw = f"{open_id}\n{chat_id}\n{text}\n{time.time()}".encode("utf-8", errors="replace")
    return "pa_" + hashlib.sha1(raw).hexdigest()[:16]


def preflight(
    text: str,
    open_id: str,
    chat_id: str,
    message_id: str = "",
    *,
    create_request: bool = True,
    authorization_request_id: str = "",
    continuation_nonce: str = "",
) -> dict[str, Any] | None:
    if not guard_enabled():
        return None
    paths = extract_windows_paths(text)
    if not paths:
        return None
    data = read_state()
    blocked = []
    for path in paths:
        info = path_info(path)
        if info["sensitive"] or not info["exists"] or not info["readable"]:
            blocked.append(info)
            continue
        if info["workspace_path"]:
            continue
        if has_grant(path, open_id, chat_id, authorization_request_id, continuation_nonce, data):
            continue
        blocked.append(info)
    if not blocked:
        return None
    if not create_request:
        return {"request_id": authorization_request_id, "paths": blocked, "status": "blocked"}
    rid = request_id_for(text, open_id, chat_id)
    request = {
        "request_id": rid,
        "scope": scope(open_id, chat_id),
        "open_id": open_id,
        "chat_id": chat_id,
        "message_id": message_id,
        "text": text,
        "paths": blocked,
        "status": "pending",
        "created_at": int(time.time()),
        "expires_at": int(time.time()) + DEFAULT_TTL_SECONDS,
    }

    def add_request(current: dict[str, Any]) -> None:
        if not isinstance(current.get("requests"), dict):
            current["requests"] = {}
        if not isinstance(current.get("grants"), list):
            current["grants"] = []
        current["requests"][rid] = request

    update_json(state_path(), lambda: {"requests": {}, "grants": []}, add_request, validator=lambda value: isinstance(value, dict))
    return request


def get_request(request_id: str) -> dict[str, Any] | None:
    with path_lock(state_path()):
        data = _read_state_unlocked()
        request = data.get("requests", {}).get(request_id)
        if not isinstance(request, dict):
            return None
        if request.get("status") in {"pending", "allowed", "copied"} and int(request.get("expires_at") or 0) <= int(time.time()):
            request.update(status="expired", updated_at=int(time.time()))
            write_state(data)
        return dict(request)


def update_request(request_id: str, **values: Any) -> dict[str, Any] | None:
    with path_lock(state_path()):
        data = _read_state_unlocked()
        request = data.get("requests", {}).get(request_id)
        if not isinstance(request, dict):
            return None
        request.update(values)
        request["updated_at"] = int(time.time())
        data["requests"][request_id] = request
        write_state(data)
        return dict(request)


def _pending_request(data: dict[str, Any], request_id: str, open_id: str, chat_id: str) -> tuple[dict[str, Any] | None, str]:
    request = data.get("requests", {}).get(request_id)
    if not isinstance(request, dict):
        return None, "request not found"
    if request.get("scope") != scope(open_id, chat_id):
        return None, "scope mismatch"
    now = int(time.time())
    if int(request.get("expires_at") or 0) <= now:
        request.update(status="expired", updated_at=now)
        write_state(data)
        return None, "request expired"
    if request.get("status") != "pending":
        return None, "request already finalized"
    return request, ""


def allow_request_once(request_id: str, open_id: str, chat_id: str) -> dict[str, Any]:
    with path_lock(state_path()):
        data = _read_state_unlocked()
        request, error = _pending_request(data, request_id, open_id, chat_id)
        if not request:
            return {"ok": False, "error": error}
        now = int(time.time())
        paths = [str((info or {}).get("path") or "") for info in request.get("paths", [])]
        if not paths or any(not path or is_sensitive_path(path) for path in paths):
            return {"ok": False, "error": "request contains sensitive or invalid paths"}
        grants = data.get("grants", []) if isinstance(data.get("grants"), list) else []
        grants.append({"scope": scope(open_id, chat_id), "paths": paths, "mode": "read_once", "created_at": now, "expires_at": int(request["expires_at"]), "request_id": request_id, "consumed": False})
        data["grants"] = grants
        request.update(status="allowed", updated_at=now)
        write_state(data)
        return {"ok": True, "request": dict(request)}


def deny_request(request_id: str, open_id: str, chat_id: str) -> dict[str, Any]:
    with path_lock(state_path()):
        data = _read_state_unlocked()
        request, error = _pending_request(data, request_id, open_id, chat_id)
        if not request:
            return {"ok": False, "error": error}
        now = int(time.time())
        request.update(status="denied", denied_at=now, updated_at=now)
        write_state(data)
        return {"ok": True, "request": dict(request)}


def copy_request_to_workspace(request_id: str, open_id: str, chat_id: str) -> dict[str, Any]:
    with path_lock(state_path()):
        data = _read_state_unlocked()
        request, error = _pending_request(data, request_id, open_id, chat_id)
        if not request:
            return {"ok": False, "error": error}
        infos = request.get("paths", []) if isinstance(request.get("paths"), list) else []
        if not infos or len(infos) > MAX_COPY_FILES:
            return {"ok": False, "error": f"copy requires 1-{MAX_COPY_FILES} regular files"}
        sources: list[tuple[str, Path, int]] = []
        total_size = 0
        for info in infos:
            path = str((info or {}).get("path") or "")
            try:
                source_stat = os.lstat(path)
            except OSError:
                return {"ok": False, "error": f"missing or unreadable source: {path}"}
            if not path or is_sensitive_path(path) or stat.S_ISLNK(source_stat.st_mode) or not stat.S_ISREG(source_stat.st_mode):
                return {"ok": False, "error": f"copy supports non-sensitive regular files only: {path}"}
            if source_stat.st_size > MAX_COPY_FILE_BYTES:
                return {"ok": False, "error": f"file exceeds 20 MB limit: {path}"}
            total_size += source_stat.st_size
            if total_size > MAX_COPY_TOTAL_BYTES:
                return {"ok": False, "error": "files exceed 50 MB total limit"}
            sources.append((path, Path(path), source_stat.st_size))

        dest_dir = copy_root() / request_id
        dest_dir.mkdir(parents=True, exist_ok=True)
        replacements: dict[str, str] = {}
        copied: list[dict[str, Any]] = []
        try:
            for path, src, expected_size in sources:
                suffix = 0
                while True:
                    name = src.name if suffix == 0 else f"{src.stem}_{suffix}{src.suffix}"
                    dst = dest_dir / name
                    try:
                        target = dst.open("xb")
                    except FileExistsError:
                        suffix += 1
                        continue
                    try:
                        flags = os.O_RDONLY | getattr(os, "O_BINARY", 0) | getattr(os, "O_NOFOLLOW", 0)
                        descriptor = os.open(src, flags)
                        try:
                            opened_stat = os.fstat(descriptor)
                            if not stat.S_ISREG(opened_stat.st_mode) or (opened_stat.st_dev, opened_stat.st_ino) != (os.lstat(src).st_dev, os.lstat(src).st_ino):
                                raise OSError(f"source changed while opening: {path}")
                            with os.fdopen(descriptor, "rb") as source:
                                descriptor = -1
                                shutil.copyfileobj(source, target)
                        finally:
                            if descriptor >= 0:
                                os.close(descriptor)
                        break
                    except OSError:
                        target.close()
                        dst.unlink(missing_ok=True)
                        raise
                    finally:
                        target.close()
                if dst.stat().st_size != expected_size:
                    dst.unlink(missing_ok=True)
                    raise OSError(f"source changed while copying: {path}")
                replacements[path] = str(dst)
                copied.append({"source": path, "destination": str(dst), "ok": True})
        except OSError as exc:
            copied.append({"source": path, "ok": False, "error": str(exc)})
            now = int(time.time())
            request.update(status="copy_failed", copied=copied, copy_error=str(exc), updated_at=now)
            write_state(data)
            return {"ok": False, "error": f"copy failed: {exc}", "request": dict(request), "copied": copied}

        new_text = str(request.get("text") or "")
        for old, new in replacements.items():
            new_text = new_text.replace(old, new)
        now = int(time.time())
        request.update(status="copied", copied=copied, copied_text=new_text, copied_at=now, updated_at=now)
        write_state(data)
        return {"ok": True, "request": dict(request), "copied": copied, "text": new_text}


def claim_request_continuation(request_id: str, action_name: str) -> dict[str, Any]:
    with path_lock(state_path()):
        data = _read_state_unlocked()
        request = data.get("requests", {}).get(request_id)
        if not isinstance(request, dict):
            return {"ok": False, "error": "request not found"}
        now = int(time.time())
        if int(request.get("expires_at") or 0) <= now:
            request.update(status="expired", updated_at=now)
            write_state(data)
            return {"ok": False, "error": "request expired"}
        if action_name not in {"allow_read_once", "copy_to_workspace"}:
            return {"ok": False, "error": "invalid continuation action"}
        expected_status = "allowed" if action_name == "allow_read_once" else "copied"
        if request.get("status") != expected_status:
            return {"ok": False, "error": "request already consumed or finalized"}
        continuation_nonce = ""
        if action_name == "allow_read_once":
            grant = next((item for item in data.get("grants", []) if isinstance(item, dict) and item.get("request_id") == request_id and not item.get("consumed")), None)
            if not grant:
                return {"ok": False, "error": "read-once grant unavailable"}
            continuation_nonce = hashlib.sha256(f"{request_id}\n{time.time_ns()}".encode()).hexdigest()
            grant.update(consumed=True, consumed_at=now, continuation_nonce=continuation_nonce)
        elif not request.get("copied") or any(not item.get("ok") for item in request.get("copied", [])):
            return {"ok": False, "error": "copy did not complete successfully"}
        request.update(status="continuing", continuation_action=action_name, continuation_started_at=now, updated_at=now)
        write_state(data)
        return {"ok": True, "request": dict(request), "text": str(request.get("copied_text") if action_name == "copy_to_workspace" else request.get("text") or ""), "continuation_nonce": continuation_nonce}


def finalize_request(request_id: str, ok: bool, error: str = "") -> dict[str, Any] | None:
    with path_lock(state_path()):
        data = _read_state_unlocked()
        request = data.get("requests", {}).get(request_id)
        if not isinstance(request, dict) or request.get("status") != "continuing":
            return None
        now = int(time.time())
        request.update(status="finalized", finalized_at=now, continuation_ok=bool(ok), continuation_error=error, updated_at=now)
        write_state(data)
        return dict(request)
