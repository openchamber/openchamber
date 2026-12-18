"""The lab contains code. Native jobs write to a separate private directory."""
from pathlib import Path
from itertools import combinations
from contextlib import contextmanager
import os
import secrets
import sys
import uuid

root = Path(__file__).resolve().parent
sys.path.insert(0, str(root.parent / "integration"))
from machine import config_path, setting

def local_path(field):
    path = Path(setting("local", field))
    if not path.is_absolute() or not path.name or ".." in path.parts:
        raise ValueError(f"Expected an absolute local.{field} path")
    return path

proof = local_path("proof")
base = local_path("base")
state = local_path("nativeState").resolve()
if local_path("root").resolve() != root.parent:
    raise ValueError("local.root must point at this lab installation")
protected = (root.parent, base.resolve(), config_path().resolve(), proof.resolve())

def separate(a, b):
    if a.is_relative_to(b) or b.is_relative_to(a):
        raise ValueError("Overlapping native paths")

for a, b in combinations((*protected, state), 2):
    separate(a, b)

def private_run(folder):
    """Bind a standalone proof to a fresh directory in nativeState."""
    token = secrets.token_hex(32)
    with (folder / ".native-owner").open("x") as f:
        f.write(token)
    return dict(NSH_LAB_RUN=str(folder), NSH_NATIVE_OWNER=token)

@contextmanager
def test_store():
    """Use the same ownership checks as ordinary workspace previews."""
    from compose import remove_tree
    parent = root.parent / "integration/workspaces"
    if parent.resolve() != parent:
        raise ValueError("Redirected workspace parent")
    store = parent / uuid.uuid4().hex
    store.mkdir(mode=0o700, parents=True)
    try:
        yield store
    finally:
        remove_tree(store)

def compose_store(path):
    integration = root.parent / "integration"
    if not path.is_relative_to(integration):
        return None
    parts = path.relative_to(integration).parts
    if parts[:1] == ("state",):
        return integration / "state"
    if len(parts) >= 2 and parts[0] == "workspaces":
        return integration / "workspaces" / parts[1]
    if len(parts) >= 3 and parts[0] == "groups" and parts[2] == "store":
        return integration / "groups" / parts[1] / "store"
    if len(parts) >= 3 and parts[:2] == ("remote", "native"):
        return integration / "remote/native" / parts[2]
    return None

def evidence(source):
    if source != base.resolve():
        for item in protected[1:]:
            separate(source, item)
        if state.is_relative_to(source):
            raise ValueError("Candidate contains native state")
    if "NSH_LAB_RUN" not in os.environ:
        separate(source, root.parent)
        run = state / "receipts"
        if run.resolve() != run:
            raise ValueError("Redirected receipt directory")
        separate(run, source)
        run.mkdir(parents=True, exist_ok=True)
        return run
    run = Path(os.environ["NSH_LAB_RUN"])
    if not run.is_absolute() or run.resolve() != run or not run.is_dir():
        raise ValueError("Expected an existing, direct run directory")
    for item in protected[1:]:
        separate(run, item)
    separate(run, source)
    owner = os.getenv("NSH_NATIVE_OWNER")
    if owner:
        separate(source, root.parent)
        marker = run / ".native-owner"
        if (run.is_relative_to(state) and run != state and marker.is_file() and marker.stat().st_nlink == 1
                and not marker.is_symlink() and secrets.compare_digest(marker.read_text(), owner)):
            for name in ("coverage.json", "failure-id"):
                path = run / name
                if os.path.lexists(path) and (path.is_symlink() or not path.is_file() or path.stat().st_nlink != 1):
                    raise ValueError("Redirected private receipt")
            return run
        raise ValueError("Invalid private native owner")
    if (not os.getenv("NSH_LAB_SOURCE") or Path(os.environ["NSH_LAB_SOURCE"]) != source
            or source == base.resolve() or not os.getenv("NSH_LAB_CANDIDATE")
            or not os.getenv("NSH_LAB_VERIFIED_MANIFEST")):
        raise ValueError("Unbound native run")
    if os.name == "nt":
        raise ValueError("Windows Core requires a private native run")
    from receipts import claim
    claim("native", run, invalidate=False)
    if run.is_relative_to(root.parent) or source.is_relative_to(root.parent):
        store = compose_store(run)
        if not store or store != compose_store(source):
            raise ValueError("Expected a bound integration store")
        if store.parent != root.parent / "integration/remote/native":
            if not run.is_relative_to(store / "runs") or not (
                    source.is_relative_to(store / "candidates") or
                    source.parent == run.parent and source.name == "source" and run.name == "check"):
                raise ValueError("Unexpected integration directory")
    else:
        separate(run, root.parent)
        separate(source, root.parent)
    return run

if __name__ == "__main__":
    if sys.argv[1:] == ["check"]:
        evidence(Path(os.environ["NSH_LAB_SOURCE"]).resolve() if os.getenv("NSH_LAB_SOURCE") else base.resolve())
    else:
        print(state)
