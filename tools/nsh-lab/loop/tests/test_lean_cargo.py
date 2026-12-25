"""The cargo that scripts/nsh puts in front of the real one when debug information is off."""
import ast
import os
import re
import shlex
import subprocess
import tempfile
import unittest
from pathlib import Path

NSH = Path(__file__).resolve().parents[4] / "packages/nsh/scripts/nsh"
APP = "nsh-app-openchamber-native"


class LeanCargo(unittest.TestCase):
    def call(self, *arguments):
        """What the real cargo gets, without the settings in front, and the PATH it runs with."""
        wrapper = re.search(r"<<'CARGO'\n(.*?)\nCARGO\n", NSH.read_text(), re.S)[1]
        with tempfile.TemporaryDirectory() as folder:
            lean, real = Path(folder, "lean"), Path(folder, "real")
            lean.write_text(wrapper + "\n")
            real.write_text('#!/bin/sh\necho "$PATH"\nfor word in "$@"; do echo "$word"; done\n')
            lean.chmod(0o755)
            real.chmod(0o755)
            env = dict(os.environ, NSH_PLAIN_CARGO=str(real), NSH_PLAIN_PATH="/usr/bin:/bin")
            path, *words = subprocess.run([str(lean), *arguments], env=env, stdout=subprocess.PIPE, check=True).stdout.decode().splitlines()
        self.assertEqual(path, "/usr/bin:/bin")
        self.assertEqual(words[:4], ["--config", 'profile.dev.package."*".debug=false', "--config", "profile.dev.package.openchamber-native.debug=false"])
        return words[4:]

    def test_the_describing_program_shares_the_crates_of_the_test_program(self):
        build = ["build", "--manifest-path", "a b/Cargo.toml", "-p", f"{APP}-describe"]
        self.assertEqual(self.call(*build), [*build, "-p", f"{APP}-test", "--bin", f"{APP}-describe"])

    def test_every_other_call_stays_as_it_is(self):
        for call in (["build", "-p", f"{APP}-test"], ["build", "-p", f"{APP}-describe", "--profile", "describe"], ["check", "--all-targets"],
                     ["build", "-p", f"{APP}-web", "--config", 'a=["--cfg", "b=\\"c\\""]', "--profile", "web"], ["test", "--", "-p", "x y"]):
            self.assertEqual(self.call(*call), call)


class ShellCargo(unittest.TestCase):
    """`cargo` as a command of `loop sh` finds it."""
    RUST = "packages/nsh/.nsh/rust/Cargo.toml"

    @classmethod
    def setUpClass(cls):
        tree = ast.parse((NSH.parents[3] / "tools/nsh-lab/loop/worker.py").read_text())
        cls.function = next(node.value.value for node in tree.body if isinstance(node, ast.Assign) and getattr(node.targets[0], "id", "") == "OWN_CARGO")

    def call(self, command, lean=True, cwd=""):
        with tempfile.TemporaryDirectory() as folder:
            repo = Path(os.path.realpath(folder), "repo")
            (repo / cwd).mkdir(parents=True, exist_ok=True)
            made = {repo.parent / "bin/cargo": "plain", **({repo / "packages/nsh/.nsh/lean-cargo/cargo": "lean"} if lean else {})}
            for path, name in made.items():
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(f'#!/bin/sh\necho {name} "${{NSH_PLAIN_CARGO:-}}" "$@"\nexit 3\n')
                path.chmod(0o755)
            env = dict(os.environ, LOOP_REPO=str(repo), PATH=f"{repo.parent}/bin:{os.environ['PATH']}")
            env.pop("NSH_PLAIN_CARGO", None)
            done = subprocess.run(["bash", "-c", f"cd {shlex.quote(str(repo / cwd))} && {self.function} && {command}"], env=env, stdout=subprocess.PIPE, check=False)
            self.assertEqual(done.returncode, 3)
            return done.stdout.decode().replace(str(repo.parent) + "/", "").split()

    def test_the_tests_of_our_rust_share_the_ready_engine(self):
        ready = ["lean", "bin/cargo", "test", "-p", f"{APP}-test"]
        for form in (f"--manifest-path {self.RUST} -p openchamber-native", f"-p openchamber-native --manifest-path={self.RUST}"):
            self.assertEqual(self.call(f"cargo test {form} --lib -- --release sync::"), [*ready, *form.split(), "--lib", "--", "--release", "sync::"])
        self.assertEqual(self.call("(cargo test --lib 'a b')", cwd="packages/nsh/ext/openchamber-native/src"),
                         [*ready, "--manifest-path", f"repo/{self.RUST}", "-p", "openchamber-native", "-p", "ghostty-term", "--lib", "a", "b"])
        self.assertEqual(self.call("cargo test --lib -p openchamber-native", cwd="packages/nsh/ext/openchamber-native"),
                         [*ready, "--manifest-path", f"repo/{self.RUST}", "--lib", "-p", "openchamber-native"])

    def test_the_folder_tests_what_its_manifest_names(self):
        self.assertIn('default-members = [".", "../ghostty-term"]', (NSH.parents[1] / "ext/openchamber-native/Cargo.toml").read_text())

    def test_every_other_call_stays_as_it_is(self):
        own = f"test --manifest-path {self.RUST} -p openchamber-native"
        for words in ("build", "--version", "test --lib", "test -p openchamber-native", f"{own} --release", f"{own} -vr", f"{own} --features x", f"{own} -p nsh-core",
                      f"test --manifest-path {self.RUST} -p nsh-core", "test --manifest-path a/Cargo.toml -p openchamber-native", f"build --manifest-path {self.RUST} -p openchamber-native"):
            self.assertEqual(self.call(f"cargo {words}"), ["plain", *words.split()])
        self.assertEqual(self.call("cargo test --target-dir x", cwd="packages/nsh/ext/openchamber-native"), ["plain", "test", "--target-dir", "x"])
        self.assertEqual(self.call(f"cargo {own}", lean=False), ["plain", *own.split()])


if __name__ == "__main__":
    unittest.main()
