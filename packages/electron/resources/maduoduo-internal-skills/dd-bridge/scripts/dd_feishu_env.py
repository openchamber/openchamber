#!/usr/bin/env python3
"""dd Feishu configuration inspection and safe updates."""

from __future__ import annotations

import json
import os
import platform
import time
from pathlib import Path
from typing import Any

from bridge_config import FEISHU_ENV_NAMES, config_path, load_config_with_sources, redact


FEISHU_CONFIG_KEYS = {
    "FEISHU_APP_ID": "appId",
    "FEISHU_APP_SECRET": "appSecret",
    "FEISHU_VERIFICATION_TOKEN": "verificationToken",
    "FEISHU_ENCRYPT_KEY": "encryptKey",
    "FEISHU_ALLOWED_OPEN_IDS": "allowedOpenIds",
    "FEISHU_ALLOWED_CHAT_IDS": "allowedChatIds",
    "FEISHU_CARD_ACTIONS_ENABLED": "cardActionsEnabled",
}


def snapshot() -> dict[str, Any]:
    loaded = load_config_with_sources()
    config = loaded["config"]
    feishu = config["feishu"]
    return redact({
        "config_path": loaded.get("config_path"),
        "config_file_exists": loaded.get("config_file_exists"),
        "feishu": {
            "app_id_set": bool(feishu.get("app_id")),
            "app_secret_set": bool(feishu.get("app_secret")),
            "verification_token_set": bool(feishu.get("verification_token")),
            "encrypt_key_set": bool(feishu.get("encrypt_key")),
            "allowed_open_ids_count": len(feishu.get("allowed_open_ids", [])),
            "allowed_chat_ids_count": len(feishu.get("allowed_chat_ids", [])),
            "card_actions_enabled": bool(feishu.get("card_actions_enabled")),
        },
        "sources": {key: value for key, value in loaded["sources"].items() if key.startswith("feishu.")},
        "managed_env_names": FEISHU_ENV_NAMES,
    })


def validate() -> dict[str, Any]:
    loaded = load_config_with_sources()
    feishu = loaded["config"]["feishu"]
    missing: list[str] = []
    if not feishu.get("app_id"):
        missing.append("FEISHU_APP_ID")
    if not feishu.get("app_secret"):
        missing.append("FEISHU_APP_SECRET")
    if not feishu.get("allowed_open_ids"):
        missing.append("FEISHU_ALLOWED_OPEN_IDS")
    if not feishu.get("allowed_chat_ids"):
        missing.append("FEISHU_ALLOWED_CHAT_IDS")
    return {
        "ok": not missing,
        "missing": missing,
        "config_path": loaded.get("config_path"),
        "config_file_exists": loaded.get("config_file_exists"),
        "sources": {key: value for key, value in loaded["sources"].items() if key.startswith("feishu.")},
    }


def _read_config(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {}
    with path.open("r", encoding="utf-8-sig") as handle:
        data = json.load(handle)
    return data if isinstance(data, dict) else {}


def _write_config(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as handle:
        json.dump(data, handle, ensure_ascii=True, indent=2)
        handle.write("\n")


def configure_bot(app_id: str, app_secret: str, write: bool = False) -> dict[str, Any]:
    if not app_id or not app_secret:
        return {"ok": False, "error": "app_id and app_secret are required"}
    values = {
        "FEISHU_APP_ID": app_id,
        "FEISHU_APP_SECRET": app_secret,
        "FEISHU_VERIFICATION_TOKEN": "",
        "FEISHU_ENCRYPT_KEY": "",
        "FEISHU_ALLOWED_OPEN_IDS": "",
        "FEISHU_ALLOWED_CHAT_IDS": "",
        "FEISHU_CARD_ACTIONS_ENABLED": "",
    }
    commands = platform_config_commands(app_id, app_secret)
    if write:
        if platform.system() == "Windows":
            try:
                import winreg

                with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment", 0, winreg.KEY_SET_VALUE) as key:
                    winreg.SetValueEx(key, "FEISHU_APP_ID", 0, winreg.REG_SZ, app_id)
                    winreg.SetValueEx(key, "FEISHU_APP_SECRET", 0, winreg.REG_SZ, app_secret)
                    for name in ("FEISHU_VERIFICATION_TOKEN", "FEISHU_ENCRYPT_KEY", "FEISHU_ALLOWED_OPEN_IDS", "FEISHU_ALLOWED_CHAT_IDS", "FEISHU_CARD_ACTIONS_ENABLED"):
                        try:
                            winreg.DeleteValue(key, name)
                        except FileNotFoundError:
                            pass
            except Exception as exc:  # noqa: BLE001
                return {"ok": False, "error": str(exc), "commands": commands}
        else:
            return {"ok": False, "error": "persistent env write is only implemented for Windows; use commands", "commands": commands}
        for name, value in values.items():
            if value:
                os.environ[name] = value
            else:
                os.environ.pop(name, None)
        set_values(values, write=True, force=True, confirm_replace=True)
    return redact({"ok": True, "write": bool(write), "app_id": app_id, "cleared": [name for name, value in values.items() if not value], "commands": commands})


def platform_config_commands(app_id: str, app_secret: str) -> dict[str, list[str]]:
    return {
        "windows_powershell": [
            f'[Environment]::SetEnvironmentVariable("FEISHU_APP_ID", "{app_id}", "User")',
            '[Environment]::SetEnvironmentVariable("FEISHU_APP_SECRET", "<APP_SECRET>", "User")',
            'foreach ($n in "FEISHU_VERIFICATION_TOKEN","FEISHU_ENCRYPT_KEY","FEISHU_ALLOWED_OPEN_IDS","FEISHU_ALLOWED_CHAT_IDS","FEISHU_CARD_ACTIONS_ENABLED") { [Environment]::SetEnvironmentVariable($n, $null, "User") }',
        ],
        "macos_zsh": [
            f'launchctl setenv FEISHU_APP_ID "{app_id}"',
            'launchctl setenv FEISHU_APP_SECRET "<APP_SECRET>"',
            'launchctl unsetenv FEISHU_VERIFICATION_TOKEN',
            'launchctl unsetenv FEISHU_ENCRYPT_KEY',
            'launchctl unsetenv FEISHU_ALLOWED_OPEN_IDS',
            'launchctl unsetenv FEISHU_ALLOWED_CHAT_IDS',
            'launchctl unsetenv FEISHU_CARD_ACTIONS_ENABLED',
        ],
    }


def init_config(write: bool = False, force: bool = False) -> dict[str, Any]:
    path = config_path()
    if path is None:
        raise RuntimeError("DD bridge config path is unavailable")
    if path.exists() and not force:
        return {"ok": False, "write": False, "config_path": str(path), "error": "config exists; use --force to overwrite"}
    data = {
        "bridge": {
            "mode": "open",
            "stateDir": "",
        },
        "feishu": {
            "appId": "",
            "appSecret": "",
            "verificationToken": "",
            "encryptKey": "",
            "allowedOpenIds": "",
            "allowedChatIds": "",
            "cardActionsEnabled": False,
        },
        "opencode": {
            "contextWindow": "1000000",
            "model": "",
        },
    }
    if write:
        _write_config(path, data)
    return {"ok": True, "write": bool(write), "config_path": str(path), "created": bool(write), "template": redact(data)}


def set_values(values: dict[str, str], write: bool = False, force: bool = False, confirm_replace: bool = False) -> dict[str, Any]:
    path = config_path()
    if path is None:
        raise RuntimeError("DD bridge config path is unavailable")
    current = _read_config(path)
    effective = load_config_with_sources()["config"]["feishu"]
    feishu = current.setdefault("feishu", {})
    changes: list[dict[str, Any]] = []
    blocked: list[str] = []
    for env_name, value in values.items():
        if env_name not in FEISHU_CONFIG_KEYS:
            blocked.append(env_name)
            continue
        key = FEISHU_CONFIG_KEYS[env_name]
        old = feishu.get(key)
        effective_old = effective.get("app_id") if key == "appId" else old
        if key == "appId" and effective_old not in (None, "") and effective_old != value and not confirm_replace:
            blocked.append(f"{env_name}:--confirm-replace-feishu-bot required")
            continue
        if old not in (None, "") and old != value and not force:
            blocked.append(env_name)
            continue
        changes.append({"name": env_name, "config_key": key, "had_value": bool(old), "will_set": bool(value)})
        feishu[key] = value
    if write and not blocked:
        _write_config(path, current)
    return {"ok": not blocked, "write": bool(write), "config_path": str(path), "changes": changes, "blocked": blocked}


def clear_feishu(write: bool = False, confirm: bool = False) -> dict[str, Any]:
    if not confirm:
        return {"ok": False, "error": "--confirm-clear-feishu is required"}
    path = config_path()
    if path is None:
        raise RuntimeError("DD bridge config path is unavailable")
    current = _read_config(path)
    feishu = current.get("feishu")
    removed = sorted(feishu.keys()) if isinstance(feishu, dict) else []
    if write and isinstance(feishu, dict):
        current["feishu"] = {}
        _write_config(path, current)
    return {"ok": True, "write": bool(write), "config_path": str(path), "removed_keys": removed}


def wait_hi_and_fill(timeout_seconds: int = 300, write: bool = False) -> dict[str, Any]:
    from bridge_config import load_config

    config = load_config()
    events_path = Path(config["bridge"]["state_dir"]).expanduser() / "long-connection" / "events.log"
    deadline = time.time() + timeout_seconds
    offset = events_path.stat().st_size if events_path.exists() else 0
    while time.time() < deadline:
        if not events_path.exists():
            time.sleep(2)
            continue
        with events_path.open("r", encoding="utf-8", errors="replace") as handle:
            handle.seek(offset)
            lines = handle.readlines()
            offset = handle.tell()
        for line in lines:
            try:
                data = json.loads(line)
            except json.JSONDecodeError:
                continue
            text = str(data.get("text", "")).strip().lower()
            open_id = str(data.get("open_id", "")).strip()
            chat_id = str(data.get("chat_id", "")).strip()
            if text == "hi" and open_id and chat_id:
                values = {"FEISHU_ALLOWED_OPEN_IDS": open_id, "FEISHU_ALLOWED_CHAT_IDS": chat_id}
                if write:
                    if platform.system() == "Windows":
                        import winreg

                        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment", 0, winreg.KEY_SET_VALUE) as key:
                            winreg.SetValueEx(key, "FEISHU_ALLOWED_OPEN_IDS", 0, winreg.REG_SZ, open_id)
                            winreg.SetValueEx(key, "FEISHU_ALLOWED_CHAT_IDS", 0, winreg.REG_SZ, chat_id)
                    os.environ["FEISHU_ALLOWED_OPEN_IDS"] = open_id
                    os.environ["FEISHU_ALLOWED_CHAT_IDS"] = chat_id
                    set_values(values, write=True, force=True, confirm_replace=True)
                return {"ok": True, "write": bool(write), "source": str(events_path), "open_id": open_id, "chat_id": chat_id}
        time.sleep(2)
    return {"ok": False, "error": "timeout waiting for hi", "source": str(events_path), "timeout_seconds": timeout_seconds}
