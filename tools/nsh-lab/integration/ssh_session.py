"""Reuse authenticated SSH connections within one explicit lab session."""

from contextlib import contextmanager
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import signal
import stat
import subprocess
import sys
import tempfile
import threading
import time


SESSION = "_NSH_LAB_SSH_SESSION"
IDLE_SECONDS = 45
HANDSHAKES = 8
PROFILE = {}


def control(socket, operation):
    # Control operations use this socket exclusively; no network connection is made.
    return ["ssh", "-F", "/dev/null", "-S", str(socket), "-O", operation, "unused"]


def work_scope(workspace, owner):
    key = hashlib.sha256(f"{workspace}:{owner}".encode()).hexdigest()[:24]
    return Path("/tmp") / f"nsh-work-ssh-{os.getuid()}-{key}"


@contextmanager
def handshake_slot(host):
    key = hashlib.sha256(host.encode()).hexdigest()[:16]
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        for slot in range(HANDSHAKES):
            path = Path("/tmp") / f"nsh-ssh-admission-{os.getuid()}-{key}-{slot}"
            fd = os.open(path, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
            try:
                info = os.fstat(fd)
                if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o600:
                    raise RuntimeError("SSH admission file must be private")
                try:
                    fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError:
                    continue
                yield
                return
            finally:
                os.close(fd)
        time.sleep(.08)
    raise RuntimeError("Timed out waiting to establish a private SSH connection")


def arenas(directory):
    for path in sorted(directory.glob("arena-*")):
        info = path.lstat()
        if stat.S_ISDIR(info.st_mode) and info.st_uid == os.getuid() and stat.S_IMODE(info.st_mode) == 0o700:
            yield path


def identity(path, kind):
    try:
        info = path.lstat()
    except FileNotFoundError:
        return None
    if not kind(info.st_mode) or info.st_uid != os.getuid():
        raise RuntimeError(f"unexpected SSH scope entry: {path.name}")
    return [info.st_dev, info.st_ino]


def master_pid(socket):
    result = subprocess.run(control(socket, "check"), capture_output=True, text=True, timeout=2)
    if result.returncode:
        return None
    match = re.search(r"Master running \(pid=(\d+)\)", result.stderr)
    if not match:
        raise RuntimeError("SSH did not identify its control master")
    return int(match[1])


def inspect(socket):
    record = socket.with_suffix(".json")
    socket_id = identity(socket, stat.S_ISSOCK)
    if identity(record, stat.S_ISREG) is None:
        if socket_id is not None:
            raise RuntimeError("unrecorded SSH control socket")
        return None, None
    with os.fdopen(os.open(record, os.O_RDONLY | os.O_NOFOLLOW)) as stream:
        owner = json.load(stream)
    if (not isinstance(owner, dict) or not isinstance(owner.get("pid"), int) or owner["pid"] <= 1
            or not isinstance(owner.get("socket"), list) or len(owner["socket"]) != 2
            or not all(isinstance(value, int) for value in owner["socket"])):
        raise ValueError("invalid SSH master record")
    if socket_id is None:
        return owner, None
    if owner["socket"] != socket_id:
        raise RuntimeError("SSH control socket identity changed")
    pid = master_pid(socket)
    if pid is not None and pid != owner["pid"]:
        raise RuntimeError("SSH control master identity changed")
    return owner, pid


def close_pinned(socket, expected, pid=None):
    with tempfile.TemporaryDirectory(dir=socket.parent, prefix="pin-") as folder:
        pinned = Path(folder) / "s"
        os.link(socket, pinned, follow_symlinks=False)
        if identity(pinned, stat.S_ISSOCK) != expected or (pid is not None and master_pid(pinned) != pid):
            raise RuntimeError("Refusing to close a different control master")
        subprocess.run(control(pinned, "exit"), capture_output=True, timeout=2, check=True)
    if identity(socket, stat.S_ISSOCK) == expected:
        socket.unlink()


def discard(socket, owner, pid):
    if pid is not None:
        if pid != owner["pid"]:
            raise RuntimeError("Refusing to close a different control master")
        close_pinned(socket, owner["socket"], pid)
    elif identity(socket, stat.S_ISSOCK) == owner["socket"]:
        socket.unlink()
    record = socket.with_suffix(".json")
    if identity(record, stat.S_ISREG) is not None:
        with os.fdopen(os.open(record, os.O_RDONLY | os.O_NOFOLLOW)) as stream:
            if json.load(stream) == owner and os.path.samestat(os.fstat(stream.fileno()), record.lstat()):
                record.unlink()


@contextmanager
def defer_interrupts():
    # Let ssh finish forking before handling a cancellation. Blocking signals
    # with pthread_sigmask would also block them in the detached master.
    pending = []
    handlers = {}
    try:
        if threading.current_thread() is threading.main_thread():
            for sig in (signal.SIGHUP, signal.SIGTERM, signal.SIGINT):
                if signal.getsignal(sig) != signal.SIG_IGN:
                    handlers[sig] = signal.signal(sig, lambda number, frame: pending.append(number))
        yield pending
    finally:
        for sig, handler in handlers.items():
            signal.signal(sig, handler)
        for number in dict.fromkeys(pending):
            signal.raise_signal(number)


def start_master(base, host, socket):
    # The private scope lock is held through publication or rollback.
    owner = None
    socket_id = None
    # ssh unlinks its startup pathname on exit. Never let that pathname be
    # the published socket, which may have been replaced by another process.
    startup = socket.with_name(".m" + secrets.token_hex(7))
    try:
        with defer_interrupts() as pending:
            entered = time.monotonic()
            with handshake_slot(host):
                started = time.monotonic()
                PROFILE["admission"] = started - entered
                if identity(socket, stat.S_ISSOCK) is not None or os.path.lexists(startup):
                    raise RuntimeError("SSH control path is occupied")
                try:
                    subprocess.run(
                        [*base[:-1], str(startup), "-M", "-N", "-f", "-o", f"ControlPersist={IDLE_SECONDS}s",
                         "-o", "ServerAliveInterval=5", "-o", "ServerAliveCountMax=2",
                         "-o", "ClearAllForwardings=yes", "--", host],
                        stdin=subprocess.DEVNULL, check=True, timeout=20, start_new_session=True,
                    )
                    created = identity(startup, stat.S_ISSOCK)
                    if created is None:
                        raise RuntimeError("SSH master did not open its control socket")
                    os.link(startup, socket, follow_symlinks=False)
                    socket_id = created
                    startup.unlink()
                except BaseException:
                    created = identity(startup, stat.S_ISSOCK)
                    if created is not None and socket_id is None:
                        close_pinned(startup, created)
                    raise
                PROFILE["handshake"] = time.monotonic() - started
            pid = master_pid(socket)
            if socket_id is None or pid is None or identity(socket, stat.S_ISSOCK) != socket_id:
                raise RuntimeError("SSH master did not open its control socket")
            owner = {"socket": socket_id, "pid": pid}
            save_owner(socket, owner)
    except BaseException:
        with defer_interrupts():
            if owner is not None:
                discard(socket, owner, owner["pid"])
            elif socket_id is not None:
                close_pinned(socket, socket_id)
        raise


def save_owner(socket, owner):
    with tempfile.NamedTemporaryFile(mode="w", dir=socket.parent, prefix=".owner-") as stream:
        json.dump(owner, stream)
        stream.flush()
        os.fsync(stream.fileno())
        os.link(stream.name, socket.with_suffix(".json"), follow_symlinks=False)


@contextmanager
def locked_scope(directory):
    lock = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        info = os.fstat(lock)
        if info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o700:
            raise RuntimeError("SSH session directory must be private")
        fcntl.flock(lock, fcntl.LOCK_EX)
        # A previous holder can remove an empty scope while we wait. Its
        # descriptor does not lock a replacement created under the same name.
        if not os.path.samestat(info, directory.lstat()):
            raise RuntimeError("SSH scope replaced while waiting for its lock")
        yield
    finally:
        os.close(lock)


def release(directory):
    with locked_scope(directory):
        for arena in arenas(directory):
            release(arena)
        for record in directory.glob("*.json"):
            if not re.fullmatch(r"(?:[a-f0-9]{16}|[a-f0-9]{24})", record.stem):
                continue
            socket = record.with_suffix("")
            try:
                owner, pid = inspect(socket)
                if owner is not None:
                    discard(socket, owner, pid)
            except (OSError, ValueError, KeyError, RuntimeError, subprocess.SubprocessError):
                continue
        if not any(directory.iterdir()):
            directory.rmdir()


def session_command(options, host, command, *, scope=None):
    path = scope or os.environ.get(SESSION)
    if not path:
        return [*options, host, command]
    directory = Path(path)
    if scope is not None:
        directory.mkdir(mode=0o700, exist_ok=True)
    with locked_scope(directory):
        socket, owner, pid = control_path(directory, options, host)
        base = [*options, "-S", str(socket)]
        PROFILE["cold"] = pid is None
        if pid is None:
            if owner is not None:
                discard(socket, owner, None)
            start_master(base, host, socket)
    # If the master dies after the check, OpenSSH may try a fresh connection.
    # Disable its network fallback so the caller gets an ambiguous failure, once.
    return [*base, "-o", "ControlMaster=no", "-o", "ProxyCommand=/usr/bin/false", "--", host, command]


def control_path(directory, options, host):
    for area in [directory, *arenas(directory)]:
        for attempt in range(32):
            route = [options, host] if attempt == 0 else [options, host, attempt]
            key = hashlib.sha256(json.dumps(route).encode()).hexdigest()[:24 if area == directory else 16]
            socket = area / key
            try:
                owner, pid = inspect(socket)
                return socket, owner, pid
            except (ValueError, OSError, RuntimeError, subprocess.SubprocessError):
                continue
    area = Path(tempfile.mkdtemp(prefix="arena-", dir=directory))
    key = hashlib.sha256(json.dumps([options, host]).encode()).hexdigest()[:16]
    return area / key, None, None


def stop(signum, _frame):
    raise SystemExit(128 + signum)


def main(args):
    if not args:
        raise SystemExit("usage: lab transport COMMAND [ARG ...]")
    for signum in (signal.SIGHUP, signal.SIGINT, signal.SIGTERM):
        signal.signal(signum, stop)
    # OpenSSH appends a temporary suffix; macOS Unix socket paths are limited to 103 bytes.
    directory = tempfile.mkdtemp(prefix="nsh-ssh-", dir="/tmp")
    child = None
    try:
        child = subprocess.Popen(args, env={**os.environ, SESSION: directory})
        status = child.wait()
        return status if status >= 0 else 128 - status
    finally:
        try:
            if child is not None and child.poll() is None:
                child.terminate()
                try:
                    child.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()
        finally:
            release(Path(directory))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
