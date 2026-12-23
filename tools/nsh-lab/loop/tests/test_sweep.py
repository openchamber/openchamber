"""python3 -B tools/nsh-lab/loop/tests/test_sweep.py"""

import collections
import contextlib
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

FOLDER = tempfile.TemporaryDirectory()
os.environ.update(LOOP_WORK=FOLDER.name, LOOP_REPO=FOLDER.name)
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import captures
import sweep


def sample(unit, scheme, height=20):
    return dict(source="react", unit=unit, scheme=scheme, scale=2, root=dict(width=9.5), nodes=[dict(testID="row", bounds=dict(height=height))])


def both(unit):
    return "".join(f"read  {unit} {scheme}: 1 elements in 1.0s\n" for scheme in captures.SCHEMES)


class SweepTests(unittest.TestCase):
    def setUp(self):
        sweep.OUT.mkdir(exist_ok=True)
        sweep.RESULTS.unlink(missing_ok=True)
        (sweep.OUT.parent / "state.json").write_text('{"tree": "now"}')
        self.lines = {(unit, scheme): json.dumps(sample(unit, scheme)) for unit in "abc" for scheme in captures.SCHEMES}

    def collect(self, log, units="abc", stopped=None, broken=None, heights=()):
        reader = object.__new__(sweep.Reader)
        reader.folder, reader.full, reader.units, reader.log = sweep.OUT, False, list(units), sweep.OUT / "log"
        reader.log.write_text(log)
        for unit in units:
            for scheme in captures.SCHEMES:
                (sweep.OUT / f"{unit}.{scheme}.json").write_text(json.dumps(sample(unit, scheme, dict(heights).get(unit, 20))))
        return reader.collect(self.lines, stopped, collections.Counter() if broken is None else broken)

    def test_a_read_unit_is_the_same_or_differs_and_a_failure_keeps_its_reason(self):
        self.assertEqual(self.collect(both("a") + both("b") + "FAILED c: it did not render\n    no provider\n", heights={"b": 24}), 3)
        rows = sweep.done()
        self.assertEqual([rows[unit]["schemes"]["dark"]["kind"] for unit in "ab"], ["same", "diff"])
        self.assertEqual(rows["b"]["schemes"]["dark"]["differences"], ["row bounds.height: 20 -> 24"])
        self.assertEqual(rows["c"]["failed"], "it did not render\n    no provider")

    def test_a_stop_is_not_the_fault_of_the_unit_it_hit(self):
        self.assertEqual(self.collect("FAILED a: no provider\n" + both("b") + "FAILED c: Chrome is gone\n", stopped="24 GiB"), 2)
        self.assertEqual(set(sweep.done()), {"a", "b"})

    def test_half_a_unit_is_read_again(self):
        self.assertEqual(self.collect("read  a dark: 1 elements in 1.0s\n", units="a"), 0)
        self.assertEqual(sweep.done(), {})

    def test_a_closed_chrome_counts_only_the_third_time(self):
        broken = collections.Counter()
        self.assertEqual([self.collect("FAILED a: CDP connection closed\n", units="a", broken=broken) for _ in range(3)], [0, 0, 1])

    def test_a_dead_chrome_is_the_fault_of_the_first_unit_only_and_a_stop_of_none(self):
        log = both("a") + "".join(f"FAILED {unit}: CDP connection closed\n" for unit in "bcd")
        broken = collections.Counter()
        for _ in range(3):
            self.collect(log, units="abcd", broken=broken, stopped="24 GiB")
        self.assertEqual((set(sweep.done()), sum(broken.values())), ({"a"}, 0))
        for _ in range(3):
            self.collect(log, units="abcd", broken=broken)
        self.assertEqual((set(sweep.done()), dict(broken)), ({"a", "b"}, {"b": 3}))

    def test_the_report_names_what_differs_and_what_is_from_other_sources(self):
        self.collect(both("a") + both("b") + "FAILED c: no provider\n", heights={"b": 24})
        (sweep.OUT.parent / "state.json").write_text('{"tree": "later"}')
        said = io.StringIO()
        with contextlib.redirect_stdout(said):
            sweep.report()
        self.assertIn("3 read, 1 differ, 1 failed, 3 read from other sources", said.getvalue())
        self.assertIn("DIFF   b: 1 differences", said.getvalue())
        self.assertIn("FAILED c: no provider", said.getvalue())

    def test_again_forgets_only_the_named_units(self):
        self.collect(both("a") + both("b") + both("c"))
        lines = {key: value + "\n" for key, value in self.lines.items()}
        with mock.patch.object(sys, "argv", ["sweep.py", "--again", "b"]), mock.patch.object(captures, "read", return_value=lines), \
                mock.patch.object(sweep, "watches", return_value=0), mock.patch.object(sweep, "busy", side_effect=KeyboardInterrupt), contextlib.redirect_stdout(io.StringIO()):
            self.assertRaises(KeyboardInterrupt, sweep.main)
        self.assertEqual(set(sweep.done()), {"a", "c"})


if __name__ == "__main__":
    unittest.main()
