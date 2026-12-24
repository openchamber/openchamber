import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  finishedWorktreesSettingsIds as ids,
  finishedWorktreesSettingsStates as states,
  finishedWorktreesSettingsUnit as unit,
} from "../../src/ui/finished-worktrees-settings.states";
import interactions from "../../units/finished-worktrees-settings/interactions.json";
import reactDark from "../../units/finished-worktrees-settings/react.dark.layout.json";
import reactLight from "../../units/finished-worktrees-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";

const selector = (id: string) => `id:${id}`;

const english = {
  title: "Finished worktrees",
  done: "Archive a worktree when you mark it done",
  merged: "Archive a worktree after its PR is merged",
  hint: "More information",
  info: "Archiving removes the worktree folder; its branch, changes and sessions wait in Archive, ready to restore. Nothing is archived while an agent is working there.",
};

const arabic = {
  title: "أشجار العمل المنتهية",
  done: "أرشفة شجرة العمل عند تعليمها كمنجزة",
  merged: "أرشفة شجرة العمل بعد دمج طلب السحب (PR) الخاص بها",
  hint: "مزيد من المعلومات",
  info: "تزيل الأرشفة مجلد شجرة العمل، ويبقى فرعها وتغييراتها وجلساتها في الأرشيف جاهزة للاستعادة. لا يُؤرشف شيء ما دام وكيل يعمل فيها.",
};

function controls(copy: typeof english) {
  return (id: string): string => {
    if (id === ids.hint) return `role:button[${copy.hint}]`;
    if (id === ids.tooltip) return `text:${copy.info}`;
    if (id === ids.done || id === ids.merged) return `role:button[${id === ids.done ? copy.done : copy.merged}]`;
    if (id === ids.doneCheckbox || id === ids.mergedCheckbox) {
      return `role:button[${id === ids.doneCheckbox ? copy.done : copy.merged}] >> role:checkbox`;
    }
    return selector(id);
  };
}

function expectRow(app: App, row: string, checkbox: string, label: string, checked: boolean) {
  const selector = controls(label === arabic.done || label === arabic.merged ? arabic : english);
  expect(app.accessibility(selector(row))).toMatchObject({ role: "button", name: label, pressed: String(checked) });
  const box = app.accessibility(selector(checkbox));
  expect(box).toMatchObject({ role: "checkbox", checked: String(checked) });
  expect(box?.name ?? "").toBe("");
  expect(app.enabled(selector(row))).toBe(true);
  expect(app.enabled(selector(checkbox))).toBe(true);
}

function expectCalls(app: App, done: readonly [number, number], merged: readonly [number, number]) {
  expect([probeCount(app, "archive-on-done:true"), probeCount(app, "archive-on-done:false")]).toEqual(done);
  expect([probeCount(app, "archive-after-merge:true"), probeCount(app, "archive-after-merge:false")]).toEqual(merged);
}

type Counts = readonly [number, number];
type Outcome = { done?: boolean; merged?: boolean; hint?: boolean; doneCalls?: Counts; mergedCalls?: Counts };

const outcomes = new Map<string, Outcome>(Object.entries({
  "press-done-row": { done: true, doneCalls: [1, 0] },
  "press-done-checkbox": { done: true, doneCalls: [1, 0] },
  "press-merged-row": { merged: true, mergedCalls: [1, 0] },
  "press-merged-checkbox": { merged: true, mergedCalls: [1, 0] },
  "press-both": { done: true, merged: true, doneCalls: [1, 0], mergedCalls: [1, 0] },
  "keyboard-done-row": { doneCalls: [1, 1] },
  "keyboard-done-checkbox": { done: true, doneCalls: [1, 0] },
  "keyboard-merged-row": { mergedCalls: [1, 1] },
  "keyboard-merged-checkbox": { merged: true, mergedCalls: [1, 0] },
  "hint-hover": { hint: true },
  "hint-focus": { hint: true },
  "hint-keyboard": {},
  "hint-toggle": {},
  "hint-outside": { done: true, doneCalls: [1, 0] },
  "hint-narrow": { hint: true },
  "hint-rtl": { hint: true },
} satisfies Record<string, Outcome>));

describe("FinishedWorktreesSettings", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the React boxes, fills, and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      // The section has no id or role in NSH. It is the only view in the frame, which React measures alike.
      const find = (id: string) => id === ids.section ? selector(`${unit}-base-frame`) : controls(english)(id);
      const expected = [`${unit}-base-frame`, ids.section, ids.hint, ids.done, ids.doneCheckbox, ids.merged, ids.mergedCheckbox];
      expect(react.nodes.map((node: { testID: string | null }) => node.testID).sort()).toEqual([...expected].sort());
      for (const node of react.nodes) {
        const target = find(node.testID);
        expect({ id: node.testID, count: app.count(target) }).toEqual({ id: node.testID, count: 1 });
        expectReactBox({ id: node.testID, height: app.layout(target)?.height, fill: app.viewStyle(target)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
      expect(app.texts()).toContain(english.title);
      for (const node of react.nodes) if (node.text) expect(app.texts()).toContain(node.text);
      for (const id of [ids.doneCheckbox, ids.mergedCheckbox]) {
        const hover = react.nodes.find((node: { testID: string | null }) => node.testID === id)?.states?.hover?.background ?? null;
        await app.hover(find(id));
        expectReactBox({ id, hover: app.viewStyle(find(id))?.backgroundColor ?? null }, { id, hover });
      }
    });
  }

  for (const state of states) {
    test(`reflects the stored preferences and locale in ${state.id}`, async () => {
      const app = await openUnit(state.id);
      const frame = selector(`${state.id}-frame`);
      await app.waitFor(frame);
      const copy = state.locale === "ar" ? arabic : english;
      const target = controls(copy);
      const tooltip = target(ids.tooltip);
      expect(app.layout(frame)?.width).toBe(state.width);
      expect(app.texts()).toContain(copy.title);
      expectRow(app, ids.done, ids.doneCheckbox, copy.done, state.worktreeArchiveOnDoneEnabled);
      expectRow(app, ids.merged, ids.mergedCheckbox, copy.merged, state.mergedWorktreeCleanupEnabled);
      expect(app.accessibility(target(ids.hint))).toMatchObject({ role: "button", name: copy.hint, expanded: false });
      expect(app.shows(tooltip)).toBe(false);
      expectCalls(app, [0, 0], [0, 0]);

      const row = app.layout(target(ids.done))!;
      const box = app.layout(target(ids.doneCheckbox))!;
      const inset = state.direction === "rtl" ? row.x + row.width - box.x - box.width : box.x - row.x;
      expect(inset).toBe(0);
    });
  }

  for (const interaction of interactions) {
    const name = interaction.id.slice(unit.length + 1);
    test(`plays ${name}`, async () => {
      const app = await openUnit(interaction.from, { clock: {} });
      const copy = interaction.from === `${unit}-rtl` ? arabic : english;
      const selector = controls(copy);
      const tooltip = selector(ids.tooltip);
      await app.waitFor(selector(`${interaction.from}-frame`));
      const outcome = outcomes.get(name);
      if (!outcome) throw new Error(`Missing expected outcome for ${interaction.id}`);
      const { done = false, merged = false, hint = false, doneCalls = [0, 0], mergedCalls = [0, 0] } = outcome;
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(selector(step.press));
        if ("hover" in step && step.hover) {
          await app.hover(selector(step.hover));
          await app.clock?.runFor(200);
          expect(app.shows(tooltip)).toBe(false);
        }
        if ("key" in step && step.key) {
          await app.keyboard.press(step.key.toLowerCase());
          if (step.key === "Escape") expect(app.accessibility(selector(ids.hint))?.expanded).toBe(false);
          if (step.key === "Enter" && name.endsWith("-checkbox")) expectCalls(app, [0, 0], [0, 0]);
        }
        if (step.waitFor) {
          await app.waitFor(selector(step.waitFor));
          expect(app.accessibility(selector(ids.hint))?.expanded).toBe(true);
        }
      }
      expectRow(app, ids.done, ids.doneCheckbox, copy.done, done);
      expectRow(app, ids.merged, ids.mergedCheckbox, copy.merged, merged);
      expectCalls(app, doneCalls, mergedCalls);
      expect(app.accessibility(selector(ids.hint))?.expanded).toBe(hint);
      if (hint) {
        expect(app.texts()).toContain(copy.info);
      } else {
        await app.waitFor(tooltip, { state: "gone" });
      }
    });
  }

  test("a touch opens and closes the info hint", async () => {
    const selector = controls(english);
    const tooltip = selector(ids.tooltip);
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    await app.press(selector(ids.hint));
    await app.waitFor(tooltip);
    expect(app.texts()).toContain(english.info);
    await app.press(selector(ids.hint));
    await app.waitFor(tooltip, { state: "gone" });
    expectCalls(app, [0, 0], [0, 0]);
  });
});
