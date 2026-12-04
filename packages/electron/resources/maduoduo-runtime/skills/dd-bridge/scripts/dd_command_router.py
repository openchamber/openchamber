#!/usr/bin/env python3
"""/dd command router for the dedicated 码多多 controller."""

from __future__ import annotations

import argparse
import json
import re
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

from bridge_config import env, load_config, print_json
from opencode_control_adapter import OpenChamberDesktopAdapter, OpenCodeCliAdapter, _apply_server_session_status, _safe_preview_text, _session_directory, get_adapter, server_execution_mode, session_discovery_directories, set_request_scope
from path_authorization import is_under, workspace_roots
from report_summary import report_sections

import server_permission
from platform_runtime import service_status
from state_store import read_json, update_json


def _state_path() -> Path:
    root = Path(load_config()["bridge"]["state_dir"]) / "dd-controller"
    root.mkdir(parents=True, exist_ok=True)
    return root / "default_sessions.json"


def _model_state_path() -> Path:
    root = Path(load_config()["bridge"]["state_dir"]) / "dd-controller"
    root.mkdir(parents=True, exist_ok=True)
    return root / "session_models.json"


def _list_state_path() -> Path:
    root = Path(load_config()["bridge"]["state_dir"]) / "dd-controller"
    root.mkdir(parents=True, exist_ok=True)
    return root / "session_list_snapshots.json"


def _scope(open_id: str = "", chat_id: str = "") -> str:
    return f"{open_id or 'local'}|{chat_id or 'default'}"


def _session_scope(session_id: str, open_id: str = "", chat_id: str = "") -> str:
    return f"{_scope(open_id, chat_id)}|{session_id}"


def _read_defaults() -> dict[str, str]:
    return read_json(_state_path(), dict, validator=lambda data: isinstance(data, dict))


def _get_default(open_id: str = "", chat_id: str = "") -> str:
    return _read_defaults().get(_scope(open_id, chat_id), "")


def _set_default(session_id: str, open_id: str = "", chat_id: str = "") -> None:
    key = _scope(open_id, chat_id)
    update_json(_state_path(), dict, lambda data: data.update({key: session_id}), validator=lambda data: isinstance(data, dict))


def _clear_default(open_id: str = "", chat_id: str = "") -> None:
    key = _scope(open_id, chat_id)
    update_json(_state_path(), dict, lambda data: (data.pop(key, None), data)[1], validator=lambda data: isinstance(data, dict))


def _read_list_snapshots() -> dict[str, Any]:
    return read_json(_list_state_path(), dict, validator=lambda data: isinstance(data, dict))


def _write_list_snapshot(sessions: list[dict[str, Any]], open_id: str = "", chat_id: str = "", sources: dict[str, Any] | None = None) -> None:
    key = _scope(open_id, chat_id)
    sources = sources or {}
    snapshot = {
        "updated_at": int(time.time()),
        "discovery_mode": sources.get("discovery_mode"),
        "sort": sources.get("sort"),
        "directories": sources.get("directories") or [],
        "sessions_total": sources.get("merged_total", len(sessions)),
        "sessions": [
            {
                "display_index": item.get("display_index"),
                "session_id": item.get("session_id"),
                "name": item.get("name"),
                "workspace": item.get("workspace"),
                "updated_at_ms": item.get("updated_at_ms"),
                "discovery_sources": item.get("discovery_sources") or [],
                "control_adapter": item.get("control_adapter"),
                "session_source": item.get("session_source"),
            }
            for item in sessions
        ],
    }
    update_json(_list_state_path(), dict, lambda data: data.update({key: snapshot}), validator=lambda data: isinstance(data, dict))


def _snapshot_target(index: int, open_id: str = "", chat_id: str = "") -> dict[str, Any] | None:
    scoped = _read_list_snapshots().get(_scope(open_id, chat_id))
    sessions = scoped.get("sessions") if isinstance(scoped, dict) else []
    if not isinstance(sessions, list):
        return None
    return next((item for item in sessions if isinstance(item, dict) and int(item.get("display_index") or 0) == index), None)


def _read_model_overrides() -> dict[str, str]:
    return read_json(_model_state_path(), dict, validator=lambda data: isinstance(data, dict))


def _get_model_override(session_id: str, open_id: str = "", chat_id: str = "") -> str:
    return _read_model_overrides().get(_session_scope(session_id, open_id, chat_id), "")


def _set_model_override(session_id: str, model: str, open_id: str = "", chat_id: str = "") -> None:
    key = _session_scope(session_id, open_id, chat_id)
    update_json(_model_state_path(), dict, lambda data: data.update({key: model}), validator=lambda data: isinstance(data, dict))


def _clear_model_override(session_id: str, open_id: str = "", chat_id: str = "") -> None:
    key = _session_scope(session_id, open_id, chat_id)
    update_json(_model_state_path(), dict, lambda data: (data.pop(key, None), data)[1], validator=lambda data: isinstance(data, dict))


def help_text() -> dict[str, Any]:
    return {
        "ok": True,
        "commands": [
            "/dd ls",
            "/dd ls full",
            "/dd 1",
            "/dd cur",
            "/dd new",
            "/dd hot",
            "/dd default",
            "/dd exit",
            "/dd 1 ok",
            "/dd 1 new",
            "/dd 1 rollover",
            "/dd 1 models",
            "/dd 1 models <模型名>",
            "/dd 1 build",
            "/dd 1 sum",
            "/dd 1 tail",
            "/dd 1 tail 3",
            "/dd 1 tail full",
            "/dd 1 <任务>",
        ],
        "natural_language": ["新建一个码多多", "码多多1，新建", "码多多1，同意继续", "码多多1，汇报进展", "码多多1，继续实现刚才的方案，完成后汇报"],
        "limitations": ["CLI headless 不执行本机 TUI 内部 /module；模型切换请用 /dd 1 models <模型名>"],
    }


def status(open_id: str = "", chat_id: str = "") -> dict[str, Any]:
    default_id = _get_default(open_id, chat_id)
    context_window = env("OPENCODE_CONTEXT_LIMIT_TOKENS") or env("OPENCODE_CONTEXT_WINDOW") or "1000000"
    state_status = _long_connection_status()
    runtime_config = state_status.get("runtime_config") if isinstance(state_status.get("runtime_config"), dict) else {}
    adapter = _adapter_for_runtime(runtime_config)
    context_window_tokens = runtime_config.get("context_window_tokens")
    if context_window_tokens is None:
        context_window_tokens = int(context_window) if str(context_window).isdigit() else context_window
    server_api = adapter.server_health()
    default_session, _default_adapter = _session_by_id(default_id, runtime_config) if default_id else (None, adapter)
    models = adapter.list_models() if hasattr(adapter, "list_models") else []
    state_root = Path(load_config()["bridge"]["state_dir"])
    tasks = {
        "MaduoduoDDController": _scheduled_task_status("MaduoduoDDController"),
        "MaduoduoOpenCodeServer": _scheduled_task_status("MaduoduoOpenCodeServer"),
    }
    default_model_override = _get_model_override(default_id, open_id, chat_id) if default_id else ""
    _visible_sessions, session_sources = _combined_sessions(runtime_config)
    return {
        "ok": True,
        "controller": "dd",
        "adapter": adapter.name,
        "configured_adapter": runtime_config.get("adapter") or None,
        "control_adapter": adapter.name,
        "transport_target": "long_connection",
        "cli_headless_send_enabled": runtime_config.get("cli_headless_send_enabled") if "cli_headless_send_enabled" in runtime_config else env("OPENCODE_CLI_ADAPTER_ALLOW_SEND", "false").strip().lower() in {"1", "true", "yes", "on"},
        "adapter_timeout_seconds": runtime_config.get("adapter_timeout_seconds"),
        "event_timeout_seconds": runtime_config.get("event_timeout_seconds"),
        "server_timeout_seconds": runtime_config.get("server_timeout_seconds"),
        "context_window_tokens": context_window_tokens,
        "sessions_count": session_sources["merged_total"],
        "session_sources": session_sources,
        "default_session_id": default_id or None,
        "default_session": default_session,
        "long_connection": state_status,
        "server_api": server_api,
        "models_count": len(models),
        "scheduled_tasks": tasks,
        "default_model_override": default_model_override or None,
            "services": {
            "controller": {
                "online": bool(state_status.get("connected")),
                "task": tasks["MaduoduoDDController"],
                "log_path": str(state_root / "long-connection" / "dd-controller.log"),
                "log_age_seconds": _file_age_seconds(state_root / "long-connection" / "dd-controller.log"),
                "err_path": str(state_root / "long-connection" / "dd-controller.err.log"),
            },
            "opencode_server": {
                "online": bool(server_api.get("available")),
                "task": tasks["MaduoduoOpenCodeServer"],
                "url": server_api.get("url") or env("OPENCODE_SERVER_URL") or "http://127.0.0.1:4096",
                "version": _server_api_version(server_api),
                "log_path": str(state_root / "opencode-server" / "opencode-server.log"),
                "log_age_seconds": _file_age_seconds(state_root / "opencode-server" / "opencode-server.log"),
                "err_path": str(state_root / "opencode-server" / "opencode-server.err.log"),
            },
        },
    }


def _long_connection_status() -> dict[str, Any]:
    path = Path(load_config()["bridge"]["state_dir"]) / "long-connection" / "status.json"
    if not path.exists():
        return {"status_file": str(path), "available": False}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {"status_file": str(path), "available": False, "error": "unreadable status.json"}
    now = time.time()
    updated_at = data.get("updated_at")
    age_seconds = max(0, int(now - updated_at)) if isinstance(updated_at, (int, float)) else None
    heartbeat_at = data.get("heartbeat_at")
    heartbeat_age_seconds = max(0, int(now - heartbeat_at)) if isinstance(heartbeat_at, (int, float)) else None
    heartbeat_fresh = heartbeat_age_seconds is not None and heartbeat_age_seconds <= _heartbeat_fresh_seconds()
    controller_pid = str(data.get("controller_pid") or "").strip()
    pid_path = path.with_name("dd-controller.pid")
    try:
        pid_file_value = pid_path.read_text(encoding="ascii").strip()
    except OSError:
        pid_file_value = ""
    from platform_runtime import process_by_pid

    controller_process = process_by_pid(controller_pid) if controller_pid else None
    process_command = str((controller_process or {}).get("CommandLine") or "")
    process_identity_ok = bool(controller_process) and "feishu_long_connection_client.py" in process_command.lower() and pid_file_value == controller_pid
    reported_connected = data.get("connected") is True
    return {
        "status_file": str(path),
        "available": True,
        "connected": reported_connected and heartbeat_fresh and process_identity_ok,
        "reported_connected": reported_connected,
        "processing": data.get("processing"),
        "started_at": data.get("started_at"),
        "updated_at": updated_at,
        "age_seconds": age_seconds,
        "heartbeat_at": heartbeat_at,
        "heartbeat_age_seconds": heartbeat_age_seconds,
        "heartbeat_fresh": heartbeat_fresh,
        "heartbeat_fresh_seconds": _heartbeat_fresh_seconds(),
        "controller_pid": int(controller_pid) if controller_pid.isdigit() else None,
        "pid_file": str(pid_path),
        "pid_file_value": int(pid_file_value) if pid_file_value.isdigit() else None,
        "process_identity_ok": process_identity_ok,
        "controller_process": controller_process,
        "last_text": data.get("last_text"),
        "last_elapsed_seconds": data.get("last_elapsed_seconds"),
        "last_error": data.get("last_error"),
        "last_success_at": data.get("last_success_at"),
        "last_success_text": data.get("last_success_text"),
        "last_success_elapsed_seconds": data.get("last_success_elapsed_seconds"),
        "last_success_session_id": data.get("last_success_session_id"),
        "last_success_finish": data.get("last_success_finish"),
        "last_success_status": data.get("last_success_status"),
        "last_success_context": data.get("last_success_context"),
        "runtime_config": data.get("runtime_config"),
    }


def _heartbeat_fresh_seconds() -> int:
    try:
        return max(3, int(env("DD_BRIDGE_HEARTBEAT_FRESH_SECONDS", "45") or "45"))
    except ValueError:
        return 45


def _scheduled_task_status(name: str) -> dict[str, Any]:
    return service_status(name)


def _file_age_seconds(path: Path) -> int | None:
    try:
        return int(time.time() - path.stat().st_mtime) if path.exists() else None
    except OSError:
        return None


def _server_api_version(server_api: dict[str, Any]) -> str:
    data = server_api.get("data") if isinstance(server_api.get("data"), dict) else {}
    return str(data.get("version") or "unknown").strip()


def _adapter_for_runtime(runtime_config: dict[str, Any] | None = None):
    runtime_config = runtime_config or {}
    selected = str(runtime_config.get("adapter") or "").strip().lower()
    if selected == "cli":
        allow_send = runtime_config.get("cli_headless_send_enabled") if "cli_headless_send_enabled" in runtime_config else None
        cli = OpenCodeCliAdapter(allow_send=bool(allow_send) if allow_send is not None else None)
        if cli.available():
            return cli
        from opencode_control_adapter import UnavailableOpenCodeAdapter

        return UnavailableOpenCodeAdapter("configured local runtime adapter is unavailable")
    if selected == "desktop":
        desktop = OpenChamberDesktopAdapter()
        if desktop.available():
            return desktop
        from opencode_control_adapter import UnavailableOpenCodeAdapter

        return UnavailableOpenCodeAdapter("configured Maduoduo desktop adapter is unavailable")
    if selected == "mock":
        from opencode_control_adapter import MockOpenCodeAdapter

        return MockOpenCodeAdapter()
    if selected:
        from opencode_control_adapter import UnavailableOpenCodeAdapter

        return UnavailableOpenCodeAdapter(f"unknown OPENCODE_CONTROL_ADAPTER: {selected}")
    return get_adapter()


def _session_sources(runtime_config: dict[str, Any] | None = None) -> tuple[Any, Any]:
    return _adapter_for_runtime(runtime_config), OpenChamberDesktopAdapter()


def _adapter_available(adapter: Any) -> bool:
    available = getattr(adapter, "available", None)
    return bool(callable(available) and available())


def _preferred_sessions(cli: Any, desktop: Any, enrich_limit: int = 0) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    active_source = "desktop"
    fallback_used = False
    if desktop.available():
        sessions = desktop.list_sessions()
        if sessions:
            enrich = getattr(cli, "enrich_sessions", None)
            sessions = enrich(sessions, limit=enrich_limit) if _adapter_available(cli) and callable(enrich) and enrich_limit > 0 else sessions
        else:
            active_source = "server_api"
            fallback_used = True
            fallback_reason = "desktop_empty"
    else:
        active_source = "server_api"
        fallback_used = True
        fallback_reason = "desktop_unavailable"
        sessions = []
    if active_source == "server_api":
        list_server = getattr(cli, "list_server_sessions", None)
        sessions = list_server() if _adapter_available(cli) and callable(list_server) else []
        if sessions:
            enrich = getattr(cli, "enrich_sessions", None)
            sessions = enrich(sessions, limit=enrich_limit) if callable(enrich) and enrich_limit > 0 else sessions
        else:
            active_source = "cli"
            fallback_reason = "server_unavailable"
            list_cli = getattr(cli, "list_cli_sessions", None)
            sessions = list_cli() if _adapter_available(cli) and callable(list_cli) else []
            enrich = getattr(cli, "enrich_sessions", None)
            sessions = enrich(sessions, limit=enrich_limit) if sessions and callable(enrich) and enrich_limit > 0 else sessions
    sessions = sorted(sessions, key=lambda item: int(item.get("updated_at_ms") or 0), reverse=True)
    return sessions, {
        "active_source": active_source,
        "fallback_used": fallback_used,
        "fallback_reason": fallback_reason if fallback_used else None,
        "total": len(sessions),
        "desktop_directory": desktop.directory,
        "desktop_available": active_source == "desktop",
        "control_adapter": getattr(cli, "name", "unknown"),
    }


def _enrich_execution_status(cli: Any, sessions: list[dict[str, Any]]) -> None:
    status_needed = [item for item in sessions[:10] if str(item.get("status") or "unknown") == "unknown"]
    status_bundle = getattr(cli, "server_status_bundle", None)
    if not status_needed or not (_adapter_available(cli) and callable(status_bundle)):
        return
    directories: list[str] = []
    for item in status_needed:
        directory = str(item.get("workspace") or item.get("discovery_directory") or "").strip()
        if directory and directory != "unknown" and directory not in directories and len(directories) < 10:
            directories.append(directory)
    if not directories:
        return
    statuses: dict[str, Any] = {}
    active_children: dict[str, list[str]] = {}
    with ThreadPoolExecutor(max_workers=max(1, min(8, len(directories)))) as executor:
        results = list(zip(directories, executor.map(lambda directory: status_bundle(directory), directories)))
    for directory, result in results:
        try:
            directory_statuses, directory_children = result
        except Exception:
            continue
        statuses.update(directory_statuses or {})
        for key, value in (directory_children or {}).items():
            active_children.setdefault(key, []).extend(value)
    _apply_server_session_status(status_needed, statuses, active_children)


def _combined_sessions(runtime_config: dict[str, Any] | None = None, enrich_limit: int = 0) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    cli = _adapter_for_runtime(runtime_config)
    known_directories = session_discovery_directories()
    candidates: list[dict[str, Any]] = []
    source_counts = {"desktop": 0, "server_api": 0, "cli": 0}
    errors: list[str] = []
    server_global_ok = False

    # Primary source: one global Server API list covers every project directory,
    # including directories created later by the desktop app outside any fixed list.
    list_global = getattr(cli, "list_server_sessions_global", None)
    if _adapter_available(cli) and callable(list_global):
        try:
            discovered = list_global()
            server_global_ok = True
        except Exception as exc:
            discovered = []
            errors.append(f"server_api:global:{exc}")
        for item in discovered if isinstance(discovered, list) else []:
            if not isinstance(item, dict):
                continue
            copied = dict(item)
            copied.setdefault("discovery_directory", str(copied.get("workspace") or ""))
            copied["discovery_sources"] = list(copied.get("discovery_sources") or ["server_api"])
            candidates.append(copied)
            source_counts["server_api"] += 1
    else:
        # Legacy adapters without global listing still get per-directory server discovery.
        list_server = getattr(cli, "list_server_sessions_for_directory", None)
        if _adapter_available(cli) and callable(list_server):
            for directory in known_directories:
                try:
                    discovered = list_server(directory)
                except Exception as exc:
                    errors.append(f"server_api:{directory or 'global'}:{exc}")
                    continue
                for item in discovered if isinstance(discovered, list) else []:
                    if not isinstance(item, dict):
                        continue
                    copied = dict(item)
                    copied.setdefault("discovery_directory", directory)
                    copied["discovery_sources"] = list(copied.get("discovery_sources") or ["server_api"])
                    candidates.append(copied)
                    source_counts["server_api"] += 1

    # Secondary source: Desktop API for known directories adds desktop control-plane
    # and busy/idle status semantics. Known directories are enrichment roots only,
    # never the discovery boundary.
    def desktop_sessions(directory: str) -> list[dict[str, Any]]:
        desktop = OpenChamberDesktopAdapter(directory=directory)
        if not desktop.available():
            return []
        return desktop.list_sessions()

    if known_directories:
        with ThreadPoolExecutor(max_workers=max(1, min(8, len(known_directories)))) as executor:
            tasks = [("desktop", directory, executor.submit(desktop_sessions, directory)) for directory in known_directories]
            future_meta = {future: (source, directory) for source, directory, future in tasks}
            for future in as_completed(future_meta):
                source, directory = future_meta[future]
                try:
                    discovered = future.result()
                except Exception as exc:
                    errors.append(f"{source}:{directory or 'global'}:{exc}")
                    continue
                for item in discovered if isinstance(discovered, list) else []:
                    if not isinstance(item, dict):
                        continue
                    copied = dict(item)
                    copied.setdefault("discovery_directory", directory)
                    copied["discovery_sources"] = [source]
                    candidates.append(copied)
                    source_counts[source] += 1

    # Final fallback: the CLI list is global but has no reliable workspace metadata,
    # so recover workspace from the OpenCode database and use it only when both API
    # sources returned nothing.
    if not candidates:
        list_cli = getattr(cli, "list_cli_sessions", None)
        if _adapter_available(cli) and callable(list_cli):
            try:
                cli_candidates = list_cli()
            except Exception as exc:
                errors.append(f"cli:global:{exc}")
                cli_candidates = []
            for item in cli_candidates if isinstance(cli_candidates, list) else []:
                if isinstance(item, dict):
                    copied = dict(item)
                    copied["discovery_sources"] = ["cli"]
                    if str(copied.get("workspace") or "") in {"", "unknown"}:
                        directory = _session_directory(str(copied.get("session_id") or ""))
                        if directory:
                            copied["workspace"] = directory
                    candidates.append(copied)
                    source_counts["cli"] += 1

    sessions_by_id: dict[str, dict[str, Any]] = {}
    duplicate_count = 0
    for candidate in candidates:
        session_id = str(candidate.get("session_id") or "").strip()
        if not session_id or candidate.get("parent_id") or candidate.get("parentID"):
            continue
        try:
            candidate["updated_at_ms"] = int(candidate.get("updated_at_ms") or 0)
        except (TypeError, ValueError):
            candidate["updated_at_ms"] = 0
        existing = sessions_by_id.get(session_id)
        if existing is None:
            sessions_by_id[session_id] = candidate
            continue
        duplicate_count += 1
        sources = sorted(set(existing.get("discovery_sources") or []) | set(candidate.get("discovery_sources") or []))
        existing_sources = existing.get("discovery_sources") or []
        desktop_tiebreak = candidate["updated_at_ms"] == int(existing.get("updated_at_ms") or 0) and "desktop" in (candidate.get("discovery_sources") or []) and "desktop" not in existing_sources
        if candidate["updated_at_ms"] > int(existing.get("updated_at_ms") or 0) or desktop_tiebreak:
            candidate["discovery_sources"] = sources
            if "desktop" in sources:
                candidate["control_adapter"] = "desktop"
            sessions_by_id[session_id] = candidate
        else:
            existing["discovery_sources"] = sources
            if "desktop" in sources:
                existing["control_adapter"] = "desktop"

    sessions = sorted(sessions_by_id.values(), key=lambda item: int(item.get("updated_at_ms") or 0), reverse=True)
    _enrich_execution_status(cli, sessions)
    if enrich_limit > 0:
        enrich = getattr(cli, "enrich_sessions", None)
        sessions = enrich(sessions, limit=enrich_limit) if _adapter_available(cli) and callable(enrich) else sessions
    source_info = {
        "active_source": "combined",
        "fallback_used": False,
        "fallback_reason": None,
        "total": len(sessions),
        "directories": known_directories,
        "directory_count": len(known_directories),
        "source_counts": source_counts,
        "duplicate_count": duplicate_count,
        "errors": errors,
        "discovery_mode": "multi_workspace_multi_source",
        "server_global_ok": server_global_ok,
        "sort": "updated_at_ms_desc",
        "control_adapter": getattr(cli, "name", "unknown"),
    }
    latest = sessions[0] if sessions else {}
    visible = []
    for item in sessions[:10]:
        copied = dict(item)
        if copied.get("status") == "executing" and copied.get("context_state") == "unavailable":
            copied["context_state"] = "calculating"
        copied["display_index"] = len(visible) + 1
        visible.append(copied)
    return visible, {
        **source_info,
        "shown": len(visible),
        "merged_total": len(sessions),
        "merged_shown": len(visible),
        "latest_session_id": latest.get("session_id"),
        "latest_updated_at_ms": latest.get("updated_at_ms"),
        "latest_age_seconds": max(0, int(time.time() - int(latest.get("updated_at_ms") or 0) / 1000)) if latest.get("updated_at_ms") else None,
        "generated_at": int(time.time()),
    }


def _adapter_for_session(session: dict[str, Any], runtime_config: dict[str, Any] | None = None):
    if session.get("control_adapter") == "desktop":
        return OpenChamberDesktopAdapter(directory=str(session.get("workspace") or "") or None)
    return _adapter_for_runtime(runtime_config)


def _session_by_id(session_id: str, runtime_config: dict[str, Any] | None = None) -> tuple[dict[str, Any] | None, Any]:
    cli = _adapter_for_runtime(runtime_config)
    desktop = OpenChamberDesktopAdapter()
    desktop_session = desktop.get_session(session_id) if desktop.available() else None
    if desktop_session:
        enrich = getattr(cli, "enrich_sessions", None)
        enriched = enrich([desktop_session], limit=1)[0] if _adapter_available(cli) and callable(enrich) else desktop_session
        return enriched, _adapter_for_session(enriched, runtime_config)
    cli_session = cli.get_session(session_id)
    if cli_session:
        return cli_session, cli
    return None, cli


def list_sessions(open_id: str = "", chat_id: str = "", full: bool = False, persist: bool = True) -> dict[str, Any]:
    state_status = _long_connection_status()
    runtime_config = state_status.get("runtime_config") if isinstance(state_status.get("runtime_config"), dict) else {}
    adapter = _adapter_for_runtime(runtime_config)
    sessions, sources = _combined_sessions(runtime_config, enrich_limit=8 if full else 0)
    default_id = _get_default(open_id, chat_id)
    visible_sessions = []
    for item in sessions:
        copied = dict(item)
        copied["is_default_session"] = bool(default_id and copied.get("session_id") == default_id)
        override = _get_model_override(str(copied.get("session_id", "")), open_id, chat_id)
        if override:
            copied["model_override"] = override
        visible_sessions.append(copied)
    if persist:
        _write_list_snapshot(visible_sessions, open_id, chat_id, sources)
    return {
        "ok": True,
        "adapter": adapter.name,
        "discovery_source": sources["active_source"],
        "control_adapter": adapter.name,
        "sessions": visible_sessions,
        "sessions_total": sources["merged_total"],
        "sessions_shown": len(visible_sessions),
        "sessions_limit": 10,
        "session_sources": sources,
        "full": full,
        "default_session_id": default_id or None,
        "list_generated_at": int(time.time()),
        "note": f"Shows the 10 most recently updated top-level sessions from {sources['active_source']} discovery.",
    }


def default_status(open_id: str = "", chat_id: str = "") -> dict[str, Any]:
    session, error = _default_session(open_id, chat_id)
    if error:
        return {"ok": False, "error": "no default session", "detail": "当前 open_id + chat_id 未设置默认Session。", "suggest": ["/dd ls", "/dd 1", "/dd new"]}
    return {"ok": True, "default_session": session, "default_session_id": session.get("session_id"), "scope": _scope(open_id, chat_id)}


def risk_sessions(open_id: str = "", chat_id: str = "") -> dict[str, Any]:
    state_status = _long_connection_status()
    runtime_config = state_status.get("runtime_config") if isinstance(state_status.get("runtime_config"), dict) else {}
    sessions, sources = _combined_sessions(runtime_config, enrich_limit=8)
    risks = sorted(
        [item for item in sessions if item.get("context_usage_percent") is not None],
        key=lambda item: float(item.get("context_usage_percent") or 0),
        reverse=True,
    )[:8]
    return {"ok": True, "risk_sessions": risks, "session_sources": sources, "default_session_id": _get_default(open_id, chat_id)}


def current(open_id: str = "", chat_id: str = "") -> dict[str, Any]:
    state_status = _long_connection_status()
    runtime_config = state_status.get("runtime_config") if isinstance(state_status.get("runtime_config"), dict) else {}
    default_id = _get_default(open_id, chat_id)
    if not default_id:
        return {"ok": False, "error": "no default session", "suggest": ["/dd ls", "/dd 1"]}
    session, _adapter = _session_by_id(default_id, runtime_config)
    if not session:
        _clear_default(open_id, chat_id)
        return {"ok": False, "error": "default session unavailable", "suggest": ["/dd ls", "/dd 1"]}
    return _current_session_result(session, default_id, open_id, chat_id)


def _current_session_result(session: dict[str, Any], default_id: str = "", open_id: str = "", chat_id: str = "") -> dict[str, Any]:
    session = dict(session)
    session_id = str(session.get("session_id") or "")
    session["model_override"] = _get_model_override(session_id, open_id, chat_id) or None
    return {"ok": True, "current_session": session, "default_session_id": default_id or None, "is_default_session": bool(default_id and session_id == default_id)}


def _target_by_index(index_text: str, open_id: str = "", chat_id: str = "") -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    try:
        index = int(index_text)
    except ValueError:
        return None, {"ok": False, "error": f"invalid session index: {index_text}"}
    snapshot = _snapshot_target(index, open_id, chat_id)
    if snapshot:
        state_status = _long_connection_status()
        runtime_config = state_status.get("runtime_config") if isinstance(state_status.get("runtime_config"), dict) else {}
        session, _adapter = _session_by_id(str(snapshot.get("session_id") or ""), runtime_config)
        if session:
            session["display_index"] = index
            return session, None
        return None, {"ok": False, "error": f"session unavailable: {index}", "suggest": ["/dd ls"]}
    state_status = _long_connection_status()
    runtime_config = state_status.get("runtime_config") if isinstance(state_status.get("runtime_config"), dict) else {}
    sessions, _sources = _combined_sessions(runtime_config)
    session = next((item for item in sessions if int(item.get("display_index") or 0) == index), None)
    if not session:
        return None, {"ok": False, "error": f"session not found: {index}", "suggest": ["/dd ls"]}
    return session, None


def _default_session(open_id: str = "", chat_id: str = "") -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    state_status = _long_connection_status()
    runtime_config = state_status.get("runtime_config") if isinstance(state_status.get("runtime_config"), dict) else {}
    default_id = _get_default(open_id, chat_id)
    if not default_id:
        return None, {"ok": False, "error": "no default session", "suggest": ["/dd ls", "/dd 1"]}
    session, _adapter = _session_by_id(default_id, runtime_config)
    if not session:
        _clear_default(open_id, chat_id)
        return None, {"ok": False, "error": "default session unavailable", "suggest": ["/dd ls", "/dd 1"]}
    return session, None


def _module_command(action: str) -> str:
    rest = action.split(maxsplit=1)[1] if len(action.split(maxsplit=1)) > 1 else ""
    return f"/module {rest}".rstrip()


def _new_title_from_action(action: str) -> str | None:
    stripped = action.strip()
    lowered = stripped.lower()
    for prefix in ("新建一个码多多", "新建码多多", "新建一个", "新建", "new"):
        if lowered == prefix.lower():
            return None
        if lowered.startswith(prefix.lower() + " "):
            return stripped[len(prefix):].strip() or None
    return None


def _create_empty_default(adapter, open_id: str = "", chat_id: str = "", title: str | None = None, template_session: dict[str, Any] | None = None) -> dict[str, Any]:
    result = adapter.create_empty_session(title=title, template_session=template_session)
    if result.get("ok") and result.get("new_session_id"):
        _set_default(str(result["new_session_id"]), open_id, chat_id)
        result["set_default_session"] = True
    return result


def _create_default_and_run(adapter, task: str, open_id: str = "", chat_id: str = "", template_session: dict[str, Any] | None = None) -> dict[str, Any]:
    task = task.strip()
    if not task:
        return _create_empty_default(adapter, open_id, chat_id, template_session=template_session)
    created = _create_empty_default(adapter, open_id, chat_id, title=_safe_preview_text(task, 80), template_session=template_session)
    if not created.get("ok") or not created.get("new_session_id"):
        return created
    session_id = str(created["new_session_id"])
    sent = _send_to_session(adapter, session_id, task, open_id, chat_id)
    sent["created_session"] = created
    sent["new_session_id"] = session_id
    sent["new_session"] = created.get("new_session")
    sent["set_default_session"] = True
    sent["action"] = "new_session_and_run"
    return sent


def _risk_label(value: Any) -> str:
    try:
        usage = float(value)
    except (TypeError, ValueError):
        return ""
    if usage >= 95:
        return "高风险"
    if usage >= 85:
        return "建议 compact/rollover"
    if usage >= 70:
        return "接近上限"
    return ""


def _risk_suggestion(value: Any, index: Any) -> str:
    try:
        usage = float(value)
    except (TypeError, ValueError):
        return f"/dd {index} sum" if index else "/dd ls"
    if usage >= 85:
        return f"/dd {index} compact；Server API 不可用时 /dd {index} rollover" if index else "compact；Server API 不可用时 rollover"
    if usage >= 70:
        return f"/dd {index} sum 后决定是否 rollover" if index else "查看摘要后决定是否 rollover"
    return f"/dd {index} tail" if index else "/dd ls"


def _context_text(session: dict[str, Any]) -> str:
    state = str(session.get("context_state") or "unavailable")
    if state == "calculating":
        return "计算中"
    if state == "unavailable":
        return "暂不可用"
    if state == "empty":
        return f"0 / {session.get('context_limit_tokens', 'unknown')} (0.0%) · 空白"
    return f"{session.get('context_used_tokens', 'unknown')} / {session.get('context_limit_tokens', 'unknown')} ({session.get('context_usage_percent', 'unknown')}%)"


def _compact_savings(before: dict[str, Any], after: dict[str, Any]) -> str:
    before_used = _parse_number(before.get("used_tokens"))
    after_used = _parse_number(after.get("used_tokens"))
    before_percent = _parse_number(before.get("usage_percent"))
    after_percent = _parse_number(after.get("usage_percent"))
    if before_used is None or after_used is None:
        return "unknown"
    saved = max(0, before_used - after_used)
    if before_percent is not None and after_percent is not None:
        return f"{int(saved)} tokens，降低 {round(max(0, before_percent - after_percent), 2)} 个百分点"
    return f"{int(saved)} tokens"


def _parse_number(value: Any) -> float | None:
    try:
        return float(str(value)) if value not in {None, ""} else None
    except (TypeError, ValueError):
        return None


def _is_hard_stop_intent(text: str) -> bool:
    lowered = text.strip().lower()
    compact = lowered.replace(" ", "")
    return lowered in {
        "stop",
        "cancel",
        "esc",
        "esc esc",
        "停止",
        "立刻停止",
        "中断",
        "中断当前执行",
        "取消",
        "取消当前执行",
    } or compact in {"escesc", "按两次esc", "双esc", "esc两次"}


def _send_to_session(adapter, session_id: str, text: str, open_id: str = "", chat_id: str = "") -> dict[str, Any]:
    model = _get_model_override(session_id, open_id, chat_id)
    set_request_scope(open_id, chat_id)
    try:
        return adapter.send_input(session_id, text, model=model or None)
    finally:
        set_request_scope("", "")


def _pending_command(adapter, open_id: str = "", chat_id: str = "") -> dict[str, Any]:
    approvals = server_permission.waiting_approvals(open_id, chat_id)
    server_unreachable = False
    foreign: list[dict[str, Any]] = []
    live = adapter.list_permission_requests() if hasattr(adapter, "list_permission_requests") else {"ok": False, "requests": []}
    if live.get("ok"):
        claimed_ids = {str(item.get("permission_request_id") or "") for item in approvals}
        for request in live.get("requests", []):
            if str(request.get("id") or "") not in claimed_ids:
                foreign.append(request)
    else:
        server_unreachable = True
    result: dict[str, Any] = {
        "ok": True,
        "action": "pending",
        "pending_approvals": approvals,
        "server_permission_requests": foreign,
        "server_unreachable": server_unreachable,
        "execution_mode": server_execution_mode(),
        "source": "bridge_approval_state+opencode_server_api" if not server_unreachable else "bridge_approval_state",
    }
    if not approvals and not foreign:
        result["note"] = "当前没有等待确认的权限审批。" if not server_unreachable else "码多多 Server API 不可达，仅确认桥审批状态为空；其余 fail-closed。"
    return result


def _model_candidates(adapter) -> tuple[list[str], list[str]]:
    models = adapter.list_models()
    managed_prefixes = load_config().get("bridge", {}).get("managed_model_prefixes") or []
    if managed_prefixes:
        models = [item for item in models if any(str(item).lower().startswith(prefix.lower()) for prefix in managed_prefixes)]
    return models, managed_prefixes


def _resolve_model(adapter, query: str) -> dict[str, Any]:
    query = query.strip()
    if not query:
        return {"ok": False, "error": "model query is empty", "suggest": ["/dd 1 models", "/dd 1 models gpt-5.5"]}
    managed_prefixes = load_config().get("bridge", {}).get("managed_model_prefixes") or []
    if "/" in query and not managed_prefixes:
        return {"ok": True, "model": query, "match_type": "explicit"}
    models, managed_prefixes = _model_candidates(adapter)
    if not models:
        if managed_prefixes:
            return {"ok": False, "error": "configured managed model scope matched no available models", "suggest": ["检查 bridge.managed_model_prefixes 或 DD_BRIDGE_MANAGED_MODEL_PREFIXES"]}
        return {"ok": False, "error": "cannot list models", "suggest": ["使用完整 provider/model，例如 /dd 1 models getaitoken/gpt-5.5"]}
    lowered = query.lower()
    exact_full = [item for item in models if item.lower() == lowered]
    if exact_full:
        return {"ok": True, "model": exact_full[0], "match_type": "exact_full", "available_models": models}
    if "/" in query:
        if managed_prefixes:
            return {"ok": False, "error": "model is outside configured managed model scope", "query": query, "available_models": models[:12], "suggest": ["/dd 1 models"]}
        return {"ok": True, "model": query, "match_type": "explicit"}
    exact_leaf = [item for item in models if item.rsplit("/", 1)[-1].lower() == lowered]
    if len(exact_leaf) == 1:
        return {"ok": True, "model": exact_leaf[0], "match_type": "exact_name", "available_models": models}
    candidates = [item for item in models if lowered in item.lower() or lowered in item.rsplit("/", 1)[-1].lower()]
    if len(candidates) == 1:
        return {"ok": True, "model": candidates[0], "match_type": "unique_fragment", "available_models": models}
    if candidates:
        return {"ok": False, "error": "model query matched multiple candidates", "query": query, "candidates": candidates[:12], "suggest": [f"/dd 1 models {candidates[0]}"]}
    return {"ok": False, "error": "model not found", "query": query, "available_models": models[:12], "suggest": ["/dd 1 models", "使用更完整的模型名片段"]}


MODEL_SWITCH_PREFIXES = (
    "切换模型为",
    "模型切换为",
    "设置模型为",
    "设定模型为",
    "模型设置为",
    "换模型为",
    "改模型为",
    "模型改为",
    "切到",
    "换成",
    "改为",
)

MODEL_SWITCH_PATTERN = r"(?:" + "|".join(re.escape(item) for item in MODEL_SWITCH_PREFIXES) + r"|(?<![^\s])用)\s*([\w.:/-]+)"


def _model_switch_query(text: str) -> str:
    match = re.search(MODEL_SWITCH_PATTERN, text, re.IGNORECASE)
    return match.group(1) if match else ""


def _model_command(adapter, session: dict[str, Any], action: str, open_id: str = "", chat_id: str = "") -> dict[str, Any]:
    session_id = str(session["session_id"])
    rest = action.split(maxsplit=1)[1].strip() if len(action.split(maxsplit=1)) > 1 else ""
    current_model = _get_model_override(session_id, open_id, chat_id)
    if not rest:
        models, managed_prefixes = _model_candidates(adapter)
        if not models and managed_prefixes:
            return {"ok": False, "action": "model_override_status", "error": "configured managed model scope matched no available models", "suggest": ["检查 bridge.managed_model_prefixes 或 DD_BRIDGE_MANAGED_MODEL_PREFIXES"]}
        return {"ok": True, "action": "model_override_status", "session": session, "session_id": session_id, "model_override": current_model or None, "available_models": models[:12], "scope": _session_scope(session_id, open_id, chat_id)}
    if rest.lower() in {"default", "clear", "reset", "默认"}:
        _clear_model_override(session_id, open_id, chat_id)
        return {"ok": True, "action": "model_override_cleared", "session": session, "session_id": session_id, "scope": _session_scope(session_id, open_id, chat_id)}
    resolved = _resolve_model(adapter, rest)
    if not resolved.get("ok"):
        return resolved | {"action": "model_override_set", "session_id": session_id}
    model = str(resolved["model"])
    _set_model_override(session_id, model, open_id, chat_id)
    return {"ok": True, "action": "model_override_set", "session": session, "session_id": session_id, "model_override": model, "match_type": resolved.get("match_type"), "scope": _session_scope(session_id, open_id, chat_id)}


def _run_action(session: dict[str, Any], action: str, open_id: str = "", chat_id: str = "") -> dict[str, Any]:
    state_status = _long_connection_status()
    runtime_config = state_status.get("runtime_config") if isinstance(state_status.get("runtime_config"), dict) else {}
    adapter = _adapter_for_session(session, runtime_config)
    session_id = str(session["session_id"])
    stripped = action.strip()
    lowered = stripped.lower()
    compact_control = re.sub(r"[\s,，;；.!！]+", "", lowered)
    if not stripped:
        return {"ok": True, "selected": session, "note": "default session selected"}
    if compact_control in {"okgo", "okcontinue"}:
        return _send_to_session(adapter, session_id, "I approve the proposed plan. Continue with the next execution step now.", open_id, chat_id)
    if lowered in {"ok", "approve", "同意", "同意继续", "同意建议"} or "同意" in stripped:
        return _send_to_session(adapter, session_id, "I approve the proposed plan. Continue with the next execution step.", open_id, chat_id)
    if lowered in {"go", "continue", "继续"} or stripped == "继续执行":
        return _send_to_session(adapter, session_id, "Continue with the next execution step.", open_id, chat_id)
    if lowered in {"pause", "暂停"}:
        return _send_to_session(adapter, session_id, "Pause after the current safe step. Do not make further changes until I confirm.", open_id, chat_id)
    if lowered in {"retry", "重试", "重试上一步"}:
        return _send_to_session(adapter, session_id, "Retry the previous failed step. If it fails again, explain the root cause and propose a safer alternative.", open_id, chat_id)
    if _is_hard_stop_intent(stripped):
        return adapter.cancel_run(session_id, open_id=open_id, chat_id=chat_id)
    if lowered in {"build", "切到 build", "切换 build"}:
        return adapter.switch_mode(session_id, "build")
    if lowered in {"plan", "切到 plan", "切换 plan"}:
        return adapter.switch_mode(session_id, "plan")
    if lowered in {"sum", "summary", "汇报", "汇报进展"}:
        return adapter.summary(session_id)
    if lowered in {"cur", "current", "当前", "当前会话"}:
        return _current_session_result(session, _get_default(open_id, chat_id), open_id, chat_id)
    if lowered.startswith("tail") or lowered in {"最近输出"}:
        tail_mode, tail_lines, error = _parse_tail_action(lowered)
        if error:
            return {"ok": False, "error": error, "suggest": ["tail", "tail 3", "tail full"]}
        result = adapter.tail(session_id, tail_lines)
        result["tail_mode"] = tail_mode
        result["tail_requested_lines"] = tail_lines
        result["session"] = session
        return result
    if lowered == "new" or lowered.startswith("new ") or stripped.startswith("新建"):
        task = _new_title_from_action(stripped) or ""
        runtime_adapter = _adapter_for_runtime(runtime_config)
        return _create_default_and_run(runtime_adapter, task, open_id, chat_id, template_session=session)
    if lowered == "rollover" or lowered.startswith("rollover ") or stripped.startswith("换舱") or stripped.startswith("迁移"):
        runtime_adapter = _adapter_for_runtime(runtime_config)
        result = runtime_adapter.rollover_session(session_id, title=_new_title_from_action(stripped.replace("rollover", "new", 1)))
        if result.get("ok") and result.get("new_session_id"):
            _set_default(str(result["new_session_id"]), open_id, chat_id)
            result["set_default_session"] = True
        return result
    if lowered in {"compact", "/compact"} or "压缩上下文" in stripped:
        return _adapter_for_runtime(runtime_config).compact_session(session_id)
    if lowered == "models" or lowered.startswith("models "):
        return _model_command(adapter, session, stripped, open_id, chat_id)
    if _is_next_step_request(stripped):
        result = _send_to_session(
            adapter,
            session_id,
            "请只给出当前任务的下一步工作建议。不要复述历史总结、已完成清单或完整执行报告。最多列出 3 项，按优先级排序；每项说明具体动作和完成判据。若存在阻塞或前置条件，只保留与下一步直接相关的内容。",
            open_id,
            chat_id,
        )
        result["next_steps_only"] = True
        result["requested_text"] = stripped
        return result
    if lowered.startswith("module "):
        if adapter.name in {"cli", "desktop"}:
            return {"ok": False, "error": "CLI headless cannot execute local TUI internal command /module", "suggest": ["如需指定模型，请使用 /dd 1 models <model>", "也可在本机 TUI 输入 /module <model>"]}
        return adapter.send_internal_command(session_id, _module_command(stripped))
    if lowered.startswith("/module "):
        if adapter.name in {"cli", "desktop"}:
            return {"ok": False, "error": "CLI headless cannot execute local TUI internal command /module", "suggest": ["如需指定模型，请使用 /dd 1 models <model>", "也可在本机 TUI 输入 /module <model>"]}
        return adapter.send_internal_command(session_id, stripped)
    model_query = _model_switch_query(stripped)
    if model_query:
        if adapter.name in {"cli", "desktop"}:
            return _model_command(adapter, session, f"models {model_query}", open_id, chat_id)
        return adapter.send_internal_command(session_id, f"/module {model_query}")
    return _send_to_session(adapter, session_id, stripped, open_id, chat_id)


def _is_next_step_request(text: str) -> bool:
    normalized = re.sub(r"[\s，,。.!！?？]+", "", text.lower())
    return normalized in {
        "给出下一步工作建议",
        "重复一下下一步工作建议",
        "重复一下下一步建议",
        "给出下一步建议",
        "下一步工作建议",
        "下一步建议",
    }


def _parse_tail_action(action: str) -> tuple[str, int, str | None]:
    if action in {"tail", "最近输出"}:
        return "final", 20, None
    match = re.fullmatch(r"tail\s+(\d+)", action)
    if match:
        lines = int(match.group(1))
        if 1 <= lines <= 10:
            return "recent", lines, None
        return "", 0, "tail 数量必须是 1-10"
    if action == "tail full":
        return "full", 10, None
    return "", 0, "tail 参数必须是 tail、tail 1-10 或 tail full"


def _route_stable_session(arg: str, open_id: str = "", chat_id: str = "") -> dict[str, Any]:
    parts = arg.split(maxsplit=2)
    if len(parts) < 2 or not parts[1].startswith("ses_"):
        return {"ok": False, "error": "invalid stable session command"}
    state_status = _long_connection_status()
    runtime_config = state_status.get("runtime_config") if isinstance(state_status.get("runtime_config"), dict) else {}
    session, _adapter = _session_by_id(parts[1], runtime_config)
    if not session:
        return {"ok": False, "error": "session unavailable", "suggest": ["/dd ls"]}
    action = parts[2] if len(parts) > 2 else ""
    if not action:
        _set_default(parts[1], open_id, chat_id)
        return {"ok": True, "selected_default_session": session, "target_session_id": parts[1], "exit_command": "/dd exit"}
    result = _run_action(session, action, open_id, chat_id)
    result.setdefault("target_session_id", parts[1])
    return result


def _file_allow_bases() -> list[Path]:
    return [
        *workspace_roots(),
        Path.home() / "Downloads",
        Path.home() / "Documents",
        Path.home() / "Desktop",
        Path(tempfile.gettempdir()) / "opencode",
        Path("/tmp"),
    ]


_FILE_MAX_SIZE = 20 * 1024 * 1024
_IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"}


def explicit_file_request_path(text: str) -> str | None:
    match = re.match(r"^\s*(?:请)?把\s+(.+?)\s*(?:发给我|发送给我|发我)\s*[。！!]?\s*$", text)
    if not match:
        return None
    target = match.group(1).strip().strip("`\"'")
    nested = re.match(r"^([A-Za-z]:\\.+?)\s+(?:下的|里的|中的)\s*([^\\/:*?\"<>|]+)$", target)
    if nested:
        return str(Path(nested.group(1).rstrip()).joinpath(nested.group(2).strip()))
    if re.match(r"^[A-Za-z]:\\.+\.[A-Za-z0-9]{1,12}$", target):
        return target
    return None


def _file_command(path_str: str) -> dict[str, Any]:
    if not path_str:
        return {"ok": False, "error": "请提供文件路径", "suggest": ["/dd file ~/Downloads/example.pdf", "/dd file ~/Maduoduo-workspace/report.xlsx"]}
    import os
    expanded = os.path.expanduser(path_str.strip())
    resolved = Path(expanded).resolve()
    if not resolved.exists():
        return {"ok": False, "error": f"文件不存在：{path_str}", "suggest": ["/dd file ~/Downloads/...", "/dd file ~/Maduoduo-workspace/..."]}
    if not resolved.is_file():
        return {"ok": False, "error": f"路径不是文件：{path_str}"}
    allow_bases = _file_allow_bases()
    allowed = any(is_under(str(resolved), base) for base in allow_bases if base.exists())
    if not allowed:
        allowed_dirs = [str(base) for base in allow_bases]
        return {
            "ok": False,
            "error": f"路径不在允许范围内：{path_str}",
            "detail": f"允许目录：\n" + "\n".join(allowed_dirs),
            "suggest": [f"请将文件复制到 ~/Maduoduo-workspace 后再发送"],
        }
    size = resolved.stat().st_size
    if size > _FILE_MAX_SIZE:
        return {"ok": False, "error": f"文件过大：{size/1024/1024:.1f} MB（上限 20 MB）"}
    return {
        "ok": True,
        "action": "send_file",
        "file_path": str(resolved),
        "file_name": resolved.name,
        "file_size": size,
        "file_size_mb": f"{size/1024/1024:.2f}",
        "delivery_kind": "image" if resolved.suffix.lower() in _IMAGE_EXTENSIONS else "file",
    }


def _route_dd(arg: str, open_id: str = "", chat_id: str = "", persist_session_list: bool = True) -> dict[str, Any]:
    state_status = _long_connection_status()
    runtime_config = state_status.get("runtime_config") if isinstance(state_status.get("runtime_config"), dict) else {}
    adapter = _adapter_for_runtime(runtime_config)
    if not arg or arg == "help":
        return help_text()
    if arg == "status":
        return status(open_id, chat_id)
    if arg == "ls":
        return list_sessions(open_id, chat_id, full=False, persist=persist_session_list)
    if arg in {"ls full", "ls --full"}:
        return list_sessions(open_id, chat_id, full=True, persist=persist_session_list)
    if arg in {"hot", "risk", "风险", "高风险"}:
        return risk_sessions(open_id, chat_id)
    if arg == "pending":
        return _pending_command(adapter, open_id, chat_id)
    if arg in {"cur", "current", "当前", "当前会话"}:
        return current(open_id, chat_id)
    if arg == "default":
        return default_status(open_id, chat_id)
    if arg in {"default clear", "default exit"}:
        _clear_default(open_id, chat_id)
        return {"ok": True, "cleared_default_session": True, "suggest": ["/dd ls", "/dd 1", "/dd new"]}
    if arg == "new" or arg == "新建":
        return _create_empty_default(adapter, open_id, chat_id)
    if arg.startswith("new ") or arg.startswith("新建"):
        task = _new_title_from_action(arg) or ""
        return _create_default_and_run(adapter, task, open_id, chat_id)
    if arg in {"exit", "clear"}:
        _clear_default(open_id, chat_id)
        return {"ok": True, "cleared_default_session": True, "suggest": ["/dd ls", "/dd 1"]}
    if arg == "file" or arg.startswith("file "):
        return _file_command(arg.split(maxsplit=1)[1].strip() if " " in arg else "")
    if arg.startswith("session "):
        return _route_stable_session(arg, open_id, chat_id)

    parts = arg.split(maxsplit=1)
    if parts[0].isdigit():
        session, error = _target_by_index(parts[0], open_id, chat_id)
        if error:
            return error
        assert session is not None
        if len(parts) == 1:
            _set_default(str(session["session_id"]), open_id, chat_id)
            return {"ok": True, "selected_default_session": session, "target_session_id": session["session_id"], "exit_command": "/dd exit"}
        action = parts[1].strip()
        lowered_action = action.lower()
        result = _run_action(session, parts[1], open_id, chat_id)
        result.setdefault("target_session_id", session["session_id"])
        return result

    session, error = _default_session(open_id, chat_id)
    if error:
        return error
    assert session is not None
    result = _run_action(session, arg, open_id, chat_id)
    result.setdefault("target_session_id", session["session_id"])
    return result


def route(text: str, open_id: str = "", chat_id: str = "", *, persist_session_list: bool = True) -> dict[str, Any]:
    text = text.strip()
    if not text:
        return help_text()
    if text.lower() in {"hi", "hello"}:
        return {
            "ok": True,
            "onboarding_hi": True,
            "open_id_seen": bool(open_id),
            "chat_id_seen": bool(chat_id),
            "suggest": ["/dd status", "/dd ls"],
        }
    if text.startswith("/dd"):
        return _route_dd(text[3:].strip(), open_id, chat_id, persist_session_list)
    if text.startswith("/"):
        return {
            "ok": False,
            "error": "non-/dd slash command is not forwarded to 码多多",
            "suggest": ["/dd ls", "/dd 1", "/dd 1 <自然语言任务>"],
        }
    requested_file = explicit_file_request_path(text)
    if requested_file:
        return _file_command(requested_file)
    target_match = re.match(r"^码多多\s*(\d+)\s*[，,\s]*(.*)$", text)
    if target_match:
        return _route_dd(f"{target_match.group(1)} {target_match.group(2)}".strip(), open_id, chat_id)
    if text in {"新建一个码多多", "新建码多多"} or text.startswith("新建一个码多多 ") or text.startswith("新建码多多 "):
        return _route_dd("新建" + text.replace("新建一个码多多", "", 1).replace("新建码多多", "", 1), open_id, chat_id)
    if text.lower() in {"cur", "current"} or text in {"当前", "当前会话"}:
        return current(open_id, chat_id)
    session, error = _default_session(open_id, chat_id)
    if error:
        return error
    assert session is not None
    return _run_action(session, text, open_id, chat_id)


def format_reply(result: dict[str, Any]) -> str:
    if result.get("ok") is False:
        lines = ["[码多多控制器]", "", str(result.get("error", "unknown error"))]
        if result.get("detail"):
            lines.extend(["", str(result.get("detail"))])
        candidates = result.get("candidates") or result.get("available_models") or []
        if candidates:
            lines.extend(["", "候选模型：", *[str(item) for item in candidates[:12]]])
        suggestions = result.get("suggest") or []
        if suggestions:
            lines.extend(["", "可用命令：", *[str(item) for item in suggestions]])
        return "\n".join(lines)
    if result.get("commands"):
        lines = [
            "[码多多控制器]",
            "",
            "常用命令：",
            *[str(item) for item in result.get("commands", [])],
            "",
            "中文示例：",
            *[str(item) for item in result.get("natural_language", [])],
        ]
        limitations = result.get("limitations") or []
        if limitations:
            lines.extend(["", "当前限制：", *[str(item) for item in limitations]])
        return "\n".join(lines)
    if result.get("onboarding_hi"):
        lines = [
            "[码多多控制器]",
            "",
            "已收到 hi。",
            "这条消息只用于飞书身份发现，不会转发给码多多会话。",
            "",
            "下一步可发送：",
        ]
        lines.extend([str(item) for item in result.get("suggest", [])])
        return "\n".join(lines)
    if result.get("controller") == "dd":
        long_connection = result.get("long_connection") if isinstance(result.get("long_connection"), dict) else {}
        success_context = long_connection.get("last_success_context") if isinstance(long_connection.get("last_success_context"), dict) else {}
        server_api = result.get("server_api") if isinstance(result.get("server_api"), dict) else {}
        scheduled_tasks = result.get("scheduled_tasks") if isinstance(result.get("scheduled_tasks"), dict) else {}
        server_task = scheduled_tasks.get("MaduoduoOpenCodeServer") if isinstance(scheduled_tasks.get("MaduoduoOpenCodeServer"), dict) else {}
        default_session = result.get("default_session") if isinstance(result.get("default_session"), dict) else {}
        services = result.get("services") if isinstance(result.get("services"), dict) else {}
        controller = services.get("controller") if isinstance(services.get("controller"), dict) else {}
        server = services.get("opencode_server") if isinstance(services.get("opencode_server"), dict) else {}
        return "\n".join([
            "[码多多状态]",
            "",
            f"Adapter：{result.get('adapter', 'unknown')}",
            f"CLI 无头发送：{'已开启' if result.get('cli_headless_send_enabled') else '未开启'}",
            f"任务超时：adapter={result.get('adapter_timeout_seconds') or 'unknown'} 秒 / event={result.get('event_timeout_seconds') or 'unknown'} 秒 / server={result.get('server_timeout_seconds') or 'unknown'} 秒",
            f"上下文窗口：{result.get('context_window_tokens', 'unknown')} tokens",
            f"Session 数量：{result.get('sessions_count', 'unknown')}",
            f"默认Session ID: {result.get('default_session_id') or '未选择'}",
            f"默认标题：{default_session.get('name') or 'unknown'}",
            f"默认上下文：{default_session.get('context_used_tokens', 'unknown')} / {default_session.get('context_limit_tokens', 'unknown')} ({default_session.get('context_usage_percent', 'unknown')}%)",
            f"默认覆盖模型：{result.get('default_model_override') or '未设置'}",
            f"可用模型数：{result.get('models_count', 'unknown')}",
            f"Server API：{'可用' if server_api.get('available') else '不可用'} {server_api.get('url') or ''}".rstrip(),
            f"Server API 版本：{server.get('version', 'unknown')}",
            f"Server API 计划任务：{'存在' if server_task.get('exists') else '未安装'} {server_task.get('state') or ''}".rstrip(),
            "",
            "核心服务：",
            f"Controller：{'在线' if controller.get('online') else '离线/未知'} / task={controller.get('task', {}).get('state', 'unknown') if isinstance(controller.get('task'), dict) else 'unknown'}",
            f"Server API：{'在线' if server.get('online') else '离线/未知'} / task={server.get('task', {}).get('state', 'unknown') if isinstance(server.get('task'), dict) else 'unknown'}",
            "",
            "日志：",
            f"Controller：{controller.get('log_path', 'unknown')} ({controller.get('log_age_seconds', 'unknown')} 秒前)",
            f"Server API：{server.get('log_path', 'unknown')} ({server.get('log_age_seconds', 'unknown')} 秒前)",
            "",
            f"长连接：{'在线' if long_connection.get('connected') else '未知/离线'}",
            f"处理中：{'是' if long_connection.get('processing') else '否'}",
            f"状态更新时间：{long_connection.get('age_seconds', 'unknown')} 秒前",
            f"状态文件：{long_connection.get('status_file', 'unknown')}",
            f"最近指令：{long_connection.get('last_text') or '无'}",
            f"最近耗时：{long_connection.get('last_elapsed_seconds', 'unknown')} 秒",
            f"最近错误：{long_connection.get('last_error') or '无'}",
            "",
            f"最近成功：{long_connection.get('last_success_text') or '无'}",
            f"成功 Session ID: {long_connection.get('last_success_session_id') or 'unknown'}",
            f"成功耗时：{long_connection.get('last_success_elapsed_seconds', 'unknown')} 秒",
            f"成功状态：{long_connection.get('last_success_status') or 'unknown'} / {long_connection.get('last_success_finish') or 'unknown'}",
            f"成功上下文：{success_context.get('used_tokens', 'unknown')} / {success_context.get('limit_tokens', 'unknown')} ({success_context.get('usage_percent', 'unknown')}%)",
        ])
    if isinstance(result.get("sessions"), list):
        lines = ["[码多多列表]", ""]
        default_id = result.get("default_session_id")
        full = bool(result.get("full"))
        lines.append("最近更新的顶层 Session")
        if not result.get("sessions"):
            lines.append("当前没有可显示的 Session。")
        for session in result.get("sessions", []):
            marker = "（当前默认）" if default_id and session.get("session_id") == default_id else ""
            lines.append(f"{session.get('display_index')}. {session.get('name')}{marker}")
            lines.append(f"   {session.get('mode', 'unknown')} / {session.get('status', 'unknown')} / {session.get('last_activity', 'unknown')}")
            workspace = session.get("workspace") or "unknown"
            if full and workspace != "unknown":
                lines.append(f"   workspace：{workspace}")
            if full and session.get("model"):
                lines.append(f"   model：{session.get('model')}")
            if full and session.get("model_override"):
                lines.append(f"   override：{session.get('model_override')}")
            context_state = str(session.get("context_state") or "unavailable")
            if context_state in {"available", "empty"} and session.get("context_usage_percent") is not None:
                risk = _risk_label(session.get("context_usage_percent"))
                lines.append(f"   context：{session.get('context_used_tokens', 'unknown')} / {session.get('context_limit_tokens', 'unknown')} ({session.get('context_usage_percent')}%) {risk}".rstrip())
            elif context_state == "calculating":
                lines.append("   context：计算中")
            elif full:
                lines.append("   context：暂不可用")
            if full and session.get("last_user_message"):
                lines.append(f"   最近用户：{_safe_preview_text(str(session.get('last_user_message')), 120)}")
            lines.append(f"   headless：可继续    Session ID: {session.get('session_id')}")
        sources = result.get("session_sources") if isinstance(result.get("session_sources"), dict) else {}
        source_labels = {"desktop": "码多多 Desktop", "server_api": "码多多 Server API", "cli": "CLI 回退"}
        active_source = str(sources.get("active_source") or "unknown")
        fallback = f"；已降级：{sources.get('fallback_reason')}" if sources.get("fallback_used") else ""
        generated_at = int(sources.get("generated_at") or time.time())
        generated_text = time.strftime("%H:%M:%S", time.localtime(generated_at))
        lines.extend(["", f"会话来源：{source_labels.get(active_source, active_source)}；显示 {sources.get('shown', 0)} / {sources.get('total', 0)}{fallback}；刷新 {generated_text}。"])
        lines.extend([
            "",
            "说明：桌面在线时优先使用桌面会话 API；不可用时依次降级到固定 Server API 和 CLI。recent 仅表示最近活跃，不代表窗口仍打开。",
            "",
            "选择默认Session：",
            "/dd 1",
        ])
        return "\n".join(lines)
    if result.get("risk_sessions"):
        lines = ["[码多多风险列表]", ""]
        default_id = result.get("default_session_id")
        for session in result.get("risk_sessions", []):
            marker = "（当前默认）" if default_id and session.get("session_id") == default_id else ""
            usage = session.get("context_usage_percent", "unknown")
            lines.append(f"{session.get('display_index')}. {session.get('name')}{marker}")
            lines.append(f"   context：{session.get('context_used_tokens', 'unknown')} / {session.get('context_limit_tokens', 'unknown')} ({usage}%) {_risk_label(usage)}".rstrip())
            lines.append(f"   建议：{_risk_suggestion(usage, session.get('display_index'))}")
        return "\n".join(lines)
    if result.get("default_session"):
        session = result["default_session"]
        return "\n".join([
            "[码多多默认会话]",
            "",
            f"Scope：{result.get('scope', 'unknown')}",
            f"Session ID: {session.get('session_id')}",
            f"标题：{session.get('name')}",
            f"Workspace：{session.get('workspace', 'unknown')}",
            f"上下文：{_context_text(session)}",
            "",
            "清除默认：/dd default clear",
        ])
    if result.get("current_session"):
        session = result["current_session"]
        label = "当前默认Session：" if result.get("is_default_session") else "目标Session："
        return "\n".join([
            "[码多多控制器]",
            "",
            label,
            f"{session.get('display_index')}. {session.get('name')}",
            f"Session ID: {session.get('session_id')}",
            f"Workspace：{session.get('workspace', 'unknown')}",
            f"最近活动：{session.get('last_activity', 'unknown')}",
            f"模式/状态：{session.get('mode', 'unknown')} / {session.get('status', 'unknown')}",
            f"模型：{session.get('model') or 'unknown'}",
            f"覆盖模型：{session.get('model_override') or '未设置'}",
            f"上下文：{_context_text(session)}",
            f"最近用户：{_safe_preview_text(str(session.get('last_user_message') or '无'), 200)}",
            f"最近回复：{_safe_preview_text(str(session.get('last_assistant_message') or '无'), 200)}",
            "控制方式：CLI headless 继续 session",
            "",
            "常用命令：",
            f"/dd {session.get('display_index')} ok",
            f"/dd {session.get('display_index')} sum",
            f"/dd {session.get('display_index')} tail",
            "/dd exit",
        ])
    if result.get("selected_default_session"):
        session = result["selected_default_session"]
        return "\n".join([
            "[码多多控制器]",
            "",
            "当前默认Session：",
            f"{session.get('display_index')}. {session.get('name')}",
            f"Session ID：{str(session.get('session_id') or 'unknown')[:16]}...",
            "",
            "后续普通文本将默认发送给该码多多。",
            "退出默认：/dd exit",
        ])
    if result.get("action") == "new_empty_session" and result.get("ok"):
        session = result.get("new_session") if isinstance(result.get("new_session"), dict) else {}
        strict_text = "严格空白" if result.get("is_strictly_empty") else "近似空白（CLI 最小初始化消息）"
        lines = [
            "[码多多新建完成]",
            "",
            f"新 Session ID: {result.get('new_session_id')}",
            f"标题：{result.get('title') or session.get('name') or '新码多多'}",
            f"方式：{result.get('method', 'unknown')}",
            f"上下文：{strict_text}",
        ]
        if session.get("workspace"):
            lines.append(f"Workspace：{session.get('workspace')}")
        if session.get("model"):
            lines.append(f"模型：{session.get('model')}")
        lines.extend([
            "",
            "已设为当前默认Session。" if result.get("set_default_session") else "注意：未自动设为默认Session。",
            "后续普通文本将发送给这个新 Session。" if result.get("set_default_session") else "如需设为默认，请使用 /dd ls 后选择。",
        ])
        note = result.get("note")
        if note:
            lines.extend(["", f"说明：{note}"])
        return "\n".join(lines)
    if result.get("action") == "rollover_session" and result.get("ok"):
        old_session = result.get("old_session") if isinstance(result.get("old_session"), dict) else {}
        new_session = result.get("new_session") if isinstance(result.get("new_session"), dict) else {}
        return "\n".join([
            "[码多多换舱完成]",
            "",
            f"旧 Session ID: {result.get('old_session_id')}",
            f"旧上下文：{old_session.get('context_used_tokens', 'unknown')} / {old_session.get('context_limit_tokens', 'unknown')} ({old_session.get('context_usage_percent', 'unknown')}%)",
            f"新 Session ID: {result.get('new_session_id')}",
            f"新标题：{result.get('title') or new_session.get('name') or 'unknown'}",
            f"新上下文：{new_session.get('context_used_tokens', 'unknown')} / {new_session.get('context_limit_tokens', 'unknown')} ({new_session.get('context_usage_percent', 'unknown')}%)",
            "",
            "已设为当前默认Session。" if result.get("set_default_session") else "注意：未自动设为默认Session。",
            "",
            "交接摘要：",
            _safe_preview_text(str(result.get("handoff_summary") or ""), 1600),
        ])
    if result.get("action") == "compact_session" and result.get("ok"):
        if result.get("no_op"):
            return "\n".join([
                "[码多多无需压缩]",
                "",
                f"Session ID: {result.get('session_id')}",
                "当前 Session 已为空，无需压缩。",
                str(result.get("note") or ""),
            ]).rstrip()
        before = result.get("before_context") if isinstance(result.get("before_context"), dict) else {}
        after = result.get("after_context") if isinstance(result.get("after_context"), dict) else {}
        return "\n".join([
            "[码多多压缩完成]",
            "",
            f"Session ID: {result.get('session_id')}",
            f"方式：{result.get('method', 'unknown')}",
            f"模型：{result.get('providerID', 'unknown')}/{result.get('modelID', 'unknown')}",
            "",
            f"压缩前：{before.get('used_tokens', 'unknown')} / {before.get('limit_tokens', 'unknown')} ({before.get('usage_percent', 'unknown')}%)",
            f"压缩后：{after.get('used_tokens', 'unknown')} / {after.get('limit_tokens', 'unknown')} ({after.get('usage_percent', 'unknown')}%)",
            f"节省：{_compact_savings(before, after)}",
            "",
            str(result.get("note") or ""),
        ]).rstrip()
    if result.get("action") == "model_override_status":
        session = result.get("session") if isinstance(result.get("session"), dict) else {}
        lines = [
            "[码多多模型设置]",
            "",
            f"Session ID: {result.get('session_id')}",
            f"标题：{session.get('name', 'unknown')}",
            f"当前覆盖模型：{result.get('model_override') or '未设置，使用 Session 默认模型'}",
            f"Scope：{result.get('scope', 'unknown')}",
            "",
            "设置模型：/dd 1 models gpt-5.5",
            "恢复默认：/dd 1 models default",
        ]
        models = result.get("available_models") or []
        if models:
            lines.extend(["", "可用模型示例：", *[str(item) for item in models[:12]]])
        return "\n".join(lines)
    if result.get("action") == "model_override_set" and result.get("ok"):
        return "\n".join([
            "[码多多模型设置]",
            "",
            f"Session ID: {result.get('session_id')}",
            f"覆盖模型：{result.get('model_override')}",
            f"匹配方式：{result.get('match_type', 'unknown')}",
            f"Scope：{result.get('scope', 'unknown')}",
            "",
            "后续 /dd 1 <任务> 将使用指定模型执行。",
            "恢复默认：/dd 1 models default",
        ])
    if result.get("action") == "model_override_cleared" and result.get("ok"):
        return "\n".join([
            "[码多多模型设置]",
            "",
            f"Session ID: {result.get('session_id')}",
            "已清除覆盖模型，后续使用 Session 默认模型。",
        ])
    if result.get("action") == "cancel_run":
        status = str(result.get("status") or "unknown")
        lines = ["[码多多控制器]", ""]
        if status == "cancelled":
            lines.extend([
                "已中断当前执行。",
                f"Session ID: {result.get('session_id')}",
                f"PID：{result.get('pid', 'unknown')}",
                f"方式：{result.get('method', 'unknown')}",
                "",
                "说明：已终止 dd-bridge 发起的任务进程树；不是向本机 TUI 注入 ESC 键。",
            ])
        elif status == "no_active_run":
            lines.extend([
                "当前没有可中断的执行任务。",
                f"Session ID: {result.get('session_id')}",
                "",
                "可继续发送新指令，或使用 /dd 1 tail 查看最近输出。",
            ])
        elif status == "stale_run_cleaned":
            lines.extend([
                "已清理过期的运行记录，当前没有仍在运行的任务。",
                f"Session ID: {result.get('session_id')}",
            ])
        else:
            lines.extend([
                f"中断失败：{result.get('error') or 'unknown error'}",
                f"Session ID: {result.get('session_id')}",
                "",
                "建议：/dd status 或在本机终端手动停止对应码多多进程。",
            ])
        return "\n".join(lines)
    if result.get("cleared_default_session"):
        return "\n".join(["[码多多控制器]", "", "已退出当前默认Session。", "", "重新选择：", "/dd ls", "/dd 1"])
    if result.get("run_report"):
        report = result.get("run_report") if isinstance(result.get("run_report"), dict) else {}
        context = report.get("context") if isinstance(report.get("context"), dict) else {}
        sections = report_sections(report.get("final_text"), _next_step_text(result, report))
        lines = [
            "[码多多无头执行]",
            "",
            f"状态：{report.get('status', 'unknown')}",
            f"Finish：{report.get('finish', 'unknown')}",
            f"耗时：{report.get('elapsed_seconds', 'unknown')} 秒",
        ]
        if report.get("model"):
            lines.append(f"实际模型：{report.get('model')}")
        if result.get("model_override"):
            lines.append(f"覆盖模型：{result.get('model_override')}")
        section_plan = (("下一步", "next", 1800), ("相关风险", "issues", 700)) if result.get("next_steps_only") else (("结论", "conclusion", 900), ("已完成/当前进展", "completed", 1000), ("问题/风险", "issues", 800), ("验证", "verification", 700), ("下一步", "next", 1000))
        for label, key, limit in section_plan:
            value = sections.get(key, "")
            if value:
                lines.extend(["", f"{label}：", _tail_preview(_safe_preview_text(value, 100000), limit)])
        lines.extend([
            "",
            "上下文：",
            f"已用：{context.get('used_tokens', 'unknown')} / {context.get('limit_tokens', 'unknown')}",
            f"占用：{context.get('usage_percent', 'unknown')}%",
            f"来源：{context.get('source', 'unknown')}",
        ])
        preview = report.get("execution_log_preview") or report.get("stdout_preview") or result.get("stdout")
        if preview:
            lines.extend(["", "执行日志摘要：", _safe_preview_text(str(preview), 1200)])
        error_preview = report.get("stderr_preview")
        if error_preview:
            lines.extend(["", "错误/阻塞信息：", _safe_preview_text(str(error_preview), 1200)])
        return "\n".join(lines)
    if result.get("recent_messages"):
        session = result.get("session") if isinstance(result.get("session"), dict) else {}
        lines = ["[码多多摘要]", "", f"目标：{session.get('display_index', '?')}. {session.get('name', result.get('session_id', 'unknown'))}"]
        for item in result.get("recent_messages", [])[-6:]:
            role = item.get("role", "unknown") if isinstance(item, dict) else "unknown"
            text = item.get("text", "") if isinstance(item, dict) else str(item)
            lines.extend(["", f"{role}：", _safe_preview_text(str(text), 800)])
        return "\n".join(lines)
    if result.get("messages"):
        messages = [item for item in result.get("messages", []) if isinstance(item, dict)]
        mode = result.get("tail_mode", "recent")
        if mode == "final":
            assistant_messages = [item for item in messages if item.get("role") == "assistant"]
            messages = [assistant_messages[-1] if assistant_messages else messages[-1]] if messages else []
        else:
            messages = messages[-int(result.get("tail_requested_lines") or 10):]
        session = result.get("session") if isinstance(result.get("session"), dict) else {}
        lines = ["[码多多任务结果]" if mode == "final" else "[码多多输出]", ""]
        if session:
            lines.append(f"Session：{session.get('name', result.get('session_id', 'unknown'))}")
            lines.append(f"当前状态：{session.get('status', 'unknown')}")
            lines.append("")
        if mode == "final":
            lines.append("最后一条 assistant 结果：")
        for item in messages:
            role = item.get("role", "unknown") if isinstance(item, dict) else "unknown"
            text = item.get("text", "") if isinstance(item, dict) else str(item)
            limit = 4000 if mode == "final" else 1000
            lines.extend([f"{role}：", _tail_preview(str(text), limit), ""])
        if mode == "final":
            lines.extend(["", "提示：默认 tail 只显示最后一条 assistant 结果；查看过程可用 tail 3，查看受限尾段可用 tail full。"])
        return "\n".join(lines).rstrip()
    if result.get("sent"):
        return "\n".join(["[码多多控制器]", "", "已发送：", str(result.get("sent"))])
    return "[码多多控制器]\n\n" + json.dumps(result, ensure_ascii=False, indent=2)


def _tail_preview(text: str, limit: int) -> str:
    safe_text = _safe_preview_text(text, 100000)
    if len(safe_text) <= limit:
        return safe_text
    head = max(1, (limit - 80) // 2)
    tail = max(1, limit - head - 80)
    return f"{safe_text[:head]}\n\n[中间内容省略，原文约 {len(safe_text)} 字符]\n\n{safe_text[-tail:]}"


def _next_step_text(result: dict[str, Any], report: dict[str, Any]) -> str:
    for source in (report, result):
        for key in ("next_step", "next_steps", "next_suggestion", "next_suggestions", "suggest", "suggestions"):
            value = source.get(key)
            if isinstance(value, list):
                items = [str(item).strip() for item in value if str(item).strip()]
                if items:
                    return "\n".join(items)
            if isinstance(value, str) and value.strip():
                return value.strip()
    return "无"


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser()
    parser.add_argument("text", nargs="*", help="message text, for example /dd ls")
    parser.add_argument("--open-id", default="", help="Feishu open_id scope for default session")
    parser.add_argument("--chat-id", default="", help="Feishu chat_id scope for default session")
    parser.add_argument("--reply", action="store_true", help="print Feishu-style text reply")
    args = parser.parse_args()
    result = route(" ".join(args.text) if args.text else "/dd help", args.open_id, args.chat_id)
    if args.reply:
        print(format_reply(result))
    else:
        print_json(result)


if __name__ == "__main__":
    main()
