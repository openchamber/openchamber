#!/usr/bin/env python3
"""dd Feishu onboarding and configuration CLI."""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

from bridge_config import load_config, print_json, redact
from dd_feishu_env import clear_feishu, configure_bot, init_config, platform_config_commands, set_values, snapshot, validate, wait_hi_and_fill
from dd_feishu_state import detect_state, menu
from feishu_client import tenant_access_token
from identity_discovery import discover
from onboarding_plan import build_plan
from onboarding_profile import profile_names
from onboarding_report import markdown_report
from dd_command_router import _adapter_for_runtime, _long_connection_status
from opencode_control_adapter import OpenCodeCliAdapter
from platform_runtime import process_matches, service_status


SCRIPT_DIR = Path(__file__).resolve().parent


def _run(command: list[str], timeout: int = 60) -> dict[str, Any]:
    try:
        completed = subprocess.run(command, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)
        return {
            "ok": completed.returncode == 0,
            "exit_code": completed.returncode,
            "stdout_preview": completed.stdout.strip()[:4000],
            "stderr_preview": completed.stderr.strip()[:4000],
        }
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": str(exc)}


def check_feishu() -> dict[str, Any]:
    validation = validate()
    token = tenant_access_token() if "FEISHU_APP_ID" not in validation["missing"] and "FEISHU_APP_SECRET" not in validation["missing"] else {"ok": False, "error": "missing app credentials"}
    return redact({"ok": bool(validation.get("ok")) and bool(token.get("ok")), "validation": validation, "tenant_access_token": token})


def check_services() -> dict[str, Any]:
    cli = OpenCodeCliAdapter()
    config = load_config()
    status_path = Path(config["bridge"]["state_dir"]).expanduser() / "long-connection" / "status.json"
    long_connection = _long_connection_status()
    runtime_config = long_connection.get("runtime_config") if isinstance(long_connection.get("runtime_config"), dict) else {}
    adapter = _adapter_for_runtime(runtime_config)
    adapter_available = adapter.name not in {"mock", "unavailable"} and bool(adapter.available())
    server_health = adapter.server_health() if adapter_available else {"available": False, "error": f"active adapter unhealthy: {adapter.name}"}
    supervisor_processes = process_matches("dd_controller_supervisor.py")
    controller_processes = process_matches("feishu_long_connection_client.py", exclude=("dd_controller_supervisor.py",))
    return {
        "ok": bool(long_connection.get("connected")) and bool(server_health.get("available")),
        "dd_controller": service_status("MaduoduoDDController"),
        "opencode_server_task": service_status("MaduoduoOpenCodeServer"),
        "controller_runtime": {
            "status_path": str(status_path),
            "config_path": runtime_config.get("config_path"),
            "supervisor_process_count": len(supervisor_processes),
            "controller_process_count": len(controller_processes),
            "controller_pid": long_connection.get("controller_pid"),
            "process_identity_ok": long_connection.get("process_identity_ok"),
            "reported_connected": long_connection.get("reported_connected"),
            "connected": long_connection.get("connected"),
            "heartbeat_at": long_connection.get("heartbeat_at"),
            "heartbeat_age_seconds": long_connection.get("heartbeat_age_seconds"),
            "heartbeat_fresh": long_connection.get("heartbeat_fresh"),
            "supervisor_has_config_arg": any("--config" in str(item.get("CommandLine", "")) for item in supervisor_processes),
        },
        "active_adapter": adapter.name,
        "active_adapter_available": adapter_available,
        "opencode_cli_available": cli.available(),
        "opencode_server_api": server_health,
    }


def acceptance() -> dict[str, Any]:
    return _run([sys.executable, "-B", str(SCRIPT_DIR / "acceptance-smoke.py")], timeout=90)


def parse_set_values(items: list[str]) -> dict[str, str]:
    values: dict[str, str] = {}
    for item in items:
        if "=" not in item:
            raise ValueError(f"expected NAME=VALUE: {item}")
        name, value = item.split("=", 1)
        values[name.strip()] = value.strip()
    return values


def parse_json_values(json_text: str | None = None, json_file: str | None = None) -> dict[str, str]:
    if not json_text and not json_file:
        return {}
    if json_file:
        data = json.loads(Path(json_file).read_text(encoding="utf-8"))
    else:
        data = json.loads(json_text or "{}")
    if not isinstance(data, dict):
        raise ValueError("JSON values must be an object")
    values: dict[str, str] = {}
    for key, value in data.items():
        if isinstance(value, (str, int, float, bool)):
            values[str(key)] = str(value)
    return values


def default_report_path(profile: str) -> Path:
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    return Path("reports") / "onboarding" / f"dd-onboarding-{profile}-{stamp}.md"


def main() -> int:
    parser = argparse.ArgumentParser(description="dd Feishu onboarding")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("menu")
    sub.add_parser("status")

    plan_parser = sub.add_parser("plan")
    plan_parser.add_argument("--profile", required=True, choices=profile_names())

    env_parser = sub.add_parser("env")
    env_sub = env_parser.add_subparsers(dest="env_command", required=True)
    env_sub.add_parser("show")
    env_sub.add_parser("validate")
    commands_parser = env_sub.add_parser("commands")
    commands_parser.add_argument("--app-id", required=True)
    configure_parser = env_sub.add_parser("configure-bot")
    configure_parser.add_argument("--app-id", required=True)
    configure_parser.add_argument("--app-secret", required=True)
    configure_parser.add_argument("--write", action="store_true")
    wait_hi_parser = env_sub.add_parser("wait-hi")
    wait_hi_parser.add_argument("--timeout", type=int, default=300)
    wait_hi_parser.add_argument("--write", action="store_true")
    init_parser = env_sub.add_parser("init-config")
    init_parser.add_argument("--write", action="store_true")
    init_parser.add_argument("--force", action="store_true")
    set_parser = env_sub.add_parser("set")
    set_parser.add_argument("--profile", choices=profile_names())
    set_parser.add_argument("--value", action="append", default=[], help="set NAME=VALUE; repeatable")
    set_parser.add_argument("--json", help="JSON object with FEISHU_* values")
    set_parser.add_argument("--json-file", help="path to JSON object with FEISHU_* values")
    set_parser.add_argument("--write", action="store_true")
    set_parser.add_argument("--force", action="store_true")
    set_parser.add_argument("--confirm-replace-feishu-bot", action="store_true")
    clear_parser = env_sub.add_parser("clear-feishu")
    clear_parser.add_argument("--write", action="store_true")
    clear_parser.add_argument("--confirm-clear-feishu", action="store_true")
    bootstrap_parser = env_sub.add_parser("bootstrap")
    bootstrap_parser.add_argument("--json-file", required=True, help="path to JSON object with FEISHU_* values")
    bootstrap_parser.add_argument("--write", action="store_true")
    bootstrap_parser.add_argument("--force", action="store_true")
    bootstrap_parser.add_argument("--confirm-replace-feishu-bot", action="store_true")

    discover_parser = sub.add_parser("discover-identity")
    discover_parser.add_argument("--path")
    discover_parser.add_argument("--source", choices=["events", "status"], default="events")
    sub.add_parser("check-feishu")
    sub.add_parser("check-services")
    sub.add_parser("acceptance")
    report_parser = sub.add_parser("report")
    report_parser.add_argument("--profile", required=True, choices=profile_names())
    report_parser.add_argument("--output")
    report_parser.add_argument("--output-dir")

    args = parser.parse_args()
    if args.command == "menu":
        print_json(menu())
    elif args.command == "status":
        print_json(detect_state())
    elif args.command == "plan":
        print_json(redact(build_plan(args.profile)))
    elif args.command == "env" and args.env_command == "show":
        print_json(snapshot())
    elif args.command == "env" and args.env_command == "validate":
        print_json(validate())
    elif args.command == "env" and args.env_command == "commands":
        print_json(platform_config_commands(args.app_id, "<APP_SECRET>"))
    elif args.command == "env" and args.env_command == "configure-bot":
        print_json(configure_bot(args.app_id, args.app_secret, write=args.write))
    elif args.command == "env" and args.env_command == "wait-hi":
        print_json(wait_hi_and_fill(timeout_seconds=args.timeout, write=args.write))
    elif args.command == "env" and args.env_command == "init-config":
        print_json(init_config(write=args.write, force=args.force))
    elif args.command == "env" and args.env_command == "set":
        try:
            values = parse_set_values(args.value)
            values.update(parse_json_values(args.json, args.json_file))
        except Exception as exc:  # noqa: BLE001 - CLI should return actionable JSON.
            print_json({"ok": False, "error": str(exc), "hint": "Use --value NAME=VALUE or --json-file path. Inline --json must be valid JSON after shell quoting."})
            return 2
        print_json(redact(set_values(values, write=args.write, force=args.force, confirm_replace=args.confirm_replace_feishu_bot)))
    elif args.command == "env" and args.env_command == "clear-feishu":
        print_json(clear_feishu(write=args.write, confirm=args.confirm_clear_feishu))
    elif args.command == "env" and args.env_command == "bootstrap":
        try:
            values = parse_json_values(json_file=args.json_file)
        except Exception as exc:  # noqa: BLE001
            print_json({"ok": False, "error": str(exc), "hint": "Use --json-file with a JSON object containing FEISHU_* values."})
            return 2
        init_result = init_config(write=args.write, force=args.force)
        if not init_result.get("ok") and "config exists" not in str(init_result.get("error", "")):
            print_json(init_result)
            return 1
        set_result = set_values(values, write=args.write, force=args.force, confirm_replace=args.confirm_replace_feishu_bot)
        print_json(redact({"ok": bool(set_result.get("ok")), "write": bool(args.write), "init_config": init_result, "set_values": set_result}))
    elif args.command == "discover-identity":
        print_json(discover(args.path, args.source))
    elif args.command == "check-feishu":
        print_json(check_feishu())
    elif args.command == "check-services":
        print_json(check_services())
    elif args.command == "acceptance":
        print_json(acceptance())
    elif args.command == "report":
        content = markdown_report(build_plan(args.profile), check_services())
        output_path = Path(args.output) if args.output else None
        if args.output_dir and output_path is None:
            output_path = Path(args.output_dir) / default_report_path(args.profile).name
        elif output_path is None and args.output_dir is None:
            output_path = None
        if output_path:
            output_path.parent.mkdir(parents=True, exist_ok=True)
            output_path.write_text(content, encoding="utf-8")
            print_json({"ok": True, "output": str(output_path)})
        else:
            print(content, end="")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
