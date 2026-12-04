#!/usr/bin/env python3
"""State detection for dd Feishu onboarding."""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any

from bridge_config import load_config
from platform_runtime import process_matches


def _read_json(path: Path) -> dict[str, Any]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def detect_state() -> dict[str, Any]:
    config = load_config()
    feishu = config["feishu"]
    required = {
        "app_id": bool(feishu.get("app_id")),
        "app_secret": bool(feishu.get("app_secret")),
        "allowed_open_ids": bool(feishu.get("allowed_open_ids")),
        "allowed_chat_ids": bool(feishu.get("allowed_chat_ids")),
    }
    present_count = sum(1 for value in required.values() if value)
    state_dir = Path(config["bridge"]["state_dir"]).expanduser()
    status_path = state_dir / "long-connection" / "status.json"
    status = _read_json(status_path)
    updated_at = status.get("updated_at")
    status_age_seconds = int(time.time() - updated_at) if isinstance(updated_at, int) else None
    controller_processes = process_matches("feishu_long_connection_client.py", exclude=("dd_controller_supervisor.py",))
    connected = bool(status.get("connected")) and bool(controller_processes)
    if present_count == 0:
        state = "not_configured"
    elif present_count < len(required):
        state = "partial_configured"
    elif connected:
        state = "connected"
    else:
        state = "configured_unverified"
    return {
        "state": state,
        "required": required,
        "status_path": str(status_path),
        "status_exists": status_path.exists(),
        "controller_connected": bool(status.get("connected")),
        "controller_process_count": len(controller_processes),
        "status_age_seconds": status_age_seconds,
        "last_message_at": status.get("last_message_at"),
    }


def menu() -> dict[str, Any]:
    state = detect_state()
    if state["state"] in {"not_configured", "partial_configured"}:
        choices = [
            "new_feishu_bot: 为 dd 新建一个飞书企业自建机器人",
            "existing_feishu_bot: 把已有飞书机器人接入 dd",
            "migrated_dd_feishu_bot: 从旧电脑迁移并重新接入原飞书机器人",
        ]
    else:
        choices = [
            "check-feishu: 验证当前 dd 飞书连接是否可用",
            "env show: 查看当前飞书配置，敏感信息脱敏",
            "env validate: 修复当前配置缺口前先验证",
            "replace_feishu_bot: 更换为新的飞书机器人",
            "env clear-feishu: 清理/解绑当前飞书机器人配置",
            "check-services: 检查 dd 本地服务和码多多 Server",
        ]
    return {"state": state, "choices": choices}
