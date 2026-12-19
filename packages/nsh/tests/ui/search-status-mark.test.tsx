import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { searchStatusMarkStates } from "../../src/ui/search-status-mark.states";
import interactions from "../../units/search-status-mark/interactions.json";
import reactDark from "../../units/search-status-mark/react.dark.layout.json";
import reactLight from "../../units/search-status-mark/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const unit = "search-status-mark";
const labels = {
  error: "Couldn't search messages. Titles and projects are still searched.",
  errorMessagesOnly: "Couldn't search messages.",
  failed: "The message index couldn't open. Titles and projects are still searched.",
  failedMessagesOnly: "The message index couldn't open.",
};
const arabicLabel = "لا يمكن البحث في الرسائل.";

describe("SearchStatusMark", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of searchStatusMarkStates) {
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
    const app = await openUnit(unit);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("only failures have a named status, including partial results with a failed page", async () => {
    const app = await openUnit(unit);
    await app.waitUntil(() => app.accessibility(`id:${unit}-rtl`)?.name === arabicLabel);
    for (const { id, message, locale } of searchStatusMarkStates) {
      const target = `id:${id}`;
      expect(app.count(target)).toBe(message ? 1 : 0);
      expect(app.count(`${target}-icon`)).toBe(message ? 1 : 0);
      if (!message) continue;
      expect(app.layout(target)?.height).toBe(24);
      expect(app.layout(`${target}-icon`)?.height).toBe(14);
      const status = app.accessibility(target);
      expect(status?.role).toBe("text");
      expect(status?.name).toBe(locale === "ar" ? arabicLabel : labels[message]);
      expect(app.shows(`${target}-tooltip`)).toBe(false);
    }
  });

  for (const scenario of interactions) {
    test(scenario.id, async () => {
      const app = await openUnit(unit, { platform: "linux", clock: {} });
      const target = `id:${scenario.from}`;
      const tooltip = `${target}-tooltip`;
      const state = searchStatusMarkStates.find(({ id }) => id === scenario.from);
      const label = state?.locale === "ar" ? arabicLabel : state?.message ? labels[state.message] : undefined;
      expect(label).toBeDefined();
      await app.waitUntil(() => app.accessibility(target)?.name === label);
      expect(app.shows(tooltip)).toBe(false);

      for (const step of scenario.steps) {
        if (step.hover) {
          await app.hover(`id:${step.hover}`);
          await app.clock?.runFor(200);
          expect(app.shows(tooltip)).toBe(false);
        }
        if (step.waitFor) {
          await app.waitFor(`id:${step.waitFor}`);
          await app.waitUntil(() => label !== undefined && app.texts().includes(label));
          const anchor = app.layout(target);
          expect(app.layout(tooltip)?.y).toBe((anchor?.y ?? 0) + 28);
        }
        if (step.key) {
          await app.keyboard.press(step.key.toLowerCase());
          await app.waitUntil(() => !app.shows(tooltip));
          expect(app.accessibility(target)?.name).toBe(label);
        }
      }
    });
  }

  test("Tab never opens a tooltip on the static mark", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} });
    await app.keyboard.press("tab");
    await app.clock?.runFor(600);
    for (const { id } of searchStatusMarkStates) {
      expect(app.shows(`id:${id}-tooltip`)).toBe(false);
    }
  });

  test("a touch long press reveals the hint temporarily", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    const mark = `id:${unit}-error`;
    const tooltip = `${mark}-tooltip`;
    expect(app.shows(tooltip)).toBe(false);
    await app.longPress(mark);
    await app.waitFor(tooltip);
    await app.waitUntil(() => app.texts().includes(labels.error));
    await app.clock?.runFor(1200);
    expect(app.shows(tooltip)).toBe(true);
    await app.waitUntil(() => !app.shows(tooltip));
  });
});
