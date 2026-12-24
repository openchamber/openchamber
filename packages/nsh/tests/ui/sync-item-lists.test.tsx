import { describe, expect, test } from "nsh/test";

import { syncItemListsStates } from "../../src/ui/sync-item-lists.states";
import interactions from "../../units/sync-item-lists/interactions.json";
import reactDark from "../../units/sync-item-lists/react.dark.layout.json";
import reactLight from "../../units/sync-item-lists/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";

const mixed = "sync-item-lists-mixed";
const trigger = `id:${mixed}-trigger`;
const list = `id:${mixed}-list`;
const summary = "Чекає тут: 7 · Не синхронізується: 3";
const stepsByCase: ReadonlyArray<{
  id: string;
  steps: ReadonlyArray<{ press?: string; hover?: string; key?: string; waitFor?: string }>;
}> = interactions;

const reasons = [
  "Local tool · налаштовано лише на іншій машині",
  "Private tool · чекає на свої секрети",
  "credential · чекає на свої секрети",
  "project · його проєкту немає на цій машині",
  "Notes · його проєкту немає на цій машині",
  "Saved views · його проєкту немає на цій машині",
  "Offline task · чекає, поки його можна буде застосувати тут",
  "Recording · більше 5 МБ",
  "Archive · сховище акаунта заповнене",
  "local-profile · належить лише цій машині",
];

describe("SyncItemLists", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("sync-item-lists", { colorScheme: scheme });
      for (const { id } of syncItemListsStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: expected ? 1 : 0 });
      }
      expectHeightsAndFills(app, react);
    });

    test(`the trigger takes React's hover colors, ${scheme}`, async () => {
      const app = await openUnit("sync-item-lists", { colorScheme: scheme });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === `${mixed}-trigger`);
      await app.hover(trigger);
      expectReactBox({ id: `${mixed}-trigger`, hover: app.viewStyle(trigger)?.backgroundColor ?? null }, {
        id: `${mixed}-trigger`, hover: expected?.states.hover.background ?? null,
      });
      expect(app.spanStyle(`${trigger} >> text:${summary}`).color).toBe(expected?.states.hover.color);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("sync-item-lists");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("has a named disclosure button for each visible summary", async () => {
    const app = await openUnit("sync-item-lists");
    for (const [state, name, expanded] of [
      ["mixed", summary, false],
      ["open", summary, true],
      ["waiting", "Чекає тут: 7", false],
      ["skipped", "Не синхронізується: 3", false],
      ["narrow", "Не синхронізується: 1", true],
      ["rtl", "Чекає тут: 1", true],
    ] as const) {
      expect(app.accessibility(`id:sync-item-lists-${state}-trigger`)).toMatchObject({
        role: "button", name, expanded,
      });
    }
    expect(app.accessibility("id:sync-item-lists-open-list")?.role).toBe("list");
  });

  test("empty and lazy-only lists have no control to activate", async () => {
    const app = await openUnit("sync-item-lists");
    for (const state of ["empty", "lazy"]) {
      const id = `sync-item-lists-${state}`;
      expect(app.count(`id:${id}`)).toBe(0);
      await expect(app.press(`id:${id}-trigger`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
      expect(probeCount(app, `${id}:open`)).toBe(0);
    }
  });

  for (const { id, steps } of stepsByCase) {
    test(id, async () => {
      const app = await openUnit("sync-item-lists", { clock: {} });
      expect(app.shows(list)).toBe(false);
      for (const step of steps) {
        if (step.press) await app.press(`id:${step.press}`);
        if (step.hover) await app.hover(`id:${step.hover}`);
        if (step.key) await app.keyboard.press(step.key.toLowerCase());
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      if (!steps.some((step) => step.waitFor)) {
        expect(app.accessibility(trigger)?.expanded).toBe(false);
        expect(probeCount(app, `${mixed}:open`)).toBe(0);
        if (steps.some((step) => step.key === "Tab")) {
          expect(app.viewStyle(trigger)?.backgroundColor ?? null).not.toBeNull();
        }
        return;
      }

      expect(app.accessibility(trigger)?.expanded).toBe(true);
      expect(probeCount(app, `${mixed}:open`)).toBe(1);
      for (const [index, text] of reasons.entries()) {
        expect(app.shows(`id:${mixed}-row-${index}`)).toBe(true);
        expect(app.accessibility(`id:${mixed}-row-${index}`)?.name).toBe(text);
      }
      expect(app.count(`id:${mixed}-row-${reasons.length}`)).toBe(0);

      if (steps.some((step) => step.press)) await app.press(trigger);
      else await app.keyboard.press("space");
      await app.waitUntil(() => !app.shows(list));
      expect(app.accessibility(trigger)?.expanded).toBe(false);
      expect(probeCount(app, `${mixed}:open`)).toBe(1);
      expect(probeCount(app, `${mixed}:close`)).toBe(1);
    });
  }
});
