#!/usr/bin/env python3
"""Take finished NSH changes to the shared branch and the web preview, all that wait in one batch."""

import argparse
import atexit
import base64
import contextlib
import ctypes
import difflib
import fcntl
import functools
import hashlib
import io
import json
import lzma
import math
import os
from pathlib import Path
import re
import shlex
import shutil
import signal
import socket
import sqlite3
import struct
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
import uuid

ROOT = Path(os.environ.get("NSH_LAND_HOME", Path.home() / ".openchamber-nsh/land"))
REPO = ROOT / "repo"
BRANCH = "port/nsh"
TIP = f"refs/remotes/origin/{BRANCH}"
MAIN = "refs/remotes/origin/main"
SOURCE = os.environ.get("NSH_LAND_SOURCE", TIP)
WORKER = "tools/nsh-lab/land/worker.sh"
QUEUE = ROOT / "queue"
# One folder for each landed commit whose pair has not been played again on the branch.
REPLAYS = ROOT / "replays"
# Two changes of these have rules of their own where Git sees a conflict: programs write the first two, the third is a list.
INVENTORY = "tools/nsh-lab/sources.json"
LAYOUTS = "packages/nsh/tools/test-layouts/react.jsonl.xz"
# The lists of patches: of the engine, of opencode-kit and of the JSX compiler. The order is in them, not in the names.
SERIES = tuple(f"packages/nsh/patches/{name}/series" for name in ("nsh", "opencode-kit", "nsh-compiler"))
NAMED_IMPORT = re.compile(r'import (type )?\{ ([^{}]+) \} from ("[^"]+");\n')
CONFLICT = re.compile(r"^<{29} .*\n((?:.*\n)*?)\|{29} .*\n((?:.*\n)*?)={29}\r?\n((?:.*\n)*?)>{29} .*\n", re.M)
SHOWN = 40  # Lines of one such place in a refusal.
# A round takes everything that waits: it lasts about as long for thirty changes as for one, and each was checked by itself
# before it came here. Only after a failure does a change get a smaller limit, until the culprit is alone.
BATCH = 1000
# What the compiled part of the app is made of. worker.sh has the same list.
RUST = [*(f"packages/nsh/{name}" for name in ("nsh.json", "scripts/nsh", "scripts/nsh-patches.sh", "nsh-rust.lock", "ext", "patches")), "packages/nsh/tools/i18n/catalog.mjs", "packages/nsh/tools/i18n/codegen.mjs", "packages/ui/src/lib/i18n/messages"]
# The changes that the worker compiles or has compiled beside the rounds.
WARM = ROOT / "warm.json"
# The next changes with new Rust, which the worker compiles on top of those in WARM before they have landed, one such compile at a time.
SPEC = ROOT / "spec.json"
SPECULATED = ROOT / "speculated.jsonl"
SPECULATION_OFF = 78
# Seconds until it asks again whether the worker has room for that.
LOOKS = float(os.environ.get("NSH_LAND_LOOKS", 15))
# Changes with new Rust that are still being checked by their authors, one file for each copy.
EARLY = ROOT / "early"
# The branch can get other Rust while one compiles. It compiles once more, and after that it does not give way again.
RECOMPILES = 1
# Seconds that a change may still come for what was compiled before it was submitted. The worker keeps its layer for two hours.
COMPILED_FOR = 90 * 60
# For so long nobody else's early compile takes the place of one that is done. Of 29 on 26 December 9 of the 11 that were used were used within
# 7 minutes. The others kept the place for 20 minutes for nobody, and 44 of 65 landings compiled only after they were submitted.
KEPT_FOR = 7 * 60
# A change that comes this soon after a compile for the queue started joins it, and the compile starts again with both. Else it waits for that
# compile, that round and its own compile: 566 s once, for coming a minute late. Played through a day of landings, more than this gains nothing.
JOINS_FOR = float(os.environ.get("NSH_LAND_JOINS", 120))
# Contents of the files that make a base with which the worker has prepared one, the newest last.
REHEARSED = ROOT / "rehearsed.json"
REHEARSALS = 3
# What makes a base for the edit loop, without what only plays pages. worker.sh has the same lists.
BASE_MAKERS = re.compile(r"^(tools/nsh-lab/loop/[^/]+\.(py|ts|mjs|js|conf)|tools/nsh-lab/land/build|packages/nsh/patches/nsh-compiler/.*|packages/nsh/scripts/nsh[^/]*|packages/nsh/nsh\.json)$")
ONLY_PLAY = re.compile(r"^tools/nsh-lab/loop/((play|side|driver|motion|probe|profile|wasm-names|native-compare|native-diff|texts)\.mjs|(held-clock|page-kit)\.js|(findings|sweep|load)\.py)$")
# For so long an early request counts: it can stand behind a compile that is kept, or start again after a landing.
ASKED_FOR = 40 * 60
# What became of each early compile, one line each. On 26 December 95 of 116 landings with new Rust had compiled only after they were submitted, and
# nothing told whether nobody had asked earlier, the place was taken or another landing had made it worthless.
EARLY_LOG = ROOT / "early.jsonl"
# From the worker. Every other failure of a compile is the machine's.
DOES_NOT_COMPILE = 65
# A check takes a round of its own, so changes that can land go before it unless it has waited this long.
CHECK_YIELDS = 30 * 60
# `land hold`: the copy that goes first, and for how long at most. One attempt of a change in 57 files took over an hour with all its tests.
HOLD, HELD_FOR = ROOT / "hold.json", int(os.environ.get("NSH_LAND_HELD", 90 * 60))
# After a fault of the machine. A full disk needs minutes, and four quick tries would refuse the change.
REST = float(os.environ.get("NSH_LAND_REST", 20))  # Between two looks for a newly prepared tip.
# Two looks of the same author for a turn. Rounds of others start at once.
TURN_PAUSE = min(2, REST / 4)
PAUSE = int(os.environ.get("NSH_LAND_PAUSE", 120))
# Seconds between two looks at whether a request for a compile is done.
LOOK = min(5, PAUSE) or 0.2
# Pairs that play at a time. Each also waits for memory on the server by itself.
PLAYERS = 3
# Seconds for one pair: to play it, and in all once it differed and the cause is looked for. Waiting in the line counts, because
# its place holds disk meanwhile. One search once went on for five hours, and nothing else played.
PLAYING, SEARCHING = float(os.environ.get("NSH_LAND_PLAYING", 1800)), 2 * float(os.environ.get("NSH_LAND_PLAYING", 1800))
# A pair that has waited longer is listed and leaves the line. Agents must not wait for replays. It plays when hardly anything else
# waits: one such pair at a time, the newest landing first.
LATE = 3600
LATE_KEPT = 3 * 86400
# A new pair without room asks again within this time, unless it plays or is done by then.
REFUSED_FOR = 60
# A pair of one landed change plays this often before anybody is blamed: a busy machine or a late row makes one differ too.
TRIES = 3
DIFFERS = 10  # `_replay` ends with this only for a difference. A fault of the machine has other codes, most often 1.
STALE, LOOKS_BACK = 2 * 3600, 14 * 86400  # `land stale`: a copy untouched for so long, and how far back it looks for its work and its session.
LANDED = "nsh-landed"  # In the Git folder of a copy: when its last landed change was submitted.
OWN_CODE = ("tools/nsh-lab/land/land.py",)
MOVED = "something landed in the same files and is not prepared yet, which may be the repair"
LOOKS_DIFFERENT = "KNOWN, LOOKS DIFFERENT NOW  "  # `replay` in loop/loop starts such a line with this.
UNBUILT = 13  # The page of these files does not build.
SILENCE = float(os.environ.get("NSH_LAND_SILENCE", 600))  # A connection that died. A pair speaks at every scenario and every 30 s of waiting.
# More commits than this taken back in an hour come from the lab or from React, not from that many changes.
REVERTS = 3
# Only tests read these, and React's stored layouts and pictures. The app is compiled with some of the fixtures.
UNDRAWN = re.compile(r"\.md$|\.test\.tsx?$|^packages/nsh/tests/(?!fixtures/)|^packages/nsh/tools/test-layouts/|^packages/nsh/units/[^/]+/react\.")
REVERTED = re.compile(r"^This takes back [0-9a-f]{40}\.", re.M)
OWN_TESTS, CHOSEN = "the tests of the lab", "the tests that loop test chooses"
PAIR_OPTIONS = "only", "sides", "theme", "before"  # Not --held: such a pair is no proof.
SUBJECT = re.compile(r"(feat|fix|perf|refactor|docs|test|build|ci|chore|style|revert)(\([a-z0-9,/ -]+\))?!?: \S.*")


# What a change to the looks, the wording or one component consists of. Everything else, such as state, sync, sign-in, the start of the
# app, `packages/ui`, Rust, the engine and the lab, takes the whole way. So do the page's files that decide which links open and which file
# names are safe.
SMALL = re.compile(r"\.md$|^packages/nsh/(units|snapshots)/|^packages/nsh/tests/(?!helpers/|fixtures/)|^packages/nsh/tools/test-layouts/react\.jsonl\.xz$|^tools/nsh-lab/loop/scenarios/|^tools/nsh-lab/sources\.json$"
                   r"|^packages/nsh/src/(ui|chat|mobile|screens|layout)/|^packages/nsh/src/(app/[^/]+|ported)/.*\.(tsx|css)$|^packages/nsh/(App|src/.*)\.test\.tsx?$"
                   r"|^packages/nsh/harness/fixtures/|^packages/nsh/src/web/page/(components/(?!controls\.|drop-zone\.)|pieces/)|^packages/nsh/src/web/page/utilities\.generated\.json$")
SHARED = re.compile(r"(?i)sync|store|auth|sign-?in|login|token|trust|secur|permission|credential|pairing|password|secret|relay|transport|(^|[/-])(state|session-events|bridge)[-./]")
FEW = 12  # Source files.
# No pair opens any of this, so none is asked for.
UNPLAYED = re.compile(r"\.md$|^tools/nsh-lab/(land/|loop/tests/|sources\.json$)")


class Refused(Exception):
    """The change did not land; the message says what the author does next."""


def git(*args, cwd=REPO, env=None, data=None, check=True):
    result = subprocess.run(["git", *args], cwd=cwd, env={**os.environ, **(env or {})}, input=data,
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if check and result.returncode:
        raise Refused(f"git {args[0]} failed: {result.stderr.decode(errors='replace').strip()}")
    return result if not check else result.stdout.decode().strip()


def config():
    settings = json.loads((ROOT / "config.json").read_text())
    # A worker that disappears must not hold the landing lock: SSH gives up after two minutes of silence.
    settings["ssh"] += ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=8"]
    return settings


def worker(*args, output=None, gives_way=None):
    """Runs the worker's script. With `gives_way` it is asked now and then whether to stop."""
    settings = config()
    root = shlex.quote(settings["root"])
    script = git("rev-parse", f"{SOURCE}:{WORKER}")
    body = git("cat-file", "blob", script)
    # The limit keeps a hung build from holding the turn; a wait for disk and a cold build with a changed engine patch fit in it.
    start = (f'set -e; export NSH_LAND_ROOT="$HOME"/{root}; mkdir -p "$NSH_LAND_ROOT/bin"; f="$NSH_LAND_ROOT/bin/{script}"; '
             f'cat > "$f.$$"; mv "$f.$$" "$f"; exec timeout -k 30 60m bash "$f" {shlex.join(args)}')
    command, streams = [*settings["ssh"], settings["host"], start], {"stdout": output, "stderr": None if output in (None, subprocess.PIPE, subprocess.DEVNULL) else subprocess.STDOUT}
    if not gives_way:
        return subprocess.run(command, input=body.encode() + b"\n", **streams)
    with subprocess.Popen(command, stdin=subprocess.PIPE, **streams) as process:
        with contextlib.suppress(BrokenPipeError):
            process.stdin.write(body.encode() + b"\n")
            process.stdin.close()
        while True:
            with contextlib.suppress(subprocess.TimeoutExpired):
                process.wait(5)  # First, so that the script above has arrived whole.
            if process.poll() is not None:
                break
            if gives_way():
                process.terminate()  # The next `warm` stops what still runs on the worker.
                process.wait()
                raise GaveWay
        return process


class GaveWay(Exception):
    """A change in the queue needs the worker more."""


@contextlib.contextmanager
def turn():
    with (ROOT / "lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print("Another change is landing; waiting for the turn")
            fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def fetch():
    with (ROOT / "fetch.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        for left in (2, 1, 0):
            try:
                git("fetch", "-q", "origin", f"+refs/heads/{BRANCH}:{TIP}")
                break
            except Refused as error:
                # `git worktree add` gives a new copy a HEAD of zeros for a moment, and a fetch that sees it gives up.
                if not left or "bad object worktrees/" not in str(error):
                    raise
                time.sleep(0.3)
    return git("rev-parse", TIP)


def commit_tree(tree, parent, message, merged=None):
    return git("commit-tree", tree, "-p", parent, *(["-p", merged] if merged else []), data=message.encode())


def snapshot(copy):
    """The copy's files as a tree, without touching its index."""
    with tempfile.TemporaryDirectory() as folder:
        index = {"GIT_INDEX_FILE": str(Path(folder) / "index")}
        # With its time: Git looks into a file as old as the index, which an edit within the same second needs.
        shutil.copy2(git("rev-parse", "--path-format=absolute", "--git-path", "index", cwd=copy), index["GIT_INDEX_FILE"])
        git("add", "-A", cwd=copy, env=index)
        return git("write-tree", cwd=copy, env=index)


def tree_with(commit, files):
    """`commit`'s tree with `files` written over it: {path: None | [kind, bytes]}."""
    with tempfile.TemporaryDirectory() as folder:
        index = {"GIT_INDEX_FILE": str(Path(folder) / "index")}
        git("read-tree", commit, env=index)
        entries = []
        for path, item in files.items():
            if item is None:
                entries.append(f"0 {'0' * 40}\t{path}")
            elif item[0] in ("f", "x"):
                blob = git("hash-object", "-w", "--stdin", data=item[1])
                entries.append(f"{'100755' if item[0] == 'x' else '100644'} {blob}\t{path}")
            elif item[0] != "d":
                raise Refused(f"The delta has a link at {path}; land it from a copy")
        git("update-index", "-z", "--index-info", env=index, data="".join(entry + "\0" for entry in entries).encode())
        return git("write-tree", env=index)


def read_change(args):
    """(base commit, changed commit) of what the author hands over."""
    if args.delta:
        result = worker("delta", args.delta, output=subprocess.PIPE)
        if result.returncode:
            raise Refused("The lab did not return that delta; take it from `./lab work status`")
        delta = json.loads(result.stdout)
        base = next((line.split()[0] for line in git("log", "--format=%H %T", TIP).splitlines() if line.split()[1] == delta["base"]), None)
        if base is None:
            raise Refused(f"No commit of {BRANCH} holds the lab's base {delta['base']}")
        files = {path: item and [item[0], base64.b64decode(item[1]) if item[1] is not None else None]
                 for path, item in delta["files"].items()}
        return base, commit_tree(tree_with(base, files), base, "lab delta")
    copy = Path(args.copy).resolve() if args.copy else Path(git("rev-parse", "--show-toplevel", cwd=Path.cwd()))
    if git("rev-parse", "--path-format=absolute", "--git-common-dir", cwd=copy) != str((REPO / ".git").resolve()):
        raise Refused(f"{copy} is not a landing copy; make one with `land copy NAME`")
    base = git("merge-base", "HEAD", TIP, cwd=copy)
    return base, commit_tree(snapshot(copy), base, "copy")


def merged_main(args, base):
    """The commit of main that the copy merges, committed there or still in progress; None for an ordinary change."""
    if args.delta:
        return None
    copy = Path(args.copy or ".").resolve()
    if git("ls-files", "--unmerged", cwd=copy):
        raise Refused("The copy has conflicts that are not resolved: fix them and `git add` the files")
    parents = [parent for line in git("rev-list", "--merges", "--parents", f"{base}..HEAD", "--not", TIP, cwd=copy).splitlines()
               for parent in line.split()[2:]]
    parents += git("rev-parse", "-q", "--verify", "MERGE_HEAD", cwd=copy, check=False).stdout.decode().split()
    parents = [parent for parent in dict.fromkeys(parents) if git("merge-base", "--is-ancestor", parent, TIP, check=False).returncode]
    if not parents:
        return None
    with (ROOT / "fetch.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        git("fetch", "-q", "origin", f"+refs/heads/main:{MAIN}")
    for parent in parents:
        if git("merge-base", "--is-ancestor", parent, MAIN, check=False).returncode:
            raise Refused(f"{parent[:10]} is not on GitHub's main. A merge may only bring commits of main.")
    # Merged in several steps: the last one holds the others.
    return next(parent for parent in parents
                if not any(git("merge-base", "--is-ancestor", other, parent, check=False).returncode for other in parents))


def gate_base(commit, parent):
    """What the code checks compare with. A merge is compared with the same merge made by git alone, where main wins
    every conflict; compared with the branch, all of main would count as this author's findings."""
    parents = git("rev-parse", f"{commit}^@").splitlines()
    if len(parents) == 1:
        return parent
    tree = git("merge-tree", "--write-tree", "--no-messages", "--name-only", "-X", "theirs", *parents, check=False).stdout.decode().split("\n")[0]
    return commit_tree(tree, parents[1], "what git merges by itself")


def content(commit, path):
    return subprocess.run(["git", "cat-file", "blob", f"{commit}:{path}"], cwd=REPO, stdout=subprocess.PIPE, check=True).stdout


def layouts(commit):
    """React's layouts: {(unit, scheme): its line}."""
    found = {}
    for line in lzma.decompress(content(commit, LAYOUTS)).decode().split("\n")[:-1]:
        sample = json.loads(line)
        found[sample["unit"], sample["scheme"]] = line + "\n"
    return found


def merged_layouts(base, change, tip, _):
    """The archive of React's layouts with the lines of both sides, or None if both changed the same one. Git sees one binary file."""
    before, mine, theirs = layouts(base), layouts(change), layouts(tip)
    for key in before.keys() | mine.keys():
        if mine.get(key) == before.get(key):
            continue
        if theirs.get(key) not in (before.get(key), mine.get(key)):
            return None
        theirs.pop(key, None)
        if key in mine:
            theirs[key] = mine[key]
    # Order and settings are those of `write` in the loop's captures.py: the same layouts give the same bytes.
    ordered = sorted(theirs.items(), key=lambda item: "/".join(item[0]))
    return lzma.compress("".join(line for _, line in ordered).encode(), preset=6)


def merged_series(base, change, tip, path):
    """A list of patches of the branch as the change edits them: without those it took out, with its own before the patch that its
    author put them before, else last. None if the sides have the same patches in another order. Whether they apply on top of each other
    shows when the engine is prepared, before it compiles, and the patch that does not is named there."""
    before, mine, theirs = ([line for line in content(commit, path).decode().splitlines() if line] for commit in (base, change, tip))
    # The same patch, but another part of it on each side.
    if len({line.split()[0] for line in {*mine, *theirs}}) < len({*mine, *theirs}):
        return None
    if any([line for line in one if line in other] != [line for line in other if line in one] for one, other in ((mine, before), (theirs, before), (mine, theirs))):
        return None
    both = [line for line in theirs if line in mine or line not in before]
    after = None
    for line in reversed(mine):
        if line not in before and line not in both:
            both.insert(both.index(after) if after else len(both), line)
        if line in both:
            after = line
    return "".join(line + "\n" for line in both).encode()


def inventory(tree):
    """What `deploy.py inventory` writes for the lab in this tree."""
    lab, found = str(Path(INVENTORY).parent) + "/", {}
    packed = subprocess.run(["git", "archive", tree, lab], cwd=REPO, stdout=subprocess.PIPE, check=True).stdout
    with tarfile.open(fileobj=io.BytesIO(packed)) as tar:
        for entry in tar:
            if entry.isfile() and entry.name != INVENTORY:
                found[entry.name[len(lab):]] = {"sha256": hashlib.sha256(tar.extractfile(entry).read()).hexdigest(), "executable": bool(entry.mode & 0o100)}
    return (json.dumps({"schema": 1, "files": found}, indent=2, sort_keys=True) + "\n").encode()


def lines_of(text):
    """Not `splitlines`, which also ends a line at characters that a source file holds inside one."""
    return re.findall(r"[^\n]*\n|[^\n]+", text)


def apart(base, mine, theirs):
    """Both edits, where each rewrote other pieces of `base`, even next to each other. Git asks for an untouched line between them.
    None if they meet, or if one only adds something there or both add beside each other, because nothing says then which comes first."""
    one, two = ([(a, b, side[c:d]) for kind, a, b, c, d in difflib.SequenceMatcher(None, base, side, False).get_opcodes() if kind != "equal"] for side in (mine, theirs))
    if any(max(a, c) < min(b, d) or a <= d and c <= b and (a == b or c == d or len(added) > b - a and len(other) > d - c)
           for a, b, added in one for c, d, other in two):
        return None
    merged = list(base)
    for a, b, pieces in sorted(one + two, key=lambda edit: edit[0], reverse=True):
        merged[a:b] = pieces
    return merged


def names_of(lines):
    """{(module, "type " or None): names}, or None if a line is anything but such an import or a module comes twice."""
    found = {}
    for line in lines:
        match = NAMED_IMPORT.fullmatch(line)
        if not match or (match[3], match[1]) in found:
            return None
        found[match[3], match[1]] = [name.strip() for name in match[2].split(",") if name.strip()]
    return found


def imports_together(base, mine, theirs):
    """The names that either side added to the imports, without those that either took out. The types tell if one is missing."""
    before, own, other = names_of(base), names_of(mine), names_of(theirs)
    if before is None or own is None or other is None:
        return None
    merged = []
    for key in [*other, *(key for key in own if key not in other)]:
        old, now = before.get(key, []), own.get(key, [])
        names = [name for name in other.get(key, []) if name in now or name not in old]
        names += [name for name in now if name not in old and name not in names]
        if names:
            merged.append(f"import {key[1] or ''}{{ {', '.join(names)} }} from {key[0]};\n")
    return merged


def merged_text(path, base, change, tip):
    """(the file with both edits, the places that a person has to put together). Those keep Git's marks in the file."""
    with tempfile.TemporaryDirectory() as folder:
        sides = []
        for name, commit in (("tip", tip), ("base", base), ("change", change)):
            sides.append(Path(folder) / name)
            sides[-1].write_bytes(content(commit, path))
        # Marks of another length than those that a file about conflicts may hold itself.
        found = git("merge-file", "-p", "--diff3", "--marker-size=29", "-L", "the branch", "-L", "before both", "-L", "yours", *map(str, sides), check=False)
        if any(not side.read_bytes().endswith(b"\n") for side in sides):
            raise ValueError(path)  # Git adds the end of the last line before a mark.
    text, left = found.stdout.decode(errors="surrogateescape"), []
    # It ends with the number of conflicts, at most 127, or with more if this is not a text.
    if not 0 < found.returncode < 127 or len(CONFLICT.findall(text)) != found.returncode:
        raise ValueError(path)

    def together(match):
        theirs, before, mine = (lines_of(part) for part in match.groups())
        both = apart(before, mine, theirs)
        if both is None and SCRIPT.search(path):
            both = imports_together(before, mine, theirs)
        if both is None and path.endswith(".md"):  # One line there is a paragraph.
            both = apart(*(re.findall(r".*?[.!?:] |.*\n", "".join(side)) for side in (before, mine, theirs)))
        if both is None:
            left.append(f"<<<<<<< the branch\n{match[1]}||||||| before both\n{match[2]}=======\n{match[3]}>>>>>>> yours\n")
            return left[-1]
        return "".join(both)
    return CONFLICT.sub(together, text).encode(errors="surrogateescape"), left


def settle(tree, conflicts, base, change, tip, marks=False):
    """(the tree with both edits in the files where Git sees a conflict, {path: the places that remain}). The tree is None if places remain
    and no `marks` for them are wanted, or if a conflict is of another kind: one side deleted or moved what the other edits."""
    # Some conflicts, such as a folder that was split in two, name no file. Only the messages have them all.
    told = git("merge-tree", "--write-tree", "--name-only", "--messages", f"--merge-base={base}", tip, change, check=False).stdout.decode()
    if {line for line in told.splitlines() if line.startswith("CONFLICT")} != {f"CONFLICT (content): Merge conflict in {path}" for path in conflicts} \
            or not conflicts:
        return None, {}
    remain = {}
    try:
        for path, merged in ((LAYOUTS, merged_layouts), *((path, merged_series) for path in SERIES)):
            if path in conflicts:
                both = merged(base, change, tip, path)
                if both is None:
                    return None, {}
                tree = tree_with(tree, {path: ["f", both]})
        for path in conflicts:
            if path in (INVENTORY, LAYOUTS, *SERIES):
                continue
            mode = git("ls-tree", tree, "--", path).split()[0]
            if mode not in ("100644", "100755"):
                return None, {}
            both, left = merged_text(path, base, change, tip)
            if left:
                remain[path] = left
            tree = tree_with(tree, {path: ["x" if mode == "100755" else "f", both]})
        # Last, because it depends on everything else in the lab.
        if INVENTORY in conflicts:
            tree = tree_with(tree, {INVENTORY: ["f", inventory(tree)]})
        return None if remain and not marks else tree, remain
    except (Refused, subprocess.CalledProcessError, lzma.LZMAError, ValueError, KeyError):
        return None, {}  # One side wrote something else there.


class Again(Refused):
    """The server broke the step off, which says nothing about the change. `finish` repeats it by itself."""


class Beside(Refused):
    """The pair has to say whether the branch differs from React in the same way."""


def new_differences(proof):
    """What this pair of React, the edit and the branch blames on the edit. A movement is the branch's own only if the branch
    moves in exactly the same way, or if no try could measure it on either."""
    react, nsh, tip = (proof["sides"].index(side) for side in ("react", "nsh", "tip"))
    found = [f"{scenario}: {key}" for scenario, key, shown in proof.get("differences", []) if shown[nsh] not in (shown[react], shown[tip])]
    moved = {(row[0], row[1], row[3]): (row[4], sorted(re.sub(r"\b(nsh|tip)\b", "", line) for line in row[5]) if row[4] == "DIFF" else None)
             for row in proof.get("motion", []) if row[2] == "react"}
    return found + [f"{scenario}: movement {label} ({how[0]})" for (scenario, label, side), how in moved.items()
                    if side == "nsh" and how[0] != "same" and how != moved.get((scenario, label, "tip"))]


def landed_alike(proof):
    """The receipt as a pair of two would have written it: that is what plays again after the landing."""
    react, nsh = proof["sides"].index("react"), proof["sides"].index("nsh")
    two = [[scenario, key, [shown[react], shown[nsh]]] for scenario, key, shown in proof.get("differences", []) if shown[react] != shown[nsh]]
    return {**proof, "sides": ["react", "nsh"], "differences": two, "differs": 1 if two or any(row[4] != "same" and row[3] == "nsh" for row in proof.get("motion", [])) else 0}


def small(base, change):
    """Whether the paths of this change say that it can reach only what its own pair shows and its own tests check."""
    paths = git("diff", "--name-only", "--no-renames", base, change).splitlines()
    sources = [path for path in paths if path.startswith("packages/nsh/src/") and not TEST.search(path)]
    return bool(paths) and len(sources) <= FEW and all(SMALL.search(path) for path in paths) and not any(SHARED.search(path) for path in sources)


def tests_ran(base, change):
    """Whether the author's tree passed the tests this change reaches. A plain `land submit` runs none, and `--test` may name others."""
    passed = set(read_json(ROOT / "tested" / f"{git('rev-parse', f'{change}^{{tree}}')}.json") or []) - {OWN_TESTS}
    edited = {path.removeprefix("packages/nsh/") for path in git("diff", "--name-only", "--no-renames", "--diff-filter=AM", base, change).splitlines() if TEST.search(path)}
    return CHOSEN in passed or bool(passed) and edited <= passed


def unplayed(base, change):
    return all(UNPLAYED.search(path) for path in git("diff", "--name-only", "--no-renames", base, change).splitlines())


class Overlap(Refused):
    """`places` are the lines that a person has to put together. They are long, so `str` names only the files."""
    def __init__(self, text, places):
        super().__init__(text)
        self.places = places

    def whole(self):
        shown = [f"  {path}\n" + "".join(f"    {line}" for line in lines_of(place)[:SHOWN]) + ("" if len(lines_of(place)) <= SHOWN else f"    ... {len(lines_of(place)) - SHOWN} more lines\n")
                 for path, places in self.places.items() for place in places]
        return f"{self}\n" + "\n".join(shown) if shown else str(self)


def rebase(base, change, tip):
    result = git("merge-tree", "--write-tree", "--name-only", "--no-messages", f"--merge-base={base}", tip, change, check=False)
    lines = result.stdout.decode().splitlines()
    if result.returncode == 1:
        settled, places = settle(lines[0], lines[1:], base, change, tip)
        if settled:
            return settled
        raise Overlap("These files changed on the branch in the same places:\n  " + "\n  ".join(places or lines[1:]) +
                      ("\nRun `loop update --marks` in this copy. It moves your edit to the branch and leaves marks only in those places. Put them together, `git add` those files and go on."
                       if places else "\nMake a fresh copy (`land copy NAME`), run `loop update --latest` there so that it has them, redo the edit there and land that copy."), places)
    if result.returncode:
        raise Refused(result.stderr.decode(errors="replace").strip())
    return lines[0]


def send(commit, gate, name="candidate"):
    """Under a name for each of those that send at the same time: Git refuses the second of two pushes to one."""
    settings = config()
    git("push", "-q", "--force", f"{settings['host']}:{settings['root']}/repo", f"{commit}:refs/land/{name}", f"{gate}:refs/land/{name}-gate",
        env={"GIT_SSH_COMMAND": shlex.join(settings["ssh"])})


def verify(commit, parent, output=None, mode=None):
    """The worker's exit code; its report goes to `output` or to the terminal."""
    gate = gate_base(commit, parent)
    send(commit, gate)
    return worker("verify", commit, parent, gate, *([mode] if mode else []), output=output).returncode


def screenshot(commit, target):
    settings = config()
    path = f"{settings['root']}/logs/{commit}/app.png"
    result = subprocess.run([*settings["ssh"], settings["host"], f"cat {shlex.quote(path)}"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    if result.returncode == 0:
        target.write_bytes(result.stdout)
        print(f"Screenshot: {target}")


def write_json(path, value):
    part = path.with_suffix(f".{os.getpid()}.part")
    part.write_text(json.dumps(value))
    part.replace(path)


def read_json(path):
    try:
        return json.loads(path.read_text())
    except FileNotFoundError:
        return None


class Ticket:
    """One waiting change. Its author holds a lock on the ticket file, so a killed author leaves the queue.

    <id>.ticket  what the author hands over
    <id>.state   what the rounds learned: place in the line, largest batch it may join, commit being pushed
    <id>.result  the answer
    """

    def __init__(self, name):
        self.name = name
        self.path, self.state_path, self.result_path = (QUEUE / f"{name}.{kind}" for kind in ("ticket", "state", "result"))
        self.ref = f"refs/land/queue/{name}"

    @classmethod
    def create(cls, base, change, merged, args):
        QUEUE.mkdir(exist_ok=True)
        ticket = cls(f"{time.time_ns()}-{os.getpid()}")
        # The ref keeps git's cleanup away from a change that only the queue knows.
        git("update-ref", ticket.ref, change)
        part = ticket.path.with_suffix(".new")
        ticket.hold = part.open("w")
        fcntl.flock(ticket.hold, fcntl.LOCK_EX)
        json.dump({"base": base, "change": change, "merged": merged, "check": args.check, "message": args.message or "check",
                   "source": SOURCE, "at": time.time(), "copy": getattr(args, "place", None), "began": getattr(args, "began", None), "proof": args.proof,
                   "session": os.environ.get("OPENCODE_SESSION_ID")}, ticket.hold)
        ticket.hold.flush()
        HANDED[:] = [ticket]
        part.replace(ticket.path)
        return ticket

    def load(self):
        """False when the author is gone or the ticket is answered."""
        try:
            with self.path.open() as file:
                try:
                    fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError:
                    self.__dict__.update({"merged": None, "proof": None, "began": None, "copy": None, **json.load(file)})
                else:
                    self.remove()
                    return False
        except FileNotFoundError:
            return False
        self.state = read_json(self.state_path) or {"turn": self.at + (CHECK_YIELDS if self.check else 0), "cap": BATCH}
        return not self.result_path.exists()

    def save(self, **state):
        self.state.update(state)
        write_json(self.state_path, self.state)

    def answer(self, ok, text, **more):
        write_json(self.result_path, {"ok": ok, "text": text, **more})

    def remove(self):
        for path in (self.path, self.state_path, self.result_path):
            path.unlink(missing_ok=True)
        git("update-ref", "-d", self.ref, check=False)


def waiting():
    tickets = [Ticket(path.stem) for path in QUEUE.glob("*.ticket")]
    return sorted((ticket for ticket in tickets if ticket.load()), key=lambda ticket: (ticket.state["turn"], ticket.name))


def held():
    """The copy that goes first, or None: {"copy", "at", "paths"}. It ends with its landing or with its copy, or by itself."""
    note = read_json(HOLD)
    return note if note and time.time() - note["at"] < HELD_FOR and Path(note["copy"]).exists() else None


def goes_first():
    """The held copy, unless a cut keeps it: nobody waits for what may not land itself."""
    note, named = held(), named_by_the_cut()
    return note if note and (named is None or Path(note["copy"]).name in named) else None


def let_go(copy):
    if copy and (read_json(HOLD) or {}).get("copy") == str(copy):
        HOLD.unlink(missing_ok=True)


def edited(base, change):
    """The files of a change that another one can be in the way of, also those it moved away. The queue merges the lists itself."""
    return set(git("diff", "--name-only", "--no-renames", base, change).splitlines()) - {INVENTORY, LAYOUTS, *SERIES}


def named_by_the_cut():
    """While somebody tests one version by hand, only the copies whose names are in this file land. None when there is no such file."""
    with contextlib.suppress(FileNotFoundError):
        return set((ROOT / "cut").read_text().split())
    return None


def kept_by_the_cut(ticket):
    """A check lands nothing, and what takes back a broken change waits for nobody."""
    named = named_by_the_cut()
    return named is not None and not (ticket.check or "culprit" in ticket.state or ticket.copy and Path(ticket.copy).name in named)


def give_way(tickets):
    """Those of the queue that may go now, in their order. A wide change is refused again and again when others land in its files while
    its author checks it. For a held copy they wait, also before it is in the queue, and it goes first. A check lands nothing, and what
    takes back a broken change waits for nobody."""
    tickets = [ticket for ticket in tickets if not kept_by_the_cut(ticket)]
    note = goes_first()
    if not note:
        return tickets
    free = [ticket for ticket in tickets if ticket.check or "culprit" in ticket.state]
    first = [ticket for ticket in tickets if ticket not in free and ticket.copy == note["copy"]]
    paths = set(note["paths"]).union(*(edited(ticket.base, ticket.change) for ticket in first))
    others = [ticket for ticket in tickets if ticket in free or ticket not in first and not paths & edited(ticket.base, ticket.change)]
    return [ticket for ticket in others if "culprit" in ticket.state] + first + [ticket for ticket in others if "culprit" not in ticket.state]


def hold(args):
    if args.off:
        HOLD.unlink(missing_ok=True)
        return print("Nothing is held")
    copy = (ROOT / "copies" / (args.name or "")).resolve()
    if not args.name or not (copy / ".git").exists():
        raise Refused("Name a copy from `land copy`")
    note = held()
    if note and note["copy"] != str(copy):
        raise Refused(f"{Path(note['copy']).name} is held already. One at a time; `land hold --off` ends it.")
    paths = sorted(edited(git("merge-base", "HEAD", TIP, cwd=copy), snapshot(copy)))
    if not paths:
        raise Refused("That copy has no edits that others could be in the way of")
    write_json(HOLD, {"copy": str(copy), "at": time.time(), "paths": paths})
    print(f"{args.name} goes first. Other changes to its {len(paths)} files wait until it lands, {HELD_FOR // 60} minutes at most. A round that runs already goes on.")


def compose(tickets, tip):
    """Stack the first waiting changes on the tip, one commit each: [(ticket, commit, paths)]."""
    batch, head = [], tip
    for ticket in tickets:
        cap = min([ticket.state["cap"], *(member.state["cap"] for member, _, _ in batch)])
        # A check must not pass thanks to somebody else's change, so it goes alone. A merge of main does too.
        if len(batch) + 1 > cap or (batch and any(one.check or one.merged for one in (ticket, batch[0][0]))):
            continue
        try:
            alone = rebase(ticket.base, ticket.change, tip)
            if alone == git("rev-parse", f"{tip}^{{tree}}"):
                raise Refused("The branch already has this change")
            paths = git("diff", "--name-only", tip, alone).splitlines()
            if git("diff", "--name-only", ticket.merged or tip, alone, "--", "changelog"):
                raise Refused("changelog/ is written only on the maintainer's request")
        except Refused as error:
            ticket.answer(False, error.whole() if isinstance(error, Overlap) else str(error))
            continue
        try:
            tree = rebase(ticket.base, ticket.change, head)
        except Refused:
            continue  # It conflicts with a change of this batch, which may still fail; the next round decides.
        if tree == git("rev-parse", f"{head}^{{tree}}"):
            continue
        head = commit_tree(tree, head, ticket.message, ticket.merged)
        batch.append((ticket, head, paths))
    return batch


def halve(batch):
    for ticket, _, _ in batch:
        ticket.save(cap=(len(batch) + 1) // 2)


def set_aside(tickets, cap=1):
    """These are checked behind the others, by default each alone."""
    for ticket in tickets:
        ticket.save(cap=cap, turn=time.time())


def suspects(batch, report):
    """The changes whose files the report names."""
    def named(paths):
        # The script that applies patches names them without their folder.
        return any(re.search(rf"(?<![\w./-]){re.escape(name)}(?![\w-])", report)
                   for path in paths for name in {path, re.sub(r"^packages/[^/]+/", "", path), *([Path(path).name] if path.endswith(".patch") else [])})

    return [ticket for ticket, _, paths in batch if named(paths)]


def split(batch, report):
    """After a failed batch: those whose files the report names go behind the others, in halves; if it names nobody, all go in halves."""
    named = suspects(batch, report)
    if named and len(named) < len(batch):
        set_aside(named, cap=(len(named) + 1) // 2)
    else:
        halve(batch)


def rust(commit):
    """What the compiled part of the app is made of in this commit, as one hash; `rust_of` in worker.sh means the same."""
    listed = git("ls-tree", "-r", commit, "--", *RUST).splitlines()
    return hashlib.sha256("\n".join(line for line in listed if not re.search(r"\.(md|d\.ts)$|/Cargo\.lock$", line)).encode()).hexdigest()


def compiles_long(ticket, tip, keep=True):
    """Whether this change has Rust that the branch does not have. It takes minutes to compile, and all others would wait for it."""
    if ticket.state.get("rust_on") != tip:
        try:
            changed = rust(rebase(ticket.base, ticket.change, tip)) != rust(tip)
        except Refused:
            changed = False  # `compose` tells the author about the conflict.
        ticket.state.update(rust_on=tip, new_rust=changed)
        if keep:
            ticket.save()
    return ticket.state["new_rust"]


def base_files(tree):
    """What prepares a base in this commit or tree, for `rehearse`. What only plays pages counts by its name: the kit is installed whole."""
    listed = git("ls-tree", "-r", tree, "--", "tools/nsh-lab/loop", "tools/nsh-lab/land/build", "packages/nsh/patches/nsh-compiler", "packages/nsh/scripts", "packages/nsh/nsh.json").splitlines()
    return [path if ONLY_PLAY.match(path) else line for line in listed if BASE_MAKERS.match(path := line.split("\t", 1)[1]) and not path.endswith(".md")]


@functools.cache
def makes_base(base, change, tip):
    try:
        files = base_files(rebase(base, change, tip))
    except Refused:
        return None  # `compose` tells the author about the conflict.
    return None if files == base_files(tip) else hashlib.sha256("\n".join(files).encode()).hexdigest()


def changes_base(ticket, tip):
    """The files that would make a base after this change, or None when they make it as on the branch. A check lands nothing."""
    return None if ticket.check else makes_base(ticket.base, ticket.change, tip)


def unrehearsed(ticket, tip):
    """Whether the worker still has to prepare a base with this change beside the rounds."""
    key = changes_base(ticket, tip)
    return bool(key) and key not in (read_json(REHEARSED) or [])


def tried_enough(ticket):
    """Then its round prepares the base, as before: the machine failed, or others changed the same files each time."""
    return ticket.state.get("rehearsals", 0) >= REHEARSALS


def rehearse(_):
    """Prepares a base with each waiting change that makes bases another way, beside the rounds. In a round everybody waited for it: 11 times
    within a day, half of them for more than 9 minutes and once for 17."""
    with (ROOT / "rehearse.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return
        while rehearse_next():
            pass


def rehearsing():
    """Whether the worker prepares a base now. `rehearse.lock` says less: whoever only looks for work holds it too."""
    with (ROOT / "rehearsing.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_SH | fcntl.LOCK_NB)
        except BlockingIOError:
            return True
    return False


def rehearse_next():
    tip = fetch()
    makers = [ticket for ticket in give_way(waiting()) if ticket.source == SOURCE and unrehearsed(ticket, tip)]
    # The worker prepares one at a time, and a round would have to wait for this one.
    if not makers or any(tried_enough(ticket) for ticket in makers):
        return False
    ticket = makers[0]
    key = changes_base(ticket, tip)
    head = commit_tree(rebase(ticket.base, ticket.change, tip), tip, "rehearse")
    git("update-ref", "refs/land/rehearse", head)
    log = QUEUE / "rounds" / f"rehearse-{head}.log"
    log.parent.mkdir(exist_ok=True)
    with log.open("wb") as output, (ROOT / "rehearsing.lock").open("a") as busy:
        fcntl.flock(busy, fcntl.LOCK_EX)
        try:
            send(head, tip, "rehearse")
            code = worker("rehearse", head, tip, output=output).returncode
        except Refused as error:
            output.write(f"{error}\n".encode())
            code = 255
    if not code:
        write_json(REHEARSED, [*(read_json(REHEARSED) or []), key][-50:])
    if ticket.load():
        ticket.save(rehearsals=ticket.state.get("rehearsals", 0) + 1)
        if code == DOES_NOT_COMPILE:
            ticket.answer(False, log.read_text(errors="replace") + "The change did not pass. Nothing was pushed or published.")
    if code not in (0, DOES_NOT_COMPILE):
        time.sleep(PAUSE)
    for old in sorted(log.parent.glob("rehearse-*.log"), key=lambda path: path.stat().st_mtime)[:-20]:
        old.unlink()
    return True


def start_rehearsing():
    with (ROOT / "rehearse.log").open("ab") as log:
        subprocess.Popen([str(ROOT / "land"), "rehearse"], stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True, cwd=ROOT)


def with_one_base(line, tip):
    """The whole line without the changes whose base is not prepared yet, and with the first of those whose base is: two together make a
    third one. Rounds and compiles choose from this, else a compile holds a change that no round takes with it. The first keeps its place
    while its Rust compiles: a later one that landed before it would cost it a new rehearsal."""
    makers = [ticket for ticket in line if changes_base(ticket, tip)]
    # The worker prepares one base at a time, so a round that prepares its own would hold everybody until the other one is done.
    ready = [ticket for ticket in makers if not unrehearsed(ticket, tip) or tried_enough(ticket) and not rehearsing()]
    return [ticket for ticket in line if ticket not in makers or ticket in ready[:1]]


def compiled(batch):
    """Whether the worker has compiled the Rust of this batch beside the rounds, for these changes or before they were submitted."""
    return bool(batch) and holds_rust(batch[-1][1])


def holds_rust(commit, *states):
    # A compile that was killed leaves its note behind.
    notes = [note for path in (WARM, SPEC) if (note := read_json(path)) and note["state"] in (states or ("ready",)) and time.time() - note.get("ready", note["since"]) <= COMPILED_FOR]
    return bool(notes) and rust(commit) in {rust(note["commit"]) for note in notes}


def alive(note):
    return time.time() - note["at"] < ASKED_FOR


def note_early(event, copy, **more):
    with contextlib.suppress(OSError), EARLY_LOG.open("a") as log:
        log.write(json.dumps({"at": time.time(), "event": event, "copy": Path(copy).name, **more}) + "\n")


def ask_early(base, change, copy, **more):
    """One request for each copy, the newest."""
    QUEUE.mkdir(exist_ok=True)
    EARLY.mkdir(exist_ok=True)
    path = asked_by(copy)
    git("update-ref", f"refs/land/asked/{path.stem}", change)
    write_json(path, {"copy": str(copy), "base": base, "change": change, "at": time.time(), "source": SOURCE, **more})
    start_warming()


def asked_by(copy):
    return EARLY / f"{hashlib.sha256(str(copy).encode()).hexdigest()[:16]}.json"


def compile_early(base, change, copy, asker):
    """Lets the worker compile new Rust while the change is still checked, which takes about as long. Whoever submits this Rust
    later finds it compiled."""
    tip = git("rev-parse", TIP)
    try:
        commit = commit_tree(rebase(base, change, tip), tip, "early")
    except Refused:
        return  # The queue says so.
    if rust(commit) == rust(tip):
        return
    now = read_json(WARM) or {}
    note_early(asker, copy, own=next((state for state in ("compiling", "ready") if holds_rust(commit, state)), None), place=now.get("state"), whose=now.get("whose"))
    if holds_rust(commit, "compiling", "ready"):
        return
    print("New Rust: the build server compiles it while your change is checked, unless it still does so for somebody else")
    ask_early(base, change, copy)


def early_due(tip):
    """The next commit that the worker could compile before it is in the queue, with its request, or None: the newest that somebody
    still checks. A change in the queue does not need this."""
    done = read_json(WARM) or {}
    # That one waits for its author.
    if (done.get("early") and done["state"] == "ready" and time.time() - done["ready"] < min(COMPILED_FOR, KEPT_FOR) and rust(done["commit"]) != rust(tip)):
        return None
    asked = [(path, note) for path in EARLY.glob("*.json") if (note := read_json(path))]
    for path, note in sorted(asked, key=lambda entry: -entry[1]["at"]):
        if note["source"] != SOURCE:
            continue
        try:
            commit = commit_tree(rebase(note["base"], note["change"], tip), tip, "early") if alive(note) else None
        except Refused:
            commit = None
        if commit and rust(commit) != rust(tip) and not holds_rust(commit):
            return commit, path, note
        forget_early(path, note)
    return None


def forget_early(path, note):
    if read_json(path) == note:  # Its author may have asked again meanwhile.
        path.unlink(missing_ok=True)
        git("update-ref", "-d", f"refs/land/asked/{path.stem}", note["change"], check=False)


def wanted_by_others(commit):
    """Whether changes in the queue wait for a compile and none of them brings the Rust of this commit. The first of them to land
    would make this one compile again anyway."""
    seen, submitted = set(), []

    def look():
        if submitted:
            return False
        tip, others = git("rev-parse", TIP), False
        for ticket in give_way(waiting()):
            if ticket.source != SOURCE or ticket.state.get("running") or gives_way_no_more(ticket) or (ticket.name, tip) in seen:
                continue
            seen.add((ticket.name, tip))
            try:
                mine = rust(rebase(ticket.base, ticket.change, tip))
            except Refused:
                continue
            if mine == rust(commit):
                submitted.append(ticket)
                return False
            others = others or mine != rust(tip)
        return others
    return look


def joined_by_others(batch, tip, began):
    """Whether another change with new Rust came that fits to these, while the compile is young enough to start again."""
    seen, names = set(), {ticket.name for ticket, _, _ in batch}

    def look():
        if time.time() - began > JOINS_FOR:
            return False
        tickets = [ticket for ticket in with_one_base(give_way(waiting()), tip) if ticket.source == SOURCE and not ticket.state.get("running") and not gives_way_no_more(ticket)]
        new = [ticket for ticket in tickets if ticket.name not in names | seen]
        seen.update(ticket.name for ticket in new)
        new = [ticket for ticket in new if compiles_long(ticket, tip, keep=False)]
        # Never without one of those that wait for this compile already.
        return any(names < {member.name for member, _, _ in compose([ticket for ticket in tickets if ticket.name in names] + [one], tip)} for one in new)
    return look


def next_batch(tickets, tip):
    """What this round takes. A change with new Rust waits outside the rounds until the worker has compiled it, and then goes in a
    round of its own kind. Everything else goes on landing meanwhile. So does a change to what makes a base, until one is made with it."""
    tickets = with_one_base(tickets, tip)
    long = [ticket for ticket in tickets if compiles_long(ticket, tip)]
    for path in (WARM, SPEC):
        names = (read_json(path) or {}).get("tickets", [])
        if compiled(batch := compose([ticket for ticket in long if ticket.name in names], tip)):
            return batch
    for ticket in long:
        if not ticket.result_path.exists() and compiled(batch := compose([ticket], tip)):
            return batch
    # What compiled in vain twice, or could not compile for a fault of the machine, takes a round as it is.
    direct = [ticket for ticket in long if gives_way_no_more(ticket) and not ticket.result_path.exists()]
    return compose(direct[:1], tip) or compose([ticket for ticket in tickets if ticket not in long], tip)


def gives_way_no_more(ticket):
    return ticket.state.get("compiles", 0) > RECOMPILES or ticket.state.get("warm_faults", 0) >= 4


def start_warming(verb="warm"):
    with (ROOT / "warm.log").open("ab") as log:
        subprocess.Popen([str(ROOT / "land"), verb], stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True, cwd=ROOT)


def warm(_):
    """Compiles the changes that wait outside the rounds, all together, until none is left. A second one leaves at once."""
    with (ROOT / "warm.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return
        while warm_next():
            pass


def stack(tickets, head):
    """As `compose`, but on changes that have not landed: whoever does not fit is left out and hears nothing of it."""
    members = []
    for ticket in tickets:
        if ticket.check or ticket.merged or min(member.state["cap"] for member in [*members, ticket]) <= len(members):
            continue
        try:
            tree = rebase(ticket.base, ticket.change, head)
        except Refused:
            continue
        if rust(tree) != rust(head):
            head = commit_tree(tree, head, ticket.message)
            members.append(ticket)
    return head, members


def brings(ticket, tip, commit):
    """Whether this change alone makes the Rust of that commit."""
    try:
        return rust(rebase(ticket.base, ticket.change, tip)) == rust(commit)
    except Refused:
        return False


def speculates():
    """Whether a process still looks after the speculative compile. One that was killed leaves its note as it was."""
    with (ROOT / "spec.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return True
    return False


def stands(note):
    """Whether what the speculative compile makes can still land: the changes below it are on the branch or about to be, and its own
    are what they were."""
    if note["state"] == "compiling" and not speculates() or time.time() - note.get("ready", note["since"]) > COMPILED_FOR:
        return False
    # Before the tip: a change leaves the queue only after the branch has it.
    line, done, tip = waiting(), read_json(WARM) or {}, git("rev-parse", TIP)
    # Of those only what may go now: the next compile waits for this one, and it would wait for a change that waits itself.
    line = {ticket.name: ticket for ticket in [*give_way(line), *(ticket for ticket in line if ticket.state.get("running"))]}
    landed = rust(tip) == rust(note["first"])
    if not landed and (rust(tip) != note["under"] or done.get("state") not in ("compiling", "ready") or rust(done["commit"]) != rust(note["first"]) or not line.keys() >= set(note["on"])):
        return False
    if not line.keys() >= set(note["tickets"]):
        return False
    own = [line[name] for name in note["tickets"]]
    if any(ticket.state.get("running") for ticket in own):
        return True
    head, members = stack(own, tip if landed else note["first"])
    return len(members) == len(own) and rust(head) == rust(note["commit"])


def speculate(_):
    """While the worker compiles for the queue, the next changes compile on top of that. A second one leaves at once."""
    with (ROOT / "spec.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return
        failed = set()
        if (left := read_json(SPEC)) and left["state"] == "compiling":  # Of a process that was killed.
            SPEC.unlink(missing_ok=True)
            worker("unspeculate", output=subprocess.DEVNULL)
        while (done := read_json(WARM)) and done["state"] == "compiling" and time.time() - done["since"] < COMPILED_FOR:
            # Until then a change joins that compile instead, unless it began before its own change was in the queue.
            if (done["early"] or time.time() - done["since"] > JOINS_FOR) and speculate_on(done, failed) == SPECULATION_OFF:
                return
            time.sleep(LOOKS)


def note_speculation(event, note, **more):
    with contextlib.suppress(OSError), SPECULATED.open("a") as log:
        log.write(json.dumps({"at": time.time(), "event": event, "commit": note["commit"], "whose": note["whose"], **more}) + "\n")


def speculate_on(done, failed):
    """One such compile. Nobody hears of its failure: each change compiles again with what is really below it."""
    if (ready := read_json(SPEC)) and stands(ready):
        return None
    tip = git("rev-parse", TIP)
    tickets = [ticket for ticket in with_one_base(give_way(waiting()), tip) if ticket.source == SOURCE and not ticket.state.get("running") and not gives_way_no_more(ticket)]
    tickets = [ticket for ticket in tickets if compiles_long(ticket, tip, keep=False)]
    below = [ticket for ticket in tickets if ticket.name in done["tickets"] or done["early"] and brings(ticket, tip, done["commit"])]
    # A check lands nothing, and what compiles for an older branch compiles again.
    if not below or rust(tip) != rust(done["tip"]) or any(ticket.check for ticket in below):
        return None
    head, members = stack([ticket for ticket in tickets if ticket not in below], done["commit"])
    if not members or rust(head) in failed:
        return None
    note = {"on": [ticket.name for ticket in below], "first": done["commit"], "under": rust(tip), "tickets": [ticket.name for ticket in members], "commit": head, "since": time.time(), "state": "compiling",
            "whose": [Path(ticket.copy).name if ticket.copy else ticket.message.split("\n")[0] for ticket in members]}
    git("update-ref", "refs/land/spec", head)
    write_json(SPEC, note)
    log = QUEUE / "rounds" / f"spec-{head}.log"
    log.parent.mkdir(exist_ok=True)
    with log.open("wb") as output:
        try:
            send(head, done["commit"], "spec")
            code = worker("speculate", head, done["commit"], output=output, gives_way=lambda: not stands(note)).returncode
        except GaveWay:
            output.write(b"What it stood on or its own changes are others now\n")
            code = None
            worker("unspeculate", output=output)
        except Refused as error:
            output.write(f"{error}\n".encode())
            code = 255
    for old in sorted(log.parent.glob("spec-*.log"), key=lambda path: path.stat().st_mtime)[:-20]:
        old.unlink()
    if code == 0 and read_json(SPEC) != note:  # `drop_speculation` was faster.
        code = None
    if code not in (75, SPECULATION_OFF):  # That one never started, or made room.
        note_speculation("thrown away" if code is None else "failed" if code else "ready", note, since=note["since"], code=code)
    if code == 0:
        write_json(SPEC, {**note, "state": "ready", "ready": time.time()})
    else:
        SPEC.unlink(missing_ok=True)
        if code not in (None, 75, SPECULATION_OFF):
            failed.add(rust(head))
    return code


def drop_speculation():
    """Removes one that is worth nothing any more. True while there is one to wait for."""
    if not (note := read_json(SPEC)):
        return False
    if stands(note):
        return True
    SPEC.unlink(missing_ok=True)
    note_speculation("dropped", note, since=note["since"])
    worker("unspeculate", output=subprocess.DEVNULL)
    return False


def warm_next():
    """One compile. False when nothing needs one now; the next round looks again."""
    tip = fetch()
    if drop_speculation():
        return False
    done = read_json(WARM) or {}
    # This process keeps nothing of what it finds here: a round writes the same files.
    tickets = [ticket for ticket in with_one_base(give_way(waiting()), tip) if ticket.source == SOURCE and compiles_long(ticket, tip, keep=False)]
    if done.get("state") == "ready":
        own = [ticket for ticket in tickets if ticket.name in done["tickets"]]
        if any(ticket.state.get("running") for ticket in tickets) or compiled(compose(own, tip)) or any(compiled(compose([ticket], tip)) for ticket in tickets):
            return False  # Its round comes first, and the next compile starts from what that lands.
    tickets = [ticket for ticket in tickets if not ticket.state.get("running") and not gives_way_no_more(ticket)]
    batch = compose(tickets, tip)
    early = None if batch else early_due(tip)
    if not batch and not early:
        if not done.get("early") or done["state"] != "ready":
            WARM.unlink(missing_ok=True)
        return False
    head, members = early[0] if early else batch[-1][1], [ticket for ticket, _, _ in batch]
    note = {"tickets": [ticket.name for ticket in members], "commit": head, "tip": tip, "since": time.time(), "again": any(ticket.state.get("compiles") for ticket in members), "early": bool(early),
            "whose": [Path(early[2]["copy"]).name] if early else [Path(ticket.copy).name if ticket.copy else ticket.message.split("\n")[0] for ticket in members]}
    git("update-ref", "refs/land/warm", head)
    write_json(WARM, {**note, "state": "compiling"})
    if early:
        note_early("starts", early[2]["copy"])
    start_warming("speculate")
    # From the first start: it does not begin again for ever.
    began = done["began"] if done.get("state") == "joined" else note["since"]
    log = QUEUE / "rounds" / f"warm-{head}.log"
    log.parent.mkdir(exist_ok=True)
    with log.open("wb") as output:
        try:
            send(head, tip, "warm")
            code = worker("warm", head, tip, *(["early"] if early else []), output=output,
                          gives_way=wanted_by_others(head) if early else joined_by_others(batch, tip, began)).returncode
        except GaveWay:
            output.write(b"Stopped for a change in the queue\n")
            if not early:
                for copy in note["whose"]:
                    note_early("joined", copy)
                write_json(WARM, {"tickets": [], "commit": head, "since": note["since"], "began": began, "state": "joined"})
                return True
            note_early("stopped", early[2]["copy"])
            WARM.unlink(missing_ok=True)
            if read_json(early[1]) == early[2]:
                write_json(early[1], {**early[2], "at": time.time(), "stopped": early[2].get("stopped", 0) + 1})
            return True
        except Refused as error:
            output.write(f"{error}\n".encode())
            code = 255
    if early:
        note_early("ends", early[2]["copy"], code=code)
    report = log.read_text(errors="replace")
    for old in sorted(log.parent.glob("warm-*.log"), key=lambda path: path.stat().st_mtime)[:-20]:
        old.unlink()
    members = [ticket for ticket in members if ticket.load()]
    if not code:
        for ticket in members:
            ticket.save(compiles=ticket.state.get("compiles", 0) + 1, warm_faults=0)
        write_json(WARM, {**note, "state": "ready", "ready": time.time()})
        return bool(early)  # A change that came into the queue meanwhile would wait for the next round to ask for its compile.
    WARM.unlink(missing_ok=True)
    if early:
        # Its author learns the reason from the own checks, and a fault of the machine comes up again in the queue.
        forget_early(*early[1:])
        return True
    if code == DOES_NOT_COMPILE and len(batch) == 1:
        for ticket in members:
            ticket.answer(False, report + "The change does not compile. Nothing was pushed or published.")
        for path in EARLY.glob("*.json"):
            if (asked := read_json(path)) and rust(asked["change"]) == rust(members[0].change):
                forget_early(path, asked)
    elif code == DOES_NOT_COMPILE:
        split([member for member in batch if member[0] in members], report)
    else:
        for ticket in members:
            ticket.save(warm_faults=ticket.state.get("warm_faults", 0) + 1)
        time.sleep(PAUSE)
    return True


def why_outside(ticket):
    """What a change with new Rust waits for, for `land status`."""
    done = read_json(WARM) or {}
    if ticket.name in (next_one := read_json(SPEC) or {}).get("tickets", []):
        return "new Rust, " + ("compiled" if next_one["state"] == "ready" else "compiles") + " on top of the changes before it"
    if ticket.state.get("makes_base") and ticket.name not in done.get("tickets", []):
        return "changes what makes a base, waits until one is made with it and for others that change it"
    if ticket.name not in done.get("tickets", []):
        if gives_way_no_more(ticket):
            return "new Rust, takes a round of its own without an early compile"
        return "new Rust, waits outside the rounds for the compile before it" if done.get("state") == "compiling" else "new Rust, waits outside the rounds for its compile to start"
    others = f" with {len(done['tickets']) - 1} more" if len(done["tickets"]) > 1 else ""
    if done["state"] == "ready":
        return f"new Rust, compiled{others}, goes into the next round"
    again = " again, because the branch or the changes with it moved" if done.get("again") else ""
    return f"new Rust, compiles outside the rounds{again}{others} for {int(time.time() - done['since']) // 60} min"


def owe_replay(ticket, commit, head):
    """The change landed on its author's comparison. Keeps what is needed to play that again on the branch, because the
    scenario lies in a temporary folder of the author. The push is done, so a fault here must not take the answers away."""
    if not ticket.proof or (REPLAYS / commit).exists():
        return
    message, part, copy = ticket.message.splitlines()[0], REPLAYS / f".{commit}", ticket.copy and Path(ticket.copy).name
    session = getattr(ticket, "session", None)
    try:
        shutil.rmtree(part, ignore_errors=True)
        part.mkdir(parents=True)
        shutil.copytree(Path(ticket.proof["pictures"]) / "scenario", part / "scenario")
        # What the author compared. Without the reference Git may delete it.
        kept = [ticket.change, *(ticket.proof[name] for name in ("paired", "compared") if name in ticket.proof)]
        git("update-ref", f"refs/land/replays/{commit}",
            git("commit-tree", f"{ticket.change}^{{tree}}", *(part for name in kept for part in ("-p", name)), data=b"kept"))
        write_json(part / "job.json", {"commit": commit, "head": head, "message": message, "at": time.time(), "change": ticket.change, "copy": copy,
                                       "session": session, "proof": {**ticket.proof, "pictures": str(REPLAYS / commit)}})
        part.rename(REPLAYS / commit)
    except (Refused, OSError, KeyError, shutil.Error) as error:
        remember({"commit": commit, "message": message, "session": session, "copy": copy, "scenario": "", "result": "not played", "keys": [f"not kept: {error}"]})


def remember(note):
    REPLAYS.mkdir(exist_ok=True)
    with (REPLAYS / "history.jsonl").open("a") as history:
        history.write(json.dumps({"at": time.time(), **note}) + "\n")


class Later(Exception):
    """No answer now. With a reason it is no fault of the machines and does not count as one."""


class Stopped(Exception):
    """This pair had its time."""


class Replaced(Exception):
    """A newer version takes over and plays this pair from the start."""


class Replays:
    """Plays the pairs of landed changes again on the branch, after the landing. Nobody waits for this.

    It plays on the last tip that the loop has prepared: nothing has to be built there. A pair that is the same once is fine.
    One that differs every time has a cause, but that is not always one commit. `blame` looks for it on one machine and takes a
    commit back only when the pair is the same without it."""

    def __init__(self):
        self.guard, self.reverting, self.taken, self.looked, self.tip = threading.Lock(), threading.Lock(), {}, 0, ""
        self.drawn, self.refused, self.slow, self.searches, self.faults = {}, 0, threading.Lock(), [], {}
        self.client, self.replaced = git("show", f"{SOURCE}:tools/nsh-lab/loop/loop"), False
        self.started = git("rev-parse", SOURCE)  # SOURCE is a name that moves with the branch.

    def prepared(self):
        """The tip on which places start without building anything."""
        if time.time() - self.looked > REST:
            settings = config()
            loop = Path(settings["root"]).parent / "nsh-loop"
            said = subprocess.run([*settings["ssh"], settings["host"], f"cat {shlex.quote(str(loop))}/tips/current"], stdin=subprocess.DEVNULL,
                                  stdout=subprocess.PIPE).stdout.decode().strip()
            fetch()
            if re.fullmatch("[0-9a-f]{40}", said) and git("cat-file", "-e", said, check=False).returncode == 0:
                self.tip = said
            self.client = git("show", f"{SOURCE}:tools/nsh-lab/loop/loop")
            # With pairs always owed it would play by the rules of a week ago.
            self.replaced = "NSH_LAND_SOURCE" not in os.environ and bool(git("diff", "--name-only", self.started, TIP, "--", *OWN_CODE))
            self.looked = time.time()
        return self.tip

    def watch(self, over):
        """Notices a newer version also while every player is busy."""
        while not over.wait(REST):
            try:
                with self.guard:
                    self.prepared()
            except (Refused, OSError, ValueError, subprocess.SubprocessError) as error:
                print(f"{time.strftime('%H:%M:%S')} {error!r}", flush=True)
                self.looked = time.time()

    def go_on(self, job):
        """Raises when this pair has to stop."""
        if self.replaced:
            raise Replaced
        differed = differences(job)
        # A search for the cause of a late one also waits for the rounds.
        if spent(job) > (SEARCHING * (3 if "late" in job else 1) if differed else PLAYING):
            raise Stopped(f"stopped after {spent(job) / 60:.0f} min" + (f" of looking for the cause. It differed: {'; '.join(differed)}" if differed else ""))

    def play(self, job, tree, tip, name):
        """(True: the same, False: not, None: the machine failed), what differed, and the exit code."""
        self.go_on(job)
        with tempfile.TemporaryFile() as output, tempfile.TemporaryFile() as proof:
            proof.write(json.dumps(job["proof"]).encode())
            proof.seek(0)
            process = subprocess.Popen([sys.executable, "-c", self.client, "_replay", tree, tip, name], cwd=REPO,
                                       stdin=proof, stdout=output, stderr=subprocess.STDOUT, start_new_session=True)
            size, spoke, code, ended = 0, time.time(), None, None
            while code is None:
                try:
                    code = process.wait(timeout=1)
                except subprocess.TimeoutExpired:
                    try:
                        self.go_on(job)
                    except (Stopped, Replaced) as reason:
                        with contextlib.suppress(ProcessLookupError):
                            os.killpg(process.pid, signal.SIGKILL)
                        process.wait()
                        code, ended = 124, reason
                        break
                    if (now := os.fstat(output.fileno()).st_size) != size:
                        size, spoke = now, time.time()
                    elif time.time() - spoke > SILENCE:
                        # Its ssh too, which would keep the place busy.
                        os.killpg(process.pid, signal.SIGKILL)
                        process.wait()
                        code = 124
            output.seek(0)
            said = output.read().decode(errors="replace") + (f"\n{ended or f'Not a word for {SILENCE:.0f} s'}\n" if code == 124 else "")
        with (REPLAYS / job["commit"] / "log").open("a") as log:
            log.write(f"\n== {time.strftime('%H:%M:%S')} tree {tree[:10]}: {code}\n{said}")
        if ended:
            raise ended
        scenario, known, keys = "", {(one[0], one[1]) for one in job["proof"].get("differences", [])}, []
        for line in said.splitlines():
            if line.startswith("IT STARTS AGAIN BY ITSELF"):  # The lab stopped the first try. What that one said does not count.
                keys = []
            elif line.startswith("# "):
                scenario = line[2:].strip()
            elif line.startswith("  DIFF  ") and not line.startswith("  DIFF  motion ") and (scenario, line[8:].strip()) not in known:
                keys.append(f"{scenario}: {line[8:].strip()}")
            elif line.startswith(LOOKS_DIFFERENT):
                keys.append(f"{line[len(LOOKS_DIFFERENT):].strip()} (accepted, but it looks different now)")
        if code not in (0, DIFFERS):  # A step that failed says so before its output, anything else last.
            lines = [line.strip() for line in said.splitlines() if line.strip()] or [f"it ended with {code}"]
            self.faults[job["commit"]] = next((line for line in lines if line.startswith("FAILED ")), lines[-1])[:200]
        return {0: True, DIFFERS: False}.get(code), keys, code

    def close(self, name):
        with contextlib.suppress(subprocess.TimeoutExpired):
            subprocess.run([sys.executable, "-c", self.client, "_replay", "close", name], cwd=REPO, stdin=subprocess.DEVNULL,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120)

    def tree(self, commit, tip):
        """The files of a commit with the server and the scripts of the tip, as `loop bisect` does it: they belong to the tool and
        not to the change."""
        if commit == tip:
            return git("rev-parse", f"{tip}^{{tree}}")
        with tempfile.TemporaryDirectory() as folder:
            index = {"GIT_INDEX_FILE": str(Path(folder) / "index")}
            git("read-tree", commit, env=index)
            git("rm", "-r", "-q", "--cached", "--ignore-unmatch", "--", "scripts", "packages/web", env=index)
            for path in ("scripts", "packages/web"):
                if git("cat-file", "-e", f"{tip}:{path}", check=False).returncode == 0:
                    git("read-tree", f"--prefix={path}/", f"{tip}:{path}", env=index)
            return git("write-tree", env=index)

    def judge(self, job, tip, name):
        """What came out, as a line of the history. None to try again later, and "busy" when the machine has something better to do."""
        found = self.holds(job, git("rev-parse", f"{tip}^{{tree}}"), tip, name)
        if not isinstance(found, dict) or found["result"] != "differs":
            return found
        if "late" in job:
            # Apart from the players: it plays on the server and waits for the rounds, and they have newer pairs to play.
            job["searched"], job["seen"] = True, found["keys"]
            write_json(REPLAYS / job["commit"] / "job.json", job)
            search = threading.Thread(target=self.search, args=(job, tip, found))
            self.searches.append(search)
            search.start()
            return "search"
        return self.look(job, tip, found)

    def search(self, job, tip, found):
        """The search for the cause of a late difference, one after another."""
        try:
            with self.slow:
                job.update(spent=0, began=time.time())
                self.conclude(job, tip, lambda: self.look(job, tip, found))
        finally:
            with self.guard:
                self.taken.pop(job["commit"], None)

    def look(self, job, tip, found):
        """What `blame` says, added to the difference that was found."""
        # One at a time, and on the server also during a round: this is rare, and everybody works on a wrong branch meanwhile.
        with contextlib.nullcontext() if "late" in job else self.reverting:
            # A place called `replay_*` waits behind everybody on the server.
            apart = f"{'replay' if 'late' in job else 'bisect'}_{uuid.uuid4().hex}"
            # What differed must not get lost if this never comes to its end.
            job["seen"] = found["keys"]
            write_json(REPLAYS / job["commit"] / "job.json", job)
            try:
                return {**found, **self.blame(job, tip, apart)}
            except Later as reason:
                if not reason.args:
                    return None
                job["waits"] = job.get("waits", 0) + 1
                if job["waits"] == 4:
                    return {**found, **known_culprit(job), "reverted": f"left on the branch: {reason}"}
                write_json(REPLAYS / job["commit"] / "job.json", {**job, "spent": spent(job), "after": time.time() + REST * 6 * job["waits"]})
                return "busy"
            finally:
                self.close(apart)

    def blame(self, job, tip, name):
        """Finds the commit that made the pair differ and takes it back, or says why it stays."""
        class Unclear(Exception):
            pass

        job.pop("culprit", None)  # From a search that did not come to its end.
        played = narrow(job, job["seen"])

        def same(tree, on=tip):
            found = self.holds(played, tree, on, name, patient=True)
            if found == "unbuilt":
                raise Unclear("left on the branch: an older version does not build with today's tools, so the cause is unknown")
            if not found:
                raise Later
            return found["result"] != "differs"

        def version(commit):
            return self.tree(commit, tip)

        try:
            if same(version(tip)):
                # It differed a minute ago. Or only the whole file shows it.
                whole, played = played is job, job
                if whole or same(version(tip)):
                    return {"result": "flaky"}
            commits = git("rev-list", "--first-parent", "--reverse", f"{job['commit']}^..{tip}").splitlines()
            own = False
            if not same(version(job["change"])):
                proof = job["proof"]
                if "paired" not in proof or not same(version(proof["paired"])):
                    if "compared" not in proof or not git("diff", "--name-only", proof["compared"], proof["paired"]) or not same(version(proof["compared"])):
                        return {"result": "stale"}
                    # Nobody has compared what the author put together by hand, so that counts as an edit after the pair.
                    if not proof.get("by_hand"):
                        raise Unclear("left on the branch: something that landed after the pair, and before its copy was updated, clashes with the change")
                own = True  # The edits after the pair did change what is drawn.
            elif commits[0] == tip or not same(version(commits[0])):
                # Alone it was right, so it clashes with something that landed before it. Either of the two can be the wrong one.
                raise Unclear("left on the branch: the change clashes with one that landed between its author's base and itself")
            good, bad = 0, 0 if own else len(commits) - 1
            while bad - good > 1:
                middle = (good + bad) // 2
                good, bad = (middle, bad) if same(version(commits[middle])) else (good, middle)
            culprit = commits[bad]
            if done := taken_back(culprit):
                return {"culprit": culprit, "reverted": done}
            if "late" in job:
                return {"culprit": culprit, "reverted": "left on the branch: this was found long after the landing, and others may have built on it"}
            if len(git("rev-parse", f"{culprit}^@").splitlines()) != 1:
                return {"culprit": culprit, "reverted": "left on the branch: it is a merge"}
            if REVERTED.search(git("log", "-1", "--format=%B", culprit)):
                return {"culprit": culprit, "reverted": "left on the branch: it takes back another commit"}
            job["culprit"] = culprit
            write_json(REPLAYS / job["commit"] / "job.json", job)
            before = git("rev-parse", f"{culprit}^^{{tree}}")
            change = commit_tree(before, culprit, "revert")
            try:
                # The newest prepared tip, where somebody may have repaired it already.
                with self.guard:
                    newest = self.prepared()
                if newest != tip:
                    self.close(name)  # A place stays on the tip it was opened on.
                if newest != tip and same(git("rev-parse", f"{newest}^{{tree}}"), newest):
                    return {"culprit": culprit, "reverted": "repaired by a later landing"}
                # Taking back edits that were wrongly declared leaves the old look, which the pair may never have matched.
                if not own and not same(rebase(culprit, change, newest), newest):
                    return {"culprit": culprit, "reverted": "left on the branch: without it the pair differs too"}
                # Otherwise a disturbance that is over by now would look like the work of the newest commit.
                if same(git("rev-parse", f"{newest}^{{tree}}"), newest):
                    return {"result": "flaky"}
                fetch()
                if moved(newest, culprit):
                    raise Later(MOVED)
            except Refused as error:
                return {"culprit": culprit, "reverted": f"left on the branch: {error}"}
            return {"culprit": culprit, "reverted": self.take_back(job, culprit, before, newest, own)}
        except Unclear as reason:
            return {"reverted": str(reason)}

    def holds(self, job, tree, tip, name, patient=False):
        """Whether the pair is the same on these files in one of its tries."""
        seen, tried, code = [], 0, 0
        for _ in range(TRIES + 1):
            while patient and "late" in job and in_round():
                self.go_on(job)
                time.sleep(REST / 4)
            if in_round() and not patient:
                # One difference is enough to look closer: `blame` starts with the same files again.
                return {"result": "differs", "keys": sorted(set(seen))} if seen else "busy"
            same, keys, code = self.play(job, tree, tip, name)
            if same:
                return {"result": "flaky" if seen else "same", "keys": sorted(set(seen))}
            if same is False:
                tried, seen = tried + 1, seen + (keys or ["did not come to its end"])
                job["differed"] = sorted(set(seen))
                if tried == TRIES:
                    return {"result": "differs", "keys": sorted(set(seen))}
        return "unbuilt" if code == UNBUILT and patient else None

    def next(self):
        with self.guard:
            self.give_up()
            if in_round():
                return None, self.tip  # The build of a round comes first there.
            tip = self.prepared()
            if self.replaced:
                return None, tip

            def playable(job):
                return tip and job.get("after", 0) <= time.time() and git("merge-base", "--is-ancestor", job["commit"], tip, check=False).returncode == 0
            # The server takes up to 20 minutes to prepare the tip after new Rust. Until then what has just landed needs no machine.
            jobs = [job for job in owed() if job["commit"] not in self.taken and playable(job)]
            # One that a round has sent away looks for room again every few seconds. A late pair must not get it instead.
            if len(jobs) < 2 and time.time() - self.refused > REFUSED_FOR \
                    and not any("late" in job and "searched" not in job for job in self.taken.values()):
                jobs += [job for job in late() if job["commit"] not in self.taken]
            for job in jobs:
                if playable(job) and not self.gone(job) \
                        and not self.undrawn(job) and not self.overtaken(job) and not any("searched" not in other and same_pair(job, other) for other in self.taken.values()):
                    scenario_files(job)
                    job.pop("searched", None)  # From a process that ended.
                    job["began"] = time.time()
                    self.taken[job["commit"]] = job
                    return job, tip
        return None, tip

    def give_up(self):
        """Lists the pairs that have waited too long and moves them behind all others. One that is played now, or differed and waits for
        its search, goes on: it has its own limit."""
        for job in owed():
            if time.time() - job["at"] > LATE and job["commit"] not in self.taken and not differences(job) and not self.gone(job) and not self.undrawn(job):
                note(job, {"result": "dropped", "keys": ["it waited for over an hour. It plays when there is room"]})
                write_json(REPLAYS / job["commit"] / "job.json", {**job, "late": time.time()})
        for job in late():
            if time.time() - job["at"] > LATE_KEPT and job["commit"] not in self.taken:
                if keys := differences(job):
                    self.settle(job, {"result": "differs", "keys": keys, "reverted": "left on the branch: the cause was not found within three days"})
                else:
                    clear_replay(job)

    def gone(self, job):
        """Its commit was taken back, so its pair says nothing any more. Or it took one back itself, and this process ended before
        it could say so."""
        if "culprit" in job and (by := taken_back(job["culprit"])):
            self.settle(job, {"result": "differs", "keys": job["seen"], "culprit": job["culprit"], "reverted": by})
            return True
        if not (by := taken_back(job["commit"])):
            return False
        self.settle(job, {"result": "gone", "keys": [], "reverted": by})
        return True

    def undrawn(self, job):
        """A change of tests, docs or the lab draws nothing, so its pair can only show what others did."""
        if any(not path.startswith("tools/nsh-lab/") and not UNDRAWN.search(path) for path in git("diff", "--name-only", f"{job['commit']}^", job["commit"]).splitlines()):
            return False
        self.settle(job, {"result": "undrawn", "keys": []})
        return True

    def overtaken(self, job):
        """A late pair whose files or scenario a later landing changed or played again, and that landing was the same when it was
        replayed. A difference would only show the later edit."""
        if "late" not in job or differences(job):
            return False

        def drawn(commit):
            return {path for path in git("diff", "--name-only", f"{commit}^", commit).splitlines()
                    if not path.startswith("tools/nsh-lab/") and not UNDRAWN.search(path) and path not in (*SERIES, "packages/nsh/nsh.json", "bun.lock")}
        since, own = set(git("rev-list", f"{job['commit']}..{TIP}").splitlines()), drawn(job["commit"])
        for other in replayed(job["at"]):
            if other["result"] in ("same", "flaky") and other["commit"] in since:
                if (other["session"], other["scenario"]) != (job["session"], job["proof"]["arguments"][0]):
                    if other["commit"] not in self.drawn:
                        self.drawn[other["commit"]] = drawn(other["commit"])
                    if not own & self.drawn[other["commit"]]:
                        continue
                self.settle(job, {"result": "covered", "keys": [], "by": other["commit"]})
                return True
        return False

    def covers(self, job, tip):
        """The same scenario with the same outcome for the author has just been the same on this tip for these too."""
        with self.guard:
            for other in owed() + late():
                if other["commit"] not in self.taken and same_pair(job, other) and git("merge-base", "--is-ancestor", other["commit"], tip, check=False).returncode == 0:
                    self.settle(other, {"result": "covered", "keys": [], "by": job["commit"]})

    def conclude(self, job, tip, judge):
        """Writes down what came out, or keeps the pair for later."""
        try:
            found = judge()
            if found == "search":
                return found
            if found == "busy":
                if "late" not in job:
                    self.refused = time.time()
                time.sleep(REST / 4)
                note_time(job)
            elif found:
                self.settle(job, found)
                if found["result"] == "same":
                    self.covers(job, tip)
            else:
                self.postpone(job)
        except Replaced:
            pass  # The players look at this by themselves.
        except Stopped as reason:
            self.settle(job, {"result": "not played", "keys": [str(reason)], **known_culprit(job)})
            return "stopped"
        except (Refused, OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
            print(f"{time.strftime('%H:%M:%S')} {job['commit'][:10]}: {error!r}", flush=True)
            self.faults[job["commit"]] = repr(error)[:200]
            self.postpone(job)

    def work(self):
        name = base = None
        try:
            while (owed() or late()) and not self.replaced:
                try:
                    job, tip = self.next()
                except (Refused, OSError, ValueError, subprocess.SubprocessError) as error:
                    # The Mac slept or GitHub is out of reach.
                    print(f"{time.strftime('%H:%M:%S')} {error!r}", flush=True)
                    self.looked = time.time()
                    job = None
                if not job:
                    time.sleep(REST / 4)
                    continue
                ended = None
                try:
                    if tip != base:
                        if name:
                            self.close(name)
                        name, base = f"replay_{uuid.uuid4().hex}", tip
                    ended = self.conclude(job, tip, lambda: self.judge(job, tip, name))
                    if ended == "stopped":
                        # What was killed there may still run, and the place keeps its disk.
                        self.close(name)
                        name = base = None
                finally:
                    if ended != "search":
                        with self.guard:
                            self.taken.pop(job["commit"], None)
        finally:
            if name:
                self.close(name)

    def postpone(self, job):
        failed = job.get("failed", 0) + 1
        if failed == 4:
            fault = f"the machines failed four times, the last time with: {self.faults.get(job['commit'], 'nothing that this process saw')}"
            self.settle(job, {"result": "differs", "keys": job["seen"], **known_culprit(job), "reverted": f"left on the branch, and the cause was not found: {fault}"}
                        if job.get("seen") else {"result": "not played", "keys": [fault]})
        else:
            write_json(REPLAYS / job["commit"] / "job.json", {**job, "spent": spent(job), "failed": failed, "after": time.time() + REST * 3 * failed})

    def take_back(self, job, culprit, before, newest, own):
        """The commit that took the culprit off the branch, or why it is still there."""
        if (ROOT / "closed").exists():
            return "left on the branch: landings are closed"
        hour = {note["reverted"] for note in replayed(time.time() - 3600) if re.fullmatch("[0-9a-f]{40}", note.get("reverted", ""))}
        if len(hour) >= REVERTS:
            return f"left on the branch: {REVERTS} changes were taken back within an hour, so something else may be wrong"
        message = (f"revert: {git('log', '-1', '--format=%s', culprit)}\n\nThis takes back {culprit}. With it the pair of {job['commit'][:10]} "
                   f"({job['message']}) differs from what its author saw in {TRIES} of {TRIES} plays of {job['proof']['arguments'][0]}, "
                   + ("and without its author's edits after the pair not." if own else "without it not."))
        gave_up = []
        try:
            ticket = Ticket.create(culprit, commit_tree(before, culprit, message), None, argparse.Namespace(check=False, message=message, proof=None))
            try:
                # Before everybody else: until then all work on a branch that is known to be wrong.
                write_json(ticket.state_path, {"turn": 0, "cap": BATCH, "proved": newest, "culprit": culprit})
                take_turns(ticket, gave_up)
                result = read_json(ticket.result_path) or {"ok": False, "text": "; ".join(gave_up)}
            finally:
                ticket.remove()
        except Refused as error:
            result = {"ok": False, "text": str(error)}
        # The branch knows best, also after a round that died.
        if result["text"] == MOVED and not taken_back(culprit):
            raise Later(MOVED)
        return taken_back(culprit) or f"left on the branch: {result['text'].strip()[-300:]}"

    def settle(self, job, found):
        note(job, found)
        folder = REPLAYS / job["commit"]
        if (folder / "log").exists() and found["result"] != "same":
            (REPLAYS / "logs").mkdir(exist_ok=True)
            shutil.copyfile(folder / "log", REPLAYS / "logs" / f"{job['commit']}.log")
        clear_replay(job)


def note(job, found):
    remember({"commit": job["commit"], "message": job["message"], "session": job["session"], "copy": job.get("copy") or job["proof"].get("copy"), "scenario": job["proof"]["arguments"][0], **found})


def clear_replay(job):
    shutil.rmtree(REPLAYS / job["commit"])
    git("update-ref", "-d", f"refs/land/replays/{job['commit']}", check=False)


def differences(job):
    """What differed so far, also when no search for the cause has begun."""
    return job.get("seen") or job.get("differed")


def spent(job):
    """Seconds, also those of earlier tries."""
    return job.get("spent", 0) + time.time() - job.get("began", time.time())


def note_time(job):
    """Keeps the time of a pair that goes back to the others, unless `judge` did. A machine that had no room said so within
    seconds: that is no time of this pair, which would else be given up without a play."""
    if time.time() - job["began"] < 60:
        return
    path = REPLAYS / job["commit"] / "job.json"
    if (kept := read_json(path)) and all(kept.get(key) == job.get(key) for key in ("waits", "after")):
        write_json(path, {**kept, "spent": spent(job)})


def same_pair(one, other):
    """Whether both played the same scenario files with the same arguments and saw the same differences."""
    def expected(job):
        return [job["proof"].get(key) or None for key in ("arguments", "sides", "differences", "accepted")]
    if one["commit"] == other["commit"] or expected(one) != expected(other):
        return False
    return bool(files := scenario_files(one)) and files == scenario_files(other)


def scenario_files(job):
    """Their hashes, kept with the job: its folder goes when it is settled."""
    folder = REPLAYS / job["commit"] / "scenario"
    return job.setdefault("files", {str(path.relative_to(folder)): hashlib.sha256(path.read_bytes()).hexdigest() for path in folder.rglob("*") if path.is_file()})


def known_culprit(job):
    return {"culprit": job["culprit"]} if "culprit" in job else {}


def narrow(job, keys):
    """The same pair with only the scenarios that differed: a whole file can take half an hour, and `blame` plays it many times."""
    proof = job["proof"]
    names = [name for name in proof["scenarios"] if any(key.startswith(f"{name}: ") for key in keys)]
    if not names or any("," in name for name in names):
        return job
    arguments = list(proof["arguments"])
    if "--only" in arguments:
        at = arguments.index("--only")
        del arguments[at:at + 2]
    return {**job, "proof": {**proof, "arguments": [*arguments, "--only", ",".join(names)],
                             "differences": [one for one in proof.get("differences", []) if one[0] in names]}}


def moved(newest, culprit):
    """Whether something landed in the files of the culprit after the tip on which its guilt was shown."""
    files = [path for path in git("diff", "--name-only", f"{culprit}^", culprit).splitlines() if path != INVENTORY]
    return bool(files and git("diff", "--name-only", newest, TIP, "--", *files))


def taken_back(commit):
    """The commit on the branch that took this one back, if there is one."""
    return git("log", "--first-parent", "-n", "1", "--format=%H", "--fixed-strings", f"--grep=This takes back {commit}.", f"{commit}..{TIP}")


def in_round():
    with (ROOT / "lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_SH | fcntl.LOCK_NB)
        except BlockingIOError:
            return True
    return False


def owed():
    """The pairs that have not been played again, the oldest landing first. Without the late ones."""
    return sorted((job for path in REPLAYS.glob("*/job.json") if (job := read_json(path)) and "late" not in job), key=lambda job: job["at"])


def late():
    """The pairs that waited too long, the newest landing first."""
    return sorted((job for path in REPLAYS.glob("*/job.json") if (job := read_json(path)) and "late" in job), key=lambda job: -job["at"])


def replayed(since):
    path = REPLAYS / "history.jsonl"
    notes = [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []
    return [note for note in notes if note["at"] >= since]


def replays(_):
    """Runs apart from everybody until nothing is owed. A second one leaves at once."""
    REPLAYS.mkdir(exist_ok=True)
    while owed() or late():  # Again after the lock is free: a landing meanwhile found it taken.
        with (REPLAYS / "lock").open("a") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                return
            branch = Replays()
            over = threading.Event()
            threading.Thread(target=branch.watch, args=(over,), daemon=True).start()
            players = [threading.Thread(target=branch.work) for _ in range(PLAYERS)]
            for player in players:
                player.start()
            for player in players:
                player.join()
            for search in branch.searches:
                search.join()
            over.set()
        if branch.replaced:
            print(f"{time.strftime('%H:%M:%S')} A newer version is on the branch and takes over", flush=True)
            return start_replays()


def tidy():
    """Removes what landed from this Mac, apart from everybody: see tidy.py. It does nothing when it has just run."""
    code = git("show", f"{SOURCE}:tools/nsh-lab/land/tidy.py", check=False)
    if code.returncode == 0:
        with (ROOT / "tidy.log").open("ab") as log:
            subprocess.Popen([sys.executable, "-c", code.stdout.decode(), str(ROOT), TIP], stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True, cwd=ROOT)


def start_smoke(head=None):
    """Opens the newest landed page in Chrome, apart from everybody."""
    if head:
        (ROOT / "smoke-due").write_text(head)
    with (ROOT / "smoke.log").open("ab") as log:
        subprocess.Popen([str(ROOT / "land"), "smoke"], stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True, cwd=ROOT)


def notes(name):
    """The lines of this file. One that a full disk cut short is left out."""
    path = ROOT / name
    for line in path.read_text().splitlines() if path.exists() else []:
        with contextlib.suppress(ValueError):
            yield json.loads(line)


def smokes():
    return list(notes("smokes.jsonl"))


def smoke(_):
    """Until the newest landing has been opened. What lands meanwhile is opened in one go, and a second one leaves at once."""
    silent, last = 0, None
    while (due := (ROOT / "smoke-due").read_text().strip()) != next((note["commit"] for note in reversed(smokes()) if note["result"] != "no answer"), None):
        with (ROOT / "smoke.lock").open("a") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                return
            began, answer = time.time(), worker("smoke", due, output=subprocess.PIPE)
            said = answer.stdout.decode(errors="replace")
            print(said, flush=True)
            how = {0: "pass", 1: "broken"}.get(answer.returncode, "no answer")
            silent, last = (silent if due == last else 0) + 1 if how == "no answer" else 0, due
            good = next((note["commit"] for note in reversed(smokes()) if note["result"] == "pass"), None)
            with (ROOT / "smokes.jsonl").open("a") as log:
                log.write(json.dumps({"at": time.time(), "took": round(time.time() - began), "commit": due, "result": how, "good": good, "said": "" if how == "pass" else said[-1500:]}) + "\n")
        if silent == 3 and (ROOT / "smoke-due").read_text().strip() == due:
            return  # The next landing starts it again.
        if silent:
            time.sleep(60)


def broken_page():
    """What to tell while the last page that gave an answer does not open."""
    note = next((note for note in reversed(smokes()) if note["result"] != "no answer"), None)
    if not note or note["result"] == "pass":
        return None
    since = git("log", "--first-parent", "--format=  %h %s", f"{note['good']}..{note['commit']}", check=False).stdout.decode().rstrip() if note["good"] else ""
    return f"THE PAGE OF THE BRANCH DOES NOT OPEN since {note['commit'][:10]}. Landed since the last one that did:\n{since or '  unknown'}\n{note['said']}"


def start_replays():
    if owed() or late():
        with (ROOT / "replays.log").open("ab") as log:
            subprocess.Popen([str(ROOT / "land"), "replays"], stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True, cwd=ROOT)


def findings(notes):
    """What somebody has to know, in lines."""
    known = {note["reverted"] for note in replayed(0) if note["result"] == "differs" and "reverted" in note}
    return [told(note) for note in notes if note["result"] not in ("same", "flaky", "gone", "undrawn", "covered") or note["result"] == "gone" and note["reverted"] not in known]


def told(note):
    """One finding, for the author and whoever watches the branch."""
    who = f"{note['message']} ({note['commit'][:10]}, copy {note.get('copy') or 'unknown'}, session {note['session'] or 'unknown'})"
    what = f"{note['scenario']}: {'; '.join(note['keys'])[:400]}"
    if note["result"] == "differs":
        # Notes from before the reverts have no culprit.
        culprit, reverted = note.get("culprit"), note.get("reverted", "left on the branch")
        own = f" because of {git('log', '-1', '--format=%h %s', culprit)}" if culprit else ""
        ended = f"taken back by {reverted[:10]}" if re.fullmatch("[0-9a-f]{40}", reverted) else reverted
        return f"DIFFERS after landing{own}: {who}\n  {what}\n  {ended}. Log: {REPLAYS}/logs/{note['commit']}.log"
    if note["result"] == "gone":
        return f"TAKEN BACK by {note['reverted'][:10]}, so its pair does not play any more: {who}"
    if note["result"] == "stale":
        return f"OUTDATED: the pair now differs on its author's own files too, so the scenario or React moved: {who}\n  {what}"
    return f"NOT REPLAYED, {'; '.join(note['keys']) or 'the machines failed four times'}: {who}"


def broken_tests():
    """What the records of the clean tips found broken by the landings between two of them, the oldest record first."""
    folder = shlex.quote(str(Path(config()["root"]).parent / "nsh-loop/test-results"))
    said = subprocess.run([*config()["ssh"], config()["host"], f"cd {folder} 2>/dev/null || exit 0; for f in $(ls -tr | grep -E '^[0-9a-f]+[.]new[.]json$' | tail -n 100); do "
                           "[ -e \"${f%.new.json}.unsettled\" ] || { cat \"$f\"; echo; }; done"], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE).stdout.decode()
    records = []
    for line in said.splitlines():
        with contextlib.suppress(ValueError):
            records.append(json.loads(line))
    records = [record for record in records if isinstance(record, dict)]
    # A test that comes and goes has an owner already, and blames whatever landed before the record it failed in.
    listed = git("show", f"{SOURCE}:tools/nsh-lab/loop/tests/quarantine.json", check=False)
    quarantined = {} if listed.returncode else json.loads(listed.stdout)
    for record in records:
        record["failures"] = [failure for failure in record["failures"] if failure["name"] not in quarantined.get(failure["file"], {})]
    return records


def blamed_tests(record):
    """One line per test file, and the landings that can have broken it."""
    authors = {note["commit"]: (note.get("copy") or note.get("proof", {}).get("copy"), note["session"]) for note in [*replayed(0), *owed(), *late()]}
    files = {}
    for failure in record["failures"]:
        files.setdefault((failure["file"], tuple(failure["commits"])), []).append(failure)
    lines = []
    for (file, commits), failures in files.items():
        lines.append(f"TESTS BROKEN between {record['previous'][:10]} and {record['commit'][:10]}: {file}, {len(failures)} cases\n"
                     f"  {failures[0]['name']}: {' '.join(failures[0]['cause'].split())[:200]}")
        for commit in commits[:8]:
            shown = git("log", "-1", "--format=%h %s", commit, check=False).stdout.decode().strip() or commit[:10]
            copy, session = authors.get(commit) or (None, None)
            lines.append(f"  {'by' if len(commits) == 1 else 'perhaps by'} {shown} (copy {copy or 'unknown'}, session {session or 'unknown'})")
        if len(commits) > 8:
            lines.append(f"  or by one of {len(commits) - 8} more landings")
    return lines


def alarm():
    """A line when the replays stand still. While they run they give up what is older, except for what is played just then or
    differed, so this waits for as long as that may take on top."""
    waits = [job for job in owed() if time.time() - job["at"] > LATE + (SEARCHING if differences(job) else PLAYING)]
    if not waits:
        return None
    ended = max((note["at"] for note in replayed(0)), default=0)
    return (f"ALARM: {len(owed())} landed changes wait for their replay, the oldest for {int(time.time() - waits[0]['at']) // 60} min ({waits[0]['commit'][:10]}); "
            f"the last replay ended {int(time.time() - ended) // 60} min ago")


def news(_):
    """What nobody has read yet: for a scheduled check, which stays silent when this prints nothing."""
    seen = REPLAYS / "read"
    since = float(seen.read_text()) if seen.exists() else 0
    notes = [note for note in replayed(since) if note["at"] > since]
    for line in findings(notes):
        print(line)
    if notes:
        seen.write_text(repr(notes[-1]["at"]))
    told_alarm = REPLAYS / "read-alarm"
    if (line := alarm()) and (not told_alarm.exists() or time.time() - told_alarm.stat().st_mtime > LATE - 300):
        print(line)
        told_alarm.touch()
    told_page, page = REPLAYS / "read-page", broken_page()
    if page and (not told_page.exists() or told_page.read_text() != page):
        print(page)
        REPLAYS.mkdir(exist_ok=True)
        told_page.write_text(page)
    told_tests = REPLAYS / "read-tests"
    known = told_tests.read_text().split() if told_tests.exists() else []
    records = [record for record in broken_tests() if record["commit"] not in known]
    for record in records:
        print(*blamed_tests(record), sep="\n", end="\n" if record["failures"] else "")
    if records:
        REPLAYS.mkdir(exist_ok=True)
        told_tests.write_text("\n".join([*known, *(record["commit"] for record in records)][-200:]))


def build(head, tip, said, mode=None):
    """`verify`, when the server may be out of reach: that is no fault of the changes, and the round goes on."""
    try:
        return verify(head, tip, said, mode)
    except Refused as error:
        said.write(f"{error}\n".encode())
        return 255


def lead(_):
    """One round, run apart from the authors by whoever got the turn: killing an author cannot stop it."""
    tip = fetch()
    # Someone trying another version of this tool (NSH_LAND_SOURCE) runs it on their own changes only.
    tickets = [ticket for ticket in waiting() if ticket.source == SOURCE]
    for ticket in tickets:
        # A round that died right after its push left no answers.
        commit = ticket.state.get("commit")
        if commit and git("merge-base", "--is-ancestor", commit, tip, check=False).returncode == 0:
            let_go(ticket.copy)
            owe_replay(ticket, commit, tip)
            ticket.answer(True, f"Landed {commit}\nIf the preview is behind, run `land publish`.", commit=tip, own=commit)
            start_smoke(tip)
    tidy()
    start_replays()
    for ticket in tickets:
        # A repair can land while a revert waits for its turn.
        if "culprit" in ticket.state and not ticket.result_path.exists() and moved(ticket.state["proved"], ticket.state["culprit"]):
            ticket.answer(False, MOVED)
    tickets = [ticket for ticket in tickets if not ticket.result_path.exists()]
    line = give_way(tickets)
    batch = next_batch(line, tip)
    taken = [ticket for ticket, _, _ in batch]
    if any(ticket.state.get("new_rust") for ticket in line if ticket not in taken and not ticket.result_path.exists()) or early_due(tip) or (note := read_json(SPEC)) and not stands(note):
        start_warming()
    makers = [ticket for ticket in line if ticket not in taken and not ticket.result_path.exists() and changes_base(ticket, tip)]
    for ticket in line:
        # For `land status`. Its author can be gone by now, and `rehearse` writes here too.
        if ticket not in taken and ticket.state.get("makes_base", False) != (ticket in makers) and not ticket.result_path.exists() and ticket.load():
            ticket.save(makes_base=ticket in makers)
    if any(unrehearsed(ticket, tip) for ticket in makers):
        start_rehearsing()
    if not batch:
        return
    started, members, head = time.time(), [ticket for ticket, _, _ in batch], batch[-1][1]
    for ticket, commit, _ in batch:
        ticket.save(running=len(batch), commit=None if ticket.check else commit)
    log = QUEUE / "rounds" / f"{head}.log"
    log.parent.mkdir(exist_ok=True)
    with log.open("wb") as output:
        # Each was compared with React on its own tree. Together they are still small.
        short = all(not ticket.merged and (ticket.proof and small(ticket.base, ticket.change) and tests_ran(ticket.base, ticket.change) or unplayed(ticket.base, ticket.change)) for ticket in members)
        code = build(head, tip, output, "check" if members[0].check else "small" if short else None)
    report = log.read_text(errors="replace")
    outcome = "failed"
    if code in (75, 255):
        # The machine failed, not the change: the same tickets go again, and only give up when it keeps failing.
        outcome = "worker"
        for ticket in members:
            tries = ticket.state.get("tries", 0) + 1
            ticket.save(tries=tries)
            # In a batch any of them can be the one that breaks it. A worker that never works again must end some day too.
            if tries >= 4 and len(batch) == 1 or tries == 12:
                ticket.answer(False, report + "The build worker failed again and again, not your change. Nothing was pushed; run the same command again later.")
        if len(batch) > 1 and min(ticket.state["tries"] for ticket in members) > 1:
            # One change that breaks the worker every time must not take the others with it.
            halve(batch)
    elif code and len(batch) > 1:
        split(batch, report)
    elif code:
        members[0].answer(False, report + "The change did not pass. Nothing was pushed or published.", build=head)
    elif members[0].check:
        outcome = "checked"
        for ticket in members:
            ticket.answer(True, report + "Checked. Nothing was pushed or published.", build=head)
    else:
        # Never forced: GitHub refuses it when someone pushed meanwhile, and the next round stacks on their commit.
        pushed = git("push", "-q", "origin", f"{head}:refs/heads/{BRANCH}", check=False)
        now = fetch()
        if pushed.returncode == 0 or git("merge-base", "--is-ancestor", head, now, check=False).returncode == 0:
            outcome = "landed"
            shown = worker("publish", head, output=subprocess.DEVNULL).returncode == 0
            start_smoke(head)
            preview = f"Preview: {config()['preview']}" if shown else f"{head[:10]} is not in the preview. Run `land publish`."
            for ticket, commit, _ in batch:
                let_go(ticket.copy)
                owe_replay(ticket, commit, head)
                ticket.answer(True, f"{report}Landed {commit}\n{preview}", commit=head, own=commit, build=head)
        elif now == tip and all(ticket.state.get("pushes", 0) < 2 for ticket in members):
            for ticket in members:
                ticket.save(pushes=ticket.state.get("pushes", 0) + 1)
        elif now == tip:
            for ticket in members:
                ticket.answer(False, "GitHub refused the push: " + pushed.stderr.decode(errors="replace").strip())
        else:
            outcome = "moved"
    if outcome == "landed":
        start_replays()
    for ticket in members:
        if not ticket.path.exists():
            ticket.remove()  # Its author left during the round.
        elif not ticket.result_path.exists():
            # Another batch is other Rust. That it has to compile again is no reason to stop giving way.
            ticket.save(running=0, commit=None, **({"compiles": 0} if outcome == "failed" else {}))
    with (ROOT / "rounds.jsonl").open("a") as history:
        history.write(json.dumps({"started": started, "ended": time.time(), "outcome": outcome, "commit": head,
                                  "changes": [{"at": ticket.at, "began": ticket.began, "message": ticket.message.split("\n")[0], "copy": ticket.copy and Path(ticket.copy).name,
                                               "answered": ticket.result_path.exists(), "new_rust": ticket.state["new_rust"]} for ticket in members]}) + "\n")
    for old in sorted(log.parent.glob("*.log"), key=lambda path: path.stat().st_mtime)[:-50]:
        old.unlink()
    if early_due(git("rev-parse", TIP)):
        start_warming()  # There may be no next round soon that would do it.
    if outcome == "worker" and any(not ticket.result_path.exists() for ticket in members):
        time.sleep(PAUSE)


def take_turns(ticket, gave_up):
    """Wait for the turn and start a round in its own process, until this ticket has an answer."""
    failures = 0
    while not ticket.result_path.exists():
        with (ROOT / "lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            if ticket.result_path.exists():
                return
            with (ROOT / "lead.log").open("wb") as log:
                # The round inherits the lock and holds it to its end, whatever happens to this process.
                process = subprocess.Popen([str(ROOT / "land"), "lead"], stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                                           pass_fds=[lock.fileno()], start_new_session=True, cwd=ROOT)
        if process.wait():
            failures += 1
            if failures == 3:
                gave_up.append((ROOT / "lead.log").read_text(errors="replace").strip())
                return
            time.sleep(5)
        elif not ticket.result_path.exists():
            # That round had nothing to do for it, for example because its Rust still compiles.
            time.sleep(TURN_PAUSE * (3 if {"new_rust", "makes_base"} & {name for name, value in (read_json(ticket.state_path) or {}).items() if value} else 1))


def code_lines(text, rust):
    """The lines of a file without those that are only a comment or blank. Within a string over several lines all of them stay.
    What this cannot tell apart for sure stays too."""
    code, block, string = [], None, False
    for line in text.split("\n"):
        bare = line.strip()
        if block:
            opened, dropped = block
            if "*/" not in bare:
                if not dropped:
                    code.append(line)
                continue
            block = None
            if not dropped or bare.split("*/", 1)[1].strip() != ("}" if opened == "{" else ""):
                code.append(line)
            continue
        if not string:
            if not bare or bare.startswith("//"):
                continue
            if comment := re.match(r"(\{?)\s*/\*", bare):
                rest = bare[comment.end():].split("*/", 1)
                if len(rest) == 1:
                    block = comment[1], True
                    continue
                if rest[1].strip() == ("}" if comment[1] else ""):
                    continue
        code.append(line)
        plain = line.replace("\\\\", "").replace("\\\"", "").replace("\\`", "").replace("'\"'", "")
        if rust:
            string ^= plain.count('"') % 2 == 1
        else:
            plain = re.sub(r"\"[^\"]*\"|'[^']*'", "", plain)
            string ^= plain.count("`") % 2 == 1
        if not string and "/*" in plain and "*/" not in plain[plain.rindex("/*"):]:
            block = "", False
    return code


def undrawn(path, before, after):
    """Whether what changed in this file cannot show on the screen: tests, docs, and whole comment lines in code."""
    if path == INVENTORY or UNDRAWN.search(path):
        return True
    if not re.search(r"\.(tsx?|mjs|js|rs)$", path):
        return False
    if any(git("cat-file", "-e", f"{commit}:{path}", check=False).returncode for commit in (before, after)):
        return False  # New or deleted.
    try:
        texts = [content(commit, path).decode() for commit in (before, after)]
    except UnicodeDecodeError:
        return False
    rust = path.endswith(".rs")
    if rust and any(re.search(r'\br#*"', text) for text in texts):
        return False
    return texts[0] != texts[1] and code_lines(texts[0], rust) == code_lines(texts[1], rust)


# Engine crates that the web build does not contain. As `light` in worker.sh, without the web's own.
NOT_WEB = {"nsh-platform-macos", "nsh-platform-ios", "nsh-platform-android", "nsh-platform-windows", "nsh-windows-app"}
ENGINE_PATCHES = "packages/nsh/patches/nsh/"


def beyond_web(base, change):
    """Whether this change cannot reach the web build: patches of the engine for macOS, Windows or phones alone, with tests and docs. A web pair can then
    only show what others did. On 26 December one such landing was refused twice for a fault in the web app's composer."""
    def lines(commit):
        return content(commit, f"{ENGINE_PATCHES}series").decode().split("\n")
    patches, series = set(), False
    for path in git("diff", "--name-only", "--no-renames", base, change).splitlines():
        if undrawn(path, base, change):
            continue
        if path == f"{ENGINE_PATCHES}series":
            series = True
        elif path.startswith(ENGINE_PATCHES) and path.endswith(".patch"):
            texts = [content(commit, path) for commit in (base, change) if not git("cat-file", "-e", f"{commit}:{path}", check=False).returncode]
            # Every file that a patch names, also in a rename without edits.
            named = [{file for line in re.findall(rb"^(?:\+\+\+|---|(?:rename|copy) (?:from|to)|diff --git) (.+)", text, re.M) for file in re.findall(rb"(?:^|(?<=\s))(?!/dev/null)(?:[ab]/)?(\S+)", line)} for text in texts]
            if not all(named) or any(not (crate := re.match(rb"crates/([^/]+)/", file)) or crate[1].decode() not in NOT_WEB for file in set().union(*named)):
                return False
            patches.add(path.removeprefix(ENGINE_PATCHES))
        else:
            return False
    if not patches or web_start(base, change):  # The start has to name its proof, also for a comment.
        return False
    # The other patches stay, in their order.
    return not series or len({tuple(line for line in lines(commit) if line.strip() not in patches) for commit in (base, change)}) == 1


def since_last_landing(copy, kind):
    """The receipts of this copy in this folder, newest first. One from before the copy, or of a change that landed from it, says
    nothing about its edits."""
    landed = Path(git("rev-parse", "--absolute-git-dir", cwd=copy)) / LANDED
    made, receipts = max(path.stat().st_mtime for path in (copy / ".git", landed) if path.exists()), []
    for path in (ROOT / kind).glob("*.json"):
        with contextlib.suppress(FileNotFoundError):
            if not path.name.endswith(".held.json") and path.stat().st_mtime > made:
                receipts.append((path.stat().st_mtime, path))
    for at, path in sorted(receipts, reverse=True):
        proof = None
        with contextlib.suppress(ValueError):  # Being written for another copy.
            proof = read_json(path)
        if proof and (proof.get("copy") or Path(proof.get("pictures", "")).parent.name) == copy.name:
            yield {"tree": path.stem, "at": at, **proof}


def put_together_by_hand(old, compared, base, change):
    """What was compared, on the newer base, where Git could not move it: (its tree, the files whose edit is another one now). A conflict says only
    that the branch changed the lines beside the edit. The author put both together, and where the added and removed lines are those that were
    compared, the edit is the same. On 27 December a finished change went back for its pair four times in one evening, twice for this."""
    result = git("merge-tree", "--write-tree", "--name-only", "--messages", f"--merge-base={old}", base, compared, check=False).stdout.decode().splitlines()
    told = {line for line in result if line.startswith("CONFLICT")}
    paths = sorted(line.removeprefix("CONFLICT (content): Merge conflict in ") for line in told)
    if not told or any(not line.startswith("CONFLICT (content): Merge conflict in ") for line in told):
        return None  # Deleted or moved on one side.

    def edit(before, after, path):
        lines = git("diff", "--no-renames", "--no-color", "-U0", before, after, "--", path).splitlines()
        first = next((at for at, line in enumerate(lines) if line.startswith("@@")), len(lines))
        return [line for line in lines[first:] if line[:1] in "+-"] or None  # Nothing tells the edits of a picture apart.
    tree, others = result[0], []
    for path in paths:
        mode = git("ls-tree", change, "--", path).split()[:1]
        if mode not in (["100644"], ["100755"]):
            return None
        if path != INVENTORY and not UNDRAWN.search(path) and (not (mine := edit(old, compared, path)) or mine != edit(base, change, path)):
            others.append(path)
        tree = tree_with(tree, {path: ["x" if mode == ["100755"] else "f", content(change, path)]})
    return tree, others


def earlier_pair(copy, base, change, reason):
    """The last pair of this copy, when the edits after it do not change what is drawn. The pair plays again after the landing,
    and `paired` tells then whether these edits are at fault."""
    proof = next(since_last_landing(copy, "pairs"), None)
    if not proof or not (Path(proof["pictures"]) / "scenario").is_dir():
        raise Refused("Run ~/.openchamber-nsh/loop pair SCENARIO in this copy. It has no completed React + NSH comparison.")
    again = "Run ~/.openchamber-nsh/loop pair SCENARIO in this copy again."
    old = proof.get("base") or proof["tip"]
    if any(git("cat-file", "-e", name, check=False).returncode for name in (old, proof["tree"])):
        raise Refused(f"The files of the last pair are gone. {again}")
    compared, others, by_hand = commit_tree(proof["tree"], old, "compared"), [], None
    try:
        moved_on = commit_tree(rebase(old, compared, base), base, "paired")
    except Refused:
        if not (by_hand := put_together_by_hand(old, compared, base, change)):
            raise Refused(f"What landed since the last pair changed the same places as you. {again}") from None
        moved_on, others = commit_tree(by_hand[0], base, "paired"), by_hand[1]
        print("The branch changed lines beside your edit since the last pair, and you put both together" + ("" if others else ": your edit itself is the one that was compared"))
    later = [path for path in git("diff", "--name-only", "--no-renames", moved_on, change).splitlines() if not undrawn(path, moved_on, change)] + others
    if later and not git("diff", "--name-only", base, moved_on):
        raise Refused(f"The last pair compared none of your edits. {again}")
    if later and not reason:
        raise Refused("These files changed after the last pair, and not only in comments:\n  " + "\n  ".join(later[:20]) +
                      f"\nIf that changes what is drawn: {again} If not, say why: --same-drawing 'reason'.")
    print(f"Your last pair counts, of tree {proof['tree'][:10]}: the edits after it do not change what is drawn")
    return {**proof, "compared": compared, "paired": moved_on, "later": later, "by_hand": by_hand is not None}


# How the web app starts. On 26 December a change here landed after a pair that nobody could see from the commit, and two sessions read it backwards.
WEB_START = re.compile(r"^packages/nsh/(src/web/page/start/|(bundle|App|AppContent)\.tsx$|patches/nsh-compiler/start-chunk\.patch$|patches/nsh/web-start-[^/]*\.patch$"
                       r"|scripts/web-(early|start|start-site|package|sides)\.mjs$)")
# These hold other settings too, so only these parts of them count.
WEB_START_PARTS = {"packages/nsh/nsh.json": lambda text: json.loads(text).get("startChunk"),
                   "packages/nsh/src/web/page/surfaces.ts": lambda text: re.findall(r"\b(?:shell|sidebar)\b.*", text)}


def web_start(base, change):
    """The files of this change that decide how the web app starts."""
    def part(commit, path):
        found = git("show", f"{commit}:{path}", check=False)
        return WEB_START_PARTS[path](found.stdout.decode()) if not found.returncode else None
    return [path for path in git("diff", "--name-only", "--no-renames", base, change).splitlines()
            if WEB_START.match(path) or path in WEB_START_PARTS and part(base, path) != part(change, path)]


def test_name(file, here, copy):
    """The same file has three names: from here, from the top of the copy and from packages/nsh."""
    return (str((here / file).resolve().relative_to(copy)) if (here / file).exists() else file).removeprefix("packages/nsh/")


def after_shell(copy):
    """After `loop sh` this copy's place on the server may hold edits that Git here never sees, so a pass there is not one of these files."""
    state = Path(git("rev-parse", "--absolute-git-dir", cwd=copy)) / f"nsh-loop-{copy.name}.json"
    return state.exists() and read_json(state).get("shell", True) is not False


def named_proof(args, base, change):
    """What the author names as the proof of a change to the web start, for its commit. The pair or the tests have to be of these files."""
    touched = web_start(base, change)
    if not touched:
        return None
    pair, tests = getattr(args, "pair", None), getattr(args, "test", None) or []
    if not pair and not tests:
        raise Refused("This changes how the web app starts:\n  " + "\n  ".join(touched[:8]) + "\nName what proves it, and the commit will say so: --pair SCENARIO or --test FILE..., with `land finish` or `land submit`.")
    said = []
    if pair:
        played_ = (args.proof or {}).get("arguments", [""])[0]
        if Path(pair).name != Path(played_).name:
            raise Refused(f"The last pair of this copy played {played_ or 'nothing'}, not {Path(pair).name}. Run loop pair {pair}, or name the one that played.")
        if later := set(args.proof.get("later") or []) & set(touched):
            raise Refused(f"The last pair ran before your edit of {', '.join(sorted(later))}, so it proves nothing about the start. Run loop pair {pair} again.")
        said.append(f"loop pair {Path(played_).name} ({', '.join(args.proof['scenarios'])})")
    if tests:
        tree = git("rev-parse", f"{change}^{{tree}}")
        passed = read_json(ROOT / "tested" / f"{tree}.json") or []
        here = Path.cwd()
        copy = Path(git("rev-parse", "--show-toplevel", cwd=here))
        names = [test_name(file, here, copy) for file in tests]
        if pair and after_shell(copy):
            names = []  # They passed, but nothing says of which files.
        if missing := [name for name in names if name not in passed]:
            raise Refused(f"Nothing says that {missing[0]} passed for these files. `land finish --test FILE...` runs and records it.")
        said += [f"tests {', '.join(names)}"] if names else []
    return f"Checked by: {'; '.join(said)}"


# What decides how every check and test comes out, and what draws or plays every pair.
FOR_ALL = re.compile(r"^bun\.lock$|(^|/)(package|tsconfig[^/]*)\.json$|^packages/nsh/nsh\.json$")
FOR_ALL_PAIRS = re.compile(r"^packages/nsh/theme/|^tools/nsh-lab/loop/((driver|side|play|motion|pages|proxy|registrations)\.mjs|[^/]+\.(js|conf))$")
TEST = re.compile(r"\.test\.[jt]sx?$")
SCRIPT = re.compile(r"(/index)?\.[mc]?[jt]sx?$")


def texts(files):
    """What is in these [(commit, path)], in one call. A file that is not there is empty."""
    asked, found = list(files), {}
    out = subprocess.run(["git", "cat-file", "--batch"], cwd=REPO, input="".join(f"{commit}:{path}\n" for commit, path in asked).encode(), stdout=subprocess.PIPE, check=True).stdout
    at = 0
    for one in asked:
        end = out.index(b"\n", at)
        head, at = out[at:end], end + 1
        if head.endswith(b" missing"):
            found[one] = ""
            continue
        size = int(head.split()[-1])
        found[one], at = out[at:at + size].decode(errors="replace"), at + size + 1
    return found


def aliases(commit):
    """The names under which the app imports files, the longest first: (name, whether the whole import is it, the path it stands for)."""
    try:
        config = json.loads(texts([(commit, "packages/nsh/nsh.json")])[commit, "packages/nsh/nsh.json"] or "{}")
    except ValueError:
        config = {}
    names = config.get("resolve", {}).get("alias", {})
    return sorted(((name.rstrip("$"), name.endswith("$"), os.path.normpath(os.path.join("packages/nsh", path))) for name, path in names.items()), key=lambda alias: -len(alias[0]))


def imports(text, path, known):
    """The files that this source names in an import, a script without its ending."""
    found = set()
    for name in re.findall(r"""(?:from|import|require)\s*\(?\s*["']([^"'\n]+)["']""", text):
        name = name.split("?")[0]
        if name.startswith("."):
            places = [os.path.join(os.path.dirname(path), name)]
        else:
            places = [target + name[len(short):] for short, whole, target in known if name == short or not whole and name.startswith(short + "/")][:1]
            if name.startswith("@/"):
                places.append(f"packages/ui/src/{name[2:]}")  # React takes this one also where the app has its own.
        found.update(SCRIPT.sub("", re.sub(r"/index$", "", os.path.normpath(place))) for place in places)
    return found


ALL_PAIRS = "every pair is drawn or played with it"


def touched(change, base, old):
    """What landed from `old` to `base` that can change what was found out about this edit: {path: why}. That is what meets the edit:
    its own files, what they import and what imports them. All that a scenario loads would be the whole app: the pair of one chat
    ran 1,361 files, and after three landings 6 of 100 such pairs would still count, of these 65. What reaches the edit from
    farther away, the engine too, shows in the round and when the pair plays again after the landing."""
    landed = {path for path in git("diff", "--name-only", "--no-renames", old, base).splitlines() if path not in (INVENTORY, LAYOUTS) and not path.endswith(".md")}
    own = {path for path in git("diff", "--name-only", "--no-renames", base, change).splitlines() if path != INVENTORY}
    scripts = [path for path in landed if SCRIPT.search(path)]
    text = texts([(change, path) for path in own if SCRIPT.search(path)] + [(commit, path) for commit in (old, base) for path in scripts])
    known, sources = aliases(base), {SCRIPT.sub("", path) for path in own}
    used = set().union(*(imports(text[change, path], path, known) for path in own if SCRIPT.search(path)))
    compiled = any(path.startswith(tuple(RUST)) for path in own)
    found = {}
    for path in sorted(landed):
        if path in own:
            why = "you edit it too"
        elif FOR_ALL.search(path):
            why = "everything depends on it"
        elif compiled and path.startswith(tuple(RUST)):
            why = "it is compiled together with your edit"
        elif SCRIPT.sub("", path) in used:
            why = "your edit imports it"
        elif SCRIPT.search(path) and any(sources & imports(text[commit, path], path, known) for commit in (old, base)):
            why = "it imports your edit"
        elif FOR_ALL_PAIRS.search(path):
            why = ALL_PAIRS
        else:
            continue
        if path in own or not undrawn(path, old, base):
            found[path] = why
    return found


def touched_tests(change, base, old, passed):
    """What landed from `old` to `base` that the tests in `passed` never ran with, beside what `touched` finds: {path: why}. A test opens
    a unit by its name and compares it with a line of React's layouts, so no import shows either. For the pair a test is nothing."""
    landed = [path for path in git("diff", "--name-only", "--no-renames", old, base).splitlines() if path.startswith("packages/") and not path.endswith(".md")]
    own = [path for path in git("diff", "--name-only", "--no-renames", base, change).splitlines() if path.startswith("packages/") and path != LAYOUTS]
    ran = [name if name.startswith("packages/") else f"packages/nsh/{name}" for name in passed if SCRIPT.search(name)]
    tests = [path for path in landed if TEST.search(path)]
    text = texts([(change, path) for path in {*ran, *own} if SCRIPT.search(path)] + [(base, path) for path in tests])
    known, sources = aliases(base), {SCRIPT.sub("", path) for path in own}
    used = set().union(*(imports(text[change, path], path, known) for path in {*ran, *own} if SCRIPT.search(path)))

    def unit(path):
        """units/NAME/..., and NAME.tsx, NAME.states.ts, NAME.test.tsx anywhere."""
        return path.split("/")[3] if path.startswith("packages/nsh/units/") else os.path.basename(path).split(".")[0]

    def names(commit, test, name):
        return unit(test) == name or any(before + name + after in text[commit, test] for before, after in ('""', "''", "``", ("units/", "/")))
    edited = {unit(path) for path in own}
    asked = {name[len("unit:"):] for name in passed if name.startswith("unit:")}

    def opened(name):
        return name in asked or any(names(change, test, name) for test in ran)
    found = {}
    for path in landed:
        if path == LAYOUTS:
            before, now = ({} if git("cat-file", "-e", f"{commit}:{LAYOUTS}", check=False).returncode else layouts(commit) for commit in (old, base))
            changed = sorted({name for name, scheme in before.keys() | now.keys() if before.get((name, scheme)) != now.get((name, scheme))})
            read = [name for name in changed if name in edited or opened(name)]
            if read:
                found[path] = f"your tests compare with React's {', '.join(read[:3])} in it"
        elif path in ran:
            found[path] = "it is one of these tests"
        elif path in tests:
            if sources & imports(text[base, path], path, known) or any(names(base, path, name) for name in edited):
                found[path] = "it tests what you edit"
        else:
            if SCRIPT.sub("", path) in used:
                why = "your edit or one of its tests imports it"
            elif path.startswith("packages/nsh/tests/helpers/") and CHOSEN in passed:
                why = "the tests may use it"  # Which files those were is not known.
            elif path.startswith("packages/nsh/") and opened(unit(path)):
                why = "your tests open it"
            else:
                continue
            # Only comments. That takes several calls of Git, so last.
            if UNDRAWN.search(path) or not undrawn(path, old, base):
                found[path] = why
    return found


def carried(copy, base, change):
    """The earlier states of this copy whose edit is the edit of now, newest first: the tree, the base it was on, whether the edit is
    the same to the letter or only draws the same, and which steps failed there."""
    now, seen = git("rev-parse", f"{change}^{{tree}}"), set()
    # The pair stays where it was played, however many bases ago. Checks and tests move along, so that state gives only the pair.
    pair = next(since_last_landing(copy, "pairs"), {}).get("tree")
    for receipt in sorted([*since_last_landing(copy, "trees"), *since_last_landing(copy, "pairs")], key=lambda one: -one["at"]):
        tree, old = receipt["tree"], receipt.get("base")
        if tree == now or tree in seen or not old or len(seen) >= 8 and tree != pair \
                or not receipt.get("failed") and not any(path.exists() for path in (ROOT / "gates" / tree, ROOT / "tested" / f"{tree}.json", ROOT / "pairs" / f"{tree}.json")) \
                or any(git("cat-file", "-e", name, check=False).returncode for name in (old, tree)):
            continue
        seen.add(tree)
        try:
            moved = tree if old == base else rebase(old, commit_tree(tree, old, "earlier"), base)
        except Refused:
            continue  # The same places changed on the branch, so the edit of now is another one.
        edited = [path for path in git("diff", "--name-only", "--no-renames", moved, now).splitlines() if path != INVENTORY]
        if all(undrawn(path, moved, now) for path in edited):
            yield {"tree": tree, "base": old, "same": not edited and len(seen) <= 8, "failed": receipt.get("failed", [])}


def named(landed, base, old):
    """For the author: {path: why} with the commit that changed each."""
    lines = [f"{path}, and {why} ({git('log', '-1', '--format=%h %s', f'{old}..{base}', '--', path)})" for path, why in landed.items()]
    return "\n".join(f"  {line}" for line in lines[:4]) + (f"\n  and {len(lines) - 4} more" if len(lines) > 4 else "")


def failed(tree, name, now):
    """Remembers that this step fails for these files, or no more. An older pass then does not go to a newer base past it."""
    path = folder(ROOT / "trees") / f"{tree}.json"
    state = read_json(path) or {}
    write_json(path, {**state, "failed": sorted({*state.get("failed", []), name} if now else {*state.get("failed", [])} - {name})})


def keep(copy, base, change, words):
    """Hands on what was found out about this edit on an older base, where nothing landed since that meets it. `words` says what the
    pair is about to be asked: its scenario and options."""
    tree = git("rev-parse", f"{change}^{{tree}}")
    state = folder(ROOT / "trees") / f"{tree}.json"
    write_json(state, {**(read_json(state) or {}), "copy": copy.name, "base": base, "at": time.time()})
    gate, tested = ROOT / "gates" / tree, ROOT / "tested" / f"{tree}.json"
    open_ = {name for name, wanted in (("checks", not gate.exists()), ("tests", not tested.exists()), ("pair", words)) if wanted} - set(read_json(state).get("failed", []))
    # Only the newest pair says how the edit looks: `submit` takes that one, and an older one may be what it disproved.
    pair = next(since_last_landing(copy, "pairs"), None) if words else None
    if pair and any(broken["at"] > pair["at"] and broken["arguments"][:1] == pair["arguments"][:1] for broken in since_last_landing(copy, "broke")):
        pair = None
    passed, met, kept, dropped = [], {}, {}, {}
    for one in carried(copy, base, change) if open_ else ():
        there = {"checks": one["same"] and (ROOT / "gates" / one["tree"]).exists(),
                 # The tests of the lab read the whole lab, which this does not follow.
                 "tests": one["same"] and [name for name in read_json(ROOT / "tested" / f"{one['tree']}.json") or [] if name != OWN_TESTS],
                 "pair": pair and pair["tree"] == one["tree"] and played(pair, *words)}
        for name in sorted(open_):
            if not there[name]:
                continue
            if one["base"] not in met:
                met[one["base"]] = touched(change, base, one["base"])
            # The round makes the same checks on the new tip, so an edit that passed them once does not need them again here.
            meets = {} if name == "checks" else {path: why for path, why in met[one["base"]].items() if name == "pair" or why != ALL_PAIRS}
            if name == "tests" and not meets:
                meets = touched_tests(change, base, one["base"], there["tests"])
            if meets:
                dropped.setdefault(name, (one, meets))
                continue
            kept[name] = one
            open_.remove(name)
            passed = there["tests"] if name == "tests" else passed
        if one["same"]:
            open_ -= set(one["failed"])
        if not open_:
            break
    if "checks" in kept:
        (folder(gate.parent) / tree).write_text(f"kept from {kept['checks']['tree']}")
    if passed:
        write_json(folder(tested.parent) / tested.name, passed)
    dropped = {name: found for name, found in dropped.items() if name not in kept}
    if kept or dropped:
        with (ROOT / "kept.jsonl").open("a") as log:
            log.write(json.dumps({"at": time.time(), "copy": copy.name, "tree": tree, "kept": sorted(kept), "dropped": {name: found for name, (_, found) in dropped.items()}}) + "\n")
    return kept, dropped


def folder(path):
    path.mkdir(parents=True, exist_ok=True)
    return path


def kept(args):
    """After `loop update`: which proofs of this copy still count on the new base, and what ended the others."""
    copy = Path(git("rev-parse", "--show-toplevel", cwd=Path.cwd()))
    base, change = read_change(args)
    if git("rev-parse", f"{base}^{{tree}}") == git("rev-parse", f"{change}^{{tree}}"):
        return
    last, words = next(since_last_landing(copy, "pairs"), None), None
    if last and last.get("arguments"):
        options = dict(zip(last["arguments"][1::2], last["arguments"][2::2]))
        words = Path(last["pictures"]) / "scenario" / last["arguments"][0], argparse.Namespace(before=None, sides=None, only=options.get("--only"), theme=options.get("--theme"))
    stay, ended = keep(copy, base, change, words)
    label = {"pair": f"pair of {last['arguments'][0]}" if last else "", "checks": CHECKS, "tests": "tests"}
    if stay:
        print(f"Still valid on the new base, no need to run again: {'; '.join(label[name] for name in stay)}")
    for name, (one, meets) in ended.items():
        print(f"No longer valid: {label[name]}. This changed on the branch since:\n{named(meets, base, one['base'])}")
    if ended:
        print("`land finish` runs what is no longer valid, and only that: once")
    # The latest of each: after a second look an earlier one no longer matters.
    before = list({row["what"]: row["base"] for row in work(copy.name, Path(git("rev-parse", "--absolute-git-dir", cwd=copy)) / LANDED) if row["what"] in ("series", "review")}.values())
    if not before:
        return
    files = lambda one, other: set(git("diff", "--name-only", "--no-renames", one, other).splitlines())
    both = sorted(files(base, change) & files(min(before, key=lambda one: int(git("rev-list", "--count", one))), base))
    print("A series or a review from before the move: " + (f"look again, because these files of yours changed on the branch too: {', '.join(both[:4])}" if both else "still counts, nothing that landed touches your files. Do not repeat either"))


def put_together(args):
    """For `loop update`, when Git alone cannot move the edits. With --marks the files with marks come after the tree."""
    if not args.marks:
        return print(rebase(args.base, args.change, args.tip))
    lines = git("merge-tree", "--write-tree", "--name-only", "--no-messages", f"--merge-base={args.base}", args.tip, args.change, check=False).stdout.decode().splitlines()
    tree, places = settle(lines[0], lines[1:], args.base, args.change, args.tip, marks=True)
    print("\n".join([tree or rebase(args.base, args.change, args.tip), *places]))


# The ticket of this command, once it handed one over, and whether that has its answer.
HANDED, ANSWERED = [], []


def listed(command, copy):
    """Names this command in running/COPY/PID, for `loop stop`. Its lock says that it is alive, so a number that another process has by now is never hit."""
    root = git("rev-parse", "--show-toplevel", cwd=Path(copy or ".").resolve(), check=False)
    if root.returncode:
        return
    folder = ROOT / "running" / Path(root.stdout.decode().strip()).name
    folder.mkdir(parents=True, exist_ok=True)
    for name in ("by", "stays", "step"):
        (folder / f"{os.getpid()}.{name}").unlink(missing_ok=True)
    LISTED[:] = [(folder / f"{os.getpid()}.new").open("w")]
    fcntl.flock(LISTED[0], fcntl.LOCK_EX)
    json.dump({"command": f"land {command}", "at": time.time(), "session": os.environ.get("OPENCODE_SESSION_ID")}, LISTED[0])
    LISTED[0].flush()
    mark = Path(LISTED[0].name).with_suffix("")
    Path(LISTED[0].name).rename(mark)  # Nobody sees it before it is locked and whole.
    atexit.register(mark.unlink, missing_ok=True)
    atexit.register(mark.with_suffix(".step").unlink, missing_ok=True)
    for number in (signal.SIGTERM, signal.SIGHUP):
        if signal.getsignal(number) != signal.SIG_IGN:  # nohup
            signal.signal(number, told_to_end)


LISTED, OUTCOME = [], []
# Seconds of each step of `land finish`.
SPENT = {}


def doing(text):
    """What this command is at, for `land status`."""
    if LISTED:
        with contextlib.suppress(OSError):  # It only informs.
            write_json(Path(LISTED[0].name).with_suffix(".step"), {"now": text, "at": time.time()})


KILLED = "KILLED, or the Mac went down, before it could say how it ended. The time is that of its start. A round that had this change can still land it, so look at the branch before you submit again"


def ended(command, text):
    """How it ended, for `land status COPY`: its author may have thrown the output away. KILLED stands there from the start."""
    if LISTED and command in ("finish", "submit"):
        with contextlib.suppress(OSError):
            write_json(Path(LISTED[0].name).with_name("ended"), {"command": f"land {command}", "at": time.time(), "text": text})


def at_work(folder):
    """The commands that run in a copy now, `land` first: it starts the others."""
    found = []
    for path in folder.glob("[0-9]*"):
        with contextlib.suppress(FileNotFoundError, ValueError), path.open() as file:
            if not path.name.isdigit():
                continue
            try:
                fcntl.flock(file, fcntl.LOCK_SH | fcntl.LOCK_NB)
            except BlockingIOError:
                found.append({**json.loads(file.read()), "step": read_json(path.with_suffix(".step"))})
    return sorted(found, key=lambda row: (not row["command"].startswith("land"), row["at"]))


def minutes(since):
    return f"{int(time.time() - since) // 60} min"


def told_work(name, rows):
    """On 26 December three landings that waited for the server for 21 to 46 minutes were taken for dead: nothing outside their own output named them."""
    lands = [row for row in rows if row["command"].startswith("land")]
    return f"{name}: " + "; ".join(f"{row['command']} for {minutes(row['at'])}" + (f", now {row['step']['now']} for {minutes(row['step']['at'])}" if row.get("step") else "") for row in lands or rows[:1])


def about_copy(name):
    folder = ROOT / "running" / name
    rows, last = at_work(folder), read_json(folder / "ended")
    if rows and rows[0]["command"].startswith("land"):
        return f"{told_work(name, rows)}. Its session {rows[0].get('session') or 'unknown'} is woken when it ends, if it runs as a background command of the harness"
    now = told_work(name, rows) if rows else f"{name}: nothing runs"
    return f"{now}. Its last {last['command']} ended {minutes(last['at'])} ago: {last['text']}" if last else f"{now}, and no landing of it is known"


def say(text):
    """From a signal's handler. Whoever read the output can be gone, and nothing that follows may fail on that: neither the ticket nor `git reset`."""
    try:
        os.write(1, f"{text}\n".encode())
    except OSError:
        nowhere = os.open(os.devnull, os.O_WRONLY)
        os.dup2(nowhere, 1)
        os.dup2(nowhere, 2)


def told_to_end(number, _):
    """Ends this command and says who wanted that. Not once a round has its change: that goes on without the author, and its answer moves the copy."""
    mark = Path(LISTED[0].name).with_suffix("") if LISTED else None
    if HANDED and (ANSWERED or HANDED[0].result_path.exists() or (read_json(HANDED[0].state_path) or {}).get("running")):
        stays = "The queue has its answer already, so this command ends by itself in a moment" if ANSWERED or HANDED[0].result_path.exists() else \
            "The queue is checking this change now and goes on without its author, so this command waits for the answer"
        if mark:
            mark.with_suffix(".stays").write_text(stays)
        say(f"NOT STOPPED. {stays}.")
        return
    for other in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(other, signal.SIG_IGN)  # What this command closes first must not be cut short.
    by = mark and mark.with_suffix(".by")
    who = by.read_text() if by and by.exists() else f"a {signal.Signals(number).name} from outside: neither the loop nor the queue sent it"
    say(f"STOPPED by {who}. " + ("Its ticket was taken out of the queue. A round that had just chosen it can still land it, so look at `land status` before you submit again"
                                 if HANDED else "Nothing was submitted") + ".")
    raise SystemExit(128 + number)


def end_child(process):
    if LISTED:
        Path(LISTED[0].name).with_name(f"{process.pid}.by").write_text("`land finish`, which ended or found something in another step")
    process.terminate()


def helper(command, cwd):
    """The exit code of a loop command that has something to finish when this one is stopped, such as a move to a new base or a place to close."""
    process = subprocess.Popen(command, cwd=cwd, stdin=subprocess.DEVNULL)
    try:
        return process.wait()
    except BaseException:
        end_child(process)
        with contextlib.suppress(subprocess.TimeoutExpired):  # It goes on closing by itself.
            process.wait(60)
        raise


def stop(_):
    """The loop's client knows both kinds of commands."""
    raise SystemExit(subprocess.run([sys.executable, "-c", git("show", f"{SOURCE}:tools/nsh-lab/loop/loop"), "stop"], stdin=subprocess.DEVNULL).returncode)


def submit(args, seen=None):
    """`seen` is the tree that `finish` checked: nothing else may go in after it."""
    args.began = time.time()
    closed = ROOT / "closed"
    if closed.exists() and closed.read_text().strip() != os.environ.get("OPENCODE_SESSION_ID"):
        raise Refused("Landings are paused. Your edits and loop commands still work.")
    if not args.check and not SUBJECT.fullmatch((args.message or "").split("\n")[0]):
        raise Refused("Give -m a conventional subject, for example: fix(nsh): keep the form header on one line")
    fetch()
    base, change = read_change(args)
    if seen and git("rev-parse", f"{change}^{{tree}}") != seen:
        raise Refused("The files changed after the last step. Nothing was submitted. Run the same command again, and edit the next change in another copy.")
    args.proof, merged = None, merged_main(args, base)
    looped = git("cat-file", "-e", f"{TIP}:tools/nsh-lab/loop/loop", check=False).returncode == 0
    unseen = looped and not merged and not args.check and unplayed(base, change)
    native = not args.check and not unseen and beyond_web(base, change)
    if native:
        say("No web pair is needed: the web build contains nothing of this change")
        args.message += "\n\nNot compared with React: only engine crates that the web build does not contain."
    elif not args.check and not unseen and looped:
        tree = git("rev-parse", f"{change}^{{tree}}")
        proof = read_json(ROOT / "pairs" / f"{tree}.json")
        if not proof and not args.delta and not merged:
            proof = earlier_pair(Path(git("rev-parse", "--show-toplevel", cwd=Path(args.copy or ".").resolve())), base, change, (args.same_drawing or "").strip())
        if not proof or "paired" not in proof and proof.get("tree") != tree or not proof.get("scenarios") or not {"react", "nsh"} <= set(proof.get("sides", [])):
            raise Refused("Run ~/.openchamber-nsh/loop pair SCENARIO in this copy after your last edit. No completed React + NSH comparison for this tree.")
        if proof.get("differs") and not (args.accept_diff or "").strip():
            raise Refused("The pair reported differences. Fix them or explain the expected difference with --accept-diff 'reason'.")
        if not proof.get("arguments") or not proof.get("tip"):
            raise Refused("Run pair again with the current loop client.")
        args.proof = {**proof, "accepted": args.accept_diff}
        if proof.get("later"):
            shown = ", ".join(proof["later"][:5]) + (f" and {len(proof['later']) - 5} more" if len(proof["later"]) > 5 else "")
            args.message += f"\n\nEdited after the pair without changing what is drawn: {shown}. Why: {args.same_drawing.strip()}"
        with (ROOT / "paired.tsv").open("a") as log:
            log.write(f"{time.time()}\t{tree}\t{json.dumps(proof)}\t{json.dumps(args.accept_diff)}\n")
    if not args.check and (named := named_proof(args, base, change)):
        args.message += f"\n\n{named}"
    landing = rebase(base, change, git("rev-parse", TIP))
    if not args.check:
        do_not_wait(rust(landing) != rust(TIP))
    if not args.check:
        compile_early(base, change, change if args.delta else git("rev-parse", "--show-toplevel", cwd=Path(args.copy or ".").resolve()), "submit")
    if (args.proof or native or unseen) and not merged:
        copy = Path(args.copy or ".").resolve()
        if not args.delta:
            keep(Path(git("rev-parse", "--show-toplevel", cwd=copy)), base, change, None)
        alone(git("rev-parse", "--show-toplevel", cwd=copy), git("rev-parse", f"{change}^{{tree}}"))
    if not args.check and git("diff", "--name-only", base, change, "--", "tools/nsh-lab/loop", ":!tools/nsh-lab/loop/scenarios", ":!*.md"):
        for_real(commit_tree(landing, git("rev-parse", TIP), "loop"))
    args.place = None if args.delta else git("rev-parse", "--show-toplevel", cwd=Path(args.copy or ".").resolve())
    ticket, ticket_at = Ticket.create(base, change, merged, args), time.time()
    try:
        gave_up, said = [], None
        doing("in the queue")
        # A round goes on without the author, so a reader who is gone must not end this.
        say(f"In the queue with {len(waiting()) - 1} other changes")
        mine = [one for one in waiting() if one.name == ticket.name]
        told = False
        if (first := goes_first()) and mine and not kept_by_the_cut(mine[0]) and not give_way(mine):
            say(f"It waits until {Path(first['copy']).name} lands, a wide change to the same files, {HELD_FOR // 60} minutes at most")
        threading.Thread(target=take_turns, args=(ticket, gave_up), daemon=True).start()
        while not ticket.result_path.exists():
            if gave_up:
                raise Refused(f"No round could start: {gave_up[0]}")
            running = (read_json(ticket.state_path) or {}).get("running")
            if not told and not running and mine and kept_by_the_cut(mine[0]):
                say("It waits: a version is tested by hand, and until that is over only fixes of what is found there land. Leave this command running")
                told = True
            if running != said and running is not None:
                say(f"Checking it in a batch of {running}" if running else "That batch did not land; this change goes into a later, smaller one")
                doing(f"checked by the queue in a batch of {running}" if running else "in the queue again")
            said = running
            time.sleep(0.5)
        result = read_json(ticket.result_path)
        ANSWERED.append(True)
    finally:
        ticket.remove()
    if not result["ok"]:
        raise Refused(result["text"])
    # `commit` is the top of the batch, which can be somebody else's. A round of an older land.py says only that.
    OUTCOME[:] = ["CHECKED, nothing was pushed" if args.check else f"LANDED {result['own'][:10]}" if result.get("own") else "LANDED"]
    say(result["text"])
    if result.get("build"):
        screenshot(result["build"], Path(tempfile.gettempdir()) / f"nsh-land-{result['build'][:10]}.png")
    if not args.check and not args.delta:
        copy = Path(args.copy or ".").resolve()
        marker = Path(git("rev-parse", "--absolute-git-dir", cwd=copy)) / LANDED
        marker.touch()
        os.utime(marker, (ticket_at, ticket_at))  # A pair of the next change may have run since.
        refresh(copy, change, result["commit"])


REPEATS = 2
STOPPED = "Stopped at: {}. Nothing was submitted. Fix what is named above and run the same command again. If it names the server and no finding, only run it again."
CHANGED = "The files changed during: {}. Nothing was submitted. Run the same command again, and edit the next change in another copy."
CHECKS = "types, lint, comments, file sizes"
LINT, RUST_ONCE = "comments, file sizes", "the new Rust, once for all steps"
APART = 94  # As in loop/worker.py: a place where `loop sh` ran.


def finish(args):
    """What stands between a finished edit and the queue, in one command, the cheapest reason for a refusal first. Every step
    is about the same files, and nothing is submitted that a step did not see. What passed once for these files is not run
    again, whoever ran it: with --no-submit the author takes the steps, and the one who lands the change goes on from there."""
    if not args.no_submit and not SUBJECT.fullmatch((args.message or "").split("\n")[0]):
        raise Refused("Give -m a conventional subject, for example: fix(nsh): keep the form header on one line")
    closed = ROOT / "closed"
    if not args.no_submit and closed.exists() and closed.read_text().strip() != os.environ.get("OPENCODE_SESSION_ID"):
        raise Refused("Landings are paused. Your edits and loop commands still work.")
    here = Path.cwd()
    copy = Path(git("rev-parse", "--show-toplevel", cwd=here))
    if args.pair and not (here / args.pair).is_file():
        raise Refused(f"There is no scenario {args.pair} here")
    options = [part for name in PAIR_OPTIONS if (value := getattr(args, name)) for part in (f"--{name}", value)]
    if options and not args.pair:
        raise Refused(f"{options[0]} belongs to a pair: name its scenario with --pair")
    fetch()
    client = git("show", f"{SOURCE}:tools/nsh-lab/loop/loop")
    # A copy whose base went from the server during a rest moves now, while there is no proof to lose.
    if helper([sys.executable, "-c", client, "_ready"], copy):
        raise Refused("The lines above say why nothing can be checked in this copy yet. Nothing was submitted.")
    # As each command of `loop` does, until this one ends. Otherwise the next step finds nobody at work and may move the copy to a newer base.
    working = (Path(git("rev-parse", "--absolute-git-dir", cwd=copy)) / f"nsh-loop-{copy.name}.lock").open("a")
    fcntl.flock(working, fcntl.LOCK_SH)
    base, change = read_change(args)
    tree, took = git("rev-parse", f"{change}^{{tree}}"), []
    changed = git("diff", "--name-only", "--no-renames", base, change).splitlines()
    if not changed:
        raise Refused("This copy has no edits")
    if native := beyond_web(base, change):
        print("No web pair is needed: the web build contains nothing of this change." + (" --pair is not played." if args.pair else ""), flush=True)
        args.pair, options = None, []
    if not args.no_submit and not args.pair and (not args.test or after_shell(copy)) and web_start(base, change):
        # Refuses now what `submit` would refuse after minutes.
        if args.test:
            raise Refused("This changes how the web app starts, and after `loop sh` in this copy no test counts for that: its place on the server may hold other files. Name a pair with --pair SCENARIO.")
        named_proof(args, base, change)
    if merged_main(args, base):
        raise Refused("This copy merges main. Its checks would count what main brings as yours: play its pair and use `land submit`.")
    rebase(base, change, git("rev-parse", TIP))  # Refuses what the queue could not merge.

    def step(name, command, stops, cwd=here):
        print(f"== {name}", flush=True)
        doing(name)
        started = time.time()
        running = subprocess.Popen(command, cwd=cwd, stdin=subprocess.DEVNULL, env={**os.environ, **({"NSH_LAND_FINISH": "1"} if name == "test" else {})})
        before = {number: signal.signal(number, told_to_end) for number in (signal.SIGTERM, signal.SIGHUP)}
        try:
            code = running.wait()
        finally:
            # A pair whose author is gone would keep its room on the server.
            if running.poll() is None:
                end_child(running)
            for number, handler in before.items():
                signal.signal(number, handler)
        took.append(f"{name} {time.time() - started:.0f}s")
        SPENT[name] = time.time() - started
        if code in stops:
            raise Refused(STOPPED.format(name))
        if snapshot(copy) != tree:
            raise Refused(CHANGED.format(name))
        return code

    def together(steps, compiled=False):
        """All at once: one after the other they took 8 minutes at the median, each mostly waiting. The first works in the copy's place
        on the server, the others get one of their own. What they print comes when each is done. After a refusal the pair is broken off,
        because it takes the longest, and the test and the checks still say all they find."""
        print(f"== at the same time: {', '.join(name for name, *_ in steps)}. Each prints when it is done", flush=True)
        started, running, reasons, tried = time.time(), {}, [], {}
        before = {number: signal.signal(number, told_to_end) for number in (signal.SIGTERM, signal.SIGHUP)}
        try:
            def start(name, command, judge, first=False):
                output = tempfile.TemporaryFile()
                own = {"NSH_LAND_FINISH": "1",
                       **({"NSH_LOOP_ASIDE": "compiled"} if compiled else {} if first else {"NSH_LOOP_ASIDE": "1"})}
                running[name] = subprocess.Popen(command, cwd=here, stdin=subprocess.DEVNULL, stdout=output, stderr=subprocess.STDOUT, start_new_session=True, env={**os.environ, **own}), output, judge
            whole = {name: (command, judge, not number) for number, (name, command, judge) in enumerate(steps)}
            for name, (command, judge, first) in whole.items():
                start(name, command, judge, first)
            shown = None
            while running:
                if shown != (shown := list(running)):
                    doing(" + ".join(shown))
                time.sleep(0.2)
                for name, (process, output, judge) in list(running.items()):
                    if name not in running or (code := process.poll()) is None:
                        continue
                    del running[name]
                    took.append(f"{name} {time.time() - started:.0f}s")
                    SPENT[name] = time.time() - started
                    output.seek(0)
                    print(f"== {name}, after {time.time() - started:.0f}s\n{output.read().decode(errors='replace').rstrip()}", flush=True)
                    if snapshot(copy) != tree:
                        raise Refused("\n".join([*reasons, CHANGED.format(name)]))
                    try:
                        judge(code)
                    except Beside as wish:
                        print(wish, flush=True)
                        start(name, [*whole[name][0], "--sides", "react,nsh,tip"], judge)
                    except Again as refusal:
                        if reasons or tried.get(name, 0) >= REPEATS:
                            reasons.append(str(refusal))
                            continue
                        tried[name] = tried.get(name, 0) + 1
                        print(f"{name} did not finish, which says nothing about your change. It runs again by itself ({tried[name]} of {REPEATS})", flush=True)
                        start(name, *whole[name])
                    except Refused as refusal:
                        reasons.append(str(refusal))
                        if broken := [other for other in (list(running) if name == LINT else ["pair"]) if other in running and running[other][0].poll() is None]:  # Else it is judged next.
                            print(f"Broken off: {', '.join(broken)}", flush=True)
                            end([running.pop(other)[0] for other in broken])
        finally:
            end([process for process, *_ in running.values()])
            for number, handler in before.items():
                signal.signal(number, handler)
        if reasons:
            raise Refused("\n".join(reasons))

    def end(processes):
        """A pair whose author is gone would keep its room on the server. It closes its place there first."""
        for process in processes:
            end_child(process)
        for process in processes:
            try:
                process.wait(60)
            except subprocess.TimeoutExpired:
                process.kill()

    def loop(*arguments):
        return [sys.executable, "-c", client, *arguments]
    if not args.pair and not native:
        # Before minutes go into the other steps. `submit` looks at it again.
        proof = read_json(ROOT / "pairs" / f"{tree}.json") or earlier_pair(copy, base, change, (args.same_drawing or "").strip())
        if proof.get("differs"):
            raise Refused("Your last pair reported differences. Fix them and name the scenario with --pair, or explain an expected one with `land submit --accept-diff 'reason'`.")
    held, ended = keep(copy, base, change, (here / args.pair, args) if args.pair else None)
    for name, (one, meets) in ended.items():
        print(f"== {name}: again, because this changed on the branch since the last time:\n{named(meets, base, one['base'])}", flush=True)
    passed = ROOT / "tested" / f"{tree}.json"
    known = set(read_json(passed) or [])

    def remember(names):
        if not after_shell(copy):
            passed.parent.mkdir(exist_ok=True)
            write_json(passed, sorted(known | names))
    if OWN_TESTS not in known and any(path.startswith("tools/nsh-lab/") and not path.endswith((".md", ".json")) and "/scenarios/" not in path for path in changed):
        # The queue does not run them. On the build server: nothing is tested on the Mac, and its `cp` fails some of them.
        if not (copy / "tools/nsh-lab/self-test").exists():
            raise Refused("This copy is older than the lab's own test run, which a change of the lab needs. Run `loop update` and then the same command again.")
        if step("tests of the lab", ["tools/nsh-lab/self-test"], range(1, 256), copy):
            raise Refused(STOPPED.format("tests of the lab"))
        known.add(OWN_TESTS)
        remember(set())
    tests = {test_name(file, here, copy) for file in args.test or []}
    if not tests and any(path.startswith("packages/") or path in ("bun.lock", "package.json") for path in changed):
        tests = {CHOSEN}
    steps = []
    if tests and tests <= known:
        print("== test: passed for these files already", flush=True)
    elif tests:
        if tests & known:
            # Should they fail now, the earlier pass counts no more.
            known -= tests
            write_json(passed, sorted(known))
        def tested(code):
            if code in (0, 1, 2, 5):
                failed(tree, "tests", code in (1, 2))
            if code in ({1, 2, 4} if args.test else {1, 2}):
                raise Refused(STOPPED.format("test"))
            if code == 5:
                # 26 December: one finished fix was sent back five times in four hours, mostly for this.
                print("A test comes and goes. It passed here too, so it does not stop this landing. The lab has noted it: tests/quarantine.json names those that did so for several authors.", flush=True)
                return remember(tests)
            if code == 4:
                raise Refused("NO TEST RAN: the lab has no record that says which tests this change reaches. Nothing was submitted. That is a fault of the lab, so tell its owner. "
                              "Until then name the tests of what you changed: land finish --test FILE...")
            if code:
                raise Again("The test did not finish three times in a row, which says nothing about your change. Nothing was submitted. Tell the owner of the lab.")
            else:
                remember(tests)
        steps.append(("test", loop("test", *args.test or []), tested))

    def checked(code):
        if code in (0, 10):
            failed(tree, "checks", code == 10)
        if code == 10:
            raise Refused(STOPPED.format(CHECKS))
        if code and args.no_submit:
            raise Again("The checks did not finish three times in a row, which says nothing about your change. Tell the owner of the lab.")
    if (ROOT / "gates" / tree).exists():
        print(f"== {CHECKS}: passed for these files already", flush=True)
    else:
        steps.append((CHECKS, loop("gate", tree), checked))
    receipt = ROOT / "pairs" / f"{tree}.json"
    if args.pair and played(read_json(receipt), here / args.pair, args):
        print("== pair: the same for these files already", flush=True)
    elif args.pair and "pair" in held:
        print(f"== pair: the same on {held['pair']['base'][:9]}, and nothing that landed since meets your edit", flush=True)
    elif args.pair:
        options_sides, first = args.sides or args.before, []
        def compared(code):
            proof = read_json(receipt)
            # The client answers 1 for every pair without a verdict and leaves the reason in `broke`.
            broke = read_json(ROOT / "broke" / receipt.name) if first and not proof and code == 1 else None
            if broke and broke.get("causes") and all(cause["side"] == "tip" for cause in broke["causes"]):
                # A step can fail on the branch alone, such as a click on what this change adds. The pair before it stands.
                print("The branch cannot play this scenario to its end, so the pair without it counts", flush=True)
                write_json(receipt, first[0])
                (ROOT / "broke" / receipt.name).unlink(missing_ok=True)
                WHY["pair"], proof = "own", {**first[0], "sides": ["react", "nsh", "tip"], "alone": True}
            if proof and proof.get("alone"):
                WHY["pair"] = "own"
            elif proof and proof.get("again") and not proof.get("differs"):
                WHY["pair"] = "chance"
            if proof and proof.get("differs") and not options_sides and not proof.get("alone"):
                if "tip" not in proof["sides"]:
                    first[:] = [proof]
                    raise Beside("The pair differs. It plays once more with the branch beside it, because a difference that the branch has too is not yours")
                mine = new_differences(proof)
                # `finishes.jsonl` keeps these apart: whether a pair differs by the change, by the branch or by chance.
                WHY["pair"] = "own" if mine else "branch" if landed_alike(proof)["differs"] else "chance"
                if not mine:
                    write_json(receipt, landed_alike(proof))
                    args.accept_diff = args.accept_diff or "the branch differs from React in the same way"
                    print("Every difference from React is on the branch too, so none is yours and the change goes on", flush=True)
                    return
                print("Only these are yours, the branch does not have them:\n" + "\n".join(f"  {line}" for line in mine), flush=True)
            if proof and proof.get("differs"):
                raise Refused("The pair reported differences. Nothing was submitted. Fix them and run the same command again. If one is expected, this pair counts: "
                              "`land submit -m '...' --accept-diff 'reason'`.")
            if code not in (0, 1, UNBUILT) and not proof:
                raise Again(f"The pair was broken off three times in a row (code {code}), which says nothing about your change. Nothing was submitted. Tell the owner of the lab.")
            if code or not proof:
                raise Refused(f"The pair did not come to its end (code {code}). Nothing was submitted. The lines above say why: a step that did not find its part, or the server.")
        steps.append(("pair", loop("pair", args.pair, *options), compared))
    compile_early(base, change, copy, "checks")

    def linted(code):
        if code == 10:
            raise Refused(STOPPED.format(LINT))
    # It takes no place in the line, and most stops named one of these, so what it finds breaks the other steps off.
    lint = LINT, loop("lint", tree), linted
    if steps and rust(change) != rust(base):
        # Compiled once, in the copy's own place. The steps then stand on that place, each in one of its own.
        made, apart = [{"test": "host", CHECKS: "types", "pair": "page"}[name] for name, *_ in steps], []

        def made_once(code):
            if code == APART:
                return apart.append(True)
            if code:
                raise Refused(STOPPED.format(RUST_ONCE) if code == 1 else "The new Rust did not get compiled, which says nothing about your change. Nothing was submitted. Run the same command again.")
        together([(RUST_ONCE, loop("_compile", *made), made_once), lint])
        if apart:
            print("This copy's place may hold files that `loop sh` made, so the steps run one after the other", flush=True)
            for name, command, judge in steps:
                now, again = command, 0
                while now:
                    try:
                        judge(step(name, now, ()))
                        now = None
                    except Beside:
                        now = [*command, "--sides", "react,nsh,tip"]
                    except Again:
                        if again >= REPEATS:
                            raise
                        now, again = command, again + 1
        else:
            together(steps, compiled=True)
    else:
        # The checks of a small change find the same as `lint` and take no longer than its pair.
        # Checks that passed for these files, or for this edit on an older base, found the same too.
        together(steps if steps and small(base, change) or (ROOT / "gates" / tree).exists() else [*steps, lint])
    print(f"Before the queue: {', '.join(took) or 'nothing left to do'}", flush=True)
    if args.no_submit:
        OUTCOME[:] = ["READY, not submitted"]
        print("Ready to land. Nothing was submitted. `land finish` without --no-submit on the same files goes on from here."
              + (" Give --same-drawing there again." if args.same_drawing else ""))
        return
    started = time.time()
    try:
        submit(args, tree)
    finally:
        SPENT["the queue"] = time.time() - started


def played(proof, scenario, args):
    """Whether this receipt is of the same scenario with the same options, came to its end and found no difference."""
    if args.before or "before" in (args.sides or "") or not proof or proof.get("differs") or not {"react", "nsh"} <= set(proof.get("sides", [])):
        return False
    options = [part for name in ("only", "theme") if (value := getattr(args, name)) for part in (f"--{name}", value)]
    there = Path(proof.get("pictures", "")) / "scenario"
    return (there / scenario.name).is_file() and proof.get("arguments") == [scenario.name, *options] and steps_of(there / scenario.name) == steps_of(scenario)


def steps_of(scenario):
    """The scenario and the files beside it that it imports, by name. Others land beside it all the time."""
    found, open_ = {}, [scenario.name]
    while open_:
        name = open_.pop()
        path = scenario.parent / name
        if name not in found:
            found[name] = path.read_bytes() if path.is_file() else None
            open_ += re.findall(r"""["']\./([^"'/]+\.mjs)["']""", (found[name] or b"").decode(errors="replace"))
    return found


def alone(copy, tree):
    """Everything that judges this change by itself, before it can cost others a round."""
    doing("its own checks before the queue")
    client = git("show", f"{SOURCE}:tools/nsh-lab/loop/loop")
    print("Checking your change by itself: types, lint, comments, file sizes")
    code = helper([sys.executable, "-c", client, "gate", tree], copy)
    if code in (0, 10):
        failed(tree, "checks", code == 10)
    if code == 10:
        raise Refused("Your change does not pass its own checks, so it did not enter the queue. Fix what is named above and submit again.")
    if code:
        print("These checks did not finish, which says nothing about your change. The round makes them.")


def for_real(change):
    """A real command with the changed loop in a copy the server has never seen. Unit tests replace the calls between the
    machines, so a client that crashed in every new copy once passed them, and everybody runs the client of the tip.
    What the server does before it hands over to a copy's own kit stays the landed code."""
    print("The loop itself changed, so one real command with it runs in a new copy")

    def works(commit, *own):
        # The server accepts such a name and sweeps it up after an hour, should this end too early to close it.
        name = f"test_{uuid.uuid4().hex}"
        with tempfile.TemporaryDirectory() as folder:
            copy = Path(folder) / name
            git("worktree", "add", "-q", "--detach", str(copy), commit)
            try:
                running = subprocess.Popen([sys.executable, "-B", str(copy / "tools/nsh-lab/loop/loop"), *own, "sh", "echo it-$((40 + 2))-works"], cwd=copy,
                                           stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
                worked = False
                try:
                    for line in running.stdout:
                        print(f"  {line}", end="", flush=True)
                        worked |= "it-42-works" in line
                    return not running.wait() and worked
                finally:
                    running.kill()
            finally:
                forget(name, ["close"])
                git("worktree", "remove", "--force", str(copy))
    before = {number: signal.signal(number, told_to_end) for number in (signal.SIGTERM, signal.SIGHUP)}
    try:
        # First with the server's side as it is now, which agents have until the next base, then with the changed one.
        for own in ([], ["--own-kit"]):
            if works(change, *own):
                continue
            print("That failed. The same with the landed loop tells whether the server is at fault")
            if works(git("rev-parse", TIP), *own):
                raise Refused(f"`loop {' '.join([*own, 'sh'])}` fails in a new copy with your change and works without it. The change did not enter the queue.")
            raise Refused("The server cannot run a loop command now, with your change or without it, so this says nothing about your change. Submit again later.")
    finally:
        for number, handler in before.items():
            signal.signal(number, handler)


def refresh(copy, change, commit):
    copy = Path(git("rev-parse", "--show-toplevel", cwd=copy))
    if snapshot(copy) != git("rev-parse", f"{change}^{{tree}}"):
        print(f"{copy} has newer edits, so it stays on its old base")
        return
    git("reset", "-q", "--hard", commit, cwd=copy)
    # Its place too: that keeps up to 12 GiB and an old tip alive. The next command opens a new one in a second.
    forget(copy.name, ["saved", "--delete", "--all"], ["close", "--landed"])


def bases():
    """The bases that the loop has ready, the newest first, how many tries to make one have failed since, and what one that is being made does.
    None if the worker does not say."""
    try:
        settings = config()
        loop = Path(settings["root"]).parent / "nsh-loop"
        asked = subprocess.run([*settings["ssh"], settings["host"], f"cd {shlex.quote(str(loop))} && exec timeout -k 5 15 python3 -B kit/worker.py copy tips"],
                               stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=30, check=True).stdout
        known = json.loads(asked)
        return known["sealed"], known.get("failed", 0), known.get("making", {})
    except (Refused, OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError):
        return None


def landed_base(sealed, tip):
    return next((one for one in sealed if git("merge-base", "--is-ancestor", one, tip, check=False).returncode == 0), None)


def prepared(tip):
    """The newest landed commit that the loop has ready, so that a new copy works at once. The branch itself if the worker does not say."""
    known = bases()
    return known and landed_base(known[0], tip) or tip


# A base with new Rust takes up to 20 minutes, and three landings can share one.
BASE_LATE, BASE_BEHIND = 20, 5


def about_base(tip):
    """What new copies start from, and an alarm when it falls behind the branch: then everybody works on old files."""
    known = bases()
    if not known:
        return ["Base:    the build server did not say which base is ready"]
    base, failed, making = landed_base(known[0], tip), *known[1:]
    doing = "" if making == {} else "NOTHING PREPARES A NEWER ONE; the sweep starts it within minutes, and if this line stays, tell the lab's owner" if not making \
        else f"Being prepared: {making['commit'][:10] or 'the next one'}, at {making['step']} for {making['seconds'] / 60:.0f} min"
    if not base:
        return [f"BASE BEHIND: no base of this branch is ready, so new copies cannot start. {doing}".rstrip()]
    missing = git("rev-list", "--first-parent", f"{base}..{tip}").splitlines()
    if not missing:
        return [f"Base:    {base[:10]}, the newest landing"]
    made = int(git("log", "-1", "--format=%ct", missing[-1]))
    path = ROOT / "rounds.jsonl"
    rounds = [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []
    # Its commit is made when the round starts, minutes before it lands.
    since = min((one["ended"] for one in rounds if one["outcome"] == "landed" and one["ended"] >= made), default=made)
    late = max(0, int(time.time() - since) // 60)
    lines = [f"Base:    {base[:10]}, {late} min and {len(missing)} landings behind the branch"]
    if making or doing and late >= 5:
        lines.append(f"  {doing}")
    if late > BASE_LATE or len(missing) > BASE_BEHIND or failed > 1:
        lines.append(f"BASE BEHIND: new copies start from {base[:10]}, which lacks {len(missing)} landings, the oldest from {late} min ago. "
                     + (f"{failed} tries to prepare a newer one failed in a row; see ~/oc-workers/nsh-loop/seal.log on the build server" if failed else "No try has failed"))
    return lines


def git_folder(copy):
    return Path((copy / ".git").read_text().split("gitdir:", 1)[1].strip())


def index_for(clone, index):
    """The index of the files that `clone` was cloned from, for `clone`. Git would read all 27,000 files again, 40 seconds, because each is
    another file now. A clone keeps the content, the size and the time, so only what tells the files apart is written anew."""
    content = bytearray(index.read_bytes()[:-20])
    kind, version, count = struct.unpack_from(">4sLL", content)
    if kind != b"DIRC" or version not in (2, 3):
        raise ValueError("another kind of index")
    at = 12
    for _ in range(count):
        flags = struct.unpack_from(">H", content, at + 60)[0]
        start = at + (64 if flags & 0x4000 else 62)
        end = content.index(0, start)
        now = os.lstat(os.fsencode(clone) + b"/" + content[start:end])
        if struct.unpack_from(">LL", content, at + 8) == divmod(now.st_mtime_ns, 10**9) and struct.unpack_from(">L", content, at + 36)[0] == now.st_size % 2**32:
            struct.pack_into(">LL", content, at, *divmod(now.st_ctime_ns, 10**9))
            struct.pack_into(">LL", content, at + 16, now.st_dev % 2**32, now.st_ino % 2**32)
        at += (end - at + 8) // 8 * 8
    return bytes(content) + hashlib.sha1(content).digest()


def clone_out(target, tip):
    """A copy whose files are clones of a checkout that nobody works in: a few seconds, and it takes room only for what somebody edits."""
    template, libc = ROOT / "template", ctypes.CDLL(None, use_errno=True)
    if (template / ".git").exists():
        git("checkout", "-q", "--detach", tip, cwd=template)
    else:
        git("worktree", "add", "-q", "--detach", str(template), tip)
    if git("status", "--porcelain", "--ignored", cwd=template):
        raise ValueError("somebody worked in the template")
    git("worktree", "add", "-q", "--detach", "--no-checkout", str(target), tip)
    for path in template.iterdir():
        if path.name != ".git" and libc.clonefile(os.fsencode(path), os.fsencode(target / path.name), 1):
            raise OSError(ctypes.get_errno(), "clonefile", str(path))
    (git_folder(target) / "index").write_bytes(index_for(target, git_folder(template) / "index"))


def unmake(*folders):
    for path in folders:
        # Twice also takes one that a killed `worktree add` left locked.
        git("worktree", "remove", "--force", "--force", str(path), check=False)
        shutil.rmtree(path, ignore_errors=True)
    git("worktree", "prune")


def check_out(target, tip):
    """Under the lock of the copies, and only where nothing is."""
    if sys.platform == "darwin":
        try:
            return clone_out(target, tip)
        except (Refused, OSError, ValueError, struct.error) as error:
            print(f"Cloning the files did not work ({error}), so Git writes them")
            unmake(target, ROOT / "template")
        except BaseException:
            unmake(target)
            raise
    git("worktree", "add", "-q", "--detach", str(target), tip)


def make_copy(args):
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", args.name):
        raise Refused("Name the copy with lowercase letters, digits and dashes")
    target = ROOT / "copies" / args.name
    if target.exists():
        raise Refused(f"{target} exists; pick another name or run `land drop {args.name}`")
    with (ROOT / "copies.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if target.exists():
            raise Refused(f"Somebody made {target} meanwhile; pick another name")
        tip = prepared(fetch())
        check_out(target, tip)
        (ROOT / "running" / args.name / "ended").unlink(missing_ok=True)  # Of a dropped copy with this name.
    print(target)


def forget(name, *commands):
    """Deletes what the loop keeps on the worker for a copy that landed or is gone.

    Each call waits for the lock of the copy, which a running command holds. The change has landed by now, so not for long."""
    settings = config()
    loop = Path(settings["root"]).parent / "nsh-loop"
    calls = "; ".join(f"timeout -k 5 30 python3 -B kit/worker.py {shlex.join([name, *command])} || failed=1" for command in commands)
    if subprocess.run([*settings["ssh"], settings["host"], f"cd {shlex.quote(str(loop))} 2>/dev/null && [ -f kit/worker.py ] || exit 0; failed=0; {calls}; exit $failed"],
                      stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL).returncode:
        print(f"The worker did not delete all loop folders of {name}, perhaps because a command still runs there. The sweep deletes its archives later."
              + (f" For its current folder run `loop close` in the copy." if (ROOT / "copies" / name).exists() else
                 f" For its current folder run `land copy {name}`, `loop close` there and `land drop {name}` again."))


def drop(args):
    target = ROOT / "copies" / args.name
    flags = ["--force"] if args.discard else []
    if not args.discard and git("rev-list", "HEAD", f"^{TIP}", cwd=target):
        raise Refused("The copy has commits that did not land; add --discard to lose them")
    git("worktree", "remove", *flags, str(target))
    forget(target.name, *([["close", "--landed"]] if args.keep_saved else [["saved", "--delete", "--all"], ["close"]]))


def telling(diff):
    """The added lines that say whose they are, without brackets and the like. In any file, because files move."""
    for line in diff:
        if line.startswith(b"+") and not line.startswith(b"+++ ") and 20 < len(text := line[1:].strip()) < 2000:
            yield hash(text)


def ever_added(since, tip):
    """Every such line that came to the branch in that time. What landed and was changed again later is not on the tip any more."""
    log = subprocess.Popen(["git", "log", "-p", "--format=", "--no-renames", "--no-color", "--no-ext-diff", "-U0", f"--since={int(since)}", tip, "--", "packages", "tools"], cwd=REPO, stdout=subprocess.PIPE)
    lines = set(telling(log.stdout))
    if log.wait():
        raise Refused("Git did not read the branch's history")
    return lines


def on_branch(base, change, history):
    """How many of the lines that this change adds ever came to the branch: (there, all)."""
    mine = list(telling(git("diff", "--no-renames", "--no-color", "--no-ext-diff", "-U0", base, change).encode(errors="replace").split(b"\n")))
    return sum(line in history for line in mine), len(mine)


def left(copy, tip, pairs, history, tidying):
    """What lies in a copy that nobody works in: its age, files, session and how far it came. None when nothing does."""
    folder = ROOT / "running" / copy.name
    if at_work(folder):
        return None
    why, last = tidying["why_it_stays"](copy, tip, STALE)
    if not why:
        return None
    if why == "Git cannot read it":
        return {"copy": copy.name, "last": last, "files": 0, "session": None, "state": "broken", "why": why}
    change = snapshot(copy)
    base = git("merge-base", "HEAD", tip, cwd=copy)
    files = [line for line in git("diff-tree", "-r", "--name-only", base, change).splitlines() if line]
    if not files:
        return None
    found = {"copy": copy.name, "last": last, "files": len(files), "session": None}
    there, everything = on_branch(base, change, history)
    share = f"{there} of its {everything} added lines came to the branch" if everything else "it only removes lines"
    if everything and there >= 0.8 * everything:
        return {**found, "state": "landed", "why": share}
    ending, pair = read_json(folder / "ended"), pairs.get(copy.name)
    if ending and ending["at"] > last - 60 and ending["text"].startswith("READY"):
        return {**found, "state": "finished", "why": f"`land finish --no-submit` said READY; {share}"}
    if pair and pair["tree"] == change:
        how = f"{pair['differs']} differences" if pair.get("differs") else "the same"
        return {**found, "state": "open" if pair.get("differs") else "compared", "why": f"its files were compared as they are, {how}; {share}"}
    refused = f"; its last landing: {ending['text'][:120]}" if ending and not ending["text"].startswith("READY") else ""
    return {**found, "state": "open", "why": f"{'compared before its last edits' if pair else 'never compared'}; {share}{refused}"}


def sessions(names):
    """The session that worked most in each copy, with its title, from OpenCode's own database. Reads only, and only the last days."""
    path = Path(os.environ.get("NSH_LAND_SESSIONS", Path.home() / ".local/share/opencode/opencode.db"))
    used, titles = {}, {}
    if not path.exists():
        return {}
    with contextlib.suppress(sqlite3.Error), contextlib.closing(sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=10)) as db:
        for session, data in db.execute("select p.session_id, substr(p.data, 1, 20000) from session_message m join session_part p on p.message_id = m.id "
                                        "where m.time_created > ? and m.type = 'assistant' and p.type = 'tool'", (int((time.time() - LOOKS_BACK) * 1000),)):
            for name in set(re.findall(r"copies/([a-z0-9-]+)", str(data))) & names:
                used.setdefault(name, {}).setdefault(session, 0)
                used[name][session] += 1
        for session in {max(counts, key=counts.get) for counts in used.values()}:
            titles[session] = (db.execute("select title from session_v2 where id = ?", (session,)).fetchone() or [""])[0]
    return {name: {"id": (most := max(counts, key=counts.get)), "title": titles.get(most, "")} for name, counts in used.items()}


STATES = {"finished": "FINISHED, never submitted: land it", "compared": "COMPARED as it is, never submitted: look whether it is finished", "open": "In work when it was left",
          "landed": "At least four fifths of it came to the branch by another way: drop it", "broken": "Not readable"}


def stale(args):
    """On the night of 27 December three finished fixes lay in copies whose sessions had ended, and somebody found them by luck. The first list named over 90 more
    that were compared with React and never submitted: their agents had reported to an owner who was gone."""
    tip, pairs, tidying = fetch(), {}, {"__name__": "tidy"}
    exec(git("show", f"{SOURCE}:tools/nsh-lab/land/tidy.py"), tidying)  # This file has no folder of its own: it runs from Git.
    for path in (ROOT / "pairs").glob("*.json"):
        with contextlib.suppress(FileNotFoundError, ValueError):
            if not path.name.endswith(".held.json") and (proof := read_json(path)) and (name := proof.get("copy")):
                if name not in pairs or pairs[name]["at"] < path.stat().st_mtime:
                    pairs[name] = {**proof, "tree": path.stem, "at": path.stat().st_mtime}
    found = []
    history = ever_added(time.time() - LOOKS_BACK, tip)
    for copy in sorted(path for path in (ROOT / "copies").iterdir() if (path / ".git").is_file()):
        try:
            found.append(left(copy, tip, pairs, history, tidying))
        except (Refused, OSError, ValueError, IndexError, subprocess.SubprocessError) as error:
            if copy.exists():
                found.append({"copy": copy.name, "last": time.time(), "files": 0, "session": None, "state": "broken", "why": " ".join(str(error).split())[:160]})
    found = [one for one in found if one]
    who = sessions({one["copy"] for one in found})
    for one in found:
        one["session"] = who.get(one["copy"])
    if args.json:
        return print(json.dumps(found))
    for state, text in STATES.items():
        if rows := sorted((one for one in found if one["state"] == state), key=lambda one: -one["last"]):
            print(f"{text} ({len(rows)})")
            for one in rows:
                who = one["session"] and f"session {one['session']['id']} \"{one['session']['title']}\""
                print(f"  {one['copy']}: idle for {(time.time() - one['last']) / 3600:.0f} h, {one['files']} files, {who or 'session unknown'}; {one['why']}")
    if not found:
        print("No copy that nobody works in holds work of its own")


def landed_since(at):
    path = ROOT / "rounds.jsonl"
    rounds = [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []
    return sum(len(one["changes"]) for one in rounds if one["outcome"] == "landed" and one["ended"] >= at)


def typical(new_rust):
    """How long the last changes took from the start of `land submit` to the branch, in words; None when too few are known."""
    path = ROOT / "rounds.jsonl"
    rounds = [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []
    took = [(one["ended"], one["ended"] - change["began"]) for one in rounds if one["outcome"] == "landed" for change in one["changes"]
            if change.get("began") and bool(change.get("new_rust")) == new_rust]
    # A busy hour differs from a quiet one, so only the last hours count when they have enough.
    last = [seconds for ended, seconds in took if ended > time.time() - 3 * 3600]
    last = sorted(last if len(last) >= 10 else [seconds for _, seconds in took[-20:]])
    if len(last) < 3:
        return None

    def minutes(part):
        return max(1, round(last[min(len(last) - 1, int(len(last) * part))] / 60))
    return f"half of the last {len(last)} such changes were on the branch within {minutes(0.5)} min, nine of ten within {minutes(0.9)} min"


def do_not_wait(new_rust):
    kind = "New Rust compiles first, beside the rounds" if new_rust else "From here to the branch"
    print(f"{kind}: {typical(new_rust) or 'usually minutes'}. You need not wait for it: leave this command running in the background and "
          "start your next task now, in another copy. It ends with the landed commit or with what to fix.")


def engines():
    """Whose Rust compiles now."""
    now, done = time.time(), read_json(WARM) or {}
    with (ROOT / "warm.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            runs = False  # A compile that was killed leaves its note behind.
        except BlockingIOError:
            runs = done.get("state") == "compiling"
    if runs:
        kind = "before it is submitted" if done.get("early") else "in the queue"
        print(f"Compile: {', '.join(done.get('whose', [])) or done['commit'][:10]}, {kind}, for {int(now - done['since']) // 60} min")


def status(args):
    if args.copy:
        return print(about_copy(Path(args.copy).name))
    tip = fetch()
    result = worker("status", output=subprocess.PIPE)
    if result.returncode:
        raise Refused("The build worker did not answer")
    shown, disk = map(json.loads, result.stdout.decode().splitlines())
    published = shown.get("commit")
    print(f"Branch:  {git('log', '-1', '--format=%h %s', tip)}")
    print(f"Preview: {config()['preview']} shows {published[:10] if published else 'a build made before this tool'}"
          + ("" if published == tip else "; behind the branch, run `land publish`"))
    print(*about_base(tip), sep="\n")
    print(f"Worker:  {disk['freeGiB']} GiB free" + (f"; most compiled in {', '.join(f'{name} {size} GiB' for name, size in disk['largest'])}" if disk.get("largest") else ""))
    free = shutil.disk_usage(ROOT).free / 2**30
    print(f"Mac:     {free:.0f} GiB free")
    stay = (read_json(ROOT / "tidy.json") or {}).get("stay", [])  # Empty while there is room.
    if stay := [one for one in stay if (ROOT / "copies" / one["copy"]).exists()]:
        print(f"  {len(stay)} copies were idle for over 6 hours and hold work that is not on the branch, {sum(one['size'] for one in stay) / 2**30:.0f} GiB. "
              "Nothing removes them. `land drop NAME --discard` does, with that work:")
        for one in stay:
            print(f"  {one['size'] / 2**30:.1f} GiB  {one['copy']}: {one['why']}, idle for {one['idle'] / 3600:.0f} h")
    tidy()
    line = waiting()
    ordinary = [ticket for ticket in line if not ticket.state.get("new_rust")]
    print(f"Rate:    {landed_since(time.time() - 3600)} changes landed in the last hour; {len(ordinary)} wait"
          + (f", the oldest for {int(time.time() - min(ticket.at for ticket in ordinary)) // 60} min" if ordinary else "")
          + (f"; {len(line) - len(ordinary)} more with new Rust" if len(line) > len(ordinary) else ""))
    for new_rust, kind in ((False, "Landing"), (True, "New Rust")):
        if text := typical(new_rust):
            print(f"{kind + ':':9} {text}, counted from `land submit`")
    if text := finish_times():
        print(f"Finish:   {text}")
    for folder in sorted((ROOT / "running").glob("*")):
        if rows := at_work(folder):
            print(f"At work: {told_work(folder.name, rows)}")
        if not (rows and rows[0]["command"].startswith("land")) and (last := read_json(folder / "ended")) and last["text"].startswith(("REFUSED", "STOPPED", "FAILED", "KILLED", "NO ANSWER")) and time.time() - last["at"] < 3600:
            print(f"Ended:   {folder.name}: {last['command']}, {minutes(last['at'])} ago: {last['text'][:200]}")
    waits, hour, day = owed(), replayed(time.time() - 3600), replayed(time.time() - 24 * 3600)
    print(f"Replays: {len(waits)} wait" + (f", the oldest for {int(time.time() - waits[0]['at']) // 60} min" if waits else "")
          + f"; in the last hour {sum(note['result'] in ('same', 'flaky') for note in hour)} of {sum(note['result'] not in ('undrawn', 'covered', 'dropped') for note in hour)} were the same")
    if line_of_alarm := alarm():
        print(line_of_alarm)
    ended = {note["commit"]: note["result"] for note in replayed(0)}  # The last word on each.
    if given_up := {note["commit"] for note in day if ended[note["commit"]] == "dropped"}:
        to_come = len(given_up & {job["commit"] for job in late()})
        print(f"NOT REPLAYED: {len(given_up)} changes, listed in the last 24 hours after an hour of waiting. {to_come} of them play when there is room. `land news` names each once")
    for finding in findings([note for note in day if note["result"] != "dropped"]):
        print(finding)
    for record in broken_tests()[-1:]:
        print(*blamed_tests(record), sep="\n", end="\n" if record["failures"] else "")
    unsteady = {}
    for note in replayed(time.time() - 7 * 24 * 3600):
        if note["result"] == "flaky":
            for key in note["keys"]:
                unsteady[f"{note['scenario']} {key}"] = unsteady.get(f"{note['scenario']} {key}", 0) + 1
    for key, count in sorted(unsteady.items(), key=lambda item: -item[1]):
        print(f"Flaky:   {count} times in 7 days  {key}")
    if (named := named_by_the_cut()) is not None:
        print(f"Cut:     only {', '.join(sorted(named)) or 'nothing'} may land until the file {ROOT / 'cut'} is gone")
    if note := goes_first():
        print(f"Held:    {Path(note['copy']).name} goes first, and changes to its {len(note['paths'])} files wait for it, for {int(note['at'] + HELD_FOR - time.time()) // 60} more min at most")
    engines()
    for ticket in line:
        doing = "checking" if ticket.state.get("running") else "waiting (not named in the cut)" if kept_by_the_cut(ticket) else f"waiting ({why_outside(ticket)})" if ticket.state.get("new_rust") or ticket.state.get("makes_base") else "waiting"
        print(f"Queue:   {doing} {int(time.time() - ticket.at) // 60} min  {ticket.message.splitlines()[0]}")


def publish_tip(_):
    with turn():
        tip = fetch()
        if worker("publish", tip).returncode:
            if verify(tip, git("rev-parse", f"{tip}^")) or worker("publish", tip).returncode:
                raise Refused(f"{tip[:10]} is not in the preview")
        start_smoke(tip)
        print(f"Preview: {config()['preview']}")


def stop_real():
    pid_file = ROOT / "real.pid"
    if not pid_file.exists():
        return
    pid = pid_file.read_text().strip()
    running = subprocess.run(["ps", "-o", "command=", "-p", pid], stdout=subprocess.PIPE).stdout.decode()
    if str(ROOT / "real-preview.mjs") in running:
        os.kill(int(pid), signal.SIGTERM)
    pid_file.unlink()


def real(args):
    stop_real()
    if args.stop:
        return
    settings = config()
    script = ROOT / "real-preview.mjs"
    script.write_bytes(git("show", f"{SOURCE}:tools/nsh-lab/land/real-preview.mjs").encode() + b"\n")
    port = settings["realPort"]
    with (ROOT / "real.log").open("wb") as log:
        process = subprocess.Popen(["node", str(script), str(port), settings["preview"], settings["realServer"]],
                                   cwd=ROOT, stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True)
    (ROOT / "real.pid").write_text(str(process.pid))
    for _ in range(50):
        time.sleep(0.1)
        if process.poll() is not None:
            raise Refused((ROOT / "real.log").read_text().strip())
        with socket.socket() as probe:
            if probe.connect_ex(("127.0.0.1", port)) == 0:
                print(f"http://127.0.0.1:{port}/")
                return
    raise Refused("The real-data preview did not start")


def main():
    sys.stdout.reconfigure(line_buffering=True)
    parser = argparse.ArgumentParser(prog="land", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    copy = commands.add_parser("copy", help="make a private checkout of the newest landed commit that the loop has ready")
    copy.add_argument("name")
    copy.set_defaults(run=make_copy)
    remove = commands.add_parser("drop", help="remove a private checkout")
    remove.add_argument("name")
    remove.add_argument("--discard", action="store_true", help="also lose edits that did not land")
    remove.add_argument("--keep-saved", action="store_true", help="leave what a shell made on the server to its own sweep, as the automatic cleanup does")
    remove.set_defaults(run=drop)
    for name, check, text in (("check", True, "gate, build and smoke a change; push nothing"),
                              ("submit", False, "check a change, commit and push it, show it in the preview")):
        command = commands.add_parser(name, help=text)
        source = command.add_mutually_exclusive_group()
        source.add_argument("--copy", help="a checkout from `land copy` (default: the current folder)")
        source.add_argument("--delta", help="the accepted delta of `./lab work`")
        command.add_argument("-m", "--message", help="commit message")
        command.add_argument("--accept-diff", help="why the difference from React is expected")
        command.add_argument("--same-drawing", help="why the edits after the last pair do not change what is drawn; goes into the commit message")
        command.add_argument("--pair", metavar="SCENARIO", help="the scenario of the last pair, which a change to the web start has to name. It is not played again")
        command.add_argument("--test", nargs="+", metavar="FILE", help="the same with test files that `land finish` ran for these files")
        command.set_defaults(run=submit, check=check)
    whole = commands.add_parser("finish", allow_abbrev=False, help="the last steps of a change in one command: test, checks, pair, submit. Run it in the background")
    goal = whole.add_mutually_exclusive_group(required=True)
    goal.add_argument("-m", "--message", help="commit message")
    goal.add_argument("--no-submit", action="store_true", help="stop before the submit, when somebody else lands the change")
    whole.add_argument("--same-drawing", help="as for submit")
    whole.add_argument("--test", nargs="+", metavar="FILE", help="the test files of this change. Without it those that `loop test` chooses")
    whole.add_argument("--pair", metavar="SCENARIO", help="the scenario of `loop pair`. Without it the last pair of this copy has to count")
    for name in PAIR_OPTIONS:
        whole.add_argument(f"--{name}", help="as for `loop pair`")
    whole.set_defaults(run=finish, check=False, copy=None, delta=None, accept_diff=None)
    commands.add_parser("kept", help="which proofs of this copy still count after `loop update`, which says it by itself").set_defaults(run=kept, copy=None, delta=None)
    together = commands.add_parser("together", help="internal: the edits of BASE to CHANGE on TIP, as a tree")
    for name in ("base", "change", "tip"):
        together.add_argument(name)
    together.add_argument("--marks", action="store_true")
    together.set_defaults(run=put_together)
    wide = commands.add_parser("hold", help="land this copy first and let other changes to its files wait for it. For a wide change that others keep overtaking, when the lead asks for it")
    wide.add_argument("name", nargs="?")
    wide.add_argument("--off", action="store_true", help="end it")
    wide.set_defaults(run=hold)
    commands.add_parser("review", help="what a reviewer reads: the edit of this copy, and after the fixes only what changed since. Twice at most").set_defaults(run=review, copy=None, delta=None)
    commands.add_parser("smoke", help="internal: opens the newest landed page in Chrome").set_defaults(run=smoke)
    commands.add_parser("publish", help="build the branch tip and show it").set_defaults(run=publish_tip)
    commands.add_parser("lead", help="internal: one round of the queue, started by a waiting submit").set_defaults(run=lead)
    commands.add_parser("rehearse", help="internal: prepare a base with the waiting changes that make bases another way, started by a round").set_defaults(run=rehearse)
    commands.add_parser("warm", help="internal: compile the changes with new Rust that wait, started by a round").set_defaults(run=warm)
    commands.add_parser("speculate", help="internal: compile the next ones on top of those, started by `warm`").set_defaults(run=speculate)
    commands.add_parser("replays", help="internal: play the pairs of landed changes again, started by a landing").set_defaults(run=replays)
    commands.add_parser("news", help="differences found after a landing that nobody has read yet; prints nothing if there are none").set_defaults(run=news)
    live = commands.add_parser("real", help="serve the published build on this machine's own OpenChamber data; chats there are real")
    live.add_argument("--stop", action="store_true")
    live.set_defaults(run=real)
    shown = commands.add_parser("status", help="the branch tip, what every copy is at, the preview and the worker's disk. With a copy only what runs there, or how its last landing ended")
    shown.add_argument("copy", nargs="?")
    shown.set_defaults(run=status)
    idle = commands.add_parser("stale", help="copies with work that is not on the branch, in which nothing ran or changed for two hours: finished, compared, in work or landed another way")
    idle.add_argument("--json", action="store_true")
    idle.set_defaults(run=stale)
    commands.add_parser("stop", help="end your own running `land` and `loop` commands of this copy, as `loop stop` does. Never use pkill or killall").set_defaults(run=stop)
    args = parser.parse_args()
    if args.command in ("finish", "submit", "check"):
        if signal.getsignal(signal.SIGHUP) == signal.SIG_IGN:
            raise Refused("This runs under nohup, so nobody would be told how it ends. Nothing was started. Run it as a background command of the harness itself "
                          "(background: true), without nohup and without & at its end: the harness wakes your session when it ends.")
        listed(args.command, getattr(args, "copy", None))
        ended(args.command, KILLED)
        return to_the_end(args)
    args.run(args)


def finish_times():
    """From the start of `land finish` to the branch, which is what an author waits. The queue alone looked fine on 26 December, while
    one landing took 45 minutes to reach it."""
    path = ROOT / "finishes.jsonl"
    rows = [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []
    last = [row for row in rows if row["landed"] and row["at"] > time.time() - 24 * 3600]
    if len(last) < 3:
        return None
    took = sorted(row["took"] for row in last)
    longest = [max(row["steps"], key=row["steps"].get) for row in last if row["steps"]]
    name = max(sorted(set(longest)), key=longest.count)
    its = sorted(row["steps"][name] for row in last if name in row["steps"])
    return (f"half of the {len(last)} landings of the last 24 h took {took[(len(took) - 1) // 2] / 60:.0f} min from the start of `land finish`, nine of ten {took[math.ceil(len(took) * 0.9) - 1] / 60:.0f} min. "
            f"The longest step is most often {name}: in {longest.count(name)} of them, {its[(len(its) - 1) // 2] / 60:.0f} min at the median")


WHY = {}  # Why `finish` did not land, and whose the differences of its pair were.


def work(copy, marker=None):
    """What `loop pair`, `loop update` and `land review` wrote down for this copy since it was made and last landed. `marker` also knows a landing without `finish`."""
    since = max((row["at"] for row in notes("finishes.jsonl") if row.get("copy") == copy and row["landed"]), default=0)
    since = max(since, *(path.stat().st_mtime for path in (ROOT / "copies" / copy / ".git", marker) if path and path.exists()), 0)
    return [row for row in notes("work.jsonl") if row["copy"] == copy and row["at"] > since]


def worked(mine):
    """Three plays of the same files and steps are a series too, also when nobody asked for one."""
    plays, same = [row for row in mine if row["what"] == "pair"], {}
    for row in plays:
        if not row.get("series"):
            same.setdefault((row["tree"], *row["arguments"]), []).append(row)
    return {"pairs": len(plays), "series": sum(row["what"] == "series" for row in mine) + sum(len(group) > 2 for group in same.values()),
            "pair seconds": [row["took"] for row in plays], "series seconds": [row["took"] for row in mine if row["what"] == "series"],
            "reviews": sum(row["what"] == "review" for row in mine), "rebases": sum(row["what"] == "rebase" for row in mine)}


def review(args):
    """What a reviewer has to read: the whole edit once, then only what changed since. There is no third round."""
    copy = Path(git("rev-parse", "--show-toplevel", cwd=Path.cwd()))
    fetch()
    base, change = read_change(args)
    tree, rows = git("rev-parse", f"{change}^{{tree}}"), [row for row in work(copy.name, Path(git("rev-parse", "--absolute-git-dir", cwd=copy)) / LANDED) if row["what"] == "review"]
    # What each round read, on today's base, so that nothing of the branch shows up as an edit.
    read = [git("merge-tree", "--write-tree", "--no-messages", f"--merge-base={row['base']}", base, row["change"], check=False).stdout.decode().split("\n")[0] for row in rows]
    number = read.index(tree) if tree in read else len(rows)
    if number == 2:
        raise Refused("This edit had its review and the look at the fixes. There is no third round. What you still disagree about the author decides and gives the reason in the landing note (`land finish -m`). Only a security finding that the author declines goes to the lead.")
    if number == len(rows):
        # Without a reference Git may delete it.
        git("update-ref", f"refs/land/review/{copy.name}/{number + 1}", change)
        with (ROOT / "work.jsonl").open("a") as log:
            log.write(json.dumps({"what": "review", "at": time.time(), "copy": copy.name, "base": base, "change": change}) + "\n")
    before = read[0] if number else base
    print(f"Review {number + 1} of 2: {'only what changed since the first' if number else 'the whole edit'}. Read it with\n  git diff {before} {change}\n")
    print(git("diff", "--stat", before, change))


def to_the_end(args):
    """The last line always says how it ended, whatever came before it."""
    began = time.time()
    try:
        ended_well(args)
    finally:
        if args.command == "finish":
            with contextlib.suppress(OSError, ValueError, KeyError), (ROOT / "finishes.jsonl").open("a") as log:
                log.write(json.dumps({"at": time.time(), "took": time.time() - began, "copy": (copy := Path(LISTED[0].name).parent.name if LISTED else None), "submitted": not args.no_submit, **worked(work(copy)), "landed": bool(OUTCOME) and OUTCOME[0].startswith("LANDED"),
                                      "steps": {name: round(seconds) for name, seconds in SPENT.items()}, **WHY}) + "\n")


def ended_well(args):
    # A round that has the change goes on without this command.
    unsure = lambda: "NO ANSWER, so a round that has this change can still land it: look at `land status` before you submit again" if HANDED and not ANSWERED else None
    try:
        args.run(args)
    except SystemExit:
        ended(args.command, OUTCOME[0] if OUTCOME else f"STOPPED. {unsure() or 'Nothing landed'}")  # `told_to_end` has said who did it.
        raise
    except (Refused, OSError, ValueError, KeyError) as error:
        text = str(error.whole() if isinstance(error, Overlap) else error)
        # What fails after the landing, such as a picture, must not read as a refusal.
        how = f"{OUTCOME[0]}, but then" if OUTCOME else unsure() or "REFUSED, nothing landed"
        WHY["why"] = " ".join(text.split())[:300]
        with contextlib.suppress(OSError):
            if args.command in ("submit", "finish") and how.startswith("REFUSED") and (owner := (ROOT / "owner").read_text().strip()):
                text += f"\nIf the reason is not your change, run nothing again: send that reason and the name of this copy to the owner of the line, {owner}, who passes it."
        ended(args.command, f"{how}: {' '.join(text.split())[:600]}")
        sys.exit(f"land: {text}\n{how}")
    except BaseException as error:
        ended(args.command, f"{OUTCOME[0]}, but then: {error!r}" if OUTCOME else f"FAILED: {error!r}. {unsure() or 'Nothing landed'}")
        raise
    text = OUTCOME[0] if OUTCOME else "DONE"
    ended(args.command, text)
    say(text)  # Whoever read the output can be gone.


if __name__ == "__main__":
    try:
        main()
    except (Refused, OSError, ValueError, KeyError) as error:
        sys.exit(f"land: {error.whole() if isinstance(error, Overlap) else error}")
