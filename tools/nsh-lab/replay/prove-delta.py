"""Check minimization and changed-expression coverage in a disposable lab store."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

adapter = Path(__file__).resolve().parent
root = adapter.parent
sys.path.insert(0, str(root / "integration"))
from machine import setting
source = Path(setting("local", "base"))
out = Path(tempfile.mkdtemp(dir=adapter, prefix="delta-"))
store = out / "state"
print(out, flush=True)


def lab(*args, expected=0):
    result = subprocess.run([root / "lab", "--store", store, *args], text=True, capture_output=True)
    if result.returncode != expected:
        raise RuntimeError(result.stderr or result.stdout[:1400])
    return json.loads(result.stdout)


def edit(author, file, *changes):
    with tempfile.TemporaryDirectory(dir=out) as folder:
        target = Path(folder) / file
        target.parent.mkdir(parents=True)
        text = (source / file).read_text()
        for before, after in changes:
            assert text.count(before) == 1, before
            text = text.replace(before, after)
        target.write_text(text)
        lab("edit", author, folder, file)


def preview(name, *authors, expected):
    result = lab("preview", *authors, "--check", f"replay={adapter / 'lab'}", expected=int(expected == "fail"))
    run = Path(result["run"])
    shutil.copytree(run, out / name, ignore=shutil.ignore_patterns("verified-manifest.json"))
    assert result["status"] == expected, result
    print(name, expected, result.get("unverified_paths"), flush=True)
    return result


try:
    lab("base", "ad80162f4a9542c5c01107b6ef5556d1a036c0e0", source)
    draft = "packages/nsh/src/chat/live-drafts.ts"
    hook = "packages/ui/src/components/chat/composer/state/useComposerDraft.ts"
    route = "packages/web/server/lib/message-queue/routes.ts"
    if "--order" in sys.argv:
        os.environ.pop("NSH_REPLAY_SCENARIO", None)
        start = "res.json(await runtime.reorder"
        good = (start, "res.status(200).json(await runtime.reorder")
        bad = (start, "res.status(500).json(await runtime.reorder")
        hidden = ("hasQueueBody(req.body) ? req.body.itemIds : undefined",
                  "hasQueueBody(req.body) ? req.body.itemIds : false")
        edit("explicit", route, good)
        edit("error", route, bad)
        edit("partial", route, good, hidden)
        def decision(name):
            return json.loads(next((out / name).glob("replay/replay-check-*/delta.json")).read_text())[route]
        before = preview("before", "explicit", expected="unchecked")
        assert decision("before")["uncovered"] == [{"line": 45, "through": 45, "reason": "not-executed"}]
        preview("before-error", "error", expected="unchecked")
        weak = out / "weak.cjs"
        weak.write_text((adapter / "examples/order.cjs").read_text().replace(
            "expect('order-status',result.status,200);", ""))
        os.environ["NSH_REPLAY_SCENARIO"] = str(weak)
        preview("weak", "explicit", expected="unchecked")
        uncovered = decision("weak")["sites"][0]
        assert uncovered["hits"]["external"] == 2 and uncovered["reason"] == "no-assertion-witness"
        os.environ["NSH_REPLAY_SCENARIO"] = str(adapter / "examples/order.cjs")
        after = preview("after", "explicit", expected="pass")
        assert before["candidate"] == after["candidate"]
        assert decision("after")["sites"][0]["witness"]["assertion"] == "order-status"
        preview("partial", "partial", expected="unchecked")
        assert decision("partial")["sites"][0]["witness"]
        assert decision("partial")["sites"][1]["reason"] == "not-executed"
        failure = preview("error", "error", expected="fail")
        assert failure["checks"][0]["failure_id"].startswith("replay-queue-order-regression-2-")
        assert not (out / "error/replay/coverage.json").exists()
        status = lab("status")
        assert list(status["last_good"]["authors"]) == ["explicit"]
        (out / "status.json").write_text(json.dumps(status, indent=2))
        sys.exit(0)
    if "--coverage-only" not in sys.argv:
        edit("Alice", draft, ("persist(session), 500", "persist(session), 501"))
        edit("Bob", hook, ("PERSIST_DEBOUNCE_MS = 500", "PERSIST_DEBOUNCE_MS = 499"))
        report = preview("pair", "Alice", "Bob", expected="fail")
        assert report["minimization"]["authors"] == ["Bob"], report["minimization"]
        observed = {}
        for child in (out / "pair/minimization").glob("*/result.json"):
            trial = json.loads(child.read_text())
            if not trial["authors"]:
                continue
            check = json.loads(next(child.parent.glob("check/replay-check-*/result.json")).read_text())
            observed["+".join(trial["authors"])] = check["regression"]
        assert observed["Bob"] == observed["Alice+Bob"]
        assert observed["Bob"]["index"] == 2 and observed["Bob"]["path"] == "$.react.saved"
        assert observed["Alice"]["index"] == 3 and observed["Alice"]["path"] == "$.nsh.saved"
        assert observed["Alice"]["failure_id"] != observed["Bob"]["failure_id"]
        (out / "minimizer.json").write_text(json.dumps(observed, indent=2))
        print(observed, flush=True)
    if "--identity-only" not in sys.argv:
        timer = ("persist(session), 500", "persist(session), 250 + 250")
        move = ("move(from: string, to: string): void {", "move(from: string, to: string): void { throw Error('unreached');")
        reorder = ("res.json(await runtime.reorder(req.params.sessionId, hasQueueBody(req.body) ? req.body.itemIds : undefined));",
                   "res.status(500).json({error: 'unreached'});")
        edit("positive", draft, timer)
        edit("reorder", route, reorder)
        edit("move", draft, move)
        edit("mixed", draft, timer, move)
        edit("take", route, ("runtime.take(req.params.sessionId, req.params.itemId)", "runtime.take(req.params.sessionId, (req.params.itemId))"))
        edit("mixedroute", route, ("runtime.take(req.params.sessionId, req.params.itemId)", "runtime.take(req.params.sessionId, (req.params.itemId))"), reorder)
        for author, file in [("positive", draft), ("take", route), ("reorder", route), ("move", draft), ("mixed", draft), ("mixedroute", route)]:
            ok = author in {"positive", "take"}
            result = preview(author, author, expected="pass" if ok else "unchecked")
            receipt = json.loads((out / author / "replay/coverage.json").read_text())
            assert receipt["candidate"] == result["candidate"] and receipt["paths"] == ([file] if ok else [])
            assert result["unverified_paths"] == ([] if ok else [file])
        status = lab("status")
        assert list(status["last_good"]["authors"]) == ["take"]
        (out / "status.json").write_text(json.dumps(status, indent=2))
finally:
    if store.exists():
        for folder, _, _ in os.walk(store):
            os.chmod(folder, 0o700)
        shutil.rmtree(store)
