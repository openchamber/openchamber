#!/usr/bin/env python3
"""OpenCode control adapter interface and mock implementation."""

from __future__ import annotations

import json
import os
import platform
import re
import signal
import shutil
import sqlite3
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import copy
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

from bridge_config import env, env_or_config, load_config, load_json_config

import server_permission


_ACTIVE_RUNS_LOCK = threading.RLock()
_SESSION_CACHE_LOCK = threading.RLock()
_DESKTOP_SESSION_CACHE: dict[tuple[str, str], tuple[float, list[dict[str, Any]]]] = {}
_EXPORT_CACHE: OrderedDict[tuple[str, str, bool], tuple[float, dict[str, Any]]] = OrderedDict()
_DESKTOP_SESSION_CACHE_SECONDS = 2.0
_EXPORT_CACHE_SECONDS = 5.0
_EXPORT_CACHE_MAX_ENTRIES = 32

_REQUEST_SCOPE = threading.local()


def set_request_scope(open_id: str = "", chat_id: str = "") -> None:
    _REQUEST_SCOPE.value = (open_id or "", chat_id or "")


def _request_scope() -> tuple[str, str]:
    value = getattr(_REQUEST_SCOPE, "value", None)
    if isinstance(value, tuple) and len(value) == 2:
        return str(value[0] or ""), str(value[1] or "")
    return "", ""


def server_execution_mode() -> str:
    mode = env_or_config("DD_BRIDGE_SERVER_EXECUTION", load_json_config(), "bridge", "server_execution", "serverExecution", default="auto")
    mode = str(mode or "auto").strip().lower()
    return mode if mode in {"auto", "server", "cli"} else "auto"


def _permission_poll_seconds() -> float:
    try:
        return max(1.0, float(env("DD_BRIDGE_PERMISSION_POLL_SECONDS", "2") or "2"))
    except ValueError:
        return 2.0


def _server_progress_interval_seconds() -> int:
    configured = _parse_int(env("DD_BRIDGE_SERVER_PROGRESS_INTERVAL_SECONDS", "30"))
    return max(5, configured if configured and configured > 0 else 30)


def _server_stall_timeout_seconds() -> int:
    configured = _parse_int(env("DD_BRIDGE_SERVER_STALL_TIMEOUT_SECONDS", "3600"))
    return max(60, configured if configured and configured > 0 else 3600)


def _invalidate_session_caches(session_id: str = "") -> None:
    with _SESSION_CACHE_LOCK:
        _DESKTOP_SESSION_CACHE.clear()
        if session_id:
            for key in [item for item in _EXPORT_CACHE if item[1] == session_id]:
                _EXPORT_CACHE.pop(key, None)
        else:
            _EXPORT_CACHE.clear()


def _state_dir() -> Path:
    path = Path(load_config()["bridge"]["state_dir"]) / "opencode-control"
    path.mkdir(parents=True, exist_ok=True)
    return path


def _server_url() -> str:
    return (env("OPENCODE_SERVER_URL") or "http://127.0.0.1:4096").rstrip("/")


def _is_loopback_hostname(hostname: str | None) -> bool:
    return bool(hostname and hostname.lower() in {"localhost", "127.0.0.1", "::1"})


def _validate_opencode_server_url(url: str) -> str | None:
    parts = urllib.parse.urlsplit(url)
    if parts.scheme not in {"http", "https"} or not parts.hostname or parts.username or parts.password:
        return "OPENCODE_SERVER_URL must be an HTTP(S) URL without embedded credentials"
    if _is_loopback_hostname(parts.hostname):
        return None
    allow_remote = env("DD_BRIDGE_ALLOW_REMOTE_OPENCODE_SERVER", "false").strip().lower() in {"1", "true", "yes", "on"}
    if not allow_remote:
        return "OPENCODE_SERVER_URL must use localhost, 127.0.0.1, or ::1"
    if parts.scheme != "https":
        return "remote OPENCODE_SERVER_URL requires HTTPS"
    return None


def _openchamber_config_dirs() -> list[Path]:
    configured = env("OPENCHAMBER_DATA_DIR")
    if configured:
        return [Path(configured).expanduser()]
    candidates = [Path.home() / ".config" / "openchamber"]
    if platform.system() == "Windows":
        for root in (os.environ.get("APPDATA"), os.environ.get("LOCALAPPDATA")):
            if root:
                candidates.append(Path(root) / "openchamber")
    return _dedupe_paths(candidates)


def _openchamber_config_dir() -> Path:
    for path in _openchamber_config_dirs():
        if (path / "settings.json").exists() or (path / "sessions-directories.json").exists():
            return path
    return _openchamber_config_dirs()[0]


def _dedupe_paths(paths: list[Path]) -> list[Path]:
    seen: set[str] = set()
    unique: list[Path] = []
    for path in paths:
        key = str(path.expanduser())
        if key in seen:
            continue
        seen.add(key)
        unique.append(path.expanduser())
    return unique


def _read_json_object(path: Path) -> dict[str, Any]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    return data if isinstance(data, dict) else {}


def _openchamber_active_directory() -> str:
    settings: dict[str, Any] = {}
    for config_dir in _openchamber_config_dirs():
        settings = _read_json_object(config_dir / "settings.json")
        if settings:
            break
    active_project_id = str(settings.get("activeProjectId") or "")
    projects = settings.get("projects") if isinstance(settings.get("projects"), list) else []
    for project in projects:
        if isinstance(project, dict) and str(project.get("id") or "") == active_project_id:
            path = str(project.get("path") or "").strip()
            if path:
                return path
    for key in ("lastDirectory", "homeDirectory"):
        path = str(settings.get(key) or "").strip()
        if path:
            return path
    return str(Path.home())


def _openchamber_local_url() -> str:
    configured = env("OPENCHAMBER_LOCAL_URL")
    if configured:
        return configured.rstrip("/")
    for config_dir in _openchamber_config_dirs():
        settings = _read_json_object(config_dir / "settings.json")
        port = settings.get("desktopLocalPort")
        if isinstance(port, int) and 0 < port < 65536:
            return f"http://127.0.0.1:{port}"
    return "http://127.0.0.1:57123"


def _new_session_directory(template_session: dict[str, Any] | None = None) -> str:
    workspace = str((template_session or {}).get("workspace") or "").strip()
    if workspace and workspace != "unknown" and workspace != "/":
        return workspace
    directory = env("DD_BRIDGE_NEW_SESSION_DIRECTORY") or env("OPENCODE_WORKING_DIR") or _openchamber_active_directory()
    if not directory or directory == "/":
        return str(Path.home())
    return str(Path(directory).expanduser())


def session_discovery_directories() -> list[str]:
    configured = load_config().get("bridge", {}).get("session_directories", [])
    candidates = configured if isinstance(configured, list) and configured else [
        env("DD_BRIDGE_NEW_SESSION_DIRECTORY"),
        env("OPENCODE_WORKING_DIR"),
        _openchamber_active_directory(),
    ]
    return _dedupe_strings([str(Path(item).expanduser().absolute()) for item in candidates if str(item or "").strip()])


def _opencode_db_path() -> Path:
    configured = env("OPENCODE_DB_PATH")
    if configured:
        return Path(configured).expanduser()
    for path in _opencode_db_candidates():
        if path.exists():
            return path
    return _opencode_db_candidates()[0]


def _opencode_db_candidates() -> list[Path]:
    candidates: list[Path] = []
    xdg_data_home = os.environ.get("XDG_DATA_HOME")
    if xdg_data_home:
        candidates.append(Path(xdg_data_home) / "opencode" / "opencode.db")
    candidates.append(Path.home() / ".local" / "share" / "opencode" / "opencode.db")
    if platform.system() == "Windows":
        for root in (os.environ.get("LOCALAPPDATA"), os.environ.get("APPDATA")):
            if root:
                candidates.append(Path(root) / "opencode" / "opencode.db")
        candidates.append(Path.home() / "AppData" / "Local" / "opencode" / "opencode.db")
        candidates.append(Path.home() / "AppData" / "Roaming" / "opencode" / "opencode.db")
    return _dedupe_paths(candidates)


def _session_directory(session_id: str) -> str:
    path = _opencode_db_path()
    if not path.exists():
        return ""
    try:
        con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
        row = con.execute("select directory from session where id=?", (session_id,)).fetchone()
    except sqlite3.Error:
        return ""
    finally:
        try:
            con.close()  # type: ignore[name-defined]
        except Exception:
            pass
    directory = str(row[0] if row and row[0] is not None else "").strip()
    if not directory or directory == "/":
        return ""
    return directory


def _active_runs_path() -> Path:
    return _state_dir() / "active_runs.json"


def _cancelled_runs_dir() -> Path:
    path = _state_dir() / "cancelled_runs"
    path.mkdir(parents=True, exist_ok=True)
    return path


def _load_active_runs() -> dict[str, Any]:
    path = _active_runs_path()
    if not path.exists():
        return {"sessions": {}}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {"sessions": {}}
    if not isinstance(data, dict):
        return {"sessions": {}}
    sessions = data.get("sessions")
    if not isinstance(sessions, dict):
        data["sessions"] = {}
    return data


def _save_active_runs(data: dict[str, Any]) -> None:
    path = _active_runs_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)


def _get_active_run(session_id: str) -> dict[str, Any] | None:
    data = _load_active_runs()
    item = data.get("sessions", {}).get(session_id)
    return item if isinstance(item, dict) else None


def _set_active_run(session_id: str, run: dict[str, Any]) -> None:
    data = _load_active_runs()
    sessions = data.setdefault("sessions", {})
    if isinstance(sessions, dict):
        sessions[session_id] = run
    _save_active_runs(data)


def _clear_active_run(session_id: str, run_id: str | None = None) -> None:
    data = _load_active_runs()
    sessions = data.setdefault("sessions", {})
    if not isinstance(sessions, dict):
        return
    current = sessions.get(session_id)
    if isinstance(current, dict) and (run_id is None or str(current.get("run_id")) == str(run_id)):
        sessions.pop(session_id, None)
        _save_active_runs(data)


def _touch_active_run(session_id: str, run_id: str, updates: dict[str, Any] | None = None) -> None:
    with _ACTIVE_RUNS_LOCK:
        data = _load_active_runs()
        sessions = data.setdefault("sessions", {})
        if not isinstance(sessions, dict):
            return
        current = sessions.get(session_id)
        if not isinstance(current, dict) or str(current.get("run_id")) != str(run_id):
            return
        current["updated_at"] = int(time.time())
        if updates:
            current.update(updates)
        _save_active_runs(data)


def _active_run_session_ids() -> list[str]:
    data = _load_active_runs()
    sessions = data.get("sessions") if isinstance(data.get("sessions"), dict) else {}
    return [str(session_id) for session_id in sessions.keys() if isinstance(session_id, str)]


def cancel_all_active_runs(open_id: str = "", chat_id: str = "") -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    adapter = OpenCodeCliAdapter()
    for session_id in _active_run_session_ids():
        try:
            results.append(adapter.cancel_run(session_id, open_id=open_id, chat_id=chat_id))
        except Exception as exc:  # noqa: BLE001
            results.append({"ok": False, "action": "cancel_run", "session_id": session_id, "error": str(exc)})
    return results


def _cancel_marker_path(run_id: str) -> Path:
    return _cancelled_runs_dir() / f"{run_id}.json"


def _write_cancel_marker(run: dict[str, Any], kill_result: dict[str, Any], open_id: str = "", chat_id: str = "") -> None:
    run_id = str(run.get("run_id") or "")
    if not run_id:
        return
    marker = {
        "run_id": run_id,
        "session_id": run.get("session_id"),
        "pid": run.get("pid"),
        "cancel_requested_at": int(time.time()),
        "open_id": open_id,
        "chat_id": chat_id,
        "reason": "user_stop",
        "method": kill_result.get("method"),
        "kill_ok": bool(kill_result.get("ok")),
        "kill_result": kill_result,
    }
    _cancel_marker_path(run_id).write_text(json.dumps(marker, ensure_ascii=False, indent=2), encoding="utf-8")


def _read_cancel_marker(run_id: str) -> dict[str, Any] | None:
    path = _cancel_marker_path(run_id)
    if not path.exists():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    except (OSError, json.JSONDecodeError):
        return None


def _remove_cancel_marker(run_id: str) -> None:
    try:
        _cancel_marker_path(run_id).unlink(missing_ok=True)
    except OSError:
        pass


def _pid_exists(pid: int) -> bool:
    if pid <= 0:
        return False
    if platform.system() == "Windows":
        try:
            completed = subprocess.run(["tasklist.exe", "/FI", f"PID eq {pid}", "/NH"], capture_output=True, text=True, timeout=5)
        except (OSError, subprocess.SubprocessError):
            return False
        return str(pid) in completed.stdout
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def _terminate_process_tree(pid: int) -> dict[str, Any]:
    if pid <= 0:
        return {"ok": False, "method": "unknown", "error": "invalid pid", "pid": pid}
    if platform.system() == "Windows":
        try:
            completed = subprocess.run(["taskkill.exe", "/PID", str(pid), "/T", "/F"], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=15)
        except Exception as exc:  # noqa: BLE001
            return {"ok": False, "method": "taskkill_tree", "pid": pid, "error": str(exc)}
        output = (completed.stdout.strip() or completed.stderr.strip())[:1200]
        return {"ok": completed.returncode == 0 or not _pid_exists(pid), "method": "taskkill_tree", "pid": pid, "exit_code": completed.returncode, "output": output}
    try:
        os.killpg(pid, signal.SIGTERM)
        deadline = time.time() + 2
        while time.time() < deadline:
            if not _pid_exists(pid):
                return {"ok": True, "method": "process_group_signal", "pid": pid, "signal": "SIGTERM"}
            time.sleep(0.1)
        os.killpg(pid, signal.SIGKILL)
        return {"ok": True, "method": "process_group_signal", "pid": pid, "signal": "SIGKILL"}
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "method": "process_group_signal", "pid": pid, "error": str(exc)}


class OpenCodeControlAdapter:
    """Stable interface used by the Feishu /dd controller."""

    name = "base"

    def list_sessions(self) -> list[dict[str, Any]]:
        raise NotImplementedError

    def get_session(self, session_id: str) -> dict[str, Any] | None:
        for session in self.list_sessions():
            if session.get("session_id") == session_id:
                return session
        return None

    def get_pending_sessions(self) -> list[dict[str, Any]]:
        return [session for session in self.list_sessions() if str(session.get("status")) in {"waiting_for_user", "waiting_for_approval"}]

    def send_input(self, session_id: str, text: str, model: str | None = None) -> dict[str, Any]:
        raise NotImplementedError

    def cancel_run(self, session_id: str, open_id: str = "", chat_id: str = "") -> dict[str, Any]:
        return {"ok": False, "action": "cancel_run", "adapter": self.name, "session_id": session_id, "error": "cancel unsupported by adapter"}

    def list_models(self) -> list[str]:
        return []

    def send_internal_command(self, session_id: str, command: str) -> dict[str, Any]:
        return self.send_input(session_id, command)

    def create_empty_session(self, title: str | None = None, template_session: dict[str, Any] | None = None) -> dict[str, Any]:
        return {"ok": False, "action": "new_empty_session", "adapter": self.name, "error": "session creation unsupported by adapter"}

    def switch_mode(self, session_id: str, mode: str) -> dict[str, Any]:
        if mode not in {"plan", "build"}:
            return {"ok": False, "error": f"unsupported mode: {mode}"}
        prompt = (
            "Switch to Plan mode. Do not edit files or make system changes. Analyze, inspect, and propose a plan only."
            if mode == "plan"
            else "Switch to Build mode. You may implement the approved plan, edit files, run verification, and report results."
        )
        result = self.send_input(session_id, prompt)
        result["mode_switch"] = "requested_via_text"
        result["requested_mode"] = mode
        return result

    def tail(self, session_id: str, lines: int = 20) -> dict[str, Any]:
        raise NotImplementedError

    def summary(self, session_id: str) -> dict[str, Any]:
        session = self.get_session(session_id)
        if not session:
            return {"ok": False, "error": "session not found", "session_id": session_id}
        return {"ok": True, "session": session, "summary": "summary unavailable in current adapter"}

    def server_health(self) -> dict[str, Any]:
        return {"ok": False, "available": False, "error": "server API unsupported by adapter"}

    def risk_sessions(self, limit: int = 8) -> list[dict[str, Any]]:
        sessions = self.list_sessions()
        return sorted(
            [item for item in sessions if item.get("context_usage_percent") is not None],
            key=lambda item: float(item.get("context_usage_percent") or 0),
            reverse=True,
        )[:max(limit, 1)]

    def rollover_session(self, session_id: str, title: str | None = None) -> dict[str, Any]:
        return {"ok": False, "error": "rollover unsupported by adapter", "session_id": session_id}

    def compact_session(self, session_id: str) -> dict[str, Any]:
        return {"ok": False, "error": "compact unsupported by adapter", "session_id": session_id}


class MockOpenCodeAdapter(OpenCodeControlAdapter):
    """File-backed mock adapter for validating /dd routing before native control exists."""

    name = "mock"

    def __init__(self) -> None:
        self.root = _state_dir()
        self.sessions_path = self.root / "mock_sessions.json"
        self.log_path = self.root / "mock_events.log"
        self._ensure_sessions()

    def _ensure_sessions(self) -> None:
        if self.sessions_path.exists():
            return
        cwd = str(Path.cwd())
        now = int(time.time())
        sessions = [
            {
                "session_id": "mock-session-1",
                "display_index": 1,
                "name": "mock 码多多 1",
                "workspace": cwd,
                "mode": "unknown",
                "status": "idle",
                "last_activity": now,
                "waiting_reason": "",
                "last_user_message": "",
                "last_assistant_message": "Mock adapter is ready.",
            }
        ]
        self._write_sessions(sessions)

    def _read_sessions(self) -> list[dict[str, Any]]:
        with self.sessions_path.open("r", encoding="utf-8") as handle:
            data = json.load(handle)
        return data if isinstance(data, list) else []

    def _write_sessions(self, sessions: list[dict[str, Any]]) -> None:
        with self.sessions_path.open("w", encoding="utf-8") as handle:
            json.dump(sessions, handle, ensure_ascii=False, indent=2)

    def _append_event(self, session_id: str, kind: str, text: str) -> None:
        event = {"ts": int(time.time()), "session_id": session_id, "kind": kind, "text": text}
        with self.log_path.open("a", encoding="utf-8") as handle:
            handle.write(json.dumps(event, ensure_ascii=False) + "\n")

    def list_sessions(self) -> list[dict[str, Any]]:
        return self._read_sessions()

    def send_input(self, session_id: str, text: str, model: str | None = None) -> dict[str, Any]:
        sessions = self._read_sessions()
        for session in sessions:
            if session.get("session_id") == session_id:
                session["last_activity"] = int(time.time())
                session["last_user_message"] = text
                if model:
                    session["model"] = model
                session["status"] = "idle"
                self._write_sessions(sessions)
                self._append_event(session_id, "input", text)
                result = {"ok": True, "adapter": self.name, "session_id": session_id, "sent": text}
                if model:
                    result["model_override"] = model
                return result
        return {"ok": False, "adapter": self.name, "error": "session not found", "session_id": session_id}

    def cancel_run(self, session_id: str, open_id: str = "", chat_id: str = "") -> dict[str, Any]:
        return {"ok": True, "action": "cancel_run", "adapter": self.name, "session_id": session_id, "status": "no_active_run", "note": "mock adapter has no active process"}

    def list_models(self) -> list[str]:
        return ["mock/mock-model"]

    def send_internal_command(self, session_id: str, command: str) -> dict[str, Any]:
        result = self.send_input(session_id, command)
        result["internal_command"] = command
        return result

    def create_empty_session(self, title: str | None = None, template_session: dict[str, Any] | None = None) -> dict[str, Any]:
        sessions = self._read_sessions()
        now = int(time.time())
        session_id = f"mock-session-{len(sessions) + 1}"
        session = {
            "session_id": session_id,
            "display_index": 1,
            "name": title or "新码多多",
            "workspace": (template_session or {}).get("workspace") or str(Path.cwd()),
            "mode": (template_session or {}).get("mode") or "unknown",
            "status": "idle",
            "last_activity": now,
            "waiting_reason": "",
            "last_user_message": "",
            "last_assistant_message": "Mock empty session is ready.",
        }
        sessions.insert(0, session)
        for index, item in enumerate(sessions, start=1):
            item["display_index"] = index
        self._write_sessions(sessions)
        return {
            "ok": True,
            "action": "new_empty_session",
            "method": "mock",
            "new_session_id": session_id,
            "new_session": session,
            "title": session["name"],
            "is_strictly_empty": True,
            "note": "mock empty session created",
        }

    def switch_mode(self, session_id: str, mode: str) -> dict[str, Any]:
        result = super().switch_mode(session_id, mode)
        if not result.get("ok"):
            return result
        sessions = self._read_sessions()
        for session in sessions:
            if session.get("session_id") == session_id:
                session["mode"] = mode
        self._write_sessions(sessions)
        return result

    def tail(self, session_id: str, lines: int = 20) -> dict[str, Any]:
        if not self.log_path.exists():
            return {"ok": True, "session_id": session_id, "events": []}
        events: list[dict[str, Any]] = []
        for line in self.log_path.read_text(encoding="utf-8").splitlines():
            try:
                event = json.loads(line)
            except json.JSONDecodeError:
                continue
            if event.get("session_id") == session_id:
                events.append(event)
        return {"ok": True, "session_id": session_id, "events": events[-max(lines, 1):]}

    def summary(self, session_id: str) -> dict[str, Any]:
        session = self.get_session(session_id)
        if not session:
            return {"ok": False, "error": "session not found", "session_id": session_id}
        tail = self.tail(session_id, 5)
        return {"ok": True, "adapter": self.name, "session": session, "recent_events": tail.get("events", [])}

    def server_health(self) -> dict[str, Any]:
        return {"ok": False, "available": False, "method": "mock"}

    def rollover_session(self, session_id: str, title: str | None = None) -> dict[str, Any]:
        session = self.get_session(session_id)
        if not session:
            return {"ok": False, "error": "session not found", "session_id": session_id}
        handoff = "Mock handoff summary."
        created = self.create_empty_session(title=title or f"{session.get('name')} - rollover", template_session=session)
        created["action"] = "rollover_session"
        created["old_session_id"] = session_id
        created["handoff_summary"] = handoff
        return created

    def compact_session(self, session_id: str) -> dict[str, Any]:
        return {"ok": False, "action": "compact_session", "error": "mock adapter does not compact sessions", "session_id": session_id}


class UnavailableOpenCodeAdapter(OpenCodeControlAdapter):
    """Explicit failure adapter for invalid or unavailable runtime configuration."""

    name = "unavailable"

    def __init__(self, error: str) -> None:
        self.error = error

    def available(self) -> bool:
        return False

    def list_sessions(self) -> list[dict[str, Any]]:
        return []

    def send_input(self, session_id: str, text: str, model: str | None = None) -> dict[str, Any]:
        return {"ok": False, "adapter": self.name, "session_id": session_id, "error": self.error}

    def create_empty_session(self, title: str | None = None, template_session: dict[str, Any] | None = None) -> dict[str, Any]:
        return {"ok": False, "action": "new_empty_session", "adapter": self.name, "error": self.error}

    def compact_session(self, session_id: str) -> dict[str, Any]:
        return {"ok": False, "action": "compact_session", "adapter": self.name, "session_id": session_id, "error": self.error}

    def rollover_session(self, session_id: str, title: str | None = None) -> dict[str, Any]:
        return {"ok": False, "action": "rollover_session", "adapter": self.name, "session_id": session_id, "error": self.error}


class OpenChamberDesktopAdapter(OpenCodeControlAdapter):
    """Adapter for the authenticated desktop OpenCode instance through OpenChamber's local proxy."""

    name = "desktop"

    def __init__(self, base_url: str | None = None, directory: str | None = None):
        self.base_url = (base_url or _openchamber_local_url()).rstrip("/")
        self.directory = directory or _openchamber_active_directory()

    def available(self) -> bool:
        health = _http_json("GET", f"{self.base_url}/health", timeout=2)
        data = health.get("data") if isinstance(health.get("data"), dict) else {}
        return bool(health.get("ok") and data.get("openCodeRunning") and data.get("isOpenCodeReady"))

    def list_sessions(self, force_refresh: bool = False) -> list[dict[str, Any]]:
        cache_key = (self.base_url, self.directory)
        with _SESSION_CACHE_LOCK:
            cached = _DESKTOP_SESSION_CACHE.get(cache_key)
            if not force_refresh and cached and time.time() - cached[0] <= _DESKTOP_SESSION_CACHE_SECONDS:
                return copy.deepcopy(cached[1])
        result = _http_json("GET", f"{self.base_url}/api/session", query={"directory": self.directory}, timeout=5)
        data = result.get("data") if isinstance(result.get("data"), list) else []
        raw_sessions = [item for item in data if isinstance(item, dict)]
        top_level = [item for item in raw_sessions if not item.get("parentID")]
        top_level.sort(key=lambda item: int((item.get("time") or {}).get("updated") or 0), reverse=True)
        sessions = [self._normalize_session(item, index + 1) for index, item in enumerate(top_level)]
        status_result = _http_json("GET", f"{self.base_url}/api/session/status", query={"directory": self.directory}, timeout=5)
        statuses = status_result.get("data") if isinstance(status_result.get("data"), dict) else {}
        active_children = _active_descendants(raw_sessions, statuses)
        for session in sessions:
            session_id = str(session.get("session_id") or "")
            status_item = statuses.get(session_id)
            status_type = str(status_item.get("type") or status_item.get("status") or "") if isinstance(status_item, dict) else str(status_item or "")
            active_run = _get_active_run(session_id)
            if active_run and _pid_exists(_parse_int(active_run.get("pid")) or 0):
                session["status"] = "executing"
                session["status_source"] = "dd_active_run"
            elif status_type.lower() in {"busy", "running", "executing"}:
                session["status"] = "executing"
                session["status_source"] = "desktop_api"
            elif active_children.get(session_id):
                session["status"] = "executing"
                session["status_source"] = "active_child"
                session["active_child_session_ids"] = active_children[session_id]
            elif status_type.lower() in {"idle", "ready"}:
                session["status"] = "idle"
                session["status_source"] = "desktop_api"
            else:
                session["status"] = "recent" if _is_recent_session(session.get("updated_at_ms")) else "unknown"
                session["status_source"] = "activity_time" if session["status"] == "recent" else "unknown"
        with _SESSION_CACHE_LOCK:
            _DESKTOP_SESSION_CACHE[cache_key] = (time.time(), copy.deepcopy(sessions))
        return sessions

    def get_session(self, session_id: str) -> dict[str, Any] | None:
        result = _http_json(
            "GET",
            f"{self.base_url}/api/session/{urllib.parse.quote(session_id)}",
            query={"directory": self.directory},
            timeout=5,
        )
        data = result.get("data")
        return self._normalize_session(data, 0) if result.get("ok") and isinstance(data, dict) else None

    def send_input(self, session_id: str, text: str, model: str | None = None) -> dict[str, Any]:
        session = self.get_session(session_id)
        if not session:
            return {"ok": False, "adapter": self.name, "error": "desktop session not found", "session_id": session_id}
        selected_model = model or str(session.get("model") or "")
        model_body: dict[str, str] | None = None
        if "/" in selected_model:
            provider_id, model_id = selected_model.split("/", 1)
            model_body = {"providerID": provider_id, "modelID": model_id}
        body: dict[str, Any] = {"parts": [{"type": "text", "text": text}]}
        if model_body:
            body["model"] = model_body
        started_at = time.time()
        response = _http_json(
            "POST",
            f"{self.base_url}/api/session/{urllib.parse.quote(session_id)}/message",
            body=body,
            query={"directory": str(session.get("workspace") or self.directory)},
        )
        _invalidate_session_caches(session_id)
        messages = _extract_messages(response.get("data"))
        assistant_text = next((item["text"] for item in reversed(messages) if item.get("role") == "assistant"), "")
        elapsed = round(time.time() - started_at, 1)
        context = {
            "source": "desktop_session_tokens",
            "used_tokens": session.get("context_used_tokens"),
            "limit_tokens": session.get("context_limit_tokens"),
            "usage_percent": session.get("context_usage_percent"),
            "confidence": "medium",
        }
        return {
            "ok": bool(response.get("ok")),
            "adapter": self.name,
            "session_id": session_id,
            "sent": text,
            "directory": session.get("workspace"),
            "response": assistant_text,
            "error": response.get("error"),
            "run_report": {
                "status": "completed" if response.get("ok") else "failed",
                "finish": "stop" if response.get("ok") else "error",
                "elapsed_seconds": elapsed,
                "final_text": assistant_text,
                "context": context,
                "actual_model": selected_model or None,
            },
        }

    def tail(self, session_id: str, lines: int = 20) -> dict[str, Any]:
        session = self.get_session(session_id)
        if not session:
            return {"ok": False, "adapter": self.name, "error": "desktop session not found", "session_id": session_id}
        result = _http_json(
            "GET",
            f"{self.base_url}/api/session/{urllib.parse.quote(session_id)}/message",
            query={"directory": session.get("workspace") or self.directory},
        )
        messages = _extract_messages(result.get("data"))
        return {"ok": bool(result.get("ok")), "adapter": self.name, "session_id": session_id, "messages": messages[-max(lines, 1):], "error": result.get("error")}

    def summary(self, session_id: str) -> dict[str, Any]:
        session = self.get_session(session_id)
        tail = self.tail(session_id, 6)
        return {"ok": bool(session and tail.get("ok")), "adapter": self.name, "session": session, "recent_messages": tail.get("messages", []), "error": tail.get("error")}

    def list_models(self) -> list[str]:
        return OpenCodeCliAdapter().list_models()

    def server_health(self) -> dict[str, Any]:
        result = _http_json("GET", f"{self.base_url}/health", timeout=2)
        data = result.get("data") if isinstance(result.get("data"), dict) else {}
        return {"ok": bool(result.get("ok")), "available": bool(data.get("isOpenCodeReady")), "method": "openchamber_proxy", "url": self.base_url, "data": data, "error": result.get("error")}

    def _normalize_session(self, item: dict[str, Any], index: int) -> dict[str, Any]:
        times = item.get("time") if isinstance(item.get("time"), dict) else {}
        updated_ms = int(times.get("updated") or 0)
        model = item.get("model") if isinstance(item.get("model"), dict) else {}
        provider_id = str(model.get("providerID") or "")
        model_id = str(model.get("id") or "")
        return {
            "session_id": str(item.get("id") or ""),
            "display_index": index,
            "name": str(item.get("title") or item.get("id") or "desktop session"),
            "workspace": str(item.get("directory") or self.directory),
            "mode": str(item.get("agent") or "unknown"),
            "status": "unknown",
            "last_activity": _format_timestamp_ms(updated_ms),
            "updated_at_ms": updated_ms,
            "waiting_reason": "",
            "last_user_message": "",
            "last_assistant_message": "",
            "model": f"{provider_id}/{model_id}" if provider_id and model_id else model_id,
            # Desktop session tokens are cumulative billing counters, not current context-window usage.
            "context_used_tokens": None,
            "context_limit_tokens": None,
            "context_usage_percent": None,
            "context_state": "unavailable",
            "discovery_sources": ["desktop"],
            "session_source": "desktop",
            "control_adapter": "desktop",
        }


class OpenCodeCliAdapter(OpenCodeControlAdapter):
    """OpenCode CLI adapter.

    This adapter uses documented CLI commands discovered on OpenCode 1.14.48:
    `opencode session list`, `opencode export`, and `opencode run --session`.
    """

    name = "cli"

    def __init__(self, allow_send: bool | None = None) -> None:
        self.executable = env("OPENCODE_COMMAND", "opencode")
        self.timeout = max(3600, _parse_int(env("OPENCODE_ADAPTER_TIMEOUT_SECONDS", "3600")) or 3600)
        self.allow_send_override = allow_send

    def _command(self, args: list[str]) -> list[str]:
        executable = shutil.which(self.executable)
        if not executable:
            raise RuntimeError(f"OpenCode executable not found: {self.executable}")
        if platform.system() == "Windows" and Path(executable).suffix.lower() in {".bat", ".cmd"}:
            raise RuntimeError("OpenCode resolves to an unsafe shell shim; configure OPENCODE_COMMAND to the executable")
        return [executable, *args]

    def _run(self, args: list[str], timeout: int | None = None) -> subprocess.CompletedProcess[str]:
        command = self._command(args)
        return subprocess.run(command, shell=False, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout or self.timeout)

    def _run_cancellable(self, args: list[str], session_id: str, model: str | None = None) -> tuple[subprocess.CompletedProcess[str], dict[str, Any]]:
        with _ACTIVE_RUNS_LOCK:
            active = _get_active_run(session_id)
            if active:
                pid = _parse_int(active.get("pid")) or 0
                started_at = _parse_int(active.get("started_at")) or 0
                stale_after = max(self.timeout + 600, 7200)
                if pid and _pid_exists(pid) and time.time() - started_at <= stale_after:
                    raise RuntimeError(f"session already has an active dd-bridge run; use /dd {session_id} stop")
                _clear_active_run(session_id, str(active.get("run_id") or ""))

            command = self._command(args)
            run_id = f"{int(time.time())}-{uuid.uuid4().hex[:8]}"
            started_at = int(time.time())
            run_meta: dict[str, Any] = {"run_id": run_id, "session_id": session_id, "started_at": started_at}
            if platform.system() == "Windows":
                creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
                process = subprocess.Popen(command, shell=False, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace", creationflags=creationflags)
            else:
                process = subprocess.Popen(command, shell=False, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace", start_new_session=True)
            run_meta["pid"] = process.pid
            _set_active_run(session_id, {
                "run_id": run_id,
                "session_id": session_id,
                "pid": process.pid,
                "started_at": started_at,
                "updated_at": started_at,
                "status": "running",
                "model": model,
                "platform": platform.system(),
                "command_preview": subprocess.list2cmdline(command[:5]),
            })
        try:
            try:
                stdout, stderr = process.communicate(timeout=self.timeout)
            except subprocess.TimeoutExpired:
                kill_result = _terminate_process_tree(process.pid)
                try:
                    stdout, stderr = process.communicate(timeout=15)
                except subprocess.TimeoutExpired:
                    stdout, stderr = "", "process remained alive after timeout termination attempt"
                run_meta.update({"cancelled": bool(kill_result.get("ok")), "cancel_reason": "timeout", "cancel_method": kill_result.get("method"), "kill_result": kill_result})
                return subprocess.CompletedProcess(command, process.returncode if process.returncode is not None else -1, stdout, stderr), run_meta
            marker = _read_cancel_marker(run_id)
            if marker:
                run_meta.update({"cancelled": True, "cancel_reason": marker.get("reason") or "user_stop", "cancel_method": marker.get("method"), "kill_result": marker.get("kill_result")})
            return subprocess.CompletedProcess(command, process.returncode if process.returncode is not None else 0, stdout, stderr), run_meta
        finally:
            _clear_active_run(session_id, run_id)
            _remove_cancel_marker(run_id)

    def available(self) -> bool:
        return shutil.which(self.executable) is not None

    def send_allowed(self) -> bool:
        if self.allow_send_override is not None:
            return self.allow_send_override
        return env("OPENCODE_CLI_ADAPTER_ALLOW_SEND", "false").strip().lower() in {"1", "true", "yes", "on"}

    def list_sessions(self) -> list[dict[str, Any]]:
        server_sessions = self._list_server_sessions()
        completed = self._run(["session", "list"], timeout=60)
        cli_sessions = _parse_session_list(completed.stdout) if completed.returncode == 0 else []
        sessions = _merge_discovered_sessions(server_sessions, cli_sessions)
        return self._enrich_recent_sessions(sessions)

    def list_server_sessions(self) -> list[dict[str, Any]]:
        return self._list_server_sessions()

    def list_server_sessions_global(self, limit: int = 0) -> list[dict[str, Any]]:
        return _list_global_server_sessions(limit)

    def list_server_sessions_for_directory(self, directory: str) -> list[dict[str, Any]]:
        return self._list_server_sessions_for_directory(directory)

    def server_status_bundle(self, directory: str) -> tuple[dict[str, Any], dict[str, list[str]]]:
        return _fetch_server_status_bundle(directory)

    def list_cli_sessions(self) -> list[dict[str, Any]]:
        completed = self._run(["session", "list"], timeout=60)
        return _parse_session_list(completed.stdout) if completed.returncode == 0 else []

    def enrich_sessions(self, sessions: list[dict[str, Any]], limit: int = 8, force_refresh: bool = False) -> list[dict[str, Any]]:
        candidates = sessions[:max(limit, 0)]
        exports: list[dict[str, Any]] = []
        if candidates:
            with ThreadPoolExecutor(max_workers=min(4, len(candidates))) as executor:
                exports = list(executor.map(lambda item: self.export_session(str(item.get("session_id", "")), force_refresh=force_refresh), candidates))
        enriched: list[dict[str, Any]] = []
        for index, original in enumerate(sessions):
            session = dict(original)
            if index < len(exports):
                exported = exports[index]
                if exported.get("ok"):
                    session.update(_extract_session_metadata(exported.get("data")))
                    session["control_adapter"] = "cli"
            enriched.append(session)
        return enriched

    def _list_server_sessions(self) -> list[dict[str, Any]]:
        try:
            discovered = _list_global_server_sessions()
            if discovered:
                return _merge_discovered_sessions(discovered)
        except Exception:
            pass
        discovered = []
        for directory in session_discovery_directories():
            discovered.extend(self._list_server_sessions_for_directory(directory))
        return _merge_discovered_sessions(discovered)

    def _list_server_sessions_for_directory(self, directory: str) -> list[dict[str, Any]]:
        discovered: list[dict[str, Any]] = []
        result = _http_json("GET", f"{_server_url()}/session", query={"directory": directory}, timeout=15, opencode_server=True)
        data = result.get("data") if isinstance(result.get("data"), list) else []
        for item in data:
            if isinstance(item, dict) and not item.get("parentID"):
                session = _normalize_server_session(item)
                session["discovery_directory"] = directory
                discovered.append(session)
        sessions = _merge_discovered_sessions(discovered)
        statuses, active_children = _fetch_server_status_bundle(directory)
        _apply_server_session_status(sessions, statuses, active_children)
        return sessions

    def _server_execution_status(self, session_id: str, directory: str = "") -> str:
        result = _http_json(
            "GET",
            f"{_server_url()}/session/status",
            query={"directory": directory or str(Path.home())},
            timeout=15,
            opencode_server=True,
        )
        data = result.get("data") if isinstance(result.get("data"), dict) else {}
        item = data.get(session_id)
        if isinstance(item, dict):
            return str(item.get("type") or item.get("status") or "").lower()
        return str(item or "").lower()

    def _enrich_recent_sessions(self, sessions: list[dict[str, Any]]) -> list[dict[str, Any]]:
        configured = _parse_int(env("OPENCODE_LIST_ENRICH_LIMIT", "8"))
        limit = 8 if configured is None else configured
        if limit <= 0:
            return sessions
        return self.enrich_sessions(sessions, limit=limit)

    def export_session(self, session_id: str, sanitize: bool = False, force_refresh: bool = False) -> dict[str, Any]:
        cache_key = (self.executable, session_id, sanitize)
        with _SESSION_CACHE_LOCK:
            cached = _EXPORT_CACHE.get(cache_key)
            if not force_refresh and cached and time.time() - cached[0] <= _EXPORT_CACHE_SECONDS:
                _EXPORT_CACHE.move_to_end(cache_key)
                return copy.deepcopy(cached[1])
        args = ["export", session_id]
        if sanitize:
            args.append("--sanitize")
        completed = self._run(args, timeout=60)
        if completed.returncode != 0:
            return {"ok": False, "error": completed.stderr.strip() or completed.stdout.strip(), "session_id": session_id}
        try:
            result = {"ok": True, "data": json.loads(completed.stdout), "session_id": session_id}
            with _SESSION_CACHE_LOCK:
                _EXPORT_CACHE[cache_key] = (time.time(), copy.deepcopy(result))
                _EXPORT_CACHE.move_to_end(cache_key)
                while len(_EXPORT_CACHE) > _EXPORT_CACHE_MAX_ENTRIES:
                    _EXPORT_CACHE.popitem(last=False)
            return result
        except json.JSONDecodeError:
            return {"ok": False, "error": "export output is not JSON", "output": completed.stdout[:2000], "session_id": session_id}

    def send_input(self, session_id: str, text: str, model: str | None = None) -> dict[str, Any]:
        if not self.send_allowed():
            return {
                "ok": False,
                "adapter": self.name,
                "error": "CLI send is disabled; set OPENCODE_CLI_ADAPTER_ALLOW_SEND=true to allow headless session execution",
                "session_id": session_id,
                "would_send": text,
                "model_override": model,
            }
        directory = _session_directory(session_id)
        server_status = self._server_execution_status(session_id, directory)
        if server_status in {"busy", "running", "executing"}:
            return {
                "ok": False,
                "adapter": self.name,
                "error": "session is already executing; wait for it to finish before sending another task",
                "session_id": session_id,
                "status_source": "server_api",
                "suggest": ["/dd ls", "选择该 Session 后使用 /dd <序号> tail 或 /dd <序号> stop"],
            }
        execution_mode = server_execution_mode()
        if execution_mode in {"server", "auto"} and (execution_mode == "server" or self._server_reachable()):
            try:
                server_result = self._server_run(session_id, text, model, directory)
            except RuntimeError as exc:
                return {"ok": False, "adapter": self.name, "action": "send_input", "error": str(exc), "session_id": session_id, "suggest": ["/dd 1 stop", "/dd 1 tail", "/dd status"]}
            if execution_mode == "server" or server_result.get("execution_started") or server_result.get("ok"):
                return server_result
        started_at = time.time()
        args = ["run", "--session", session_id]
        if not directory:
            exported = self.export_session(session_id)
            export_data = exported.get("data") if isinstance(exported.get("data"), dict) else {}
            info = export_data.get("info") if isinstance(export_data.get("info"), dict) else {}
            candidate = str(info.get("directory") or "").strip()
            if candidate and candidate != "/":
                directory = candidate
        if directory:
            args.extend(["--dir", directory])
        if model:
            args.extend(["--model", model])
        args.append(text)
        try:
            completed, run_meta = self._run_cancellable(args, session_id=session_id, model=model)
        except RuntimeError as exc:
            return {"ok": False, "adapter": self.name, "action": "send_input", "error": str(exc), "session_id": session_id, "suggest": ["/dd 1 stop", "/dd 1 tail", "/dd status"]}
        if completed.returncode != 0 and "Session not found" in (completed.stderr or completed.stdout):
            desktop = OpenChamberDesktopAdapter(directory=directory or None)
            if desktop.available() and desktop.get_session(session_id):
                delegated = desktop.send_input(session_id, text, model=model)
                delegated["delegated_from"] = self.name
                return delegated
        _invalidate_session_caches(session_id)
        report = self._run_report(session_id, completed, started_at)
        if run_meta.get("cancelled"):
            report.update({
                "status": "cancelled",
                "cancelled": True,
                "cancel_reason": run_meta.get("cancel_reason"),
                "cancel_method": run_meta.get("cancel_method"),
                "finish": report.get("finish") or "cancelled",
            })
        result = {
            "ok": completed.returncode == 0,
            "adapter": self.name,
            "session_id": session_id,
            "sent": text,
            "directory": directory or None,
            "exit_code": completed.returncode,
            "stdout": completed.stdout.strip()[:4000],
            "stderr": completed.stderr.strip()[:4000],
            "run_report": report,
        }
        if model:
            result["model_override"] = model
        return result

    def cancel_run(self, session_id: str, open_id: str = "", chat_id: str = "") -> dict[str, Any]:
        with _ACTIVE_RUNS_LOCK:
            run = _get_active_run(session_id)
        if not run:
            return {"ok": True, "action": "cancel_run", "adapter": self.name, "session_id": session_id, "status": "no_active_run", "note": "no active dd-bridge managed opencode run for this session"}
        run_id = str(run.get("run_id") or "")
        if str(run.get("mode") or "") == "server_api":
            directory = _session_directory(session_id)
            if not self._session_busy_on_server(session_id, directory):
                _clear_active_run(session_id, run_id)
                return {"ok": True, "action": "cancel_run", "adapter": self.name, "session_id": session_id, "run_id": run_id, "status": "stale_run_cleaned", "note": "server execution record was stale; session is not busy"}
            abort_result = self._abort_server_session(session_id, directory)
            server_permission.reject_session_approvals(session_id, "user_stop")
            _write_cancel_marker(run, {"ok": bool(abort_result.get("ok")), "method": "server_abort", "error": abort_result.get("error")}, open_id=open_id, chat_id=chat_id)
            return {
                "ok": bool(abort_result.get("ok")),
                "action": "cancel_run",
                "adapter": self.name,
                "session_id": session_id,
                "run_id": run_id,
                "status": "cancelled" if abort_result.get("ok") else "cancel_failed",
                "method": "server_abort",
                "suppress_reply": False,
                "note": "aborted Server API execution and rejected pending permission approvals" if abort_result.get("ok") else None,
                "error": None if abort_result.get("ok") else abort_result.get("error") or "failed to abort server execution",
            }
        pid = _parse_int(run.get("pid")) or 0
        if not pid or not _pid_exists(pid):
            _clear_active_run(session_id, run_id)
            return {"ok": True, "action": "cancel_run", "adapter": self.name, "session_id": session_id, "run_id": run_id, "pid": pid, "status": "stale_run_cleaned", "note": "active run record was stale; no process was running"}
        kill_result = _terminate_process_tree(pid)
        _write_cancel_marker(run, kill_result, open_id=open_id, chat_id=chat_id)
        return {
            "ok": bool(kill_result.get("ok")),
            "action": "cancel_run",
            "adapter": self.name,
            "session_id": session_id,
            "run_id": run_id,
            "pid": pid,
            "status": "cancelled" if kill_result.get("ok") else "cancel_failed",
            "method": kill_result.get("method"),
            "suppress_reply": False,
            "kill_result": kill_result,
            "note": "terminated current dd-bridge managed opencode run process tree" if kill_result.get("ok") else None,
            "error": None if kill_result.get("ok") else kill_result.get("error") or kill_result.get("output") or "failed to terminate process tree",
        }

    def _server_reachable(self) -> bool:
        result = _http_json("GET", f"{_server_url()}/global/health", timeout=5, opencode_server=True)
        return bool(result.get("ok"))

    def _session_busy_on_server(self, session_id: str, directory: str = "") -> bool:
        status = self._server_execution_status(session_id, directory)
        return status in {"busy", "running", "executing", "retry"}

    def _list_session_permissions(self, session_id: str) -> list[dict[str, Any]]:
        result = _http_json("GET", f"{_server_url()}/permission", timeout=10, opencode_server=True)
        data = result.get("data") if isinstance(result.get("data"), list) else []
        requests: list[dict[str, Any]] = []
        for item in data:
            if isinstance(item, dict) and str(item.get("sessionID") or "") == session_id and str(item.get("id") or ""):
                requests.append(item)
        return requests

    def list_permission_requests(self) -> dict[str, Any]:
        result = _http_json("GET", f"{_server_url()}/permission", timeout=10, opencode_server=True)
        if not result.get("ok"):
            return {"ok": False, "error": result.get("error") or f"server returned status {result.get('status', 'unknown')}", "requests": []}
        data = result.get("data") if isinstance(result.get("data"), list) else []
        return {"ok": True, "requests": [item for item in data if isinstance(item, dict)]}

    def _reply_permission(self, permission_request_id: str, response: str) -> dict[str, Any]:
        result = _http_json("POST", f"{_server_url()}/permission/{permission_request_id}/reply", {"reply": response}, timeout=30, opencode_server=True)
        if result.get("ok") and result.get("status") == 204:
            result["ok"] = True
        return result

    def _abort_server_session(self, session_id: str, directory: str = "") -> dict[str, Any]:
        query = {"directory": directory} if directory else None
        return _http_json("POST", f"{_server_url()}/session/{session_id}/abort", None, query=query, timeout=30, opencode_server=True)

    def _server_session_updated_ms(self, session_id: str, directory: str = "") -> int:
        query = {"directory": directory} if directory else None
        result = _http_json("GET", f"{_server_url()}/session", query=query, timeout=15, opencode_server=True)
        data = result.get("data") if isinstance(result.get("data"), list) else []
        for item in data:
            if isinstance(item, dict) and str(item.get("id") or "") == session_id:
                times = item.get("time") if isinstance(item.get("time"), dict) else {}
                updated = times.get("updated") or 0
                return int(updated) if updated else 0
        return 0

    def _server_session_parent_id(self, session_id: str, directory: str = "") -> str:
        query = {"directory": directory} if directory else None
        try:
            result = _http_json("GET", f"{_server_url()}/session", query=query, timeout=15, opencode_server=True)
        except Exception:
            return ""
        data = result.get("data") if isinstance(result.get("data"), list) else []
        for item in data:
            if isinstance(item, dict) and str(item.get("id") or "") == session_id:
                return str(item.get("parentID") or "")
        return ""

    def _has_always_permission_in_lineage(
        self,
        session_id: str,
        permission: str,
        patterns: list[str],
        directory: str = "",
        open_id: str = "",
        chat_id: str = "",
    ) -> bool:
        current = session_id
        seen: set[str] = set()
        while current and current not in seen:
            seen.add(current)
            if server_permission.has_always_approval_for_session(current, permission, patterns, open_id, chat_id):
                return True
            current = self._server_session_parent_id(current, directory)
        return False

    def _server_last_message_progress(self, session_id: str) -> tuple[int, int, int, int]:
        result = _http_json("GET", f"{_server_url()}/session/{session_id}/message", query={"limit": "1"}, timeout=15, opencode_server=True)
        data = result.get("data") if isinstance(result.get("data"), list) else []
        return _message_progress(data[-1] if data else None)

    def _server_session_progress(self, session_id: str, directory: str = "") -> tuple[int, int, int, int, int]:
        updated_ms = self._server_session_updated_ms(session_id, directory)
        return (updated_ms,) + self._server_last_message_progress(session_id)

    def _abort_and_confirm(self, session_id: str, directory: str = "") -> dict[str, Any]:
        abort_result = self._abort_server_session(session_id, directory)
        if not abort_result.get("ok"):
            return {"ok": False, "abort": abort_result, "confirmed_idle": False, "error": abort_result.get("error") or "abort request failed"}
        deadline = time.time() + 30
        while time.time() < deadline:
            if not self._session_busy_on_server(session_id, directory):
                return {"ok": True, "abort": abort_result, "confirmed_idle": True}
            time.sleep(1)
        return {"ok": False, "abort": abort_result, "confirmed_idle": False, "error": "session still busy after abort confirmation window"}

    def _server_task_baseline(self, session_id: str) -> dict[str, int]:
        exported = self.export_session(session_id, force_refresh=True)
        messages = _extract_messages(exported.get("data")) if exported.get("ok") else []
        return {
            "user": sum(1 for item in messages if item.get("role") == "user"),
            "assistant": sum(1 for item in messages if item.get("role") == "assistant"),
        }

    def _server_task_completed(self, session_id: str, baseline: dict[str, int]) -> bool:
        exported = self.export_session(session_id, force_refresh=True)
        if not exported.get("ok"):
            return False
        messages = _extract_messages(exported.get("data"))
        user_count = sum(1 for item in messages if item.get("role") == "user")
        assistant_count = sum(1 for item in messages if item.get("role") == "assistant")
        if user_count <= baseline["user"] or assistant_count <= baseline["assistant"]:
            return False
        report = _extract_run_report(exported.get("data"))
        return str(report.get("finish") or "") not in {"", "unknown"}

    def _handle_pending_permissions(self, session_id: str, open_id: str, chat_id: str, permission_events: list[dict[str, Any]], announced_ids: set[str], replied_ids: set[str]) -> set[str]:
        pending_ids: set[str] = set()
        for request in self._list_session_permissions(session_id):
            request_id = str(request.get("id") or "")
            if not request_id:
                continue
            pending_ids.add(request_id)
            if request_id in replied_ids:
                continue
            patterns = [str(item) for item in (request.get("patterns") or []) if str(item or "").strip()]
            if server_permission.is_sensitive_approval({"patterns": patterns})[0]:
                reply_result = self._reply_permission(request_id, server_permission.RESPONSE_REJECT)
                replied_ids.add(request_id)
                permission_events.append({
                    "permission_request_id": request_id,
                    "permission": request.get("permission") or request.get("type"),
                    "patterns": patterns,
                    "reply": server_permission.RESPONSE_REJECT,
                    "reply_ok": bool(reply_result.get("ok")),
                    "reply_error": None if reply_result.get("ok") else (reply_result.get("error") or "permission reply failed"),
                    "reason": "sensitive_path",
                    "at": int(time.time()),
                })
                continue
            if self._has_always_permission_in_lineage(
                session_id,
                str(request.get("permission") or request.get("type") or ""),
                patterns,
                _session_directory(session_id),
                open_id,
                chat_id,
            ):
                reply_result = self._reply_permission(request_id, server_permission.RESPONSE_ALWAYS)
                replied_ids.add(request_id)
                permission_events.append({
                    "permission_request_id": request_id,
                    "permission": request.get("permission") or request.get("type"),
                    "patterns": patterns,
                    "reply": server_permission.RESPONSE_ALWAYS,
                    "reply_ok": bool(reply_result.get("ok")),
                    "reply_error": None if reply_result.get("ok") else (reply_result.get("error") or "permission reply failed"),
                    "reason": "parent_always_approval",
                    "at": int(time.time()),
                })
                continue
            approval = server_permission.approval_for_permission(request_id)
            if approval is None:
                approval, _created = server_permission.create_or_get_approval(request, open_id, chat_id)
            approval_id = str(approval.get("approval_id") or "")
            if approval.get("status") == "waiting":
                sensitive, reason = server_permission.is_sensitive_approval(approval)
                if sensitive:
                    server_permission.decide_without_card(approval_id, server_permission.RESPONSE_REJECT, "sensitive_path")
                    server_permission.notify_resolution(server_permission.get_approval(approval_id) or approval, "sensitive_auto_rejected")
                elif approval.get("card_delivery") is None and approval_id not in announced_ids:
                    announced_ids.add(approval_id)
                    delivery = server_permission.announce_approval(approval)
                    if not delivery.get("ok"):
                        server_permission.decide_without_card(approval_id, server_permission.RESPONSE_REJECT, "approval_card_delivery_failed")
                        server_permission.notify_resolution(server_permission.get_approval(approval_id) or approval, "approval_channel_unavailable")
            response = server_permission.claim_reply(approval_id)
            if response is None:
                continue
            reply_result = self._reply_permission(request_id, response)
            replied_ids.add(request_id)
            record = server_permission.get_approval(approval_id) or approval
            permission_events.append({
                "permission_request_id": request_id,
                "approval_id": approval_id,
                "permission": record.get("permission"),
                "patterns": record.get("patterns"),
                "reply": response,
                "reply_ok": bool(reply_result.get("ok")),
                "reply_error": None if reply_result.get("ok") else (reply_result.get("error") or f"status {reply_result.get('status', 'unknown')}"),
                "reason": record.get("resolution_reason"),
                "at": int(time.time()),
            })
            server_permission.notify_resolution(record, "replied" if reply_result.get("ok") else "reply_failed")
        return pending_ids

    def _server_run(self, session_id: str, text: str, model: str | None, directory: str) -> dict[str, Any]:
        started_at = time.time()
        open_id, chat_id = _request_scope()
        server_url = _server_url()
        poll_seconds = _permission_poll_seconds()
        deadline = started_at + self.timeout

        with _ACTIVE_RUNS_LOCK:
            existing = _get_active_run(session_id)
            if existing:
                started = _parse_int(existing.get("started_at")) or 0
                stale_after = max(self.timeout + 600, 7200)
                if str(existing.get("mode") or "") == "server_api":
                    busy = self._session_busy_on_server(session_id, directory)
                else:
                    busy = bool(_pid_exists(_parse_int(existing.get("pid")) or 0))
                if busy and time.time() - started <= stale_after:
                    raise RuntimeError(f"session already has an active dd-bridge run; use /dd {session_id} stop")
                _clear_active_run(session_id, str(existing.get("run_id") or ""))
            run_id = f"{int(time.time())}-{uuid.uuid4().hex[:8]}"
            _set_active_run(session_id, {
                "run_id": run_id,
                "session_id": session_id,
                "pid": 0,
                "started_at": int(started_at),
                "updated_at": int(started_at),
                "status": "running",
                "mode": "server_api",
                "model": model,
                "platform": platform.system(),
                "command_preview": f"POST {server_url}/session/{session_id}/prompt_async",
            })

        baseline = self._server_task_baseline(session_id)
        body: dict[str, Any] = {"parts": [{"type": "text", "text": text}]}
        if model and "/" in model:
            provider_id, model_id = model.split("/", 1)
            body["model"] = {"providerID": provider_id, "modelID": model_id}
        query = {"directory": directory} if directory else None
        prompt = _http_json("POST", f"{server_url}/session/{session_id}/prompt_async", body, query=query, timeout=60, opencode_server=True)
        if not prompt.get("ok"):
            _clear_active_run(session_id, run_id)
            return {
                "ok": False,
                "adapter": self.name,
                "execution_mode": "server_api",
                "execution_started": False,
                "error": f"prompt_async failed: {prompt.get('error') or prompt.get('status', 'unknown')}",
                "session_id": session_id,
                "server_response": prompt,
                "suggest": ["/dd status", "/dd 1 stop"],
            }

        permission_events: list[dict[str, Any]] = []
        announced_ids: set[str] = set()
        replied_ids: set[str] = set()
        idle_polls = 0
        timed_out = False
        cancelled = False
        stalled = False
        cancel_reason = None
        abort_info: dict[str, Any] | None = None
        progress_interval = _server_progress_interval_seconds()
        stall_timeout = _server_stall_timeout_seconds()
        try:
            try:
                last_progress = self._server_session_progress(session_id, directory)
            except Exception:
                last_progress = (0, 0, 0, 0, 0)
            last_progress_at = time.time()
            while time.time() < deadline:
                time.sleep(poll_seconds)
                marker = _read_cancel_marker(run_id)
                if marker:
                    cancel_reason = marker.get("reason") or "user_stop"
                    self._abort_server_session(session_id, directory)
                    cancelled = True
                    break
                server_permission.expire_now()
                pending_ids = self._handle_pending_permissions(session_id, open_id, chat_id, permission_events, announced_ids, replied_ids)
                now = time.time()
                if now - last_progress_at >= progress_interval:
                    try:
                        current_progress = self._server_session_progress(session_id, directory)
                    except Exception:
                        current_progress = (0, 0, 0, 0, 0)
                    if current_progress[0] > 0 or any(current_progress[1:]):
                        if current_progress > last_progress:
                            last_progress = current_progress
                            last_progress_at = now
                        elif now - last_progress_at >= stall_timeout:
                            stalled = True
                            break
                    _touch_active_run(session_id, run_id, {
                        "last_progress_ms": current_progress[0],
                        "last_message_parts": current_progress[1],
                        "last_message_text_len": current_progress[2],
                        "last_message_tokens": current_progress[3],
                        "last_observation_at": int(now),
                    })
                if self._session_busy_on_server(session_id, directory) or pending_ids:
                    idle_polls = 0
                    continue
                if self._server_task_completed(session_id, baseline):
                    break
                idle_polls += 1
                if idle_polls >= 30:
                    break
            if not cancelled and not stalled and time.time() >= deadline:
                timed_out = True
            if stalled or timed_out:
                abort_info = self._abort_and_confirm(session_id, directory)
        finally:
            _clear_active_run(session_id, run_id)
            _remove_cancel_marker(run_id)

        _invalidate_session_caches(session_id)
        report = self._server_run_report(session_id, started_at, permission_events, timed_out=timed_out, cancelled=cancelled, stalled=stalled, cancel_reason=cancel_reason, since_ms=int(started_at * 1000))
        result = {
            "ok": not timed_out and not cancelled and not stalled,
            "adapter": self.name,
            "execution_mode": "server_api",
            "execution_started": True,
            "session_id": session_id,
            "sent": text,
            "directory": directory or None,
            "exit_code": 0 if report.get("status") in {"completed", "blocked"} else -1,
            "stdout": "",
            "stderr": "",
            "run_report": report,
            "permission_events": permission_events,
            "stalled": stalled,
            "timed_out": timed_out,
        }
        if abort_info:
            result["abort"] = abort_info
        if model:
            result["model_override"] = model
        return result

    def _server_run_report(self, session_id: str, started_at: float, permission_events: list[dict[str, Any]], timed_out: bool = False, cancelled: bool = False, stalled: bool = False, cancel_reason: str | None = None, since_ms: int = 0) -> dict[str, Any]:
        sanitize_export = env("OPENCODE_REPORT_SANITIZE_EXPORT", "false").strip().lower() in {"1", "true", "yes", "on"}
        exported = self.export_session(session_id, sanitize=sanitize_export, force_refresh=True)
        report = _extract_run_report(exported.get("data") if exported.get("ok") else None, since_ms=since_ms)
        elapsed = max(0, round(time.time() - started_at, 1))
        final_text = _clean_terminal_text(str(report.get("final_text") or ""))
        combined = final_text.lower()
        if cancelled:
            status = "cancelled"
        elif stalled:
            status = "stalled"
        elif timed_out:
            status = "failed"
        elif any(word in combined for word in ["blocked", "permission", "approval", "denied", "unauthorized"]):
            status = "blocked"
        else:
            status = "completed"
        stuck_tool = _stalled_tool_from_export(exported.get("data") if exported.get("ok") else None, since_ms) if stalled else None
        note = ""
        if stuck_tool:
            duration = stuck_tool.get("duration_seconds")
            duration_text = f"{duration:.0f} 秒" if isinstance(duration, (int, float)) else "未知时长"
            names = stuck_tool.get("tools") or [str(stuck_tool.get("tool") or "unknown")]
            names_text = "、".join(f"`{name}`" for name in names)
            note = f"\n\n停滞诊断：工具 {names_text} 已运行 {duration_text} 未返回，任务已被中止。"
        if not final_text and status in {"stalled", "cancelled", "failed"}:
            final_text = f"本轮无完成输出：任务在 {elapsed:.0f} 秒后被中止（状态：{status}）。" + note
            report["final_text"] = final_text
        elif note:
            final_text = final_text + note
            report["final_text"] = final_text
        report["stalled_tool"] = stuck_tool
        report.update({
            "status": status,
            "exit_code": 0 if status in {"completed", "blocked"} else -1,
            "elapsed_seconds": elapsed,
            "stdout_preview": "",
            "stderr_preview": "",
            "execution_log_preview": _safe_preview_text(final_text, 1600),
            "execution_mode": "server_api",
            "permission_events": permission_events,
            "cancel_reason": cancel_reason if cancelled else None,
        })
        return report

    def list_models(self) -> list[str]:
        completed = self._run(["models"], timeout=60)
        if completed.returncode != 0:
            return []
        return _parse_model_list(completed.stdout)

    def create_empty_session(self, title: str | None = None, template_session: dict[str, Any] | None = None) -> dict[str, Any]:
        server_result = self._create_empty_session_via_server(title, template_session)
        if server_result.get("ok"):
            return server_result
        return {
            "ok": False,
            "action": "new_empty_session",
            "error": "failed to create a strictly empty Session through Server API",
            "server_attempt": server_result,
            "suggest": ["在本机 TUI 输入 /new", "配置 OPENCODE_SERVER_URL 后重试", "/dd ls"],
        }

    def _create_empty_session_via_server(self, title: str | None, template_session: dict[str, Any] | None) -> dict[str, Any]:
        server_url = _server_url()
        if not server_url:
            return {"ok": False, "method": "server_api", "error": "OPENCODE_SERVER_URL is not configured"}
        directory = _new_session_directory(template_session)
        body = {"title": title or _derived_new_title(template_session)}
        response = _http_json("POST", f"{server_url}/session", body, query={"directory": directory}, opencode_server=True)
        if not response.get("ok"):
            return response | {"method": "server_api"}
        data = response.get("data") if isinstance(response.get("data"), dict) else {}
        session_id = data.get("id") or data.get("sessionID") or data.get("session_id")
        if not session_id:
            return {"ok": False, "method": "server_api", "error": "server response did not include a session id", "response": data}
        _invalidate_session_caches()
        app_sync = _sync_openchamber_session_directory(str(session_id), directory)
        session = self.get_session(str(session_id)) or {
            "session_id": str(session_id),
            "name": data.get("title") or body["title"],
            "workspace": directory,
            "mode": (template_session or {}).get("mode") or "unknown",
            "status": "created",
        }
        return {
            "ok": True,
            "action": "new_empty_session",
            "method": "server_api",
            "new_session_id": str(session_id),
            "new_session": session,
            "title": session.get("name") or body["title"],
            "is_strictly_empty": True,
            "directory": directory,
            "app_visible_sync": app_sync,
            "note": "created through Server API POST /session with directory for MaDuoDuo/OpenChamber visibility",
        }

    def server_health(self) -> dict[str, Any]:
        server_url = _server_url()
        if not server_url:
            return {"ok": False, "available": False, "method": "server_api", "error": "OPENCODE_SERVER_URL is not configured"}
        result = _http_json("GET", f"{server_url}/global/health", opencode_server=True)
        result["available"] = bool(result.get("ok"))
        result["method"] = "server_api"
        result["url"] = server_url
        return result

    def compact_session(self, session_id: str) -> dict[str, Any]:
        before_export = self.export_session(session_id, force_refresh=True)
        before_report = _extract_run_report(before_export.get("data") if before_export.get("ok") else None)
        provider_id, model_id = _provider_model_from_export(before_export.get("data") if before_export.get("ok") else None)
        if not provider_id or not model_id:
            desktop = OpenChamberDesktopAdapter()
            desktop_session = desktop.get_session(session_id) if desktop.available() else None
            desktop_model = str((desktop_session or {}).get("model") or "")
            if "/" in desktop_model:
                provider_id, model_id = desktop_model.split("/", 1)
        if not provider_id or not model_id:
            messages = _extract_messages(before_export.get("data")) if before_export.get("ok") else []
            if before_export.get("ok") and not messages:
                return {
                    "ok": True,
                    "action": "compact_session",
                    "session_id": session_id,
                    "compacted": False,
                    "no_op": True,
                    "before_context": before_report.get("context"),
                    "after_context": before_report.get("context"),
                    "note": "Session is already empty; no compact operation is needed.",
                }
            return {
                "ok": False,
                "action": "compact_session",
                "error": "cannot determine providerID/modelID for native summarize",
                "session_id": session_id,
                "before_context": before_report.get("context"),
                "suggest": ["/dd new", "/dd 1 rollover", "在本机 TUI 输入 /compact"],
            }
        server_url = _server_url()
        if not server_url:
            return {
                "ok": False,
                "action": "compact_session",
                "error": "OPENCODE_SERVER_URL is not configured; native compact requires Server API",
                "session_id": session_id,
                "providerID": provider_id,
                "modelID": model_id,
                "before_context": before_report.get("context"),
                "suggest": ["/dd new", "/dd 1 rollover", "在本机 TUI 输入 /compact"],
            }
        response = _http_json("POST", f"{server_url}/session/{session_id}/summarize", {"providerID": provider_id, "modelID": model_id}, opencode_server=True)
        _invalidate_session_caches(session_id)
        after_export = self.export_session(session_id, force_refresh=True)
        after_report = _extract_run_report(after_export.get("data") if after_export.get("ok") else None)
        error = None if response.get("ok") else response.get("error") or f"server returned status {response.get('status', 'unknown')}"
        return {
            "ok": bool(response.get("ok")),
            "action": "compact_session",
            "error": error,
            "method": "server_api",
            "session_id": session_id,
            "providerID": provider_id,
            "modelID": model_id,
            "server_response": response,
            "before_context": before_report.get("context"),
            "after_context": after_report.get("context"),
            "note": "called Server API POST /session/:id/summarize",
        }

    def rollover_session(self, session_id: str, title: str | None = None) -> dict[str, Any]:
        session = self.get_session(session_id)
        if not session:
            return {"ok": False, "action": "rollover_session", "error": "session not found", "session_id": session_id}
        handoff_prompt = """
请为迁移到一个新的 Session 生成交接摘要。不要修改文件，不要运行命令。

请严格按以下结构输出：
## 用户目标
## 已完成
## 当前状态
## 关键决策
## 相关文件
## 风险与限制
## 下一步
""".strip()
        handoff_result = self.send_input(session_id, handoff_prompt)
        if not handoff_result.get("ok"):
            return {"ok": False, "action": "rollover_session", "error": "failed to generate handoff summary", "old_session_id": session_id, "handoff_attempt": handoff_result}
        report = handoff_result.get("run_report") if isinstance(handoff_result.get("run_report"), dict) else {}
        handoff = report.get("final_text") or handoff_result.get("stdout") or ""
        handoff = _safe_preview_text(str(handoff), 6000)
        created = self.create_empty_session(title=title or f"{session.get('name', '码多多')} - rollover", template_session=session)
        if not created.get("ok"):
            return {"ok": False, "action": "rollover_session", "error": "handoff generated but new session creation failed", "old_session_id": session_id, "handoff_summary": handoff, "create_attempt": created}
        new_session_id = str(created.get("new_session_id"))
        seed_prompt = (
            "这是从旧 Session 迁移来的交接摘要。只接收并保存这份上下文，不要执行摘要中的下一步，"
            "不要修改文件，也不要调用任何工具。仅回复：交接摘要已接收，等待下一条指令。\n\n" + handoff
        )
        seed_result = self.send_input(new_session_id, seed_prompt)
        return {
            "ok": bool(seed_result.get("ok")),
            "action": "rollover_session",
            "method": created.get("method"),
            "old_session_id": session_id,
            "old_session": session,
            "new_session_id": new_session_id,
            "new_session": self.get_session(new_session_id) or created.get("new_session"),
            "title": created.get("title"),
            "handoff_summary": handoff,
            "handoff_attempt": handoff_result,
            "seed_attempt": seed_result,
            "note": "created new session and seeded it with handoff summary",
        }

    def _run_report(self, session_id: str, completed: subprocess.CompletedProcess[str], started_at: float) -> dict[str, Any]:
        sanitize_export = env("OPENCODE_REPORT_SANITIZE_EXPORT", "false").strip().lower() in {"1", "true", "yes", "on"}
        exported = self.export_session(session_id, sanitize=sanitize_export, force_refresh=True)
        report = _extract_run_report(exported.get("data") if exported.get("ok") else None)
        elapsed = max(0, round(time.time() - started_at, 1))
        stdout = _clean_terminal_text(completed.stdout.strip())
        stderr = _clean_terminal_text(completed.stderr.strip())
        status = "completed" if completed.returncode == 0 else "failed"
        combined = f"{stdout}\n{stderr}".lower()
        if any(word in combined for word in ["blocked", "permission", "approval", "denied", "unauthorized"]):
            status = "blocked"
        report.update({
            "status": status,
            "exit_code": completed.returncode,
            "elapsed_seconds": elapsed,
            "stdout_preview": stdout[:1200],
            "stderr_preview": stderr[:1200] if status != "completed" else "",
            "execution_log_preview": _execution_log_preview(stdout, stderr),
        })
        return report

    def tail(self, session_id: str, lines: int = 20) -> dict[str, Any]:
        sanitize_export = env("OPENCODE_TAIL_SANITIZE_EXPORT", "false").strip().lower() in {"1", "true", "yes", "on"}
        exported = self.export_session(session_id, sanitize=sanitize_export, force_refresh=True)
        if not exported.get("ok"):
            return exported
        messages = _extract_messages(exported.get("data"))
        return {"ok": True, "adapter": self.name, "session_id": session_id, "messages": messages[-max(lines, 1):]}

    def summary(self, session_id: str) -> dict[str, Any]:
        session = self.get_session(session_id)
        tail = self.tail(session_id, 6)
        return {"ok": bool(tail.get("ok")), "adapter": self.name, "session": session, "recent_messages": tail.get("messages", []), "error": tail.get("error")}


def _quote_windows_arg(value: str) -> str:
    if not value or any(char.isspace() for char in value) or any(char in value for char in '"&|<>'):
        return '"' + value.replace('"', '\\"') + '"'
    return value


def _http_json(method: str, url: str, body: dict[str, Any] | None = None, query: dict[str, Any] | None = None, timeout: int | None = None, opencode_server: bool = False) -> dict[str, Any]:
    if opencode_server:
        validation_error = _validate_opencode_server_url(url)
        if validation_error:
            return {"ok": False, "error": validation_error}
    if query:
        parts = urllib.parse.urlsplit(url)
        existing = urllib.parse.parse_qsl(parts.query, keep_blank_values=True)
        existing.extend((key, str(value)) for key, value in query.items() if value is not None)
        url = urllib.parse.urlunsplit(parts._replace(query=urllib.parse.urlencode(existing)))
    data = json.dumps(body or {}).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"}
    username = env("OPENCODE_SERVER_USERNAME") or "opencode"
    password = env("OPENCODE_SERVER_PASSWORD") if opencode_server and _is_loopback_hostname(urllib.parse.urlsplit(url).hostname) else ""
    if password:
        import base64

        token = base64.b64encode(f"{username}:{password}".encode("utf-8")).decode("ascii")
        headers["Authorization"] = f"Basic {token}"
    request = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        request_timeout = timeout or (_parse_int(env("OPENCODE_SERVER_TIMEOUT_SECONDS", "3600")) or 3600)
        open_request = urllib.request.build_opener(_NoRedirectHandler()).open if opencode_server else urllib.request.urlopen
        with open_request(request, timeout=request_timeout) as response:  # noqa: S310 - validated OpenCode URL or non-secret desktop proxy call
            raw = response.read().decode("utf-8", errors="replace")
            parsed = json.loads(raw) if raw.strip() else None
            return {"ok": 200 <= response.status < 300, "status": response.status, "data": parsed}
    except urllib.error.HTTPError as exc:
        return {"ok": False, "status": exc.code, "error": exc.read().decode("utf-8", errors="replace")[:1000]}
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": str(exc)}


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _sync_openchamber_session_directory(session_id: str, directory: str) -> dict[str, Any]:
    path = _openchamber_config_dir() / "sessions-directories.json"
    if not path.exists():
        return {"ok": False, "path": str(path), "error": "sessions-directories.json does not exist"}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return {"ok": False, "path": str(path), "error": str(exc)}
    if not isinstance(data, dict):
        return {"ok": False, "path": str(path), "error": "sessions-directories.json root is not an object"}

    folders_map = data.setdefault("foldersMap", {})
    if not isinstance(folders_map, dict):
        return {"ok": False, "path": str(path), "error": "foldersMap is not an object"}

    for folders in folders_map.values():
        if not isinstance(folders, list):
            continue
        for folder in folders:
            if isinstance(folder, dict) and session_id in (folder.get("sessionIds") or []):
                return {"ok": True, "path": str(path), "already_present": True}

    root = f"__archived__:{directory}"
    folders = folders_map.setdefault(root, [])
    if not isinstance(folders, list):
        folders = []
        folders_map[root] = folders
    target = next((item for item in folders if isinstance(item, dict) and item.get("name") == "project root"), None)
    now_ms = int(time.time() * 1000)
    if not target:
        target = {"id": str(uuid.uuid4()), "name": "project root", "sessionIds": [], "createdAt": now_ms, "parentId": None}
        folders.insert(0, target)
    session_ids = target.setdefault("sessionIds", [])
    if not isinstance(session_ids, list):
        session_ids = []
        target["sessionIds"] = session_ids
    session_ids.insert(0, session_id)
    data["updatedAt"] = now_ms

    try:
        path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except OSError as exc:
        return {"ok": False, "path": str(path), "error": str(exc)}
    return {"ok": True, "path": str(path), "root": root, "folder": "project root"}


def _derived_new_title(template_session: dict[str, Any] | None = None) -> str:
    if template_session and template_session.get("name"):
        return f"{template_session.get('name')} - new"
    return "新码多多"


def _parse_session_list(output: str) -> list[dict[str, Any]]:
    sessions: list[dict[str, Any]] = []
    for line in output.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("Session ID") or stripped.startswith("─") or stripped.startswith("Performing ") or stripped.startswith("sqlite-") or stripped.startswith("Database "):
            continue
        match = re.match(r"^(ses_\S+)\s+(.+?)\s{2,}(.+)$", stripped)
        if not match:
            continue
        session_id, title, updated = match.groups()
        sessions.append({
            "session_id": session_id,
            "display_index": len(sessions) + 1,
            "name": title.strip(),
            "workspace": "unknown",
            "mode": "unknown",
            "status": "unknown",
            "last_activity": updated.strip(),
            "waiting_reason": "",
            "last_user_message": "",
            "last_assistant_message": "",
            "updated_at_ms": 0,
            "discovery_sources": ["cli"],
            "status_source": "unknown",
        })
    return sessions


def _normalize_server_session(item: dict[str, Any]) -> dict[str, Any]:
    times = item.get("time") if isinstance(item.get("time"), dict) else {}
    updated_ms = int(times.get("updated") or 0)
    model = item.get("model") if isinstance(item.get("model"), dict) else {}
    provider_id = str(model.get("providerID") or "")
    model_id = str(model.get("id") or "")
    return {
        "session_id": str(item.get("id") or ""),
        "display_index": 0,
        "name": str(item.get("title") or item.get("id") or "OpenCode session"),
        "workspace": str(item.get("directory") or "unknown"),
        "mode": str(item.get("agent") or "unknown"),
        "status": "unknown",
        "last_activity": _format_timestamp_ms(updated_ms),
        "updated_at_ms": updated_ms,
        "waiting_reason": "",
        "last_user_message": "",
        "last_assistant_message": "",
        "model": f"{provider_id}/{model_id}" if provider_id and model_id else model_id,
        "context_used_tokens": None,
        "context_limit_tokens": None,
        "context_usage_percent": None,
        "context_state": "unavailable",
        "discovery_sources": ["server_api"],
        "session_source": "server_api",
        "control_adapter": "cli",
    }


def _global_server_session_limit(limit: int = 0) -> int:
    try:
        if int(limit or 0) > 0:
            return int(limit)
    except (TypeError, ValueError):
        pass
    configured = _parse_int(env("DD_BRIDGE_SESSION_LIMIT", "500"))
    return configured if configured and configured > 0 else 500


def _list_server_projects() -> list[dict[str, Any]]:
    result = _http_json("GET", f"{_server_url()}/project", timeout=20, opencode_server=True)
    data = result.get("data") if isinstance(result.get("data"), list) else []
    return [item for item in data if isinstance(item, dict)]


def _project_worktrees(projects: list[dict[str, Any]]) -> list[str]:
    worktrees: list[str] = []
    for project in projects:
        worktree = str(project.get("worktree") or "").strip()
        if worktree:
            worktrees.append(worktree)
    return _dedupe_strings(worktrees)


def _server_discovery_concurrency() -> int:
    configured = _parse_int(env("DD_BRIDGE_SERVER_DISCOVERY_CONCURRENCY", "4"))
    return max(1, min(8, configured if configured and configured > 0 else 4))


def _fetch_server_sessions_for_directory(directory: str) -> list[dict[str, Any]]:
    result = _http_json("GET", f"{_server_url()}/session", query={"directory": directory}, timeout=15, opencode_server=True)
    data = result.get("data") if isinstance(result.get("data"), list) else []
    discovered: list[dict[str, Any]] = []
    for item in data:
        if isinstance(item, dict) and not item.get("parentID"):
            session = _normalize_server_session(item)
            session["discovery_directory"] = directory
            discovered.append(session)
    return discovered


def _list_global_server_sessions(limit: int = 0) -> list[dict[str, Any]]:
    discovered: list[dict[str, Any]] = []
    global_result = _http_json(
        "GET",
        f"{_server_url()}/session",
        query={"limit": str(_global_server_session_limit(limit))},
        timeout=20,
        opencode_server=True,
    )
    global_data = global_result.get("data") if isinstance(global_result.get("data"), list) else []
    for item in global_data:
        if not isinstance(item, dict) or item.get("parentID"):
            continue
        session = _normalize_server_session(item)
        session["discovery_directory"] = str(item.get("directory") or "").strip()
        discovered.append(session)

    try:
        projects = _list_server_projects()
    except Exception:
        projects = []
    worktrees = _project_worktrees(projects)
    if worktrees:
        with ThreadPoolExecutor(max_workers=min(_server_discovery_concurrency(), len(worktrees))) as executor:
            futures = {executor.submit(_fetch_server_sessions_for_directory, worktree): worktree for worktree in worktrees}
            for future in futures:
                try:
                    discovered.extend(future.result())
                except Exception:
                    continue
    return _merge_discovered_sessions(discovered)


def _fetch_server_status_bundle(directory: str) -> tuple[dict[str, Any], dict[str, list[str]]]:
    server_url = _server_url()
    raw_result = _http_json("GET", f"{server_url}/session", query={"directory": directory}, timeout=15, opencode_server=True)
    raw_data = raw_result.get("data") if isinstance(raw_result.get("data"), list) else []
    raw_sessions = [item for item in raw_data if isinstance(item, dict)]
    status_result = _http_json("GET", f"{server_url}/session/status", query={"directory": directory}, timeout=15, opencode_server=True)
    status_data = status_result.get("data") if isinstance(status_result.get("data"), dict) else {}
    statuses = {key: value for key, value in (status_data or {}).items()}
    return statuses, _active_descendants(raw_sessions, statuses)


def _apply_server_session_status(sessions: list[dict[str, Any]], statuses: dict[str, Any], active_children: dict[str, list[str]]) -> None:
    for session in sessions:
        session_id = str(session.get("session_id") or "")
        server_status = statuses.get(session_id)
        status_type = str(server_status.get("type") or server_status.get("status") or "") if isinstance(server_status, dict) else str(server_status or "")
        active_run = _get_active_run(session_id)
        if active_run and _pid_exists(_parse_int(active_run.get("pid")) or 0):
            session["status"] = "executing"
            session["status_source"] = "dd_active_run"
        elif status_type.lower() in {"busy", "running", "executing"}:
            session["status"] = "executing"
            session["status_source"] = "server_api"
        elif active_children.get(session_id):
            session["status"] = "executing"
            session["status_source"] = "active_child"
            session["active_child_session_ids"] = active_children[session_id]
        elif status_type.lower() in {"idle", "ready"}:
            session["status"] = "idle"
            session["status_source"] = "server_api"
        else:
            session["status"] = "recent" if _is_recent_session(session.get("updated_at_ms")) else "unknown"
            session["status_source"] = "activity_time" if session["status"] == "recent" else "unknown"


def _merge_discovered_sessions(*groups: list[dict[str, Any]]) -> list[dict[str, Any]]:
    merged: dict[str, dict[str, Any]] = {}
    order = 0
    for group in groups:
        for item in group:
            session_id = str(item.get("session_id") or "")
            if not session_id:
                continue
            current = merged.get(session_id)
            if current is None:
                current = dict(item)
                current["_discovery_order"] = order
                order += 1
                merged[session_id] = current
            else:
                for key, value in item.items():
                    current_missing = current.get(key) is None or current.get(key) == "" or current.get(key) == "unknown" or current.get(key) == 0
                    value_present = value is not None and value != "" and value != "unknown" and value != 0
                    if current_missing and value_present:
                        current[key] = value
            sources = list(current.get("discovery_sources") or [])
            for source in item.get("discovery_sources") or [item.get("session_source")]:
                if source and source not in sources:
                    sources.append(source)
            current["discovery_sources"] = sources
    sessions = list(merged.values())
    sessions.sort(key=lambda item: (int(item.get("updated_at_ms") or 0), -int(item.get("_discovery_order") or 0)), reverse=True)
    for index, session in enumerate(sessions, start=1):
        session.pop("_discovery_order", None)
        session["display_index"] = index
    return sessions


def _dedupe_strings(values: list[str | None]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for value in values:
        normalized = str(value or "").strip()
        key = normalized.casefold()
        if normalized and normalized != "/" and key not in seen:
            seen.add(key)
            result.append(normalized)
    return result


def _active_descendants(raw_sessions: list[dict[str, Any]], statuses: dict[str, Any]) -> dict[str, list[str]]:
    children: dict[str, list[str]] = {}
    for item in raw_sessions:
        session_id = str(item.get("id") or "")
        parent_id = str(item.get("parentID") or "")
        if session_id and parent_id:
            children.setdefault(parent_id, []).append(session_id)

    active: set[str] = set()
    for item in raw_sessions:
        session_id = str(item.get("id") or "")
        status_item = statuses.get(session_id)
        status_type = str(status_item.get("type") or status_item.get("status") or "") if isinstance(status_item, dict) else str(status_item or "")
        run = _get_active_run(session_id)
        if status_type.lower() in {"busy", "running", "executing", "retry"} or (run and _pid_exists(_parse_int(run.get("pid")) or 0)):
            active.add(session_id)

    result: dict[str, list[str]] = {}
    for parent_id in children:
        pending = list(children.get(parent_id, []))
        visited: set[str] = set()
        descendants: list[str] = []
        while pending:
            child_id = pending.pop()
            if child_id in visited:
                continue
            visited.add(child_id)
            if child_id in active:
                descendants.append(child_id)
            pending.extend(children.get(child_id, []))
        if descendants:
            result[parent_id] = sorted(descendants)
    return result


def _is_recent_session(updated_at_ms: Any, seconds: int = 900) -> bool:
    try:
        return int(updated_at_ms or 0) > 0 and time.time() - int(updated_at_ms) / 1000 <= seconds
    except (TypeError, ValueError):
        return False


def _format_timestamp_ms(value: int) -> str:
    if value <= 0:
        return "unknown"
    updated = time.localtime(value / 1000)
    now = time.localtime()
    if (updated.tm_year, updated.tm_yday) == (now.tm_year, now.tm_yday):
        return time.strftime("%H:%M", updated)
    return time.strftime("%H:%M · %Y/%m/%d", updated)


def _parse_model_list(output: str) -> list[str]:
    models: list[str] = []
    for line in output.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("Performing ") or stripped.startswith("sqlite-") or stripped.startswith("Database "):
            continue
        if "/" in stripped and not any(char.isspace() for char in stripped):
            models.append(stripped)
    return models


def _extract_messages(data: Any) -> list[dict[str, Any]]:
    messages: list[dict[str, Any]] = []
    if isinstance(data, dict) and isinstance(data.get("messages"), list):
        for message in data["messages"]:
            if not isinstance(message, dict):
                continue
            info = message.get("info") if isinstance(message.get("info"), dict) else {}
            role = info.get("role")
            parts = message.get("parts") if isinstance(message.get("parts"), list) else []
            text = _extract_text_parts(parts)
            if role and text:
                messages.append({"role": str(role), "text": text[:4000]})
        if messages:
            return messages

    def walk(value: Any) -> None:
        if isinstance(value, dict):
            role = value.get("role") or value.get("type")
            text = value.get("text") or value.get("content") or value.get("message")
            if isinstance(text, list):
                text = "\n".join(str(item.get("text", item)) if isinstance(item, dict) else str(item) for item in text)
            if isinstance(text, str) and text.strip() and role:
                messages.append({"role": str(role), "text": text.strip()[:2000]})
            for item in value.values():
                walk(item)
        elif isinstance(value, list):
            for item in value:
                walk(item)

    walk(data)
    return messages


def _assistant_messages_since(messages: list[Any], since_ms: int = 0) -> list[dict[str, Any]]:
    assistant_messages = [item for item in messages if isinstance(item, dict) and item.get("info", {}).get("role") == "assistant"]
    if since_ms <= 0 or not assistant_messages:
        return assistant_messages

    def created_ms(item: dict[str, Any]) -> int | None:
        info = item.get("info") if isinstance(item.get("info"), dict) else {}
        times = info.get("time") if isinstance(info.get("time"), dict) else {}
        value = times.get("created")
        return int(value) if isinstance(value, (int, float)) else None

    timed = [item for item in assistant_messages if created_ms(item) is not None]
    if not timed:
        return assistant_messages
    return [item for item in timed if int(created_ms(item) or 0) >= int(since_ms)]


def _assistant_message_text(message: dict[str, Any]) -> str:
    parts = message.get("parts") if isinstance(message.get("parts"), list) else []
    return _extract_text_parts(parts)


def _select_run_assistant_message(messages: list[dict[str, Any]]) -> dict[str, Any]:
    completed = _last_completed_assistant_message(messages)
    if _assistant_message_text(completed):
        return completed
    for message in reversed(messages):
        if _assistant_message_text(message):
            return message
    return completed


def _message_token_total(tokens: Any) -> int:
    if not isinstance(tokens, dict):
        return 0
    total = 0
    for key in ("input", "output", "reasoning"):
        value = tokens.get(key)
        if isinstance(value, (int, float)):
            total += int(value)
    cache = tokens.get("cache")
    if isinstance(cache, dict):
        for key in ("read", "write"):
            value = cache.get(key)
            if isinstance(value, (int, float)):
                total += int(value)
    return total


def _message_progress(message: Any) -> tuple[int, int, int, int]:
    if not isinstance(message, dict):
        return (0, 0, 0, 0)
    parts = message.get("parts") if isinstance(message.get("parts"), list) else []
    text_len = 0
    for part in parts:
        if isinstance(part, dict) and part.get("type") == "text" and isinstance(part.get("text"), str):
            text_len += len(part["text"])
    info = message.get("info") if isinstance(message.get("info"), dict) else {}
    token_total = _message_token_total(info.get("tokens"))
    times = info.get("time") if isinstance(info.get("time"), dict) else {}
    stamp = int(times.get("completed") or times.get("created") or 0)
    return (len(parts), text_len, token_total, stamp)


def _is_interrupted_tool(state: dict[str, Any]) -> bool:
    error = str(state.get("error") or "")
    metadata = state.get("metadata") if isinstance(state.get("metadata"), dict) else {}
    if metadata.get("interrupted"):
        return True
    return "aborted" in error.lower()


def _stalled_tools_from_message(message: Any) -> list[dict[str, Any]]:
    if not isinstance(message, dict):
        return []
    parts = message.get("parts") if isinstance(message.get("parts"), list) else []
    found: list[dict[str, Any]] = []
    for part in parts:
        if not isinstance(part, dict) or part.get("type") != "tool":
            continue
        state = part.get("state") if isinstance(part.get("state"), dict) else {}
        times = state.get("time") if isinstance(state.get("time"), dict) else {}
        status = str(state.get("status") or "")
        interrupted = _is_interrupted_tool(state)
        end = times.get("end")
        if status == "completed":
            continue
        if end and not interrupted:
            continue
        if not end and status == "error" and not interrupted:
            continue
        start = times.get("start")
        found.append({
            "tool": str(part.get("tool") or "unknown"),
            "status": status or ("interrupted" if interrupted else "running"),
            "interrupted": interrupted,
            "start_ms": int(start) if isinstance(start, (int, float)) else 0,
            "end_ms": int(end) if isinstance(end, (int, float)) else 0,
        })
    return found


def _running_tool_from_message(message: Any) -> dict[str, Any] | None:
    found = _stalled_tools_from_message(message)
    return found[-1] if found else None


def _stalled_tool_from_export(data: Any, since_ms: int = 0) -> dict[str, Any] | None:
    if not isinstance(data, dict):
        return None
    messages = data.get("messages") if isinstance(data.get("messages"), list) else []
    for message in reversed(_assistant_messages_since(messages, since_ms)):
        tools = _stalled_tools_from_message(message)
        if not tools:
            continue
        primary = tools[-1]
        start_ms = int(primary.get("start_ms") or 0)
        end_ms = int(primary.get("end_ms") or 0)
        if start_ms:
            stop_ms = end_ms if end_ms else int(time.time() * 1000)
            primary["duration_seconds"] = max(0.0, round((stop_ms - start_ms) / 1000.0, 1))
        else:
            primary["duration_seconds"] = None
        primary["parallel_count"] = len(tools)
        primary["tools"] = list(dict.fromkeys(str(item.get("tool") or "unknown") for item in tools))
        return primary
    return None


def _extract_run_report(data: Any, since_ms: int = 0) -> dict[str, Any]:
    if not isinstance(data, dict):
        return {"finish": "unknown", "tokens": None, "context": _context_from_tokens(None), "model": None, "final_text": ""}
    messages = data.get("messages") if isinstance(data.get("messages"), list) else []
    assistant_messages = _assistant_messages_since(messages, since_ms)
    if not assistant_messages:
        return {"finish": "unknown", "tokens": None, "context": _context_from_tokens(None), "model": None, "final_text": ""}
    last = _select_run_assistant_message(assistant_messages)
    info = last.get("info") if isinstance(last.get("info"), dict) else {}
    tokens = info.get("tokens") if isinstance(info.get("tokens"), dict) else None
    finish = str(info.get("finish") or "unknown")
    parts = last.get("parts") if isinstance(last.get("parts"), list) else []
    for part in parts:
        if isinstance(part, dict) and part.get("type") == "step-finish":
            finish = str(part.get("reason") or finish)
            if isinstance(part.get("tokens"), dict):
                tokens = part["tokens"]
    model_info = info.get("model") if isinstance(info.get("model"), dict) else {}
    model = info.get("modelID") or model_info.get("id")
    provider = info.get("providerID")
    return {
        "finish": finish,
        "tokens": tokens,
        "context": _context_from_tokens(tokens),
        "model": f"{provider}/{model}" if provider and model else model,
        "completed_at": info.get("time", {}).get("completed") if isinstance(info.get("time"), dict) else None,
        "final_text": _extract_text_parts(parts),
    }


def _provider_model_from_export(data: Any) -> tuple[str | None, str | None]:
    if not isinstance(data, dict):
        return None, None
    messages = data.get("messages") if isinstance(data.get("messages"), list) else []
    assistant_messages = [item for item in messages if isinstance(item, dict) and item.get("info", {}).get("role") == "assistant"]
    if not assistant_messages:
        return None, None
    last = _last_completed_assistant_message(assistant_messages)
    info = last.get("info") if isinstance(last.get("info"), dict) else {}
    model_info = info.get("model") if isinstance(info.get("model"), dict) else {}
    return info.get("providerID"), info.get("modelID") or model_info.get("id")


def _extract_session_metadata(data: Any) -> dict[str, Any]:
    if not isinstance(data, dict):
        return {"context_state": "unavailable"}
    if not isinstance(data.get("messages"), list):
        return {"context_state": "unavailable"}
    messages = data["messages"]
    if not messages:
        context = _context_from_tokens({"total": 0}, state="empty")
        return {
            "context_state": "empty",
            "context_used_tokens": context.get("used_tokens"),
            "context_limit_tokens": context.get("limit_tokens"),
            "context_usage_percent": context.get("usage_percent"),
        }

    extracted = _extract_messages(data)
    last_user = ""
    last_assistant = ""
    for item in reversed(extracted):
        role = str(item.get("role", "")) if isinstance(item, dict) else ""
        text = str(item.get("text", "")) if isinstance(item, dict) else ""
        if role == "user" and not last_user:
            last_user = text
        elif role == "assistant" and not last_assistant:
            last_assistant = text
        if last_user and last_assistant:
            break

    assistant_messages = [item for item in messages if isinstance(item, dict) and item.get("info", {}).get("role") == "assistant"]
    last = assistant_messages[-1] if assistant_messages else messages[-1]
    info = last.get("info") if isinstance(last, dict) and isinstance(last.get("info"), dict) else {}
    path = info.get("path") if isinstance(info.get("path"), dict) else {}
    tokens = info.get("tokens") if isinstance(info.get("tokens"), dict) else None
    model_info = info.get("model") if isinstance(info.get("model"), dict) else {}
    model = info.get("modelID") or model_info.get("id")
    provider = info.get("providerID")
    parts = last.get("parts") if isinstance(last, dict) and isinstance(last.get("parts"), list) else []
    for part in parts:
        if isinstance(part, dict) and part.get("type") == "step-finish" and isinstance(part.get("tokens"), dict):
            tokens = part["tokens"]
    token_total = _token_total(tokens)
    completed = bool(info.get("finish") or (isinstance(info.get("time"), dict) and info.get("time", {}).get("completed")))
    if token_total is not None and token_total > 0:
        context_state = "available"
    elif assistant_messages and not completed:
        context_state = "calculating"
    else:
        context_state = "unavailable"
    context = _context_from_tokens(tokens, state=context_state)
    finish = str(info.get("finish") or "unknown")
    return {
        "workspace": path.get("cwd") or "unknown",
        "workspace_root": path.get("root") or "unknown",
        "mode": info.get("mode") or info.get("agent") or "unknown",
        "finish": finish,
        "model": f"{provider}/{model}" if provider and model else model,
        "context_used_tokens": context.get("used_tokens"),
        "context_limit_tokens": context.get("limit_tokens"),
        "context_usage_percent": context.get("usage_percent"),
        "context_state": context_state,
        "last_user_message": _safe_preview_text(last_user, 500),
        "last_assistant_message": _safe_preview_text(last_assistant, 500),
    }


def _safe_preview_text(text: str, limit: int) -> str:
    text = _clean_terminal_text(text or "")
    secret_pattern = re.compile(
        r"(FEISHU_[A-Z_]*(SECRET|TOKEN|KEY)|APP_SECRET|VERIFICATION_TOKEN|ENCRYPT_KEY|"
        r"webhook\s*[:=为]|password\s*[:=为]|secret\s*[:=为]|token\s*[:=为]|key\s*[:=为])",
        re.IGNORECASE,
    )
    if secret_pattern.search(text):
        return "[redacted:potential secret]"
    return text[:limit]


def _last_completed_assistant_message(messages: list[dict[str, Any]]) -> dict[str, Any]:
    for message in reversed(messages):
        info = message.get("info") if isinstance(message.get("info"), dict) else {}
        if info.get("finish") == "stop":
            return message
        parts = message.get("parts") if isinstance(message.get("parts"), list) else []
        if any(isinstance(part, dict) and part.get("type") == "step-finish" and part.get("reason") == "stop" for part in parts):
            return message
    return messages[-1]


def _extract_text_parts(parts: list[Any]) -> str:
    texts: list[str] = []
    for part in parts:
        if isinstance(part, dict) and part.get("type") == "text" and isinstance(part.get("text"), str):
            text = _clean_terminal_text(part["text"].strip())
            if text:
                texts.append(text)
    return "\n\n".join(texts).strip()


def _clean_terminal_text(text: str) -> str:
    text = re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", text)
    text = re.sub(r"\r\n?", "\n", text)
    return text.strip()


def _execution_log_preview(stdout: str, stderr: str) -> str:
    combined = "\n".join(item for item in [stdout, stderr] if item).strip()
    if not combined:
        return ""
    lines = [line.strip() for line in combined.splitlines() if line.strip()]
    filtered = [line for line in lines if not line.startswith("Performing one time database migration") and not line.startswith("sqlite-migration:") and line != "Database migration complete."]
    return "\n".join(filtered[-12:])[:1600]


def _token_total(tokens: dict[str, Any] | None) -> int | None:
    if not isinstance(tokens, dict):
        return None
    total = _parse_int(tokens.get("total"))
    return total if total is not None else _parse_int(tokens.get("input"))


def _context_from_tokens(tokens: dict[str, Any] | None, state: str | None = None) -> dict[str, Any]:
    limit = _parse_int(env("OPENCODE_CONTEXT_LIMIT_TOKENS") or env("OPENCODE_CONTEXT_WINDOW") or "256000")
    used = _token_total(tokens)
    if state in {"calculating", "unavailable"}:
        used = None
    if state == "empty":
        used = 0
    usage_percent = round(used / limit * 100, 2) if used is not None and limit else None
    return {
        "source": "opencode_export_tokens" if used is not None else state or "unavailable",
        "used_tokens": used,
        "limit_tokens": limit,
        "usage_percent": usage_percent,
        "confidence": "high" if used is not None else "low",
    }


def _parse_int(value: Any) -> int | None:
    try:
        return int(float(str(value))) if value not in {None, ""} else None
    except (TypeError, ValueError):
        return None


def get_adapter() -> OpenCodeControlAdapter:
    selected = env("OPENCODE_CONTROL_ADAPTER", "cli").strip().lower()
    if selected == "cli":
        adapter = OpenCodeCliAdapter()
        if adapter.available():
            return adapter
        return UnavailableOpenCodeAdapter("configured OpenCode CLI adapter is unavailable")
    if selected == "mock":
        return MockOpenCodeAdapter()
    return UnavailableOpenCodeAdapter(f"unknown OPENCODE_CONTROL_ADAPTER: {selected or '<empty>'}")
