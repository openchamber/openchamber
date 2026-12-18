"""Expose only a private output stage and the recording's approval directory for writing."""
import ctypes
import hashlib
import os
from pathlib import Path
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "integration"))
from machine import setting


def main():
    os.umask(0o077)
    script, *args = sys.argv[1:]
    if script not in ("cli.cjs", "guards.cjs", "semantics-proof.cjs"):
        raise ValueError("Unknown capture script")
    instance = hashlib.sha256(os.fsencode(HERE.parent)).hexdigest()[:24]
    state = Path(setting("local", "proof")) / "nsh-lab/capture" / instance
    if Path(setting("local", "root")) != HERE.parent or state.resolve(strict=True) != state:
        raise ValueError("Wrong capture installation")
    approvals = Path(os.environ.get("NSH_CAPTURE_APPROVALS", state / "approved"))
    if (not approvals.is_relative_to(state) or approvals.resolve() != approvals
            or approvals.name != "approved"):
        raise ValueError("Invalid approval path")
    os.environ["CAPTURE_OUTER_NET"] = os.readlink("/proc/self/ns/net")
    command = ["/usr/bin/setpriv", "--no-new-privs", "/usr/bin/bwrap",
               "--unshare-user", "--uid", str(os.getuid()), "--gid", str(os.getgid()),
               "--unshare-net", "--unshare-ipc", "--unshare-pid", "--die-with-parent",
               "--cap-drop", "ALL", "--ro-bind", "/", "/", "--proc", "/proc", "--dev", "/dev",
               "--tmpfs", "/dev/shm"]
    if script != "cli.cjs":
        return subprocess.call([*command, "--", "node", HERE / script, *args])
    if not args or args[0] not in {"record", "record-auto", "record-flow", "replay", "replay-auto", "replay-flow"}:
        raise ValueError("Expected a capture command")
    recording = args[0].startswith("record")
    index = 1 if recording else 3
    if len(args) <= index:
        raise ValueError("Missing capture destination")
    target = Path(args[index]).absolute()
    if os.path.lexists(target) or target.parent.resolve(strict=True) != target.parent:
        raise ValueError("Use a new output directory under a direct path")
    if recording:
        approvals.mkdir(mode=0o700, exist_ok=True)
        command.extend(["--bind", approvals, approvals])
    with tempfile.TemporaryDirectory(dir=target.parent, prefix=".capture-") as temp:
        output = Path(temp) / "result"
        args[index] = str(output)
        code = subprocess.call([*command, "--bind", temp, temp, "--", "node", HERE / script, *args])
        if code not in (0, 1) or not output.is_dir() or output.is_symlink():
            return 2
        libc = ctypes.CDLL(None, use_errno=True)
        if libc.renameat2(-100, bytes(output), -100, bytes(target), 1):
            raise OSError(ctypes.get_errno(), "Cannot publish output")
        return code


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, AttributeError) as error:
        print(error, file=sys.stderr)
        sys.exit(2)
