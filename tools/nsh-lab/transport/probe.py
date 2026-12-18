"""Read-only Mac-to-Linux transport benchmark and connection-loss checks."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import re
import selectors
import signal
import stat
import subprocess
import sys
import tempfile
import threading
import time
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "integration"))

from machine import setting
import ssh_session
from bridge import BB, HOSTS, SSH, command_for
from front import bb_command
from ssh_session import IDLE_SECONDS, SESSION, control, session_command


ROUTES = {
    "bb": (BB, SSH),
    **{area: (host, SSH) for area, host in HOSTS.items()},
}


def raw(area, command):
    host, options = ROUTES[area]
    return session_command(options, host, command)


def health(area):
    if area == "bb":
        return bb_command("health", "default")
    return command_for(ROUTES[area][0], setting(area, "root") + "/integration/front.py", ["health", area])


def measure(build, verify, count):
    samples = []
    for _ in range(count):
        start = time.monotonic()
        command = build()
        ready = time.monotonic()
        result = subprocess.run(command, check=True, capture_output=True, timeout=25)
        end = time.monotonic()
        verify(result.stdout)
        samples.append({"prepare_ms": round((ready - start) * 1000, 1),
                        "exec_ms": round((end - ready) * 1000, 1),
                        "total_ms": round((end - start) * 1000, 1)})
    return samples


def socket_path(command):
    return Path(command[command.index("-S") + 1])


def master_pid(socket):
    info = subprocess.run(control(socket, "check"), capture_output=True, text=True, check=True, timeout=2)
    return int(re.search(r"pid=(\d+)", info.stderr)[1])


def health_ok(data):
    result = json.loads(data)
    assert result and all(result.values()), result


def empty(data):
    assert not data, data


def frame_ok(data):
    assert len(data) == 354128, len(data)


def measure_routes(warm):
    samples = {}
    for area in ROUTES:
        samples[area] = {"remote_true": measure(lambda: raw(area, "true"), empty, 4)}
        samples[area]["lab_health"] = measure(lambda: health(area), health_ok, 3)
    samples["bb"]["synthetic_256KiB_frame"] = measure(
        lambda: raw("bb", "head -c 262144 /dev/urandom | base64"), frame_ok, 3)
    if warm:
        identity = {}
        for area in ROUTES:
            command = raw(area, "cat /proc/sys/kernel/random/boot_id")
            boot_id = subprocess.check_output(command, timeout=12)
            assert re.fullmatch(rb"[a-f0-9-]{36}\n", boot_id)
            identity[area] = (socket_path(command), hashlib.sha256(boot_id).digest())
            assert socket_path(command) == socket_path(health(area))
        assert len({item[0] for item in identity.values()}) == len(ROUTES)
        assert len({item[1] for item in identity.values()}) == len(ROUTES)
    return samples


def handshake():
    events = {
        "Connection established.": "tcp_connected",
        "SSH2_MSG_NEWKEYS received": "keys_established",
        "Authenticated to ": "authenticated",
        "Sending command: true": "command_sent",
        "Exit status 0": "remote_exit",
    }
    receipt = {}
    for area in ROUTES:
        options = raw(area, "true")
        start = time.monotonic()
        result = {}
        with subprocess.Popen([options[0], "-v", *options[1:]], stderr=subprocess.PIPE, text=True) as process:
            for line in process.stderr:
                for marker, key in events.items():
                    if marker in line:
                        result.setdefault(key, round((time.monotonic() - start) * 1000, 1))
            assert process.wait() == 0 and set(result) == set(events.values()), (area, result)
        receipt[area] = result
    return receipt


def wait_for_exit(pid):
    deadline = time.monotonic() + 3
    while True:
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            return
        if time.monotonic() >= deadline:
            raise AssertionError("SSH master survived scope cleanup")
        time.sleep(.05)


def interrupt_case(case):
    directory = Path(tempfile.mkdtemp(prefix="nsh-cut-", dir="/tmp"))
    observed = []
    pressure = threading.Event()
    delivered = []
    original_pid = ssh_session.master_pid
    run = subprocess.run

    def workload_handler(number, frame):
        assert number == signal.SIGTERM
        delivered.append(number)
        pressure.set()

    def fail_after_fork(command, **kwargs):
        result = run(command, **kwargs)
        if "-M" in command and "-f" in command:
            socket = socket_path(command)
            assert socket.is_relative_to(directory) and socket.is_socket()
            observed.append((socket, master_pid(socket)))
            raise subprocess.CalledProcessError(255, command)
        return result

    def inspect_pid(socket):
        if observed:
            return original_pid(socket)
        assert socket.is_relative_to(directory) and not socket.with_suffix(".json").exists()
        observed.append((socket, master_pid(socket)))
        if case == "pid_timeout":
            raise subprocess.TimeoutExpired("SSH control check", 2)
        signal.raise_signal(signal.SIGTERM)
        assert not pressure.is_set(), "signal was delivered before leaving the protected section"
        return original_pid(socket)

    def interrupt(socket, owner):
        assert socket.is_relative_to(directory) and not socket.with_suffix(".json").exists()
        assert owner["socket"] == ssh_session.identity(socket, stat.S_ISSOCK)
        assert master_pid(socket) == owner["pid"]
        observed.append((socket, owner["pid"]))
        raise KeyboardInterrupt

    if case == "save_owner":
        hook = patch.object(ssh_session, "save_owner", side_effect=interrupt)
    elif case == "fork_failure":
        hook = patch.object(subprocess, "run", side_effect=fail_after_fork)
    else:
        hook = patch.object(ssh_session, "master_pid", side_effect=inspect_pid)
    previous = signal.getsignal(signal.SIGTERM)
    recovered = None
    try:
        if case == "deferred_signal":
            signal.signal(signal.SIGTERM, workload_handler)
        with hook:
            try:
                first = session_command(SSH, BB, "true", scope=directory)
            except KeyboardInterrupt:
                if not observed or case != "save_owner":
                    raise
            except subprocess.TimeoutExpired:
                if case != "pid_timeout" or not observed:
                    raise
            except subprocess.CalledProcessError as error:
                if case != "fork_failure" or not observed or error.returncode != 255:
                    raise
            else:
                if case != "deferred_signal":
                    raise AssertionError("master creation was not interrupted")
        (socket, pid), = observed
        if case == "deferred_signal":
            assert delivered == [signal.SIGTERM]
            assert pressure.is_set() and signal.getsignal(signal.SIGTERM) is workload_handler
            assert master_pid(socket_path(first)) == pid
            assert subprocess.check_output(first, timeout=10) == b""
            ssh_session.release(directory)
            assert not directory.exists()
        wait_for_exit(pid)
        assert not socket.exists()
        assert not directory.exists() or not any(directory.iterdir()), "unpublished SSH scope entries remain"
        command = session_command(SSH, BB, "true", scope=directory)
        assert subprocess.check_output(command, timeout=10) == b""
        socket = socket_path(command)
        recovered = master_pid(socket)
        assert socket.is_relative_to(directory) and recovered != pid
        check = bb_command("health", "default", scope=directory)
        assert socket_path(check) == socket
        health_ok(subprocess.check_output(check, timeout=25))
    finally:
        if case == "deferred_signal":
            signal.signal(signal.SIGTERM, previous)
        if directory.exists():
            ssh_session.release(directory)
    wait_for_exit(recovered)
    assert not directory.exists()
    assert len(delivered) == int(case == "deferred_signal")
    return {"scope_reused": True, "bb_health": True, "cleaned": True, "pressure": pressure.is_set(),
            "handler_calls": len(delivered)}


def swapped_cleanup():
    first = Path(tempfile.mkdtemp(prefix="nsh-one-", dir="/tmp"))
    second = Path(tempfile.mkdtemp(prefix="nsh-two-", dir="/tmp"))
    run = subprocess.run
    swapped = False
    try:
        command = session_command(SSH, BB, "true", scope=first)
        other = session_command(SSH, BB, "true", scope=second)
        published, replacement = socket_path(command), socket_path(other)
        assert published.is_relative_to(first) and replacement.is_relative_to(second)
        pid, other_pid = master_pid(published), master_pid(replacement)
        assert pid != other_pid

        def swap_before_exit(args, **kwargs):
            nonlocal swapped
            if not swapped and "-O" in args and args[args.index("-O") + 1] == "exit":
                assert master_pid(published) == pid
                link = first / "replacement"
                os.link(replacement, link, follow_symlinks=False)
                os.replace(link, published)
                swapped = True
            return run(args, **kwargs)

        with patch.object(subprocess, "run", side_effect=swap_before_exit):
            ssh_session.release(first)
        assert swapped
        wait_for_exit(pid)
        assert published.samefile(replacement) and master_pid(published) == other_pid
        assert subprocess.check_output(command, timeout=10) == b""
        assert master_pid(replacement) == other_pid
    finally:
        if swapped and published.exists() and replacement.exists() and published.samefile(replacement):
            published.unlink()
        for directory in (first, second):
            if directory.exists():
                ssh_session.release(directory)
    wait_for_exit(other_pid)
    assert not first.exists() and not second.exists()
    return {"original_exited": True, "replacement_usable": True, "cleaned": True}


def interrupted_master():
    results = {case: interrupt_case(case) for case in ("save_owner", "pid_timeout", "fork_failure", "deferred_signal")}
    results["swapped_cleanup"] = swapped_cleanup()
    return results


def idle_reconnect():
    command = raw("bb", "true")
    socket = socket_path(command)
    assert subprocess.check_output(command, timeout=8) == b""
    old_pid = master_pid(socket)
    time.sleep(IDLE_SECONDS + 2)
    assert ssh_session.master_pid(socket) is None
    wait_for_exit(old_pid)
    command = raw("bb", "true")
    assert socket_path(command) == socket
    assert subprocess.check_output(command, timeout=8) == b""
    new_pid = master_pid(socket)
    assert new_pid != old_pid
    return {"directory": str(socket.parent), "expired_master": old_pid, "new_master": new_pid}


def loss_and_isolation():
    directory = Path(os.environ[SESSION])
    assert stat.S_IMODE(directory.stat().st_mode) == 0o700
    command = raw("bb", "printf 'START\\n'; sleep 2; printf 'END\\n'")
    socket = socket_path(command)
    pid = master_pid(socket)
    alternate = subprocess.check_output(
        [ROOT / "lab", "transport", sys.executable, __file__, "nested"], timeout=25, text=True)
    nested_path, nested_pid = json.loads(alternate)
    assert Path(nested_path).parent != directory and not Path(nested_path).parent.exists()
    assert nested_pid != pid and master_pid(socket) == pid
    with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as child:
        try:
            with selectors.DefaultSelector() as selector:
                selector.register(child.stdout, selectors.EVENT_READ)
                assert selector.select(timeout=12)
                assert child.stdout.readline() == b"START\n"
            os.kill(pid, signal.SIGKILL)
            out, _ = child.communicate(timeout=10)
            assert out == b"" and child.returncode == 255, (out, child.returncode)
        finally:
            if child.poll() is None:
                child.kill()
    # Simulate the gap between choosing a live master and executing the request.
    result = subprocess.run(command, capture_output=True, timeout=8)
    assert result.returncode == 255 and not result.stdout, result
    recovered = raw("bb", "printf RECOVERED")
    assert subprocess.check_output(recovered, timeout=8) == b"RECOVERED"
    next_pid = master_pid(socket)
    assert next_pid != pid
    return {"directory": str(directory), "ended_master": pid, "recovered_master": next_pid,
            "nested_master": nested_pid, "in_flight_exit": child.returncode, "stale_command_exit": result.returncode}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("cold", "warm", "nested", "hold", "term", "loss", "idle", "handshake", "interrupt"))
    mode = parser.parse_args().mode
    if not __debug__:
        parser.error("run with Python assertions enabled")
    if mode in ("warm", "nested", "hold", "loss", "idle") and not os.environ.get(SESSION):
        parser.error("run this mode inside lab transport")
    if mode in ("cold", "handshake") and os.environ.get(SESSION):
        parser.error("run this mode outside lab transport")
    if mode == "interrupt":
        print(json.dumps(interrupted_master()))
    elif mode == "nested":
        def launch(_):
            command = raw("bb", "true")
            socket = socket_path(command)
            assert subprocess.check_output(command, timeout=8) == b""
            return str(socket), master_pid(socket)

        with ThreadPoolExecutor(max_workers=4) as pool:
            started = set(pool.map(launch, range(4)))
        assert len(started) == 1, started
        print(json.dumps(started.pop()))
    elif mode == "hold":
        socket = socket_path(raw("bb", "true"))
        print(json.dumps([str(socket), master_pid(socket)]), flush=True)
        time.sleep(10)
    elif mode == "term":
        with subprocess.Popen([ROOT / "lab", "transport", sys.executable, __file__, "hold"],
                              stdout=subprocess.PIPE, text=True) as process:
            try:
                with selectors.DefaultSelector() as selector:
                    selector.register(process.stdout, selectors.EVENT_READ)
                    assert selector.select(timeout=15)
                    path, pid = json.loads(process.stdout.readline())
                process.terminate()
                assert process.wait(timeout=8) == 143
                assert not Path(path).parent.exists()
                print(json.dumps({"terminated_scope_exit": process.returncode, "master": pid,
                                  "directory": str(Path(path).parent)}))
            finally:
                if process.poll() is None:
                    process.terminate()
    elif mode == "loss":
        print(json.dumps(loss_and_isolation(), indent=2))
    elif mode == "idle":
        print(json.dumps(idle_reconnect()))
    elif mode == "handshake":
        assert SESSION not in os.environ
        print(json.dumps(handshake(), indent=2))
    else:
        print(json.dumps(measure_routes(mode == "warm"), indent=2))
