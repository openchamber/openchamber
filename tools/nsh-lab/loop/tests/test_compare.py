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

    def test_a_button_that_sticks_out_of_its_field_has_a_place(self):
        react = [node("field", 16, 100, 560, 42), node("cancel", 12, 96, 20, 20)]
        self.assertEqual(differences(react, [part(16, 100, 560, 42), part(12, 96, 20, 20)]), [])
        self.assertEqual(differences(react, [part(16, 100, 560, 42), part(28, 134, 20, 20)]), [("cancel", "top in field", "-4", "34"), ("cancel", "left in field", "-4", "12")])

    def test_a_part_by_itself_is_placed_on_the_page(self):
        react = [node("trigger", 16, 16, 100, 20), node("menu", 16, 44, 200, 90), node("next", 16, 150, 100, 20)]
        self.assertEqual(differences(react, [part(16, 16, 100, 20), part(55, 40, 200, 90), part(16, 146, 100, 20)]),
                         [("menu", "left on the page", "16", "55"), ("menu", "space below trigger", "8", "4")])

    def test_no_place_is_skipped_without_a_word(self):
        react = [node("field", 0, 0, 100, 40), node("field", 0, 0, 100, 40), node("save", 60, 10, 20, 20)]
        unplaced = []
        self.assertEqual(differences(react, [{"count": 2}, {"count": 2}, part(0, 10, 20, 20)], (), [], unplaced), [])
        self.assertEqual(unplaced, ["save"])

    def test_a_shift_that_nobody_named_excuses_no_other_part(self):
        frame, drift = node("frame", 0, 0, 100, 400), 0.9
        rows = [node(f"row{number}", 0, 20 * number, 50, 10) for number in range(1, 5)]
        nsh = [part(0, 0, 100, 400), *(part(0, 20 * number + drift * number, 50, 10) for number in range(1, 5))]
        self.assertEqual([name for name, *_ in differences([frame, *rows], nsh)], ["row2", "row4"])
        unsure = []
        react = [node("frame", 0, 0, 600, 40), node("a", 500, 10.1, 20, 20), node("b", 20, 10.3, 20, 20)]
        self.assertEqual([row[0] for row in differences(react, [part(0, 0, 600, 40), part(530, 10, 20, 20), part(50, 10, 20, 20)], (), unsure)], ["b"])
        self.assertEqual(unsure, [(30, "a")])

    def test_a_scaled_part_keeps_its_middle(self):
        react = [node("field", 0, 0, 100, 40), node("cancel", 2.5, 2.5, 15, 15)]
        self.assertEqual([row[1] for row in differences(react, [part(0, 0, 100, 40), part(0, 0, 20, 20)])], ["height", "width"])

    def test_what_is_below_an_open_menu_is_not_blamed_for_it(self):
        react = [node("menu", 16, 44, 200, 90), node("next", 16, 150, 100, 20)]
        self.assertEqual([row[0] for row in differences(react, [part(16, 40, 200, 90), part(16, 150, 100, 20)])], ["menu"])

    def test_what_the_table_does_not_know_is_said_last(self):
        react = [node("row", 0, 0, 600, 20), node("save", 500, 0, 20, 20), node("one", 0, 40, 50, 20), node("two", 60, 40, 50, 20)]
        nsh = [part(0, 0, 600, 20), part(470, 0, 20, 20), part(0, 40, 50, 20), part(75, 40, 50, 20)]
        lines, count = report("no-such-unit", dict(light=react, dark=react), {scheme: (nsh, []) for scheme in ("light", "dark")})
        self.assertEqual(count, 0)
        self.assertIn("1 parts are further left (-) or right than in React", lines[-2])
        self.assertIn("save -30 px", lines[-2])
        self.assertEqual(lines[-1], "Place not compared: 2 parts, because they share a row of the fixture's page or the part around them cannot be read: one, two")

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
