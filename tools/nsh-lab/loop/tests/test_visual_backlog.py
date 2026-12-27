import unittest

from visual_backlog import build


def result(name, message):
    return {"name": name, "failure": {"message": message}}


class VisualBacklog(unittest.TestCase):
    def test_boolean_checks_are_unresolved_and_numeric_offsets_survive(self):
        data = build({"tests/ui/foo.test.tsx": {"results": [
            result("frame light", 'expected {"testID":"a","heightMatches":false} to equal {"testID":"a","heightMatches":true}'),
            result("row dark", 'expected {"id":"b","y":false,"height":11} to equal {"id":"b","y":true,"height":15}'),
            result("row light", 'expected {"id":"c","y":6} to equal {"id":"c","y":8}'),
        ]}})
        self.assertEqual([row["test"] for row in data["unresolved"]], ["frame light", "row dark"])
        self.assertEqual([(r["property"], r["nsh"], r["react"]) for r in data["differences"]],
                         [("height", 11, 15), ("y", 6, 8)])

    def test_height_tolerance_only_affects_height(self):
        report = {"tests/ui/file.test.tsx": {"results": [
            result("row light", 'expected {"id":"a","height":122,"fill":null,"width":11} '
                   'to equal {"id":"a","height":121.796875,"fill":"#fff","width":11.125}'),
            result("row dark", 'expected {"id":"b","height":10} to equal {"id":"b","height":11}'),
            result("row light", 'expected {"id":"c","height":undefined,"width":1} to equal {"id":"c","height":0,"width":2}'),
            result("row light", 'expected {"id":"d","height":undefined} to equal {"id":"d","height":18}'),
        ]}}
        backlog = build(report)
        rows = backlog["differences"]
        self.assertEqual([(r["state"], r["property"], r["nsh"], r["react"]) for r in rows],
                         [("a", "fill", None, "#fff"), ("a", "width", 11, 11.125),
                          ("b", "height", 10, 11), ("c", "width", 1, 2)])
        self.assertEqual([(r["state"], r["nsh"]) for r in backlog["missingMeasurements"]], [("d", {"missing": True})])

    def test_colors_compare_as_the_canvas_stores_them(self):
        pairs = [("#2625210a", "#1a1a1a0a"), ("#120f0e80", "#12100e80"), ("#da7c47ff", "#da7e49ff"), ("#2625210a", "#2625210b")]
        data = build({"tests/ui/file.test.tsx": {"results": [
            result("row light", f'expected {{"id":"{i}","fill":"{a}"}} to equal {{"id":"{i}","fill":"{b}"}}') for i, (a, b) in enumerate(pairs)]}})
        self.assertEqual([row["state"] for row in data["differences"]], ["2", "3"])

    def test_only_a_printed_undefined_height_counts_as_zero(self):
        for actual, expected, kept in (('"height":undefined', '"height":0', 0), ('"width":1', '"height":0,"width":1', 1), ('"y":true', '"y":1', 1)):
            data = build({"tests/ui/file.test.tsx": {"results": [
                result("row light", f'expected {{"id":"a",{actual}}} to equal {{"id":"a",{expected}}}')]}})
            self.assertEqual(len(data["differences"] + data["missingMeasurements"] + data["unresolved"]), kept, actual)

    def test_unknown_theme_and_state_are_not_invented(self):
        data = build({"tests/ui/foo.test.tsx": {"results": [
            result("row", 'expected {"height":152} to equal {"height":102}'),
            result("button", "expected 0 to be 1"),
        ]}})
        self.assertEqual(data["differences"], [])
        self.assertEqual(len(data["unresolved"]), 1)

    def test_incomplete_report_is_not_a_backlog(self):
        with self.assertRaises(ValueError):
            build({"tests/ui/foo.test.tsx": {"results": [result("[file]", "timeout")]}})


if __name__ == "__main__":
    unittest.main()
