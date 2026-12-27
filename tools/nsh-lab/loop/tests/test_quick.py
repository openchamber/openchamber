"""python3 -B tools/nsh-lab/loop/tests/test_quick.py"""

import contextlib
import json
import shlex
import shutil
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



class PairTests(unittest.TestCase):
    """What the apps answer is made up here. The verdict is the player's own in real life, and compares the same files."""
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = self.root = Path(folder.name)
        for name in quick.PLAYER:
            (root / name).write_text(name)
        (root / "place/scenario").mkdir(parents=True)
        (root / "tip").mkdir()
        (root / "tip/parts-key").write_text("react")
        (root / "place/scenario/a.mjs").write_text("steps")
        (root / "place/changes.json").write_text('["packages/nsh/a.ts"]')
        self.said, self.played, self.shown, self.lost = {"react": {}, "nsh": {}, "tip": {}}, [], [], 0
        self.state = {"tip": "tip", "tree": "mine"}
        self.place = SimpleNamespace(folder=root / "place", name="copy", read=lambda: self.state, run=self.run_player)
        self.w = SimpleNamespace(TIPS=root, KIT=root, WORK=root, ROOT=root, OWN=False, UNBUILT=13, KILLED=3, rust_waits=lambda place: False, rust_of=lambda place: 1, tip_rust=lambda place: 1, shlex=shlex, timed=lambda place: (),
                                 show=self.show, build=SimpleNamespace(write=lambda path, text: path.write_text(text), locked=lambda path: contextlib.nullcontext(True), SLOTS=root))
        for patch in (mock.patch.object(quick, "borrowed", self.borrowed), mock.patch.object(quick, "free_memory", lambda: 99)):
            patch.start()
            self.addCleanup(patch.stop)

    def show(self, place, **how):
        self.shown.append(how)
        self.state["shown"] = "mine"

    @contextlib.contextmanager
    def borrowed(self, *_):
        yield SimpleNamespace(place=self.place, fresh=lambda: True, runs=lambda: True, play=self.play)

    def play(self, site, scenario, options, sides, answers, output, tip):
        step, side = options[1], sides[0]
        self.played.append((step, side))
        self.assertEqual("--mouse" in options, step == "one")  # As in one play of the whole file.
        if self.lost:
            self.lost -= 1
            return 3
        said = self.said[side].get(step, "same")
        said = said.pop(0) if isinstance(said, list) else said
        (answers / side).mkdir()
        (answers / side / f"{step}.{side}.png").write_text(said)
        (answers / f"{side}.json").write_text(json.dumps({step: said}))
        return 11 if said == "ERROR" else 0

    def run_player(self, command, stdout=None, limits=()):
        words = shlex.split(command)[2:]
        if "--names" in words:
            stdout.write(b'[["one", true], ["two", false]]\n')
            return 0
        sides, answers = words[words.index("--sides") + 1].split(","), Path(words[words.index("--answers") + 1])
        heard = {side: json.loads((answers / f"{side}.json").read_text()) for side in sides}
        out = self.place.folder / "out/a"
        shutil.rmtree(out, ignore_errors=True)
        out.mkdir(parents=True)
        for picture in answers.glob("*/*.png"):
            shutil.copy(picture, out)
        steps = list(heard["react"])
        if any(heard[side][step] == "ERROR" for side in sides for step in steps):
            return 11
        differences = [[step, "fact", [heard[side][step] for side in sides]] for step in steps if len({heard[side][step] for side in sides}) > 1]
        (out / "pair.json").write_text(json.dumps({"sides": sides, "scenarios": steps, "differs": int(bool(differences)), "differences": differences, "motion": [], "arguments": words[:words.index("--verdict")]}))
        return 10 if differences else 0

    def compare(self, settle=True):
        self.played.clear()
        code = quick.compare(self.w, self.place, ["a.mjs", "--receipt", "x"], settle)
        path = self.place.folder / "out/a/pair.json"
        return code, json.loads(path.read_text()) if path.exists() else None

    def test_react_plays_each_step_once_for_everybody(self):
        code, proof = self.compare()
        self.assertEqual((code, sorted(self.played)), (0, [("one", "nsh"), ("one", "react"), ("two", "nsh"), ("two", "react")]))
        self.assertEqual((proof["scenarios"], proof["arguments"][1:], self.shown), (["one", "two"], ["--receipt", "x"], [{"pages": False, "proof": True}]))
        self.assertEqual((self.compare()[0], sorted(self.played)), (0, [("one", "nsh"), ("two", "nsh")]))

    def test_only_the_step_that_differs_plays_again_and_chance_goes_away(self):
        self.said["nsh"]["two"] = ["odd", "same"]
        code, proof = self.compare()
        self.assertEqual((code, proof["differs"], proof["differences"], proof["again"], proof["sides"]), (0, 0, [], ["two"], ["react", "nsh"]))
        self.assertEqual(sorted(self.played)[2:], [("two", "nsh"), ("two", "nsh"), ("two", "react"), ("two", "react"), ("two", "tip")])
        self.assertTrue((self.place.folder / "out/a/one.nsh.png").exists())

    def test_a_difference_that_stays_is_shown_beside_the_branch(self):
        self.said["nsh"]["two"] = "odd"
        code, proof = self.compare()
        self.assertEqual((code, proof["differences"], proof["sides"]), (10, [["two", "fact", ["same", "odd", "same"]]], ["react", "nsh", "tip"]))

    def test_an_author_sees_the_difference_as_it_is(self):
        self.said["nsh"]["two"] = "odd"
        code, proof = self.compare(settle=False)
        self.assertEqual((code, proof["sides"], len(self.played)), (10, ["react", "nsh"], 4))

    def test_a_step_that_the_branch_cannot_play_keeps_the_first_verdict(self):
        self.said["nsh"]["two"], self.said["tip"]["two"] = "odd", "ERROR"
        code, proof = self.compare()
        self.assertEqual((code, proof["alone"], proof["differences"]), (10, True, [["two", "fact", ["same", "odd"]]]))

    def test_a_failed_answer_of_react_is_shown_and_never_kept(self):
        self.said["react"]["one"] = ["ERROR", "same"]
        self.assertEqual(self.compare(), (11, None))
        self.assertEqual(self.compare()[0], 0)
        self.assertIn(("one", "react"), self.played)

    def test_a_server_that_went_away_costs_one_play_and_many_bring_the_old_way(self):
        self.lost = 1
        with mock.patch.object(quick, "LANES", 1):
            self.assertEqual(self.compare()[0], 0)
        self.lost = 99
        self.assertIsNone(self.compare()[0])

    def test_a_scenario_that_leaves_a_file_for_the_other_app_takes_servers_of_its_own(self):
        (self.root / "place/scenario/a.mjs").write_text("process.env.LOOP_WORK")
        self.assertEqual((self.compare()[0], self.played), (None, []))

    def test_an_edit_of_react_and_an_unlanded_kit_take_servers_of_their_own(self):
        for path in ("packages/ui/a.ts", "postcss.config.js"):
            (self.root / "place/changes.json").write_text(json.dumps([path]))
            self.assertIsNone(self.compare()[0], path)
        (self.root / "place/changes.json").write_text("[]")
        self.w.OWN = True
        self.assertIsNone(self.compare()[0])
        self.assertEqual(self.played, [])


if __name__ == "__main__":
    unittest.main()
