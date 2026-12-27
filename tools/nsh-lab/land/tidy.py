"""Keeps the Mac's disk free of what landed. Runs apart from everybody after a landing and after `land status`.

  tidy.py HOME BRANCH_REF

It removes copies whose work is on the branch, with `land drop`: that is `git worktree remove` without --force, so Git refuses by itself
when a file was edited. Files that somebody made in the copy's folder on the server stay there as an archive, for as long as the server keeps any. A copy with edits or commits of its own is never touched. While little disk is free, tidy.json lists those.

It also removes the pictures of comparisons. A landing needs only the scenario of its pair, so of a copy that is still there that stays."""

import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time

GIB = 2**30
EVERY = float(os.environ.get("NSH_TIDY_EVERY", 600))
# One of nine copies lands a second change, most of them within the hour. Other copies may wait for their author.
LANDED_IDLE, IDLE = 3600, 6 * 3600
PICTURES_KEPT, PICTURES_LEAST, PICTURES_CAP = 6 * 3600, 3600, float(os.environ.get("NSH_TIDY_CAP_GIB", 4)) * GIB
NEEDED = ("scenario", "pair.json")
LITTLE = float(os.environ.get("NSH_TIDY_LITTLE_GIB", 30)) * GIB
# What an install or a build makes. Any other ignored file is somebody's.
MADE = re.compile(r"(^|/)(node_modules|dist|\.nsh|\.cargo|\.tsbuild|__pycache__|\.DS_Store)(/|$)|catalog\.generated\.ts$")


def git(folder, *words):
    done = subprocess.run(["git", "--no-optional-locks", *words], cwd=folder, text=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    return done.stdout.strip() if done.returncode == 0 else None


def size(path):
    done = subprocess.run(["du", "-sk", str(path)], text=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    return int(done.stdout.split()[0]) * 1024 if done.stdout else 0


def modified(path):
    try:
        return path.stat().st_mtime
    except OSError:
        return 0


def used():
    """The folders in which a process works now, or None when nobody can say."""
    done = subprocess.run(["lsof", "-a", "-d", "cwd", "-Fn", "-u", str(os.getuid())], text=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    return [line[1:] for line in done.stdout.splitlines() if line.startswith("n")] or None


def edited(copy):
    """The files that are not as committed, without what a build makes. None when Git cannot say."""
    done = subprocess.run(["git", "--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=all", "--ignored=matching"], cwd=copy, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    if done.returncode:
        return None
    files, parts = [], iter(done.stdout.decode(errors="surrogateescape").split("\0")[:-1])
    for part in parts:
        if "R" in part[:2] or "C" in part[:2]:
            next(parts, None)  # The old name.
        if not (part.startswith("!! ") and MADE.search(part[3:])):
            files.append(part[3:])
    return files


def why_it_stays(copy, tip, idle=None):
    """What would be lost with this copy, "" when it was used lately, None when it may go. And since when nobody works in it."""
    pointer = copy / ".git"
    folder = Path(pointer.read_text().split("gitdir:", 1)[1].strip())
    # Not the lock: `copies` below makes it where it was missing.
    marks = [path for path in folder.glob("nsh-loop-*") if path.suffix != ".lock"]
    last = max(map(modified, (pointer, folder / "index", folder / "HEAD", folder / "nsh-landed", *marks)))
    idle = idle or (LANDED_IDLE if (folder / "nsh-landed").exists() else IDLE)
    if time.time() - last < idle:
        return "", last
    files = edited(copy)
    if files is None:
        return "Git cannot read it", last
    if files:
        # An edit of a file moves none of Git's own.
        return f"{len(files)} files not on the branch", max(last, *(modified(copy / name) for name in files))
    if git(copy, "merge-base", "--is-ancestor", "HEAD", tip) is None:
        return "commits not on the branch", last
    return None, last


def remove(home, copy, tip):
    """Whether it is gone. Looks at everything once more right before, because the copies before it took their time."""
    # Every loop command that uses the server holds this while it runs.
    folder = Path((copy / ".git").read_text().split("gitdir:", 1)[1].strip())
    with (folder / f"nsh-loop-{copy.name}.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return False
        busy = used()
        if busy is None or any(Path(one) == copy or copy in Path(one).parents for one in busy) or why_it_stays(copy, tip)[0] is not None:
            return False
        subprocess.run([str(home / "land"), "drop", copy.name, "--keep-saved"], stdin=subprocess.DEVNULL)
    return not copy.exists()


def copies(home, tip):
    removed, stay = [], []
    for copy in sorted(path for path in (home / "copies").iterdir() if (path / ".git").is_file()):
        try:
            why, last = why_it_stays(copy, tip)
            if why is None and remove(home, copy, tip):
                removed.append(copy.name)
            elif why and time.time() - last > IDLE:
                stay.append((copy, why, last))
        except (OSError, ValueError, IndexError) as error:
            if copy.exists():  # Otherwise its author dropped it meanwhile.
                print(f"{time.strftime('%d %H:%M:%S')} {copy.name} stays: {error!r}", flush=True)
    return removed, stay


def clear(run, whole):
    """Removes a run, or all of it but what a landing needs."""
    if whole:
        return shutil.rmtree(run, ignore_errors=True)
    for path in run.iterdir():
        if path.name not in NEEDED:
            shutil.rmtree(path, ignore_errors=True) if path.is_dir() and not path.is_symlink() else path.unlink(missing_ok=True)


def pictures(home):
    """Removes old pictures, and beyond the cap the oldest ones first."""
    root, runs = Path(tempfile.gettempdir()) / "nsh-loop", []
    for folder in root.iterdir() if root.is_dir() else ():
        try:
            if not folder.is_dir() or folder.is_symlink():
                continue
            here, kept = [run for run in folder.iterdir() if run.is_dir() and not run.is_symlink()], (home / "copies" / folder.name).exists()
            for run in here:
                whole = not (kept and (run / "scenario").is_dir())
                if whole or any(path.name not in NEEDED for path in run.iterdir()):
                    runs.append((modified(run), run, size(run), whole))
            if not here and time.time() - modified(folder) > PICTURES_KEPT and not any(folder.iterdir()):
                folder.rmdir()
        except OSError:
            pass  # Its command removed it meanwhile.
    total, freed = sum(run[2] for run in runs), 0
    for at, run, before, whole in sorted(runs, key=lambda one: one[0]):
        age = time.time() - at
        if age > PICTURES_KEPT or age > PICTURES_LEAST and total - freed > PICTURES_CAP:
            try:
                clear(run, whole)
            except OSError:
                pass
            freed += before - (size(run) if run.exists() else 0)
    for pattern in ("nsh-land-*.png", "nsh-recapture-*"):
        for path in root.parent.glob(pattern):
            if time.time() - modified(path) > 86400:
                shutil.rmtree(path, ignore_errors=True) if path.is_dir() else path.unlink(missing_ok=True)
    return freed


def main():
    home, tip = Path(sys.argv[1]), git(Path(sys.argv[1]) / "repo", "rev-parse", sys.argv[2])
    if not tip:
        return
    with (home / "tidy.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return
        if time.time() - modified(home / "tidy.json") < EVERY:
            return
        os.nice(10)
        removed, stay = copies(home, tip)
        freed = pictures(home)
        free = shutil.disk_usage(home).free
        shown = [{"copy": copy.name, "why": why, "idle": time.time() - last, "size": size(copy)} for copy, why, last in stay] if free < LITTLE else []
        part = home / "tidy.json.part"
        part.write_text(json.dumps({"at": time.time(), "stay": sorted(shown, key=lambda one: -one["size"])}))
        part.rename(home / "tidy.json")
        if removed or freed > GIB / 10:
            print(f"{time.strftime('%d %H:%M:%S')} removed {len(removed)} copies ({', '.join(removed)}) and {freed / GIB:.1f} GiB of pictures; {free / GIB:.0f} GiB free", flush=True)


if __name__ == "__main__":
    main()
