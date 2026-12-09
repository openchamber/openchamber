#!/usr/bin/env python3
"""Long-lived Windows supervisor for the Feishu controller."""

from __future__ import annotations

import argparse
import json
import os
import signal
import subprocess
import sys
import time
from pathlib import Path
from typing import Callable

from platform_runtime import default_state_dir


FEISHU_DIRECT_HOSTS = "open.feishu.cn,.feishu.cn,open.larksuite.com,.larksuite.com"


def _process_info(pid: int) -> dict[str, object] | None:
    command = (
        "$p=Get-CimInstance Win32_Process -Filter \"ProcessId=%d\" -ErrorAction SilentlyContinue; "
        "if ($p) {$p | Select-Object ProcessId,ExecutablePath,CommandLine | ConvertTo-Json -Compress}"
    ) % pid
    try:
        completed = subprocess.run(
            ["powershell.exe", "-NoProfile", "-Command", command], capture_output=True,
            text=True, encoding="utf-8", errors="replace", timeout=5,
        )
        value = json.loads(completed.stdout or "null")
        return value if isinstance(value, dict) else None
    except (OSError, subprocess.SubprocessError, json.JSONDecodeError):
        return None


def _same_executable(actual: str, expected: str) -> bool:
    actual_path = Path(actual.strip('"'))
    expected_path = Path(expected.strip('"'))
    if str(actual_path).casefold() == str(expected_path).casefold():
        return True
    if expected_path.parent != Path("."):
        return False
    return actual_path.stem.casefold() == expected_path.stem.casefold()


def _process_is(pid: int, executable: str, command_markers: tuple[str, ...]) -> bool:
    info = _process_info(pid)
    if not info or not _same_executable(str(info.get("ExecutablePath") or ""), executable):
        return False
    command_line = str(info.get("CommandLine") or "").casefold()
    return all(marker.casefold() in command_line for marker in command_markers)


def _read_live_pid(path: Path, executable: str, markers: tuple[str, ...]) -> int | None:
    try:
        pid = int(path.read_text(encoding="ascii").strip())
    except (OSError, ValueError):
        path.unlink(missing_ok=True)
        return None
    if _process_is(pid, executable, markers):
        return pid
    path.unlink(missing_ok=True)
    return None


def _terminate_tree(process: subprocess.Popen[bytes]) -> None:
    if process.poll() is not None:
        return
    try:
        subprocess.run(
            ["taskkill.exe", "/PID", str(process.pid), "/T", "/F"],
            capture_output=True, timeout=10,
        )
    except (OSError, subprocess.SubprocessError):
        try:
            process.terminate()
        except OSError:
            pass


def _rotate(path: Path, max_bytes: int = 1_048_576, keep: int = 5) -> None:
    if not path.exists() or path.stat().st_size < max_bytes:
        return
    for index in range(keep, 0, -1):
        old = path.with_name(path.name + f".{index}")
        new = path.with_name(path.name + f".{index + 1}")
        if old.exists():
            old.unlink(missing_ok=True) if index == keep else old.replace(new)
    path.replace(path.with_name(path.name + ".1"))
    path.touch()


def supervise(
    command: list[str], env: dict[str, str], state_dir: Path, *, prefix: str = "dd-controller",
    popen: Callable[..., subprocess.Popen[bytes]] = subprocess.Popen,
    monotonic: Callable[[], float] = time.monotonic,
    sleep: Callable[[float], None] = time.sleep,
    stable_seconds: float = 60.0,
    max_backoff: float = 30.0,
    launch_limit: int | None = None,
    cwd: str | None = None,
) -> int:
    child_pid_path = state_dir / f"{prefix}.pid"
    supervisor_pid_path = state_dir / f"{prefix}-supervisor.pid"
    log_path = state_dir / f"{prefix}-supervisor.log"
    stdout_path = state_dir / f"{prefix}.log"
    stderr_path = state_dir / f"{prefix}.err.log"
    stopping = False
    child: subprocess.Popen[bytes] | None = None

    def stop(_signum: int, _frame: object) -> None:
        nonlocal stopping
        stopping = True
        if child is not None:
            _terminate_tree(child)

    old_handlers = {sig: signal.signal(sig, stop) for sig in (signal.SIGINT, signal.SIGTERM)}
    supervisor_pid_path.write_text(str(os.getpid()), encoding="ascii")
    delay = 1.0
    launches = 0
    try:
        with stdout_path.open("ab") as stdout, stderr_path.open("ab") as stderr, log_path.open("a", encoding="utf-8") as log:
            while not stopping:
                started = monotonic()
                child = popen(command, stdout=stdout, stderr=stderr, env=env, cwd=cwd, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                launches += 1
                child_pid_path.write_text(str(child.pid), encoding="ascii")
                log.write(f"child started pid={child.pid}\n")
                log.flush()
                while not stopping and child.poll() is None:
                    sleep(0.25)
                if stopping:
                    _terminate_tree(child)
                    break
                exit_code = child.poll()
                runtime = monotonic() - started
                child_pid_path.unlink(missing_ok=True)
                if launch_limit is not None and launches >= launch_limit:
                    break
                if runtime >= stable_seconds:
                    delay = 1.0
                log.write(f"child exited pid={child.pid} exit_code={exit_code} runtime={runtime:.3f}s restart_in={delay:.3f}s\n")
                log.flush()
                sleep(delay)
                delay = min(delay * 2.0, max_backoff)
        return 0
    finally:
        child_pid_path.unlink(missing_ok=True)
        supervisor_pid_path.unlink(missing_ok=True)
        for sig, handler in old_handlers.items():
            signal.signal(sig, handler)


def _force_feishu_direct(env: dict[str, str]) -> None:
    for name in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"):
        env.pop(name, None)
    parts = [item.strip() for item in (env.get("NO_PROXY") or env.get("no_proxy") or "").split(",") if item.strip()]
    for host in FEISHU_DIRECT_HOSTS.split(","):
        if host not in parts:
            parts.append(host)
    env["NO_PROXY"] = env["no_proxy"] = ",".join(parts)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--python", default="python")
    parser.add_argument("--script", required=True)
    parser.add_argument("--adapter", default="cli")
    parser.add_argument("--allow-send", default="true")
    parser.add_argument("--context-window", default="1000000")
    parser.add_argument("--state-root", default=str(default_state_dir()))
    parser.add_argument("--config", default="")
    args = parser.parse_args()

    state_root = Path(args.state_root).expanduser().resolve()
    state_dir = state_root / "long-connection"
    state_dir.mkdir(parents=True, exist_ok=True)
    for path in (state_dir / "dd-controller.log", state_dir / "dd-controller.err.log", state_dir / "dd-controller-supervisor.log", state_dir / "events.log"):
        _rotate(path)

    supervisor_pid_path = state_dir / "dd-controller-supervisor.pid"
    markers = (str(Path(__file__).resolve()), "--state-root", str(state_root))
    if _read_live_pid(supervisor_pid_path, sys.executable, markers):
        return 0

    env = os.environ.copy()
    env["DD_BRIDGE_STATE_DIR"] = str(state_root)
    env["OPENCODE_CONTROL_ADAPTER"] = args.adapter
    env["OPENCODE_CLI_ADAPTER_ALLOW_SEND"] = "true" if args.allow_send.lower() in {"1", "true", "yes", "on"} else "false"
    env["OPENCODE_CONTEXT_WINDOW"] = str(args.context_window)
    env["DD_BRIDGE_CONFIG"] = args.config or env.get("DD_BRIDGE_CONFIG") or str(Path.home() / ".config" / "opencode" / "dd-bridge" / "config.json")
    _force_feishu_direct(env)
    return supervise([args.python, "-B", str(Path(args.script).resolve())], env, state_dir)


if __name__ == "__main__":
    sys.exit(main())
