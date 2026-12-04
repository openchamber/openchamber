#!/usr/bin/env python3
"""Profiles for dd Feishu onboarding."""

from __future__ import annotations

from typing import Any


FEISHU_PLATFORM_CHECKLIST: list[dict[str, str]] = [
    {"id": "bot_capability", "label": "添加应用能力：机器人"},
    {"id": "perm_im_message", "label": "权限：im:message"},
    {"id": "perm_p2p_readonly", "label": "权限：im:message.p2p_msg:readonly"},
    {"id": "perm_group_at_readonly", "label": "权限：im:message.group_at_msg:readonly"},
    {"id": "perm_send_as_bot", "label": "权限：im:message:send_as_bot"},
    {"id": "perm_im_resource", "label": "权限：im:resource"},
    {"id": "event_receive", "label": "事件配置：长连接 + im.message.receive_v1"},
    {"id": "callback_card_action", "label": "回调配置：长连接 + card.action.trigger"},
    {"id": "published", "label": "发布新版本并完成管理员审批"},
]


PROFILES: dict[str, dict[str, Any]] = {
    "new_feishu_bot": {
        "title": "Create a new Feishu bot for dd",
        "description": "Use when dd does not yet have a Feishu enterprise app bot.",
        "safe_by_default": True,
        "manual_steps": [
            "Create a Feishu enterprise self-built app.",
            "Enable Bot capability.",
            "Grant message receive and send permissions.",
            "Subscribe to im.message.receive_v1.",
            "Use Feishu/Lark long connection mode.",
            "Publish the app and complete admin approval.",
            "Add the bot to the target chat.",
            "Discover open_id/chat_id and configure dd allowlists.",
        ],
        "platform_checklist": FEISHU_PLATFORM_CHECKLIST,
    },
    "existing_feishu_bot": {
        "title": "Connect an existing Feishu bot to dd",
        "description": "Use when a Feishu bot already exists and should control dd.",
        "safe_by_default": True,
        "manual_steps": [
            "Confirm the app uses long connection events.",
            "Confirm im.message.receive_v1 is subscribed.",
            "Confirm send-message permission is granted.",
            "Configure dd Feishu credentials and allowlists.",
        ],
        "platform_checklist": FEISHU_PLATFORM_CHECKLIST,
    },
    "migrated_dd_feishu_bot": {
        "title": "Reconnect migrated dd to its Feishu bot",
        "description": "Use after moving dd-bridge to a new computer.",
        "safe_by_default": True,
        "manual_steps": [
            "Reconfigure the original Feishu app credentials on this computer.",
            "Re-validate open_id/chat_id allowlists.",
            "Install or verify local dd controller and Maduoduo Server services.",
            "Do not copy old temporary logs or session state unless explicitly needed.",
        ],
        "platform_checklist": FEISHU_PLATFORM_CHECKLIST,
    },
    "replace_feishu_bot": {
        "title": "Replace dd Feishu bot",
        "description": "Use when dd should switch from one Feishu bot to another.",
        "safe_by_default": True,
        "requires_confirmation": "--confirm-replace-feishu-bot",
        "manual_steps": [
            "Validate the new Feishu app credentials.",
            "Validate the new allowlists.",
            "Replace only Feishu-related configuration.",
            "Preserve dd state, Maduoduo sessions, default sessions, and model overrides.",
        ],
        "platform_checklist": FEISHU_PLATFORM_CHECKLIST,
    },
}


def get_profile(name: str) -> dict[str, Any]:
    if name not in PROFILES:
        raise ValueError(f"unknown profile: {name}")
    return PROFILES[name]


def profile_names() -> list[str]:
    return sorted(PROFILES)
