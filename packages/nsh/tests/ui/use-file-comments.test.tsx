import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { useFileCommentsStates } from "../../src/ui/use-file-comments.states";
import reactDark from "../../units/use-file-comments/react.dark.layout.json";
import reactLight from "../../units/use-file-comments/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...useFileCommentsStates];

describe("useFileComments", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("use-file-comments", { colorScheme: scheme });
      let compared = 0;
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        compared++;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared > 0).toBe(true);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("use-file-comments");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("opening a file clears the draft and the saving flag once", async () => {
    const app = await openUnit("use-file-comments");
    const opened = states.filter(({ props }) => props.path);
    await app.waitUntil(() => opened.every(({ id }) => probeCount(app, `${id}:setIsSaving`) > 0));
    for (const { id, props } of states) {
      const times = props.path ? 1 : 0;
      expect(probeCount(app, `${id}:setDraftContent`)).toBe(times);
      expect(probeCount(app, `${id}:setIsSaving`)).toBe(times);
    }
  });

  test("starts without a line selection, comment text or line drafts unless the owner sets them", async () => {
    const app = await openUnit("use-file-comments");
    for (const { id, props } of states) {
      const range = props.selection ? `${props.selection.start}-${props.selection.end}` : "none";
      expect({ id, selection: app.count(`id:${id} >> text:${range}`) }).toEqual({ id, selection: 1 });
      expect({ id, text: app.count(`id:${id} >> text:${props.text ?? "no text"}`) }).toEqual({ id, text: 1 });
      expect({ id, drafts: app.count(`id:${id} >> text:0 drafts`) }).toEqual({ id, drafts: 1 });
    }
  });

  test("a line selection is kept as set and the other files keep theirs", async () => {
    const app = await openUnit("use-file-comments");
    await app.press("id:use-file-comments-base-select");
    await app.waitFor("id:use-file-comments-base >> text:5-3");
    expect(app.count("id:use-file-comments-rtl >> text:none")).toBe(1);
  });

  test("the controls are buttons named by their text", async () => {
    const app = await openUnit("use-file-comments");
    expect(app.accessibility("id:use-file-comments-base-select")?.role).toBe("button");
    expect(app.accessibility("id:use-file-comments-base-select")?.name).toBe("Select lines");
  });

  test("a press outside clears an empty comment's selection after 100 ms, and keeps one with text", async () => {
    const app = await openUnit("use-file-comments");
    await app.wait(150);
    await app.press("id:use-file-comments-base-select");
    await app.waitFor("id:use-file-comments-selected >> text:none");
    expect(app.count("id:use-file-comments-typed >> text:3-3")).toBe(1);
    expect(app.count("id:use-file-comments-base >> text:5-3")).toBe(1);
  });

  test("a press right after a selection does not clear it before the listener is up", async () => {
    const app = await openUnit("use-file-comments");
    await app.press("id:use-file-comments-base-select");
    await app.press("id:use-file-comments-base-type");
    expect(app.count("id:use-file-comments-base >> text:5-3")).toBe(1);
    expect(app.count("id:use-file-comments-base >> text:Looks wrong")).toBe(1);
  });

  test("cancel empties the comment, and the same press outside drops the selection", async () => {
    const app = await openUnit("use-file-comments");
    await app.wait(150);
    await app.press("id:use-file-comments-typed-cancel");
    await app.waitFor("id:use-file-comments-typed >> text:no text");
    await app.waitFor("id:use-file-comments-typed >> text:none");
  });

  test("a comment that is not stored keeps its text and selection", async () => {
    const app = await openUnit("use-file-comments");
    await app.wait(150);
    await app.press("id:use-file-comments-typed-save");
    expect(probeCount(app, "use-file-comments-typed:notSaved")).toBe(1);
    expect(app.count("id:use-file-comments-typed >> text:3-3")).toBe(1);
    expect(app.count("id:use-file-comments-typed >> text:0 drafts")).toBe(1);
  });

  test("without a file a comment is never stored", async () => {
    const app = await openUnit("use-file-comments");
    await app.press("id:use-file-comments-no-file-select");
    await app.press("id:use-file-comments-no-file-save");
    expect(probeCount(app, "use-file-comments-no-file:notSaved")).toBe(1);
  });
});
