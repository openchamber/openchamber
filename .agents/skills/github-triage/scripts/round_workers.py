"""Read-only availability snapshot for the round owner."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import os
from pathlib import Path
import re
import subprocess


POOL = Path.home() / ".agents/skills/workers-pool/SKILL.md"
PROBES = {
    "Linux VM": ("linux", "echo reachable; awk '/^MemAvailable:/ {print $2}' /proc/meminfo; cut -d' ' -f1 /proc/loadavg"),
    "Windows laptop": ("windows", "echo reachable"),
}


def targets():
    path = POOL.resolve(strict=True)
    if not path.is_relative_to(Path.home().resolve() / ".agents") or not path.is_file():
        return {}
    for part in (path, *path.parents):
        if part == Path.home().resolve():
            break
        info = part.stat()
        if info.st_uid != os.getuid() or info.st_mode & 0o022:
            return {}
    table = [[cell.strip() for cell in line.strip("|").split("|")]
             for line in path.read_text().splitlines() if line.startswith("|") and line.endswith("|")]
    if not table or len(set(table[0])) != len(table[0]):
        return {}
    rows = {cells[0]: cells for cells in table if cells[0] in ("Use it", "SSH")}
    result = {}
    for index, name in enumerate(table[0]):
        if name not in PROBES or rows["Use it"][index] != "any time":
            continue
        match = re.fullmatch(r"`((?:[a-zA-Z0-9_][\w.-]*@)?[a-zA-Z0-9][a-zA-Z0-9.-]*)`(?: \(home network only\))?",
                             rows["SSH"][index])
        if match:
            result[name] = match[1]
    return result


def probe(item):
    name, destination = item
    label, command = PROBES[name]
    result = {"worker": label, "reach": "unknown", "capacity": "unknown"}
    try:
        process = subprocess.run(
            ["/usr/bin/ssh", "-nT", "-F", "/dev/null", "-oBatchMode=yes", "-oStrictHostKeyChecking=yes",
             "-oUpdateHostKeys=no", "-oConnectTimeout=2", "-oConnectionAttempts=1", "-oClearAllForwardings=yes",
             "-oForwardAgent=no", "-oAddKeysToAgent=no", "--", destination, command],
            stdin=subprocess.DEVNULL, capture_output=True, timeout=4, text=True,
            env={"PATH": "/usr/bin:/bin", "SSH_AUTH_SOCK": os.environ.get("SSH_AUTH_SOCK", ""),
                 "SSH_ASKPASS_REQUIRE": "never"})
        lines = process.stdout.strip().splitlines()
        if lines and lines[0].strip() == "reachable":
            result["reach"] = "reachable"
            if label == "linux" and len(lines) == 3 and lines[1].isdigit() and re.fullmatch(r"\d+\.\d+", lines[2]):
                result.update(availableKiB=int(lines[1]), load1=float(lines[2]))
        elif process.returncode:
            result["reach"] = "unavailable"
    except subprocess.TimeoutExpired:
        result["reach"] = "timeout"
    except (OSError, ValueError):
        pass
    return result


def snapshot():
    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            workers = list(pool.map(probe, targets().items()))
    except (OSError, ValueError, IndexError, KeyError, RuntimeError):
        workers = []
    return {"checkedAt": datetime.now(timezone.utc).isoformat(), "workers": workers}
