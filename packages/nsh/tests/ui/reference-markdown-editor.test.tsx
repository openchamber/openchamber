import { expectReactBox } from "../helpers/react-box";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";
import { describe, expect, test } from "nsh/test";

import { referenceMarkdownEditorStates } from "../../src/ui/reference-markdown-editor.states";
import reactDark from "../../units/reference-markdown-editor/react.dark.layout.json";
import reactLight from "../../units/reference-markdown-editor/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const states = [...referenceMarkdownEditorStates];
const FOCUSED = "reference-markdown-editor-autofocus";

describe("ReferenceMarkdownEditor", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("reference-markdown-editor", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        // React sets the Markdown marks in bold and italics, which wraps the narrow text once more.
        if (id === "reference-markdown-editor-narrow") {
          expectReactHeightAroundLines(app, react.nodes, id, { lines: [21], most: 1 });
          expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("reference-markdown-editor");
    const texts = app.texts();
    // React reads the editor's lines joined; NSH keeps them in the field's value.
    const shown = (id: string | null) => (id && app.count(`id:${id}`) === 1 ? app.value(`id:${id}`)?.replaceAll("\n", "") : undefined);
    for (const node of reactLight.nodes) if (node.text && shown(node.testID) !== node.text) expect(texts).toContain(node.text);
  });

  test("shows the Markdown source it was given", async () => {
    const app = await openUnit("reference-markdown-editor");
    const value = app.value("id:reference-markdown-editor-base") ?? "";
    expect(value).toContain("First line");
    expect(value).toContain("A `code` block stays Markdown.");
  });

  test("caps the editor at 12 lines of the body's 21 pt line height", async () => {
    const app = await openUnit("reference-markdown-editor");
    expect(app.layout("id:reference-markdown-editor-capped")?.height).toBeLessThanOrEqual(12 * 21);
  });

  test("Escape cancels and Mod+Enter saves, each once", async () => {
    const app = await openUnit("reference-markdown-editor");
    await app.keyboard.press("escape");
    expect(probeCount(app, `${FOCUSED}:onCancel`)).toBe(1);
    await app.keyboard.press("mod+return");
    expect(probeCount(app, `${FOCUSED}:onSubmit`)).toBe(1);
    expect(probeCount(app, `${FOCUSED}:onCancel`)).toBe(1);
  });

  test("Ctrl+Enter saves too", async () => {
    const app = await openUnit("reference-markdown-editor");
    await app.keyboard.press("ctrl+return");
    expect(probeCount(app, `${FOCUSED}:onSubmit`)).toBe(1);
  });

  test("Enter alone is a new line, not a save", async () => {
    const app = await openUnit("reference-markdown-editor");
    await app.keyboard.press("return");
    expect(probeCount(app, `${FOCUSED}:onSubmit`)).toBe(0);
    expect(probeCount(app, `${FOCUSED}:onCancel`)).toBe(0);
  });

  test("an input method's confirming Enter neither saves nor cancels", async () => {
    const app = await openUnit("reference-markdown-editor");
    await app.compose(`id:${FOCUSED}`, "nihao");
    await app.keyboard.press("mod+return");
    await app.compose(`id:${FOCUSED}`, "");
    expect(probeCount(app, `${FOCUSED}:onSubmit`)).toBe(0);
    expect(probeCount(app, `${FOCUSED}:onCancel`)).toBe(0);
  });

  test("typing reports the new Markdown through onChange", async () => {
    const app = await openUnit("reference-markdown-editor");
    await app.type("id:reference-markdown-editor-empty", "Fixed in **main**");
    expect(app.value("id:reference-markdown-editor-empty")).toBe("Fixed in **main**");
    expect(probeCount(app, "reference-markdown-editor-empty:onChange")).toBeGreaterThan(0);
    expect(probeCount(app, "reference-markdown-editor-empty:onSubmit")).toBe(0);
  });

  test("a disabled editor takes no typing", async () => {
    const app = await openUnit("reference-markdown-editor");
    for (const state of ["disabled", "field-disabled"]) {
      const editor = `id:reference-markdown-editor-${state}`;
      const before = app.value(editor);
      await expect(app.type(editor, "typed")).rejects.toThrow("is not editable");
      expect(app.value(editor)).toBe(before);
    }
    expect(probeCount(app, "reference-markdown-editor-disabled:onChange")).toBe(0);
  });

  test("word backspace deletes a mixed-script word as one group", async () => {
    const app = await openUnit("reference-markdown-editor");
    if (headless(app)) return;
    await app.clear(`id:${FOCUSED}`);
    await app.type(`id:${FOCUSED}`, "检查openchamber的配置");
    await app.keyboard.press("alt+backspace");
    expect(app.value(`id:${FOCUSED}`)).toBe("");
  });

  test("the editor is labelled by its aria label, else by its placeholder", async () => {
    const app = await openUnit("reference-markdown-editor");
    expect(app.shows("label:Description")).toBe(true);
    expect(app.shows("label:Edit")).toBe(true);
    expect(app.shows("label:Comment")).toBe(true);
    expect(app.shows("label:Write a reply")).toBe(true);
  });
});
