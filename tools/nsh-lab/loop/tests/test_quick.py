"""python3 -B tools/nsh-lab/loop/tests/test_quick.py"""

import json
from pathlib import Path
import sys
import tempfile
import time
from types import SimpleNamespace
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import quick


class QuickTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        for name in quick.PLAYER:
            (self.root / name).write_text(name)
        (self.root / "tip").mkdir()
        (self.root / "tip/parts-key").write_text("react")
        (self.root / "a.mjs").write_text('import { open } from "./shared.mjs"\n')
        (self.root / "shared.mjs").write_text("one")
        (self.root / "other.mjs").write_text("one")
        self.w = SimpleNamespace(TIPS=self.root, KIT=self.root, WORK=self.root, build=SimpleNamespace(write=lambda path, text: path.write_text(text)),
                                 Place=lambda folder, name: SimpleNamespace(folder=folder, unit=f"nsh-loop-{name}"))

    def key(self, *options):
        return quick.answer_key(self.w, "tip", self.root / "a.mjs", list(options))

    def test_reacts_answer_is_asked_again_only_when_something_it_depends_on_changed(self):
        first = self.key("--only", "x")
        self.assertNotEqual(self.key("--only", "y"), first)
        (self.root / "other.mjs").write_text("two")
        self.assertEqual(self.key("--only", "x"), first)
        for file in ("shared.mjs", "side.mjs", "tip/parts-key"):
            before = self.key("--only", "x")
            (self.root / file).write_text("two")
            self.assertNotEqual(self.key("--only", "x"), before, file)

    def test_a_server_that_was_given_back_is_fresh_only_after_it_began_anew(self):
        stage = quick.Stage(self.w, 1)
        stage.stand.mkdir(parents=True)
        stage.taken.touch()
        time.sleep(0.02)
        (stage.stand / "stand.json").write_text("{}")  # The play began the server anew itself.
        with mock.patch.object(quick.Stage, "runs", return_value=True):
            self.assertTrue(stage.fresh())
            time.sleep(0.02)
            stage.give_back()
            self.assertFalse(stage.fresh())
            time.sleep(0.02)
            (stage.stand / "stand.json").write_text("{}")
            self.assertTrue(stage.fresh())

    def test_loop_stop_finds_the_server_where_a_copy_plays(self):
        for number, author in ((1, "mine"), (2, "yours")):
            stage = quick.Stage(self.w, number)
            stage.place.folder.mkdir()
            stage.about.write_text(json.dumps({"author": author}))
        self.assertEqual(quick.played_for(self.w, "mine"), ["nsh-loop-stage_1_command"])


if __name__ == "__main__":
    unittest.main()
