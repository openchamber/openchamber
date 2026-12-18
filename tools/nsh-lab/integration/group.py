"""Compose individually verified work in a dedicated group store."""

import argparse
from argparse import Namespace
from contextlib import ExitStack, contextmanager
import fcntl
import hashlib
from fnmatch import fnmatchcase
from pathlib import Path
import sys
import time

from compose import LAB, LabError, Store, atomic_write, checker, encoded, name, preview, read_json


def group_directory(key):
    return LAB / "integration/groups" / name(key)


def write(path, value):
    atomic_write(path, encoded(value))


def read_optional(path, default):
    return read_json(path) if path.is_file() else default


def scenario_commands(policy, paths):
    """Select relevant scenarios and all prerequisites in policy order."""
    selected = set()
    prior = set()
    scenarios = policy["scenarios"]
    for scenario in scenarios:
        label = name(scenario["name"])
        if label in prior or not set(scenario.get("after", [])) <= prior:
            raise LabError("scenario dependencies must name earlier, distinct scenarios")
        prior.add(label)
        if any(fnmatchcase(path, pattern) for path in paths for pattern in scenario["paths"]):
            selected.add(label)
    for scenario in reversed(scenarios):
        if scenario["name"] in selected:
            selected.update(scenario.get("after", []))
    return [checker(f'{item["name"]}={item["command"]}') for item in scenarios if item["name"] in selected]


def evaluate(store, policy, selectors):
    args = Namespace(authors=selectors, baseline=not selectors, thin=True, check=[], timeout=policy["timeout"],
                     minimize=0, promote=False)
    plan, _ = preview(store, args)
    if plan["status"] == "conflict" or "candidate" not in plan:
        return plan
    checks = scenario_commands(policy, plan["changed_paths"])
    if not checks:
        return plan
    args.check = checks
    args.minimize = policy.get("minimize", 12)
    result, _ = preview(store, args)
    result["view_run"] = plan["run"]
    return result


@contextmanager
def membership(root):
    with (root / "members.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


@contextmanager
def member_snapshot(root):
    from front import store_path

    with membership(root), ExitStack() as locks:
        snapshot = {}
        for member in sorted((root / "members").iterdir()):
            if not member.is_file():
                continue
            record = read_json(member)
            source = Store(LAB / store_path(record["work"]))
            if source.root.is_dir():
                lock = locks.enter_context((source.root / ".work-lock").open("a"))
                fcntl.flock(lock, fcntl.LOCK_EX)
            head = read_optional(source.root / "work.json", {}).get("author_head")
            snapshot[member.name] = (record, source, head)
        yield snapshot


def snapshot_heads(snapshot):
    return {author: (record["work"], head) for author, (record, _, head) in snapshot.items()}


def confirmed(root):
    result = read_optional(root / "store/last-good.json", None)
    return result if result and result.get("group_confirmation") is True else None


def process(root):
    """Recover pending work from persisted member heads after a restart."""
    store = Store(root / "store")
    policy = read_json(root / "policy.json")
    with (root / "worker.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return
        with member_snapshot(root) as snapshot:
            observed = snapshot_heads(snapshot)
            heads = collect(root, store, snapshot)
        previous = read_optional(root / "progress.json", {})
        verified = {}
        for author, revision in heads.items():
            cached = previous.get("individual", {}).get(author)
            if cached and cached["authors"] == {author: revision} and cached["status"] != "setup-error":
                verified[author] = cached
            else:
                verified[author] = evaluate(store, policy, [f"{author}@{revision}"])
        ready = {author: revision for author, revision in previous.get("eligible_heads", {}).items() if author in heads}
        ready.update({author: heads[author] for author, result in verified.items() if result["status"] == "pass"})
        withdrawn = {author for author, revision in heads.items() if not store.delta(author, revision)[1]}
        for author in withdrawn:
            ready.pop(author, None)
        if (ready or withdrawn) and (ready != previous.get("combined_heads") or not previous.get("combined")):
            combined = evaluate(store, policy, [f"{author}@{revision}" for author, revision in ready.items()])
            if withdrawn and not ready and combined.get("candidate") == store.base()["digest"]:
                # Stable and experimental each need their own live lease, even on the sealed base.
                experimental = evaluate(store, policy, [])
                combined["view_run"] = experimental["run"]
        else:
            combined = previous.get("combined") if ready or withdrawn else None
        current = {"individual": verified, "eligible_heads": ready, "combined_heads": ready, "combined": combined}
        if combined and combined["status"] == "setup-error":
            current["combined_heads"] = {}
        with member_snapshot(root) as snapshot:
            if observed != snapshot_heads(snapshot):
                write(root / "stale.json", {"observed": observed, "current": snapshot_heads(snapshot)})
                return
            if combined and (combined["status"] == "pass"
                             or (withdrawn and not ready and combined["candidate"] == store.base()["digest"])):
                if not confirmed(root) or confirmed(root)["run"] != combined["run"]:
                    write(store.root / "last-good.json", {**combined, "status": "pass", "promoted": True,
                                                         "group_confirmation": True})
            write(root / "progress.json", current)
        return current


def collect(root, store, snapshot):
    heads = {}
    for author, (value, source, revision) in snapshot.items():
        if revision and revision != value.get("private_revision"):
            with source.lock(), store.lock():
                if source.base() != store.base():
                    raise LabError("group member uses a different sealed base")
                _, changes = source.delta(value["work"], revision)
                for item in changes.values():
                    if item and item[0] in ("f", "x"):
                        blob = store.root / "blobs" / item[1]
                        if not blob.exists():
                            atomic_write(blob, source.blob(item))
                copied = store.write_delta(author, store.base(), changes)
            value = {**value, "private_revision": revision, "revision": copied["delta"]}
            write(root / "members" / author, value)
        if value.get("revision"):
            heads[author] = value["revision"]
    return heads


def backend(action, key, args):
    root = group_directory(key)
    if action == "join":
        owner, = args
        if not owner.startswith("work-") or len(owner) != 29:
            raise LabError("invalid work owner")
        name(owner)
        author = "member-" + hashlib.sha256(owner.encode()).hexdigest()[:24]
        member = root / "members" / author
        with membership(root):
            if not member.exists():
                write(member, {"work": owner})
        return {"group": key, "author": author}
    if action == "status":
        return {"group": key, "confirmed": confirmed(root),
                "progress": read_optional(root / "progress.json", None),
                "live": read_optional(root / "live-views.json", {})}
    if action in ("view", "touch"):
        import subprocess
        from bridge import hex_id
        from group_views import VIEWS
        import re

        view, run_id, candidate, origin, *extra = args
        hex_id(run_id, 32)
        hex_id(candidate, 64)
        match = re.fullmatch(r"http://127\.0\.0\.1:([1-9][0-9]{0,4})", origin)
        if view not in VIEWS or not match or int(match[1]) > 65535:
            raise LabError("invalid private browser origin")
        run = root / "store" / "runs" / run_id
        result = read_json(run / "result.json")
        if result["candidate"] != candidate or result["run"] != str(run):
            raise LabError("view does not belong to this group run")
        policy = read_json(root / "policy.json")
        launcher = policy.get("view_launcher", LAB / "lab")
        command = [launcher, "live", "--from-run", run, action, "--version", "1",
                   "--candidate", candidate, "--origin", origin]
        if action == "touch":
            generation, = extra
            command.extend(["--generation", generation])
        elif extra:
            raise LabError("unexpected group view arguments")
        response = subprocess.run(command, capture_output=True, text=True, timeout=15, check=True)
        return read_json_value(response.stdout)
    raise LabError("unknown group action")


def read_json_value(value):
    import json
    return json.loads(value)


def main(argv):
    from front import bb_command, in_bb
    import subprocess
    from work import private_directory

    cli = argparse.ArgumentParser(prog="lab group")
    sub = cli.add_subparsers(dest="verb", required=True)
    for verb in ("create", "join", "status", "run"):
        command = sub.add_parser(verb)
        command.add_argument("group")
        if verb == "create":
            command.add_argument("policy", type=Path)
        if verb == "join":
            command.add_argument("--dir", type=Path)
        if verb == "run":
            command.add_argument("--once", action="store_true")
    gateway = sub.add_parser("gateway", help="serve the two private loopback entry addresses")
    gateway.add_argument("group")
    gateway.add_argument("--port", required=True, type=int)
    args = cli.parse_args(argv)
    key = name(args.group)
    root = group_directory(key)
    if args.verb == "gateway":
        from group_views import Views, entry_server

        if not 0 < args.port < 65536:
            raise LabError("invalid group gateway port")
        root.mkdir(mode=0o700, parents=True, exist_ok=True)
        from group_gateway import Follow
        import threading

        with Follow(root, key, args.port) as follow, entry_server(Views(root), args.port, follow.activity) as server:
            watcher = threading.Thread(target=follow.run, daemon=True)
            watcher.start()
            for view in ("stable", "experimental"):
                print(f"http://127.0.0.1:{args.port}/{view}", flush=True)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass
        return 0
    if args.verb in ("status", "join"):
        values = [private_directory(args.dir)[1]] if args.verb == "join" else []
        return subprocess.run(bb_command("group-" + args.verb, key, *values)).returncode
    if not in_bb():
        raise LabError("create and run the group worker on BB")
    if args.verb == "create":
        policy = read_json(args.policy)
        if type(policy["timeout"]) is not int or not 1 <= policy["timeout"] <= 3600:
            raise LabError("invalid group check timeout")
        scenario_commands(policy, [])
        root.mkdir(mode=0o700, parents=True, exist_ok=False)
        (root / "members").mkdir(mode=0o700)
        Store(root / "store").register_sealed_reference()
        write(root / "policy.json", policy)
        return 0
    if args.once:
        process(root)
        return 0
    from group_live import Live

    with (root / "runner.lock").open("a") as runner:
        try:
            fcntl.flock(runner, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise LabError("this group already has a foreground worker") from error
        with Live(root) as live:
            while True:
                process(root)
                live.refresh()
                time.sleep(2)
