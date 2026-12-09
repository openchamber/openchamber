#!/usr/bin/env python3
"""Markdown reporting for dd Feishu onboarding."""

from __future__ import annotations

from typing import Any


def markdown_report(plan: dict[str, Any], services: dict[str, Any] | None = None) -> str:
    lines = [
        "# dd Feishu Onboarding Report",
        "",
        f"Profile: `{plan.get('profile')}`",
        f"State: `{(plan.get('state') or {}).get('state')}`",
        f"Safe by default: `{plan.get('safe_by_default')}`",
        "",
        "## Missing Configuration",
    ]
    missing = (plan.get("validation") or {}).get("missing") or []
    if missing:
        lines.extend(f"- `{item}`" for item in missing)
    else:
        lines.append("- none")
    if services:
        runtime = services.get("controller_runtime") if isinstance(services.get("controller_runtime"), dict) else {}
        lines.extend([
            "",
            "## Service Runtime",
            f"- check-services ok: `{services.get('ok')}`",
            f"- controller task exists: `{(services.get('dd_controller') or {}).get('exists')}`",
            f"- controller task state: `{(services.get('dd_controller') or {}).get('state')}`",
            f"- controller config path: `{runtime.get('config_path')}`",
            f"- supervisor has --config: `{runtime.get('supervisor_has_config_arg')}`",
            f"- Maduoduo Server API available: `{(services.get('opencode_server_api') or {}).get('available')}`",
        ])
    lines.extend(["", "## Manual Steps"])
    for step in plan.get("manual_steps") or []:
        lines.append(f"- {step}")
    lines.extend(["", "## Next Steps"])
    for step in plan.get("next_steps") or []:
        lines.append(f"- {step}")
    return "\n".join(lines) + "\n"
