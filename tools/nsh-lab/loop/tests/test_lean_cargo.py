"""The cargo that scripts/nsh puts in front of the real one when debug information is off."""
import os
import re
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


if __name__ == "__main__":
    unittest.main()
