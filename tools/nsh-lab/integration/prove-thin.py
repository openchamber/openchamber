#!/usr/bin/env python3
"""Measure physical storage with 20 distinct sparse preview leases on BB."""

import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile

from cleanup import clean
from compose import LAB, Store, atomic_write, encoded, layer_snapshot, process_identity, remove_tree


FILE = "packages/nsh/src/ui/work-status-context-section.tsx"


def allocated(root):
    seen = set()
    total = 0
    for directory, dirs, files in os.walk(root):
        for path in [Path(directory), *(Path(directory) / name for name in dirs + files)]:
            info = path.lstat()
            inode = (info.st_dev, info.st_ino)
            if inode not in seen:
                total += info.st_blocks * 512
                seen.add(inode)
    return total


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("receipt", type=Path)
    args = parser.parse_args()
    scratch = Path(tempfile.mkdtemp(prefix=".thin-peak-", dir=args.receipt.parent.resolve()))
    report = {}
    try:
        store = Store(scratch / "store")
        base = store.register_sealed_reference()
        canonical = store.base_source(base)
        data = (canonical / FILE).read_bytes()
        lab = [LAB / "lab", "--store", store.root]
        draft = scratch / "edit" / FILE
        draft.parent.mkdir(parents=True)
        leases = {}
        ids = []
        for index in range(20):
            author = f"thin-{index:02d}"
            draft.write_bytes(data + f"\n// Private disk proof {index}\n".encode())
            with store.lock():
                store.edit(author, scratch / "edit", [FILE])
            preview = json.loads(subprocess.check_output([*lab, "preview", "--thin", author]))
            key = preview["candidate"]
            ids.append(key)
            manifest, delta = store.candidate_plan(base, key)
            sparse = layer_snapshot(store, base, key, manifest, delta, sparse=True)
            assert (sparse / FILE).is_file() and not Path(preview["source"]).exists()
            lease = Path(preview["run"]) / "leases/disk.json"
            lease.parent.mkdir()
            atomic_write(lease, encoded({"pid": os.getpid(), "process": process_identity(os.getpid())}))
            leases[author] = lease
        assert len(set(ids)) == 20 and all(path.exists() for path in leases.values())
        assert len(list((store.root / "overlays").glob("[0-9a-f]*"))) == 20
        report["peak"] = {"active_leases": len(leases), "independent_candidates": len(set(ids)),
                          "bytes": allocated(store.root), "one_sealed_base_bytes": allocated(canonical),
                          "additional_full_source_copies": 0, "overlay_bytes": allocated(store.root / "overlays")}
        for author, lease in leases.items():
            assert clean(store, author, [])["kept"], "cleanup must preserve an open lease"
            lease.unlink()
            assert clean(store, author, [])["removed_runs"], "cleanup must remove the released own preview"
        assert not list((store.root / "runs").iterdir()) and not list((store.root / "overlays").iterdir())
        report["after"] = {"bytes": allocated(store.root), "orphan_preview_folders": 0}
    finally:
        args.receipt.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")
        remove_tree(scratch)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
