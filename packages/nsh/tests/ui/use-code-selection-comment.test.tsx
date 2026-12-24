import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import {
  codeSelectionCases, selectionDraftTarget, selectionFilePath, selectionTestID,
} from "../../src/ui/use-code-selection-comment.states";
import interactions from "../../units/use-code-selection-comment/interactions.json";
import reactDark from "../../units/use-code-selection-comment/react.dark.layout.json";
import reactLight from "../../units/use-code-selection-comment/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { heightAroundTexts } from "../helpers/wrapped-text";

const unit = "use-code-selection-comment";
function target(id: string) {
  if (id.endsWith("-input")) {
    const parent = id.slice(0, -6);
    const state = codeSelectionCases.find(item => selectionTestID(item.id) === parent);
    if (!state?.quote) throw new Error(`Missing selection for ${parent}`);
    return `id:${parent} >> label:${selectionFilePath(state)} • Lines ${state.quote.startLine}-${state.quote.endLine}`;
  }
  if (id.endsWith("-attach")) return `id:${id.slice(0, -7)} >> role:button[Comment]`;
  if (id.endsWith("-suggestion")) return "text::smile:";
  if (id.endsWith("-cancel")) return `id:${id.slice(0, -7)} >> role:button[Cancel]`;
  return `id:${id.replace(/-comment$/, "-button")}`;
}
const selector = (id: string) => target(selectionTestID(id));

async function play(app: App, name: string) {
  const action = interactions.find(({ id }) => id === selectionTestID(name));
  if (!action) throw new Error(`Unknown selection interaction: ${name}`);
  for (const step of action.steps) {
    if ("press" in step && step.press) await app.press(target(step.press));
    if ("hover" in step && step.hover) await app.hover(target(step.hover));
    if ("type" in step && step.type && step.text !== undefined) await app.type(target(step.type), step.text);
    if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    if ("waitFor" in step && step.waitFor) await app.waitFor(target(step.waitFor));
  }
}

function expectDraft(app: App, stateID: string, text: string) {
  const state = codeSelectionCases.find(({ id }) => id === stateID);
  if (!state?.quote) throw new Error(`No quote for ${stateID}`);
  const id = selectionTestID(stateID);
  const prefix = `${id}-draft:`;
  const calls = (app.storage()[PROBE_KEY] ?? "").split("\n").filter((call) => call.startsWith(prefix));
  expect(calls.map((call) => JSON.parse(call.slice(prefix.length)))).toEqual([{
    address: selectionDraftTarget,
    draft: {
      source: "file-quote", fileLabel: selectionFilePath(state),
      startLine: state.quote.startLine, endLine: state.quote.endLine, code: state.quote.code,
      language: "", text,
    },
  }]);
  expect(probeCount(app, `${id}-attach`)).toBe(1);
}

describe("useCodeSelectionComment", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`frames and menu height, fill, and text match React in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const state of codeSelectionCases) {
        const id = selectionTestID(state.id);
        if (state.open && state.text) await app.type(selector(`${state.id}-input`), state.text);
        const shown = state.quote && !state.unanchored;
        const visibleIDs = [`${id}-frame`, ...(shown ? [id, `${id}-${state.open ? "attach" : "comment"}`] : [])];
        for (const testID of visibleIDs) {
          const expected = react.nodes.find((node: { testID: string }) => node.testID === testID);
          if (!expected) throw new Error(`React did not render ${testID}`);
          const query = target(testID);
          // The popup is a frame around its glass surface. React has one node for both, or two that share an id.
          const surface = testID === id ? `id:${id}-${state.open ? "field-field" : "pill"}` : query;
          const glass = react.nodes.find((node) => node.testID === testID && node.background) ?? expected;
          // A typed text wraps into other lines without fonts, so the field is compared around it.
          const typed = testID === id && state.open && state.text ? react.nodes.find((node: { testID: string }) => node.testID === `${id}-input`) : undefined;
          const around = (height: number | undefined, text: number | undefined) =>
            typed ? heightAroundTexts(height, [{ height: text === undefined ? undefined : text - 12, line: 20 }]) : height;
          expectReactBox({ testID, height: around(app.layout(query)?.height, typed && app.layout(target(`${id}-input`))?.height), fill: app.viewStyle(surface)?.backgroundColor ?? null }, {
            testID, height: around(expected.bounds.height, typed?.bounds.height), fill: glass.background,
          });
          if (expected.text) expect(app.texts()).toContain(expected.text);
        }
        if (!shown) {
          expect(app.count(selector(`${state.id}-comment`))).toBe(0);
          expect(app.count(selector(state.id))).toBe(0);
        }
      }
    });
  }

  test("opens from Comment and attaches the current unsaved selection exactly once with Enter", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility(selector("selected-comment"))).toMatchObject({ role: "button", label: "Comment", disabled: false });
    await play(app, "attached");
    expect(probeCount(app, selectionTestID("selected-opened"))).toBe(1);
    expectDraft(app, "selected", "why two?");
    expect(app.shows(selector("selected-input"))).toBe(false);
    expect(app.shows(selector("selected-comment"))).toBe(false);
    expect(probeCount(app, selectionTestID("selected-focus-chat"))).toBe(1);
  });

  test("hover preserves the selection and pressing opens an editable field with accessible controls", async () => {
    const app = await openUnit(unit);
    await play(app, "hovered");
    expect(app.shows(selector("selected-input"))).toBe(false);
    expect(probeCount(app, selectionTestID("selected-opened"))).toBe(0);
    await play(app, "typed");
    expect(app.value(selector("selected-input"))).toBe("why two?");
    expect(app.accessibility(selector("selected-input"))?.label).toBe("src/a.ts • Lines 1-2");
    expect(app.accessibility(selector("selected-attach"))).toMatchObject({ role: "button", label: "Comment", disabled: false });
    expect(app.accessibility(selector("selected-cancel"))).toMatchObject({ role: "button", label: "Cancel", disabled: false });
  });

  test("opening the field moves keyboard focus to the textarea", async () => {
    const app = await openUnit(unit);
    await play(app, "field-focus");
    expect(app.value(selector("selected-input"))).toBe("a");
  });

  test("does not attach an empty field and leaves a refused draft editable", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility(selector("open-attach"))).toMatchObject({ role: "button", label: "Comment", disabled: true });
    await expect(app.press(selector("open-attach"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, selectionTestID("open-attach"))).toBe(0);
    expect(app.viewStyle(selector("open-cancel"))?.opacity).toBe(0);
    await app.type(selector("refused-input"), "keep me");
    await play(app, "refused-save");
    expectDraft(app, "refused", "keep me");
    expect(app.value(selector("refused-input"))).toBe("keep me");
    expect(probeCount(app, selectionTestID("refused-focus-chat"))).toBe(0);
  });

  test("Select All attaches the whole document even with both endpoints offscreen", async () => {
    const app = await openUnit(unit);
    await play(app, "all-attached");
    expectDraft(app, "all", "all of it");
    expect(app.shows(selector("all-input"))).toBe(false);
  });

  for (const stateID of ["backward", "spaces", "line-start", "repeated"]) {
    test(`attaches the editor's exact ${stateID} quote`, async () => {
      const app = await openUnit(unit);
      await app.press(selector(`${stateID}-comment`));
      await app.type(selector(`${stateID}-input`), "quote");
      await app.press(selector(`${stateID}-attach`));
      expectDraft(app, stateID, "quote");
    });
  }

  for (const [interaction, stateID] of [
    ["escape", "selected"], ["explicit-cancel", "open"], ["outside-empty", "open"], ["new-scope", "open"], ["new-file", "open"],
  ] as const) {
    test(`${interaction} closes without attaching`, async () => {
      const app = await openUnit(unit);
      await play(app, interaction);
      expect(app.shows(selector(`${stateID}-input`))).toBe(false);
      expect(app.shows(selector(`${stateID}-comment`))).toBe(false);
      expect(probeCount(app, selectionTestID(`${stateID}-attach`))).toBe(0);
    });
  }

  test("an outside press preserves a written comment", async () => {
    const app = await openUnit(unit);
    await play(app, "outside-written");
    expect(app.value(selector("open-input"))).toBe("still here");
  });

  test("the editor scrollbar preserves even an empty field", async () => {
    const app = await openUnit(unit);
    await app.drag(selector("open-scrollbar"), { y: 4 });
    expect(app.value(selector("open-input"))).toBe("");
  });

  for (const interaction of ["edited-document", "refreshed-document"]) {
    test(`${interaction} follows the editor's anchor and keeps the original quote and text`, async () => {
      const app = await openUnit(unit);
      const before = app.layout(selector("narrow"));
      if (!before) throw new Error("Missing narrow comment");
      expect(before.x).toBeGreaterThanOrEqual(0);
      await play(app, interaction);
      expect(app.layout(selector("narrow"))?.y).toBe(before.y + 16);
      expect(app.value(selector("narrow-input"))).toBe("still here");
      await app.press(selector("narrow-attach"));
      expectDraft(app, "narrow", "still here");
    });
  }

  test("the field keeps the keyboard when its anchor moves while the person types", async () => {
    const app = await openUnit(unit, {}, { moveAfterTyping: "narrow" });
    const before = app.layout(selector("narrow"));
    if (!before) throw new Error("Missing narrow comment");
    await app.type(selector("narrow-input"), "still here");
    await app.waitUntil(() => app.layout(selector("narrow"))?.y === before.y + 16);
    await app.keyboard.press("x");
    expect(app.value(selector("narrow-input"))).toBe("still herex");
  });

  test("pressing an emoji suggestion updates the field and leaves it open", async () => {
    const app = await openUnit(unit);
    await play(app, "emoji");
    expect(app.value(selector("selected-input"))).toBe(headless(app) ? "nice :smile😄 " : "nice 😄 ");
    expect(probeCount(app, selectionTestID("selected-attach"))).toBe(0);
  });

  test("the edge-anchored field still fits after the window narrows", async () => {
    const app = await openUnit(unit);
    await app.setViewport(350, 800);
    const field = app.layout(selector("narrow"));
    if (!field) throw new Error("Missing narrow comment");
    expect(field.x).toBeGreaterThanOrEqual(0);
    expect(field.x + field.width).toBeLessThanOrEqual(350);
  });

  test("the RTL field retains its text when the labels are translated", async () => {
    const app = await openUnit(unit);
    const rtl = codeSelectionCases.find(({ id }) => id === "rtl");
    if (!rtl?.text) throw new Error("Missing RTL selection");
    await app.type(selector("rtl-input"), rtl.text);
    const previousLabel = app.accessibility(selector("rtl-cancel"))?.label;
    expect(previousLabel).toBe("Cancel");
    await play(app, "translated");
    const translatedLabel = app.accessibility(`${selector("rtl")} >> role:button[إلغاء]`)?.label;
    expect(translatedLabel).toBeTruthy();
    expect(translatedLabel).not.toBe(previousLabel);
    expect(app.value(`${selector("rtl")} >> label:${selectionFilePath(rtl)} • الأسطر 1-1`)).toBe(rtl.text);
  });
});
