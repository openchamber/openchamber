"""python3 -B tools/nsh-lab/loop/tests/test_host.py: what Cargo made in a place fits the Rust the place has now.

The gap is a file changed inside `loop sh` with its old time kept; see `needs_cargo`."""

import contextlib
import io
import json
import os
import subprocess
import tarfile
import unittest
from unittest import mock

import test_ownkit

FILE = "packages/nsh/ext/openchamber-native/src/lib.rs"


class Place:
    """Cargo and the test runner, reduced to which Rust the things they used were made from."""

    name, unit = "a-copy", "nsh-loop-a-copy"

    def __init__(self, folder, worker):
        self.folder, self.worker, self.rust, self.used, self.cargo, self.state = folder, worker, "tip", None, 0, {"tip": "0" * 40}
        (self.folder / "changes.json").write_text("[]")

    def trim(self):
        return 0

    def read(self):
        return self.state

    def save(self, **more):
        self.state.update(json.loads(json.dumps(more)))

    def made(self, paths):
        """Everything one command reads has to come from the same Rust."""
        return {own.read_text() if (own := self.folder / "files" / path).exists() else "tip" for path in paths}

    def make(self, paths):
        self.cargo += 1
        for path in paths:
            own = self.folder / "files" / path
            own.parent.mkdir(parents=True, exist_ok=True)
            own.write_text(self.rust)

    def run(self, command, *_, **__):
        if "tests/run.py" in command and not command.startswith("test -f"):
            self.used = self.made(self.worker.TEST_HOST)
        elif "tsc" in command:
            self.used = self.made(self.worker.DECLARATIONS)
        return 0

    def quiet(self, name, *_, **__):
        self.make({"check": [*self.worker.DECLARATIONS, self.worker.DESCRIPTION], "host": self.worker.TEST_HOST}[name])
        return 0


class HostTests(unittest.TestCase):
    def setUp(self):
        test_ownkit.OwnKit.setUp(self)
        self.worker = worker = test_ownkit.worker(self.root / "kit")
        folder = self.root / "work/a-copy"
        folder.mkdir()
        self.place, self.output = Place(folder, worker), io.StringIO()
        for patch in (mock.patch.object(worker, "rust_of", lambda place: place.rust), mock.patch.object(worker, "tip_rust", lambda place: "tip"),
                      mock.patch.object(worker.build, "free_memory", lambda: 20), mock.patch.object(worker.shutil, "disk_usage", lambda _: mock.Mock(free=2**40)),
                      contextlib.redirect_stdout(self.output)):
            patch.__enter__()
            self.addCleanup(patch.__exit__, None, None, None)

    def test(self, file="tests/ui/button.test.tsx"):
        self.assertEqual(self.worker.test(self.place, [file]), 0)

    def types(self):
        self.assertEqual(self.worker.types(self.place), 0)

    def test_edit_take_back_and_edit_again(self):
        for command in (self.test, self.types):
            for rust in ("tip", "edited", "tip", "tip", "other", "edited", "tip"):
                self.place.rust = rust
                command()
                self.assertEqual(self.place.used, {rust})

    def test_types_and_tests_do_not_wait_for_what_the_other_made(self):
        for first, second in ((self.test, self.types), (self.types, self.test)):
            self.place.rust = "edited"
            first()
            self.place.rust, self.place.cargo = "tip", 0
            second()
            self.assertEqual((self.place.used, self.place.cargo), ({"tip"}, 0))
            test_ownkit.shutil.rmtree(self.place.folder / "files")

    def test_the_page_is_bundled_with_the_exports_it_has(self):
        def bundled():
            self.place.cargo = 0
            self.worker.fit_description(self.place)
            return self.place.made([self.worker.DESCRIPTION]), self.place.cargo
        self.assertEqual(bundled(), ({"tip"}, 0))
        self.place.rust = "edited"
        self.types()
        self.assertEqual(bundled(), ({"edited"}, 0))
        self.place.rust = "tip"
        self.assertEqual(bundled(), ({"tip"}, 1))
        self.assertEqual(bundled(), ({"tip"}, 0))
        # Somebody ran NSH in `loop sh`.
        made = self.place.folder / "files" / self.worker.DESCRIPTION
        before = made.stat().st_mtime_ns
        made.write_text("other")
        os.utime(made, ns=(before + 10**9, before + 10**9))  # Right after the build both can get the same time from the clock.
        self.assertEqual(bundled(), ({"tip"}, 1))

    def test_a_host_that_failed_to_link_leaves_no_description_behind(self):
        self.place.rust = "edited"
        self.place.make(self.worker.TEST_HOST[1:])
        self.place.rust = "tip"
        self.test()
        self.assertEqual(self.place.used, {"tip"})

    def test_a_place_without_rust_edits_never_waits_for_cargo(self):
        self.test()
        self.types()
        self.assertEqual(self.place.cargo, 0)

    def test_the_page_is_said_to_be_old_also_after_a_test_of_packages_ui(self):
        self.test("packages/ui/src/a.test.tsx")
        self.assertNotIn("old Rust", self.output.getvalue())
        self.place.rust = "edited"
        self.test("packages/ui/src/a.test.tsx")
        self.assertIn("The page still has the old Rust", self.output.getvalue())

    def test_a_file_from_the_author_is_newer_than_anything_made_here(self):
        repo, sent = self.place.folder / "files/repo", io.BytesIO()
        (repo / FILE).parent.mkdir(parents=True)
        (repo / FILE).write_text("edited")
        host = self.place.folder / "host"
        host.write_text("made from the edit")
        request = dict(before="a", after="b", tip="0" * 40, changes=[FILE], gone=[])
        with tarfile.open(fileobj=sent, mode="w") as tar:
            for name, text in (("request.json", json.dumps(request)), ("complete", "b"), (f"files/{FILE}", "tip")):
                info = tarfile.TarInfo(name)
                info.size, info.mtime = len(text), 10**9  # The author's own time, years before the host.
                tar.addfile(info, io.BytesIO(text.encode()))
        sent.seek(0)
        place = mock.Mock(folder=self.place.folder, read=lambda: dict(tree="a", tip="0" * 40))
        place.quiet = lambda _, command: subprocess.run(["bash", "-c", command.replace("xargs -0r", "xargs -0").replace("--ignore-times", "-I")], cwd=repo, check=True)
        extract = tarfile.TarFile.extractall
        with mock.patch.object(self.worker.sys, "stdin", mock.Mock(buffer=sent)), mock.patch.object(self.worker, "prepare"), \
                mock.patch.object(tarfile.TarFile, "extractall", lambda tar, path, **_: extract(tar, path)):
            self.worker.take(place)
        self.assertEqual((repo / FILE).read_text(), "tip")
        self.assertGreaterEqual((repo / FILE).stat().st_mtime, int(host.stat().st_mtime))


if __name__ == "__main__":
    unittest.main()
