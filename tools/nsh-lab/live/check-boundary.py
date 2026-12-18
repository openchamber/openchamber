"""Exercise the actual readiness publisher, validator and optional Linux namespace."""

import argparse
import os
from pathlib import Path
import subprocess
import sys
import tempfile

here = Path(__file__).resolve().parent
boundary = [sys.executable, "-IB", str(here / "boundary.py")]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--linux", action="store_true", help="Also check the worker namespace without Chrome")
args = parser.parse_args()

with tempfile.TemporaryDirectory() as temp:
    root = Path(temp).resolve() / "worker's lab 100% $(touch injected)"
    project = root / "host/synthetic/NSH-Lab"
    project.mkdir(parents=True)
    marker = root / "host/READY"

    def call(*command, ok=True):
        result = subprocess.run([*boundary, *command], cwd=temp, capture_output=True, timeout=5)
        assert (result.returncode == 0) == ok, result.stderr
        assert not (Path(temp) / "injected").exists()

    call("publish", root, project, "47967")
    call("ready", root)
    original = marker.read_bytes()
    for value in (b"", b"project=$(touch injected)\nstand_port=47967\n", original + b"extra",
                  original.replace(b"47967", b"47968"), original.replace(b"NSH-Lab", b"other")):
        marker.write_bytes(value)
        call("ready", root, ok=False)
    marker.unlink()
    target = root / "foreign"
    target.write_bytes(original)
    target.chmod(0o600)
    marker.symlink_to(target)
    call("ready", root, ok=False)
    assert target.read_bytes() == original
    print("Ready: exact record accepted, substitutions rejected")

if args.linux:
    uid, gid = str(os.getuid()), str(os.getgid())
    command = [*boundary, "inside", uid, gid, os.readlink("/proc/self/ns/net"), os.readlink("/proc/self/ns/pid")]
    assert subprocess.run(command, capture_output=True).returncode != 0
    subprocess.run(["/usr/bin/setpriv", "--no-new-privs", "/usr/bin/bwrap", "--unshare-user", "--uid", uid,
                    "--gid", gid, "--unshare-pid", "--unshare-net", "--unshare-ipc", "--die-with-parent",
                    "--new-session", "--cap-drop", "ALL", "--ro-bind", "/", "/", "--proc", "/proc",
                    "--dev", "/dev", "--", *command], check=True, timeout=10)
    print("Namespace: worker UID, no privileges, loopback only")
