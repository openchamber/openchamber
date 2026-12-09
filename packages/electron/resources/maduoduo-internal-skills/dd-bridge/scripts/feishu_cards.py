#!/usr/bin/env python3
"""Feishu card builders for the 码多多 controller."""

from __future__ import annotations

import re
import time
from typing import Any

from bridge_config import env
from report_summary import report_sections


def card_actions_enabled() -> bool:
    return env("FEISHU_CARD_ACTIONS_ENABLED", "false").strip().lower() in {"1", "true", "yes", "on"}


def button(text: str, command: str, style: str = "default") -> dict[str, Any]:
    return {
        "tag": "button",
        "text": {"tag": "plain_text", "content": text},
        "type": style,
        "value": {"command": command},
    }


def value_button(text: str, value: dict[str, Any], style: str = "default") -> dict[str, Any]:
    return {
        "tag": "button",
        "text": {"tag": "plain_text", "content": text},
        "type": style,
        "value": value,
    }


def note(text: str) -> dict[str, Any]:
    return {"tag": "note", "elements": [{"tag": "plain_text", "content": text}]}


def div_md(text: str) -> dict[str, Any]:
    return {"tag": "div", "text": {"tag": "lark_md", "content": text}}


def actions(items: list[dict[str, Any]]) -> dict[str, Any]:
    return {"tag": "action", "actions": items}


def base_card(title: str, elements: list[dict[str, Any]], color: str = "blue") -> dict[str, Any]:
    return {
        "config": {"wide_screen_mode": True},
        "header": {"template": color, "title": {"tag": "plain_text", "content": title}},
        "elements": elements,
    }


def help_card() -> dict[str, Any]:
    elements = [
        div_md("**常用命令**\n`/dd ls` 列出码多多\n`/dd 1` 选择默认Session\n`/dd cur` 查看当前\n`/dd 1 ok` 同意继续\n`/dd 1 sum` 查看摘要\n`/dd 1 tail` 查看最终结果\n`/dd 1 tail 3` 查看最近 3 条\n`/dd 1 tail full` 查看受限尾段"),
        div_md("**中文示例**\n`码多多1，同意继续`\n`码多多1，汇报进展`\n`码多多1，继续实现刚才的方案，完成后汇报`"),
        note("/dd compact 走 Server API 原生压缩；模型切换请用 /dd 1 models <模型名>。"),
        note("当前按钮点击执行默认关闭，避免未配置卡片交互回调时报错。请复制命令发送。"),
    ]
    if card_actions_enabled():
        elements.insert(1, actions([
            button("列出码多多", "/dd ls", "primary"),
            button("查看当前", "/dd cur"),
            button("等待确认", "/dd pending"),
        ]))
    return base_card(
        "码多多控制器",
        elements,
    )


def sessions_card(sessions: list[dict[str, Any]], full: bool = False, sources: dict[str, Any] | None = None) -> dict[str, Any]:
    elements: list[dict[str, Any]] = []
    if not sessions:
        elements.append(div_md("未发现码多多 session。"))
    visible_sessions = sessions[:10]
    elements.append(div_md("**最近更新的顶层 Session**"))
    for session in visible_sessions:
        index = session.get("display_index")
        name = session.get("name") or session.get("session_id")
        if session.get("is_default_session"):
            name = f"{name}（当前默认）"
        status = session.get("status", "unknown")
        mode = session.get("mode", "unknown")
        updated = session.get("last_activity", "unknown")
        detail_lines = [f"{mode} / {status} / {updated}"]
        if session.get("workspace") and session.get("workspace") != "unknown":
            detail_lines.append(f"workspace：`{session.get('workspace')}`")
        if full and session.get("model"):
            detail_lines.append(f"model：`{session.get('model')}`")
        if full and session.get("model_override"):
            detail_lines.append(f"override：`{session.get('model_override')}`")
        context_state = str(session.get("context_state") or "unavailable")
        if context_state in {"available", "empty"} and session.get("context_usage_percent") is not None:
            detail_lines.append(f"context：`{session.get('context_used_tokens', 'unknown')}` / `{session.get('context_limit_tokens', 'unknown')}` (`{session.get('context_usage_percent')}%`)")
        elif context_state == "calculating":
            detail_lines.append("context：`计算中`")
        elif full:
            detail_lines.append("context：`暂不可用`")
        if full and session.get("last_user_message"):
            detail_lines.append(f"最近用户：{str(session.get('last_user_message'))[:120]}")
        elements.append(div_md(f"**{index}. {name}**\n" + "\n".join(detail_lines)))
        elements.append(div_md(f"`/dd {index}` 设为默认    `/dd {index} ok` 同意继续    `/dd {index} sum` 摘要    `/dd {index} tail` 最近输出"))
        if card_actions_enabled():
            session_id = str(session.get("session_id") or "")
            elements.append(actions([
                button("设为默认", f"/dd session {session_id}", "primary"),
                button("同意继续", f"/dd session {session_id} ok"),
                button("摘要", f"/dd session {session_id} sum"),
                button("最近输出", f"/dd session {session_id} tail"),
            ]))
    source_counts = sources or {}
    source_labels = {"desktop": "码多多 Desktop", "server_api": "码多多 Server API", "cli": "CLI 回退", "combined": "多工作区联合发现"}
    active_source = str(source_counts.get("active_source") or "unknown")
    fallback = f"；已降级：{source_counts.get('fallback_reason')}" if source_counts.get("fallback_used") else ""
    generated_at = int(source_counts.get("generated_at") or time.time())
    generated_text = time.strftime("%H:%M:%S", time.localtime(generated_at))
    directory_count = int(source_counts.get("directory_count") or 0)
    directory_text = f"；工作区 {directory_count} 个" if directory_count else ""
    elements.append(note(f"会话来源：{source_labels.get(active_source, active_source)}{directory_text}；显示 {source_counts.get('shown', 0)} / {source_counts.get('total', 0)}；排序：最近更新时间{fallback}；刷新 {generated_text}。recent 仅表示最近活跃，不代表窗口仍打开。"))
    return base_card("码多多列表", elements)


def _context_label(session: dict[str, Any]) -> str:
    state = str(session.get("context_state") or "unavailable")
    if state == "calculating":
        return "计算中"
    if state == "unavailable":
        return "暂不可用"
    if state == "empty":
        return f"0 / {session.get('context_limit_tokens', 'unknown')} (0.0%) · 空白"
    return f"{session.get('context_used_tokens', 'unknown')} / {session.get('context_limit_tokens', 'unknown')} ({session.get('context_usage_percent', 'unknown')}%)"


def sent_card(text: str) -> dict[str, Any]:
    return base_card("码多多控制器", [div_md("**已发送**"), div_md(f"```\n{text[:1200]}\n```")], "green")


def status_card(result: dict[str, Any]) -> dict[str, Any]:
    services = result.get("services") if isinstance(result.get("services"), dict) else {}
    server_api = result.get("server_api") if isinstance(result.get("server_api"), dict) else {}
    default_session = result.get("default_session") if isinstance(result.get("default_session"), dict) else {}

    def service_line(key: str, label: str) -> str:
        item = services.get(key) if isinstance(services.get(key), dict) else {}
        task = item.get("task") if isinstance(item.get("task"), dict) else {}
        mark = "正常" if item.get("online") else "异常"
        return f"{label}：`{mark}` / task `{task.get('state', 'unknown')}`"

    elements = [
        div_md(
            "**运行状态**\n"
            + service_line("controller", "Controller")
            + "\n"
            + service_line("opencode_server", "Server API")
        ),
        div_md(
            "**码多多**\n"
            f"Server：`{'可用' if server_api.get('available') else '不可用'}` `{server_api.get('url') or ''}`\n"
            f"版本：`{services.get('opencode_server', {}).get('version', 'unknown') if isinstance(services.get('opencode_server'), dict) else 'unknown'}`\n"
            f"可用模型：`{result.get('models_count', 'unknown')}`\n"
            f"Session 数量：`{result.get('sessions_count', 'unknown')}`"
        ),
        div_md(
            "**任务超时**\n"
            f"Adapter：`{result.get('adapter_timeout_seconds') or 'unknown'} 秒`\n"
            f"Event：`{result.get('event_timeout_seconds') or 'unknown'} 秒`\n"
            f"Server：`{result.get('server_timeout_seconds') or 'unknown'} 秒`"
        ),
        div_md(
            "**默认Session**\n"
            f"标题：`{default_session.get('name') or 'unknown'}`\n"
            f"Session ID: `{result.get('default_session_id') or '未选择'}`\n"
            f"上下文：`{_context_label(default_session)}`\n"
            f"覆盖模型：`{result.get('default_model_override') or '未设置'}`"
        ),
    ]
    log_lines = []
    for key, label in (("controller", "Controller"), ("opencode_server", "Server API")):
        item = services.get(key) if isinstance(services.get(key), dict) else {}
        log_lines.append(f"{label}：`{item.get('log_age_seconds', 'unknown')} 秒前`")
    elements.append(div_md("**日志更新时间**\n" + "\n".join(log_lines)))
    elements.append(note("常用：`/dd ls` `/dd cur` `/dd hot` `/dd 1 compact`"))
    all_online = all(bool((services.get(key) or {}).get("online")) for key in ("controller", "opencode_server"))
    return base_card("码多多状态", elements, "green" if all_online else "orange")


def compact_card(result: dict[str, Any]) -> dict[str, Any]:
    if result.get("no_op"):
        return base_card(
            "码多多无需压缩",
            [
                div_md(f"**无需压缩**\nSession ID: `{result.get('session_id')}`\n当前 Session 已为空，无需执行压缩。"),
                note(str(result.get("note") or "No compression is needed.")),
            ],
            "blue",
        )
    before = result.get("before_context") if isinstance(result.get("before_context"), dict) else {}
    after = result.get("after_context") if isinstance(result.get("after_context"), dict) else {}
    savings = _compact_savings(before, after)
    elements = [
        div_md(
            "**压缩完成**\n"
            f"Session ID: `{result.get('session_id')}`\n"
            f"方式：`{result.get('method', 'unknown')}`\n"
            f"模型：`{result.get('providerID', 'unknown')}/{result.get('modelID', 'unknown')}`"
        ),
        div_md(
            "**上下文变化**\n"
            f"压缩前：`{before.get('used_tokens', 'unknown')}` / `{before.get('limit_tokens', 'unknown')}` (`{before.get('usage_percent', 'unknown')}%`)\n"
            f"压缩后：`{after.get('used_tokens', 'unknown')}` / `{after.get('limit_tokens', 'unknown')}` (`{after.get('usage_percent', 'unknown')}%`)\n"
            f"节省：`{savings}`"
        ),
        note("后续可用 `/dd hot` 查看上下文风险，或 `/dd 1 rollover` 换舱。"),
    ]
    return base_card("码多多压缩完成", elements, "green")


def path_authorization_card(request: dict[str, Any]) -> dict[str, Any]:
    request_id = str(request.get("request_id") or "")
    lines = []
    for info in request.get("paths", [])[:6]:
        if not isinstance(info, dict):
            continue
        lines.append(
            f"`{info.get('path')}`\n"
            f"存在：`{info.get('exists')}`  可读：`{info.get('readable')}`  工作区内：`{info.get('workspace_path')}`  敏感：`{info.get('sensitive')}`"
        )
    elements = [
        div_md("**任务暂停：需要路径授权**\n检测到任务引用了工作区外或受限路径。无头模式不能弹出本机授权窗口，请在飞书中选择处理方式。"),
        div_md("**路径检测**\n" + "\n\n".join(lines)),
        actions([
            value_button("允许本次只读并继续", {"bridge_action": "allow_read_once", "request_id": request_id}, "primary"),
            value_button("复制到工作区并继续", {"bridge_action": "copy_to_workspace", "request_id": request_id}),
            value_button("拒绝", {"bridge_action": "deny_access", "request_id": request_id}, "danger"),
            value_button("查看状态", {"bridge_action": "show_path_status", "request_id": request_id}),
        ]),
        note(f"request_id={request_id}；授权请求 2 小时内有效且只能继续一次。复制仅支持普通文件（单文件 20 MB、最多 20 个、合计 50 MB）；敏感路径不会被授权。"),
    ]
    return base_card("码多多路径授权", elements, "orange")


def permission_approval_card(approval: dict[str, Any]) -> dict[str, Any]:
    approval_id = str(approval.get("approval_id") or "")
    permission = str(approval.get("permission") or "unknown")
    session_id = str(approval.get("session_id") or "")
    session_name = str(approval.get("session_name") or "")
    session_line = f"{session_name}（`{session_id}`）" if session_name else f"`{session_id}`"
    pattern_lines = [f"`{item}`" for item in (approval.get("patterns") or [])[:6]] or ["(无路径参数)"]
    metadata = str(approval.get("metadata_preview") or "")
    elements = [
        div_md(
            "**任务暂停：需要权限审批**\n"
            f"Session：{session_line}\n"
            f"权限类型：`{permission}`\n"
            "无头执行不能弹出本机授权窗口，请在飞书中选择处理方式。"
        ),
        div_md("**请求对象**\n" + "\n".join(pattern_lines)),
    ]
    if metadata:
        elements.append(div_md(f"**元数据预览**\n```\n{metadata}\n```"))
    expires_at = int(approval.get("expires_at") or 0)
    remain_minutes = max(0, (expires_at - int(time.time())) // 60)
    if card_actions_enabled():
        elements.append(actions([
            value_button("允许本次", {"bridge_action": "permission_allow_once", "approval_id": approval_id}, "primary"),
            value_button("始终允许", {"bridge_action": "permission_always", "approval_id": approval_id}),
            value_button("拒绝", {"bridge_action": "permission_reject", "approval_id": approval_id}, "danger"),
        ]))
    else:
        elements.append(div_md("当前未启用卡片按钮（`FEISHU_CARD_ACTIONS_ENABLED=false`），该请求将按 fail-closed 自动拒绝。"))
    elements.append(note(f"approval_id={approval_id}；约 {remain_minutes} 分钟内有效且只能审批一次；超时自动拒绝；敏感路径不提供批准选项。"))
    return base_card("码多多权限审批", elements, "orange")


def pending_card(result: dict[str, Any]) -> dict[str, Any]:
    approvals = result.get("pending_approvals") if isinstance(result.get("pending_approvals"), list) else []
    foreign = result.get("server_permission_requests") if isinstance(result.get("server_permission_requests"), list) else []
    elements: list[dict[str, Any]] = [div_md("**等待中的权限审批**")]
    if not approvals and not foreign:
        elements.append(div_md("当前没有等待确认的权限审批。"))
    for approval in approvals[:8]:
        session_id = str(approval.get("session_id") or "")
        permission = str(approval.get("permission") or "unknown")
        expires_at = int(approval.get("expires_at") or 0)
        remain_minutes = max(0, (expires_at - int(time.time())) // 60)
        patterns = "、".join(str(item) for item in (approval.get("patterns") or [])[:2]) or "(无路径参数)"
        elements.append(div_md(
            f"`{approval.get('approval_id')}`\n"
            f"权限：`{permission}`；Session：`{session_id}`\n"
            f"对象：{patterns}\n剩余约 {remain_minutes} 分钟"
        ))
    if foreign:
        lines = []
        for item in foreign[:8]:
            lines.append(f"`{item.get('id')}` | `{item.get('permission')}` | session `{item.get('sessionID')}`")
        elements.append(div_md("**Server 侧其他等待项**（非本控制器发起）\n" + "\n".join(lines)))
    note_text = "来源：桥审批状态 + 码多多 Server API GET /permission；无法判定的来源不会列出。"
    if result.get("server_unreachable"):
        note_text = "码多多 Server API 当前不可达，仅列出桥审批状态；其余 fail-closed。"
    elements.append(note(note_text))
    return base_card("码多多等待确认", elements, "orange")


def run_report_card(result: dict[str, Any]) -> dict[str, Any]:
    report = result.get("run_report") if isinstance(result.get("run_report"), dict) else {}
    context = report.get("context") if isinstance(report.get("context"), dict) else {}
    tokens = report.get("tokens") if isinstance(report.get("tokens"), dict) else {}
    status = report.get("status", "unknown")
    sections = report_sections(report.get("final_text"), _next_step_text(result, report))
    execution_log = _safe_report_text(report.get("execution_log_preview") or "")
    stderr = report.get("stderr_preview") or ""
    model_lines = []
    if report.get("model"):
        model_lines.append(f"实际模型：`{report.get('model')}`")
    if result.get("model_override"):
        model_lines.append(f"覆盖模型：`{result.get('model_override')}`")
    model_text = "\n" + "\n".join(model_lines) if model_lines else ""
    elements = [
        div_md(f"**执行报告**\n状态：`{status}`\nFinish：`{report.get('finish', 'unknown')}`\n耗时：`{report.get('elapsed_seconds', 'unknown')} 秒`{model_text}"),
    ]
    labels = (("下一步建议", "next", 1800), ("相关风险", "issues", 700)) if result.get("next_steps_only") else (("结论", "conclusion", 900), ("已完成/当前进展", "completed", 1000), ("问题/风险", "issues", 800), ("验证", "verification", 700), ("下一步建议", "next", 1000))
    for label, key, limit in labels:
        value = _safe_report_text(sections.get(key, ""))
        if value:
            elements.append(div_md(f"**{label}**\n```\n{value[:limit]}\n```"))
    elements.append(div_md(f"**上下文**\n已用：`{context.get('used_tokens', 'unknown')}` / `{context.get('limit_tokens', 'unknown')}`\n占用：`{context.get('usage_percent', 'unknown')}%`\n来源：`{context.get('source', 'unknown')}`"))
    if tokens:
        elements.append(div_md(f"**Token 明细**\ninput `{tokens.get('input', 'unknown')}` / output `{tokens.get('output', 'unknown')}` / reasoning `{tokens.get('reasoning', 'unknown')}`"))
    if execution_log:
        elements.append(div_md(f"**执行日志摘要**\n```\n{str(execution_log)[:1200]}\n```"))
    if stderr:
        elements.append(div_md(f"**错误/阻塞信息**\n```\n{str(stderr)[:1200]}\n```"))
    color = "green" if status == "completed" else "red" if status == "failed" else "orange"
    return base_card("码多多执行报告", elements, color)


def _safe_report_text(value: Any) -> str:
    text = str(value)
    return re.sub(r"\[([^\]]+)\]\(([A-Za-z]:[\\/][^)]+)\)", r"\1（本地文件：\2）", text)


def _next_step_text(result: dict[str, Any], report: dict[str, Any]) -> str:
    for source in (report, result):
        for key in ("next_step", "next_steps", "next_suggestion", "next_suggestions", "suggest", "suggestions"):
            value = source.get(key)
            if isinstance(value, list):
                items = [str(item).strip() for item in value if str(item).strip()]
                if items:
                    return "\n".join(items)
            if isinstance(value, str) and value.strip():
                return value.strip()
    return "无"


def _compact_savings(before: dict[str, Any], after: dict[str, Any]) -> str:
    try:
        before_used = float(str(before.get("used_tokens")))
        after_used = float(str(after.get("used_tokens")))
    except (TypeError, ValueError):
        return "unknown"
    saved = max(0, before_used - after_used)
    try:
        before_percent = float(str(before.get("usage_percent")))
        after_percent = float(str(after.get("usage_percent")))
        return f"{int(saved)} tokens，降低 {round(max(0, before_percent - after_percent), 2)} 个百分点"
    except (TypeError, ValueError):
        return f"{int(saved)} tokens"


def error_card(error: str, suggestions: list[str] | None = None) -> dict[str, Any]:
    elements = [div_md(f"**处理失败**\n{error}")]
    if suggestions:
        elements.append(div_md("**建议命令**\n" + "\n".join(f"`{item}`" for item in suggestions)))
    return base_card("码多多控制器", elements, "red")
