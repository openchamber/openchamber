"""python3 -B tools/nsh-lab/loop/tests/test_captures.py"""

import contextlib
import copy
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import captures

FONT = {"family": "Noto Sans", "postScriptName": "NotoSans-Regular", "glyphs": 9}


def sample(unit, scheme, height=20, face="NotoSans-Regular", weight=400):
    return dict(source="react", unit=unit, scheme=scheme, scale=2, root=dict(width=9.5),
                nodes=[dict(testID="row", bounds=dict(height=height), text="Перший", font=dict(weight=weight), fonts=[{**FONT, "postScriptName": face}])])


class CapturesTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(folder.name)
        self.reads = Path("reads")
        self.reads.mkdir()
        captures.ARCHIVE.parent.mkdir(parents=True)
        self.stored = [sample(unit, scheme) for unit in ("dialog", "menu-item", "menu") for scheme in captures.SCHEMES]
        captures.write(captures.ARCHIVE, {(item["unit"], item["scheme"]): captures.line_of(item) for item in self.stored})

    def compare(self, *samples):
        for item in samples:
            (self.reads / f"{item['unit']}.{item['scheme']}.json").write_text(json.dumps(item, indent=2))
            (self.reads / f"{item['unit']}.{item['scheme']}.png").write_bytes(b"new picture")
        said = io.StringIO()
        with contextlib.redirect_stdout(said):
            self.refused = captures.compare(self.reads, sorted({item["unit"] for item in samples}), captures.read(captures.ARCHIVE))
        return said.getvalue(), self.reads / "files" / captures.ARCHIVE

    def test_an_unchanged_unit_stores_nothing(self):
        said, archive = self.compare(*self.stored[:2])
        self.assertIn("same  dialog dark: byte for byte", said)
        self.assertFalse(archive.exists())

    def test_only_the_changed_unit_moves_in_the_archive(self):
        said, archive = self.compare(self.stored[0], sample("dialog", "light", height=24))
        self.assertIn("row bounds.height: 20 -> 24", said)
        before, after = captures.read(captures.ARCHIVE), captures.read(archive)
        self.assertEqual(list(before), list(after))
        self.assertEqual([key for key in after if after[key] != before[key]], [("dialog", "light")])

    def test_glyph_counts_alone_keep_the_stored_bytes(self):
        moved = copy.deepcopy(self.stored[0])
        moved["nodes"][0]["fonts"][0]["glyphs"] = 7
        said, archive = self.compare(moved, self.stored[1])
        self.assertIn("only Chrome's glyph counts moved", said)
        self.assertFalse(archive.exists())
        moved["nodes"][0]["fonts"][0]["glyphs"] = 5
        said, archive = self.compare(moved, self.stored[1])
        self.assertIn("DIFF  dialog dark", said)
        self.assertTrue(archive.exists())

    def test_a_new_unit_goes_to_its_place_in_the_archive(self):
        _, archive = self.compare(*(sample("label", scheme) for scheme in captures.SCHEMES))
        self.assertEqual([unit for unit, scheme in captures.read(archive) if scheme == "dark"], ["dialog", "label", "menu-item", "menu"])

    def test_a_reference_kept_in_git_is_updated_there_and_never_archived(self):
        for scheme in captures.SCHEMES:
            path = captures.layout("button", scheme)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(sample("button", scheme), indent=2))
        said, archive = self.compare(sample("button", "dark", height=30), sample("button", "light"))
        self.assertIn("row bounds.height: 20 -> 30", said)
        self.assertFalse(archive.exists())
        files = sorted(path.name for path in (self.reads / "files").rglob("*") if path.is_file())
        self.assertEqual(files, ["react.dark.layout.json"])
        self.assertEqual(self.refused, set())
        said, _ = self.compare(sample("button", "dark", face="NotoSans-Bold"), sample("button", "light"))
        self.assertIn("1 unchanged texts were read with other fonts", said)
        self.assertEqual(self.refused, {"button"})

    def record(self, unread, *samples, ends=True):
        """What stays after a run in which the reader could not read `unread`."""
        def reader(command, **_):
            for item in samples:
                if item["unit"] in command:
                    (self.reads / f"{item['unit']}.{item['scheme']}.json").write_text(json.dumps(item))
            if ends:
                (self.reads / "unread.json").write_text(json.dumps([unit for unit in unread if unit in command]))
        with mock.patch.object(captures.subprocess, "run", reader), contextlib.redirect_stdout(io.StringIO()):
            captures.record(self.reads, sorted({item["unit"] for item in samples} | set(unread)))
        left = self.reads / "not-read"
        return captures.read(self.reads / "files" / captures.ARCHIVE), left.read_text().split() if left.exists() else []

    def test_a_fixture_that_fails_keeps_nobody_else_from_being_stored(self):
        higher = [sample("menu", scheme, height=33) for scheme in captures.SCHEMES]
        lines, unread = self.record(["broken", "dialog"], *higher, sample("dialog", "dark", height=99))
        self.assertEqual(unread, ["broken", "dialog"])
        self.assertEqual(lines["menu", "light"], captures.line_of(higher[1]))
        self.assertEqual(lines["dialog", "dark"], captures.line_of(self.stored[0]), "one theme alone is not stored")
        with self.assertRaises(SystemExit) as stopped:
            self.record([], *higher, ends=False)
        self.assertEqual(stopped.exception.code, captures.UNREADABLE)

    def test_a_weight_the_old_fonts_lack_is_refused_only_when_it_is_new(self):
        lines = captures.read(captures.ARCHIVE)
        medium = sample("menu", "dark", face="NotoSans-Regular", weight=500)
        (self.reads / "menu.dark.json").write_text(json.dumps(medium))
        with contextlib.redirect_stdout(io.StringIO()) as said:
            self.assertTrue(captures.hidden(self.reads, "menu", lines))
            self.assertIn("--all-fonts", said.getvalue())
            lines["menu", "dark"] = captures.line_of(medium)
            self.assertFalse(captures.hidden(self.reads, "menu", lines))
            reworded = copy.deepcopy(medium)
            reworded["nodes"][0]["text"] = "Другий"
            (self.reads / "menu.dark.json").write_text(json.dumps(reworded))
            self.assertTrue(captures.hidden(self.reads, "menu", lines))

    def test_fonts_follow_the_stored_reading(self):
        self.assertFalse(captures.all_fonts(sample("a", "dark", face="NotoSans-Bold")))
        self.assertTrue(captures.all_fonts(sample("a", "dark", face="NotoSans-SemiBold")))
        self.assertTrue(captures.all_fonts(sample("use-file-toolbar", "dark", face="NotoSans-Regular")))

    def test_forget_removes_only_what_the_archive_unpacked(self):
        unpacked, own = captures.layout("menu", "dark"), captures.layout("dialog", "dark")
        for path in (unpacked, own):
            path.parent.mkdir(parents=True)
        unpacked.write_text(captures.line_of(self.stored[4]))
        own.write_text("{}")
        captures.forget()
        self.assertEqual((unpacked.exists(), own.exists()), (False, True))

    def test_an_archive_cut_short_does_not_stop_the_next_one(self):
        captures.ARCHIVE.write_bytes(captures.ARCHIVE.read_bytes()[:-30])
        with contextlib.redirect_stdout(io.StringIO()) as said:
            captures.forget()
        self.assertIn("was not whole", said.getvalue())

    def test_a_new_archive_names_the_layouts_it_changes(self):
        old = Path("old.xz")
        old.write_bytes(captures.ARCHIVE.read_bytes())
        lines = captures.read(old)
        lines["menu", "light"] = captures.line_of(sample("menu", "light", height=21))
        captures.write(captures.ARCHIVE, lines)
        said = io.StringIO()
        with contextlib.redirect_stdout(said):
            captures.changed(old)
        self.assertEqual(json.loads(said.getvalue()), ["packages/nsh/units/menu/react.light.layout.json"])


if __name__ == "__main__":
    unittest.main()
