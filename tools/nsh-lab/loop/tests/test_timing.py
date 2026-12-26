import contextlib
import hashlib
import io
import json
import shutil
import subprocess
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import test_ownkit

TIP = "a" * 40
APP = {"wasm": "nsh.aa.wasm", "runtime": "./nsh.1111111111.js", "code": "app.js", "chunks": {}, "sides": {}, "assets": {"src/a.svg": "assets/a.svg"}, "nativeExports": {"engine": ["draw"]}}
PAGE = f'<script id="nsh-app">{json.dumps(APP)}</script><script id="nsh-fetch">["nsh.aa.wasm"]</script><link href="./nsh.1111111111.js">'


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

    def runtime(self, commit=TIP):
        """What the queue is to keep beside its package."""
        kept = self.w.LAND / "builds" / commit / "engine.wasm.zst"
        kept.parent.mkdir(parents=True, exist_ok=True)
        kept.write_text("names")
        return kept

    def test_a_seal_keeps_the_names_beside_the_page_and_does_without(self):
        self.package()
        self.assertFalse([file for file in self.sealed()[0] if "engine" in file])
        kept = self.runtime()
        files, said = self.sealed()
        self.assertEqual((said, [file for file in files if "engine" in file]), ("", ["symbols/engine.wasm.zst"]))
        kept.unlink()
        kept.mkdir()  # As good as unreadable.
        with patch.object(self.w.Path, "is_file", lambda path: path == kept or path.exists() and not path.is_dir()):
            files, said = self.sealed()
        self.assertEqual([file for file in files if "engine" in file], [])
        self.assertIn("timed/nsh.aa.wasm", files, "the package has nothing to do with it")
        self.assertIn("runtime was not kept", said)

    def test_tips_share_equal_names(self):
        self.package()
        self.runtime()
        self.sealed("last")
        self.sealed("next")
        last, following = (self.w.TIPS / tip / "symbols/engine.wasm.zst" for tip in ("last", "next"))
        self.assertFalse(following.samefile(last))
        self.w.share(self.w.TIPS / "last", self.w.TIPS / "next")
        self.assertTrue(following.samefile(last))

    def test_a_place_reads_the_tips_names_then_takes_the_queues(self):
        self.assertIsNone(self.w.kept_runtime(self.of_place))
        kept = self.runtime()
        own = self.w.kept_runtime(self.of_place)
        self.assertEqual(own, self.of_place.folder / "symbols/engine.wasm.zst")
        kept.unlink()
        self.assertEqual(self.w.kept_runtime(self.of_place).read_text(), "names", "the queue may delete its own")
        shutil.rmtree(own.parent)
        tips = self.w.TIPS / TIP / "symbols/engine.wasm.zst"
        tips.parent.mkdir(parents=True)
        tips.write_text("names")
        self.assertEqual(self.w.kept_runtime(self.of_place), tips)

    listed = []
    shows, has = None, hashlib.sha256(b"mine").hexdigest()

    def time(self, rust="tip", package=True, paused=None, uses=None, arguments=("--timing",), played=("react", "nsh"), stands=None):
        """The real command around made-up servers. Returns its code, what it did and what it said."""
        w, did, said = self.w, [], io.StringIO()
        self.listed = []
        if package:
            self.package()

        def quiet(place, name, command, *_):
            if name == "gates":
                (place.folder / "logs").mkdir(exist_ok=True)
                (place.folder / "logs/gates.log").write_text(json.dumps({"entry": [], "chunks": {}}))
                return
            if name == "early":
                self.listed.append(w.Path(command.split()[-1]).name)
                return
            did.append(name)
            made = w.Path(command.split()[-1])
            made.mkdir(parents=True)
            (made / "bundle.json").write_text(json.dumps(dict(chunks=[], entryChunks=[], nativeExports=uses or {}, watchFiles=[])))
            (made / "bundle.js").write_text("")

        def run(place, command, **_):
            if "prepack.mjs" in command:
                self.assertIn("--timing", arguments)
                self.assertNotIn("play", did)
                return 0
            did.append("play" if "play.mjs" in command else command.split("/out/look ")[1])
            self.assertNotIn("--engine", command)
            out = place.folder / "out/look"
            shutil.rmtree(out, ignore_errors=True)
            out.mkdir(parents=True)
            for side in played:
                (out / f"one.{side}.cpuprofile").touch()
            return 0
        with contextlib.ExitStack() as patches, contextlib.redirect_stdout(said):
            patches.enter_context(patch.object(w.Place, "inside", lambda _, *command: ["echo", "CARGO_PROFILE_WEB_OPT_LEVEL=7" if command[0] == "cat" else json.dumps(w.engine_sources(self.mine))]))
            patches.enter_context(patch.object(w, "landed_sources", lambda tip: w.engine_sources(self.root / tip)))
            for target, name, value in ((w, "rust_of", lambda _: rust), (w, "tip_rust", lambda _: "tip"), (w, "stop_unit", lambda *_: None), (w, "fit_description", lambda _: None),
                                        (w, "wait_for_memory", lambda *_: did.append("wait")), (w, "start_stands", stands or (lambda _, sides, page="site": did.append((*sides, page)))), (w, "stands_ready", lambda *_: None), (w.line, "no_result", lambda *_: paused),
                                        (w, "hashes_of", lambda _, assets: {asset: self.has for asset in assets}),
                                        (w, "landed", w.landed if stands else lambda *_: "export CARGO_PROFILE_WEB_OPT_LEVEL=1\n"), (w.Place, "quiet", quiet), (w, "show", self.shows or (lambda *_, **__: did.append("show"))), (w, "quick_engines", lambda *_: ({"nsh": "site"}, "nsh: Engine nsh.bb.wasm, 9.0 MB, opt-level 0")),
                                        (w.Place, "run", run)):
                patches.enter_context(patch.object(target, name, value))
            code = w.pair(self.of_place, ["look.mjs", *arguments])
        return code, did, said.getvalue()

    def test_the_page_is_the_package_with_the_authors_code(self):
        code, did, said = self.time()
        self.assertEqual((code, did), (0, ["wait", ("react", "nsh", "timed"), "bundle", "play"]))
        self.assertEqual(self.listed, ["timed"], "the page lists the start of the author's code")
        app = self.w.page_app(self.of_place.folder / "timed")
        self.assertEqual(app["wasm"], "nsh.aa.wasm")
        self.assertRegex(app["code"], r"^r[0-9a-f]{11}/bundle\.js$")
        digest = hashlib.sha256(b"engine").hexdigest()
        self.assertEqual({key: json.loads((self.of_place.folder / "timing.json").read_text())[key] for key in ("file", "sha256", "level")}, dict(file="nsh.aa.wasm", sha256=digest, level="1"))
        for part in ("nsh.aa.wasm", digest, "opt-level 1"):
            self.assertIn(part, said)
        self.assertNotIn("shown", self.of_place.read(), "an ordinary pair still bundles its own page")
        self.assertEqual(self.time()[1], ["wait", ("react", "nsh", "timed"), "play"], "the same files are not bundled again")

    def compiled(self, page=PAGE, scripts="2222222222"):
        """The loop's own pages: the tip's, and this place's with other JavaScript of the engine."""
        for folder, text, name in ((self.w.TIPS / TIP, PAGE, "1111111111"), (self.of_place.folder, page.replace("1111111111", scripts), scripts)):
            site = folder / "site"
            (site / f"browser.{name}").mkdir(parents=True, exist_ok=True)
            (site / "index.html").write_text(text)
            (site / f"nsh.{name}.js").write_text(f'import "./browser.{name}/values.js"')
            (site / f"browser.{name}/values.js").write_text(name)
        self.of_place.save(rust="mine")
        self.sources({"web/nsh.js": "+mine"})

    def sources(self, patched, **files):
        """The patches of the tip, and of this place with these changes."""
        w, trees = self.w, []
        base = {"src/lib.rs": "+fn draw()", "web/nsh.js": "+landed"}
        for tree, lines in ((self.root / TIP, base), (self.root / "mine", {**base, **patched})):
            package = tree / "packages/nsh"
            for name, text in {"nsh.json": "", "scripts/nsh": "level 1", "scripts/nsh-patches.sh": "", "nsh-rust.lock": "", "patches/nsh/series": "one.patch\n",
                               "patches/nsh/one.patch": "".join(f"diff --git a/{x} b/{x}\nindex {len(line)}\n--- a/crates/nsh-platform-web/{x}\n+++ b/crates/nsh-platform-web/{x}\n@@ -1 +1 @@\n{line}\n"
                                                                for x, line in lines.items()), **(files if tree.name == "mine" else {})}.items():
                (package / name).parent.mkdir(parents=True, exist_ok=True)
                (package / name).write_text(text)
            trees.append(tree)
        self.mine = trees[1]

    def test_only_a_change_of_the_engines_scripts_can_do_without_an_optimizer(self):
        """The loop's two pages are the same in each of these, so only the sources tell."""
        self.compiled()
        rust, script = "crates/nsh-platform-web/src/lib.rs", "crates/nsh-platform-web/web/nsh.js"
        for patched, files, why in (({"src/lib.rs": "+#[inline(never)] fn draw()"}, {}, rust), ({}, {"scripts/nsh": "level 2"}, "scripts/nsh"),
                                    ({"src/new.rs": "+fn more()"}, {}, "new.rs"), ({"src/shared.js": "+compiled in"}, {}, "shared.js"), ({}, {"ext/app/lib.rs": "ours"}, "ext/app/lib.rs"),
                                    ({"web/nsh.js": "+a\nrename from x"}, {}, "no line shows")):
            self.sources({"web/nsh.js": "+mine", **patched}, **files)
            code, did, said = self.time(rust="mine")
            self.assertEqual((code, did), (2, []), why)
            self.assertIn(why, said)
            self.assertNotIn(script, said)
            shutil.rmtree(self.mine)
        self.sources({"web/nsh.js": "+mine"}, **{"patches/nsh/series": "one.patch\ngone.patch\n"})
        self.assertIn("gone.patch is missing", self.time(rust="mine")[2])
        self.sources({"web/nsh.js": "+mine"}, **{"patches/nsh/series": "one.patch"})
        self.assertIn(rust, self.time(rust="mine")[2], "the shell does not read a last line without its end")
        self.sources({"src/lib.rs": "+fn draw()\r"})
        self.assertIn(rust, self.time(rust="mine")[2])
        one = "--- a/crates/nsh-platform-web/{0}\n+++ b/crates/nsh-platform-web/{0}\n@@ -1 +1 @@\n{1}\n"
        self.sources({}, **{"patches/nsh/series": "b.patch\na.patch\n", "patches/nsh/a.patch": one.format("src/lib.rs", "+fn draw()"), "patches/nsh/b.patch": one.format("web/nsh.js", "+mine"),
                            "patches/nsh/unused.patch": "x"})
        self.assertEqual(self.time(rust="mine")[0], 0, "the same Rust in another patch")

    def test_the_sources_of_a_landed_commit_come_from_the_landings_clone(self):
        self.sources({})
        repo = self.w.LAND / "repo"
        shutil.copytree(self.mine, repo, dirs_exist_ok=True)
        for name in ("nsh/ext/lib.rs", "nsh/ext/openchamber-native/src/catalogs.rs", "nsh/tools/i18n/catalog.mjs", "nsh/tools/i18n/codegen.mjs", "ui/src/lib/i18n/messages/en.ts"):
            (repo / "packages" / name).parent.mkdir(parents=True, exist_ok=True)
            (repo / "packages" / name).write_text("ours")
        for command in (["init", "-q"], ["add", "."], ["-c", "user.name=a", "-c", "user.email=a@b", "commit", "-qm", "landed"]):
            subprocess.run(["git", "-C", str(repo), *command], check=True)
        head = subprocess.check_output(["git", "-C", str(repo), "rev-parse", "HEAD"], text=True).strip()
        expected = self.w.engine_sources(repo)
        (repo / "packages/nsh/ext/lib.rs").write_text("a round has another commit there")
        self.assertEqual(self.w.landed_sources(head), expected)
        self.assertIn("ext/lib.rs", expected)
        for name in ("nsh/tools/i18n/codegen.mjs", "ui/src/lib/i18n/messages/en.ts"):
            before = self.w.engine_sources(repo)
            (repo / "packages" / name).write_text("another text")
            self.assertNotEqual(self.w.engine_sources(repo), before, f"{name} makes the English texts, which are compiled in")

    def test_the_engines_own_javascript_goes_into_the_package(self):
        for option in ("--timing", "--profile"):
            self.runtime()
            self.compiled()
            code, did, said = self.time(rust="mine", arguments=(option,))
            self.assertEqual((code, did[:2]), (0, ["wait", ("react", "nsh", "timed")]), said)
            self.assertIn("JavaScript is this copy's own: nsh.2222222222.js", said)
            self.assertNotIn("UNOPTIMIZED", said)
            site = self.of_place.folder / "timed"
            self.assertEqual((self.w.page_app(site)["runtime"], self.w.page_app(site)["wasm"]), ("./nsh.2222222222.js", "nsh.aa.wasm"))
            self.assertIn('<link href="./nsh.2222222222.js">', (site / "index.html").read_text())
            self.assertEqual((site / "browser.2222222222/values.js").read_text(), "2222222222")
        self.compiled(scripts="3333333333")
        self.of_place.save(tree="second edit")
        self.assertIn("nsh.3333333333.js", self.time(rust="mine")[2])
        self.assertEqual(self.w.page_app(site)["runtime"], "./nsh.3333333333.js")
        self.of_place.save(tree="edited back")
        self.assertNotIn("copy's own", self.time()[2])
        self.assertEqual(self.w.page_app(site)["runtime"], "./nsh.1111111111.js")

    def ahead(self, rust, name="nsh.cc.wasm"):
        """What `land engine` leaves for this Rust."""
        kept = self.w.LAND / "engines" / f"{len(list((self.w.LAND / 'engines').glob('*'))):064x}"
        (kept / "timed").mkdir(parents=True)
        (kept / "timed/index.html").write_text(PAGE.replace("nsh.aa.wasm", name))
        (kept / "timed" / name).write_text(name)
        (kept / "timed/app.js").write_text("")
        for file, text in {"rust.json": json.dumps(rust), "engine.wasm.zst": f"names of {name}", "description.json": "{}", "assets.json": json.dumps({"src/a.svg": hashlib.sha256(b"mine").hexdigest()})}.items():
            (kept / file).write_text(text)
        return kept

    def test_rust_that_did_not_land_is_timed_on_the_engine_that_the_queue_compiled_for_it(self):
        self.compiled()
        one, two = {"ext/lib.rs": "one"}, {"ext/lib.rs": "two"}
        place, folder = self.of_place, self.of_place.folder
        self.sources({"src/lib.rs": "+fn faster()"})
        code, did, said = self.time(rust=self.w.rust_digest(one))
        self.assertEqual((code, did, "land engine in this copy" in said), (2, [], True), said)
        self.ahead(two, name="nsh.dd.wasm")
        kept = self.ahead(one)
        picture = folder / "files/repo/packages/nsh/src/a.svg"
        picture.parent.mkdir(parents=True)
        picture.write_text("mine")
        for option in ("--timing", "--profile"):
            code, did, said = self.time(rust=self.w.rust_digest(one), arguments=(option,))
            self.assertEqual((code, did[:2], "show" in did), (0, ["wait", ("react", "nsh", "timed")], False), said)
            self.assertIn("compiled for the Rust of this copy", said)
            self.assertIn("nsh.cc.wasm", said)
            self.assertIn("opt-level 7", said, "as this copy sets it")
            for wrong in ("NOT IN THESE TIMES", "JavaScript is this copy's own", "UNOPTIMIZED"):
                self.assertNotIn(wrong, said)
            self.assertEqual((folder / "symbols/engine.wasm.zst").read_text(), "names of nsh.cc.wasm")
            shutil.rmtree(kept, ignore_errors=True)  # The queue needs it no more, and the place has its own.
        picture.write_text("edited since")
        self.assertIn("src/a.svg", self.time(rust=self.w.rust_digest(one))[2])
        self.assertIn("nsh.dd.wasm", self.time(rust=self.w.rust_digest(two))[2], "other Rust, other engine")
        self.assertIn("nsh.aa.wasm", self.time()[2], "edited back")
        self.assertFalse((folder / "symbols").exists())
        self.assertEqual(place.read()["package"], "tip")

    def test_the_release_engine_plays_only_with_its_own_rust_and_the_queues_comes_back(self):
        self.compiled()
        place, asks, tips = self.of_place, ("--timing", "--engine", "release", "--plays", "10"), {"ext/lib.rs": "tips"}
        self.assertIn("there is no release engine yet", self.time(arguments=asks)[2])
        self.ahead({"ext/lib.rs": "other"}, name="nsh.ee.wasm")

        def built(rust, name):
            made = self.ahead(rust, name=name)
            (made / "commit").write_text("c" * 40 + "\\n")
            shutil.rmtree(self.w.RELEASE, ignore_errors=True)
            self.w.RELEASE.parent.mkdir(exist_ok=True)
            made.rename(self.w.RELEASE)
        built({"ext/lib.rs": "older"}, "nsh.ff.wasm")
        code, did, said = self.time(arguments=asks)
        self.assertEqual((code, did), (2, []), said)
        self.assertIn(f"git checkout -q --detach {'c' * 40}", said)
        built(tips, "nsh.ff.wasm")
        code, did, said = self.time(rust=self.w.rust_digest(tips), arguments=asks)
        self.assertEqual((code, "play" in did), (0, True), said)
        self.assertIn("NSH is the release engine", said)
        self.assertRegex(said, "nsh.ff.wasm, .* MB, opt-level z, with link-time")
        self.assertNotIn("NOT IN THESE TIMES", said)
        with patch.object(self, "has", "of another landing"):
            self.assertIn("older version: src/a.svg", self.time(rust=self.w.rust_digest(tips), arguments=asks)[2], "nobody edited it here")
        with patch.object(self.w.shutil, "copytree", side_effect=FileNotFoundError):
            self.of_place.save(package="tip")
            self.assertIn("could not be copied", self.time(rust=self.w.rust_digest(tips), arguments=asks)[2])
        built(tips, "nsh.gg.wasm")
        self.assertIn("nsh.gg.wasm", self.time(rust=self.w.rust_digest(tips), arguments=asks)[2], "built again")
        shutil.rmtree(self.w.RELEASE)
        self.assertIn("nsh.gg.wasm", self.time(rust=self.w.rust_digest(tips), arguments=asks)[2], "the place has its own")
        self.assertIn("nsh.aa.wasm, 0.0 MB, opt-level 1", self.time()[2], "the queue's again")
        self.assertEqual(place.read()["package"], "tip")

    def landings(self, engines):
        """A landing for each of these engines, the oldest first, and the queue's package of it unless that is None."""
        repo = self.w.LAND / "repo"
        git = ["git", "-C", str(repo), "-c", "user.name=a", "-c", "user.email=a@b"]
        subprocess.run(["git", "init", "-q", str(repo)], check=True)
        commits = []
        for number, engine in enumerate(engines):
            subprocess.run([*git, "commit", "-q", "--allow-empty", "-m", f"landing {number}"], check=True)
            commits.append(subprocess.check_output([*git, "rev-parse", "HEAD"], text=True).strip())
            if engine:
                site = self.package(commits[-1]) / self.w.APP
                (site / "index.html").write_text(PAGE.replace("nsh.aa.wasm", engine))
                (site / engine).write_text(engine)
                listed = [path for path in site.rglob("*") if path.is_file()]
                (site.parent / "web-files.sha256").write_text("".join(f"{hashlib.sha256(path.read_bytes()).hexdigest()}  ./{path.relative_to(site)}\n" for path in listed))
        self.w.TIPS.mkdir(parents=True, exist_ok=True)
        (self.w.TIPS / "current").write_text(commits[-1])
        return commits

    def test_the_packages_on_both_sides_of_new_rust_stay(self):
        for_day = patch.object(self.w, "KEPT_HOURS", 0)
        for_day.start()
        self.addCleanup(for_day.stop)
        w, commits = self.w, self.landings(["nsh.1.wasm", "nsh.1.wasm", None, "nsh.2.wasm", "nsh.2.wasm", "nsh.2.wasm", "nsh.3.wasm"])
        kept = lambda: [commits.index(path.name) for path in sorted(w.LANDINGS.iterdir(), key=lambda path: commits.index(path.name))]
        # One of them is only in a base any more.
        shutil.copytree(w.LAND / "builds" / commits[1] / w.APP, w.TIPS / commits[1] / "timed")
        shutil.rmtree(w.LAND / "builds" / commits[1])
        w.keep_landings(commits[-1])
        self.assertEqual(kept(), [1, 3, 5, 6])
        shutil.rmtree(w.LAND / "builds")
        shutil.rmtree(w.TIPS / commits[1])
        w.keep_landings(commits[-1])
        self.assertEqual(kept(), [1, 3, 5, 6], "the queue and the bases may delete theirs")
        with patch.object(w, "KEPT_LANDINGS", 2):
            w.keep_landings(commits[-1])
        self.assertEqual(kept(), [5, 6])

    def disk(self, free):
        return patch.object(self.w.shutil, "disk_usage", lambda _: SimpleNamespace(free=free * 2**30))

    def test_every_package_of_the_last_day_stays_and_the_one_before_them(self):
        w, commits = self.w, self.landings(["nsh.1.wasm"] * 6)
        asked, hours = w.landed, [60, 40, 30, 20, 5, 0]
        def dated(*words):
            if words[0] != "log":
                return asked(*words)
            return "".join(f"{commit} {int(time.time() - age * 3600)}\n" for commit, age in reversed(list(zip(commits, hours))))
        with patch.object(w, "landed", side_effect=dated), self.disk(100):
            w.keep_landings(commits[-1])
        kept = sorted(w.LANDINGS.iterdir(), key=lambda path: commits.index(path.name))
        self.assertEqual([commits.index(path.name) for path in kept], [2, 3, 4, 5])
        self.assertEqual({(path / "nsh.1.wasm").stat().st_nlink for path in kept}, {4}, "one file on the disk")
        played = self.of_place.folder / "played"
        self.assertTrue(w.landed_package(commits[3], played))
        self.assertEqual((played / "nsh.1.wasm").stat().st_nlink, 1, "whoever plays one has a copy")

    def test_the_packages_on_both_sides_of_a_new_start_stay(self):
        for_day = patch.object(self.w, "KEPT_HOURS", 0)
        for_day.start()
        self.addCleanup(for_day.stop)
        w, commits = self.w, self.landings(["nsh.1.wasm"] * 5)
        asked = w.landed
        with patch.object(w, "landed", side_effect=lambda *words: "start.patch" if words[:3] == ("diff", "--name-only", commits[2]) else asked(*words)):
            w.keep_landings(commits[-1])
        self.assertEqual(sorted(commits.index(path.name) for path in w.LANDINGS.iterdir()), [2, 3])
        for name in w.STARTS:
            self.assertTrue(list(self.w.Path(__file__).resolve().parents[4].glob(name)), f"{name} is not in the repository any more")

    def test_a_seal_goes_on_without_the_packages(self):
        w, commits = self.w, self.landings(["nsh.1.wasm"])
        # A seal goes on without them. A rehearsal, whose kit may never land, does not touch them.
        for rehearsal, fails in ((False, None), (False, subprocess.CalledProcessError(1, "git")), (True, None)):
            said, done = io.StringIO(), []
            how = dict(make_tip=lambda *_: None, publish_tip=lambda *_: done.append("published"), mirror=lambda: None)
            with patch.multiple(w, **how), patch.object(w, "keep_landings", side_effect=fails or (lambda commit: done.append(commit))), contextlib.redirect_stdout(said), contextlib.redirect_stderr(said):
                (w.rehearse if rehearsal else w.seal)("a" * 40)
            self.assertEqual(done, [] if rehearsal else ([] if fails else ["a" * 40]) + ["published"])
            self.assertEqual("were not kept for pair --timing --before" in said.getvalue(), bool(fails))

    def test_packages_stay_though_their_seal_waits_is_skipped_or_fails(self):
        w, commits = self.w, self.landings(["nsh.1.wasm", "nsh.1.wasm", "nsh.2.wasm"])
        (w.ROOT / "desired").write_text(commits[2])
        roomy = self.disk(100)
        roomy.start()
        self.addCleanup(roomy.stop)
        w.seal(commits[1])  # A newer one landed meanwhile, so this makes no tip.
        self.assertEqual({path.name for path in w.LANDINGS.iterdir()}, set(commits), "the newest is not deleted by an older seal")
        shutil.rmtree(w.LAND / "builds")
        with patch.object(w, "make_tip", side_effect=OSError("no room")), self.assertRaises(OSError):
            w.seal(commits[2])
        self.assertEqual({path.name for path in w.LANDINGS.iterdir()}, set(commits))
        with self.disk(49):
            w.keep_landed(commits[2])
        self.assertEqual({path.name for path in w.LANDINGS.iterdir()}, set(commits[1:]), "only those around the new engine when the disk is short")

    def test_two_landings_are_timed_each_on_its_own_engine(self):
        w, commits = self.w, self.landings(["nsh.1.wasm", None, None, "nsh.2.wasm"])
        def timed(before, after):
            engines = {}
            def stands(place, sides, page):
                engines.update({side: w.page_app(w.Path(path))["wasm"] for side, path in json.loads(w.pages_command(place, {}, "out", page)[2])["sites"].items() if side in sides})
            with patch.object(w, "stands_ready", lambda *_: None):
                code, did, said = self.time(package=False, arguments=("--timing", "--before", before, "--after", after, "--plays", "2"), stands=stands)
            return code, did, said, engines
        code, did, said, engines = timed(commits[1], commits[2])
        self.assertEqual((code, did, engines), (0, ["wait", "play"], {"before": "nsh.1.wasm", "nsh": "nsh.2.wasm"}), said)
        self.assertIn("Between them landed 3:", said, "the nearest that have a package")
        self.assertIn(f"NOT THE PACKAGE YOU ASKED FOR: {commits[1][:10]} has none here. It landed together with others, or its 24 hours are over. before is the nearest one, {commits[0][:10]}", said)
        self.assertNotIn("NOT THE PACKAGE", timed(commits[0], commits[3])[2])
        asked = json.loads((self.of_place.folder / "timing.json").read_text())
        self.assertEqual((asked["file"], asked["before"]["file"]), ("nsh.2.wasm", "nsh.1.wasm"))
        self.assertEqual([path.name for path in self.of_place.folder.glob("timed-*")], [])
        for before, after, why in ((commits[3], commits[0], "has to be older"), ("b" * 40, commits[3], "not among the landings")):
            code, did, said, _ = timed(before, after)
            self.assertEqual((code, did, why in said), (2, [], True), said)
        shutil.rmtree(w.LAND / "builds" / commits[0])
        self.assertIn(f"nobody has the package of {commits[1][:10]}", timed(commits[1], commits[2])[2])

    def test_the_release_engine_plays_beside_the_queues_and_beside_the_one_before_it(self):
        w, commits = self.w, self.landings(["nsh.1.wasm", "nsh.1.wasm"])

        def timed(*more):
            engines = {}

            def stands(place, sides, page):
                engines.update({side: w.page_app(w.Path(path))["wasm"] for side, path in json.loads(w.pages_command(place, {}, "out", page)[2])["sites"].items() if side in sides})
            arguments = ["look.mjs", "--timing", "--release", *more]
            code, did, said = self.time(package=False, arguments=tuple(arguments[1:]), stands=stands)
            return code, did, said, engines
        self.assertIn("no release engine yet", timed()[2])

        def built(folder, engine, commit):
            made = self.ahead({}, name=engine)
            (made / "commit").write_text(commit + "\n")
            shutil.rmtree(folder, ignore_errors=True)
            folder.parent.mkdir(exist_ok=True)
            made.rename(folder)
        built(w.RELEASE, "nsh.r2.wasm", commits[0])
        code, did, said, engines = timed()
        self.assertEqual((code, did, engines), (0, ["wait", "play"], {"before": "nsh.1.wasm", "nsh": "nsh.r2.wasm"}), said)
        self.assertIn("1 landings behind", said)
        self.assertEqual(json.loads((self.of_place.folder / "timing.json").read_text())["names"], {"before": "queue", "nsh": "release"})
        self.assertIn("no release engine before this one", timed("previous")[2])
        built(w.RELEASE_BEFORE, "nsh.r1.wasm", commits[0])
        self.assertEqual(timed("previous")[3], {"before": "nsh.r1.wasm", "nsh": "nsh.r2.wasm"})
        # The queue's own is gone, and release.sh kept one.
        shutil.rmtree(w.LAND / "builds")
        self.assertIn("no package of the queue any more", timed()[2])
        shutil.copytree(w.RELEASE_BEFORE / "timed", w.RELEASE / "queue")
        self.assertEqual(timed()[3], {"before": "nsh.r1.wasm", "nsh": "nsh.r2.wasm"})

    def test_an_engine_that_goes_away_while_it_is_copied_is_none(self):
        kept = self.ahead({"ext/lib.rs": "one"})
        with patch.object(self.w.shutil, "copytree", side_effect=FileNotFoundError):
            self.assertFalse(self.w.take_engine(self.of_place, self.w.rust_digest({"ext/lib.rs": "one"})))
        self.assertEqual([path.name for path in self.of_place.folder.iterdir() if path.name.startswith(".engine")], [])
        self.assertTrue(kept.exists())

    def test_another_compiled_engine_or_page_is_refused(self):
        for page, why in ((PAGE.replace("nsh.aa.wasm", "nsh.bb.wasm"), "other parts of the engine"), (PAGE + "<b>", "the page around the engine")):
            self.compiled(page)
            code, did, said = self.time(rust="mine")
            self.assertEqual((code, did), (2, []))
            self.assertIn(why, said)

    def test_the_engine_is_compiled_first_and_only_if_it_has_to_be(self):
        self.compiled()
        self.assertNotIn("show", self.time(rust="mine")[1])
        self.of_place.save(rust=None)  # A compile that was cut short.
        self.assertEqual(self.time(rust="mine")[1][0], "show", "before it waits for the memory of a pair")

        def show(*_, **__):
            raise SystemExit(1)
        with patch.object(self, "shows", show):
            for option in ("--timing", "--profile"):
                self.assertEqual(self.time(rust="mine", arguments=(option,))[:2], (self.w.UNBUILT, []))

    def test_a_profile_plays_on_the_queues_engine_with_its_names(self):
        self.runtime()
        self.of_place.save(shown="other")
        code, did, said = self.time(arguments=("--profile",), uses={"engine": ["blur"]})
        folder = self.of_place.folder
        self.assertEqual((code, did), (0, ["wait", ("react", "nsh", "timed"), "bundle", "play", f"{folder}/symbols/engine.wasm.zst nsh={folder}/timed"]))
        self.assertEqual(said.count("Engine nsh.aa.wasm, 0.0 MB, opt-level 1"), 2, "before the play and beside the results")
        self.assertIn("NOT IN THESE TIMES", said)
        self.assertNotIn("UNOPTIMIZED", said)
        self.assertNotIn("compile fast", said)
        self.assertEqual(self.of_place.read()["shown"], "other", "an ordinary pair still bundles its own page")

    def test_a_profile_on_the_loops_own_engine_says_so_twice_and_why(self):
        self.runtime()
        self.compiled(PAGE.replace("nsh.aa.wasm", "nsh.bb.wasm"))
        (self.w.TIPS / "current").write_text("b" * 40)
        for more, why, page in ((dict(rust="mine"), "other parts of the engine", "show"), (dict(arguments=("--profile", "--sides", "react,nsh,tip")), "not tip", "show"),
                                (dict(package=False), "without the names of its functions.", "show")):
            shutil.rmtree(self.w.LAND / "builds" / TIP / self.w.APP, ignore_errors=True)
            (self.w.LAND / "builds" / TIP / "web-files.sha256").unlink(missing_ok=True)
            self.of_place.save(shown=None)
            code, did, said = self.time(**{"arguments": ("--profile",), **more})
            self.assertEqual((code, page in did, "bundle" in did), (0, True, False))
            self.assertTrue(did[-1].endswith("nsh-browser.wasm nsh=site"), did)
            first, results = said.split("nsh: Engine", 1)
            for part in (first, results):
                self.assertEqual(part.count("UNOPTIMIZED ENGINE"), 1)
                self.assertIn(why, part)
            self.assertIn("opt-level 0", results)
            self.assertNotIn("loop update", said, "the newest base has no names either")

    def test_the_results_name_only_engines_of_apps_that_played(self):
        out, said = self.of_place.folder / "out/look", io.StringIO()
        out.mkdir(parents=True)
        (out / "one.nsh.cpuprofile").touch()
        with patch.object(self.w.Place, "run", lambda *_, **__: 0), contextlib.redirect_stdout(said):
            self.w.name_profile(self.of_place, "look.mjs", "runtime", {"nsh": "site", "tip": "site"}, "why\nnsh: Engine a\ntip: Engine b\nend")
        self.assertEqual(said.getvalue(), "\nwhy\nnsh: Engine a\nend\n")

    def test_a_profile_with_a_pause_in_it_does_not_count(self):
        for names in (False, True):
            if names:
                self.runtime()
            else:
                (self.w.TIPS / "current").parent.mkdir(parents=True, exist_ok=True)
                (self.w.TIPS / "current").write_text(TIP)
            code, did, said = self.time(arguments=("--profile",), paused="it stood still")
            self.assertEqual((code, did[-1]), (self.w.KILLED, "play"), "nothing is named")
            self.assertIn("THIS PROFILE DOES NOT COUNT", said)
        self.assertEqual(self.time(arguments=(), paused="it stood still")[0], 0, "an ordinary pair goes on as before")

    def test_a_profile_does_without_a_package_that_cannot_be_copied(self):
        self.runtime()
        (self.w.TIPS / "current").parent.mkdir(parents=True, exist_ok=True)
        (self.w.TIPS / "current").write_text(TIP)

        def spoiled():
            (self.package() / self.w.APP / "nsh.aa.wasm").write_text("other")

        def full(_, target):
            target.write_text("na")
            raise OSError(28, "No space left on device")
        for package, copy, why in ((spoiled, shutil.copyfile, "nsh.aa.wasm is not what the queue verified"), (self.package, full, "No space left")):
            shutil.rmtree(self.of_place.folder / "symbols", ignore_errors=True)
            package()
            with patch.object(self.w.shutil, "copyfile", copy):
                code, did, said = self.time(arguments=("--profile",), package=False)
            self.assertEqual((code, did[0], did[2:4]), (0, "wait", ["show", "play"]))
            self.assertIn(why, said.split("nsh: Engine")[0])
            self.assertFalse([path.name for path in self.of_place.folder.iterdir() if path.name in (".timed", ".symbols", "timed")])

    def test_nothing_is_said_of_an_engine_that_did_not_run(self):
        self.runtime()
        for arguments, played in ((("--profile", "--sides", "react"), ("react",)), (("--profile", "--only", "typo"), ()), (("--profile",), ("react",))):
            said = self.time(arguments=arguments, played=played)[2]
            self.assertNotIn("NSH ran", said, arguments)
            self.assertNotIn("UNOPTIMIZED", said, arguments)
        self.assertIn("NSH ran", self.time(arguments=("--profile",))[2])

    def test_a_profile_without_names_asks_for_an_update_only_if_that_helps(self):
        self.package()
        self.compiled(PAGE.replace("nsh.aa.wasm", "nsh.bb.wasm"))
        newest = self.w.TIPS / ("b" * 40)
        for folder in ("timed", "symbols"):
            (newest / folder).mkdir(parents=True)
        (self.w.TIPS / "current").write_text("b" * 40)
        self.assertNotIn("loop update", self.time(arguments=("--profile",))[2])
        (newest / "symbols/engine.wasm.zst").write_text("names")
        self.assertIn("loop update", self.time(arguments=("--profile",))[2])
        self.assertNotIn("loop update", self.time(arguments=("--profile",), rust="mine")[2])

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

    def test_a_question_about_the_start_or_the_whole_time_plays_twenty_at_once(self):
        folder = self.of_place.folder / "scenario"
        folder.mkdir()
        (folder / "look.mjs").write_text('import { open } from "./steps.mjs"')
        (folder / "steps.mjs").write_text('await side.timed("open", open)')
        why = lambda *changed: self.w.asks_much(self.of_place, "look.mjs", changed)
        self.assertIsNone(why("packages/nsh/src/app/chat/view.tsx", "packages/nsh/tests/app/boot.test.ts"))
        for path in ("packages/nsh/AppContent.tsx", "packages/nsh/bundle.tsx", "packages/nsh/src/web/page/start/engine.ts", "packages/nsh/src/app/boot.ts", "packages/nsh/scripts/web-start.mjs", "packages/nsh/patches/nsh-compiler/0001-a.patch"):
            self.assertIn(path, why(path))
        self.assertNotIn("20 plays", self.time()[2])
        (folder / "steps.mjs").write_text("open()")
        self.assertIn("marks no step", why())
        asked, run = [], subprocess.list2cmdline
        with patch.object(self.w.shlex, "join", lambda words: asked.append(list(words)) or run(words)):
            self.assertIn("20 plays of each app, and a verdict from 18 on", self.time(package=False)[2])
            self.assertIn("4 plays of each app, and a verdict from 18 on", self.time(package=False, arguments=("--timing", "--plays", "4"))[2])
            (folder / "steps.mjs").write_text('await side.timed("open", open)')
            (self.of_place.folder / "changes.json").write_text(json.dumps({"packages/nsh/AppContent.tsx": "mine"}))
            self.assertIn("AppContent.tsx", self.time(package=False)[2])
        played = [words for words in asked if "--timing" in words]
        self.assertEqual([words[words.index("--plays"):] for words in played], [["--plays", "20", "--enough", "18"], ["--plays", "4", "--enough", "18"], ["--plays", "20", "--enough", "18"]])

    def test_a_look_without_a_verdict_takes_no_turn(self):
        turns = []
        with patch.object(self.w.line, "timing_turn", lambda place, scenario, plays, *_: turns.append(plays)):
            said = self.time(arguments=("--timing", "--plays", "7"))[2]
            self.assertEqual(turns, [])
            self.assertIn("7 plays give no verdict", said)
            self.assertNotIn("give no verdict", self.time(arguments=("--timing", "--plays", "8"))[2])
            folder = self.of_place.folder / "scenario"
            folder.mkdir()
            (folder / "look.mjs").write_text('scenarios = [{ name: "a" }, { name: "b" }]')
            self.assertIn("17 plays give no verdict", self.time(arguments=("--timing", "--plays", "17"))[2])
            self.time()
            self.time(arguments=("--timing", "--only", "a"))
        self.assertEqual(turns, [16, 80, 40])
        self.assertRegex((test_ownkit.LOOP / "timing.mjs").read_text(), rf"ENOUGH = {self.w.admission.ENOUGH_PLAYS}\n")

    def test_a_package_that_is_gone_is_refused_before_the_line(self):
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

    def test_landed_engines_are_asked_for_with_all_their_sides(self):
        copy = self.home / "some-copy"
        base = self.git(copy, "rev-parse", "HEAD")
        self.git(copy, "update-ref", "refs/remotes/origin/port/nsh", base)
        self.ssh.write_text(self.ssh.read_text().replace('*" tips here")', '*" tips"*)').replace('*" start")', '*" start"*)'))
        for given, sent in ((["--release"], "--release"), (["--release", "previous"], "--release previous"), (["--before", "HEAD", "--after", base], f"--before {base} --after {base}")):
            done, asked = self.loop("some-copy", "pair", "look.mjs", "--timing", *given)
            self.assertEqual(done.returncode, 0, done.stderr)
            [line] = [line for line in asked if " pair " in line]
            self.assertIn(f"--timing {sent} --sides react,before,nsh", line)

    def test_what_does_not_go_with_it_is_refused_at_once(self):
        for arguments, why in ((["--held"], "--held"), (["--sides", "react,nsh,tip"], "--sides"), (["--before", "old"], "--before takes a landed commit"), (["--after", "HEAD"], "--after goes with --before"), (["--before", "HEAD", "--engine", "release"], "--engine"), (["--profile"], "--profile"), (["--on", "second"], "build server"),
                               (["--release", "prev"], "only previous"), (["--release", "--before", "HEAD"], "--before"), (["--plays", "0"], "--plays"), (["--plays"], "--plays"), (["--revert", "0"], "--revert"), (["--revert"], "--revert"), (["--engine"], "only release"), (["--engine", "fast"], "only release"), (["--engine", "release", "--engine", "fast"], "only release")):
            done, asked = self.loop("some-copy", "pair", "look.mjs", "--timing", *arguments)
            self.assertEqual((done.returncode, asked), (1, []), arguments)
            self.assertIn(why, done.stderr)


class PartsOfTheEngine(unittest.TestCase):
    """What a page loads of the engine before each chunk."""

    def setUp(self):
        Timing.setUp(self)
        self.site = self.of_place.folder / "site"
        (self.site / "r2").mkdir(parents=True)
        (self.site / "r2/bundle.json").write_text(json.dumps({"chunks": ["Editor.js", "Chat.js"], "entryChunks": ["Chat.js"], "nativeExports": {}}))
        sides = {"nsh_part_editor": {"url": "editor.wasm", "gate": "nsh_part_editor"}, "nsh_part_menu": {"url": "menu.wasm", "gate": "nsh_part_menu"}, "shared-1": {"url": "shared.wasm"}}
        self.page = PAGE.replace(json.dumps(APP), json.dumps({**APP, "sides": sides, "chunkSides": {"Chat.js": ["nsh_part_editor"]}}))

    def published(self, gates):
        self.w.publish(self.site, self.page, "r2", gates)
        return self.w.page_app(self.site)

    def test_a_part_loads_before_the_chunk_that_needs_it_now(self):
        app = self.published({"entry": ["nsh_part_core"], "chunks": {"Editor.js": ["nsh_part_editor", "nsh_std_zlib"], "Other.js": ["nsh_std_zlib"]}})
        self.assertEqual(app["chunkSides"], {"Editor.js": ["nsh_part_editor"]}, "only what is not in the main module")
        self.assertNotIn("entrySides", app)

    def test_what_the_start_needs_now_loads_before_it(self):
        self.assertEqual(self.published({"entry": ["nsh_part_core", "nsh_part_menu"], "chunks": {}})["entrySides"], ["nsh_part_menu"])

    def test_a_bundle_with_the_chunks_of_the_base_keeps_its_map(self):
        self.assertEqual(self.published(None)["chunkSides"], {"Chat.js": ["nsh_part_editor"]})

    def test_a_part_that_the_engine_lacks_is_told(self):
        def name(text):
            return bytes([len(text)]) + text.encode()

        # A type section to skip, then the exports, with an index that takes two bytes.
        listed = b"\x02" + name("nsh_part_core") + b"\x00\x80\x01" + name("nsh_ui_set_app__New") + b"\x00\x01"
        (self.site / "nsh.aa.wasm").write_bytes(b"\0asm\1\0\0\0" + b"\x01\x02ab" + b"\x07" + bytes([len(listed)]) + listed)
        (self.site / "index.html").write_text(self.page)
        self.assertEqual(self.w.exports(self.site / "nsh.aa.wasm"), {"nsh_part_core", "nsh_ui_set_app__New"})
        own, said = {"entry": ["nsh_part_core", "nsh_ui_set_app__New"], "chunks": {"Chart.js": ["nsh_part_plot", "nsh_part_editor"]}}, io.StringIO()
        with patch.object(self.w, "gates_of", return_value=[own]), contextlib.redirect_stdout(said):
            self.assertEqual(self.w.gates_for(self.of_place, self.site, "r2"), own)
        self.assertIn("lacks nsh_part_plot, which Chart.js needs", said.getvalue())
        self.assertEqual(said.getvalue().count("lacks"), 1)


if __name__ == "__main__":
    unittest.main()
