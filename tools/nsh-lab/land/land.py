#!/usr/bin/env python3
"""Take a finished NSH change to the shared branch and the web preview, one change at a time."""

import argparse
import base64
import contextlib
import fcntl
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time

ROOT = Path(os.environ.get("NSH_LAND_HOME", Path.home() / ".openchamber-nsh/land"))
REPO = ROOT / "repo"
BRANCH = "port/nsh"
TIP = f"refs/remotes/origin/{BRANCH}"
SOURCE = os.environ.get("NSH_LAND_SOURCE", TIP)
WORKER = "tools/nsh-lab/land/worker.sh"
SUBJECT = re.compile(r"(feat|fix|perf|refactor|docs|test|build|ci|chore|style|revert)(\([a-z0-9,/ -]+\))?!?: \S.*")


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


def worker(*args, capture=False):
    settings = config()
    root = shlex.quote(settings["root"])
    script = git("rev-parse", f"{SOURCE}:{WORKER}")
    body = git("cat-file", "blob", script)
    # The limit keeps a hung build from holding the turn; a cold build with a changed engine patch fits in it.
    start = (f'set -e; export NSH_LAND_ROOT="$HOME"/{root}; mkdir -p "$NSH_LAND_ROOT/bin"; f="$NSH_LAND_ROOT/bin/{script}"; '
             f'cat > "$f.$$"; mv "$f.$$" "$f"; exec timeout -k 30 45m bash "$f" {shlex.join(args)}')
    return subprocess.run([*settings["ssh"], settings["host"], start], input=body.encode() + b"\n",
                          stdout=subprocess.PIPE if capture else None)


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
        git("fetch", "-q", "origin", f"+refs/heads/{BRANCH}:{TIP}")
    return git("rev-parse", TIP)


def commit_tree(tree, parent, message):
    return git("commit-tree", tree, "-p", parent, data=message.encode())


def snapshot(copy):
    """The copy's files as a tree, without touching its index."""
    with tempfile.TemporaryDirectory() as folder:
        index = {"GIT_INDEX_FILE": str(Path(folder) / "index")}
        shutil.copyfile(git("rev-parse", "--path-format=absolute", "--git-path", "index", cwd=copy), index["GIT_INDEX_FILE"])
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
        result = worker("delta", args.delta, capture=True)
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


def rebase(base, change, tip):
    result = git("merge-tree", "--write-tree", "--name-only", "--no-messages", f"--merge-base={base}", tip, change, check=False)
    lines = result.stdout.decode().splitlines()
    if result.returncode == 1:
        raise Refused("These files changed on the branch in the same places:\n  " + "\n  ".join(lines[1:]) +
                      "\nMake a fresh copy (`land copy NAME`), redo the edit there and land that copy.")
    if result.returncode:
        raise Refused(result.stderr.decode(errors="replace").strip())
    return lines[0]


def send(commit):
    settings = config()
    git("push", "-q", "--force", f"{settings['host']}:{settings['root']}/repo", f"{commit}:refs/land/candidate",
        env={"GIT_SSH_COMMAND": shlex.join(settings["ssh"])})


def verify(commit, parent):
    send(commit)
    if worker("verify", commit, parent).returncode:
        raise Refused("The change did not pass. Nothing was pushed or published.")


def publish(commit):
    if worker("publish", commit).returncode:
        raise Refused(f"{commit[:10]} is not in the preview. Run `land publish`.")
    print(f"Preview: {config()['preview']}")


def screenshot(commit, target):
    settings = config()
    path = f"{settings['root']}/logs/{commit}/app.png"
    result = subprocess.run([*settings["ssh"], settings["host"], f"cat {shlex.quote(path)}"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    if result.returncode == 0:
        target.write_bytes(result.stdout)
        print(f"Screenshot: {target}")


def submit(args):
    if not args.check and not SUBJECT.fullmatch((args.message or "").split("\n")[0]):
        raise Refused("Give -m a conventional subject, for example: fix(nsh): keep the form header on one line")
    fetch()
    base, change = read_change(args)
    with turn():
        for _ in range(3):
            tip = fetch()
            tree = rebase(base, change, tip)
            if tree == git("rev-parse", f"{tip}^{{tree}}"):
                raise Refused("The branch already has this change")
            paths = git("diff", "--name-only", tip, tree).splitlines()
            if any(path.startswith("changelog/") for path in paths):
                raise Refused("changelog/ is written only on the maintainer's request")
            print(f"On {tip[:10]}: {len(paths)} files\n  " + "\n  ".join(paths[:40]))
            commit = commit_tree(tree, tip, args.message or "check")
            verify(commit, tip)
            shot = Path(tempfile.gettempdir()) / f"nsh-land-{commit[:10]}.png"
            screenshot(commit, shot)
            if args.check:
                print("Checked. Nothing was pushed or published.")
                return
            # Never forced: GitHub refuses it when someone pushed meanwhile, and the change is rebuilt on their commit.
            pushed = git("push", "-q", "origin", f"{commit}:refs/heads/{BRANCH}", check=False)
            if pushed.returncode == 0:
                break
            if fetch() == tip:
                raise Refused("GitHub refused the push: " + pushed.stderr.decode(errors="replace").strip())
            print("The branch moved meanwhile; checking again on the new tip")
        else:
            raise Refused("The branch moved three times in a row; run it again")
        fetch()
        print(f"Landed {commit}")
        publish(commit)
    if not args.delta:
        refresh(Path(args.copy or ".").resolve(), change, commit)


def refresh(copy, change, commit):
    copy = Path(git("rev-parse", "--show-toplevel", cwd=copy))
    if snapshot(copy) != git("rev-parse", f"{change}^{{tree}}"):
        print(f"{copy} has newer edits, so it stays on its old base")
        return
    git("reset", "-q", "--hard", commit, cwd=copy)


def make_copy(args):
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", args.name):
        raise Refused("Name the copy with lowercase letters, digits and dashes")
    target = ROOT / "copies" / args.name
    if target.exists():
        raise Refused(f"{target} exists; pick another name or run `land drop {args.name}`")
    with (ROOT / "copies.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        tip = fetch()
        git("worktree", "add", "-q", "--detach", str(target), tip)
    print(target)


def drop(args):
    target = ROOT / "copies" / args.name
    flags = ["--force"] if args.discard else []
    if not args.discard and git("rev-list", "HEAD", f"^{TIP}", cwd=target):
        raise Refused("The copy has commits that did not land; add --discard to lose them")
    git("worktree", "remove", *flags, str(target))


def status(_):
    tip = fetch()
    result = worker("status", capture=True)
    if result.returncode:
        raise Refused("The build worker did not answer")
    shown, disk = map(json.loads, result.stdout.decode().splitlines())
    published = shown.get("commit")
    print(f"Branch:  {git('log', '-1', '--format=%h %s', tip)}")
    print(f"Preview: {config()['preview']} shows {published[:10] if published else 'a build made before this tool'}"
          + ("" if published == tip else "; behind the branch, run `land publish`"))
    print(f"Worker:  {disk['freeGiB']} GiB free")


def publish_tip(_):
    with turn():
        tip = fetch()
        verify(tip, git("rev-parse", f"{tip}^"))
        publish(tip)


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
    copy = commands.add_parser("copy", help="make a private checkout of the branch tip")
    copy.add_argument("name")
    copy.set_defaults(run=make_copy)
    remove = commands.add_parser("drop", help="remove a private checkout")
    remove.add_argument("name")
    remove.add_argument("--discard", action="store_true", help="also lose edits that did not land")
    remove.set_defaults(run=drop)
    for name, check, text in (("check", True, "gate, build and smoke a change; push nothing"),
                              ("submit", False, "check a change, commit and push it, show it in the preview")):
        command = commands.add_parser(name, help=text)
        source = command.add_mutually_exclusive_group()
        source.add_argument("--copy", help="a checkout from `land copy` (default: the current folder)")
        source.add_argument("--delta", help="the accepted delta of `./lab work`")
        command.add_argument("-m", "--message", help="commit message")
        command.set_defaults(run=submit, check=check)
    commands.add_parser("publish", help="build the branch tip and show it").set_defaults(run=publish_tip)
    live = commands.add_parser("real", help="serve the published build on this machine's own OpenChamber data, read-only")
    live.add_argument("--stop", action="store_true")
    live.set_defaults(run=real)
    commands.add_parser("status", help="the branch tip, the preview and the worker's disk").set_defaults(run=status)
    args = parser.parse_args()
    args.run(args)


if __name__ == "__main__":
    try:
        main()
    except (Refused, OSError, ValueError, KeyError) as error:
        sys.exit(f"land: {error}")
