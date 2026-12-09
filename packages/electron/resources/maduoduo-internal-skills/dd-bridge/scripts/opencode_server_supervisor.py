#!/usr/bin/env python3
"""Long-lived Windows supervisor for ``opencode serve``."""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
from pathlib import Path

from dd_controller_supervisor import _process_is, _read_live_pid, _rotate, supervise
from platform_runtime import default_state_dir


def _server_directory(configured: str) -> Path:
    candidate = (configured or os.environ.get("DD_BRIDGE_SERVER_DIRECTORY") or "").strip()
    if candidate:
        path = Path(candidate).expanduser()
        if path.is_dir():
            return path.resolve()
    home = Path.home()
    if home.is_dir():
        return home.resolve()
    return Path.cwd().resolve()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--command", default="opencode")
    parser.add_argument("--port", default="4096")
    parser.add_argument("--hostname", default="127.0.0.1")
    parser.add_argument("--directory", default="")
    parser.add_argument("--state-root", default=str(default_state_dir()))
    args = parser.parse_args()

    state_root = Path(args.state_root).expanduser().resolve()
    state_dir = state_root / "opencode-server"
    state_dir.mkdir(parents=True, exist_ok=True)
    for path in (state_dir / "opencode-server.log", state_dir / "opencode-server.err.log", state_dir / "opencode-server-supervisor.log"):
        _rotate(path)

    supervisor_pid_path = state_dir / "opencode-server-supervisor.pid"
    markers = (str(Path(__file__).resolve()), "--state-root", str(state_root))
    if _read_live_pid(supervisor_pid_path, sys.executable, markers):
        return 0

    child_pid_path = state_dir / "opencode-server.pid"
    command = [str(Path(args.command).resolve()) if Path(args.command).exists() else args.command, "serve", "--port", str(args.port), "--hostname", args.hostname]
    if child_pid_path.exists():
        try:
            child_pid = int(child_pid_path.read_text(encoding="ascii").strip())
        except (OSError, ValueError):
            child_pid = 0
        if child_pid and _process_is(child_pid, args.command, ("serve", "--port", str(args.port), "--hostname", args.hostname)):
            return 0
        child_pid_path.unlink(missing_ok=True)

    env = os.environ.copy()
    env["DD_BRIDGE_STATE_DIR"] = str(state_root)
    directory = _server_directory(args.directory)
    return supervise(command, env, state_dir, prefix="opencode-server", cwd=str(directory))


if __name__ == "__main__":
    sys.exit(main())
