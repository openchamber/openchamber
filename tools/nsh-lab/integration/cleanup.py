"""Remove an author's unshared, inactive previews and unused immutable inputs."""

from pathlib import Path
import time

from bridge import hex_id
from compose import LabError, live_socket_is_alive, name, process_identity, read_json, remove_tree


def running(record):
    identity = record.get("process")
    return identity and process_identity(record["pid"]) == identity


def run_is_active(run):
    selection = run / "selection.json"
    if selection.is_file() and running(read_json(selection)):
        return True
    for marker in (run / "leases").glob("*.json"):
        if running(read_json(marker)):
            return True
    live = run / "adapters/live"
    owner = live / "owner.json"
    if owner.is_file() and running(read_json(owner)):
        return True
    control = live / "live.json"
    if control.is_file():
        endpoint = read_json(control).get("socket")
        if endpoint and live_socket_is_alive(Path(endpoint)):
            return True
    for attempt in (run / "assessments").iterdir() if (run / "assessments").is_dir() else []:
        plan = attempt / "plan.json"
        if plan.is_file() and not (attempt / "result.json").is_file():
            expires = read_json(plan).get("expires_at", plan.stat().st_mtime + 21600)
            if expires > time.time():
                return True
    return False


def run_records(store):
    for run in sorted((store.root / "runs").iterdir()):
        record = run / "result.json"
        selection = run / "selection.json"
        if record.is_file():
            yield run, read_json(record)
        elif selection.is_file():
            yield run, read_json(selection)


def owned_blob_ids(store, candidates, revisions):
    result = set()
    for key in revisions:
        result.update(item[1] for item in read_json(store.root / "deltas" / key)["changes"].values()
                      if item and item[0] in ("f", "x"))
    for key in candidates:
        plan = store.root / "plans" / f"{key}.json"
        if plan.is_file():
            result.update(item[1] for item in read_json(plan)["delta"].values() if item and item[0] in ("f", "x"))
    return result


def clean(store, author, requested, *, private_baseline_owner=None, preserve_head=None):
    name(author)
    targets = {hex_id(value, 32) for value in requested}
    result = {"author": author, "removed_runs": [], "kept": {}, "removed_candidates": [], "removed_head": False}
    with store.lock():
        store.base()
        pointer = store.root / "last-good.json"
        last_good = read_json(pointer) if pointer.is_file() else {}
        deleted_candidates = set()
        removed_revisions = set()
        for run, receipt in list(run_records(store)):
            if targets and run.name not in targets:
                continue
            work_marker = run / "work-owner.json"
            own_baseline = (not receipt["authors"] and private_baseline_owner == author and store.root.name == author
                            and work_marker.is_file() and read_json(work_marker) == {"owner": author})
            if set(receipt["authors"]) != {author} and not own_baseline:
                if targets:
                    result["kept"][run.name] = "not an exclusively owned preview"
                continue
            if last_good.get("run") == str(run):
                result["kept"][run.name] = "shared last-good"
            elif run_is_active(run):
                result["kept"][run.name] = "active run"
            else:
                if receipt.get("candidate"):
                    deleted_candidates.add(receipt["candidate"])
                removed_revisions.update(receipt["authors"].values())
                for stage in (store.root / "candidates").glob(f".pending-{run.name}-[0-9]*"):
                    pid = stage.name.rsplit("-", 1)[-1]
                    if pid.isdigit() and not process_identity(int(pid)):
                        remove_tree(stage)
                remove_tree(run)
                result["removed_runs"].append(run.name)
        for value in targets - set(result["removed_runs"]) - result["kept"].keys():
            result["kept"][value] = "not found"
        remaining = [receipt for _, receipt in run_records(store)]
        protected = {r.get("candidate") for r in [*remaining, last_good]}
        protected_revisions = {key for r in [*remaining, last_good] for key in r.get("authors", {}).values()}
        active_owner = any(
            (run / "work-owner.json").is_file()
            and read_json(run / "work-owner.json") == {"owner": author}
            and run_is_active(run)
            for run, _ in run_records(store)
        )
        author_head = store.root / "authors" / author
        if author_head.is_file():
            head = author_head.read_text().strip()
            if head != preserve_head and not active_owner and head not in protected_revisions and (not targets or head in removed_revisions):
                author_head.unlink()
                result["removed_head"] = True
        protected_revisions.update(path.read_text().strip() for path in (store.root / "authors").iterdir()
                                   if not path.name.startswith("."))
        deleted_revisions = {file.name for file in (store.root / "deltas").iterdir()
                             if file.name not in protected_revisions and read_json(file)["author"] == author}
        deleted_candidates -= protected
        owned = owned_blob_ids(store, deleted_candidates, deleted_revisions)
        for key in deleted_candidates:
            for folder in ("candidates", "overlays"):
                remove_tree(store.root / folder / key)
                for stage in (store.root / folder).glob(f".stage-{key}-[0-9]*"):
                    pid = stage.name.rsplit("-", 1)[-1]
                    if pid.isdigit() and not process_identity(int(pid)):
                        remove_tree(stage)
                (store.root / folder / f".{key}.lock").unlink(missing_ok=True)
            (store.root / "plans" / f"{key}.json").unlink(missing_ok=True)
            for prefix in ("candidate-", "overlay-", ""):
                (store.root / "candidate-index" / f"{prefix}{key}.json").unlink(missing_ok=True)
            result["removed_candidates"].append(key)
        for key in deleted_revisions:
            (store.root / "deltas" / key).unlink()
        retained_candidates = {file.stem for file in (store.root / "plans").glob("*.json")}
        kept = owned_blob_ids(store, retained_candidates, {file.name for file in (store.root / "deltas").iterdir()})
        for key in owned - kept:
            (store.root / "blobs" / key).unlink(missing_ok=True)
        result["removed_candidates"].sort()
    return result
