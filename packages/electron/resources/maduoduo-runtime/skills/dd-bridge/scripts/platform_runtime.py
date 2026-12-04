#!/usr/bin/env python3
"""Platform helpers for dd-bridge runtime checks."""

from __future__ import annotations

import json
import os
import platform
import subprocess
import tempfile
from pathlib import Path
from typing import Any


def system_name() -> str:
    return platform.system()


def is_windows() -> bool:
    return system_name() == "Windows"


def is_macos() -> bool:
    return system_name() == "Darwin"


def is_linux() -> bool:
    return system_name() == "Linux"


def default_state_dir() -> Path:
    configured = os.environ.get("DD_BRIDGE_STATE_DIR")
    if configured:
        return Path(configured).expanduser()
    if is_macos():
        return Path.home() / "Library" / "Application Support" / "dd-bridge"
    if is_linux():
        if os.geteuid() == 0:
            return Path("/var/lib/dd-bridge")
        return Path.home() / ".local" / "state" / "dd-bridge"
    return Path(tempfile.gettempdir()) / "dd-bridge"


def status_script_names() -> tuple[str, str]:
    if is_macos():
        return ("macos/status-dd-controller.sh", "macos/status-opencode-server.sh")
    if is_linux():
        return ("linux/status-dd-controller.sh", "linux/status-opencode-server.sh")
    return ("windows/status-dd-controller.ps1", "windows/status-opencode-server.ps1")


def run_status_script(script_dir: Path, relative_name: str, timeout: int = 30) -> dict[str, Any]:
    path = script_dir / relative_name
    if not path.exists():
        return {"ok": False, "error": f"missing script: {path}", "path": str(path)}
    if path.suffix.lower() == ".ps1":
        command = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(path)]
    else:
        command = ["/bin/sh", str(path)]
    try:
        completed = subprocess.run(command, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)
        return {
            "ok": completed.returncode == 0,
            "exit_code": completed.returncode,
            "stdout_preview": completed.stdout.strip()[:2000],
            "stderr_preview": completed.stderr.strip()[:2000],
            "path": str(path),
        }
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": str(exc), "path": str(path)}


def process_by_pid(pid: str) -> dict[str, Any] | None:
    if not pid:
        return None
    try:
        int_pid = int(pid)
    except ValueError:
        return None
    if is_windows():
        try:
            completed = subprocess.run(
                ["powershell", "-NoProfile", "-Command", f"Get-CimInstance Win32_Process -Filter \"ProcessId={int_pid}\" | Select-Object ProcessId,Name,CommandLine | ConvertTo-Json -Compress"],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=10,
            )
            data = json.loads(completed.stdout or "null")
            return data if isinstance(data, dict) else None
        except Exception:
            return None
    try:
        completed = subprocess.run(["ps", "-p", str(int_pid), "-o", "pid=,comm=,args="], capture_output=True, text=True, timeout=10)
        if completed.returncode != 0 or not completed.stdout.strip():
            return None
        line = completed.stdout.strip().splitlines()[0].strip()
        return {"ProcessId": int_pid, "CommandLine": line, "Name": line.split()[1] if len(line.split()) > 1 else ""}
    except Exception:
        return None


def process_matches(*needles: str, exclude: tuple[str, ...] = ()) -> list[dict[str, Any]]:
    if is_windows():
        try:
            completed = subprocess.run(
                ["powershell", "-NoProfile", "-Command", "Get-CimInstance Win32_Process | Select-Object ProcessId,Name,CommandLine | ConvertTo-Json -Compress"],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=10,
            )
            data = json.loads(completed.stdout or "[]")
        except Exception:
            return []
        if isinstance(data, dict):
            data = [data]
        result: list[dict[str, Any]] = []
        for item in data:
            if not isinstance(item, dict):
                continue
            command = str(item.get("CommandLine", "")).lower()
            if all(needle.lower() in command for needle in needles) and not any(needle.lower() in command for needle in exclude):
                result.append(item)
        return result
    try:
        completed = subprocess.run(["ps", "axo", "pid=,comm=,args="], capture_output=True, text=True, timeout=10)
    except Exception:
        return []
    result = []
    for line in (completed.stdout or "").splitlines():
        lowered = line.lower()
        if all(needle.lower() in lowered for needle in needles) and not any(needle.lower() in lowered for needle in exclude):
            parts = line.strip().split(maxsplit=2)
            result.append({"ProcessId": parts[0] if parts else "", "Name": parts[1] if len(parts) > 1 else "", "CommandLine": line.strip()})
    return result


def service_status(name: str) -> dict[str, Any]:
    if is_windows():
        escaped = name.replace("'", "''")
        command = (
            f"$task=Get-ScheduledTask -TaskName '{escaped}' -ErrorAction SilentlyContinue; "
            f"if ($task) {{ $info=Get-ScheduledTaskInfo -TaskName '{escaped}'; "
            "[PSCustomObject]@{exists=$true;state=[string]$task.State;lastTaskResult=$info.LastTaskResult} | ConvertTo-Json -Compress } "
            "else { [PSCustomObject]@{exists=$false} | ConvertTo-Json -Compress }"
        )
        try:
            completed = subprocess.run(["powershell", "-NoProfile", "-Command", command], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=10)
            data = json.loads(completed.stdout or "{}")
            return data if isinstance(data, dict) else {"exists": False}
        except Exception as exc:  # noqa: BLE001
            return {"exists": False, "error": str(exc)}
    if is_linux():
        service_map = {
            "MaduoduoDDController": "maduoduo-dd-controller.service",
            "MaduoduoOpenCodeServer": "maduoduo-opencode-server.service",
        }
        service = service_map.get(name, name)
        try:
            active = subprocess.run(["systemctl", "is-active", service], capture_output=True, text=True, timeout=10)
            enabled = subprocess.run(["systemctl", "is-enabled", service], capture_output=True, text=True, timeout=10)
            return {
                "exists": active.returncode in {0, 3} or enabled.returncode in {0, 1},
                "label": service,
                "state": active.stdout.strip() or "unknown",
                "enabled": enabled.stdout.strip() or "unknown",
                "stdout_preview": active.stdout[:1000],
                "stderr_preview": (active.stderr + enabled.stderr)[:1000],
            }
        except Exception as exc:  # noqa: BLE001
            return {"exists": False, "label": service, "error": str(exc)}
    label_map = {
        "MaduoduoDDController": "com.maduoduo.dd-controller",
        "MaduoduoOpenCodeServer": "com.maduoduo.opencode-server",
    }
    label = label_map.get(name, name)
    try:
        completed = subprocess.run(["launchctl", "print", f"gui/{os.getuid()}/{label}"], capture_output=True, text=True, timeout=10)
        return {"exists": completed.returncode == 0, "label": label, "state": "loaded" if completed.returncode == 0 else "missing", "stdout_preview": completed.stdout[:1000], "stderr_preview": completed.stderr[:1000]}
    except Exception as exc:  # noqa: BLE001
        return {"exists": False, "label": label, "error": str(exc)}
