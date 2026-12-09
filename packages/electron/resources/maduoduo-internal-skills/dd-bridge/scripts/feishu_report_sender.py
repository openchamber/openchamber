#!/usr/bin/env python3
"""Send a UTF-8 report file to an allowlisted Feishu chat.

Why this exists: on Windows PowerShell 5.1 the default ``$OutputEncoding`` is
ASCII, so piping a here-string into a native program (for example
``@'...'@ | python -``) replaces every non-ASCII character with ``?`` before the
text ever reaches Python. The report then looks delivered (HTTP 200, code 0) but
the chat shows mojibake. This helper keeps the report text inside one UTF-8 file
and never relies on shell stdin, so Chinese content survives end to end.

Text is read from ``--file`` with ``--encoding`` (default ``utf-8``) and strict
error handling: a file that is not valid UTF-8 fails closed instead of being
silently turned into ``?`` or U+FFFD. stdin is intentionally not supported.
"""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any

from bridge_config import load_config, print_json, redact
from feishu_client import send_text

REPLACEMENT_CHARACTER = "\ufffd"


def _resolve_target(receive_id_type: str, requested: str | None, allowlist: list[str]) -> tuple[str | None, str | None]:
    if requested:
        if requested not in allowlist:
            return None, "target_not_in_allowlist"
        return requested, None
    if len(allowlist) == 1:
        return sorted(allowlist)[0], None
    return None, f"target_required_when_allowed_{receive_id_type}_count_is_{len(allowlist)}"


def _read_report(path: Path, encoding: str) -> tuple[str | None, str | None]:
    if not path.is_file():
        return None, "report_file_not_found"
    try:
        text = path.read_text(encoding=encoding)
    except UnicodeDecodeError as exc:
        return None, f"report_not_valid_{encoding}: {exc.reason} at byte {exc.start}"
    except OSError as exc:
        return None, f"report_read_failed: {exc}"
    if REPLACEMENT_CHARACTER in text:
        return None, "report_contains_replacement_characters"
    if not text.strip():
        return None, "report_is_empty"
    return text, None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Send a UTF-8 report file to an allowlisted Feishu chat (no shell stdin)."
    )
    parser.add_argument("--file", required=True, help="path to the report file (UTF-8 by default)")
    parser.add_argument("--target", default=None, help="allowed chat_id/open_id; defaults to the single allowlisted id")
    parser.add_argument(
        "--receive-id-type",
        default="chat_id",
        choices=["chat_id", "open_id"],
        help="Feishu receive_id_type (default chat_id)",
    )
    parser.add_argument("--encoding", default="utf-8", help="report file encoding (default utf-8)")
    parser.add_argument("--dry-run", action="store_true", help="validate allowlist and file without sending")
    args = parser.parse_args(argv)

    feishu = load_config()["feishu"]
    allowlist = list(feishu["allowed_chat_ids"] if args.receive_id_type == "chat_id" else feishu["allowed_open_ids"])

    result: dict[str, Any] = {
        "ok": False,
        "sent": False,
        "target_verified": False,
        "receive_id_type": args.receive_id_type,
        "dry_run": args.dry_run,
    }

    target, target_error = _resolve_target(args.receive_id_type, args.target, allowlist)
    if target_error:
        result["error"] = target_error
        result["allowed_count"] = len(allowlist)
        print_json(result)
        return 2
    result["target"] = target
    result["target_verified"] = True

    path = Path(args.file).expanduser()
    text, file_error = _read_report(path, args.encoding)
    if file_error:
        result["error"] = file_error
        result["file"] = str(path)
        print_json(result)
        return 2

    result["file"] = str(path)
    result["encoding"] = args.encoding
    result["characters"] = len(text)

    if args.dry_run:
        result["ok"] = True
        print_json(result)
        return 0

    send_result = send_text(args.receive_id_type, target, text)
    body = send_result.get("body") if isinstance(send_result.get("body"), dict) else {}
    data = body.get("data") if isinstance(body.get("data"), dict) else {}
    result.update(
        {
            "ok": bool(send_result.get("ok")),
            "sent": bool(send_result.get("ok")),
            "http_status": send_result.get("http_status"),
            "feishu_code": send_result.get("feishu_code"),
            "message_id": data.get("message_id"),
            "error": send_result.get("error"),
        }
    )
    print_json(redact(result))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
