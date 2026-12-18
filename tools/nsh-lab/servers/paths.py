"""Separate the installed scripts from per-machine sandbox state."""
from pathlib import Path
import hashlib
import os
import json
import time
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "integration"))
from machine import config_path, read_config, setting


def client():
    return read_config()["local"] == "client"


def remote(script, arguments):
    from bridge import command_for
    return command_for(setting("servers", "ssh"), setting("servers", "root") + "/servers/" + script, arguments)


def instance():
    root = Path(setting("local", "root"))
    if root.resolve() != HERE.parent:
        raise ValueError("Server installation does not match local.root")
    return hashlib.sha256(os.fsencode(HERE.parent)).hexdigest()[:24]


def unit(name):
    return "nsh-" + instance() + "-" + name


def state():
    root = Path(setting("local", "proof")) / "nsh-lab/servers" / instance()
    if root.resolve() != root:
        raise ValueError("Redirected server state")
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    if root.is_symlink() or root.stat().st_mode & 0o077:
        raise ValueError("Server state must be private")
    return root


def service_options():
    # Pass both paths as data, outside the systemd command-line parser.
    os.environ["NSH_LAB_CONFIG"] = str(config_path())
    return ["--setenv=NSH_LAB_CONFIG", "--same-dir"]


def host_mounts(folder):
    # Linux escapes whitespace and backslashes in mountinfo path fields.
    target = str(folder).replace("\\", "\\134").replace(" ", "\\040")
    for line in Path("/proc/self/mountinfo").read_text().splitlines():
        mount = line.split()[4]
        if mount == target or mount.startswith(target + "/"):
            return True
    return False


def receive(sock):
    deadline = time.monotonic() + sock.gettimeout()
    data = bytearray()
    while len(data) < 1024 * 1024:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError("Incomplete control frame")
        sock.settimeout(remaining)
        chunk = sock.recv(min(65536, 1024 * 1024 - len(data)))
        if not chunk:
            break
        data.extend(chunk)
        if b"\n" in chunk:
            if data.index(b"\n") != len(data) - 1:
                raise ValueError("Trailing control bytes")
            return json.loads(data)
    raise ValueError("Incomplete or oversized control frame")
