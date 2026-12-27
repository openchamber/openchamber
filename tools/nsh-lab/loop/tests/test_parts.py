import contextlib
import io
import json
import unittest
from unittest.mock import patch

import test_ownkit

APP = {"wasm": "nsh.aa.wasm", "runtime": "./nsh.1111111111.js", "code": "app.js", "chunks": {}, "sides": {}, "assets": {"src/a.svg": "assets/a.svg"}, "nativeExports": {"engine": ["draw"]}}
PAGE = f'<script id="nsh-app">{json.dumps(APP)}</script><script id="nsh-fetch">["nsh.aa.wasm"]</script><link href="./nsh.1111111111.js">'


class PartsOfTheEngine(unittest.TestCase):
    """What a page loads of the engine before each chunk."""

    def setUp(self):
        test_ownkit.OwnKit.setUp(self)
        self.w = test_ownkit.worker(self.root / "kit")
        self.of_place = self.w.Place(self.w.WORK / "chat", "chat")
        self.of_place.folder.mkdir(parents=True)
        self.site = self.of_place.folder / "site"
        (self.site / "r2").mkdir(parents=True)
        (self.site / "r2/bundle.json").write_text(json.dumps({"chunks": ["Editor.js", "Chat.js"], "entryChunks": ["Chat.js"], "nativeExports": {}}))
        sides = {"nsh_part_editor": {"url": "editor.wasm", "gate": "nsh_part_editor"}, "nsh_part_menu": {"url": "menu.wasm", "gate": "nsh_part_menu"}, "shared-1": {"url": "shared.wasm"}}
        self.page = PAGE.replace(json.dumps(APP), json.dumps({**APP, "sides": sides, "chunkSides": {"Chat.js": ["nsh_part_editor"]}}))

    def published(self, gates):
        self.w.publish(self.site, self.page, "r2", gates)
        return self.w.page_app(self.site)

    def test_a_part_loads_before_the_chunk_that_needs_it_now(self):
        app = self.published({"entry": ["nsh_part_core"], "chunks": {"Editor.js": ["nsh_part_editor", "nsh_std_zlib"], "Other.js": ["nsh_std_zlib"]}})
        self.assertEqual(app["chunkSides"], {"Editor.js": ["nsh_part_editor"]}, "only what is not in the main module")
        self.assertNotIn("entrySides", app)

    def test_what_the_start_needs_now_loads_before_it(self):
        self.assertEqual(self.published({"entry": ["nsh_part_core", "nsh_part_menu"], "chunks": {}})["entrySides"], ["nsh_part_menu"])

    def test_a_bundle_with_the_chunks_of_the_base_keeps_its_map(self):
        self.assertEqual(self.published(None)["chunkSides"], {"Chat.js": ["nsh_part_editor"]})

    def test_a_part_that_the_engine_lacks_is_told(self):
        def name(text):
            return bytes([len(text)]) + text.encode()

        # A type section to skip, then the exports, with an index that takes two bytes.
        listed = b"\x02" + name("nsh_part_core") + b"\x00\x80\x01" + name("nsh_ui_set_app__New") + b"\x00\x01"
        (self.site / "nsh.aa.wasm").write_bytes(b"\0asm\1\0\0\0" + b"\x01\x02ab" + b"\x07" + bytes([len(listed)]) + listed)
        (self.site / "index.html").write_text(self.page)
        self.assertEqual(self.w.exports(self.site / "nsh.aa.wasm"), {"nsh_part_core", "nsh_ui_set_app__New"})
        own, said = {"entry": ["nsh_part_core", "nsh_ui_set_app__New"], "chunks": {"Chart.js": ["nsh_part_plot", "nsh_part_editor"]}}, io.StringIO()
        with patch.object(self.w, "gates_of", return_value=[own]), contextlib.redirect_stdout(said):
            self.assertEqual(self.w.gates_for(self.of_place, self.site, "r2"), own)
        self.assertIn("lacks nsh_part_plot, which Chart.js needs", said.getvalue())
        self.assertEqual(said.getvalue().count("lacks"), 1)


if __name__ == "__main__":
    unittest.main()
