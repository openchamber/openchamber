#!/usr/bin/env python3
"""Feishu long-connection client for the dedicated /dd 码多多 controller."""

from __future__ import annotations

import json
import logging
import os
import platform
import re
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
from typing import Any


FEISHU_DIRECT_HOSTS = "open.feishu.cn,.feishu.cn,open.larksuite.com,.larksuite.com"


def force_feishu_direct() -> None:
    for name in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"):
        os.environ.pop(name, None)
    current = os.environ.get("NO_PROXY") or os.environ.get("no_proxy") or ""
    parts = [item.strip() for item in current.split(",") if item.strip()]
    for host in FEISHU_DIRECT_HOSTS.split(","):
        if host not in parts:
            parts.append(host)
    bypass = ",".join(parts)
    os.environ["NO_PROXY"] = bypass
    os.environ["no_proxy"] = bypass


force_feishu_direct()

import lark_oapi as lark
import lark_oapi.ws as lark_ws
from lark_oapi.api.im.v1 import P2ImMessageReceiveV1
from lark_oapi.event.callback.model.p2_card_action_trigger import CallBackToast, P2CardActionTrigger, P2CardActionTriggerResponse

from bridge_config import env, load_config, print_json, redact
from dd_feishu_state import detect_state
from dd_command_router import MODEL_SWITCH_PREFIXES, _file_command, explicit_file_request_path, format_reply, route
from feishu_cards import compact_card, error_card, help_card, path_authorization_card, pending_card, permission_approval_card, run_report_card, sent_card, sessions_card, status_card
from feishu_client import add_message_reaction, deliver_file, reply_card, reply_text, send_card, send_text
from path_authorization import allow_request_once, claim_request_continuation, copy_request_to_workspace, deny_request, extract_paths, finalize_request, get_request, preflight
from state_store import update_json

import server_permission

import opencode_control_adapter


logging.getLogger("lark").setLevel(logging.WARNING)
logging.getLogger("lark_oapi").setLevel(logging.WARNING)


SEEN_LOCK = threading.Lock()
SEEN_EVENTS: dict[str, float] = {}
SEEN_LOADED = False
SEEN_LIMIT = 1024
FALLBACK_SEEN_SECONDS = 30
SEEN_SECONDS = 3600
FEISHU_HTTP_LOCK = threading.RLock()
WORK_EXECUTOR = ThreadPoolExecutor(max_workers=4, thread_name_prefix="dd-bridge-work")
CONTROL_EXECUTOR = ThreadPoolExecutor(max_workers=1, thread_name_prefix="dd-bridge-control")


def state_dir() -> Path:
    path = Path(load_config()["bridge"]["state_dir"]).expanduser() / "long-connection"
    path.mkdir(parents=True, exist_ok=True)
    return path


def event_log_path() -> Path:
    return state_dir() / "events.log"


def seen_path() -> Path:
    return state_dir() / "seen_events.json"


def status_path() -> Path:
    return state_dir() / "status.json"


def pid_path() -> Path:
    return state_dir() / "dd-controller.pid"


def log_line(message: str) -> None:
    try:
        print(message)
    except UnicodeEncodeError:
        print(message.encode("utf-8", errors="replace").decode("utf-8", errors="replace"))
    try:
        path = event_log_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as handle:
            handle.write(message + "\n")
    except OSError:
        pass


def update_status(**values: Any) -> None:
    path = status_path()

    def apply(data: dict[str, Any]) -> dict[str, Any]:
        data.update(values)
        data["updated_at"] = int(time.time())
        return redact(data)

    update_json(path, dict, apply, validator=lambda data: isinstance(data, dict))


def heartbeat_interval_seconds() -> int:
    try:
        return max(1, int(env("DD_BRIDGE_HEARTBEAT_INTERVAL_SECONDS", "15") or "15"))
    except ValueError:
        return 15


def heartbeat_executor(stop: threading.Event) -> None:
    while not stop.is_set():
        update_status(heartbeat_at=int(time.time()), controller_pid=os.getpid())
        stop.wait(heartbeat_interval_seconds())


def load_seen_events_locked() -> None:
    global SEEN_LOADED
    if SEEN_LOADED:
        return
    try:
        data = json.loads(seen_path().read_text(encoding="utf-8"))
        if isinstance(data, dict):
            for key, value in data.items():
                if isinstance(key, str) and isinstance(value, (int, float)):
                    SEEN_EVENTS[key] = float(value)
    except (OSError, json.JSONDecodeError):
        pass
    SEEN_LOADED = True


def save_seen_events_locked() -> None:
    try:
        seen_path().write_text(json.dumps(SEEN_EVENTS, ensure_ascii=True, indent=2), encoding="utf-8")
    except OSError:
        pass


def remember_event(key: str) -> bool:
    now = time.time()
    with SEEN_LOCK:
        load_seen_events_locked()
        for item_key, seen_at in list(SEEN_EVENTS.items()):
            retention = FALLBACK_SEEN_SECONDS if item_key.startswith("fallback:") else SEEN_SECONDS
            if now - seen_at > retention:
                SEEN_EVENTS.pop(item_key, None)
        if key in SEEN_EVENTS:
            return False
        if len(SEEN_EVENTS) >= SEEN_LIMIT:
            oldest = min(SEEN_EVENTS, key=SEEN_EVENTS.get)
            SEEN_EVENTS.pop(oldest, None)
        SEEN_EVENTS[key] = now
        save_seen_events_locked()
        return True


def event_key(event: dict[str, str]) -> str:
    if event.get("message_id"):
        return "message:" + event["message_id"]
    if event.get("event_id"):
        return "event:" + event["event_id"]
    timestamp = event.get("message_create_time") or event.get("event_create_time") or event.get("message_update_time")
    identity = "\n".join((event.get("open_id", ""), event.get("chat_id", ""), event.get("message_type", ""), event.get("text", "")))
    digest = sha256(identity.encode("utf-8", errors="replace")).hexdigest()
    if timestamp:
        return f"timestamp:{timestamp}:{digest}"
    return "fallback:" + digest


def parse_text_content(content: str | None) -> str:
    if not content:
        return ""
    try:
        data = json.loads(content)
    except json.JSONDecodeError:
        return content
    if isinstance(data, dict):
        text = data.get("text")
        if isinstance(text, str):
            return text.strip()
        extracted: list[str] = []

        def walk(value: Any) -> None:
            if isinstance(value, dict):
                item_text = value.get("text")
                if isinstance(item_text, str):
                    extracted.append(item_text)
                for item in value.values():
                    walk(item)
            elif isinstance(value, list):
                for item in value:
                    walk(item)

        walk(data.get("content"))
        if extracted:
            return "\n".join(part.strip() for part in extracted if part.strip()).strip()
    return content


def extract_event(data: P2ImMessageReceiveV1) -> dict[str, str]:
    event = data.event
    sender = event.sender if event else None
    message = event.message if event else None
    sender_id = sender.sender_id if sender else None
    header = getattr(data, "header", None)
    return {
        "open_id": getattr(sender_id, "open_id", "") or "",
        "user_id": getattr(sender_id, "user_id", "") or "",
        "union_id": getattr(sender_id, "union_id", "") or "",
        "chat_id": getattr(message, "chat_id", "") or "",
        "message_id": getattr(message, "message_id", "") or "",
        "message_type": getattr(message, "message_type", "") or "",
        "event_id": getattr(header, "event_id", "") or getattr(event, "event_id", "") or "",
        "event_create_time": str(getattr(header, "create_time", "") or getattr(event, "create_time", "") or ""),
        "message_create_time": str(getattr(message, "create_time", "") or ""),
        "message_update_time": str(getattr(message, "update_time", "") or ""),
        "text": parse_text_content(getattr(message, "content", "") or ""),
    }


def is_allowed(event: dict[str, str]) -> tuple[bool, str]:
    config = load_config()
    allowed_open_ids = config["feishu"]["allowed_open_ids"]
    allowed_chat_ids = config["feishu"]["allowed_chat_ids"]
    if config["bridge"]["mode"] == "open" and not allowed_open_ids:
        return False, "FEISHU_ALLOWED_OPEN_IDS is required in open mode"
    if allowed_open_ids and event["open_id"] not in allowed_open_ids:
        return False, "open_id not allowed"
    if allowed_chat_ids and event["chat_id"] not in allowed_chat_ids:
        return False, "chat_id not allowed"
    return True, ""


def feishu_http_call(function: Any, *args: Any, **kwargs: Any) -> dict[str, Any]:
    with FEISHU_HTTP_LOCK:
        return function(*args, **kwargs)


def deliver_reply(event: dict[str, str], text: str) -> dict[str, Any]:
    if event.get("message_id"):
        return feishu_http_call(reply_text, event["message_id"], text)
    if event.get("chat_id"):
        return feishu_http_call(send_text, "chat_id", event["chat_id"], text)
    return {"ok": False, "error": "missing message_id and chat_id"}


def deliver_card(event: dict[str, str], card: dict[str, Any]) -> dict[str, Any]:
    if event.get("message_id"):
        return feishu_http_call(reply_card, event["message_id"], card)
    if event.get("chat_id"):
        return feishu_http_call(send_card, "chat_id", event["chat_id"], card)
    return {"ok": False, "error": "missing message_id and chat_id"}


def deliver_received_reaction(event: dict[str, str]) -> dict[str, Any]:
    message_id = event.get("message_id")
    if not message_id:
        return {"ok": False, "error": "missing message_id"}
    emoji_type = env("DD_BRIDGE_RECEIVED_REACTION_EMOJI", "OK") or "OK"
    return feishu_http_call(add_message_reaction, message_id, emoji_type)


def record_received_reaction(event: dict[str, str]) -> None:
    received_reaction = deliver_received_reaction(event)
    update_status(last_received_reaction_at=int(time.time()), last_received_reaction=received_reaction)
    if not received_reaction.get("ok"):
        log_line("Feishu received reaction failed:")
        log_line(json.dumps(received_reaction, ensure_ascii=False))


def card_for_result(result: dict[str, Any]) -> dict[str, Any] | None:
    if result.get("commands"):
        return help_card()
    if result.get("action") == "pending":
        return pending_card(result)
    if isinstance(result.get("sessions"), list):
        sessions = result.get("sessions")
        sources = result.get("session_sources") if isinstance(result.get("session_sources"), dict) else {}
        return sessions_card(sessions if isinstance(sessions, list) else [], full=bool(result.get("full")), sources=sources)
    if result.get("controller") == "dd":
        return status_card(result)
    if result.get("action") == "compact_session" and result.get("ok"):
        return compact_card(result)
    if result.get("run_report"):
        return run_report_card(result)
    if result.get("sent"):
        return sent_card(str(result.get("sent")))
    if result.get("ok") is False:
        suggestions = result.get("suggest")
        error = str(result.get("error", "unknown error"))
        if result.get("detail"):
            error = error + "\n\n" + str(result.get("detail"))
        return error_card(error, suggestions if isinstance(suggestions, list) else None)
    return None


def image_attachment_for_result(text: str, result: dict[str, Any]) -> dict[str, Any] | None:
    normalized = re_space(text).lower()
    image_request = r"(?:截图|截屏|屏幕截图|图片|截(?:一张|个)?图|image|screenshot)"
    send_request = r"(?:发|发送|给我|send)"
    wants_image = bool(re.search(rf"{image_request}.*{send_request}|{send_request}.*{image_request}|(?:发图|把图发给我)", normalized))
    if not wants_image:
        return None
    report = result.get("run_report") if isinstance(result.get("run_report"), dict) else {}
    sources = [
        report.get("final_text"),
        report.get("execution_log_preview"),
        result.get("stdout"),
    ]
    seen: set[str] = set()
    rejected: dict[str, Any] | None = None
    for source in sources:
        for path in extract_paths(str(source or "")):
            key = path.casefold()
            if key in seen:
                continue
            seen.add(key)
            candidate = _file_command(path)
            if candidate.get("ok") and candidate.get("delivery_kind") == "image":
                return candidate
            if Path(path).suffix.lower() in {".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"}:
                rejected = {
                    "ok": False,
                    "candidate_path": path,
                    "error": candidate.get("error", "图片未通过发送安全检查"),
                }
    return rejected


def toast(content: str, type_: str = "info") -> P2CardActionTriggerResponse:
    response = P2CardActionTriggerResponse()
    response.toast = CallBackToast({"type": type_, "content": content})
    return response


def progress_initial_seconds() -> int:
    try:
        return max(1, int(env("DD_BRIDGE_PROGRESS_INITIAL_SECONDS", "5")))
    except ValueError:
        return 5


def progress_interval_seconds() -> int:
    try:
        return max(10, int(env("DD_BRIDGE_PROGRESS_INTERVAL_SECONDS", "180")))
    except ValueError:
        return 180


def format_progress_interval(seconds: int) -> str:
    if seconds % 60 == 0:
        return f"{seconds // 60}分钟"
    return f"{seconds}秒"


def should_report_progress(text: str) -> bool:
    normalized = re_space(text).lower()
    if normalized in {"hi", "hello"} or is_controller_restart_text(text) or is_stop_control_text(text):
        return False
    quick_session_actions = (
        r"sum|summary|tail(?:\s+(?:\d+|full))?|models(?:\s+.+)?|compact|/compact|build|plan|stop|pause|"
        r"new(?:\s+.+)?|cur|current|当前|当前会话|汇报|汇报进展|最近输出|压缩上下文|切到\s*build|切换\s*build|切到\s*plan|切换\s*plan|暂停|"
        r"(?:" + "|".join(MODEL_SWITCH_PREFIXES) + r"|用)\s*[A-Za-z0-9_.:/-]+"
    )
    quick_commands = {
        "/dd",
        "/dd help",
        "/dd status",
        "/dd ls",
        "/dd ls full",
        "/dd ls --full",
        "/dd cur",
        "/dd pending",
        "/dd hot",
        "/dd risk",
        "/dd default",
        "/dd exit",
        "/dd clear",
        "/dd default clear",
        "/dd default exit",
        "/dd compact",
        "/dd /compact",
        "新建一个码多多",
        "新建码多多",
        "exit",
        "clear",
        "compact",
        "/compact",
        "cur",
        "current",
        "当前",
        "当前会话",
        "压缩上下文",
    }
    if normalized in quick_commands:
        return False
    if re.fullmatch(r"/dd\s+\d+", normalized):
        return False
    if re.fullmatch(r"/dd\s+new(?:\s+.+)?", normalized):
        return False
    if re.fullmatch(r"/dd\s+file(?:\s+.+)?", normalized):
        return False
    if re.fullmatch(rf"/dd\s+\d+\s+({quick_session_actions})", normalized):
        return False
    natural_target = re.fullmatch(r"码多多\s*\d+\s*[，,\s]*(.*)", normalized)
    if natural_target and re.fullmatch(rf"({quick_session_actions})", natural_target.group(1).strip()):
        return False
    if re.fullmatch(r"(新建一个码多多|新建码多多)(\s+.+)?", normalized):
        return False
    if re.fullmatch(r"(cur|current|当前|当前会话|汇报|汇报进展|最近输出|压缩上下文|切到\s*build|切换\s*build|切到\s*plan|切换\s*plan|暂停)", normalized):
        return False
    if re.fullmatch(r"(切换模型为|切到|换成|改为|用)\s*[A-Za-z0-9_.:/-]+", normalized):
        return False
    return True


def should_send_delayed_ack(text: str) -> bool:
    normalized = re_space(text).lower()
    slow_exact = {
        "/dd status",
        "/dd ls",
        "/dd ls full",
        "/dd ls --full",
        "/dd cur",
        "/dd hot",
        "/dd risk",
        "/dd default",
        "/dd new",
        "/dd compact",
        "/dd /compact",
        "cur",
        "current",
        "当前",
        "当前会话",
        "sum",
        "summary",
        "汇报",
        "汇报进展",
        "tail",
        "最近输出",
        "compact",
        "/compact",
        "压缩上下文",
    }
    if normalized in slow_exact:
        return True
    slow_session_actions = (
        r"sum|summary|tail(?:\s+(?:\d+|full))?|models(?:\s+.+)?|compact|/compact|build|plan|pause|"
        r"new(?:\s+.+)?|cur|current|当前|当前会话|汇报|汇报进展|最近输出|压缩上下文|"
        r"切到\s*build|切换\s*build|切到\s*plan|切换\s*plan|暂停"
    )
    if re.fullmatch(r"/dd\s+\d+", normalized):
        return True
    if re.fullmatch(r"/dd\s+new(?:\s+.+)?", normalized):
        return True
    if re.fullmatch(rf"/dd\s+\d+\s+({slow_session_actions})", normalized):
        return True
    natural_target = re.fullmatch(r"码多多\s*\d+\s*[，,\s]*(.*)", normalized)
    if natural_target and re.fullmatch(rf"({slow_session_actions})", natural_target.group(1).strip()):
        return True
    if re.fullmatch(r"(新建一个码多多|新建码多多)(\s+.+)?", normalized):
        return True
    if re.fullmatch(r"tail\s+(?:\d+|full)", normalized):
        return True
    return False


def is_stop_control_text(text: str) -> bool:
    normalized = re_space(text).lower()
    compact = normalized.replace(" ", "")
    stop_aliases = {
        "stop",
        "cancel",
        "esc",
        "esc esc",
        "停止",
        "立刻停止",
        "中断",
        "中断当前执行",
        "取消",
        "取消当前执行",
    }
    compact_aliases = {"escesc", "按两次esc", "双esc", "esc两次"}
    if normalized in stop_aliases or compact in compact_aliases:
        return True
    target_match = re.fullmatch(r"/dd\s+\d+\s+(.+)", normalized)
    if target_match:
        action = target_match.group(1).strip()
        return action in stop_aliases or action.replace(" ", "") in compact_aliases
    return False


def hard_timeout_seconds() -> int:
    return timeout_env("DD_BRIDGE_EVENT_TIMEOUT_SECONDS", 3600, minimum=900)


def timeout_env(name: str, default: int, minimum: int = 3600) -> int:
    try:
        return max(minimum, int(env(name, str(default)) or str(default)))
    except ValueError:
        return default


def is_controller_restart_text(text: str) -> bool:
    normalized = re_space(text).lower()
    return normalized in {
        "重启控制器",
        "重启码多多控制器",
        "重启dd控制器",
        "restart controller",
        "restart dd controller",
    }


def re_space(text: str) -> str:
    return " ".join(text.strip().split())


def launch_controller_restart_monitor(event: dict[str, str]) -> dict[str, Any]:
    system = platform.system()
    if system == "Darwin":
        script = Path(__file__).parent / "macos" / "restart-dd-controller-async.sh"
        process = subprocess.Popen([str(script)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        return {"pid": process.pid, "script": str(script), "platform": system}
    if system == "Linux":
        script = Path(__file__).parent / "linux" / "restart-dd-controller-async.sh"
        process = subprocess.Popen([str(script)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        return {"pid": process.pid, "script": str(script), "platform": system}
    script = Path(__file__).with_name("restart_dd_controller_monitor.py")
    adapter = env("OPENCODE_CONTROL_ADAPTER", "cli") or "cli"
    allow_send = env("OPENCODE_CLI_ADAPTER_ALLOW_SEND", "false").strip().lower() in {"1", "true", "yes", "on"}
    context_window = env("OPENCODE_CONTEXT_LIMIT_TOKENS") or env("OPENCODE_CONTEXT_WINDOW") or "256000"
    args = [
        sys.executable,
        str(script),
        "--message-id",
        event.get("message_id", ""),
        "--chat-id",
        event.get("chat_id", ""),
        "--python",
        sys.executable,
        "--adapter",
        adapter,
        "--context-window",
        str(context_window),
        "--timeout",
        env("DD_BRIDGE_RESTART_CONFIRM_SECONDS", "12") or "12",
    ]
    if allow_send:
        args.append("--allow-send")
    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    process = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=creationflags)
    return {"pid": process.pid, "script": str(script), "adapter": adapter, "allow_send": allow_send, "context_window": context_window, "platform": system}


def progress_reporter(event: dict[str, str], done: threading.Event, started_at: float) -> None:
    if done.wait(progress_initial_seconds()):
        return
    count = 1
    while not done.is_set():
        elapsed = int(time.time() - started_at)
        interval = progress_interval_seconds()
        message = "\n".join([
            "[码多多控制器]",
            "",
            "已收到，仍在处理。",
            f"已耗时：{elapsed} 秒",
            f"最近指令：{event.get('text', '')[:80]}",
            "",
            f"我会在{format_progress_interval(interval)}后继续定时回报状态，请耐心等待。",
        ])
        delivery = deliver_reply(event, message)
        update_status(last_progress_at=int(time.time()), last_progress_delivery=delivery, last_progress_count=count, current_progress_count=count)
        count += 1
        if done.wait(interval):
            return


def delayed_ack_reporter(event: dict[str, str], done: threading.Event, started_at: float) -> None:
    if done.wait(progress_initial_seconds()):
        return
    elapsed = int(time.time() - started_at)
    message = "\n".join([
        "[码多多控制器]",
        "",
        "正在执行，请稍候...",
        f"已等待：{elapsed} 秒",
        "完成后我会发送最终结果，不会定时刷屏。",
    ])
    delivery = deliver_reply(event, message)
    update_status(last_ack_at=int(time.time()), last_ack_delivery=delivery, last_ack_text=event.get("text", ""), current_ack_sent=True)


def admit_event(event: dict[str, str]) -> bool:
    allowed, reason = is_allowed(event)
    if not allowed:
        log_line(f"Feishu event rejected: {reason}")
        update_status(connected=True, last_rejected=reason, last_message_at=int(time.time()))
        return False
    if event.get("message_type") != "text":
        message_type = event.get("message_type") or "missing"
        log_line(f"Feishu event ignored: unsupported message_type={message_type}")
        update_status(connected=True, last_ignored_message_type=message_type, last_message_at=int(time.time()))
        return False
    key = event_key(event)
    if not remember_event(key):
        log_line(f"Duplicate Feishu event skipped: {key}")
        return False
    return True


def handle_event(event: dict[str, str], admitted: bool = False) -> None:
    started_at = time.time()
    done = threading.Event()
    if not admitted and not admit_event(event):
        return
    text = event.get("text", "")
    try:
        auth_request = preflight(explicit_file_request_path(text) or text, event["open_id"], event["chat_id"], event.get("message_id", ""))
    except Exception as exc:  # noqa: BLE001
        delivery = deliver_reply(event, f"[码多多控制器]\n\n路径授权校验失败：{exc}")
        update_status(connected=True, processing=False, last_error=str(exc), last_delivery=delivery)
        return
    if auth_request:
        delivery = deliver_card(event, path_authorization_card(auth_request))
        elapsed = int(time.time() - started_at)
        update_status(connected=True, processing=False, last_message_at=int(time.time()), last_text=text, last_delivery=delivery, last_elapsed_seconds=elapsed, last_error=None, last_path_authorization_request=auth_request.get("request_id"))
        log_line("Feishu path authorization requested:")
        log_line(json.dumps({"request_id": auth_request.get("request_id"), "delivery": delivery}, ensure_ascii=False))
        return
    if should_report_progress(text):
        progress = threading.Thread(target=progress_reporter, args=(event, done, started_at), daemon=True)
        progress.start()
    elif should_send_delayed_ack(text):
        ack = threading.Thread(target=delayed_ack_reporter, args=(event, done, started_at), daemon=True)
        ack.start()
    log_line("Feishu long-connection message received:")
    log_line(json.dumps({"open_id": event["open_id"], "chat_id": event["chat_id"], "message_id": event["message_id"], "text": event["text"]}, ensure_ascii=False))
    stop_control = is_stop_control_text(text)
    if not stop_control:
        record_received_reaction(event)
    if is_controller_restart_text(event["text"]):
        if platform.system() == "Darwin":
            delivery = deliver_reply(event, "[码多多控制器]\n\nmacOS 请通过 LaunchAgent 脚本重启控制器：\nscripts/macos/start-dd-controller.sh\n\n然后发送 /dd status 查看状态。")
            update_status(connected=True, processing=False, last_message_at=int(time.time()), last_text=event["text"], last_delivery=delivery, last_error=None)
            done.set()
            return
        try:
            delivery = deliver_reply(event, "[码多多控制器]\n\n已收到重启控制器指令。\n我会立即返回，后台继续重启；稍后可发送 /dd status 查看状态。")
            launch = launch_controller_restart_monitor(event)
            update_status(connected=True, processing=False, last_message_at=int(time.time()), last_text=event["text"], last_delivery=delivery, last_error=None, restart_requested_at=int(time.time()), restart_launch=launch)
            log_line("Feishu controller restart launched:")
            log_line(json.dumps({"delivery": delivery, "launch": launch}, ensure_ascii=False))
        except Exception as exc:  # noqa: BLE001
            delivery = deliver_reply(event, f"[码多多控制器]\n\n重启控制器启动失败：{exc}")
            update_status(connected=True, processing=False, last_error=str(exc), last_delivery=delivery)
            log_line("Feishu controller restart failed:")
            log_line(json.dumps({"error": str(exc), "delivery": delivery}, ensure_ascii=False))
        finally:
            done.set()
        return
    try:
        update_status(
            connected=True,
            processing=True,
            processing_started_at=int(started_at),
            last_text=event["text"],
            current_ack_sent=False,
            current_progress_count=0,
            current_target_session_id=None,
            last_ack_at=None,
            last_ack_delivery=None,
            last_ack_text=None,
            last_progress_at=None,
            last_progress_delivery=None,
            last_progress_count=0,
        )
        result = route(event["text"], open_id=event["open_id"], chat_id=event["chat_id"])
        if stop_control:
            record_received_reaction(event)
        done.set()
        if result.get("action") == "send_file" and result.get("ok"):
            delivery_kind = result.get("delivery_kind", "file")
            label = "图片" if delivery_kind == "image" else "文件"
            deliver_reply(event, f"[码多多控制器]\n\n正在发送{label}：{result['file_name']}（{result['file_size_mb']} MB）...")
            delivery = feishu_http_call(deliver_file, event["chat_id"], result["file_path"], delivery_kind=delivery_kind)
            if delivery.get("ok"):
                deliver_reply(event, f"[码多多控制器]\n\n{label}已发送：{result['file_name']}")
            else:
                deliver_reply(event, f"[码多多控制器]\n\n{label}发送失败：{delivery.get('error', 'unknown')}")
        elif result.get("suppress_reply"):
            delivery = {"ok": True, "suppressed": True, "reason": "control_reply_suppressed"}
        else:
            card = card_for_result(result)
            if card:
                delivery = deliver_card(event, card)
                if not delivery.get("ok"):
                    delivery = deliver_reply(event, format_reply(result))
            else:
                delivery = deliver_reply(event, format_reply(result))
            attachment = image_attachment_for_result(event["text"], result)
            if attachment and attachment.get("ok") is False:
                deliver_reply(event, f"[码多多控制器]\n\n截图已生成，但未通过图片发送检查：{attachment.get('error', 'unknown')}\n路径：{attachment.get('candidate_path', 'unknown')}")
                delivery = {
                    "ok": False,
                    "report": delivery,
                    "image_error": attachment.get("error"),
                    "image_path": attachment.get("candidate_path"),
                }
            elif attachment:
                image_delivery = feishu_http_call(deliver_file, event["chat_id"], attachment["file_path"], delivery_kind="image")
                delivery = {
                    "ok": bool(delivery.get("ok")) and bool(image_delivery.get("ok")),
                    "report": delivery,
                    "image": image_delivery,
                    "image_path": attachment["file_path"],
                }
                if not image_delivery.get("ok"):
                    deliver_reply(event, f"[码多多控制器]\n\n截图已生成，但图片发送失败：{image_delivery.get('error', 'unknown')}")
        elapsed = int(time.time() - started_at)
        status_values: dict[str, Any] = {
            "connected": True,
            "processing": False,
            "last_message_at": int(time.time()),
            "last_text": event["text"],
            "last_delivery": delivery,
            "last_elapsed_seconds": elapsed,
            "last_error": None,
        }
        if result.get("ok") is not False:
            status_values.update(_success_status_values(event, result, elapsed))
        update_status(**status_values)
        log_line("Feishu /dd command handled:")
        log_line(json.dumps({"result_keys": sorted(result.keys()), "elapsed_seconds": elapsed, "delivery": delivery}, ensure_ascii=False))
    except Exception as exc:  # noqa: BLE001
        error_text = f"[码多多控制器]\n\n处理失败：{exc}"
        delivery = deliver_reply(event, error_text)
        update_status(connected=True, processing=False, last_error=str(exc), last_delivery=delivery)
        log_line("Feishu /dd command failed:")
        log_line(json.dumps({"error": str(exc), "delivery": delivery}, ensure_ascii=False))
    finally:
        done.set()


def _success_status_values(event: dict[str, str], result: dict[str, Any], elapsed: int) -> dict[str, Any]:
    values: dict[str, Any] = {
        "last_success_at": int(time.time()),
        "last_success_text": event.get("text", ""),
        "last_success_elapsed_seconds": elapsed,
        "last_success_session_id": result.get("target_session_id") or result.get("session_id") or result.get("new_session_id"),
        "last_success_finish": None,
        "last_success_status": None,
        "last_success_context": None,
        "last_command_session_id": result.get("target_session_id") or result.get("session_id") or result.get("new_session_id"),
        "last_delivery_session_id": result.get("target_session_id") or result.get("session_id") or result.get("new_session_id"),
        "current_target_session_id": result.get("target_session_id") or result.get("session_id") or result.get("new_session_id"),
        "last_task_session_id": None,
    }
    report = result.get("run_report") if isinstance(result.get("run_report"), dict) else None
    if report:
        context = report.get("context") if isinstance(report.get("context"), dict) else {}
        values.update({
            "last_success_finish": report.get("finish"),
            "last_success_status": report.get("status"),
            "last_success_context": context,
            "last_task_session_id": result.get("target_session_id") or result.get("session_id") or result.get("new_session_id"),
        })
    return values


def on_message(data: P2ImMessageReceiveV1) -> None:
    event = extract_event(data)
    if not admit_event(event):
        return
    executor = CONTROL_EXECUTOR if is_stop_control_text(event.get("text", "")) else WORK_EXECUTOR
    future = executor.submit(handle_event, event, True)

    def timeout_watch() -> None:
        try:
            future.result(timeout=hard_timeout_seconds())
        except TimeoutError:
            abort_results = opencode_control_adapter.cancel_all_active_runs(open_id=event.get("open_id", ""), chat_id=event.get("chat_id", ""))
            aborted = [item for item in abort_results if item.get("ok")]
            message = "\n".join([
                "[码多多控制器]",
                "",
                "当前任务仍在执行，已超过单次处理超时阈值，已尝试中止未完成任务。",
                f"阈值：{hard_timeout_seconds()} 秒",
                f"已中止：{len(aborted)} 个活动任务",
                "请稍后发送 /dd status 查看当前状态。",
            ])
            delivery = deliver_reply(event, message)
            update_status(processing_timeout=True, last_timeout_at=int(time.time()), last_timeout_delivery=delivery, timeout_abort=abort_results)
        except Exception:
            return

    threading.Thread(target=timeout_watch, daemon=True).start()


def extract_card_action(data: P2CardActionTrigger) -> dict[str, Any]:
    event = data.event
    operator = event.operator if event else None
    action = event.action if event else None
    context = event.context if event else None
    header = getattr(data, "header", None)
    return {
        "open_id": getattr(operator, "open_id", "") or "",
        "user_id": getattr(operator, "user_id", "") or "",
        "chat_id": getattr(context, "open_chat_id", "") or "",
        "message_id": getattr(context, "open_message_id", "") or "",
        "callback_id": getattr(header, "event_id", "") or getattr(event, "event_id", "") or "",
        "action_id": getattr(action, "action_id", "") or getattr(action, "id", "") or "",
        "event_create_time": str(getattr(header, "create_time", "") or getattr(event, "create_time", "") or ""),
        "value": getattr(action, "value", None) or {},
    }


def card_action_key(action_event: dict[str, Any]) -> str:
    if action_event.get("callback_id"):
        return "callback:" + str(action_event["callback_id"])
    identity = {
        "action_id": action_event.get("action_id"),
        "open_id": action_event.get("open_id"),
        "chat_id": action_event.get("chat_id"),
        "message_id": action_event.get("message_id"),
        "event_create_time": action_event.get("event_create_time"),
        "value": action_event.get("value"),
    }
    encoded = json.dumps(identity, ensure_ascii=False, sort_keys=True, separators=(",", ":"), default=str)
    return "callback:" + sha256(encoded.encode("utf-8", errors="replace")).hexdigest()


def deliver_card_action_result(action_event: dict[str, Any], result: dict[str, Any]) -> dict[str, Any]:
    card = card_for_result(result)
    event = {"message_id": str(action_event.get("message_id") or ""), "chat_id": str(action_event.get("chat_id") or "")}
    if card:
        delivery = deliver_card(event, card)
        if delivery.get("ok"):
            return delivery
    return deliver_reply(event, format_reply(result))


def continue_authorized_request(request: dict[str, Any], text: str | None = None, action_name: str = "allow_read_once") -> dict[str, Any]:
    request_id = str(request.get("request_id") or "")
    claimed = claim_request_continuation(request_id, action_name)
    if not claimed.get("ok"):
        return {"ok": False, "error": claimed.get("error", "authorization continuation rejected")}
    current = claimed["request"]
    send_text_value = str(claimed.get("text") or "")
    if text is not None and text != send_text_value:
        finalize_request(request_id, False, "continuation text mismatch")
        return {"ok": False, "error": "continuation text mismatch"}
    blocked = preflight(
        send_text_value,
        str(current.get("open_id") or ""),
        str(current.get("chat_id") or ""),
        str(current.get("message_id") or ""),
        create_request=False,
        authorization_request_id=request_id,
        continuation_nonce=str(claimed.get("continuation_nonce") or ""),
    )
    if blocked:
        error = "authorization preflight failed"
        finalize_request(request_id, False, error)
        return {"ok": False, "error": error, "preflight": blocked}
    try:
        result = route(send_text_value, open_id=str(current.get("open_id") or ""), chat_id=str(current.get("chat_id") or ""))
    except Exception as exc:
        finalize_request(request_id, False, str(exc))
        raise
    finalize_request(request_id, result.get("ok") is not False, str(result.get("error") or ""))
    action_event = {"message_id": current.get("message_id") or "", "chat_id": current.get("chat_id") or ""}
    delivery = deliver_card_action_result(action_event, result)
    return {"ok": result.get("ok") is not False, "result": result, "delivery": delivery}


def continue_authorized_request_async(request: dict[str, Any], text: str | None, action_name: str, request_id: str) -> None:
    try:
        feishu_http_call(send_text, "chat_id", str(request.get("chat_id") or ""), f"[码多多控制器]\n\n路径授权已确认，正在重新校验并继续任务。\nrequest_id：{request_id}\n动作：{action_name}")
        continue_result = continue_authorized_request(request, text=text, action_name=action_name)
        if not continue_result.get("ok"):
            feishu_http_call(send_text, "chat_id", str(request.get("chat_id") or ""), f"[码多多控制器]\n\n路径授权后未继续执行：{continue_result.get('error', '安全校验失败')}\nrequest_id：{request_id}")
        update_status(last_path_authorization_action=action_name, last_path_authorization_request=request_id, last_path_authorization_continue=continue_result)
        log_line("Feishu path authorization continued:")
        log_line(json.dumps({"request_id": request_id, "action": action_name, "continue_ok": continue_result.get("ok")}, ensure_ascii=False))
    except Exception as exc:  # noqa: BLE001
        update_status(last_path_authorization_action=action_name, last_path_authorization_request=request_id, last_path_authorization_error=str(exc))
        feishu_http_call(send_text, "chat_id", str(request.get("chat_id") or ""), f"[码多多控制器]\n\n路径授权后继续执行失败：{exc}\nrequest_id：{request_id}")
        log_line("Feishu path authorization continue failed:")
        log_line(json.dumps({"request_id": request_id, "action": action_name, "error": str(exc)}, ensure_ascii=False))


def _execute_permission_action(bridge_action: str, value: dict[str, Any], open_id: str, chat_id: str) -> None:
    approval_id = str(value.get("approval_id") or "")
    if not approval_id:
        return
    if bridge_action == "permission_status":
        approval = server_permission.get_approval(approval_id)
        if approval is not None:
            feishu_http_call(send_text, "chat_id", chat_id, "\n".join([
                "[码多多控制器]",
                "",
                f"权限审批：{approval_id}",
                f"状态：{approval.get('status', 'unknown')}",
                f"权限：{approval.get('permission', 'unknown')}",
                f"请求：{approval.get('permission_request_id')}",
            ]))
        return
    if bridge_action == "permission_reject":
        result = server_permission.reject_approval(approval_id, open_id, chat_id)
    else:
        mode = "always" if bridge_action == "permission_always" else "once"
        result = server_permission.allow_approval(approval_id, open_id, chat_id, mode=mode)
    if result.get("ok"):
        feishu_http_call(send_text, "chat_id", chat_id, f"[码多多控制器]\n\n权限审批已受理（{bridge_action}），任务将继续。\napproval_id：{approval_id}")
        update_status(last_permission_approval_action=bridge_action, last_permission_approval_id=approval_id)
    else:
        feishu_http_call(send_text, "chat_id", chat_id, f"[码多多控制器]\n\n权限审批失败：{result.get('error', 'unknown')}\napproval_id：{approval_id}")
        update_status(last_permission_approval_error=result.get("error", "unknown"), last_permission_approval_id=approval_id)


def _execute_card_action(action_event: dict[str, Any]) -> None:
    value = action_event.get("value") if isinstance(action_event.get("value"), dict) else {}
    command = value.get("command")
    if command:
        result = route(str(command), open_id=str(action_event.get("open_id") or ""), chat_id=str(action_event.get("chat_id") or ""))
        deliver_card_action_result(action_event, result)
        return
    open_id = str(action_event.get("open_id") or "")
    chat_id = str(action_event.get("chat_id") or "")
    bridge_action = str(value.get("bridge_action") or "")
    if bridge_action in {"permission_allow_once", "permission_always", "permission_reject", "permission_status"}:
        _execute_permission_action(bridge_action, value, open_id, chat_id)
        return
    request_id = str(value.get("request_id") or "")
    request = get_request(request_id) if request_id else None
    if not request:
        return
    if bridge_action == "allow_read_once":
        result = allow_request_once(request_id, open_id, chat_id)
        if result.get("ok"):
            continue_authorized_request_async(result["request"], None, "allow_read_once", request_id)
        return
    if bridge_action == "copy_to_workspace":
        result = copy_request_to_workspace(request_id, open_id, chat_id)
        if result.get("ok"):
            continue_authorized_request_async(result["request"], str(result.get("text") or ""), "copy_to_workspace", request_id)
        return
    if bridge_action == "deny_access":
        result = deny_request(request_id, open_id, chat_id)
        if result.get("ok"):
            feishu_http_call(send_text, "chat_id", str(request.get("chat_id") or chat_id), f"[码多多控制器]\n\n已拒绝路径授权。\nrequest_id：{request_id}")
            update_status(last_path_authorization_action="deny_access", last_path_authorization_request=request_id)
        return
    if bridge_action == "show_path_status":
        lines = ["[码多多控制器]", "", f"路径授权请求：{request_id}", f"状态：{request.get('status', 'unknown')}", ""]
        for info in request.get("paths", []):
            if isinstance(info, dict):
                lines.append(f"{info.get('path')} | exists={info.get('exists')} readable={info.get('readable')} workspace={info.get('workspace_path')} sensitive={info.get('sensitive')}")
        feishu_http_call(send_text, "chat_id", str(request.get("chat_id") or chat_id), "\n".join(lines))


def execute_card_action(action_event: dict[str, Any]) -> None:
    try:
        _execute_card_action(action_event)
    except Exception as exc:  # noqa: BLE001
        update_status(last_card_action_error=str(exc), last_card_action_error_at=int(time.time()))
        log_line("Feishu card action failed:")
        log_line(json.dumps({"error": str(exc), "callback_key": card_action_key(action_event)}, ensure_ascii=False))


def handle_card_action(data: P2CardActionTrigger) -> P2CardActionTriggerResponse:
    action_event = extract_card_action(data)
    value = action_event.get("value") if isinstance(action_event.get("value"), dict) else {}
    log_line("Feishu card action received:")
    log_line(json.dumps({"open_id": action_event.get("open_id"), "chat_id": action_event.get("chat_id"), "message_id": action_event.get("message_id"), "value": value}, ensure_ascii=False))
    allowed, reason = is_allowed({"open_id": action_event.get("open_id", ""), "chat_id": action_event.get("chat_id", "")})
    if not allowed:
        log_line(f"Feishu card action rejected: {reason}")
        return toast("无权操作该卡片", "error")
    if not value.get("command") and not value.get("bridge_action"):
        return toast("未知卡片动作", "error")
    key = card_action_key(action_event)
    if not remember_event(key):
        log_line(f"Duplicate Feishu card action skipped: {key}")
        return toast("按钮操作已受理，请勿重复点击", "info")
    command = str(value.get("command") or "")
    executor = CONTROL_EXECUTOR if command and is_stop_control_text(command) else WORK_EXECUTOR
    executor.submit(execute_card_action, action_event)
    if value.get("command"):
        return toast("按钮命令已受理", "success")
    return toast("操作已受理，后台继续执行", "success")


def build_client() -> lark_ws.Client:
    config = load_config()
    feishu = config["feishu"]
    if not feishu["app_id"] or not feishu["app_secret"]:
        raise RuntimeError("Feishu app credentials are missing. Run: python -B scripts/dd_onboarding.py menu; python -B scripts/dd_onboarding.py env validate")
    event_handler = (
        lark.EventDispatcherHandler.builder(feishu.get("encrypt_key", ""), feishu.get("verification_token", ""))
        .register_p2_im_message_receive_v1(on_message)
        .register_p2_card_action_trigger(handle_card_action)
        .build()
    )
    return lark_ws.Client(feishu["app_id"], feishu["app_secret"], log_level=lark.LogLevel.ERROR, event_handler=event_handler, auto_reconnect=True)


def _permission_card_deliverer(approval: dict[str, Any]) -> dict[str, Any]:
    event = {"message_id": str(approval.get("message_id") or ""), "chat_id": str(approval.get("chat_id") or "")}
    delivery = deliver_card(event, permission_approval_card(approval))
    if not delivery.get("ok"):
        delivery = deliver_reply(event, "[码多多控制器]\n\n任务触发权限审批，但审批卡片发送失败。该请求将按 fail-closed 自动拒绝。")
    return delivery


def _permission_resolution_notifier(approval: dict[str, Any], reason: str) -> None:
    chat_id = str(approval.get("chat_id") or "")
    if not chat_id:
        return
    labels = {
        "sensitive_auto_rejected": "权限请求包含敏感路径，已自动拒绝。",
        "approval_channel_unavailable": "审批通道不可用，已自动拒绝该权限请求。",
        "replied": "权限审批已送达码多多，任务继续。",
        "reply_failed": "审批已处理但码多多回复失败，任务按 fail-closed 收尾。",
    }
    text = labels.get(reason)
    if text:
        feishu_http_call(send_text, "chat_id", chat_id, f"[码多多控制器]\n\n{text}\napproval_id：{approval.get('approval_id')}")


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    config = load_config()
    feishu_state = detect_state()
    pid_path().write_text(str(os.getpid()), encoding="ascii")
    runtime_config = {
        "adapter": env("OPENCODE_CONTROL_ADAPTER", "cli"),
        "cli_headless_send_enabled": env("OPENCODE_CLI_ADAPTER_ALLOW_SEND", "false").strip().lower() in {"1", "true", "yes", "on"},
        "context_window_tokens": int(env("OPENCODE_CONTEXT_LIMIT_TOKENS") or env("OPENCODE_CONTEXT_WINDOW") or "256000"),
        "adapter_timeout_seconds": timeout_env("OPENCODE_ADAPTER_TIMEOUT_SECONDS", 3600),
        "event_timeout_seconds": hard_timeout_seconds(),
        "server_timeout_seconds": timeout_env("OPENCODE_SERVER_TIMEOUT_SECONDS", 3600),
        "config_path": env("DD_BRIDGE_CONFIG"),
        "card_actions_enabled": bool(config["feishu"].get("card_actions_enabled")),
    }
    server_permission.register_card_deliverer(_permission_card_deliverer)
    server_permission.register_resolution_notifier(_permission_resolution_notifier)
    update_status(connected=False, processing=False, starting_at=int(time.time()), heartbeat_at=int(time.time()), controller_pid=os.getpid(), app_id=config["feishu"].get("app_id"), state_dir=str(state_dir()), runtime_config=runtime_config, feishu_config_status=feishu_state.get("state"), onboarding_hint="python -B scripts/dd_onboarding.py menu")
    print_json({
        "ok": True,
        "service": "dd-feishu-long-connection",
        "state_dir": str(state_dir()),
        "event_log": str(event_log_path()),
        "status": str(status_path()),
        "runtime_config": runtime_config,
    })
    client = build_client()
    stop_heartbeat = threading.Event()
    heartbeat_thread = threading.Thread(target=heartbeat_executor, args=(stop_heartbeat,), name="dd-controller-heartbeat", daemon=True)
    update_status(connected=True, processing=False, started_at=int(time.time()), heartbeat_at=int(time.time()), controller_pid=os.getpid(), runtime_config=runtime_config)
    heartbeat_thread.start()
    try:
        client.start()
    finally:
        stop_heartbeat.set()
        heartbeat_thread.join(timeout=2)
        update_status(connected=False, processing=False, stopped_at=int(time.time()))


if __name__ == "__main__":
    main()
