"""The long compiles side by side before the steps that need them (ahead.py)."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

LOOP = Path(__file__).resolve().parents[1]
APP = "nsh-app-openchamber-native"
WEB = ["build", "-p", f"{APP}-web", "--target", "wasm32-unknown-unknown", "--profile", "web"]
TEST = ["build", "-p", f"{APP}-test"]
DESCRIBE = ["build", "-p", f"{APP}-describe", "--profile", "describe"]
# How `nsh test` describes the app: the page needs none of it.
FOR_TESTS = ["build", "-p", f"{APP}-describe", "-p", f"{APP}-test", "--bin", f"{APP}-describe"]


class Ahead(unittest.TestCase):
    def setUp(self):
        self.root = Path(os.path.realpath(tempfile.mkdtemp()))
        self.addCleanup(shutil.rmtree, self.root)
        self.kept, self.package, self.said = self.root / "kept", self.root / "repo/packages/nsh", self.root / "said"
        (self.package / "scripts").mkdir(parents=True)
        (self.root / "bin").mkdir()
        self.program(self.root / "bin/cargo", 'echo "$PWD|$PATH|${MARK:-}|${LOOP_WORK:-}|$*" >> "$SAID"; exit "${CODE:-0}"')
        self.program(self.package / "scripts/nsh", 'echo "prepare" >> "$SAID"; exit "${PREPARED:-0}"')
        self.env = {**os.environ, "SAID": str(self.said), "LOOP_REPO": str(self.root / "repo"), "LOOP_WORK": "one", "LOOP_CARGO_KEPT": str(self.kept), "LOOP_CARGO_SETTINGS": "tools",
                    "PATH": f"{LOOP / 'cargo-seen'}:{self.root / 'bin'}:{os.environ['PATH']}"}

    def program(self, path, text):
        path.write_text(f"#!/bin/sh\n{text}\n")
        path.chmod(0o755)

    def cargo(self, *words, **env):
        return subprocess.run(["cargo", *words], cwd=self.package, env={**self.env, **env}).returncode

    def ahead(self, *kinds, **env):
        self.said.unlink(missing_ok=True)
        subprocess.run([sys.executable, "-B", LOOP / "ahead.py", self.kept, *kinds], cwd=self.package, env={**self.env, **env}, check=True, stdout=subprocess.DEVNULL)
        return self.said.read_text().splitlines()

    def test_only_the_long_compiles_are_kept_and_cargo_gets_all_as_it_came(self):
        for words in (WEB, TEST, DESCRIBE, FOR_TESTS, ["test", "-p", f"{APP}-test"], [*TEST, "--profile", "runner"], ["build", "--bin", "other"]):
            self.assertEqual(self.cargo(*words, CODE="3"), 3)
        folder, path, _, _, words = self.said.read_text().splitlines()[0].split("|")
        self.assertEqual((folder, words), (str(self.package), " ".join(WEB)))
        self.assertNotIn("cargo-seen", path)
        kept = {file.name: json.loads(file.read_text())["words"][1:] for file in self.kept.iterdir()}
        self.assertEqual(kept, {"web.json": WEB, "test.json": TEST, "describe.json": DESCRIBE})

    def test_they_run_as_the_last_time_after_the_preparing_and_with_the_lock(self):
        self.cargo(*WEB, MARK="set by nsh")
        self.cargo(*TEST)
        first, *both = self.ahead("web", "test", "describe", LOOP_WORK="two")
        self.assertEqual(first, "prepare")
        self.assertEqual({line.split("|", 2)[2] for line in both}, {"set by nsh|two|build --locked " + " ".join(WEB[1:]), "|two|build --locked " + " ".join(TEST[1:])})

    def test_a_compile_that_fails_is_left_to_the_steps(self):
        self.cargo(*WEB)
        self.assertEqual(len(self.ahead("web", CODE="101")), 2)
        self.assertEqual(self.ahead("web", PREPARED="1"), ["prepare"])

    def test_the_command_of_another_wrapper_is_not_used(self):
        self.cargo(*WEB)
        self.program(self.package / "scripts/nsh", 'echo "other" >> "$SAID"')
        self.assertEqual(self.ahead("web"), ["other"])

    def test_the_command_of_other_tools_is_not_used(self):
        self.cargo(*WEB)
        self.assertEqual(self.ahead("web", LOOP_CARGO_SETTINGS="newer tools"), ["prepare"])


if __name__ == "__main__":
    unittest.main()
