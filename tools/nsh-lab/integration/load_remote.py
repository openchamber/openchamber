"""One SSH scope for a workload's coordinator and its resource sampler."""

from contextlib import contextmanager
import json
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import re
import tempfile
import threading
import time

from bridge import SSH
from compose import LAB
from machine import setting
from ssh_session import release, session_command

_scope = None
_lock = threading.Lock()


@contextmanager
def remote_scope():
    global _scope
    with _lock:
        if _scope is not None:
            raise RuntimeError("A workload coordinator is already active")
        _scope = Path(tempfile.mkdtemp(prefix="nsh-load-", dir="/tmp"))
    try:
        yield
    finally:
        with _lock:
            active, _scope = _scope, None
            release(active)


def remote_command(command):
    with _lock:
        if _scope is None:
            raise RuntimeError("Start remote_scope before using the workload coordinator")
        return session_command(SSH, setting("bb", "ssh"), command, scope=_scope)


def remote(command, **kwargs):
    return subprocess.check_output(remote_command(command), timeout=40, **kwargs)


def resources():
    available = shutil.disk_usage(LAB).free
    memory = subprocess.check_output(["memory_pressure", "-Q"], text=True)
    percent = int(re.search(r"free percentage: (\d+)%", memory)[1])
    code = """import json, os, shutil, sys
mem = dict(line.split(':',1) for line in open('/proc/meminfo') if ':' in line)
cpu = list(map(int,open('/proc/stat').readline().split()[1:9]))
print(json.dumps(dict(available_kib=int(mem['MemAvailable'].split()[0]),
    swap_free_kib=int(mem['SwapFree'].split()[0]), disk_bytes=shutil.disk_usage(sys.argv[1]).free,
    load1=os.getloadavg()[0], cpus=os.cpu_count(), cpu_total=sum(cpu), cpu_idle=cpu[3]+cpu[4])))"""
    bb = json.loads(remote(shlex.join(["python3", "-B", "-c", code, setting("bb", "root")])))
    return {"time": time.time(), "mac_disk_bytes": available, "mac_memory_free_pct": percent,
            "mac_load": os.getloadavg(), "bb": bb}
