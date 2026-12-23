import json
import subprocess
from types import SimpleNamespace
import unittest
from unittest import mock

import test_ownkit
from baseline import borrow
from test_replay import loop


class FindingsTests(unittest.TestCase):
    def test_only_what_failed_is_shown(self):
        test_ownkit.OwnKit.setUp(self)
        found = test_ownkit.worker(self.root / "kit").findings("""▶ type-check
no type errors
▶ lint
ui lint:   ! rule(old): an old warning
ui lint:   1 | its code
ui lint:   x rule(new): an error
ui lint:   2 | broken
ui lint:   ! rule(old): another warning
▶ ratchet
  no-comments: 2 → 3 (grew in a.ts)
▶ file size
  No file over the limit grew.
✗ Failed: lint, ratchet
""")
        self.assertEqual(found, ["ui lint:   x rule(new): an error", "ui lint:   2 | broken", "▶ ratchet", "  no-comments: 2 → 3 (grew in a.ts)", "✗ Failed: lint, ratchet"])


    def test_a_lint_failure_without_a_cross_is_shown_in_its_own_words(self):
        test_ownkit.OwnKit.setUp(self)
        found = test_ownkit.worker(self.root / "kit").findings("""▶ lint
web lint:   ! rule(old): an old warning
web lint:   1 | its code
web lint: server/a.js: server and CLI code is TypeScript
▶ file size
  No file over the limit grew.
✗ Failed: lint
""")
        self.assertIn("web lint: server/a.js: server and CLI code is TypeScript", found)
        self.assertNotIn("web lint:   1 | its code", found)


class BaseTests(unittest.TestCase):
    """A place on an older tip than the newest."""

    def setUp(self):
        test_ownkit.OwnKit.setUp(self)
        self.w = test_ownkit.worker(self.root / "kit")
        self.repo = self.w.LAND / "repo"
        self.repo.mkdir()
        self.git("init", "-q")
        self.tips = []
        for path in ("first.ts", "mine.ts", "other.ts", "packages/nsh/ext/a.rs"):
            (self.repo / path).parent.mkdir(parents=True, exist_ok=True)
            (self.repo / path).write_text("x")
            self.git("add", ".")
            self.git("commit", "-qm", path)
            self.tips.append(self.git("rev-parse", "HEAD"))
            tip = self.w.TIPS / self.tips[-1]
            tip.mkdir(parents=True)
            (tip / "tip.json").write_text(json.dumps(dict(tree=self.git("rev-parse", "HEAD^{tree}"))))
        self.newest(3)
        (self.root / "test-results").mkdir()
        self.w.Place.mount = lambda place: None

    def git(self, *arguments):
        return subprocess.check_output(["git", "-c", "user.name=t", "-c", "user.email=t@t", *arguments], cwd=self.repo).decode().strip()

    def newest(self, number):
        (self.w.TIPS / "current").write_text(self.tips[number])

    def open(self, name="chat", base=None, changes=()):
        place = self.w.open_place(name, base)
        (place.folder / "changes.json").write_text(json.dumps(list(changes)))
        return place

    def test_a_place_stays_on_its_tip_when_another_change_lands(self):
        for name in ("chat", "chat_ownkit"):
            self.newest(0)
            self.open(name)
            self.newest(3)
            self.assertEqual(self.open(name).read()["tip"], self.tips[0])

    def test_a_new_place_starts_under_the_copys_own_commit(self):
        self.assertEqual(self.open("old", self.tips[1]).read()["tip"], self.tips[1])
        for name, base in (("none", None), ("unsealed", "a" * 40), ("odd", "../current")):
            self.assertEqual(self.open(name, base).read()["tip"], self.tips[3])

    def test_an_interrupted_transfer_still_stops(self):
        self.open().save(copying=True)
        with self.assertRaisesRegex(SystemExit, "interrupted transfer"):
            self.open()

    def test_a_place_pins_its_tip(self):
        self.open("old", self.tips[1])
        with mock.patch.object(self.w.subprocess, "run") as run:
            self.w.prune_tips(self.tips[3])
        self.assertEqual({call.args[0][-1] for call in run.call_args_list}, {str(self.w.TIPS / f".gone-{self.tips[n]}") for n in (0, 2)})

    def test_the_line_counts_landings_and_names_shared_files(self):
        self.assertIsNone(self.w.behind(self.open("new")))
        line = self.w.behind(self.open("old", self.tips[0], ["mine.ts", "elsewhere.ts"]))
        self.assertIn("3 landings behind", line)
        self.assertIn("1 of the files you edited: mine.ts.", line)
        self.assertIn("1 landing behind", line := self.w.behind(self.open("close", self.tips[2], ["mine.ts"])))
        self.assertIn("None of them changed a file you edited", line)

    def test_a_rewritten_branch_or_a_git_failure_does_not_stop_the_command(self):
        place = self.open("old", self.tips[1])
        self.git("checkout", "-q", "--orphan", "rewritten")
        self.git("commit", "-qm", "rewritten")
        (self.w.TIPS / "current").write_text(self.git("rev-parse", "HEAD"))
        self.assertIn("not an ancestor", self.w.behind(place))
        self.git("checkout", "-q", "--detach", self.tips[0])
        self.git("commit", "-q", "--allow-empty", "-m", "beside")
        (self.w.TIPS / "current").write_text(self.git("rev-parse", "HEAD"))
        self.assertIn("not an ancestor", self.w.behind(place))
        (self.w.TIPS / "current").write_text("c" * 40)
        self.assertIn("unknown: git ended with 128", self.w.behind(place))
        (self.w.TIPS / self.tips[1] / "skipped").touch()
        with mock.patch.object(self.w, "landed", side_effect=subprocess.CalledProcessError(128, "git")):
            self.assertIsNone(self.w.nearest_record(place, self.tips[1]))

    def test_only_a_tip_without_a_record_borrows_the_nearest_one(self):
        place, tip = self.open("old", self.tips[2]), self.tips[2]
        for number in (0, 1):
            self.w.baseline(self.tips[number]).touch()
        self.assertIsNone(self.w.nearest_record(place, tip))
        for state in ("record.json", "skipped"):
            (self.w.TIPS / tip / state).touch()
            self.assertEqual(self.w.nearest_record(place, tip), dict(commit=self.tips[1], changes=["other.ts"]))
            if state == "record.json":
                (self.w.TIPS / tip / state).unlink()
        self.w.baseline(tip).touch()
        self.assertIsNone(self.w.nearest_record(place, tip))

    def test_the_client_asks_for_the_base_of_the_copy_and_the_queue_for_the_newest(self):
        for name, wanted in (("chat", ["start", "b" * 40]), ("pair_" + "0" * 32, ["start", "b" * 40]), ("replay_" + "0" * 32, ["start"])):
            asked = []
            with mock.patch.object(loop, "git", return_value=str(self.root)), mock.patch.object(loop, "base_of", return_value="b" * 40), \
                    mock.patch.object(loop, "call", side_effect=lambda name, arguments, **_: asked.append(arguments) or SimpleNamespace(returncode=1)), \
                    self.assertRaises(SystemExit):
                loop.send(name, self.root, ["show"], version="t")
            self.assertEqual(asked, [wanted])


class BorrowTests(unittest.TestCase):
    """What a record of an older commit says on a tip that has none."""

    def row(self, *deps):
        return dict(results=[dict(name="press", status="Passed", failure=None)], deps=list(deps))

    def borrow(self, landed, changes, files=("a", "b", "c")):
        recorded = {"a": self.row("a.ts"), "b": self.row("b.ts"), "c": self.row("c.ts"), "gone": self.row("a.ts")}
        rows, reached, unknown = borrow(set(files), recorded, set(landed), set(changes))
        return set(rows), reached, unknown

    def test_only_files_that_the_landings_left_alone_are_compared(self):
        self.assertEqual(self.borrow(["b.ts"], ["a.ts"]), ({"a", "c"}, {"a", "b"}, {"b"}))

    def test_landed_rust_makes_everything_unknown_and_selects_nothing_more(self):
        self.assertEqual(self.borrow(["packages/nsh/ext/a.rs"], ["a.ts"]), (set(), {"a"}, {"a", "b", "c"}))

    def test_a_test_from_a_landing_is_unknown_and_the_authors_own_is_not(self):
        self.assertEqual(self.borrow(["landed"], ["mine"], ("a", "landed", "mine")), ({"a"}, {"landed", "mine"}, {"landed"}))


if __name__ == "__main__":
    unittest.main()
