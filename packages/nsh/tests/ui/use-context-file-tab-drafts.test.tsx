import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { contextFileTabDraftsStates, markID, rowID } from "../../src/ui/use-context-file-tab-drafts.states";
import interactions from "../../units/use-context-file-tab-drafts/interactions.json";
import reactDark from "../../units/use-context-file-tab-drafts/react.dark.layout.json";
import reactLight from "../../units/use-context-file-tab-drafts/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "use-context-file-tab-drafts";
type Layout = { nodes: { testID: string | null; text: string | null; bounds: { height: number }; background: string | null }[] };
function referenceFor(scheme: "light" | "dark"): Layout {
  return scheme === "light" ? reactLight : reactDark;
}

for (const scheme of ["light", "dark"] as const) {
  test(`the frames, rows and marks have React's height, fill and text in ${scheme}`, async () => {
    const app = await openUnit(unit, { colorScheme: scheme });
    const reference = referenceFor(scheme);
    for (const { id, props } of contextFileTabDraftsStates) {
      const ids = [`${id}-frame`, `${id}-close`, ...props.tabs.flatMap((tab) => [rowID(tab.id), markID(tab.id)])];
      for (const testID of ids) {
        const expected = reference.nodes.find((node) => node.testID === testID);
        if (!expected) {
          expect({ testID, count: app.count(`id:${testID}`) }).toEqual({ testID, count: 0 });
          continue;
        }
        expectReactBox({
          testID, height: app.layout(`id:${testID}`)?.height, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null,
        }, { testID, height: expected.bounds.height, fill: expected.background });
      }
    }
    const texts = app.texts();
    for (const node of reference.nodes) if (node.text) expect(texts).toContain(node.text);
  });
}

test("only file tabs with a draft show an accessible unsaved mark", async () => {
  const app = await openUnit(unit);
  for (const { id, props } of contextFileTabDraftsStates) {
    expect(app.accessibility(`id:${id}-close`)).toMatchObject({ role: "button", name: "Close" });
    for (const tab of props.tabs) {
      const selector = `id:${markID(tab.id)}`;
      if (tab.mode === "file" && tab.targetPath && props.draftPaths.includes(tab.targetPath)) {
        expect(app.accessibility(selector)).toMatchObject({ role: "image", name: "Unsaved changes" });
        const mark = app.layout(selector);
        const row = app.layout(`id:${rowID(tab.id)}`);
        expect(mark?.height).toBe(6);
        expect(mark?.width).toBe(6);
        if (id.endsWith("-rtl")) expect((mark?.x ?? 0) + 6).toBe((row?.x ?? 0) + (row?.width ?? 0));
      } else {
        expect(app.count(selector)).toBe(0);
      }
    }
  }
});

test("the RTL mark uses the current translated accessible name", async () => {
  const app = await openUnit(unit, {}, { state: `${unit}-rtl`, locale: "ar" });
  const mark = `id:${markID("file:rtl-draft")}`;
  await app.waitUntil(() => app.accessibility(mark)?.name === "تغييرات غير محفوظة");
  expect(app.accessibility(`id:${unit}-rtl-close`)?.name).toBe("إغلاق");
});

for (const { id, from, steps } of interactions) {
  test(id, async () => {
    const app = await openUnit(unit, {}, { state: from });
    for (const step of steps) {
      if ("press" in step) await app.press(`id:${step.press}`);
      else if (step.key === "Tab") await app.keyboard.press("tab");
      else if (step.key === "Enter") await app.keyboard.press("enter");
      else throw new Error(`Unsupported step in ${id}`);
    }
    expect(probeCount(app, `${from}:press`)).toBe(1);

    if (from === `${unit}-base`) {
      expect(probeCount(app, `${from}:guard:/drafts/base/draft.md,/drafts/base/clean.md`)).toBe(1);
      expect(probeCount(app, `${from}:closed`)).toBe(0);
      expect(app.count(`id:${markID("file:base-draft")}`)).toBe(1);
      expect(app.count(`id:${rowID("file:base-clean")}`)).toBe(1);
    } else if (from === `${unit}-narrow`) {
      const control = `id:${from}-close`;
      expect(app.count(`id:${rowID("file:narrow-clean")}`)).toBe(0);
      expect(app.count(`id:${markID("file:narrow-draft")}`)).toBe(1);
      expect(probeCount(app, `${from}:closed`)).toBe(1);
      expect(app.accessibility(control)?.disabled).toBe(true);
      await expect(app.press(control)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `${from}:press`)).toBe(1);
    } else {
      await app.waitUntil(() => probeCount(app, `${from}:closed`) === 1);
      expect(app.count(`id:${rowID("file:rtl-draft")}`)).toBe(0);
      expect(app.count(`id:${rowID("file:rtl-clean")}`)).toBe(0);
      expect(app.count(`id:${markID("file:rtl-other")}`)).toBe(1);
      expect(probeCount(app, `${from}:guard:/drafts/rtl/notes.md,/drafts/rtl/outline.md`)).toBe(1);
      expect(probeCount(app, `${from}:closed`)).toBe(1);
    }
  });
}

test("without a directory, close returns before asking the draft owner", async () => {
  const id = `${unit}-empty`;
  const app = await openUnit(unit, {}, { state: id });
  await app.press(`id:${id}-close`);
  expect(probeCount(app, `${id}:press`)).toBe(1);
  expect(probeCount(app, `${id}:guard:`)).toBe(0);
  expect(probeCount(app, `${id}:closed`)).toBe(0);
});

test("without draft information, close leaves file tabs in place", async () => {
  const id = `${unit}-narrow`;
  const app = await openUnit(unit, {}, { state: id, withoutDraftOwner: "true" });
  await app.press(`id:${id}-close`);
  expect(app.count(`id:${rowID("file:narrow-clean")}`)).toBe(1);
  expect(probeCount(app, `${id}:press`)).toBe(1);
  expect(probeCount(app, `${id}:closed`)).toBe(0);
});
