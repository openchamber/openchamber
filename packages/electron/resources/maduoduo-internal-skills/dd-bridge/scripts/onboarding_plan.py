#!/usr/bin/env python3
"""Plan generation for dd Feishu onboarding."""

from __future__ import annotations

from typing import Any

from dd_feishu_env import validate
from dd_feishu_state import detect_state
from onboarding_profile import get_profile


def build_plan(profile_name: str) -> dict[str, Any]:
    profile = get_profile(profile_name)
    validation = validate()
    state = detect_state()
    next_steps: list[str] = []
    if validation.get("missing"):
        next_steps.append("Configure missing dd Feishu values with dd_onboarding.py env set --write.")
    if profile_name == "replace_feishu_bot":
        next_steps.append("Use --confirm-replace-feishu-bot before replacing existing Feishu values.")
    if profile_name == "migrated_dd_feishu_bot":
        next_steps.append("Run check-services after configuring Feishu values on the new computer.")
    next_steps.append("Run env validate, check-feishu, check-services, then verify /dd status from Feishu.")
    return {
        "ok": True,
        "profile": profile_name,
        "title": profile["title"],
        "description": profile["description"],
        "safe_by_default": profile.get("safe_by_default", True),
        "requires_confirmation": profile.get("requires_confirmation"),
        "state": state,
        "validation": validation,
        "manual_steps": profile.get("manual_steps", []),
        "platform_checklist": profile.get("platform_checklist", []),
        "next_steps": next_steps,
    }
