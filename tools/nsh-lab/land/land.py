#!/usr/bin/env python3
"""Take finished NSH changes to the shared branch and the web preview, all that wait in one batch."""

import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
import contextlib
import fcntl
import hashlib
import io
import json
import lzma
import os
from pathlib import Path
import queue
import re
import shlex
import shutil
import signal
import socket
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
# Programs write these two, so two changes of them can be put together although Git sees a conflict.
INVENTORY = "tools/nsh-lab/sources.json"
LAYOUTS = "packages/nsh/tools/test-layouts/react.jsonl.xz"
# More changes in one batch make a failure likelier and the touched tests longer.
BATCH = 8
# A check takes a round of its own, so changes that can land go before it unless it has waited this long.
CHECK_YIELDS = 30 * 60
# Pairs of one batch that play at a time. Each waits for memory by itself.
REPLAYS = 3
# After a fault of the machine. A full disk needs minutes, and four quick tries would refuse the change.
PAUSE = int(os.environ.get("NSH_LAND_PAUSE", 120))
UNBUILT = 13  # `replay` in the loop: the page of the whole batch does not build.
# What a page has to be compiled for, which takes minutes. `rust_files` in `build` decides it exactly.
COMPILED = re.compile(r"packages/nsh/(?:(?:ext|patches)/|nsh\.json$|nsh-rust\.lock$|scripts/nsh(?:$|-patches\.sh$))(?!.*\.(?:md|d\.ts)$)")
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


def worker(*args, output=None):
    settings = config()
    root = shlex.quote(settings["root"])
    script = git("rev-parse", f"{SOURCE}:{WORKER}")
    body = git("cat-file", "blob", script)
    # The limit keeps a hung build from holding the turn; a cold build with a changed engine patch fits in it.
    start = (f'set -e; export NSH_LAND_ROOT="$HOME"/{root}; mkdir -p "$NSH_LAND_ROOT/bin"; f="$NSH_LAND_ROOT/bin/{script}"; '
             f'cat > "$f.$$"; mv "$f.$$" "$f"; exec timeout -k 30 45m bash "$f" {shlex.join(args)}')
    return subprocess.run([*settings["ssh"], settings["host"], start], input=body.encode() + b"\n",
                          stdout=output, stderr=None if output in (None, subprocess.PIPE, subprocess.DEVNULL) else subprocess.STDOUT)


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


def merged_layouts(base, change, tip):
    """The archive of React's layouts with the lines of both sides, or None if both changed the same one. Git sees one binary file."""
    def read(commit):
        found = {}
        for line in lzma.decompress(content(commit, LAYOUTS)).decode().split("\n")[:-1]:
            sample = json.loads(line)
            found[sample["unit"], sample["scheme"]] = line + "\n"
        return found

    before, mine, theirs = read(base), read(change), read(tip)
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


def inventory(tree):
    """What `deploy.py inventory` writes for the lab in this tree."""
    lab, found = str(Path(INVENTORY).parent) + "/", {}
    packed = subprocess.run(["git", "archive", tree, lab], cwd=REPO, stdout=subprocess.PIPE, check=True).stdout
    with tarfile.open(fileobj=io.BytesIO(packed)) as tar:
        for entry in tar:
            if entry.isfile() and entry.name != INVENTORY:
                found[entry.name[len(lab):]] = {"sha256": hashlib.sha256(tar.extractfile(entry).read()).hexdigest(), "executable": bool(entry.mode & 0o100)}
    return (json.dumps({"schema": 1, "files": found}, indent=2, sort_keys=True) + "\n").encode()


def settle(tree, conflicts, base, change, tip):
    """The tree without its conflicts in files that a program writes, or None if others remain."""
    # Some conflicts, such as a folder that was split in two, name no file. Only the messages have them all.
    told = git("merge-tree", "--write-tree", "--name-only", "--messages", f"--merge-base={base}", tip, change, check=False).stdout.decode()
    if {line for line in told.splitlines() if line.startswith("CONFLICT")} != {f"CONFLICT (content): Merge conflict in {path}" for path in conflicts} \
            or not conflicts or set(conflicts) - {INVENTORY, LAYOUTS}:
        return None
    try:
        if LAYOUTS in conflicts:
            layouts = merged_layouts(base, change, tip)
            if layouts is None:
                return None
            tree = tree_with(tree, {LAYOUTS: ["f", layouts]})
        # Last, because it depends on everything else in the lab.
        return tree_with(tree, {INVENTORY: ["f", inventory(tree)]}) if INVENTORY in conflicts else tree
    except (subprocess.CalledProcessError, lzma.LZMAError, ValueError, KeyError):
        return None  # One side deleted it or wrote something else there.


def rebase(base, change, tip):
    result = git("merge-tree", "--write-tree", "--name-only", "--no-messages", f"--merge-base={base}", tip, change, check=False)
    lines = result.stdout.decode().splitlines()
    if result.returncode == 1:
        if settled := settle(lines[0], lines[1:], base, change, tip):
            return settled
        raise Refused("These files changed on the branch in the same places:\n  " + "\n  ".join(lines[1:]) +
                      "\nMake a fresh copy (`land copy NAME`), redo the edit there and land that copy.")
    if result.returncode:
        raise Refused(result.stderr.decode(errors="replace").strip())
    return lines[0]


def send(commit, gate):
    settings = config()
    git("push", "-q", "--force", f"{settings['host']}:{settings['root']}/repo", f"{commit}:refs/land/candidate", f"{gate}:refs/land/gate",
        env={"GIT_SSH_COMMAND": shlex.join(settings["ssh"])})


def verify(commit, parent, output=None):
    """The worker's exit code; its report goes to `output` or to the terminal."""
    gate = gate_base(commit, parent)
    send(commit, gate)
    return worker("verify", commit, parent, gate, output=output).returncode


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
                   "source": SOURCE, "at": time.time(), "proof": args.proof}, ticket.hold)
        ticket.hold.flush()
        part.replace(ticket.path)
        return ticket

    def load(self):
        """False when the author is gone or the ticket is answered."""
        try:
            with self.path.open() as file:
                try:
                    fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError:
                    self.__dict__.update({"merged": None, "proof": None, **json.load(file)})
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
            ticket.answer(False, str(error))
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
        return any(re.search(rf"(?<![\w./-]){re.escape(name)}(?![\w-])", report)
                   for path in paths for name in {path, re.sub(r"^packages/[^/]+/", "", path)})

    return [ticket for ticket, _, paths in batch if named(paths)]


def split(batch, report):
    """After a failed batch: whose files the report names is checked alone, behind the others; otherwise halves."""
    named = suspects(batch, report)
    if named and len(named) < len(batch):
        set_aside(named)
    else:
        halve(batch)


def replay(batch, tip, output, quiet):
    """Compares the whole batch with the pair of each change in it: (code, the changes whose pair failed). `quiet` returns
    when the server has finished building."""
    tree = git("rev-parse", f"{batch[-1][1]}^{{tree}}")
    tickets = [ticket for ticket, _, _ in batch if ticket.proof and (ticket.proof["tree"] != tree or ticket.proof["tip"] != tip)]
    if not tickets:
        return 0, []
    client = git("show", f"{SOURCE}:tools/nsh-lab/loop/loop")
    # Each place makes the page once, for all pairs that it plays. Pages that need a compiler are made in one place only.
    compiled = any(COMPILED.match(path) for path in git("diff", "--name-only", tip, tree).splitlines())
    names = [f"replay_{uuid.uuid4().hex}" for _ in tickets[:1 if compiled else REPLAYS]]
    places = queue.LifoQueue()
    for name in names:
        places.put(name)

    broken = threading.Event()

    def play(ticket):
        place = places.get()
        try:
            if broken.is_set():
                return UNBUILT, b"Not played, because the page of this batch does not build.\n"
            code, said = play_in(place, ticket)
            if code == UNBUILT:
                broken.set()
            return code, said
        finally:
            places.put(place)

    def play_in(place, ticket):
        with tempfile.TemporaryFile() as said:
            code = subprocess.run([sys.executable, "-c", client, "_replay", tree, place], cwd=REPO,
                                  input=json.dumps(ticket.proof).encode(), stdout=said, stderr=subprocess.STDOUT).returncode
            said.seek(0)
            return code, said.read()

    codes = {}

    def note(title, ticket, code, said):
        codes[ticket.name] = code
        output.write(f"\n{title}: {ticket.message.splitlines()[0]}\n".encode() + said)
        output.flush()
        if not code:
            with (ROOT / "paired.tsv").open("a") as log:
                log.write(f"{time.time()}\t{tree}\treplayed {ticket.proof['tree']}\n")

    try:
        with ThreadPoolExecutor(len(names)) as pool:
            for ticket, (code, said) in zip(tickets, pool.map(play, tickets)):
                note("The pair of", ticket, code, said)
        # A busy server can make a row late, or React's own page can fail to start. Both sides are compared again from the
        # start, one pair at a time. A change that does this often still fails, and the log shows both.
        again = [ticket for ticket in tickets if codes[ticket.name] == 1]
        if again:
            quiet()
        for ticket in again:
            note("Once more, alone, the pair of", ticket, *play(ticket))
    finally:
        for name in names:
            subprocess.run([sys.executable, "-c", client, "_replay", "close", name], cwd=REPO, stdin=subprocess.DEVNULL, stdout=output, stderr=subprocess.STDOUT)
    if UNBUILT in codes.values():
        return UNBUILT, []
    failed = [ticket for ticket in tickets if codes[ticket.name] not in (0, 75, 255)]
    # A difference counts even if the machine failed for another pair.
    return 1 if failed else next(filter(None, codes.values()), 0), failed


def build(head, tip, said):
    """`verify`, when the server may be out of reach: that is no fault of the changes, and the round goes on."""
    try:
        return verify(head, tip, said)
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
            ticket.answer(True, f"Landed {commit}\nIf the preview is behind, run `land publish`.", commit=tip)
    batch = compose([ticket for ticket in tickets if not ticket.result_path.exists()], tip)
    if not batch:
        return
    started, members, head = time.time(), [ticket for ticket, _, _ in batch], batch[-1][1]
    for ticket, commit, _ in batch:
        ticket.save(running=len(batch), commit=None if ticket.check else commit)
    log = QUEUE / "rounds" / f"{head}.log"
    log.parent.mkdir(exist_ok=True)
    with log.open("wb") as output:
        # Together, because each takes minutes. The server builds and tests in a checkout of its own.
        with ThreadPoolExecutor(1) as pool, tempfile.TemporaryFile() as said:
            verified = pool.submit(build, head, tip, said)
            code, differing = replay(batch, tip, output, verified.result)
            paired = time.time()
            passed = verified.result()
            code = code or passed
            said.seek(0)
            gate = said.read()
            output.write(gate)
            gate = gate.decode(errors="replace")
    report = log.read_text(errors="replace")
    outcome = "failed"
    if code in (75, 255):
        # The machine failed, not the change: the same tickets go again, and only give up when it keeps failing.
        outcome = "worker"
        for ticket in members:
            tries = ticket.state.get("tries", 0) + 1
            ticket.save(tries=tries)
            if tries == 4:
                ticket.answer(False, report + "The build worker failed four times, not your change. Nothing was pushed; run the same command again later.")
        if len(batch) > 1 and min(ticket.state["tries"] for ticket in members) > 1:
            # One change that breaks the worker every time must not take the others with it.
            halve(batch)
    elif code and len(batch) > 1:
        if 0 < len(differing) < len(batch):
            # Those that passed go on together. Several at once can come from one of them, so the others stay together too, in halves.
            set_aside(differing, cap=(len(differing) + 1) // 2)
            if passed not in (0, 75, 255):
                # The build failed too. If it names files, their changes would only stop the next round.
                named = suspects([entry for entry in batch if entry[0] not in differing], gate)
                set_aside(named)
        else:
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
            preview = f"Preview: {config()['preview']}" if shown else f"{head[:10]} is not in the preview. Run `land publish`."
            for ticket, commit, _ in batch:
                ticket.answer(True, f"{report}Landed {commit}\n{preview}", commit=head, build=head)
        elif now == tip:
            for ticket in members:
                ticket.answer(False, "GitHub refused the push: " + pushed.stderr.decode(errors="replace").strip())
        else:
            outcome = "moved"
    for ticket in members:
        if not ticket.path.exists():
            ticket.remove()  # Its author left during the round.
        elif not ticket.result_path.exists():
            ticket.save(running=0, commit=None)
    with (ROOT / "rounds.jsonl").open("a") as history:
        history.write(json.dumps({"started": started, "paired": paired, "ended": time.time(), "outcome": outcome, "commit": head,
                                  "changes": [{"at": ticket.at, "message": ticket.message.split("\n")[0],
                                               "answered": ticket.result_path.exists()} for ticket in members]}) + "\n")
    for old in sorted(log.parent.glob("*.log"), key=lambda path: path.stat().st_mtime)[:-50]:
        old.unlink()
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


def submit(args):
    closed = ROOT / "closed"
    if closed.exists() and closed.read_text().strip() != os.environ.get("OPENCODE_SESSION_ID"):
        raise Refused("Landings are paused. Your edits and loop commands still work.")
    if not args.check and not SUBJECT.fullmatch((args.message or "").split("\n")[0]):
        raise Refused("Give -m a conventional subject, for example: fix(nsh): keep the form header on one line")
    fetch()
    base, change = read_change(args)
    args.proof = None
    if not args.check and git("cat-file", "-e", f"{TIP}:tools/nsh-lab/loop/loop", check=False).returncode == 0:
        tree = git("rev-parse", f"{change}^{{tree}}")
        proof = read_json(ROOT / "pairs" / f"{tree}.json")
        if not proof or proof.get("tree") != tree or not proof.get("scenarios") or not {"react", "nsh"} <= set(proof.get("sides", [])):
            raise Refused("Run ~/.openchamber-nsh/loop pair SCENARIO in this copy after your last edit. No completed React + NSH comparison for this tree.")
        if proof.get("differs") and not (args.accept_diff or "").strip():
            raise Refused("The pair reported differences. Fix them or explain the expected difference with --accept-diff 'reason'.")
        if not proof.get("arguments") or not proof.get("tip"):
            raise Refused("Run pair again with the current loop client.")
        args.proof = {**proof, "accepted": args.accept_diff}
        with (ROOT / "paired.tsv").open("a") as log:
            log.write(f"{time.time()}\t{tree}\t{json.dumps(proof)}\t{json.dumps(args.accept_diff)}\n")
    merged = merged_main(args, base)
    rebase(base, change, git("rev-parse", TIP))
    if args.proof and not merged:
        copy = Path(args.copy or ".").resolve()
        alone(git("rev-parse", "--show-toplevel", cwd=copy), git("rev-parse", f"{change}^{{tree}}"))
    ticket = Ticket.create(base, change, merged, args)
    try:
        gave_up, said = [], None
        print(f"In the queue with {len(waiting()) - 1} other changes")
        threading.Thread(target=take_turns, args=(ticket, gave_up), daemon=True).start()
        while not ticket.result_path.exists():
            if gave_up:
                raise Refused(f"No round could start: {gave_up[0]}")
            running = (read_json(ticket.state_path) or {}).get("running")
            if running != said and running is not None:
                print(f"Checking it in a batch of {running}" if running else "That batch did not land; this change goes into a later, smaller one")
            said = running
            time.sleep(0.5)
        result = read_json(ticket.result_path)
    finally:
        ticket.remove()
    if not result["ok"]:
        raise Refused(result["text"])
    print(result["text"])
    if result.get("build"):
        screenshot(result["build"], Path(tempfile.gettempdir()) / f"nsh-land-{result['build'][:10]}.png")
    if not args.check and not args.delta:
        refresh(Path(args.copy or ".").resolve(), change, result["commit"])


def alone(copy, tree):
    """Everything that judges this change by itself, before it can cost others a round."""
    client = git("show", f"{SOURCE}:tools/nsh-lab/loop/loop")
    print("Checking your change by itself: types, lint, comments, file sizes")
    code = subprocess.run([sys.executable, "-c", client, "gate", tree], cwd=copy, stdin=subprocess.DEVNULL).returncode
    if code == 10:
        raise Refused("Your change does not pass its own checks, so it did not enter the queue. Fix what is named above and run `pair` again.")
    if code:
        print("These checks did not finish, which says nothing about your change. The round makes them.")


def refresh(copy, change, commit):
    copy = Path(git("rev-parse", "--show-toplevel", cwd=copy))
    if snapshot(copy) != git("rev-parse", f"{change}^{{tree}}"):
        print(f"{copy} has newer edits, so it stays on its old base")
        return
    git("reset", "-q", "--hard", commit, cwd=copy)
    forget(copy.name, ["saved", "--delete", "--all"])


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


def forget(name, *commands):
    """Deletes what the loop keeps on the worker for a copy that landed or is gone.

    Each call waits for the lock of the copy, which a running command holds. The change has landed by now, so not for long."""
    settings = config()
    loop = Path(settings["root"]).parent / "nsh-loop"
    calls = "; ".join(f"timeout -k 5 30 python3 -B kit/worker.py {shlex.join([name, *command])} || failed=1" for command in commands)
    if subprocess.run([*settings["ssh"], settings["host"], f"cd {shlex.quote(str(loop))} 2>/dev/null && [ -f kit/worker.py ] || exit 0; failed=0; {calls}; exit $failed"],
                      stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL).returncode:
        print(f"The worker did not delete all loop folders of {name}, perhaps because a command still runs there. The sweep deletes its archives later."
              + (f" For its current folder run `land copy {name}`, `loop close` there and `land drop {name}` again." if ["close"] in commands else ""))


def drop(args):
    target = ROOT / "copies" / args.name
    flags = ["--force"] if args.discard else []
    if not args.discard and git("rev-list", "HEAD", f"^{TIP}", cwd=target):
        raise Refused("The copy has commits that did not land; add --discard to lose them")
    git("worktree", "remove", *flags, str(target))
    forget(target.name, ["saved", "--delete", "--all"], ["close"])


def status(_):
    tip = fetch()
    result = worker("status", output=subprocess.PIPE)
    if result.returncode:
        raise Refused("The build worker did not answer")
    shown, disk = map(json.loads, result.stdout.decode().splitlines())
    published = shown.get("commit")
    print(f"Branch:  {git('log', '-1', '--format=%h %s', tip)}")
    print(f"Preview: {config()['preview']} shows {published[:10] if published else 'a build made before this tool'}"
          + ("" if published == tip else "; behind the branch, run `land publish`"))
    print(f"Worker:  {disk['freeGiB']} GiB free")
    for ticket in waiting():
        doing = "checking" if ticket.state.get("running") else "waiting"
        print(f"Queue:   {doing} {int(time.time() - ticket.at) // 60} min  {ticket.message.splitlines()[0]}")


def publish_tip(_):
    with turn():
        tip = fetch()
        if worker("publish", tip).returncode:
            if verify(tip, git("rev-parse", f"{tip}^")) or worker("publish", tip).returncode:
                raise Refused(f"{tip[:10]} is not in the preview")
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
        command.add_argument("--accept-diff", help="why the difference from React is expected")
        command.set_defaults(run=submit, check=check)
    commands.add_parser("publish", help="build the branch tip and show it").set_defaults(run=publish_tip)
    commands.add_parser("lead", help="internal: one round of the queue, started by a waiting submit").set_defaults(run=lead)
    live = commands.add_parser("real", help="serve the published build on this machine's own OpenChamber data; chats there are real")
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
