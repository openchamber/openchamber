"""Check command construction with an external machine map. No SSH connection is opened."""

import json
import os
from pathlib import Path
import shlex
import socket
import subprocess
import sys
import tempfile
from contextlib import nullcontext
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

sys.dont_write_bytecode = True
root = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(root / area) for area in ("integration", "handoff")]

with tempfile.TemporaryDirectory(prefix="route validation ") as scratch:
    config = Path(scratch) / "machine.json"
    data = json.loads((root / "config/machine.example.json").read_text())
    data["local"] = "client"
    for role in ("bb", "gallery", "replay"):
        data["machines"][role]["root"] = f"/lab's test/{role} $input"
    config.write_text(json.dumps(data))
    os.environ["NSH_LAB_CONFIG"] = str(config.resolve())
    os.environ.pop("_NSH_LAB_SSH_SESSION", None)

    import handoff
    import probe
    import load_remote
    from transfer import transfer_command
    from machine import ConfigError, setting

    def check(role, command, script, args):
        assert command[-2] == setting(role, "ssh") and "-i" not in command
        assert shlex.split(command[-1]) == ["exec", "python3", setting(role, "root") + script, *args]

    for role in ("gallery", "replay"):
        check(role, probe.health(role), "/integration/front.py", ["health", role])
    check("bb", probe.health("bb"), "/integration/front.py", ["host", "health", "default"])
    check("bb", handoff.bb_command("serve-base"), "/handoff/handoff.py", ["serve-base"])
    args = ["work-" + "a" * 24, "workspace", "fixture", "b" * 64]
    check("bb", transfer_command(*args), "/handoff/transfer.py", ["serve", *args])
    del data["machines"]["gallery"]["root"]
    config.write_text(json.dumps(data))
    try:
        probe.health("gallery")
    except ConfigError:
        pass
    else:
        raise AssertionError("missing route was accepted")
    print("Quoted BB, gallery and replay routes verified; missing root rejected.")

    # Run the publication rollback against real Unix sockets and a simulated SSH process.
    masters = {}
    closed = []

    def ssh(command, **kwargs):
        path = probe.socket_path(command)
        if "-M" in command:
            sock = socket.socket(socket.AF_UNIX)
            sock.bind(str(path))
            masters[path.stat().st_ino] = (sock, 100 + len(closed) + len(masters))
            return subprocess.CompletedProcess(command, 0)
        # The rollback may address the socket through a pinned hard link.
        inode = path.stat().st_ino
        sock, pid = masters[inode]
        operation = command[command.index("-O") + 1]
        if operation == "exit":
            sock.close()
            closed.append(pid)
            del masters[inode]
        else:
            assert operation == "check"
        return subprocess.CompletedProcess(command, 0, stderr=f"Master running (pid={pid})")

    def gone(pid, sig):
        assert sig == 0 and pid in closed
        raise ProcessLookupError

    def request(command, **kwargs):
        assert probe.socket_path(command).stat().st_ino in masters
        if command[-1] == "true":
            return b""
        check("bb", command, "/integration/front.py", ["host", "health", "default"])
        return b'{"live":true}'

    with patch.object(probe.ssh_session, "handshake_slot", return_value=nullcontext()), \
            patch.object(subprocess, "run", side_effect=ssh), \
            patch.object(subprocess, "check_output", side_effect=request), \
            patch.object(os, "kill", side_effect=gone):
        cases = probe.interrupted_master()
        swapped = cases.pop("swapped_cleanup")
        assert swapped["original_exited"] and swapped["replacement_usable"] and swapped["cleaned"]
        assert set(cases) == {"save_owner", "pid_timeout", "fork_failure", "deferred_signal"}
        assert all(result["cleaned"] and result["pressure"] == (case == "deferred_signal")
                   and result["handler_calls"] == int(case == "deferred_signal")
                   for case, result in cases.items())
        with load_remote.remote_scope(), ThreadPoolExecutor(max_workers=1) as pool:
            primary = load_remote.remote_command("true")
            monitor = pool.submit(load_remote.remote_command, "true").result()
            assert probe.socket_path(primary) == probe.socket_path(monitor)
        try:
            load_remote.remote_command("true")
        except RuntimeError:
            pass
        else:
            raise AssertionError("coordinator sent a request outside its scope")
    assert closed == list(range(100, 111)) and not masters
    print("Interrupted SSH publication and recovery verified without network access.")
