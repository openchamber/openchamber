import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { commentTextEditorStates } from "../../src/ui/comment-text-editor.states";
import reactDark from "../../units/comment-text-editor/react.dark.layout.json";
import reactLight from "../../units/comment-text-editor/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...commentTextEditorStates];
const FILLED = "comment-text-editor-filled";
// The test font draws Arabic 30% wider than React's, so its one line gets a frame that much wider.
const WIDE = { "comment-text-editor-rtl-width": "480" };
const LONG = "comment-text-editor-long";

describe("CommentTextEditor", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("comment-text-editor", { colorScheme: scheme }, WIDE);
      for (const id of states.flatMap((state) => [state.id, `${state.id}-field`])) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("comment-text-editor");
    const texts = app.texts();
    for (const { id, props } of states) {
      const shown = reactLight.nodes.find((node) => node.testID === `${id}-field`)?.text ?? "";
      // The capture joins the lines and leaves the placeholder out.
      expect(app.value(`id:${id}-field-input`)?.replaceAll("\n", "")).toBe(shown);
      if (!props.value) expect(texts).toContain(props.placeholder);
    }
  });

  test("typing reports every change", async () => {
    const app = await openUnit("comment-text-editor");
    await app.type(`id:${FILLED}-field`, "ok");
    expect(probeCount(app, `${FILLED}:change`)).toBe(2);
  });

  test("the field keeps its focus after the first character and when it grows", async () => {
    const app = await openUnit("comment-text-editor");
    const field = "id:comment-text-editor-empty-field-input";
    await app.type(field, "o");
    await app.keyboard.press("n");
    await app.keyboard.press("shift+return");
    await app.keyboard.press("x");
    await app.keyboard.press("shift+return");
    await app.keyboard.press("y");
    expect(app.value(field)).toBe("on\nx\ny");
  });

  test("Enter saves once when Enter submits, Shift+Enter does not", async () => {
    const app = await openUnit("comment-text-editor");
    await app.type(`id:${FILLED}-field`, "!");
    await app.keyboard.press("shift+return");
    expect(probeCount(app, `${FILLED}:submit`)).toBe(0);
    await app.keyboard.press("return");
    expect(probeCount(app, `${FILLED}:submit`)).toBe(1);
  });

  test("where Enter does not submit, Enter is a new line and Mod+Enter saves", async () => {
    const app = await openUnit("comment-text-editor");
    await app.type(`id:${LONG}-field`, "!");
    await app.keyboard.press("return");
    expect(probeCount(app, `${LONG}:submit`)).toBe(0);
    await app.keyboard.press("mod+return");
    expect(probeCount(app, `${LONG}:submit`)).toBe(1);
  });

  test("Escape cancels once and saves nothing", async () => {
    const app = await openUnit("comment-text-editor");
    await app.type(`id:${FILLED}-field`, "!");
    await app.keyboard.press("escape");
    expect(probeCount(app, `${FILLED}:cancel`)).toBe(1);
    expect(probeCount(app, `${FILLED}:submit`)).toBe(0);
  });

  test("the field is named by its aria-label, else by its placeholder", async () => {
    const app = await openUnit("comment-text-editor");
    expect(app.accessibility("id:comment-text-editor-labelled-field-input")?.name).toBe("Comment on line 42");
    expect(app.accessibility("id:comment-text-editor-empty-field-input")?.name).toBe("Add a comment…");
  });

  test("a pasted image goes in through the image paste, as a citation at the caret", async () => {
    const app = await openUnit("comment-text-editor");
    await app.paste(`id:${FILLED}-field`, { files: ["tests/fixtures/shot.png"] });
    expect(probeCount(app, `${FILLED}:paste-image`)).toBe(1);
  });

  test("pasted text goes in as text, not through the image paste", async () => {
    const app = await openUnit("comment-text-editor");
    await app.paste(`id:${FILLED}-field`, { text: " and more" });
    expect(probeCount(app, `${FILLED}:paste-image`)).toBe(0);
  });
});
