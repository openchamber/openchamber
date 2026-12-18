"""Check multi-path transfer and conflict handling in disposable stores."""

import argparse
import json
from pathlib import Path
import sys
import tempfile
from uuid import uuid4

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "integration"))
import transfer as handler
from transfer import store_for, transfer
from compose import LabError, atomic_write, digest, encoded, remove_tree


def blob(store, data):
    key = digest(data)
    atomic_write(store.root / "blobs" / key, data)
    return ["f", key]


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--sealed", action="store_true", help="use the installed sealed reference on BB")
args = parser.parse_args()
scratch = tempfile.TemporaryDirectory(prefix="transfer test ")
if not args.sealed:
    handler.LAB = Path(scratch.name).resolve()

owner = "work-" + uuid4().hex[:24]
foreign_owner = "work-" + uuid4().hex[:24]
workspace = "transfer-fixture-" + uuid4().hex
source, target = store_for(owner), store_for(workspace)
foreign = store_for(foreign_owner)
author = "fixture-author"
other = "independent-author"
removed = "README.md"
changed = "packages/nsh/src/chat/live-drafts.ts"
new = "transfer-fixture/nested/add.txt"
previous = "transfer-previous.txt"
try:
    if args.sealed:
        for store in (source, foreign, target):
            store.register_sealed_reference()
    else:
        base = handler.LAB / "fixture"
        (base / changed).parent.mkdir(parents=True)
        (base / changed).write_text("before\n")
        (base / removed).write_text("remove\n")
        for store in (source, foreign, target):
            store.initialize()
            store.register_base("fixture", base)
        handler.BASE = source.base()
    BASE = handler.BASE
    baseline = source.manifest(BASE)
    assert removed in baseline and changed in baseline and new not in baseline
    incoming = {removed: None, changed: blob(source, b"accepted fixture\n"),
                new: blob(source, b"new file\n")}
    saved = source.write_delta(owner, BASE, incoming)["delta"]
    atomic_write(source.root / "work.json", encoded({"delta": saved, "author_head": saved}))
    foreign_saved = foreign.write_delta(foreign_owner, BASE, {removed: None})["delta"]
    atomic_write(foreign.root / "work.json", encoded({"delta": foreign_saved, "author_head": foreign_saved}))
    kept = {previous: blob(target, b"keep the prior shared edit\n")}
    target.write_delta(author, BASE, kept)
    independent = target.write_delta(other, BASE, {changed: blob(target, b"independent edit\n")})["delta"]
    pointer = target.root / "last-good.json"
    atomic_write(pointer, b"fixture: sentinel\n")

    selector = transfer(owner, workspace, author, saved)
    combined = {**kept, **incoming}
    assert target.delta(author)[1] == combined and target.delta(other)[0] == independent
    assert transfer(owner, workspace, author, saved) == selector
    assert target.blob(incoming[new]) == b"new file\n"
    for key, candidate in [(owner, "0" * 64), (foreign_owner, saved)]:
        try:
            transfer(key, workspace, author, candidate)
        except LabError as error:
            assert "current accepted" in str(error)
        else:
            raise AssertionError("wrong private revision or owner was accepted")

    with source.lock():
        conflict = source.write_delta(owner, BASE, {changed: blob(source, b"overlap\n")})["delta"]
        atomic_write(source.root / "work.json", encoded({"delta": conflict, "author_head": conflict}))
    try:
        transfer(owner, workspace, author, conflict)
    except LabError as error:
        assert "overwrite existing shared changes" in str(error)
    else:
        raise AssertionError("overlapping transfer was accepted")
    assert target.delta(author)[1] == combined and target.delta(other)[0] == independent
    assert pointer.read_bytes() == b"fixture: sentinel\n"
    print(json.dumps({"changed": 1, "added": 1, "deleted": 1, "idempotent": True,
                      "prior_same_author_kept": True, "independent_author_kept": True,
                      "wrong_revision_rejected": True, "foreign_owner_rejected": True,
                      "overlap_rejected": True, "last_good_unchanged": True}))
finally:
    for store in (source, target, foreign):
        remove_tree(store.root)
    scratch.cleanup()
