"""python3 -B tools/nsh-lab/loop/tests/test_compare.py"""

import os
from pathlib import Path
import sys
import unittest

os.chdir(Path(__file__).resolve().parents[4])
sys.path.insert(0, str(Path(__file__).resolve().parent))
from compare import differences, report, units_of


def node(name, x, y, width, height, fill=None, **more):
    return {"testID": name, "bounds": dict(x=x, y=y, width=width, height=height), "background": fill, "effectiveOpacity": 1, "color": "#000000ff", "text": None,
            "font": dict(size=12, weight=400, lineHeight=17), **more}


def part(x, y, width, height, fill=None, **more):
    return {"count": 1, "box": dict(x=x, y=y, width=width, height=height), "style": dict(backgroundColor=fill, effectiveOpacity=1), "shown": True, "span": None, **more}


class Differences(unittest.TestCase):
    def test_every_wrong_part_is_named_in_one_go(self):
        react = [node("a", 0, 0, 100, 40, "#ffffffff"), node("b", 0, 40, 100, 20), node("c", 0, 60, 100, 20)]
        nsh = [part(0, 0, 100, 48, "#000000ff"), part(0, 48, 100, 24), {"count": 0}]
        self.assertEqual(differences(react, nsh), [("a", "height", "40", "48"), ("a", "fill", "#ffffffff", "#000000ff"), ("b", "height", "20", "24"), ("c", "part", "100 × 20", "not drawn")])

    def test_rounding_the_canvas_and_the_other_font_are_no_differences(self):
        react = [node("a", 0, 0, 300, 40.6, "#1a1a1a0a"), node("b", 100, 0, 80, 20), node("gone", 0, 0, 0, 0)]
        self.assertEqual(differences(react, [part(0, 0, 300, 40, "#2625210a"), part(104, 0, 84, 20), {"count": 0}]), [])

    def test_a_label_may_be_wider_in_the_other_font_and_a_panel_may_not(self):
        label = node("a", 0, 0, 100, 24, textBounds=dict(width=84))
        self.assertEqual(differences([label, node("b", 0, 30, 100, 24)], [part(0, 0, 116, 24), part(0, 30, 116, 24)]), [("b", "width", "100", "116")])

    def test_a_part_that_only_follows_another_is_not_named_again(self):
        react = [node("frame", 0, 0, 100, 100), *(node(name, 0, top, 50, 10) for name, top in (("a", 10), ("b", 30), ("c", 50)))]
        nsh = [part(0, 0, 100, 100), part(0, 10, 50, 10), part(0, 36, 50, 10), part(0, 56, 50, 10)]
        self.assertEqual(differences(react, nsh), [("b", "top in frame", "30", "36")])

    def test_text(self):
        span = dict(color="#000000ff", fontSize=14, fontWeight=500, lineHeight=17)
        react = [node("a", 0, 0, 50, 20, text="Save"), node("b", 0, 20, 50, 20, text="Close")]
        nsh = [part(0, 0, 50, 20, span=span), part(0, 20, 50, 20, shown=False)]
        self.assertEqual(differences(react, nsh), [("a", "text size", "12", "14"), ("a", "text weight", "400", "500"), ("b", "text", '"Close"', "not on screen")])

    def test_under_the_pointer(self):
        states = dict(states=dict(hover=dict(background="#eeeeeeff")))
        react = [node(name, 0, top, 50, 20, **states) for name, top in (("a", 0), ("b", 20), ("covered", 40))]
        self.assertEqual(differences(react, [part(0, top, 50, 20) for top in (0, 20, 40)], [None, "#eeeeee", "?"]), [("a", "fill under the pointer", "#eeeeeeff", "none")])

    def test_parts_that_react_names_alike_are_left_out(self):
        react = [node("a", 0, 0, 50, 20), node("a", 0, 20, 50, 30)]
        self.assertEqual(differences(react, [part(0, 0, 50, 90), part(0, 0, 50, 90)]), [])
        lines, _ = report("no-such-unit", dict(light=react, dark=react), {scheme: ([part(0, 0, 50, 90)] * 2, []) for scheme in ("light", "dark")})
        self.assertIn("Not compared: 2 parts without an id of their own in React's reading", lines)

    def test_both_themes_share_a_line(self):
        nodes = {scheme: [node("a", 0, 0, 50, 20)] for scheme in ("light", "dark")}
        lines, count = report("no-such-unit", nodes, {scheme: ([part(0, 0, 50, 30)], [None]) for scheme in nodes})
        self.assertEqual((count, len(lines)), (1, 3))
        self.assertEqual(lines[-1].split(), ["a", "height", "20", "30"])

    def test_the_units_of_a_test(self):
        self.assertEqual(units_of(["packages/nsh/tests/ui/parallel-composer-strip.test.tsx"]), ["parallel-composer-strip"])
        self.assertEqual(units_of(["tests/ui/publish-dialog.test.tsx"]), ["publish-dialog"])  # It opens the unit by a constant.
        self.assertEqual(units_of(["tests/none.test.ts"]), [])

    def test_a_part_without_an_area_has_no_fill(self):
        self.assertEqual(differences([node("a", 0, 0, 0, 48, "#fdfcfaff")], [part(0, 0, 0, 48)]), [])


if __name__ == "__main__":
    unittest.main()
