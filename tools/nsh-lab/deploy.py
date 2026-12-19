#!/usr/bin/env python3
"""Check the source inventory or install it in a new private directory."""

import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import stat
import sys

sys.dont_write_bytecode = True
from integration.machine import config_path, read_config

ROOT = Path(__file__).resolve().parent
INDEX = "sources.json"
REQUIRED = {
    "lab", "README.md", "START.md", "DOCUMENTATION.md", "deploy.py", "config/machine.example.json",
    "bootstrap/bootstrap.py", "integration/machine.py", "integration/compose.py", "integration/front.py",
    "integration/work.py", "integration/work_adapter.py", "integration/ssh_session.py", "integration/receipts.py",
    "integration/load_remote.py", "live/boundary.py", "live/shared.py", "live/identity.mjs", "live/stand.sh",
    "bootstrap/kit.py", "bootstrap/fixture/fixture-conversations.mjs",
    "live/lab", "live/isolate", "live/enter", "live/runtime-manifest.json", "gallery/lab", "replay/lab", "native/lab",
    "replay/drive/drive-260-run.sh", "native/windows/build.ps1", "handoff/handoff.py",
    "transport/probe.py", "servers/space", "capture/lab",
}
MODULES = {name.split("/")[0] for name in REQUIRED if "/" in name}
EXECUTABLES = {name for name in REQUIRED if Path(name).name in {"lab", "isolate", "enter", "space"}}


def check(condition, message):
    if not condition:
        raise ValueError(message)


def inventory(root):
    result = {}
    for directory, dirs, files in os.walk(root, onerror=raise_error):
        for name in dirs + files:
            path = Path(directory) / name
            rel = path.relative_to(root).as_posix()
            check(not path.is_symlink(), f"Source links are not portable: {rel}")
            if name in dirs:
                check(name not in {"__pycache__", "node_modules", ".git", "runs", "workspaces", "probe-identity"},
                      f"Generated directory in source: {rel}")
                continue
            if rel == INDEX:
                continue
            check(path.is_file() and not name.endswith((".pyc", ".log", ".pem", ".key", ".sock"))
                  and name not in {"machine.json", ".DS_Store", ".env", "ed25519"}, f"Unexpected source: {rel}")
            result[rel] = record(path)
    return result


def raise_error(error):
    raise error


def record(path):
    return {"sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            "executable": bool(path.stat().st_mode & stat.S_IXUSR)}


def verify(root, exact=False, modules=None):
    index = root / INDEX
    check(index.is_file() and not index.is_symlink(), "Expected a regular sources.json")
    data = json.loads(index.read_bytes())
    check(data["schema"] == 1 and isinstance(data["files"], dict), "Unsupported source inventory")
    def selected(name):
        return not modules or "/" not in name or name.split("/")[0] in modules

    entries = {k: v for k, v in data["files"].items() if selected(k)}
    missing = {name for name in REQUIRED if selected(name)} - entries.keys()
    check(not missing, f"Missing modules: {sorted(missing)}")
    for name, expected in entries.items():
        relative = PurePosixPath(name)
        check(not relative.is_absolute() and ".." not in relative.parts and "\\" not in name and ":" not in name
              and relative.as_posix() == name and name != INDEX, f"Invalid source path: {name}")
        path = root / name
        check(path.resolve() == path and path.is_file(), f"Missing or redirected source: {name}")
        actual = record(path)
        check(name not in EXECUTABLES or expected["executable"], f"Missing executable flag: {name}")
        check(actual["sha256"] == expected["sha256"] and type(expected["executable"]) is bool
              and (os.name == "nt" or actual["executable"] == expected["executable"]), f"Source mismatch: {name}")
    if exact:
        unexpected = {name for name in inventory(root) if selected(name)} - entries.keys()
        check(not unexpected, f"Unlisted source files: {sorted(unexpected)}")
    return entries


def install(entries, modules):
    config = read_config()
    machine = config["machines"][config["local"]]
    target = Path(machine["root"])
    check(target.is_absolute() and target.resolve() == target, "Use a direct, absolute installation directory")
    for other in [ROOT, config_path().resolve(), *(Path(machine[k]).resolve() for k in ("proof", "base") if k in machine)]:
        check(not target.is_relative_to(other) and not other.is_relative_to(target),
              "Keep the lab, source, configuration, proof tools and sealed base separate")
    previous = os.umask(0o077)
    try:
        target.mkdir(mode=0o700)
    except BaseException:
        os.umask(previous)
        raise
    try:
        for name, entry in entries.items():
            path = target / name
            path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, path)
            path.chmod(0o700 if entry["executable"] else 0o600)
        shutil.copyfile(ROOT / INDEX, target / INDEX)
        check(verify(target, exact=True, modules=modules) == entries, "The inventory changed during installation")
        if "live/lab" in entries:
            (target / "live/runs").mkdir()
    except BaseException:
        shutil.rmtree(target)
        raise
    finally:
        os.umask(previous)
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("verify", "install", "inventory"))
    parser.add_argument("--source", action="store_true", help="Also reject unlisted files in the source tree")
    parser.add_argument("--module", action="append", choices=sorted(MODULES),
                        help="Limit the operation to selected modules, integration, config and root files")
    args = parser.parse_args()
    modules = set(args.module) | {"integration", "config"} if args.module else None
    if modules and modules.intersection({"live", "bootstrap"}):
        modules.update({"bootstrap", "live"})
    if args.command == "inventory":
        if modules:
            parser.error("The inventory must cover the complete distribution")
        check(os.name == "posix", "Generate the inventory from a POSIX checkout")
        files = inventory(ROOT)
        check(REQUIRED <= files.keys(), f"Missing modules: {sorted(REQUIRED - files.keys())}")
        print(json.dumps({"schema": 1, "files": files}, indent=2, sort_keys=True))
        return
    entries = verify(ROOT, exact=args.source or args.command == "install", modules=modules)
    root = install(entries, modules) if args.command == "install" else ROOT
    print(json.dumps({"root": str(root), "files": len(entries), "verified": True}))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, TypeError, KeyError) as error:
        sys.exit(f"Lab deployment failed: {error}")
