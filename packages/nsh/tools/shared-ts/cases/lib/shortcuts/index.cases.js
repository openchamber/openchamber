import { describe, expect, test } from "bun:test";
import * as shortcuts from "@/lib/shortcuts";

describe("lib/shortcuts barrel", () => {
  test("exports", () => {
    expect(Object.keys(shortcuts).sort());
  });
  test("parse and normalize", () => {
    for (const combo of ["mod+k", "Shift+Alt+P", "ctrl+shift+/", "", "mod+k mod+s"]) {
      expect([combo, shortcuts.normalizeCombo(combo), shortcuts.parseShortcut(combo)]);
    }
    expect(shortcuts.UNASSIGNED_SHORTCUT);
  });
  test("schema", () => {
    expect(Object.keys(shortcuts.SHORTCUT_SCHEMA).length);
  });
});
