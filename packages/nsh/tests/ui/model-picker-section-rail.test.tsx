import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { modelPickerSectionRailStates } from "../../src/ui/model-picker-section-rail.states";
import reactDark from "../../units/model-picker-section-rail/react.dark.layout.json";
import reactLight from "../../units/model-picker-section-rail/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...modelPickerSectionRailStates];
const BASE = "model-picker-section-rail-base";
const center = (box: { y: number; height: number }) => box.y + box.height / 2;

describe("ModelPickerSectionRail", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("model-picker-section-rail", { colorScheme: scheme });
      let compared = 0;
      for (const { id } of states) {
        for (const node of react.nodes.filter((entry: { testID: string | null }) => entry.testID === id || entry.testID?.startsWith(`${id}-`) === true)) {
          const testID = node.testID;
          if (!testID || testID.endsWith("-frame")) continue;
          compared += 1;
          expectReactBox({ testID, height: app.layout(`id:${testID}`)?.height, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
            testID, height: node.bounds.height, fill: node.background,
          });
        }
      }
      expect(compared).toBeGreaterThan(states.length);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("model-picker-section-rail");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("short labels tell apart providers that share a first word", async () => {
    const app = await openUnit("model-picker-section-rail");
    const texts = app.texts();
    for (const label of ["Zen", "Go", "EU", "US"]) expect(texts).toContain(label);
    expect(app.layout("id:model-picker-section-rail-sublabels-provider:opencode")?.height).toBe(36);
    expect(app.layout("id:model-picker-section-rail-sublabels-provider:anthropic")?.height).toBe(32);
    expect(app.layout("id:model-picker-section-rail-base-provider:openai")?.height).toBe(32);
  });

  test("the rail is a navigation landmark named by ariaLabel, each section a button named by its label", async () => {
    const app = await openUnit("model-picker-section-rail");
    expect(app.accessibility(`id:${BASE}`)).toMatchObject({ role: "navigation", label: "Models" });
    expect(app.accessibility("id:model-picker-section-rail-translated")).toMatchObject({ role: "navigation", label: "Моделі" });
    for (const [key, label] of [["favorites", "Favorites"], ["recent", "Recent"], ["provider:anthropic", "Anthropic"], ["provider:openai", "OpenAI"], ["provider:google", "Google"]]) {
      expect(app.accessibility(`id:${BASE}-${key}`)).toMatchObject({ role: "button", label, disabled: false });
    }
    expect(app.accessibility("id:model-picker-section-rail-long-labels-provider:amazon-bedrock")?.label).toBe("Amazon Bedrock (EU Frankfurt)");
  });

  test("pressing a section jumps to it once, pinned or provider", async () => {
    const app = await openUnit("model-picker-section-rail");
    await app.press(`id:${BASE}-favorites`);
    expect(probeCount(app, `${BASE}:jump:favorites`)).toBe(1);
    await app.press(`id:${BASE}-provider:anthropic`);
    expect(probeCount(app, `${BASE}:jump:provider:anthropic`)).toBe(1);
    await app.press("id:model-picker-section-rail-no-reorder-provider:openai");
    expect(probeCount(app, "model-picker-section-rail-no-reorder:jump:provider:openai")).toBe(1);
    expect(probeCount(app, `${BASE}:jump:recent`)).toBe(0);
  });

  test("Tab walks the sections in order, Enter and Space jump", async () => {
    const app = await openUnit("model-picker-section-rail");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${BASE}:jump:favorites`)).toBe(1);
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(probeCount(app, `${BASE}:jump:recent`)).toBe(1);
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${BASE}:jump:provider:anthropic`)).toBe(1);
  });

  test("the active section takes the selection fill, the others none", async () => {
    const app = await openUnit("model-picker-section-rail");
    for (const id of [`${BASE}-provider:openai`, "model-picker-section-rail-pinned-active-favorites"]) {
      const react = reactLight.nodes.find((node: { testID: string | null }) => node.testID === id);
      expect(react?.background).toBeTruthy();
      expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: react?.background });
    }
    expect(app.viewStyle(`id:${BASE}-provider:anthropic`)?.backgroundColor ?? null).toBeNull();
    expect(app.viewStyle("id:model-picker-section-rail-none-active-favorites")?.backgroundColor ?? null).toBeNull();
  });

  test("a separator stands between pinned and provider sections only when both are there", async () => {
    const app = await openUnit("model-picker-section-rail");
    expect(app.count(`id:${BASE}-separator`)).toBe(1);
    expect(app.count("id:model-picker-section-rail-providers-only-separator")).toBe(0);
    expect(app.count("id:model-picker-section-rail-pinned-only-separator")).toBe(0);
    expect(app.count("id:model-picker-section-rail-empty-separator")).toBe(0);
    expect(app.count("id:model-picker-section-rail-empty")).toBe(1);
  });

  test("dragging a provider onto another reorders once and does not jump", async () => {
    const app = await openUnit("model-picker-section-rail");
    const from = app.layout(`id:${BASE}-provider:anthropic`);
    const to = app.layout(`id:${BASE}-provider:google`);
    if (!from || !to) throw new Error("rail buttons are not laid out");
    await app.drag(`id:${BASE}-provider:anthropic`, { y: center(to) - center(from) });
    expect(probeCount(app, `${BASE}:reorder:anthropic:google`)).toBe(1);
    expect(probeCount(app, `${BASE}:jump:provider:anthropic`)).toBe(0);
  });

  test("the move that starts a drag counts toward the drop: 30 pt, then 42 pt more, reaches the third provider", async () => {
    const app = await openUnit("model-picker-section-rail");
    const first = app.layout(`id:${BASE}-provider:anthropic`);
    const second = app.layout(`id:${BASE}-provider:openai`);
    const third = app.layout(`id:${BASE}-provider:google`);
    if (!first || !second || !third) throw new Error("rail buttons are not laid out");
    expect([center(second) - center(first), center(third) - center(second)]).toEqual([36, 36]);
    const x = first.width / 2;
    const y = first.height / 2;
    await app.touch([{
      id: 1,
      actions: [
        { type: "down", target: `id:${BASE}-provider:anthropic` },
        { type: "move", position: { x, y: y + 30 } },
        { type: "move", position: { x, y: y + 72 } },
        { type: "up" },
      ],
    }]);
    expect(probeCount(app, `${BASE}:reorder:anthropic:google`)).toBe(1);
    expect(probeCount(app, `${BASE}:reorder:anthropic:openai`)).toBe(0);
  });

  test("dragging up past the first provider stops at the provider group", async () => {
    const app = await openUnit("model-picker-section-rail");
    await app.drag(`id:${BASE}-provider:google`, { y: -400 });
    expect(probeCount(app, `${BASE}:reorder:google:anthropic`)).toBe(1);
  });

  test("a drag shorter than the activation distance is not a reorder", async () => {
    const app = await openUnit("model-picker-section-rail");
    await app.drag(`id:${BASE}-provider:anthropic`, { y: 4 });
    expect(app.storage()["__probe__"]?.includes(":reorder:") ?? false).toBe(false);
  });

  test("without onReorderProvider or with one provider nothing drags", async () => {
    const app = await openUnit("model-picker-section-rail");
    const from = app.layout("id:model-picker-section-rail-no-reorder-provider:anthropic");
    const to = app.layout("id:model-picker-section-rail-no-reorder-provider:google");
    if (!from || !to) throw new Error("rail buttons are not laid out");
    await app.drag("id:model-picker-section-rail-no-reorder-provider:anthropic", { y: center(to) - center(from) });
    await app.drag("id:model-picker-section-rail-single-provider-provider:anthropic", { y: -40 });
    expect(app.storage()["__probe__"]?.includes(":reorder:") ?? false).toBe(false);
    expect(app.count("id:model-picker-section-rail-no-reorder-providers")).toBe(0);
    expect(app.count("id:model-picker-section-rail-single-provider-providers")).toBe(0);
    expect(app.count(`id:${BASE}-providers`)).toBe(1);
  });

  test("the active section is scrolled into view in an overflowing rail", async () => {
    const app = await openUnit("model-picker-section-rail");
    const rail = app.layout("id:model-picker-section-rail-overflow");
    const active = app.layout("id:model-picker-section-rail-overflow-provider:openrouter");
    if (!rail || !active) throw new Error("rail is not laid out");
    expect(rail.height).toBe(160);
    expect(active.y + active.height).toBeLessThanOrEqual(rail.y + rail.height + 0.5);
    expect(active.y).toBeGreaterThanOrEqual(rail.y);
  });
});

describe("ModelPickerSectionRail inside ModelPickerList", () => {
  test("Tab to a rail button and Enter jumps to its section without selecting the highlighted model", async () => {
    const app = await openUnit("model-picker-section-rail", {}, { integration: "model-picker-list", state: "model-picker-list-rail" });
    const recent = "role:navigation[Models] >> role:button[Recent]";
    const favorites = "role:navigation[Models] >> role:button[Favorites]";
    expect(app.viewStyle(recent)?.backgroundColor ?? null).toBeNull();
    const activeFill = reactLight.nodes.find((node: { testID: string | null }) => node.testID === "model-picker-section-rail-pinned-active-favorites")?.background;
    expectReactBox({ id: "favorites", fill: app.viewStyle(favorites)?.backgroundColor ?? null }, { id: "favorites", fill: activeFill });
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    // Focus moves on, because React lays its keyboard focus fill over the selection.
    await app.keyboard.press("tab");
    expectReactBox({ id: "recent", fill: app.viewStyle(recent)?.backgroundColor ?? null }, { id: "recent", fill: activeFill });
    expect(app.viewStyle(favorites)?.backgroundColor ?? null).toBeNull();
    expect(app.storage()["__probe__"]?.includes(":select:") ?? false).toBe(false);
  });
});
