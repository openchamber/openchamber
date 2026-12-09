#!/usr/bin/env python3
"""No-side-effect smoke checks for the 码多多 control bot runtime."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path
from typing import Any

from bridge_config import load_config, print_json
from dd_command_router import route
from opencode_control_adapter import OpenCodeCliAdapter
from platform_runtime import run_status_script, status_script_names


SCRIPT_DIR = Path(__file__).resolve().parent


def _run(command: list[str], timeout: int = 30) -> dict[str, Any]:
    try:
        completed = subprocess.run(command, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)
        return {
            "ok": completed.returncode == 0,
            "exit_code": completed.returncode,
            "stdout_preview": completed.stdout.strip()[:2000],
            "stderr_preview": completed.stderr.strip()[:2000],
        }
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": str(exc)}


def _status_script(name: str) -> dict[str, Any]:
    return run_status_script(SCRIPT_DIR, name, timeout=30)


def _json_readable(path: Path, allow_missing: bool = False) -> dict[str, Any]:
    if not path.exists():
        return {"ok": bool(allow_missing), "path": str(path), "exists": False, "optional": bool(allow_missing)}
    try:
        json.loads(path.read_text(encoding="utf-8"))
        return {"ok": True, "path": str(path), "exists": True, "size_bytes": path.stat().st_size}
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "path": str(path), "exists": True, "error": str(exc)}


def probe() -> dict[str, Any]:
    config = load_config()
    state = Path(config["bridge"]["state_dir"])
    dd_state = state / "dd-controller"
    adapter = OpenCodeCliAdapter()

    route_status = route("/dd status")
    route_sessions = route("/dd ls", persist_session_list=False)
    server_api = route_status.get("server_api") if isinstance(route_status.get("server_api"), dict) else {}
    dd_status_script, server_status_script = status_script_names()
    status_scripts = {
        "dd_controller": _status_script(dd_status_script),
        "opencode_server": _status_script(server_status_script),
    }
    onboarding_script = SCRIPT_DIR / "dd_onboarding.py"
    onboarding_validate = _run([sys.executable, "-B", str(onboarding_script), "env", "validate"], timeout=30) if onboarding_script.exists() else {"ok": False, "error": "missing dd_onboarding.py"}
    models = adapter.list_models() if adapter.available() else []
    listed_sessions = route_sessions.get("sessions") if isinstance(route_sessions.get("sessions"), list) else []
    source_counts = route_sessions.get("session_sources") if isinstance(route_sessions.get("session_sources"), dict) else {}

    checks = {
        "route_status_ok": bool(route_status.get("ok")),
        "route_sessions_ok": bool(route_sessions.get("ok")) and bool(listed_sessions),
        "preferred_session_source_selected": source_counts.get("active_source") in {"combined", "desktop", "server_api", "cli"},
        "multi_workspace_discovery": source_counts.get("discovery_mode") == "multi_workspace_multi_source",
        "session_limit_valid": len(listed_sessions) <= 10 and int(route_sessions.get("sessions_total") or 0) >= len(listed_sessions),
        "session_ids_unique": len({str(item.get("session_id") or "") for item in listed_sessions}) == len(listed_sessions),
        "sessions_sorted_by_update": all(int(listed_sessions[index].get("updated_at_ms") or 0) >= int(listed_sessions[index + 1].get("updated_at_ms") or 0) for index in range(len(listed_sessions) - 1)),
        "context_states_valid": all(str(item.get("context_state") or "unavailable") in {"available", "empty", "calculating", "unavailable"} for item in listed_sessions),
        "controller_online": bool((route_status.get("services") or {}).get("controller", {}).get("online")) if isinstance(route_status.get("services"), dict) else False,
        "server_api_available": bool(server_api.get("available")),
        "opencode_cli_available": adapter.available(),
        "models_available": bool(models),
        "status_scripts_ok": all(item.get("ok") for item in status_scripts.values()),
        "default_sessions_json": _json_readable(dd_state / "default_sessions.json", allow_missing=True),
        "session_models_json": _json_readable(dd_state / "session_models.json", allow_missing=True),
        "session_list_snapshots_json": _json_readable(dd_state / "session_list_snapshots.json", allow_missing=True),
        "active_runs_json": _json_readable(state / "opencode-control" / "active_runs.json", allow_missing=True),
        "adapter_cancel_run_available": callable(getattr(adapter, "cancel_run", None)),
        "onboarding_script_exists": onboarding_script.exists(),
        "onboarding_env_validate_runs": bool(onboarding_validate.get("ok")),
    }
    ok = (
        checks["route_status_ok"]
        and checks["route_sessions_ok"]
        and checks["preferred_session_source_selected"]
        and checks["multi_workspace_discovery"]
        and checks["session_limit_valid"]
        and checks["session_ids_unique"]
        and checks["sessions_sorted_by_update"]
        and checks["context_states_valid"]
        and checks["controller_online"]
        and checks["server_api_available"]
        and checks["opencode_cli_available"]
        and checks["models_available"]
        and checks["status_scripts_ok"]
        and checks["default_sessions_json"].get("ok")
        and checks["session_models_json"].get("ok")
        and checks["session_list_snapshots_json"].get("ok")
        and checks["active_runs_json"].get("ok")
        and checks["adapter_cancel_run_available"]
        and checks["onboarding_script_exists"]
        and checks["onboarding_env_validate_runs"]
    )
    return {
        "ok": bool(ok),
        "service": "maduoduo-acceptance-smoke",
        "note": "No 码多多 task execution is triggered by this smoke test.",
        "checks": checks,
        "route_status_summary": {
            "adapter": route_status.get("adapter"),
            "sessions_count": route_status.get("sessions_count"),
            "default_session_id": route_status.get("default_session_id"),
            "server_api": server_api,
            "services": route_status.get("services"),
            "session_discovery": source_counts,
            "latest_session": listed_sessions[0] if listed_sessions else None,
        },
        "models_count": len(models),
        "models_sample": models[:12],
        "status_scripts": status_scripts,
        "onboarding_validate": onboarding_validate,
    }


def main() -> None:
    result = probe()
    print_json(result)
    if not result.get("ok"):
        sys.exit(1)


if __name__ == "__main__":
    main()
