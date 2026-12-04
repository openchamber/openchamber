#!/usr/bin/env python3
"""Config and redaction helpers for dd-bridge."""

from __future__ import annotations

import json
import os
import platform
from pathlib import Path
from typing import Any

from platform_runtime import default_state_dir


SECRET_KEYS = ("secret", "token", "key", "webhook", "password")
SOURCE_LABELS = {"windows_user_env", "windows_system_env", "process_env", "config_file", "default", "missing"}
FEISHU_ENV_NAMES = (
    "FEISHU_APP_ID",
    "FEISHU_APP_SECRET",
    "FEISHU_VERIFICATION_TOKEN",
    "FEISHU_ENCRYPT_KEY",
    "FEISHU_ALLOWED_OPEN_IDS",
    "FEISHU_ALLOWED_CHAT_IDS",
    "FEISHU_CARD_ACTIONS_ENABLED",
)


def default_config_path() -> Path:
    return Path.home() / ".config" / "opencode" / "dd-bridge" / "config.json"


def env_with_source(name: str, default: str = "") -> tuple[str, str]:
    if platform.system() == "Windows":
        try:
            import winreg

            for source, root, subkey in (
                ("windows_user_env", winreg.HKEY_CURRENT_USER, "Environment"),
                ("windows_system_env", winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment"),
            ):
                try:
                    with winreg.OpenKey(root, subkey) as key:
                        registry_value, _ = winreg.QueryValueEx(key, name)
                        if registry_value is not None:
                            return str(registry_value), source
                except OSError:
                    continue
        except Exception:
            pass
    value = os.environ.get(name)
    if value is not None:
        return value, "process_env"
    return default, "default" if default else "missing"


def env(name: str, default: str = "") -> str:
    value, _ = env_with_source(name)
    if value:
        return value
    if name == "FEISHU_CARD_ACTIONS_ENABLED":
        configured = get_nested(load_json_config(), "feishu", "card_actions_enabled", "cardActionsEnabled")
        if configured not in (None, ""):
            return str(configured)
    return default


def split_csv(value: str) -> set[str]:
    return {item.strip() for item in value.split(",") if item.strip()}


def split_csv_any(value: Any) -> list[str]:
    if isinstance(value, (list, tuple, set)):
        items = value
    else:
        items = str(value or "").split(",")
    result: list[str] = []
    seen: set[str] = set()
    for item in items:
        text = str(item or "").strip()
        if not text:
            continue
        key = text.lower()
        if key not in seen:
            seen.add(key)
            result.append(text)
    return result


def split_paths(value: Any) -> list[str]:
    if isinstance(value, list):
        items = value
    else:
        text = str(value or "").strip()
        items = text.split(";" if platform.system() == "Windows" else os.pathsep)
    paths: list[str] = []
    seen: set[str] = set()
    for item in items:
        text = str(item or "").strip()
        if not text:
            continue
        path = str(Path(text).expanduser().absolute())
        key = os.path.normcase(os.path.normpath(path))
        if key not in seen:
            seen.add(key)
            paths.append(path)
    return paths


def get_nested(data: dict[str, Any], section: str, *names: str, default: Any = "") -> Any:
    current = data.get(section, {})
    if not isinstance(current, dict):
        return default
    for name in names:
        if name in current:
            return current[name]
    return default


def env_or_config(name: str, data: dict[str, Any], section: str, *keys: str, default: str = "") -> str:
    value = env(name)
    if value:
        return value
    configured = get_nested(data, section, *keys, default=default)
    if isinstance(configured, str) and configured.startswith("env:"):
        return env(configured[4:], default)
    if configured is None or configured == "":
        return default
    return str(configured)


def env_or_config_with_source(name: str, data: dict[str, Any], section: str, *keys: str, default: str = "") -> tuple[str, str]:
    value, source = env_with_source(name)
    if value:
        return value, source
    configured = get_nested(data, section, *keys, default=default)
    if isinstance(configured, str) and configured.startswith("env:"):
        env_name = configured[4:]
        env_value, env_source_name = env_with_source(env_name, default)
        if env_value:
            return env_value, f"config_env:{env_name}:{env_source_name}"
        return default, "default" if default else "missing"
    if configured is None or configured == "":
        return default, "default" if default else "missing"
    return str(configured), "config_file"


def bool_from(value: Any, default: bool = False) -> bool:
    if value is None or value == "":
        return default
    if isinstance(value, bool):
        return value
    return str(value).strip().lower() in {"1", "true", "yes", "on"}


def config_path() -> Path | None:
    value = env("DD_BRIDGE_CONFIG")
    if not value:
        return default_config_path()
    return Path(value).expanduser()


def load_json_config() -> dict[str, Any]:
    path = config_path()
    if not path or not path.exists():
        return {}
    with path.open("r", encoding="utf-8-sig") as handle:
        return json.load(handle)


def load_config() -> dict[str, Any]:
    file_config = load_json_config()
    mode = env_or_config("DD_BRIDGE_MODE", file_config, "bridge", "mode", default="open")
    state_dir = env_or_config("DD_BRIDGE_STATE_DIR", file_config, "bridge", "state_dir", "stateDir", default=str(default_state_dir()))
    session_directories_env = env("DD_BRIDGE_SESSION_DIRECTORIES")
    session_directories_value = session_directories_env or get_nested(file_config, "bridge", "session_directories", "sessionDirectories", default=[])
    managed_model_prefixes_env = env("DD_BRIDGE_MANAGED_MODEL_PREFIXES")
    managed_model_prefixes_value = managed_model_prefixes_env or get_nested(file_config, "bridge", "managed_model_prefixes", "managedModelPrefixes", default="")
    return {
        "bridge": {
            "mode": mode,
            "state_dir": state_dir,
            "session_directories": split_paths(session_directories_value),
            "managed_model_prefixes": split_csv_any(managed_model_prefixes_value),
        },
        "feishu": {
            "app_id": env_or_config("FEISHU_APP_ID", file_config, "feishu", "app_id", "appId"),
            "app_secret": env_or_config("FEISHU_APP_SECRET", file_config, "feishu", "app_secret", "appSecret"),
            "verification_token": env_or_config("FEISHU_VERIFICATION_TOKEN", file_config, "feishu", "verification_token", "verificationToken"),
            "encrypt_key": env_or_config("FEISHU_ENCRYPT_KEY", file_config, "feishu", "encrypt_key", "encryptKey"),
            "allowed_open_ids": split_csv(env_or_config("FEISHU_ALLOWED_OPEN_IDS", file_config, "feishu", "allowed_open_ids", "allowedOpenIds")),
            "allowed_chat_ids": split_csv(env_or_config("FEISHU_ALLOWED_CHAT_IDS", file_config, "feishu", "allowed_chat_ids", "allowedChatIds")),
            "card_actions_enabled": bool_from(env_or_config("FEISHU_CARD_ACTIONS_ENABLED", file_config, "feishu", "card_actions_enabled", "cardActionsEnabled", default="false"), False),
        },
        "opencode": {
            "context_window": env_or_config("OPENCODE_CONTEXT_WINDOW", file_config, "opencode", "context_window", "contextWindow"),
            "model": env_or_config("OPENCODE_MODEL", file_config, "opencode", "model"),
        },
    }


def load_config_with_sources() -> dict[str, Any]:
    file_config = load_json_config()
    path = config_path()

    def resolved(name: str, section: str, *keys: str, default: str = "") -> tuple[str, str]:
        return env_or_config_with_source(name, file_config, section, *keys, default=default)

    mode, mode_source = resolved("DD_BRIDGE_MODE", "bridge", "mode", default="open")
    state_dir, state_dir_source = resolved("DD_BRIDGE_STATE_DIR", "bridge", "state_dir", "stateDir", default=str(default_state_dir()))
    session_directories_value, session_directories_source = env_with_source("DD_BRIDGE_SESSION_DIRECTORIES")
    if not session_directories_value:
        configured_directories = get_nested(file_config, "bridge", "session_directories", "sessionDirectories", default=[])
        session_directories_value = configured_directories
        session_directories_source = "config_file" if configured_directories else "missing"
    managed_model_prefixes_value, managed_model_prefixes_source = env_with_source("DD_BRIDGE_MANAGED_MODEL_PREFIXES")
    if not managed_model_prefixes_value:
        configured_prefixes = get_nested(file_config, "bridge", "managed_model_prefixes", "managedModelPrefixes", default=[])
        managed_model_prefixes_value = configured_prefixes
        managed_model_prefixes_source = "config_file" if configured_prefixes else "missing"
    app_id, app_id_source = resolved("FEISHU_APP_ID", "feishu", "app_id", "appId")
    app_secret, app_secret_source = resolved("FEISHU_APP_SECRET", "feishu", "app_secret", "appSecret")
    verification_token, verification_token_source = resolved("FEISHU_VERIFICATION_TOKEN", "feishu", "verification_token", "verificationToken")
    encrypt_key, encrypt_key_source = resolved("FEISHU_ENCRYPT_KEY", "feishu", "encrypt_key", "encryptKey")
    allowed_open_ids, allowed_open_ids_source = resolved("FEISHU_ALLOWED_OPEN_IDS", "feishu", "allowed_open_ids", "allowedOpenIds")
    allowed_chat_ids, allowed_chat_ids_source = resolved("FEISHU_ALLOWED_CHAT_IDS", "feishu", "allowed_chat_ids", "allowedChatIds")
    card_actions_enabled, card_actions_enabled_source = resolved("FEISHU_CARD_ACTIONS_ENABLED", "feishu", "card_actions_enabled", "cardActionsEnabled", default="false")
    context_window, context_window_source = resolved("OPENCODE_CONTEXT_WINDOW", "opencode", "context_window", "contextWindow")
    model, model_source = resolved("OPENCODE_MODEL", "opencode", "model")
    return {
        "config": {
            "bridge": {
                "mode": mode,
                "state_dir": state_dir,
                "session_directories": split_paths(session_directories_value),
                "managed_model_prefixes": split_csv_any(managed_model_prefixes_value),
            },
            "feishu": {
                "app_id": app_id,
                "app_secret": app_secret,
                "verification_token": verification_token,
                "encrypt_key": encrypt_key,
                "allowed_open_ids": split_csv(allowed_open_ids),
                "allowed_chat_ids": split_csv(allowed_chat_ids),
                "card_actions_enabled": bool_from(card_actions_enabled, False),
            },
            "opencode": {
                "context_window": context_window,
                "model": model,
            },
        },
        "sources": {
            "bridge.mode": mode_source,
            "bridge.state_dir": state_dir_source,
            "bridge.session_directories": session_directories_source,
            "bridge.managed_model_prefixes": managed_model_prefixes_source,
            "feishu.app_id": app_id_source,
            "feishu.app_secret": app_secret_source,
            "feishu.verification_token": verification_token_source,
            "feishu.encrypt_key": encrypt_key_source,
            "feishu.allowed_open_ids": allowed_open_ids_source,
            "feishu.allowed_chat_ids": allowed_chat_ids_source,
            "feishu.card_actions_enabled": card_actions_enabled_source,
            "opencode.context_window": context_window_source,
            "opencode.model": model_source,
        },
        "config_path": str(path) if path else None,
        "config_file_exists": bool(path and path.exists()),
    }


def redact(value: Any) -> Any:
    if isinstance(value, dict):
        redacted: dict[str, Any] = {}
        for key, item in value.items():
            lowered = key.lower()
            if lowered in {"config_key", "source", "sources"}:
                redacted[key] = redact(item)
            elif isinstance(item, str) and any(secret in lowered for secret in SECRET_KEYS) and item and item not in SOURCE_LABELS and not item.startswith("config_env:"):
                redacted[key] = "***REDACTED***"
            else:
                redacted[key] = redact(item)
        return redacted
    if isinstance(value, list):
        return [redact(item) for item in value]
    if isinstance(value, set):
        return sorted(value)
    return value


def print_json(data: Any) -> None:
    print(json.dumps(data, ensure_ascii=True, indent=2))


if __name__ == "__main__":
    print_json(redact(load_config()))
