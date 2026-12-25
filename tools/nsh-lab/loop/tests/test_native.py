"""python3 -B tools/nsh-lab/loop/tests/test_native.py"""

import contextlib
import hashlib
import io
import json
import os
from pathlib import Path
import signal
import stat
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import native

WASM = f"nsh.{hashlib.sha256(b'wasm').hexdigest()[:10]}.wasm"
APP = dict(wasm=WASM, code="app.0123456789.js", chunks={"chat.js": "chat-view.abcdef0123.js"}, runtime="./nsh.1111111111.js")
SITE = {WASM: "wasm", "app.0123456789.js": "run()", "chat-view.abcdef0123.js": "show()", "nsh.1111111111.js": "start()",
        "browser.2222222222/dom.js": "export const dom = 1", "facades/nsh.3333333333.js": "export {}",
        "snippets.4444444444/kit-0123456789abcdef/inline0.js": "export {}",
        "index.html": f'<html><script type="application/json" id="nsh-app">{json.dumps(APP)}</script></html>\n'}
# Stands for scripts/nsh: writes the files it is given, in that order, each after a pause.
NSH = """#!/usr/bin/env python3
import json, os, pathlib, sys, time
pathlib.Path("asked").write_text(os.environ.get("OPENCHAMBER_NSH_UNCOMPRESSED", ""))
steps = json.loads(pathlib.Path("steps.json").read_text())
runs = pathlib.Path("runs"); runs.write_text(runs.read_text() + "x" if runs.exists() else "x")
site = pathlib.Path(sys.argv[sys.argv.index("--out") + 1]) / "App"
for pause, name, text in steps:
    time.sleep(pause); path = site / name; path.parent.mkdir(parents=True, exist_ok=True); path.write_text(text)
"""


def write(site, files):
    for name, text in files.items():
        (site / name).parent.mkdir(parents=True, exist_ok=True)
        (site / name).write_text(text)


class NativeTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(folder.name)
        self.root = Path(folder.name)
        self.sealed, self.out, self.site = self.root / "sealed", self.root / "out", self.root / "out/App"
        write(self.sealed, SITE)
        write(self.root, {"scripts/nsh": NSH, "scripts/web-package.mjs": ""})
        (self.root / "scripts/nsh").chmod(0o755 | stat.S_IXUSR)

    def run_main(self, steps):
        (self.root / "steps.json").write_text(json.dumps(steps))
        said, started = io.StringIO(), time.time()
        with mock.patch.object(sys, "argv", ["native.py", str(self.out), "App", str(self.sealed)]), contextlib.redirect_stdout(said):
            with contextlib.suppress(SystemExit):
                native.main()
        return said.getvalue(), time.time() - started, len((self.root / "runs").read_text())

    def found(self, **changed):
        files = {**SITE, **changed}
        write(self.site, {name: text for name, text in files.items() if text is not None})
        return native.problem(self.site, self.sealed, native.plain(self.site))

    def test_nsh_is_stopped_once_the_site_is_whole(self):
        said, seconds, runs = self.run_main([*[[0, *item] for item in SITE.items()], [0, "app.0123456789.js.br", "c"], [30, "late", ""]])
        self.assertIn("so NSH did not compress it", said)
        self.assertLess(seconds, 15)
        self.assertEqual((runs, (self.site / "app.0123456789.js.br").exists()), (1, False))

    def test_nsh_is_asked_not_to_compress_and_then_runs_to_its_end(self):
        said, _, runs = self.run_main([*[[0, *item] for item in SITE.items()], [1, "last.js", "end()"]])
        self.assertIn("and NSH did not compress it", said)
        self.assertNotIn(native.WHOLE, said)
        self.assertEqual((runs, (self.root / "asked").read_text(), (self.site / "last.js").exists()), (1, "1", True))

    def test_a_file_written_after_the_first_compressed_one_is_waited_for(self):
        early = {name: text for name, text in SITE.items() if not name.startswith("facades")}
        said, _, runs = self.run_main([[0, "nsh.1111111111.js.br", "c"], *[[0, *item] for item in early.items()],
                                       [1.2, "facades/nsh.3333333333.js", SITE["facades/nsh.3333333333.js"]], [30, "late", ""]])
        self.assertIn("so NSH did not compress it", said)
        self.assertTrue((self.site / "facades/nsh.3333333333.js").exists())
        self.assertEqual(runs, 1)

    def test_a_site_that_never_gets_whole_is_packaged_to_the_end_and_says_so(self):
        early = {name: text for name, text in SITE.items() if not name.startswith("facades")}
        said, _, runs = self.run_main([*[[0, *item] for item in early.items()], [0, "a.js.br", "c"], [1.2, "b.js.br", "c"]])
        self.assertIn(f"{native.WHOLE}, because facades/nsh.3333333333.js of the sealed site is missing", said)
        self.assertEqual((runs, (self.site / "b.js.br").exists()), (1, True))

    def test_a_site_found_broken_after_the_stop_is_packaged_again(self):
        whole = native.problem
        answers = iter([None, "cut short"])
        with mock.patch.object(native, "problem", lambda *_: next(answers)):
            said, _, runs = self.run_main([*[[0, *item] for item in SITE.items()], [0, "a.js.br", "c"], [1.5, "end", "x"]])
        self.assertIn(f"{native.WHOLE} a second time", said)
        self.assertEqual((runs, (self.site / "end").exists()), (2, True))
        self.assertIsNone(whole(self.site, self.sealed, native.plain(self.site)))

    def test_files_of_an_earlier_edit_are_gone(self):
        write(self.site, {**SITE, "old.js.br": "c", "old.js": "old()"})
        self.run_main([*[[0.1, *item] for item in SITE.items()], [0, "a.js.br", "c"], [30, "late", ""]])
        self.assertFalse((self.site / "old.js").exists())

    def test_what_is_missing_or_cut_short_is_found(self):
        self.assertIsNone(self.found())
        self.assertIsNone(self.found(**{"chat-view.abcdef0123.js": "other(1)"}))
        for name, text, words in [(WASM, "was", "is not complete"), ("chat-view.abcdef0123.js", "other(", "is not complete"),
                                  ("browser.2222222222/dom.js", "export const", "is not complete"), ("app.0123456789.js", "", "is empty"),
                                  ("index.html", SITE["index.html"][:-9], "index.html")]:
            self.assertIn(words, self.found(**{name: text}) or "", name)
        for name in (WASM, "browser.2222222222/dom.js", "facades/nsh.3333333333.js", "snippets.4444444444/kit-0123456789abcdef/inline0.js"):
            self.found()
            (self.site / name).unlink()
            self.assertIn("is missing", native.problem(self.site, self.sealed, native.plain(self.site)) or "", name)

    def test_new_hashes_in_folders_are_the_same_files(self):
        self.assertEqual(native.lasting("snippets.4444444444/kit-0123456789abcdef/inline0.js"), native.lasting("snippets.5555555555/kit-fedcba9876543210/inline0.js"))
        self.assertNotEqual(native.lasting("browser.2222222222/dom.js"), native.lasting("browser.2222222222/page.js"))

    def test_a_failure_of_nsh_keeps_its_exit_code_and_the_handlers(self):
        before = signal.getsignal(signal.SIGTERM)
        with self.assertRaises(SystemExit) as ended:
            native.package([sys.executable, "-c", "raise SystemExit(7)"], self.site, self.sealed)
        self.assertEqual(ended.exception.code, 7)
        self.assertEqual(signal.getsignal(signal.SIGTERM), before)

    def test_a_stop_from_outside_takes_nsh_along(self):
        (self.root / "steps.json").write_text(json.dumps([[60, "late", ""]]))
        process = subprocess.Popen([sys.executable, "-B", native.__file__, str(self.out), "App", str(self.sealed)], stderr=subprocess.PIPE)
        while not (self.root / "runs").exists():
            time.sleep(0.05)
        process.terminate()
        self.assertEqual((process.communicate()[1], process.returncode), (b"", 130))


if __name__ == "__main__":
    unittest.main()
