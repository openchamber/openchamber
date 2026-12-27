import contextlib
from importlib.machinery import SourceFileLoader
import io
import json
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest import mock

sys.dont_write_bytecode = True
loop = SourceFileLoader("loop_client", str(Path(__file__).resolve().parents[1] / "loop")).load_module()


class Chance(unittest.TestCase):
    """`loop pair --chance`: how many plays prove that a defect which comes only sometimes is gone."""

    key = "the press"

    def setUp(self):
        self.enterContext(contextlib.redirect_stdout(io.StringIO()))
        home = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(mock.patch.dict(os.environ, {"HOME": str(home)}))
        self.land = home / ".openchamber-nsh/land"
        (self.land / "pairs").mkdir(parents=True)
        self.scenario = home / "race.mjs"
        self.scenario.write_text("")

    def series(self, before, nsh=lambda play: False, finishes=lambda play: True, tree="t", base="base", throws=False):
        """The exit code and the plays it took: B with the base beside the edit, E with the edit alone."""
        plays = []

        def run(command, **_):
            both, play = "--before" in command, len(plays) + 1
            plays.append("B" if both else "E")
            sides = ["react", "before", "nsh"] if both else ["react", "nsh"]
            lost = {"react": False, "before": before(play), "nsh": nsh(play)}
            shown = [None if throws else "sent" if not lost[side] else "lost" for side in sides]
            rows = [["race", "the label", [side for side in sides]], ["race", "ERROR", [lost[side] and "waited in vain" or None for side in sides]] if throws else ["race", "the press", shown]]
            if finishes(play):
                folder = self.land / ("broke" if throws and any(lost[side] for side in sides) else "pairs")
                folder.mkdir(exist_ok=True)
                (folder / f"{tree}.json").write_text(json.dumps({"sides": sides, "differences": rows, "motion": [["race", "the press", "react", "nsh", "same"]]}))
            return SimpleNamespace(returncode=0)
        with mock.patch.object(loop.subprocess, "run", run), mock.patch.object(loop, "git", return_value=base):
            return loop.chance("copy", self.scenario, self.key, [], tree), "".join(plays)

    def test_a_scenario_that_waits_in_vain_counts_as_failed(self):
        with mock.patch.object(self, "key", "waited in"):
            self.assertEqual(self.series(lambda play: play % 2, throws=True), (0, "BBBBB"))
            self.assertEqual(self.series(lambda play: play % 2, lambda play: play == 2, throws=True, tree="edited"), (1, "EE"))

    def test_what_a_play_says_about_the_line(self):
        def said(side, *lines, motion=(), key="the press"):
            rows = [["race", line, shown] for line, *shown in lines]
            return loop.failure({"sides": ["react", "before", "nsh"], "differences": rows, "motion": [["race", "the press", "react", "nsh", verdict] for verdict in motion]}, side, key)
        self.assertEqual(said("nsh"), "")
        self.assertEqual(said("nsh", ("the label", "a", "b", "b")), "", "another line")
        self.assertEqual(said("nsh", ("the press", "sent", "sent", "lost")), "lost")
        self.assertEqual(said("nsh", motion=["same"]), "")
        self.assertEqual(said("nsh", motion=["DIFF"]), "moved differently")
        self.assertIsNone(said("nsh", motion=["not measured"]))
        self.assertIsNone(said("nsh", ("page errors", "[1]", None, None)), "React itself")
        self.assertEqual(said("nsh", ("page errors", None, None, "[1]")), "[1]", "the edit breaks the page")
        waits = ("ERROR", None, "no label", None), ("the press", "sent", None, "sent")
        self.assertIsNone(said("before", *waits), "an error about something else")
        self.assertEqual(said("before", *waits, key="no label"), "no label")

    def test_a_rate_of_another_base_does_not_count(self):
        self.assertEqual(self.series(lambda play: True), (0, "BBB"))
        self.assertEqual(self.series(lambda play: True), (0, "E"))
        self.assertEqual(self.series(lambda play: True, base="moved"), (0, "BBB"))

    def test_the_number_of_plays_comes_from_the_rate(self):
        self.assertEqual([loop.needed(*rate) for rate in ((3, 3), (3, 6), (3, 15), (3, 30))], [1, 5, 14, 29])

    def test_a_defect_that_always_comes_needs_no_series(self):
        self.assertEqual(self.series(lambda play: True), (0, "BBB"))

    def test_it_plays_the_edit_as_often_as_the_rate_needs_and_remembers_the_rate(self):
        self.assertEqual(self.series(lambda play: play % 5 == 0), (0, "B" * 15))
        self.scenario.write_text("other steps")
        self.assertEqual(self.series(lambda play: play in (1, 2, 6)), (0, "BBBBBB"))
        self.assertEqual(self.series(lambda play: False, tree="edited"), (0, "EEEEE"))

    def test_it_stops_at_the_first_failure_with_the_edit(self):
        self.assertEqual(self.series(lambda play: play % 2, lambda play: play == 4), (1, "BBBB"))

    def test_what_is_too_rare_or_does_not_finish_proves_nothing(self):
        self.assertEqual(self.series(lambda play: play == 9), (1, "B" * 30))
        self.assertEqual(self.series(lambda play: True, finishes=lambda play: play < 2), (1, "BBBB"))


if __name__ == "__main__":
    unittest.main()
