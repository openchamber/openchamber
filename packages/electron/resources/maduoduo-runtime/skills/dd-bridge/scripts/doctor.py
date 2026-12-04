#!/usr/bin/env python3
"""Environment diagnostics for dd-bridge."""

from __future__ import annotations

import platform
import shutil
import subprocess
from typing import Any

from bridge_config import load_config, load_config_with_sources, print_json, redact
from dd_feishu_state import detect_state


def run_version(command: list[str]) -> dict[str, Any]:
    executable = shutil.which(command[0])
    if not executable:
        return {"available": False, "command": command[0]}
    try:
        use_shell = platform.system() == "Windows"
        completed = subprocess.run(" ".join(command) if use_shell else command, shell=use_shell, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=15)
        output = (completed.stdout or completed.stderr).strip()
        return {"available": True, "command": command, "exit_code": completed.returncode, "output": output}
    except Exception as exc:  # noqa: BLE001 - diagnostic tool should report all failures
        return {"available": True, "command": command, "error": str(exc)}


def main() -> None:
    config = load_config()
    sourced = load_config_with_sources()
    onboarding_state = detect_state()
    feishu = config["feishu"]
    checks = {
        "platform": {
            "system": platform.system(),
            "release": platform.release(),
            "machine": platform.machine(),
            "python": platform.python_version(),
        },
        "tools": {
            "python": run_version(["python", "--version"]),
            "py": run_version(["py", "--version"]),
            "node": run_version(["node", "--version"]),
            "opencode": run_version(["opencode", "--version"]),
        },
        "bridge": config["bridge"],
        "feishu_config": {
            "app_id_set": bool(feishu["app_id"]),
            "app_secret_set": bool(feishu["app_secret"]),
            "verification_token_set": bool(feishu["verification_token"]),
            "encrypt_key_set": bool(feishu["encrypt_key"]),
            "allowed_open_ids_count": len(feishu["allowed_open_ids"]),
            "allowed_chat_ids_count": len(feishu["allowed_chat_ids"]),
            "card_actions_enabled": bool(feishu["card_actions_enabled"]),
        },
        "dd_feishu_onboarding": {
            "state": onboarding_state.get("state"),
            "config_path": sourced.get("config_path"),
            "config_file_exists": sourced.get("config_file_exists"),
            "sources": {key: value for key, value in sourced["sources"].items() if key.startswith("feishu.")},
        },
        "notes": [],
    }
    if not feishu["allowed_open_ids"]:
        checks["notes"].append("FEISHU_ALLOWED_OPEN_IDS is required for identity scoping in open mode.")
    if config["bridge"]["mode"] == "open" and not feishu["allowed_open_ids"]:
        checks["notes"].append("Open mode will reject command execution until FEISHU_ALLOWED_OPEN_IDS is set.")
    if onboarding_state.get("state") in {"not_configured", "partial_configured"}:
        checks["notes"].append("Run: python -B scripts/dd_onboarding.py menu")
    print_json(redact(checks))


if __name__ == "__main__":
    main()
