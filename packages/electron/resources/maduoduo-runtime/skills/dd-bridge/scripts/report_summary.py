#!/usr/bin/env python3
"""Extract compact, high-value sections from an OpenCode execution report."""

from __future__ import annotations

import re
from typing import Any


_SECTION_NAMES = {
    "conclusion": ("结论", "当前判断", "诊断结论", "复核结论"),
    "completed": ("完成情况", "已完成", "本步已完成", "完成的修改", "变更清单"),
    "issues": ("当前仍未通过", "主要问题", "问题", "阻塞", "风险", "当前状态"),
    "verification": ("验证", "验证结果", "验收"),
    "next": ("下一步", "下一步建议", "下一步工作建议", "后续工作", "建议"),
}


def report_sections(final_text: Any, explicit_next: Any = "") -> dict[str, str]:
    text = str(final_text or "").strip()
    sections = {key: "" for key in _SECTION_NAMES}
    matches: list[tuple[int, int, str]] = []
    for number, line in enumerate(text.splitlines()):
        title = _heading_title(line)
        if not title:
            continue
        section = _section_for_title(title)
        if section:
            matches.append((number, len(line), section))

    lines = text.splitlines()
    if matches:
        first_line = matches[0][0]
        sections["conclusion"] = "\n".join(lines[:first_line]).strip()
        for index, (start, _length, section) in enumerate(matches):
            end = matches[index + 1][0] if index + 1 < len(matches) else len(lines)
            value = "\n".join(lines[start + 1:end]).strip()
            if value and not sections[section]:
                sections[section] = value
    elif text:
        sections["conclusion"] = text

    explicit_next_text = str(explicit_next or "").strip()
    if explicit_next_text and explicit_next_text not in {"无", "none", "None"}:
        sections["next"] = explicit_next_text
    return sections


def _heading_title(line: str) -> str:
    value = line.strip()
    markdown = re.match(r"^#{1,6}\s+(.+)$", value)
    bold = re.match(r"^\*{1,2}(.+?)\*{1,2}\s*:?[：:]?$", value)
    if markdown:
        return markdown.group(1).strip(" ：:")
    if bold:
        return bold.group(1).strip(" ：:")
    plain = value.strip(" ：:")
    if len(plain) <= 30 and _section_for_title(plain) and not re.match(r"^(?:[-+*]|\d+[.)、])\s*", plain):
        return plain
    return ""


def _section_for_title(title: str) -> str | None:
    normalized = title.lower()
    for section, names in _SECTION_NAMES.items():
        if any(name.lower() in normalized for name in names):
            return section
    return None
