#!/usr/bin/env python3
"""Check Feishu app API readiness for bridge replies."""

from __future__ import annotations

import argparse
from typing import Any

from bridge_config import load_config, print_json, redact
from dd_feishu_state import detect_state
from feishu_client import send_text, tenant_access_token


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--send-test", action="store_true", help="send a test message to the first allowed chat_id")
    parser.add_argument("--text", default="[DD Bridge] Feishu app API test")
    args = parser.parse_args()

    config = load_config()
    feishu = config["feishu"]
    result: dict[str, Any] = {
        "config_status": detect_state().get("state"),
        "config": {
            "app_id_set": bool(feishu["app_id"]),
            "app_secret_set": bool(feishu["app_secret"]),
            "verification_token_set": bool(feishu["verification_token"]),
            "encrypt_key_set": bool(feishu["encrypt_key"]),
            "card_actions_enabled": feishu["card_actions_enabled"],
            "allowed_open_ids_count": len(feishu["allowed_open_ids"]),
            "allowed_chat_ids_count": len(feishu["allowed_chat_ids"]),
        },
        "tenant_access_token": tenant_access_token(),
        "send_test": None,
        "notes": [],
    }
    token_ok = bool(result["tenant_access_token"].get("ok"))
    if not token_ok:
        result["notes"].append("Check FEISHU_APP_ID and FEISHU_APP_SECRET, then publish/approve the app if required.")
    if not feishu["app_id"]:
        result["notes"].append("missing_app_id")
    if not feishu["app_secret"]:
        result["notes"].append("missing_app_secret")
    if not feishu["allowed_open_ids"]:
        result["notes"].append("missing_allowed_open_ids")
    if not feishu["allowed_chat_ids"]:
        result["notes"].append("missing_allowed_chat_ids")
    if args.send_test:
        chat_ids = sorted(feishu["allowed_chat_ids"])
        if not chat_ids:
            result["send_test"] = {"ok": False, "error": "FEISHU_ALLOWED_CHAT_IDS is required for --send-test"}
        elif token_ok:
            result["send_test"] = send_text("chat_id", chat_ids[0], args.text)
        else:
            result["send_test"] = {"ok": False, "error": "tenant_access_token check failed"}
    print_json(redact(result))
    return 0 if token_ok and (not args.send_test or bool(result["send_test"].get("ok"))) else 1


if __name__ == "__main__":
    raise SystemExit(main())
