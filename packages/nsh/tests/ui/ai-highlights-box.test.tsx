import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { aiHighlightsBoxStates } from "../../src/ui/ai-highlights-box.states";
import interactions from "../../units/ai-highlights-box/interactions.json";
import reactDark from "../../units/ai-highlights-box/react.dark.layout.json";
import reactLight from "../../units/ai-highlights-box/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "ai-highlights-box";

describe("AIHighlightsBox", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of aiHighlightsBoxStates) {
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

  test("only populated boxes have an insert button, and each press passes the original highlights once", async () => {
    const app = await openUnit(unit);
    for (const { id, props: { highlights } } of aiHighlightsBoxStates) {
      const button = `id:${id}-insert`;
      if (!highlights.length) {
        expect(app.shows(button)).toBe(false);
        expect(probeCount(app, `${id}:onInsert`)).toBe(0);
        continue;
      }

      expect(app.accessibility(button)).toMatchObject({ role: "button", name: "Insert into commit message" });
      expect(app.enabled(button)).toBe(true);
      for (const [index, highlight] of highlights.entries()) {
        expect(app.accessibility(`id:${id}-highlight-${index}`)?.name).toBe(highlight);
      }
      await app.press(button);
      expect(probeCount(app, `${id}:onInsert`)).toBe(1);
      expect(probeCount(app, `${id}:originalHighlights`)).toBe(1);
    }
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit, { platform: "linux", clock: {} });
      for (const step of steps) {
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
      }

      const popup = `id:${from}-insert-tooltip`;
      const inserted = id.endsWith("inserted");
      if (id.endsWith("-tooltip")) {
        expect(app.shows(popup)).toBe(true);
        expect(app.texts()).toContain("Insert tooltip");
        const anchor = app.layout(`id:${from}-insert`)!;
        const tip = app.layout(popup)!;
        expect(anchor.y - tip.y - tip.height).toBe(8);
      } else {
        await app.waitUntil(() => !app.shows(popup));
      }
      expect(probeCount(app, `${from}:onInsert`)).toBe(inserted ? 1 : 0);
      expect(probeCount(app, `${from}:originalHighlights`)).toBe(inserted ? 1 : 0);
    });
  }

  test("Space inserts once and a later Tab opens the next button's tooltip", async () => {
    const app = await openUnit(unit, { clock: {} });
    await app.keyboard.press("tab");
    await app.waitFor("id:ai-highlights-box-base-insert-tooltip");
    await app.keyboard.press("space");
    expect(probeCount(app, "ai-highlights-box-base:onInsert")).toBe(1);
    await app.keyboard.press("tab");
    await app.waitFor("id:ai-highlights-box-highlights-one-insert-tooltip");
    await app.waitUntil(() => !app.shows("id:ai-highlights-box-base-insert-tooltip"));
    expect(probeCount(app, "ai-highlights-box-highlights-one:onInsert")).toBe(0);
  });

  test("a touch hold shows the hint without inserting, then a tap inserts once", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    const button = "id:ai-highlights-box-base-insert";
    const popup = `${button}-tooltip`;
    await app.longPress(button);
    await app.waitFor(popup);
    expect(probeCount(app, "ai-highlights-box-base:onInsert")).toBe(0);
    await app.clock?.runFor(1700);
    await app.waitUntil(() => !app.shows(popup));
    await app.press(button);
    expect(probeCount(app, "ai-highlights-box-base:onInsert")).toBe(1);
  });
});
