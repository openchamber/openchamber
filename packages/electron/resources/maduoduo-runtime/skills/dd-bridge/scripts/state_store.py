#!/usr/bin/env python3
"""Thread-safe atomic JSON state persistence."""

from __future__ import annotations

import copy
import json
import os
import tempfile
import threading
from pathlib import Path
from typing import Any, Callable


Validator = Callable[[Any], bool]
Updater = Callable[[Any], Any]

_LOCKS_GUARD = threading.Lock()
_PATH_LOCKS: dict[str, threading.RLock] = {}


def path_lock(path: Path) -> threading.RLock:
    key = os.path.normcase(os.path.abspath(os.fspath(path)))
    with _LOCKS_GUARD:
        lock = _PATH_LOCKS.get(key)
        if lock is None:
            lock = threading.RLock()
            _PATH_LOCKS[key] = lock
        return lock


def _default_value(default: Any) -> Any:
    value = default() if callable(default) else default
    return copy.deepcopy(value)


def _read_unlocked(path: Path, default: Any, validator: Validator | None) -> Any:
    try:
        with path.open("r", encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, json.JSONDecodeError):
        return _default_value(default)
    if validator is not None and not validator(data):
        return _default_value(default)
    return data


def read_json(path: Path, default: Any, *, validator: Validator | None = None) -> Any:
    path = Path(path)
    with path_lock(path):
        return _read_unlocked(path, default, validator)


def _write_unlocked(path: Path, data: Any, *, ensure_ascii: bool, indent: int | None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, temporary_name = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=path.parent)
    temporary = Path(temporary_name)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
            json.dump(data, handle, ensure_ascii=ensure_ascii, indent=indent)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
    except BaseException:
        try:
            os.close(descriptor)
        except OSError:
            pass
        temporary.unlink(missing_ok=True)
        raise


def write_json(path: Path, data: Any, *, ensure_ascii: bool = False, indent: int | None = 2) -> None:
    path = Path(path)
    with path_lock(path):
        _write_unlocked(path, data, ensure_ascii=ensure_ascii, indent=indent)


def update_json(
    path: Path,
    default: Any,
    updater: Updater,
    *,
    validator: Validator | None = None,
    ensure_ascii: bool = False,
    indent: int | None = 2,
) -> Any:
    path = Path(path)
    with path_lock(path):
        current = _read_unlocked(path, default, validator)
        updated = updater(current)
        if updated is None:
            updated = current
        if validator is not None and not validator(updated):
            raise ValueError(f"updated JSON state failed validation: {path}")
        _write_unlocked(path, updated, ensure_ascii=ensure_ascii, indent=indent)
        return updated
