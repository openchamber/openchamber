import contextlib
import hashlib
import io
import json
import shutil
import subprocess
import unittest
from unittest.mock import patch

import test_ownkit

TIP = "a" * 40
APP = {"wasm": "nsh.aa.wasm", "code": "app.js", "chunks": {}, "assets": {"src/a.svg": "assets/a.svg"}, "nativeExports": {"engine": ["draw"]}}
PAGE = f'<script id="nsh-app">{json.dumps(APP)}</script><script id="nsh-fetch">["nsh.aa.wasm"]</script>'


class Timing(unittest.TestCase):
    """The queue's package on its way into a place."""

    def setUp(self):
        test_ownkit.OwnKit.setUp(self)
        self.w = test_ownkit.worker(self.root / "kit")
        self.of_place = self.w.Place(self.w.WORK / "chat", "chat")
        self.of_place.folder.mkdir(parents=True)
        self.of_place.save(tip=TIP, tree="tree")

    def package(self, commit=TIP):
        folder = self.w.LAND / "builds" / commit
        files = {"index.html": PAGE, "index.html.br": "small", "nsh.aa.wasm": "engine", "app.js": "", "assets/a.svg": "picture"}
        for name, text in files.items():
            path = folder / self.w.APP / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text)
            path.chmod(0o600)
        (folder / "web-files.sha256").write_text("".join(f"{hashlib.sha256(text.encode()).hexdigest()}  ./{name}\n" for name, text in files.items()))
        return folder

    def sealed(self, stage=".stage"):
        """What a seal keeps of the package, and what it says."""
        said, folder = io.StringIO(), self.w.TIPS / stage
        folder.mkdir(parents=True, exist_ok=True)
        with contextlib.redirect_stdout(said):
            self.w.keep_package(TIP, folder)
        return sorted(str(path.relative_to(folder)) for path in folder.rglob("*") if path.is_file()), said.getvalue()

    def test_a_seal_keeps_the_package_without_compressed_files(self):
        self.package()
        self.assertEqual(self.sealed(), (["timed/app.js", "timed/assets/a.svg", "timed/index.html", "timed/nsh.aa.wasm"], ""))
        self.assertEqual(self.sealed()[1], "", "an interrupted seal does it again")

    def test_a_seal_goes_on_without_a_whole_package(self):
        files, said = self.sealed()
        self.assertEqual(files, [])
        self.assertIn("no package", said)
        package = self.package()
        for spoil in (lambda: (package / self.w.APP / "nsh.aa.wasm").write_text("other"), lambda: (package / self.w.APP / "nsh.aa.wasm").unlink()):
            spoil()
            files, said = self.sealed()
            self.assertEqual(files, [])
            self.assertIn("was not kept", said)

    def test_a_tip_without_a_package_locks_what_it_has(self):
        for name, kept in (("without", False), ("with", True)):
            stage = self.w.TIPS / name
            for folder in ("site", "template", *(["timed"] if kept else [])):
                (stage / folder).mkdir(parents=True)
            with patch.object(self.w.subprocess, "run") as run:
                self.w.lock_shared(stage)
            self.assertEqual(str(stage / "timed") in run.call_args[0][0], kept)

    def test_a_place_takes_the_tips_package_then_the_queues(self):
        self.assertIsNone(self.w.timing_page(self.of_place))
        package = self.package()
        site = self.w.timing_page(self.of_place)
        (site / "index.html").write_text("mine")
        self.assertEqual((package / self.w.APP / "index.html").read_text(), PAGE)
        self.assertEqual((self.w.timing_page(self.of_place) / "index.html").read_text(), "mine", "the place keeps its page")
        shutil.rmtree(site)
        kept = self.w.TIPS / TIP / "timed"
        shutil.copytree(package / self.w.APP, kept)
        shutil.rmtree(package)
        site.mkdir()  # Of a run that was cut short.
        real = subprocess.run
        # A Mac's cp makes no links.
        with patch.object(self.w.subprocess, "run", lambda command, **how: real(["cp", "-R", *command[-2:]], **how)):
            site = self.w.timing_page(self.of_place)
        self.assertEqual(sorted(path.name for path in site.iterdir()), sorted(path.name for path in kept.iterdir()))

    def time(self, rust="tip", package=True, paused=None, uses=None):
        """The real command around made-up servers. Returns its code, what it did and what it said."""
        w, did, said = self.w, [], io.StringIO()
        if package:
            self.package()

        def quiet(place, name, command, *_):
            did.append(name)
            made = w.Path(command.split()[-1])
            made.mkdir()
            (made / "bundle.json").write_text(json.dumps(dict(chunks=[], entryChunks=[], nativeExports=uses or {}, watchFiles=[])))
            (made / "bundle.js").write_text("")
        with contextlib.ExitStack() as patches, contextlib.redirect_stdout(said):
            for target, name, value in ((w, "rust_of", lambda _: rust), (w, "tip_rust", lambda _: "tip"), (w, "stop_unit", lambda *_: None), (w, "fit_description", lambda _: None),
                                        (w, "wait_for_memory", lambda *_: did.append("wait")), (w, "start_stands", lambda _, sides, page: did.append((*sides, page))), (w, "stands_ready", lambda *_: None), (w.line, "no_result", lambda *_: paused),
                                        (w, "landed", lambda *_: "export CARGO_PROFILE_WEB_OPT_LEVEL=1\n"), (w.Place, "quiet", quiet), (w.Place, "run", lambda *_, **__: did.append("play") or 0)):
                patches.enter_context(patch.object(target, name, value))
            code = w.pair(self.of_place, ["look.mjs", "--timing"])
        return code, did, said.getvalue()

    def test_the_page_is_the_package_with_the_authors_code(self):
        code, did, said = self.time()
        self.assertEqual((code, did), (0, ["wait", ("react", "nsh", "timed"), "bundle", "play"]))
        app = self.w.page_app(self.of_place.folder / "timed")
        self.assertEqual(app["wasm"], "nsh.aa.wasm")
        self.assertRegex(app["code"], r"^r[0-9a-f]{11}/bundle\.js$")
        digest = hashlib.sha256(b"engine").hexdigest()
        self.assertEqual({key: json.loads((self.of_place.folder / "timing.json").read_text())[key] for key in ("file", "sha256", "level")}, dict(file="nsh.aa.wasm", sha256=digest, level="1"))
        for part in ("nsh.aa.wasm", digest, "opt-level 1"):
            self.assertIn(part, said)
        self.assertNotIn("shown", self.of_place.read(), "an ordinary pair still bundles its own page")
        self.assertEqual(self.time()[1], ["wait", ("react", "nsh", "timed"), "play"], "the same files are not bundled again")

    def test_what_the_package_lacks_is_named_every_time(self):
        self.assertNotIn("NOT IN THESE TIMES", self.time(uses={"engine": ["draw"]})[2])
        self.of_place.save(timed=None)  # As after `sh`.
        picture = self.of_place.folder / "files/repo/packages/nsh/src/a.svg"
        picture.parent.mkdir(parents=True)
        picture.write_text("mine")
        for did in (["bundle", "play"], ["play"]):
            code, done, said = self.time(uses={"engine": ["draw", "blur"]})
            self.assertEqual((code, done[2:]), (0, did))
            self.assertIn("older version: blur of engine, src/a.svg.", said)
        landed = self.w.TIPS / TIP / "files/repo/packages/nsh/src/a.svg"
        landed.parent.mkdir(parents=True)
        landed.write_text("mine")
        self.assertIn("older version: blur of engine. ", self.time()[2], "the picture was edited back")
        self.assertTrue(self.of_place.no_example, "ordinary pairs do not reserve by it")

    def test_times_with_a_pause_in_them_do_not_count(self):
        code, did, said = self.time(paused="it stood still")
        self.assertEqual((code, did[-1]), (self.w.KILLED, "play"))
        self.assertIn("DO NOT COUNT", said)

    def test_rust_and_a_package_that_is_gone_are_refused_before_the_line(self):
        code, did, said = self.time(rust="mine", package=False)
        self.assertEqual((code, did), (2, []))
        self.assertIn("changes our Rust or the engine", said)
        code, did, said = self.time(package=False)
        self.assertEqual((code, did), (2, []))
        self.assertIn("loop update", said)


class Client(unittest.TestCase):
    setUp, git, copy, loop = (getattr(test_ownkit.Client, name) for name in ("setUp", "git", "copy", "loop"))

    def test_times_leave_the_receipt_alone_and_stay_on_the_server(self):
        pairs = self.home / ".openchamber-nsh/land/pairs"
        pairs.mkdir()
        receipt = pairs / f"{(self.home / 'some-copy-pictures/complete').read_text()}.json"
        receipt.write_text("mine")
        done, asked = self.loop("some-copy", "pair", "look.mjs", "--timing", "--plays", "2")
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIn("no landing receipt", done.stdout)
        self.assertEqual((receipt.read_text(), [path.name for path in pairs.iterdir()]), ("mine", [receipt.name]))
        self.assertFalse([line for line in asked if " pictures " in line])

    def test_what_does_not_go_with_it_is_refused_at_once(self):
        for arguments, why in ((["--held"], "--held"), (["--sides", "react,nsh,tip"], "--sides"), (["--before", "old"], "--before"), (["--profile"], "--profile"), (["--on", "second"], "build server"),
                               (["--plays", "0"], "--plays"), (["--plays"], "--plays")):
            done, asked = self.loop("some-copy", "pair", "look.mjs", "--timing", *arguments)
            self.assertEqual((done.returncode, asked), (1, []), arguments)
            self.assertIn(why, done.stderr)


if __name__ == "__main__":
    unittest.main()
