#!/usr/bin/env python3
"""Restart DD controller and report confirmed result to Feishu."""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

from feishu_client import reply_text, send_text


def monitor_log_path() -> Path:
    return Path.home() / "AppData" / "Local" / "Temp" / "dd-bridge" / "long-connection" / "dd-controller-restart-monitor.log"


def log_line(message: str) -> None:
    path = monitor_log_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as handle:
        handle.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {message}\n")


def status_json(script_dir: Path) -> dict[str, Any]:
    pid = read_pid()
    status_path = state_dir() / "status.json"
    try:
        data = json.loads(status_path.read_text(encoding="utf-8")) if status_path.exists() else {}
    except (OSError, json.JSONDecodeError):
        data = {}
    status_age = None
    updated_at = data.get("updated_at") if isinstance(data, dict) else None
    if isinstance(updated_at, int):
        status_age = int(time.time() - updated_at)
    return {
        "Pid": pid or None,
        "Running": bool(pid),
        "HealthOk": bool(data.get("connected")) if isinstance(data, dict) else False,
        "Connected": bool(data.get("connected")) if isinstance(data, dict) else False,
        "Processing": bool(data.get("processing")) if isinstance(data, dict) else False,
        "StatusAgeSeconds": status_age,
    }


def state_dir() -> Path:
    return Path(os.environ.get("TEMP", str(Path.home() / "AppData" / "Local" / "Temp"))) / "dd-bridge" / "long-connection"


def pid_path() -> Path:
    return state_dir() / "dd-controller.pid"


def read_pid() -> str:
    try:
        return pid_path().read_text(encoding="ascii").strip()
    except OSError:
        return ""


def stop_pid(pid: str) -> bool:
    if not pid:
        return True
    completed = subprocess.run(["taskkill.exe", "/PID", str(pid), "/F", "/T"], capture_output=True, text=True, timeout=15)
    return completed.returncode == 0


def start_controller(python_exe: str, adapter: str, allow_send: bool, context_window: str) -> int:
    root = state_dir()
    root.mkdir(parents=True, exist_ok=True)
    script = Path(__file__).with_name("feishu_long_connection_client.py")
    env = os.environ.copy()
    env["OPENCODE_CONTROL_ADAPTER"] = adapter
    env["OPENCODE_CONTEXT_WINDOW"] = str(context_window)
    env["OPENCODE_CLI_ADAPTER_ALLOW_SEND"] = "true" if allow_send else "false"
    out = (root / "dd-controller.log").open("a", encoding="utf-8")
    err = (root / "dd-controller.err.log").open("a", encoding="utf-8")
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    process = subprocess.Popen([python_exe, "-B", str(script)], stdout=out, stderr=err, stdin=subprocess.DEVNULL, env=env, creationflags=flags)
    pid_path().write_text(str(process.pid), encoding="ascii")
    out.close()
    err.close()
    return process.pid


def deliver(message_id: str, chat_id: str, text: str) -> dict[str, Any]:
    if message_id:
        result = reply_text(message_id, text)
        if result.get("ok"):
            return result
    if chat_id:
        return send_text("chat_id", chat_id, text)
    return {"ok": False, "error": "missing message_id and chat_id"}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--message-id", default="")
    parser.add_argument("--chat-id", default="")
    parser.add_argument("--python", default=sys.executable)
    parser.add_argument("--adapter", default="cli")
    parser.add_argument("--allow-send", action="store_true")
    parser.add_argument("--context-window", default="1000000")
    parser.add_argument("--timeout", type=int, default=12)
    args = parser.parse_args()

    script_dir = Path(__file__).resolve().parent

    log_line("restart monitor started")
    before = status_json(script_dir)
    old_pid = before.get("Pid") or read_pid()
    log_line(f"before pid={old_pid} running={before.get('Running')} health={before.get('HealthOk')} connected={before.get('Connected')}")
    stopped = stop_pid(str(old_pid or ""))
    log_line(f"old stop attempted stopped={stopped}")
    new_pid = start_controller(args.python, args.adapter, args.allow_send, str(args.context_window))
    log_line(f"new controller launched pid={new_pid}; not waiting for ready")
    text = "\n".join([
        "[码多多控制器]",
        "",
        "重启已发起，新控制器已启动。",
        "我不再等待 ready 确认，避免飞书端卡住。",
        f"StopOld：{stopped}",
        f"旧PID：{old_pid or 'unknown'}",
        f"新PID：{new_pid}",
        "请发送 /dd status 查看当前状态。",
    ])
    deliver(args.message_id, args.chat_id, text)
    log_line("fire-and-return delivered")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
