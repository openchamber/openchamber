"""Compiles the long parts of new Rust side by side, before the steps that need them.
    ahead.py KEPT KIND [...]      in packages/nsh of a place, with this folder's cargo-seen first in PATH
    cargo-seen/cargo ARGUMENTS    the real cargo, which also writes down such a command to KEPT

`nsh check`, `nsh package` and the build of the test window reach their long compile one after another, and `nsh package` describes the
app before it compiles the engine of the page. On 27 December four engine patches in a row spent 145 to 215 s of a package that way. The
landing queue does the same (land/worker.sh, cargo_ahead). The steps then find the crates made. What fails here or is unknown they do and
report themselves, so this never fails.
    KEPT/web.json, test.json, describe.json    the last such command of any place here, with its folder and environment
"""

import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

TEST, DESCRIBE, WEB = (f"nsh-app-openchamber-native-{name}" for name in ("test", "describe", "web"))
# Differs between places or commands and is nothing that Cargo reads.
OWN = ("LOOP_WORK", "LOOP_REPO", "OLDPWD", "PWD", "SHLVL", "_", "OPENCHAMBER_NSH_UNCOMPRESSED")


def kind(words):
    """Which of the long compiles this is, if any."""
    if "build" not in words:
        return None
    for name, crate in (("web", WEB), ("describe", DESCRIBE)):
        if words[-2:] == ["--profile", name] and crate in words:
            return name
    # `nsh test` describes the app with crates of the test program, so --bin comes with that name too.
    return "test" if TEST in words and not {"--profile", "--release", "--bin"} & set(words) else None


def settings():
    """With another wrapper, toolchain or profile a command of the last time would compile everything for nothing."""
    return hashlib.sha256(Path(os.environ["LOOP_REPO"], "packages/nsh/scripts/nsh").read_bytes() + os.environ["LOOP_CARGO_SETTINGS"].encode()).hexdigest()


def seen(own, words):
    """Runs the real cargo in place of this process. Build scripts run again when PATH is another, so it gets the one without this folder."""
    path = os.pathsep.join(folder for folder in os.environ["PATH"].split(os.pathsep) if os.path.realpath(folder) != own)
    os.environ["PATH"] = path
    words = [shutil.which("cargo", path=path) or sys.exit("cargo: not found"), *words]
    kept = os.environ.get("LOOP_CARGO_KEPT")
    if kept and (name := kind(words)):
        try:
            folder = Path(kept)
            folder.mkdir(exist_ok=True)
            new = folder / f"{name}.{os.getpid()}"
            new.touch(0o600)
            new.write_text(json.dumps({"settings": settings(), "words": words, "folder": os.getcwd(),
                                       "environment": {key: value for key, value in os.environ.items() if key not in OWN}}))
            new.replace(folder / f"{name}.json")
        except OSError as error:
            print(f"The command was not kept: {error!r}", file=sys.stderr)
    os.execv(words[0], words)


def start(kept, name):
    try:
        known = json.loads((kept / f"{name}.json").read_text())
    except (OSError, ValueError):
        return print(f"No command is known for {name} yet", flush=True)
    if known["settings"] != settings():
        return print(f"The command known for {name} is from another scripts/nsh", flush=True)
    # Locked, because the manifests can still be those of the Rust before: Cargo would throw out of the lock what they do not name, and the
    # steps would then compile other versions than the committed ones.
    at = known["words"].index("build") + 1
    environment = {**known["environment"], **{key: os.environ[key] for key in OWN if key in os.environ}}
    try:
        return subprocess.Popen([*known["words"][:at], "--locked", *known["words"][at:]], cwd=known["folder"], env=environment, stdin=subprocess.DEVNULL)
    except OSError as error:
        return print(f"{name} did not start: {error!r}", flush=True)


def main():
    kept, names = Path(sys.argv[1]), sys.argv[2:]
    # Patches the engine and writes the manifests, which both compiles read.
    if subprocess.run(["./scripts/nsh", "--version"], stdin=subprocess.DEVNULL).returncode:
        return
    running = [(name, process) for name in names if (process := start(kept, name))]
    for name, process in running:
        print(f"{name}: {process.wait() or 'compiled'}", flush=True)


if __name__ == "__main__":
    main()
