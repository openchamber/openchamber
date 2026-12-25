"""Which program with NSH's JSX compiler a checkout gets (packages/nsh/scripts/nsh-compiler.sh)."""
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest import mock

import test_ownkit

PACKAGE = Path(__file__).resolve().parents[4] / "packages/nsh"


class CompilerTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.top = Path(temp.name).resolve()
        (self.top / "scripts").mkdir()
        shutil.copy(PACKAGE / "scripts/nsh-compiler.sh", self.top / "scripts")
        self.lists = self.top / "patches/nsh-compiler"
        self.lists.mkdir(parents=True)
        (self.top / "patches/nsh").mkdir()
        (self.lists / "series").write_text("")
        self.tool, self.cli = self.program("tools/live_bundle"), self.program("real/nsh-0.9.0/bin/nsh")
        (self.top / "place").mkdir()
        (self.top / "place/nsh-0.9.0").symlink_to(self.top / "real/nsh-0.9.0")
        self.linked = self.top / "place/nsh-0.9.0/bin/nsh"

    def program(self, path):
        path = self.top / path
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("")
        path.chmod(0o755)
        return path

    def ask(self, program, required=""):
        # Preparing a base sets a TMPDIR that does not exist.
        done = subprocess.run(["sh", str(self.top / "scripts/nsh-compiler.sh"), str(program)], env={"PATH": "/usr/bin:/bin:/usr/sbin", "TMPDIR": str(self.top / "missing"), "NSH_COMPILER_REQUIRED": required},
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        return done.returncode, done.stdout.strip(), done.stderr

    def test_without_patches_everything_is_as_released(self):
        self.assertEqual([self.ask(program) for program in (self.tool, self.linked, "--revision")], [(0, str(self.tool), ""), (0, str(self.linked), ""), (0, "", "")])

    def test_patches_give_programs_of_their_own_or_say_that_they_are_missing(self):
        (self.top / "patches/nsh/helper.patch").write_text("helper")
        (self.lists / "jsx.patch").write_text("jsx")
        (self.lists / "series").write_text("../nsh/helper.patch crates/nsh-js/*\njsx.patch")  # Also without a last line end.
        _, revision, _ = self.ask("--revision")
        code, said, why = self.ask(self.tool)
        self.assertEqual((code, said), (1, ""))
        self.assertIn(f"compiler-{revision}/live_bundle is missing", why)
        self.assertEqual(self.ask(self.linked, "1")[:2], (1, ""))
        code, said, why = self.ask(self.linked)
        self.assertEqual((code, said), (0, str(self.linked)))
        self.assertIn("only slower", why)
        own = [self.program(f"tools/compiler-{revision}/live_bundle"), self.program(f"real/nsh-0.9.0-{revision}/bin/nsh")]
        self.assertEqual([self.ask(program, "1")[:2] for program in (self.tool, self.linked)], [(0, str(path)) for path in own])
        for path in ("patches/nsh/helper.patch", "patches/nsh-compiler/jsx.patch", "patches/nsh-compiler/series"):
            before = (self.top / path).read_text()
            (self.top / path).write_text(before + "\n#")
            self.assertNotEqual(self.ask("--revision")[1], revision, path)
            (self.top / path).write_text(before)
        self.assertEqual(self.ask("--revision")[1], revision)
        (self.lists / "jsx.patch").unlink()
        self.assertEqual(self.ask("--revision")[0], 1, "a list with a hole in it is nobody's revision")

    def test_a_place_asks_its_own_checkout_from_any_folder(self):
        (self.lists / "jsx.patch").write_text("jsx")
        kits = tempfile.TemporaryDirectory()
        self.addCleanup(kits.cleanup)
        self.root = Path(kits.name)
        test_ownkit.OwnKit.setUp(self)
        worker = test_ownkit.worker(self.root / "kit")
        with mock.patch.multiple(worker, NSH=self.top, TOOLS=self.top / "tools"):
            say = f"cd {self.top} && (true) & wait; echo {worker.compiler('live_bundle')}"
            self.assertEqual(self.shell(say), f"{self.tool}\n")
            (self.lists / "series").write_text("jsx.patch\n")
            self.assertEqual(self.shell(say), "\n", "never the released one in silence")
            own = self.program(f"tools/compiler-{self.ask('--revision')[1]}/live_bundle")
            self.assertEqual(self.shell(say), f"{own}\n")
            (self.top / "scripts/nsh-compiler.sh").unlink()
            self.assertEqual(self.shell(say), f"{self.tool}\n", "an older checkout")

    def shell(self, command):
        return subprocess.run(["bash", "-c", command], cwd="/", stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True).stdout


if __name__ == "__main__":
    unittest.main()
