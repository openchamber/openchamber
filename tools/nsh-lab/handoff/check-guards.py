"""Exercise runner admission, private receipt paths and sealed delivery without a host."""

import hashlib
import io
import os
from pathlib import Path
import runpy
import sys
import tempfile
from unittest.mock import Mock, patch

import handoff


def denied(action):
    try:
        action()
    except (ValueError, OSError, handoff.LabError):
        return
    raise AssertionError("unsafe input accepted")


runner = runpy.run_path(str(Path(__file__).with_name("work-load-50-bb.py")))
work = runner["workload"]
read = runner["scoped_reference"]

with tempfile.TemporaryDirectory() as scratch:
    root = Path(scratch).resolve()
    group = root / "nsh-work50-bb-test.scope"
    group.mkdir()
    values = {"memory.high": "2147483648", "memory.max": "3221225472", "pids.max": "384",
              "memory.swap.max": "0", "cpu.max": "1200000 100000"}
    for key, value in values.items():
        (group / key).write_text(value)
    reference = Mock(return_value="decoded")
    with patch.dict(read.__globals__, reference=reference):
        denied(lambda: read(root))
        for key, value in values.items():
            path = group / key
            path.unlink()
            denied(lambda: read(group))
            path.write_text("1199999 100000" if key == "cpu.max" else "1")
            denied(lambda: read(group))
            path.write_text(value)
        reference.assert_not_called()
        assert read(group) == "decoded"
        (group / "cpu.max").write_text("600000 50000")
        assert read(group) == "decoded"

    work.LAB = root
    client = root / "integration/clients" / ("a" * 24)
    generation = "b" * 32
    folder = client / generation
    edit = folder / work.SOURCE
    edit.parent.mkdir(parents=True)
    edit.write_text("original")
    before = folder / "before.png"
    after = folder / ("after-r1-" + "c" * 32 + ".png")
    receipt = {"edit": str(edit), "before": str(before), "after": str(after),
               "generation": generation, "revision": 1}
    draft = work.Draft(client, receipt)
    draft.write_text("changed")
    assert edit.read_text() == "changed"
    foreign = client.parent / ("d" * 24) / generation
    foreign.mkdir(parents=True)
    denied(lambda: work.Draft(client, {**receipt, "edit": str(foreign / work.SOURCE)}))
    for key, path in (("before", before), ("after", after)):
        other = foreign / path.name
        other.write_bytes(b"foreign")
        path.write_bytes(b"local")
        assert draft.frame(receipt, key == "before") == b"local"
        denied(lambda: draft.frame({**receipt, key: str(other)}, key == "before"))
        denied(lambda: draft.frame({**receipt, "generation": "e" * 32}, key == "before"))
        path.unlink()
        path.symlink_to(other)
        denied(lambda: draft.frame(receipt, key == "before"))
        path.unlink()
        os.link(other, path)
        denied(lambda: draft.frame(receipt, key == "before"))
    folder.rename(client / "saved")
    folder.symlink_to(foreign)
    denied(lambda: draft.frame(receipt, True))
    folder.unlink()
    folder.mkdir()
    before.write_bytes(b"replacement")
    denied(lambda: draft.frame(receipt, True))
    denied(lambda: draft.write_text("overwritten"))

    archive = root / "integration" / handoff.BASE_ARCHIVE
    content = b"synthetic sealed input" * 8192
    output = io.BytesIO()
    with patch.object(handoff, "LAB", root), patch.object(
            handoff, "BASE_ARCHIVE_SHA256", hashlib.sha256(content).hexdigest()):
        archive.write_bytes(b"wrong")
        denied(lambda: handoff.serve_base(output))
        archive.unlink()
        outside = root / "outside"
        outside.write_bytes(content)
        archive.symlink_to(outside)
        denied(lambda: handoff.serve_base(output))
        archive.unlink()
        os.mkfifo(archive)
        denied(lambda: handoff.serve_base(output))
        assert output.getvalue() == b""
        archive.unlink()
        archive.write_bytes(content)

        class ChangingOutput(io.BytesIO):
            def write(self, data):
                archive.write_bytes(b"replaced")
                return super().write(data)

        output = ChangingOutput()
        handoff.serve_base(output)
        assert output.getvalue() == content

with tempfile.TemporaryDirectory() as scratch, patch.object(sys, "platform", "linux"):
    store = Path(scratch)
    (store / ".lock").touch()
    run = "a" * 32
    for first, second in (("Folder", "folder"), ("caf\u00e9", "cafe\u0301")):
        manifest = {first: ["d"], second: ["d"]}
        candidate = handoff.digest(handoff.encoded(manifest))
        verdict = {"run_id": run, "run": str(store / "runs" / run), "base": {}, "candidate": candidate,
                   "status": "pass", "promoted": True, "unverified_paths": []}
        with patch.object(handoff, "Store") as factory, patch.object(handoff, "read_json", return_value=verdict):
            factory.return_value.base.return_value = {}
            factory.return_value.candidate_plan.return_value = (manifest, {})
            try:
                handoff.export(store, run, candidate)
            except handoff.LabError as error:
                assert "collide" in str(error)
            else:
                raise AssertionError("export accepted a Mac path collision")
    denied(lambda: handoff.check_links({"alias": ["l", "ALIAS"]}))
print("Scope before decode, draft ownership, archive snapshot and Mac collisions verified.")
