"""Reject unexpected namespace or readiness data before opening the browser."""

import os
from pathlib import Path
import socket
import stat
import sys


def require(condition, message):
    if not condition:
        raise ValueError(message)


def inside(user, group, network, pid):
    uid, gid = int(user), int(group)
    require(uid > 0 and gid > 0 and os.getresuid() == (uid,) * 3 and os.getresgid() == (gid,) * 3,
            "Expected the unprivileged worker identity")
    for name, value in (("uid", uid), ("gid", gid)):
        mapping = Path(f"/proc/self/{name}_map").read_text().split()
        # Bubblewrap may nest a second user namespace under its setup namespace. `sudo unshare` keeps the machine's.
        require(mapping in ([str(value), str(value), "1"], [str(value), "0", "1"], ["0", "0", "4294967295"]),
                f"Unexpected {name} mapping")
    for name, original in (("net", network), ("pid", pid)):
        require(os.readlink(f"/proc/self/ns/{name}") != original, f"Inherited {name} namespace")
    status = dict(line.split(":", 1) for line in Path("/proc/self/status").read_text().splitlines() if ":" in line)
    require(status["NoNewPrivs"].strip() == "1" and all(
        int(status[key], 16) == 0 for key in ("CapEff", "CapPrm", "CapInh", "CapAmb", "CapBnd")
    ), "Unexpected process privileges")
    require([name for _, name in socket.if_nameindex()] == ["lo"], "Expected loopback only")
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        probe.listen(1)
        with socket.create_connection(probe.getsockname(), timeout=2):
            pass


def publish(scratch, project, port):
    marker = Path(scratch) / "host/READY"
    temporary = marker.with_suffix(".tmp")
    with os.fdopen(os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as stream:
        stream.write(os.fsencode(project) + b"\0" + port.encode("ascii") + b"\0")
    temporary.replace(marker)


def ready(scratch):
    root = Path(scratch)
    project = root / "host/synthetic/NSH-Lab"
    marker = root / "host/READY"
    require(root.is_absolute() and project.resolve(strict=True) == project and project.is_dir(),
            "Unexpected project path")
    expected = os.fsencode(project) + b"\0" + b"47967\0"
    with os.fdopen(os.open(marker, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as stream:
        info = os.fstat(stream.fileno())
        require(stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid() and info.st_nlink == 1
                and not info.st_mode & 0o077 and stream.read(len(expected) + 1) == expected,
                "Unexpected readiness record")


if __name__ == "__main__":
    try:
        {"inside": inside, "ready": ready, "publish": publish}[sys.argv[1]](*sys.argv[2:])
    except (KeyError, OSError, ValueError) as error:
        sys.exit(f"Live boundary check failed: {error}")
