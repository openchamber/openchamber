import contextlib
from importlib.machinery import SourceFileLoader
import io
import json
from pathlib import Path
import sys
import tarfile
import tempfile
from types import SimpleNamespace
import unittest
from unittest import mock

sys.dont_write_bytecode = True
loop = SourceFileLoader("loop_client", str(Path(__file__).resolve().parents[1] / "loop")).load_module()
NOTE = ["composer", "text", ['"a"', '"b"']]


def moved(verdict, ms=160):
    return ["sideways", "open", "react", "nsh", verdict, [f"nsh 0 → 280 over {ms} ms"], "server load 9 on 16 cores"]


class Replay(unittest.TestCase):
    """What the landing queue makes of a comparison it plays again."""

    def passes(self, before, now, accepted="known", code=10, tree="t" * 40):
        """`before` and `now` are the differences and the motion of the receipt and of the replay."""
        packed = io.BytesIO()
        with tarfile.open(fileobj=packed, mode="w") as tar:
            data = json.dumps(dict(tree=tree, differences=now[0], motion=now[1])).encode()
            info = tarfile.TarInfo("./pair.json")
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / "scenario").mkdir()
            (Path(folder) / "scenario/a.mjs").write_text("")
            proof = dict(pictures=folder, arguments=["a.mjs"], differences=before[0], motion=before[1], accepted=accepted)
            with mock.patch.object(loop, "send", return_value=code), mock.patch.object(loop, "git", return_value=folder), \
                    mock.patch.object(loop, "call", return_value=SimpleNamespace(stdout=packed.getvalue())), contextlib.suppress(SystemExit):
                loop.replay("t" * 40, proof)
                return True
        return False

    def test_movement_rejects_nothing(self):
        for before in ([], [moved("same")], [moved("DIFF")], [moved("not measured")]):
            for now in ([moved("DIFF", 300)], [moved("not measured")]):
                self.assertTrue(self.passes(([], before), ([], now), accepted=None))
                self.assertTrue(self.passes(([NOTE], before), ([NOTE], now)))

    def test_a_receipt_from_before_kept_movement_among_the_differences(self):
        old = ["sideways", "open", "react", "nsh", ["the area itself x", "  react 8 → 280 over 267 ms"]]
        self.assertTrue(self.passes(([NOTE, old], []), ([NOTE], [moved("DIFF")])))
        self.assertFalse(self.passes(([old], []), ([NOTE], [])))

    def test_every_other_fact_has_to_be_equal(self):
        other = ["composer", "text", ['"a"', '"c"']]
        for before, now in (([], [NOTE]), ([NOTE], [other]), ([NOTE], []), ([NOTE], [NOTE, other])):
            self.assertFalse(self.passes((before, []), (now, [moved("DIFF")])), (before, now))
        self.assertFalse(self.passes(([NOTE], []), ([NOTE], []), accepted=None))

    def test_an_error_or_another_tree_never_passes(self):
        self.assertFalse(self.passes(([], []), ([], []), code=11))
        self.assertFalse(self.passes(([], []), ([], []), tree="u" * 40))
        self.assertTrue(self.passes(([], []), ([], []), code=0))

    def test_a_replay_killed_for_memory_runs_again_and_then_blames_the_worker(self):
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / "scenario").mkdir()
            (Path(folder) / "scenario/a.mjs").write_text("")
            for codes, ending in (([loop.KILLED, 0], None), ([loop.KILLED, loop.KILLED], 75), ([255], 255), ([75], 75), ([loop.UNBUILT], loop.UNBUILT), ([loop.STOPPED, 0], None), ([loop.STOPPED, loop.KILLED], 75),
                                  ([loop.KILLED, loop.STOPPED], "The server of the pages stopped"), ([loop.STOPPED, loop.STOPPED], "The server of the pages stopped")):
                with mock.patch.object(loop, "send", side_effect=codes), mock.patch.object(loop, "git", return_value=folder), \
                        mock.patch.object(loop, "call"), contextlib.redirect_stdout(io.StringIO()):
                    try:
                        loop.replay("t" * 40, dict(pictures=folder, arguments=["a.mjs"]))
                        found = None
                    except SystemExit as stopped:
                        found = stopped.code
                # A text ends with 1: the queue then splits the batch, or refuses the change when it is alone.
                self.assertEqual(found[:len(ending)] if isinstance(ending, str) else found, ending)

    def test_a_replay_needs_only_what_differs_between_react_and_nsh(self):
        """The receipt also compared the old tip."""
        seen = [["a", "fill", ["1", "2", "1"]], ["a", "height", ["5", "5", "4"]], ["a", "gone", [None, "3", "3"]]]
        self.assertEqual(loop.between_react_and_nsh(seen, ["react", "nsh", "tip"]), [["a", "fill", ["1", "2"]], ["a", "gone", [None, "3"]]])
        self.assertEqual(loop.between_react_and_nsh([["a", "fill", ["2", "1", "1"]], ["a", "x", ["2", "1", "2"]]], ["nsh", "tip", "react"]), [["a", "fill", ["1", "2"]]])
        two = [["a", "fill", ["1", "2"]]]
        self.assertEqual(loop.between_react_and_nsh(two, ["react", "nsh"]), two)


if __name__ == "__main__":
    unittest.main()
