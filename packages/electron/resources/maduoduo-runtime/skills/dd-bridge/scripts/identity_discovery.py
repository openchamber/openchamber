#!/usr/bin/env python3
"""Extract Feishu identity hints for dd allowlists."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from bridge_config import load_config


def _collect_from_dict(data: dict[str, Any], result: dict[str, set[str]]) -> None:
    for key, value in data.items():
        if key == "open_id" and isinstance(value, str) and value:
            result["open_ids"].add(value)
        if key == "chat_id" and isinstance(value, str) and value:
            result["chat_ids"].add(value)
        if isinstance(value, dict):
            _collect_from_dict(value, result)
        elif isinstance(value, list):
            for item in value:
                if isinstance(item, dict):
                    _collect_from_dict(item, result)


def discover(path: str | None = None, source: str = "events") -> dict[str, Any]:
    config = load_config()
    state_dir = Path(config["bridge"]["state_dir"]).expanduser()
    if path:
        source_path = Path(path).expanduser()
    elif source == "status":
        source_path = state_dir / "long-connection" / "status.json"
    else:
        source_path = state_dir / "long-connection" / "events.log"
    result: dict[str, set[str]] = {"open_ids": set(), "chat_ids": set()}
    lines_read = 0
    if source_path.exists():
        text = source_path.read_text(encoding="utf-8", errors="replace")
        stripped = text.strip()
        if stripped.startswith("{"):
            try:
                data = json.loads(stripped)
                if isinstance(data, dict):
                    _collect_from_dict(data, result)
                lines_read = 1
            except json.JSONDecodeError:
                lines_read = 0
        for line in text.splitlines() if not stripped.startswith("{") else []:
            lines_read += 1
            try:
                data = json.loads(line)
            except json.JSONDecodeError:
                continue
            if isinstance(data, dict):
                _collect_from_dict(data, result)
    return {
        "ok": source_path.exists(),
        "source": str(source_path),
        "source_type": source,
        "lines_read": lines_read,
        "open_ids": sorted(result["open_ids"]),
        "chat_ids": sorted(result["chat_ids"]),
        "suggested_env": {
            "FEISHU_ALLOWED_OPEN_IDS": ",".join(sorted(result["open_ids"])),
            "FEISHU_ALLOWED_CHAT_IDS": ",".join(sorted(result["chat_ids"])),
        },
    }
