import contextlib
import json
import os
import shutil
import subprocess
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import test_ownkit

LAST, NEXT = "a" * 40, "b" * 40


class TipTests(unittest.TestCase):
    """Files that sealed tips share."""

    def setUp(self):
        test_ownkit.OwnKit.setUp(self)
        self.w = test_ownkit.worker(self.root / "kit")
        self.last, self.stage = self.w.TIPS / LAST, self.w.TIPS / f".{NEXT}"

    def put(self, tip, path, text, time=1000, mode=0o644):
        file = tip / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text)
        file.chmod(mode)
        os.utime(file, (time, time))
        return file

    def both(self, path, last=("same", 1000), new=("same", 2000)):
        return self.put(self.last, path, *last), self.put(self.stage, path, *new)

    def share(self):
        return self.w.share(self.last, self.stage)

    def test_an_equal_file_is_shared_with_the_older_time(self):
        old, new = self.both("files/repo/a.rs")
        self.assertGreater(self.share(), 0)
        self.assertTrue(new.samefile(old))
        self.assertEqual(new.stat().st_mtime, 1000)
        self.assertEqual([path.name for path in new.parent.iterdir()], ["a.rs"])
        self.assertEqual(self.share(), 0)

    def test_what_differs_keeps_its_own_file(self):
        pairs = [self.both("files/repo/text", ("aaaa", 1000), ("bbbb", 1000)), self.both("files/repo/mode", new=("same", 2000, 0o755)),
                 self.both("files/repo/newer", ("same", 3000), ("same", 2000)), self.both("files/repo/empty", ("", 1000), ("", 2000))]
        links = [self.stage / "files/repo/link", self.last / "files/repo/link"]
        for link in links:
            link.symlink_to("text")
        self.put(self.stage, "files/new/only-here", "x")
        times = [new.stat().st_mtime for _, new in pairs]
        self.assertEqual(self.share(), 0)
        self.assertEqual([new.samefile(old) for old, new in pairs], [False] * 4)
        self.assertEqual([new.stat().st_mtime for _, new in pairs], times)
        self.assertTrue(links[0].is_symlink())

    def test_a_tips_own_notes_and_cargos_output_stay_apart(self):
        apart = [self.both(path) for path in ("lock", "layers.json", "files/build/debug/dep", "files/target/debug/dep")]
        shared = [self.both(path) for path in ("site/build/a.js", "files/repo/build/a.js", "template/target/a.js")]
        self.share()
        self.assertEqual([new.samefile(old) for old, new in apart], [False] * 4)
        self.assertEqual([new.samefile(old) for old, new in shared], [True] * 3)

    def test_the_time_of_a_folder_stays(self):
        _, new = self.both("files/repo/a")
        os.utime(new.parent, (1500, 1500))
        self.share()
        self.assertEqual(new.parent.stat().st_mtime, 1500)

    def test_a_shared_file_outlives_the_older_tip(self):
        _, new = self.both("files/repo/a")
        self.share()
        shutil.rmtree(self.last)
        self.assertEqual((new.read_text(), new.stat().st_nlink), ("same", 1))

    def test_the_type_checkers_records_keep_their_own_time(self):
        old, new = self.both("files/repo/packages/ui/.tsbuild/build.tsbuildinfo")
        self.share()
        self.assertFalse(new.samefile(old))
        self.assertEqual(new.stat().st_mtime, 2000)

    def mounts(self, *folders):
        """The shell scripts that mount these places."""
        scripts = []
        for name, value in {"unit": lambda *command: scripts.append(command[command.index("-c") + 1]), "stop_unit": lambda *_: None, "wait_for": lambda *_: None}.items():
            setattr(self.w, name, value)
        for folder in folders:
            place = self.w.Place(folder, folder.name)
            folder.mkdir(parents=True, exist_ok=True)
            place.save(below=[])
            place.mount()
        return scripts

    def test_places_see_the_tips_read_only_and_a_seal_does_not(self):
        chat, own, seal = self.mounts(self.w.WORK / "chat", self.w.WORK / "chat_ownkit", self.stage)
        self.assertIn(f"remount,bind,ro {self.w.TIPS} ", chat)
        self.assertIn(f"remount,bind,ro {self.root} ", own)
        self.assertNotIn("remount", seal)

    def test_a_place_mounted_before_the_guard_is_mounted_again(self):
        chat = self.w.WORK / "chat"
        for guarded, times in ((True, 0), (False, 1)):
            stopped = []
            with patch.object(self.w.Place, "holder", lambda place: 1), patch.object(self.w.Place, "guarded", lambda place, guarded=guarded: guarded), \
                    patch.object(self.w.Place, "stop", lambda place, stopped=stopped: stopped.append(place.name)):
                self.assertEqual((len(self.mounts(chat)), stopped), (times, ["chat"] * times))
                self.assertEqual(self.w.unguarded(), ["chat"] * times)

    def seal(self, fail_while_sharing=False):
        """The real seal() around a made-up build. Returns what root was asked to do, in order."""
        w, stage, asked, real, popen = self.w, self.stage, [], subprocess.run, subprocess.Popen

        def run(command, **how):
            if command[0] == str(w.LAND / "build"):
                asked.append("build")
                self.put(stage, "files/repo/a.rs", "same", 2000)
                self.put(stage, f"out/{w.APP}/index.html", "page", 2000)
                (stage / "layers.json").write_text("[]")
            elif command[0] == "git":
                return subprocess.CompletedProcess(command, 1, b"tree")
            elif "--share" in command:
                asked.append(("share", (stage / "built").exists()))
                if fail_while_sharing:
                    w.share(self.last, stage)
                    raise KeyboardInterrupt
                w.share(*map(w.Path, command[command.index("--share") + 1:]))
            elif "chown" in command:
                asked.append(("chown", [w.Path(part).name for part in command[3:5]]))
            elif command[0] != "tar":
                return real([part for part in command if part not in ("sudo", "-n", "--one-file-system")], **how)
            return subprocess.CompletedProcess(command, 0)

        patches = []
        try:
            for target, name, value in ((w.subprocess, "run", run), (w.subprocess, "Popen", lambda command, *a, **how: SimpleNamespace(stdout=None) if "archive" in command else popen(command, *a, **how)), (w, "stop_unit", lambda *_: None),
                                        (w, "rust_of", lambda _: "rust"), (w, "has_runner", lambda _: False), (w, "schedule_record", lambda: None), (w.Place, "mount", lambda _: None),
                                        (w.Place, "stop", lambda _: None), (w.Place, "quiet", lambda place, name, *_: name == "template" and self.put(stage, "template/a.js", "chunk", 2000) and 0)):
                patches.append(patch.object(target, name, value))
                patches[-1].start()
            w.seal(NEXT)
        finally:
            for change in reversed(patches):
                change.stop()
        return asked

    def published(self):
        old = self.put(self.last, "files/repo/a.rs", "same")
        (self.w.TIPS / "current").write_text(LAST)
        (self.w.WORK / "keeps").mkdir(parents=True)
        (self.w.WORK / "keeps/state.json").write_text(json.dumps({"tip": LAST}))
        return old

    def test_a_seal_shares_last_and_leaves_no_way_to_go_on_in_its_stage(self):
        old = self.published()
        self.assertEqual(self.seal(), ["build", ("chown", ["site", "template"]), ("share", False)])
        self.assertTrue((self.w.TIPS / NEXT / "files/repo/a.rs").samefile(old))
        self.assertEqual((self.w.current_tip(), self.stage.exists()), (NEXT, False))

    def test_a_seal_that_died_while_sharing_starts_from_nothing(self):
        old = self.published()
        with patch.object(self.w.contextlib, "ExitStack", Killed), self.assertRaises(KeyboardInterrupt):
            self.seal(fail_while_sharing=True)
        self.assertTrue((self.stage / "files/repo/a.rs").samefile(old))
        self.assertEqual(self.seal()[0], "build")
        self.assertEqual((old.read_text(), old.stat().st_mtime), ("same", 1000))
        self.assertTrue((self.w.TIPS / NEXT / "files/repo/a.rs").samefile(old))

    def test_nothing_is_shared_while_an_older_mount_can_write_into_tips(self):
        old = self.published()
        with patch.object(self.w, "unguarded", lambda: ["chat"]):
            self.assertEqual(self.seal(), ["build", ("chown", ["site", "template"])])
        self.assertFalse((self.w.TIPS / NEXT / "files/repo/a.rs").samefile(old))

    def test_the_first_seal_of_a_server_has_nothing_to_share_with(self):
        self.assertEqual(self.seal(), ["build", ("chown", ["site", "template"])])
        self.assertEqual(self.w.current_tip(), NEXT)


class Killed(contextlib.ExitStack):
    """No cleanup, as after a power cut."""

    def __exit__(self, *_):
        return False


if __name__ == "__main__":
    unittest.main()
