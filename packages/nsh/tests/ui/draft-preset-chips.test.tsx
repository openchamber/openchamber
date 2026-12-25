import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { DRAFT_PRESET_STARTERS, draftPresetChipsStates } from "../../src/ui/draft-preset-chips.states";
import reactDark from "../../units/draft-preset-chips/react.dark.layout.json";
import reactLight from "../../units/draft-preset-chips/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = draftPresetChipsStates.flatMap((state) => [
  state.id, `${state.id}-frame`, `${state.id}-row`, `${state.id}-add`,
  ...DRAFT_PRESET_STARTERS.flatMap((_ref, index) => [`${state.id}-chip-${index}`, `${state.id}-chip-${index}-run`]),
]);

describe("DraftPresetChips", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("draft-preset-chips", { colorScheme: scheme });
      for (const id of ids) {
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
    const app = await openUnit("draft-preset-chips");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a chip submits its starter once, and the add button opens the picker and loads it", async () => {
    const app = await openUnit("draft-preset-chips");
    expect(app.texts()).toContain(t("chat.draftPresets.explore.label"));
    await app.press("id:starters-wide-chip-0-run");
    expect(probeCount(app, "starters-wide-submit")).toBe(1);
    expect(app.accessibility("id:starters-wide-add")?.label).toBe(t("chat.draftStarters.add"));
    await app.press("id:starters-wide-add");
    await app.waitFor("id:starters-wide-add-dialog");
    expect(probeCount(app, "starters-wide-ensure-loaded")).toBeGreaterThan(0);
  });

  test("removing a personal chip calls remove once", async () => {
    const app = await openUnit("draft-preset-chips");
    expect(app.count("id:starters-wide-chip-1-remove")).toBe(0);
    await app.hover("id:starters-wide-chip-1");
    const remove = app.accessibility("id:starters-wide-chip-1-remove");
    expect(remove?.label).toBe(t("chat.draftStarters.remove"));
    await app.press("id:starters-wide-chip-1-remove");
    expect(probeCount(app, "starters-wide-remove")).toBe(1);
  });

  test("chips past the column's width move out of the row, and the row is as wide as React's", async () => {
    const app = await openUnit("draft-preset-chips");
    for (const state of draftPresetChipsStates) {
      const frame = app.layout(`id:${state.id}-frame`);
      const row = app.layout(`id:${state.id}-row`);
      const add = app.layout(`id:${state.id}-add`);
      const expected = reactLight.nodes.find((node: { testID: string | null }) => node.testID === `${state.id}-row`);
      expect(frame).not.toBeNull();
      expect(row).not.toBeNull();
      expect(add).not.toBeNull();
      if (!frame || !row || !add) return;
      // The row fills its column instead of growing to hold every chip.
      expect(row.width).toBeLessThanOrEqual(frame.width + 1);
      if (expected) expect(Math.abs(row.width - expected.bounds.width)).toBeLessThanOrEqual(1);
      expect(add.x).toBeGreaterThanOrEqual(frame.x - 1);
      expect(add.x + add.width).toBeLessThanOrEqual(frame.x + frame.width + 1);
    }
  });

  test("a finger held on the add button for 600 ms shows its hint, and lifting does not open the picker", async () => {
    const app = await openUnit("draft-preset-chips", { platform: "ios", clock: {} });
    const hint = `text:${t("chat.draftStarters.add")}`;
    await app.dragAndHold("id:starters-wide-add", { x: 0 }, { hold: 500 });
    expect(app.shows(hint)).toBe(false);
    await app.clock?.runFor(150);
    expect(app.shows(hint)).toBe(true);
    await app.drop();
    await app.clock?.runFor(1000);
    expect(app.shows("id:starters-wide-add-dialog")).toBe(false);
    expect(app.shows(hint)).toBe(true);
    await app.clock?.runFor(1000);
    expect(app.shows(hint)).toBe(false);
    await app.press("id:starters-wide-add");
    await app.waitFor("id:starters-wide-add-dialog");
  });
});
