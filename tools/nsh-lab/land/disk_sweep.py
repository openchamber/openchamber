#!/usr/bin/env python3
"""Keep room on the build worker by deleting build output that the next build makes again, and nothing else.

A cache is a Cargo profile folder: one that holds Cargo's own lock file beside the folders Cargo
fills. It is deleted only while this script holds that lock and no program runs from it, so a build
never loses files under its feet; the next build there compiles again.

  disk_sweep.py WORKERS [--keep NAME ...] [--cap GIB] [--floor GIB] [--urgent GIB] [--dry-run]

Every top folder of WORKERS may hold --cap of caches. Under --floor free, idle caches go from the
longest unused on, whoever owns them. Under --urgent free, recent ones go too.

The bundles `nsh test` leaves in `.nsh/test/build` count as a cache too, idle ones only.
An argument that starts with @ names a file with one argument a line.
"""

import argparse
import contextlib
import fcntl
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time

GIB = 1 << 30
LOCKS = (".cargo-build-lock", ".cargo-artifact-lock", ".cargo-lock")
SKIPPED = {"node_modules", ".git", "registry", "incremental", "deps", ".fingerprint"}


def profiles(top):
    """Cargo's profile folders under `top`, without following links."""
    for folder, names, files in os.walk(top):
        if folder.endswith("/.nsh/test/build"):
            names[:] = []
            yield Path(folder)
        elif any(lock in files for lock in LOCKS) and {"build", "incremental", "deps", ".fingerprint", "examples"} & set(names):
            names[:] = []
            yield Path(folder)
        else:
            names[:] = [name for name in names if name not in SKIPPED]


def size(folder):
    result = subprocess.run(["du", "-xsB1", str(folder)], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    return int(result.stdout.split()[0]) if result.stdout else 0


def is_bundles(folder):
    return folder.parts[-3:] == (".nsh", "test", "build")


def last_used(folder):
    """Cargo touches its lock or one of these folders in every build that does something; a bundle is rewritten in place."""
    newest = 0
    if is_bundles(folder):
        for path in folder.rglob("*"):
            with contextlib.suppress(OSError):
                newest = max(newest, path.lstat().st_mtime)
    for path in (folder, *(folder / name for name in (*LOCKS, "build", "incremental", "deps", ".fingerprint", "examples"))):
        with contextlib.suppress(OSError):
            newest = max(newest, path.stat().st_mtime)
    return newest


def in_use(folder):
    """A program runs from the cache, or a test runner was started on the checkout whose bundles these are."""
    tests = os.fsencode(folder.parent) if is_bundles(folder) else None
    for process in Path("/proc").glob("[0-9]*"):
        with contextlib.suppress(OSError):
            if os.readlink(process / "exe").startswith(f"{folder}/"):
                return True
        with contextlib.suppress(OSError):
            if tests and tests in (process / "cmdline").read_bytes():
                return True
    return False


def delete(folder):
    """False when a build or a program uses the cache now."""
    held = []
    try:
        for name in LOCKS:
            with contextlib.suppress(FileNotFoundError):
                file = (folder / name).open("r+")
                held.append(file)
                fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if in_use(folder):
            return False
        # Its lock files stay: a build that waits on one must not continue beside a build with a new one.
        for path in folder.iterdir():
            if path.name in LOCKS:
                continue
            if path.is_dir() and not path.is_symlink():
                shutil.rmtree(path, ignore_errors=True)
            else:
                path.unlink(missing_ok=True)
        return True
    except OSError:  # A build holds it, or its owner is deleting it now.
        return False
    finally:
        for file in held:
            file.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0], fromfile_prefix_chars="@")
    parser.add_argument("workers", type=Path)
    parser.add_argument("--keep", action="append", default=[], help="a top folder to leave alone")
    parser.add_argument("--cap", type=float, default=15)
    parser.add_argument("--floor", type=float, default=60)
    parser.add_argument("--urgent", type=float, default=35)
    parser.add_argument("--idle", type=float, default=20, help="minutes without a build that make a cache idle")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    root = args.workers.resolve()
    turn = (root / ".disk-sweep.lock").open("a")
    fcntl.flock(turn, fcntl.LOCK_EX)

    def free():
        return shutil.disk_usage(root).free / GIB

    loop = root / "nsh-loop/kit/worker.py"
    if loop.is_file() and not args.dry_run:
        subprocess.run([sys.executable, "-B", str(loop), "sweep"], check=True)
    caches = []
    for top in sorted(root.iterdir()):
        if top.is_dir() and not top.is_symlink() and top.name not in args.keep and not top.name.startswith(("nsh-loop", "nsh-lab", "nsh-slots")):
            caches += [{"top": top.name, "path": path, "used": last_used(path), "size": size(path) / GIB} for path in profiles(top)]
    caches = sorted((cache for cache in caches if cache["size"] >= 0.05), key=lambda cache: cache["used"])
    freed = 0

    def sweep(cache, why):
        nonlocal freed
        minutes = (time.time() - cache["used"]) / 60
        done = args.dry_run or delete(cache["path"])
        print(f"{time.strftime('%F %T')} {'would delete' if args.dry_run else 'deleted' if done else 'in use, kept'} "
              f"{cache['size']:.1f} GiB, idle {minutes:.0f} min, {why}: {cache['path']}")
        if done:
            freed += cache["size"] if args.dry_run else 0
            caches.remove(cache)

    def idle(cache, minutes):
        if is_bundles(cache["path"]):
            minutes = max(minutes, args.idle)  # Cargo's lock does not cover bundles.
        return time.time() - cache["used"] > minutes * 60

    for top in {cache["top"] for cache in caches}:
        for cache in [cache for cache in caches if cache["top"] == top]:
            if sum(other["size"] for other in caches if other["top"] == top) > args.cap and idle(cache, args.idle):
                sweep(cache, f"over {args.cap:g} GiB in {top}")
    for limit, minutes in ((args.floor, args.idle), (args.urgent, 2)):
        for cache in list(caches):
            if free() + freed >= limit:
                break
            if idle(cache, minutes):
                sweep(cache, f"under {limit:g} GiB free")
    if free() + freed < args.urgent:
        print(f"{time.strftime('%F %T')} still only {free() + freed:.0f} GiB free", file=sys.stderr)


if __name__ == "__main__":
    main()
