"""Check sampler routing and disk arguments without opening a connection."""
import json
from pathlib import Path
import shlex
from threading import Thread
from unittest.mock import patch

import load_remote as load


remote_root = "/opt/worker's lab 100%"
calls = []


def command(options, host, script, *, scope):
    assert options == load.SSH and host == "lab-bb" and scope.is_dir()
    calls.append((scope, script))
    return ["mock", script]


def output(args, **kwargs):
    if args[0] == "memory_pressure":
        return "free percentage: 62%"
    assert args[0] == "mock"
    if args[1] == "host-status":
        return b"{}"
    _, _, _, code, path = shlex.split(args[1])
    assert path == remote_root and "disk_usage(sys.argv[1])" in code
    return json.dumps({"disk_bytes": 42})


with patch.object(load, "session_command", command), patch.object(load.subprocess, "check_output", output), \
        patch.object(load, "setting", side_effect=lambda role, field: {"ssh":"lab-bb", "root":remote_root}[field]):
    with load.remote_scope():
        results = []
        thread = Thread(target=lambda: results.append(load.resources()))
        thread.start()
        load.remote("host-status")
        thread.join()
        assert results[0]["bb"]["disk_bytes"] == 42
        assert len(calls) == 2 and calls[0][0] == calls[1][0]
    assert not Path(calls[0][0]).exists()
    try:
        load.remote("host-status")
    except RuntimeError:
        pass
    else:
        raise AssertionError("Unscoped SSH request")
print("Coordinator and sampler shared one private scope")
