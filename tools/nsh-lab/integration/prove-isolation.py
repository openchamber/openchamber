#!/usr/bin/env python3
"""Run the independent-review reproductions in a private disposable lab."""

import argparse
import json
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import tempfile
import time

from compose import remove_tree


ROOT = Path(__file__).resolve().parents[1]


class Proof:
    def __init__(self, root):
        self.root = root
        self.lab = root / "lab"
        self.store = root / "store"
        self.base = root / "base"
        self.evidence = {}
        (self.lab / "integration").mkdir(parents=True)
        self.base.mkdir()
        shutil.copy2(ROOT / "lab", self.lab / "lab")
        for filename in ("compose.py", "native_coverage.py", "receipts.py"):
            shutil.copy2(ROOT / "integration" / filename, self.lab / "integration" / filename)
        (self.lab / "native").mkdir()
        shutil.copy2(ROOT / "native/scopes.json", self.lab / "native/scopes.json")

    def command(self, *args, store=None):
        return [self.lab / "lab", "--store", store or self.store, *args]

    def call(self, label, expect, *args, store=None, adapter=False, env=None):
        command = (["python3", self.lab / "integration/compose.py", "_adapter", *args]
                   if adapter else self.command(*args, store=store))
        result = subprocess.run(command, capture_output=True, text=True, timeout=15, env=env)
        self.evidence[label] = {"exit": result.returncode, "stdout": result.stdout, "stderr": result.stderr}
        assert result.returncode == expect, (label, self.evidence[label])
        return json.loads(result.stdout) if result.stdout else None

    def edit(self, label, author, files):
        path = self.root / f"edit-{label}"
        path.mkdir()
        for value, text in files.items():
            entry = path / value
            entry.parent.mkdir(parents=True, exist_ok=True)
            if text is None:
                continue
            if text is ...:
                entry.mkdir()
            else:
                entry.write_text(text)
        return self.call(label, 0, "edit", author, path, *files)

    def script(self, name, body):
        path = self.root / name
        path.write_text("#!/bin/sh\nset -eu\n" + body + "\n")
        path.chmod(0o700)
        return f"{name}={path}"

    def coverage(self, scope, paths):
        data = json.dumps({"schema": 1, "candidate": "%s", "scope": scope, "paths": paths})
        return f'printf {shlex.quote(data)} "$NSH_LAB_CANDIDATE" > "$NSH_LAB_RUN/coverage.json"'

    def run(self):
        (self.base / "lines").write_text("a\na\na\n")
        (self.base / "file").write_text("original\n")
        (self.base / "real").mkdir()
        (self.base / "real/last").write_text("remove me\n")
        core_lock = "packages/nsh/nsh-rust.lock"
        (self.base / core_lock).parent.mkdir(parents=True)
        (self.base / core_lock).write_text("base lock\n")
        self.call("nested-store", 2, "base", "private", self.base, store=self.base / "nested")
        assert not (self.base / "nested").exists()
        self.call("store-is-source-ancestor", 2, "base", "private", self.base / "real", store=self.base)
        assert sorted(path.name for path in self.base.iterdir()) == ["file", "lines", "packages", "real"]
        aliased = self.root / "alias"
        aliased.symlink_to(self.base, target_is_directory=True)
        self.call("alias-nested-store", 2, "base", "private", self.base, store=aliased / "nested")
        assert not (self.base / "nested").exists()
        mixed = self.root / "Src"
        mixed.mkdir()
        (mixed / "contents").mkdir()
        alternate = self.root / "src"
        if alternate.exists():
            self.call("case-folded-nested-store", 2, "base", "private", mixed, store=alternate / "nested")
            self.call("case-folded-ancestor-store", 2, "base", "private", mixed / "contents", store=alternate)
            assert [path.name for path in mixed.iterdir()] == ["contents"]
        else:
            self.evidence["case-folded-store"] = {"skipped": "the fixture filesystem is case-sensitive"}

        self.call("base", 0, "base", "private", self.base)
        alpha = self.edit("lines-alpha", "alpha", {"lines": "X\na\na\n"})
        self.edit("lines-beta", "beta", {"lines": "a\nY\na\n"})
        merge = self.call("repeated-lines", 0, "preview", "alpha", "beta")
        assert (Path(merge["source"]) / "lines").read_text() == "X\nY\na\n"
        self.edit("ambiguous-edit", "ambiguous", {"lines": "a\na\na\na\n"})
        assert self.call("ambiguous-insertion", 1, "preview", "alpha", "ambiguous")["conflicts"]

        self.edit("file-to-directory", "directory", {"file": ..., "file/x": "child\n", "real/last": None})
        directory = self.call("directory-preview", 0, "preview", "directory")
        assert (Path(directory["source"]) / "file/x").read_text() == "child\n"
        assert list((Path(directory["source"]) / "real").iterdir()) == []
        loop = self.root / "loop"
        loop.mkdir()
        (loop / "a").symlink_to("b")
        (loop / "b").symlink_to("a")
        self.call("symlink-loop", 2, "edit", "loop", loop, "a", "b")
        assert "Traceback" not in self.evidence["symlink-loop"]["stderr"]

        status_script = self.script("status", '"$LAB" --store "$STORE" status >/dev/null\n'
                                    + self.coverage("private-lines-receipt", ["lines"]))
        env = dict(os.environ, LAB=str(self.lab / "lab"), STORE=str(self.store))
        baseline = self.call("validator-status", 0, "preview", "--baseline", "--timeout", "3",
                             "--check", status_script, env=env)
        pointer = self.store / "last-good.json"
        assert not baseline["promoted"] and not pointer.exists()
        accepted = self.call("accepted-change", 0, "preview", "alpha", "--check", status_script, env=env)
        assert accepted["promoted"]
        good = pointer.read_bytes()
        diagnostic = self.call("baseline-does-not-replace-last-good", 0, "preview", "--baseline",
                               "--check", status_script, env=env)
        assert not diagnostic["promoted"] and pointer.read_bytes() == good
        self.edit("empty-delta", "empty", {"lines": "a\na\na\n"})
        empty = self.call("empty-delta-does-not-replace-last-good", 0, "preview", "empty",
                          "--check", status_script, env=env)
        assert not empty["promoted"] and pointer.read_bytes() == good

        add_dir = self.script("add-directory", 'chmod u+w "$NSH_LAB_SOURCE"; mkdir "$NSH_LAB_SOURCE/extra"; '
                              'chmod 555 "$NSH_LAB_SOURCE/extra" "$NSH_LAB_SOURCE"')
        no_dir = self.script("no-directory", '[ ! -e "$NSH_LAB_SOURCE/extra" ]')
        unexpected = self.call("validator-creates-empty-directory", 2, "preview", "--baseline",
                               "--check", add_dir, "--check", no_dir)
        assert unexpected["status"] == "setup-error" and len(unexpected["checks"]) == 1
        assert "modified candidate" in unexpected["checks"][0]["error"]
        old = Path(baseline["source"])
        old.chmod(0o755)
        (old / "extra").mkdir(mode=0o555)
        old.chmod(0o555)
        existing = self.call("published-tree-mismatch", 2, "preview", "--baseline", "--check", no_dir)
        assert "no longer matches" in existing["error"]
        old.chmod(0o755)
        (old / "extra").rmdir()
        old.chmod(0o555)

        no_id = self.script("no-failure-id", 'if grep -Eq "^[XY]$" "$NSH_LAB_SOURCE/lines"; then exit 1; fi')
        failure = self.call("unidentified-failure", 1, "preview", "alpha", "beta", "--check", no_id)
        assert failure["minimization"] == {"classification": "unidentified-failure"}
        setup = self.script("infra", 'printf "same-reason\\n" > "$NSH_LAB_RUN/failure-id"; exit 2')
        fail = self.call("infrastructure-failure", 2, "preview", "alpha", "--check", setup)
        assert fail["status"] == "setup-error" and "minimization" not in fail
        mixed = self.script("mixed", 'if grep -q "^X$" "$NSH_LAB_SOURCE/lines"; then '
                            'printf "same-reason\\n" > "$NSH_LAB_RUN/failure-id"; exit 1; fi; exit 2')
        failed_baseline = self.call("minimizer-infrastructure-failure", 1, "preview", "alpha", "beta", "--check", mixed)
        assert failed_baseline["minimization"]["classification"] == "baseline-setup-error"
        assert pointer.read_bytes() == good
        native = self.lab / "native/lab"
        native.write_text("#!/bin/sh\n" + self.coverage("nsh-core-layout-and-mount", ["lines"]) + "\n")
        native.chmod(0o755)
        insufficient = self.call("core-only-is-not-a-tsx-check", 0, "preview", "alpha", "--check", f"native={native}")
        assert insufficient["status"] == "unchecked" and insufficient["unverified_paths"] == ["lines"]
        assert insufficient["checks"][0]["coverage"]["scope"] == "nsh-core-layout-and-mount"
        assert insufficient["checks"][0]["coverage"]["paths"] == []
        wrapper = self.script("native-wrapper", self.coverage("core-default-axis", ["lines"]))
        wrapped = self.call("wrapped-core-scope-is-restricted", 0, "preview", "alpha", "--check", wrapper)
        assert wrapped["status"] == "unchecked" and wrapped["checks"][0]["coverage"]["paths"] == []
        self.edit("native-lock-edit", "lock", {core_lock: "updated lock\n"})
        lock_claim = self.script("native-lock-wrapper", self.coverage("core-scene", [core_lock]))
        locked = self.call("core-scene-cannot-cover-lock", 0, "preview", "lock", "--check", lock_claim)
        assert locked["status"] == "unchecked" and locked["unverified_paths"] == [core_lock]
        for area in ("gallery", "replay", "live"):
            adapter = self.lab / area / "lab"
            adapter.parent.mkdir()
            adapter.write_text("#!/bin/sh\n" + self.coverage(area + "-fixture", ["file"]) + "\n")
            adapter.chmod(0o755)
            irrelevant = self.call(area + "-irrelevant-coverage", 0, "preview", "alpha", "--check", f"{area}={adapter}")
            assert irrelevant["status"] == "unchecked" and irrelevant["verified_paths"] == []
            assert irrelevant["unverified_paths"] == ["lines"]
        simple = self.script("unreported", "exit 0")
        unreported = self.call("unreported-success", 0, "preview", "alpha", "--check", simple)
        assert unreported["status"] == "unchecked" and unreported["checks"][0]["coverage"]["state"] == "unreported"
        wrong = self.script("bad-coverage", self.coverage("private", ["lines"]).replace("$NSH_LAB_CANDIDATE", "wrong"))
        invalid = self.call("wrong-candidate-coverage", 2, "preview", "alpha", "--check", wrong)
        assert "invalid coverage receipt" in invalid["checks"][0]["error"]
        assert pointer.read_bytes() == good

        live = self.lab / "live/lab"
        live.write_text('#!/bin/sh\nprintf \'{"source":"%s","run":"%s"}\\n\' "$NSH_LAB_SOURCE" "$NSH_LAB_RUN"\n')
        live.chmod(0o700)
        positive = self.call("adapter-pinned", 0, "live", "--from-run", baseline["run"], "inspect", adapter=True)
        repeated = self.call("adapter-repeat", 0, "live", "--from-run", baseline["run"], "inspect", adapter=True)
        assert positive == repeated
        file = old / "lines"
        file.chmod(0o644)
        file.write_text("TAMPERED\n")
        file.chmod(0o444)
        self.call("adapter-tampered", 2, "live", "--from-run", baseline["run"], "inspect", adapter=True)
        file.chmod(0o644)
        file.write_text("a\na\na\n")
        file.chmod(0o444)

        release = self.root / "release"
        started = self.root / "started"
        delayed = self.script("delay", 'touch "$STARTED"; while [ ! -e "$RELEASE" ]; do sleep 0.05; done\n'
                              + self.coverage("private-lines-receipt", ["lines"]))
        env.update({"STARTED": str(started), "RELEASE": str(release)})
        with subprocess.Popen(self.command("preview", "alpha", "--check", delayed), env=env, text=True,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE) as pending:
            deadline = time.monotonic() + 10
            while not started.exists() and pending.poll() is None and time.monotonic() < deadline:
                time.sleep(0.02)
            try:
                assert started.exists()
                self.edit("version-update", "alpha", {"lines": "Z\na\na\n"})
                fast = self.call("newer-preview", 0, "preview", "alpha", "--check", status_script, env=env)
            finally:
                release.touch()
            out, err = pending.communicate(timeout=10)
            self.evidence["stale-promotion"] = {"exit": pending.returncode, "stdout": out, "stderr": err}
            assert pending.returncode == 2 and json.loads(out)["status"] == "stale"
        assert self.call("verify-last-good", 0, "verify")["last_good"]["candidate"] == fast["candidate"]
        pinned = self.call("historic-author", 0, "preview", f"alpha@{alpha['delta']}")
        assert (Path(pinned["source"]) / "lines").read_text() == "X\na\na\n"
        self.edit("coverage-second-path", "extra", {"file": "another covered file\n"})
        partial = self.call("partially-covered", 0, "preview", "alpha", "extra", "--check", status_script, env=env)
        assert partial["status"] == "unchecked" and partial["verified_paths"] == ["lines"]
        assert partial["unverified_paths"] == ["file"]
        replay = self.lab / "replay/lab"
        complete = self.call("combined-coverage", 0, "preview", "alpha", "extra", "--check", status_script,
                             "--check", f"replay={replay}", env=env)
        assert complete["status"] == "pass" and complete["verified_paths"] == ["file", "lines"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("receipt", type=Path)
    args = parser.parse_args()
    root = Path(tempfile.mkdtemp(prefix=".isolation-proof-", dir=args.receipt.parent.resolve()))
    proof = Proof(root)
    try:
        proof.run()
    finally:
        args.receipt.write_text(json.dumps(proof.evidence, indent=2, sort_keys=True) + "\n")
        remove_tree(root)
    print(f"Passed {len(proof.evidence)} lab calls; receipt {args.receipt}")


if __name__ == "__main__":
    main()
