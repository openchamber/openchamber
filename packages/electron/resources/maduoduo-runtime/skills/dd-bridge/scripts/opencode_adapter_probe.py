#!/usr/bin/env python3
"""Probe OpenCode control adapter capabilities."""

from __future__ import annotations

import shutil
from typing import Any

from bridge_config import env, print_json
from opencode_control_adapter import OpenCodeCliAdapter, get_adapter


def probe() -> dict[str, Any]:
    selected = env("OPENCODE_CONTROL_ADAPTER", "mock") or "mock"
    active = get_adapter()
    cli = OpenCodeCliAdapter()
    sessions = active.list_sessions()
    context_window = env("OPENCODE_CONTEXT_LIMIT_TOKENS") or env("OPENCODE_CONTEXT_WINDOW") or "1000000"
    return {
        "selected_adapter": selected,
        "active_adapter": active.name,
        "opencode_command": cli.executable,
        "opencode_command_path": shutil.which(cli.executable),
        "cli_available": cli.available(),
        "cli_send_enabled": env("OPENCODE_CLI_ADAPTER_ALLOW_SEND", "false").strip().lower() in {"1", "true", "yes", "on"},
        "context_window_tokens": int(context_window) if str(context_window).isdigit() else context_window,
        "sessions_count": len(sessions),
        "first_session": sessions[0] if sessions else None,
        "capabilities": {
            "list_sessions": True,
            "tail": active.name in {"mock", "cli"},
            "summary": active.name in {"mock", "cli"},
            "send_input": active.name == "mock" or env("OPENCODE_CLI_ADAPTER_ALLOW_SEND", "false").strip().lower() in {"1", "true", "yes", "on"},
            "send_internal_command": active.name == "mock" or env("OPENCODE_CLI_ADAPTER_ALLOW_SEND", "false").strip().lower() in {"1", "true", "yes", "on"},
            "switch_mode": "text-request only unless native API is added",
        },
    }


def main() -> None:
    print_json(probe())


if __name__ == "__main__":
    main()
