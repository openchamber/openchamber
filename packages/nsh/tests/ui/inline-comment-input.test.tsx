import { PROBE_KEY } from "../../harness/probe";
import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { inlineCommentInputStates } from "../../src/ui/inline-comment-input.states";
import reactDark from "../../units/inline-comment-input/react.dark.layout.json";
import reactLight from "../../units/inline-comment-input/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "inline-comment-input";
const id = (state: string) => `${UNIT}-${state}`;
const TEXT = "This branch never runs when the list is empty.";

describe("InlineCommentInput", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every field and toolbar is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      // `floating` + `-text-field` and `floating-text` + `-field` are the same id, so each is looked up inside its own state.
      const parts = inlineCommentInputStates.flatMap(({ id: state }) => ["", "-field", "-toolbar", "-save"].map((part) => ({ state, testID: `${state}${part}` })));
      for (const { state, testID } of parts) {
        const target = testID === state ? `id:${state}` : `id:${state} >> id:${testID}`;
        const first = react.nodes.findIndex((node: { testID: string | null }) => node.testID === state);
        const expected = react.nodes.slice(first).find((node: { testID: string | null }) => node.testID === testID);
        if (!expected) {
          expect({ testID, shown: app.count(target) }).toEqual({ testID, shown: 0 });
          continue;
        }
        expectReactBox({ testID, height: app.layout(target)?.height, fill: app.viewStyle(target)?.backgroundColor ?? null }, {
          testID, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    const values = inlineCommentInputStates.map(({ id: state }) => app.value(`id:${state} >> id:${state}-text-field`) ?? "");
    for (const node of reactLight.nodes) if (node.text) expectReactText([...texts, ...values], node.text);
  });

  test("the toolbar names the file and the line, the range or the whole file", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    expect(texts).toContain("InlineCommentInput.tsx");
    expect(texts).toContain("Line 42");
    expect(texts).toContain("Lines 40-48");
    expect(texts).toContain("Whole file");
  });

  test("the field is named by the file and range", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("label:packages/ui/src/components/comments/InlineCommentInput.tsx • Lines 42-42")).toBeGreaterThan(0);
    expect(app.count("label:Comment")).toBeGreaterThan(0);
  });

  test("Attach is disabled while the field is empty and Cancel fades, out of sight only on the floating field", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility(`id:${id("line")}-save`)?.disabled).toBe(true);
    expect(app.viewStyle(`id:${id("line")}-cancel`)?.opacity).toBe(0.5);
    expect(app.viewStyle(`id:${id("floating")}-cancel`)?.opacity).toBe(0);
  });

  test("Attach saves the text with the ordered range once", async () => {
    const app = await openUnit(UNIT);
    await app.press(`id:${id("lines")}-save`);
    expect(probeCount(app, `${id("lines")}:onSave:${TEXT}:40-48:deletions`)).toBe(1);
    expect(probeCount(app, `${id("lines")}:attachCitedImages`)).toBe(1);
  });

  test("Enter after a # word that is no snippet saves at once, as the list has nothing to pick", async () => {
    const app = await openUnit(UNIT, { platform: "linux" });
    await app.type(`id:${id("line")}-text-field`, "see #123");
    await app.waitFor("text:No snippets found");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${id("line")}:onSave:see #123:42-42`)).toBe(1);
  });

  test("Enter and Escape belong to the input method while it composes", async () => {
    const app = await openUnit(UNIT, { platform: "linux" });
    const field = `id:${id("line")}-text-field`;
    await app.type(field, "Name");
    await app.compose(field, "に");
    await app.keyboard.press("enter");
    await app.keyboard.press("escape");
    expect(probeCount(app, `${id("line")}:onCancel`)).toBe(0);
    expect(app.storage()[PROBE_KEY] ?? "").not.toContain(`${id("line")}:onSave`);
    await app.compose(field, "");
    await app.keyboard.press("escape");
    expect(probeCount(app, `${id("line")}:onCancel`)).toBe(1);
  });

  test("a save the owner refuses attaches no images", async () => {
    const app = await openUnit(UNIT, {}, { rejectSave: "true" });
    await app.press(`id:${id("lines")}-save`);
    expect(probeCount(app, `${id("lines")}:onSave:${TEXT}:40-48:deletions`)).toBe(1);
    expect(probeCount(app, `${id("lines")}:attachCitedImages`)).toBe(0);
  });

  test("Cancel cancels once", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility(`id:${id("lines")}-cancel`)?.name).toBe("Cancel");
    await app.press(`id:${id("lines")}-cancel`);
    expect(probeCount(app, `${id("lines")}:onCancel`)).toBe(1);
  });

  test("typing reports the text and enables Attach", async () => {
    const app = await openUnit(UNIT);
    await app.type(`label:packages/ui/src/components/comments/InlineCommentInput.tsx • Lines 42-42`, "Rename it.");
    expect(probeCount(app, `${id("line")}:onTextChange:10`)).toBe(1);
    expect(app.accessibility(`id:${id("line")}-save`)?.disabled ?? false).toBe(false);
  });

  test("while saving Attach is disabled", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility(`id:${id("saving")}-save`)?.disabled).toBe(true);
  });

  test("a save label replaces Attach", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility(`id:${id("save-label")}-save`)?.name).toBe("Save");
  });

  test("Add to review adds the text with the range once", async () => {
    const app = await openUnit(UNIT);
    await app.press(`id:${id("review")}-add-to-review`);
    expect(probeCount(app, `${id("review")}:review.add:Use reduce here.:12-14`)).toBe(1);
  });

  test("Suggest change inserts a suggestion block", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility(`id:${id("review")}-suggest`)?.name).toBe("Suggest change");
    await app.press(`id:${id("review")}-suggest`);
    expect(probeCount(app, `${id("review")}:onTextChange:${"Use reduce here.\n```suggestion\nconst total = items.reduce((sum, item) => sum + item.price, 0);\n```\n".length}`)).toBe(1);
  });

  test("the floating field comments with its round button", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility(`id:${id("floating-text")}-save`)?.name).toBe("Comment");
    await app.press(`id:${id("floating-text")}-save`);
    expect(probeCount(app, `${id("floating-text")}:onSave:A quick note on the selection.:`)).toBe(1);
  });
  test("without a review only Attach is offered, and the toolbar names the file, not its folders", async () => {
    const app = await openUnit(UNIT);
    expect(app.count(`id:${id("line")}-add-to-review`)).toBe(0);
    expect(app.count(`id:${id("line")}-suggest`)).toBe(0);
    expect(app.accessibility(`id:${id("line")}-save`)?.name).toBe("Attach");
    expect(app.texts().some((text) => text.includes("packages/ui/src"))).toBe(false);
  });

  test("Return in the field saves with the range and Escape cancels, once each", async () => {
    const app = await openUnit(UNIT);
    await app.type(`id:${id("line")}-text-field`, "Rename it.");
    await app.keyboard.press("return");
    expect(probeCount(app, `${id("line")}:onSave:Rename it.:42-42`)).toBe(1);
    await app.keyboard.press("escape");
    expect(probeCount(app, `${id("line")}:onCancel`)).toBe(1);
  });

  test("Return with a review attaches and leaves the review alone", async () => {
    const app = await openUnit(UNIT);
    await app.type(`id:${id("review-add")}-text-field`, "Note");
    await app.keyboard.press("return");
    expect(probeCount(app, `${id("review-add")}:onSave:Note:12-12`)).toBe(1);
    expect(probeCount(app, `${id("review-add")}:review.add:Note:12-12`)).toBe(0);
  });

  test("an empty field takes no press on Attach or Add to review", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility(`id:${id("review-add")}-add-to-review`)?.disabled).toBe(true);
    await expect(app.press(`id:${id("review-add")}-add-to-review`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await expect(app.press(`id:${id("line")}-save`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${id("review-add")}:review.add::12-12`)).toBe(0);
    expect(probeCount(app, `${id("line")}:onSave::42-42`)).toBe(0);
  });

  test("Add to review stays disabled while the review is adding", async () => {
    const app = await openUnit(UNIT);
    await app.press(`id:${id("review-adding")}-add-to-review`);
    expect(probeCount(app, `${id("review-adding")}:review.add:Hold this for the review.:20-22`)).toBe(1);
    await app.waitUntil(() => app.accessibility(`id:${id("review-adding")}-add-to-review`)?.disabled === true);
    await expect(app.press(`id:${id("review-adding")}-add-to-review`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${id("review-adding")}:review.add:Hold this for the review.:20-22`)).toBe(1);
  });

  test("the floating field's Cancel sits on its top start corner, where React draws it", async () => {
    const app = await openUnit(UNIT);
    const cancel = `${id("floating-text")}-cancel`;
    const react = reactLight.nodes.find((node: { testID: string | null }) => node.testID === cancel);
    const shown = app.layout(`id:${cancel}`);
    expect({ x: shown?.x, y: shown?.y }).toEqual({ x: react?.bounds.x, y: react?.bounds.y });
  });

  test("a floating field with text offers Cancel and Comment and no footer", async () => {
    const app = await openUnit(UNIT);
    expect(app.count(`id:${id("floating-text")}-toolbar`)).toBe(0);
    expect(app.texts()).not.toContain("notes.md");
    expect(app.accessibility(`id:${id("floating-text")}-cancel`)).toMatchObject({ role: "button", name: "Cancel", disabled: false });
    await app.press(`id:${id("floating-text")}-cancel`);
    expect(probeCount(app, `${id("floating-text")}:onCancel`)).toBe(1);
    expect(app.accessibility(`id:${id("floating")}-save`)?.disabled).toBe(true);
  });

  test("Escape on a button of the comment cancels it once, as in the field", async () => {
    const app = await openUnit(UNIT);
    await app.type(`id:${id("line")}-text-field`, "Rename it.");
    await app.keyboard.press("tab");
    await app.keyboard.press("x");
    expect(app.value(`id:${id("line")}-text-field`)).toBe("Rename it.");
    await app.keyboard.press("escape");
    expect(probeCount(app, `${id("line")}:onCancel`)).toBe(1);
  });
});
