#!/usr/bin/env python3
"""Health checks for the dedicated 码多多 long-connection controller."""

from __future__ import annotations

import json
import shutil
import time
from pathlib import Path
from typing import Any

from bridge_config import env, load_config, print_json, redact
from dd_feishu_state import detect_state
from opencode_control_adapter import OpenCodeCliAdapter
from dd_command_router import _adapter_for_runtime, _combined_sessions, _long_connection_status
from platform_runtime import process_by_pid, process_matches, service_status


def _state_root() -> Path:
    return Path(load_config()["bridge"]["state_dir"]).expanduser()


def _read_json(path: Path) -> dict[str, Any]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def _file_info(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {"path": str(path), "exists": False}
    try:
        stat = path.stat()
        return {
            "path": str(path),
            "exists": True,
            "size_bytes": stat.st_size,
            "modified_at": int(stat.st_mtime),
            "age_seconds": int(time.time() - stat.st_mtime),
        }
    except OSError as exc:
        return {"path": str(path), "exists": True, "error": str(exc)}


def _json_file_health(path: Path) -> dict[str, Any]:
    info = _file_info(path)
    if not info.get("exists"):
        return info | {"readable_json": False}
    try:
        json.loads(path.read_text(encoding="utf-8"))
        return info | {"readable_json": True}
    except Exception as exc:  # noqa: BLE001
        return info | {"readable_json": False, "error": str(exc)}


def _pid_file_health(path: Path) -> dict[str, Any]:
    info = _file_info(path)
    if not info.get("exists"):
        return info | {"running": False}
    try:
        pid = path.read_text(encoding="ascii").strip()
        running = bool(pid) and bool(process_by_pid(pid))
        return info | {"pid": pid, "running": running}
    except Exception as exc:  # noqa: BLE001
        return info | {"running": False, "error": str(exc)}


def probe() -> dict[str, Any]:
    config = load_config()
    dd_feishu_state = detect_state()
    state = _state_root()
    status_path = state / "long-connection" / "status.json"
    status_raw = _read_json(status_path)
    status = _long_connection_status()
    runtime_config = status_raw.get("runtime_config") if isinstance(status_raw.get("runtime_config"), dict) else {}

    cli = OpenCodeCliAdapter()
    adapter = _adapter_for_runtime(runtime_config)
    adapter_probe_source = "runtime_config" if runtime_config.get("adapter") else "environment"
    adapter_available = adapter.name not in {"mock", "unavailable"} and bool(adapter.available())
    if "cli_headless_send_enabled" in runtime_config:
        cli_send_enabled = bool(runtime_config.get("cli_headless_send_enabled"))
    else:
        cli_send_enabled = env("OPENCODE_CLI_ADAPTER_ALLOW_SEND", "false").strip().lower() in {"1", "true", "yes", "on"}
    sessions, discovery = _combined_sessions(runtime_config)
    latest_session = sessions[0] if sessions else None
    latest_updated_at_ms = int((latest_session or {}).get("updated_at_ms") or 0)
    context_window = runtime_config.get("context_window_tokens") or env("OPENCODE_CONTEXT_LIMIT_TOKENS") or env("OPENCODE_CONTEXT_WINDOW") or "1000000"
    server_health = adapter.server_health() if hasattr(adapter, "server_health") else {"available": False}
    models = adapter.list_models() if hasattr(adapter, "list_models") else []
    dd_state = state / "dd-controller"
    long_state = state / "long-connection"
    server_state = state / "opencode-server"
    return redact({
        "ok": bool(status.get("connected")) and adapter_available and bool(server_health.get("available")),
        "service": "maduoduo-dd-controller",
        "transport": "feishu_long_connection",
        "status_file": str(status_path),
        "connected": status.get("connected"),
        "reported_connected": status.get("reported_connected"),
        "processing": status.get("processing"),
        "status_age_seconds": status.get("age_seconds"),
        "heartbeat_at": status.get("heartbeat_at"),
        "heartbeat_age_seconds": status.get("heartbeat_age_seconds"),
        "heartbeat_fresh": status.get("heartbeat_fresh"),
        "controller_process_identity_ok": status.get("process_identity_ok"),
        "controller_pid": status.get("controller_pid"),
        "runtime_config": runtime_config,
        "last_message": {
            "text": status_raw.get("last_text"),
            "elapsed_seconds": status_raw.get("last_elapsed_seconds"),
            "delivery_ok": bool(status_raw.get("last_delivery", {}).get("ok")) if isinstance(status_raw.get("last_delivery"), dict) else None,
            "error": status_raw.get("last_error"),
            "target_session_id": status_raw.get("last_command_session_id"),
            "ack_sent": status_raw.get("current_ack_sent"),
            "progress_count": status_raw.get("current_progress_count"),
        },
        "last_success": {
            "text": status_raw.get("last_success_text"),
            "elapsed_seconds": status_raw.get("last_success_elapsed_seconds"),
            "session_id": status_raw.get("last_success_session_id"),
            "status": status_raw.get("last_success_status"),
            "finish": status_raw.get("last_success_finish"),
            "context": status_raw.get("last_success_context"),
        },
        "feishu_config": {
            "state": dd_feishu_state.get("state"),
            "app_id_set": bool(config["feishu"].get("app_id")),
            "app_secret_set": bool(config["feishu"].get("app_secret")),
            "allowed_open_ids_count": len(config["feishu"].get("allowed_open_ids", [])),
            "allowed_chat_ids_count": len(config["feishu"].get("allowed_chat_ids", [])),
            "complete": bool(config["feishu"].get("app_id")) and bool(config["feishu"].get("app_secret")) and bool(config["feishu"].get("allowed_open_ids")) and bool(config["feishu"].get("allowed_chat_ids")),
        },
        "opencode": {
            "command": cli.executable,
            "command_path": shutil.which(cli.executable),
            "cli_available": cli.available(),
            "adapter": adapter.name,
            "adapter_available": adapter_available,
            "adapter_probe_source": adapter_probe_source,
            "cli_send_enabled": cli_send_enabled,
            "context_window_tokens": int(context_window) if str(context_window).isdigit() else context_window,
            "sessions_count": discovery.get("total"),
            "first_session": sessions[0] if sessions else None,
            "session_discovery": {
                "active_source": discovery.get("active_source"),
                "fallback_used": discovery.get("fallback_used"),
                "fallback_reason": discovery.get("fallback_reason"),
                "discovery_mode": discovery.get("discovery_mode"),
                "directories": discovery.get("directories"),
                "directory_count": discovery.get("directory_count"),
                "source_counts": discovery.get("source_counts"),
                "duplicate_count": discovery.get("duplicate_count"),
                "total": discovery.get("total"),
                "shown": discovery.get("shown"),
                "latest_session_id": (latest_session or {}).get("session_id"),
                "latest_updated_at_ms": latest_updated_at_ms or None,
                "latest_age_seconds": max(0, int(time.time() - latest_updated_at_ms / 1000)) if latest_updated_at_ms else None,
                "status": "degraded" if discovery.get("fallback_used") else "ok",
                "note": "Desktop API unavailable; using fallback session discovery." if discovery.get("fallback_used") else None,
            },
            "server_api": server_health,
            "models_count": len(models),
            "models_sample": models[:12],
        },
        "processes": {
            "dd_controller": process_matches("feishu_long_connection_client.py", exclude=("dd_controller_supervisor.py",)),
            "dd_controller_supervisor": process_matches("dd_controller_supervisor.py"),
            "opencode_server": process_matches("opencode", "serve", "4096", exclude=("opencode_server_supervisor.py", "powershell")),
            "opencode_server_supervisor": process_matches("opencode_server_supervisor.py"),
        },
        "files": {
            "default_sessions": _json_file_health(dd_state / "default_sessions.json"),
            "session_models": _json_file_health(dd_state / "session_models.json"),
            "session_list_snapshots": _json_file_health(dd_state / "session_list_snapshots.json"),
            "dd_controller_pid": _pid_file_health(long_state / "dd-controller.pid"),
            "opencode_server_pid": _pid_file_health(server_state / "opencode-server.pid"),
            "dd_controller_log": _file_info(long_state / "dd-controller.log"),
            "dd_controller_supervisor_log": _file_info(long_state / "dd-controller-supervisor.log"),
            "opencode_server_log": _file_info(server_state / "opencode-server.log"),
            "opencode_server_err_log": _file_info(server_state / "opencode-server.err.log"),
            "opencode_server_supervisor_log": _file_info(server_state / "opencode-server-supervisor.log"),
        },
        "scheduled_tasks": {
            "MaduoduoDDController": service_status("MaduoduoDDController"),
            "MaduoduoOpenCodeServer": service_status("MaduoduoOpenCodeServer"),
        },
    })


def main() -> None:
    print_json(probe())


if __name__ == "__main__":
    main()
