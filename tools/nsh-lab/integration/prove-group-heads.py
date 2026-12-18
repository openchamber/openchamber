"""Check the group's promotion boundary against real sealed fixture deltas."""

import json
from pathlib import Path
import tempfile
from unittest.mock import patch

import group
from compose import Store, remove_tree


def main(root):
    base = root / "base"
    base.mkdir()
    for label in ("a", "b", "c"):
        (base / label).write_text("original\n")
    g = root / "group"
    (g / "members").mkdir(parents=True)
    dest = Store(g / "store")
    dest.initialize()
    dest.register_base("fixture", base)
    check = root / "check"
    check.write_text("""#!/usr/bin/env python3
import json, os
from pathlib import Path
tree = Path(os.environ["NSH_LAB_SOURCE"])
paths = json.loads(Path(os.environ["NSH_LAB_CHANGED_PATHS"]).read_text())
if (tree / "a").read_text() == "conflict\\n" and (tree / "b").read_text() == "regression\\n":
    Path("failure-id").write_text("interaction")
    raise SystemExit(1)
coverage = [path for path in paths if path != "c"]
Path("coverage.json").write_text(json.dumps({"schema": 1, "candidate": os.environ["NSH_LAB_CANDIDATE"],
    "scope": "synthetic", "paths": coverage}))
""")
    check.chmod(0o700)
    group.write(g / "policy.json", {"timeout": 10, "scenarios": [
        {"name": "proof", "paths": ["*"], "command": str(check)},
    ]})
    stores = {}
    for i, author in enumerate(("alice", "bob", "gamma")):
        owner = "work-" + str(i) * 24
        store = Store(root / "integration/workspaces" / owner)
        store.initialize()
        store.register_base("fixture", base)
        stores[author] = (owner, store)
        group.write(g / "members" / author, {"work": owner})

    def offer(author, path, text):
        owner, store = stores[author]
        edit = root / owner
        edit.mkdir(exist_ok=True)
        (edit / path).write_text(text + "\n")
        revision = store.edit(owner, edit, [path])["delta"]
        group.write(store.root / "work.json", {"author_head": revision, "delta": revision})

    with patch.object(group, "LAB", root):
        offer("alice", "a", "ordinary")
        offer("bob", "b", "regression")
        group.process(g)
        first = group.confirmed(g)
        raw_confirmed = (dest.root / "last-good.json").read_bytes()
        offer("alice", "a", "conflict")
        offer("gamma", "c", "uncovered")
        step = group.process(g)
        assert step["combined"]["status"] == "fail" and step["individual"]["alice"]["status"] == "pass"
        assert step["individual"]["gamma"]["status"] == "unchecked"
        assert (dest.root / "last-good.json").read_bytes() == raw_confirmed
        offer("alice", "a", "superseded")
        evaluate = group.evaluate

        def edit_during_check(store, policy, selectors):
            result = evaluate(store, policy, selectors)
            if len(selectors) == 2:
                offer("bob", "b", "original")
            return result

        with patch.object(group, "evaluate", side_effect=edit_during_check):
            assert group.process(g) is None
        assert (dest.root / "last-good.json").read_bytes() == raw_confirmed
        assert (g / "stale.json").is_file()
        step = group.process(g)
        last = group.confirmed(g)
        assert last["run"] != first["run"] and last["changed_paths"] == ["a"] and "bob" not in last["authors"]
        offer("alice", "a", "original")
        group.process(g)
        baseline = group.confirmed(g)
        assert baseline["candidate"] == dest.base()["digest"] and not baseline["authors"]
        count = len(list((dest.root / "runs").iterdir()))
        baseline_view = group.read_optional(g/"progress.json", {})["combined"]["view_run"]
        assert baseline_view != baseline["run"]
        for _ in range(5):
            assert group.process(g)["combined"]["view_run"] == baseline_view
            assert group.confirmed(g) == baseline
        assert len(list((dest.root / "runs").iterdir())) == count
    print(json.dumps({"individual_pass_did_not_promote": True, "stale_combination_did_not_promote": True,
                      "cancelled_file_removed": last["changed_paths"], "all_cancelled_returns_to_base": True}))


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        try:
            main(root)
        finally:
            remove_tree(root)
