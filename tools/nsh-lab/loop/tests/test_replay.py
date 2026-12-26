import ast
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
    """What `land replays` makes of a pair it plays again after the landing."""

    def passes(self, before, now, accepted="known", code=10, tree="t" * 40, quiet=True):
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
                    mock.patch.object(loop, "call", return_value=SimpleNamespace(stdout=packed.getvalue())), \
                    contextlib.redirect_stdout(io.StringIO()) if quiet else contextlib.nullcontext(), self.assertRaises(SystemExit) as stopped:
                loop.replay("t" * 40, "p" * 40, "replay_x", "server", proof)
        return stopped.exception.code == 0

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
        for before, now in (([], [NOTE]), ([NOTE], [other]), ([NOTE], [NOTE, other])):
            self.assertFalse(self.passes((before, []), (now, [moved("DIFF")])), (before, now))
        self.assertFalse(self.passes(([NOTE], []), ([NOTE], []), accepted=None))

    def test_an_accepted_difference_may_end(self):
        more = ["composer", "size", ['"1"', '"2"']]
        self.assertTrue(self.passes(([NOTE], []), ([], [])))
        self.assertTrue(self.passes(([more, NOTE], []), ([NOTE], [moved("DIFF")])))

    def test_an_accepted_difference_that_changed_is_named(self):
        said = io.StringIO()
        with contextlib.redirect_stdout(said):
            self.assertFalse(self.passes(([NOTE], []), ([["composer", "text", ['"a"', '"c"']]], []), quiet=False))
        self.assertIn("KNOWN, LOOKS DIFFERENT NOW  composer: text", said.getvalue())

    def test_no_program_of_the_lab_uses_one_name_for_two_things(self):
        # A second CHANGED in land.py took the place of the first, and changed looks were reported as pairs that never ended.
        lab = Path(__file__).resolve().parents[2]
        for path in (*sorted((lab / "land").glob("*.py")), *sorted((lab / "loop").glob("*.py")), lab / "land/build", lab / "loop/loop"):
            if path.name.endswith("_test.py"):
                continue
            names = []
            for part in ast.parse(path.read_text()).body:
                names += [part.name] if isinstance(part, (ast.FunctionDef, ast.ClassDef)) else \
                    [name.id for target in getattr(part, "targets", []) for name in ast.walk(target) if isinstance(name, ast.Name) and isinstance(name.ctx, ast.Store)]
            self.assertEqual([name for name in set(names) if names.count(name) > 1], [], path)

    def test_an_error_or_another_tree_never_passes(self):
        self.assertFalse(self.passes(([], []), ([], []), code=11))
        self.assertFalse(self.passes(([], []), ([], []), tree="u" * 40))
        self.assertTrue(self.passes(([], []), ([], []), code=0))

    def test_a_broken_scenario_differs_and_a_broken_machine_says_nothing(self):
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / "scenario").mkdir()
            (Path(folder) / "scenario/a.mjs").write_text("")
            proof = dict(pictures=folder, arguments=["a.mjs"])
            for code, ending in ((0, 0), (1, 1), (11, 10), (loop.STOPPED, loop.STOPPED), (loop.UNBUILT, loop.UNBUILT), (loop.KILLED, loop.KILLED), (75, 75), (255, 255)):
                with mock.patch.object(loop, "send", return_value=code), contextlib.redirect_stdout(io.StringIO()), self.assertRaises(SystemExit) as stopped:
                    loop.replay("t" * 40, "p" * 40, "replay_x", "server", proof)
                self.assertEqual(stopped.exception.code, ending)
            with mock.patch.object(loop, "has_room", return_value=False), mock.patch.object(loop, "send") as send, self.assertRaises(SystemExit) as stopped:
                loop.replay("t" * 40, "p" * 40, "replay_x", "second", proof)
            self.assertEqual((stopped.exception.code, send.called), (14, False))

    def test_a_replay_needs_only_what_differs_between_react_and_nsh(self):
        """The receipt also compared the old tip."""
        seen = [["a", "fill", ["1", "2", "1"]], ["a", "height", ["5", "5", "4"]], ["a", "gone", [None, "3", "3"]]]
        self.assertEqual(loop.between_react_and_nsh(seen, ["react", "nsh", "tip"]), [["a", "fill", ["1", "2"]], ["a", "gone", [None, "3"]]])
        self.assertEqual(loop.between_react_and_nsh([["a", "fill", ["2", "1", "1"]], ["a", "x", ["2", "1", "2"]]], ["nsh", "tip", "react"]), [["a", "fill", ["1", "2"]]])
        two = [["a", "fill", ["1", "2"]]]
        self.assertEqual(loop.between_react_and_nsh(two, ["react", "nsh"]), two)


if __name__ == "__main__":
    unittest.main()
