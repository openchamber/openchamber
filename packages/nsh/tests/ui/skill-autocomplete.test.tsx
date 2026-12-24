import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { skillAutocompleteStates } from "../../src/ui/skill-autocomplete.states";
import interactions from "../../units/skill-autocomplete/interactions.json";
import reactDark from "../../units/skill-autocomplete/react.dark.layout.json";
import reactLight from "../../units/skill-autocomplete/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "skill-autocomplete";
const BASE = `${UNIT}-base`;
const LOADING = `${UNIT}-loading`;
const CLOSED = `${UNIT}-closed`;
const OVERFLOW = `${UNIT}-overflow`;
const row = (id: string, index: number) => `id:${id}-row-${index}`;
const keys = new Map([["ArrowDown", "down"], ["ArrowUp", "up"], ["Enter", "enter"], ["Tab", "tab"], ["Escape", "escape"]]);
const focusQuery = (app: App, id: string) => app.keyboard.press(id === `${OVERFLOW}-query` ? "f7" : "f6");

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text?: string;
};

async function play(app: App, interaction: (typeof interactions)[number]) {
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("focus" in step && step.focus) await focusQuery(app, step.focus);
    else if ("hover" in step) await app.hover(`id:${step.hover}`);
    else if ("key" in step && step.key) await app.keyboard.press(keys.get(step.key) ?? step.key);
    else if ("type" in step && step.type) await app.type(`id:${step.type}`, step.text);
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("SkillAutocomplete", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's visible states, height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const { id, interaction } of skillAutocompleteStates.filter((state) => !state.mobile)) {
        const expected = react.nodes.find((node: ReferenceNode) => node.testID === id);
        if (interaction === "closed") {
          expect(expected).toBeUndefined();
          expect(app.count(`id:${id}`)).toBe(0);
          continue;
        }
        if (!expected) throw new Error(`React did not draw ${id}`);
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const text = app.texts().join("").trim().toLowerCase();
    for (const node of reactLight.nodes) {
      if (node.text && !app.layout(`id:${node.testID}`)?.clipped) expect(text).toContain(node.text.trim().toLowerCase());
    }
  });

  test("offers the name, description and scope in a row without an extra popup", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility(`id:${BASE}`)).toMatchObject({ role: "listbox", name: "Skills" });
    const names = ["oc-scroll", "review", "system:lint"];
    for (const [index, name] of names.entries()) {
      expect(app.accessibility(row(BASE, index))).toMatchObject({ role: "option", name, selected: index === 0 });
    }
    expect(app.accessibility(row(BASE, 0))?.description).toBe("First details");
    expect(app.shows(`${row(BASE, 0)} >> text:First details`)).toBe(true);
    expect(app.texts().map((text) => text.toLowerCase())).toContain("project");
    expect(app.accessibility(`id:${BASE}-query`)?.name).toBe("Skill query");
    for (const [id, name] of [[BASE, "Outside"], [CLOSED, "Open skills"], [LOADING, "Finish loading"]]) {
      expect(app.accessibility(`id:${id}-action`)).toMatchObject({ role: "button", name });
    }
    await focusQuery(app, `${BASE}-query`);
    const before = app.texts();
    await app.hover(row(BASE, 0));
    await app.keyboard.press("down");
    expect(app.accessibility(row(BASE, 1))?.selected).toBe(true);
    expect(app.texts()).toEqual(before);
    expect(probeCount(app, `${BASE}-select-review`)).toBe(0);
  });

  test("draws the supplied fuzzy and alphabetical ranks, keeping project results first", async () => {
    const app = await openUnit(UNIT);
    for (const [variant, names] of [
      ["ranked", ["opsx-apply", "openspec-apply-change", "apple-design"]],
      ["project-first", ["apple-design", "apply"]],
      ["alphabetical", ["beta", "alpha", "zebra"]],
    ] as const) {
      names.forEach((name, index) => expect(app.accessibility(row(`${UNIT}-${variant}`, index))?.name).toBe(name));
    }
    expect(app.count(row(`${UNIT}-ranked`, 3))).toBe(0);
  });

  test("respects explicit placement height and hides the keyboard hint on mobile", async () => {
    const desktop = await openUnit(UNIT);
    const below = desktop.layout(`id:${UNIT}-below`);
    const frame = desktop.layout(`id:${UNIT}-below-frame`);
    expect(below?.height).toBe(120);
    expect((below?.y ?? 0) - (frame?.y ?? 0)).toBe(48);

    const mobile = await openUnit(`${UNIT}-mobile`);
    expect(mobile.layout(`id:${UNIT}-mobile`)?.height).toBe(120);
    expect(mobile.layout(`id:${UNIT}-mobile-below`)?.height).toBe(120);
    await mobile.waitUntil(() => mobile.texts().some((text) => text.toLowerCase() === "projekt"));
    expect(mobile.texts()).not.toContain("↑↓ navigate • Enter select • Esc close");
    expect(mobile.texts()).not.toContain("↑↓ navigieren • Enter auswählen • Esc schließen");
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(UNIT);
      const loadingHeight = app.layout(`id:${LOADING}`)?.height;
      if (interaction.from === LOADING) {
        expect(app.accessibility(`id:${LOADING} >> label:Loading...`)).toMatchObject({ role: "image", name: "Loading..." });
        expect(app.shows(`id:${LOADING} >> text:No skills found`)).toBe(false);
      }
      await play(app, interaction);
      switch (interaction.id) {
        case `${UNIT}-opened`:
          expect(app.accessibility(row(CLOSED, 0))?.selected).toBe(true);
          break;
        case `${UNIT}-arrow-highlight`:
        case `${UNIT}-hover-highlight`:
          expect(app.accessibility(row(BASE, 1))?.selected).toBe(true);
          break;
        case `${UNIT}-scroll-to-wrapped-option`:
          expect(app.accessibility(row(OVERFLOW, 11))?.selected).toBe(true);
          await app.waitUntil(() => app.layout(row(OVERFLOW, 11))?.clipped === false);
          break;
        case `${UNIT}-pressed`:
        case `${UNIT}-accepted-with-tab`:
          expect(probeCount(app, `${BASE}-select-system:lint`)).toBe(1);
          expect(app.count(`id:${BASE}`)).toBe(0);
          break;
        case `${UNIT}-accepted-with-enter`:
          expect(probeCount(app, `${BASE}-select-review`)).toBe(1);
          expect(app.count(`id:${BASE}`)).toBe(0);
          break;
        case `${UNIT}-escaped`:
        case `${UNIT}-outside`:
          expect(probeCount(app, `${BASE}-close`)).toBe(1);
          expect(app.count(`id:${BASE}`)).toBe(0);
          break;
        case `${UNIT}-narrowed`:
          expect(app.accessibility(row(BASE, 0))).toMatchObject({ name: "oc-scroll", selected: true });
          expect(app.count(row(BASE, 1))).toBe(0);
          break;
        case `${UNIT}-loaded-empty`:
          expect(app.shows(`id:${LOADING} >> label:Loading...`)).toBe(false);
          expect(app.shows(`id:${LOADING} >> text:No skills found`)).toBe(true);
          expect(app.layout(`id:${LOADING}`)?.height).toBe(loadingHeight);
          break;
        case `${UNIT}-loaded-results`:
          expect(app.accessibility(row(`${UNIT}-loading-results`, 0))).toMatchObject({ name: "oc-scroll", selected: true });
          expect(app.shows(`id:${UNIT}-loading-results >> label:Loading...`)).toBe(false);
          break;
      }
    });
  }

  test("wraps in both directions and accepts Ctrl+N and Ctrl+P from the query field", async () => {
    const app = await openUnit(UNIT);
    await focusQuery(app, `${BASE}-query`);
    await app.keyboard.press("ctrl+p");
    expect(app.accessibility(row(BASE, 2))?.selected).toBe(true);
    await app.keyboard.press("ctrl+n");
    expect(app.accessibility(row(BASE, 0))?.selected).toBe(true);
    await app.keyboard.press("enter");
    expect(probeCount(app, `${BASE}-select-oc-scroll`)).toBe(1);
  });

  test("no results cannot be selected by keyboard or press", async () => {
    const app = await openUnit(UNIT);
    await focusQuery(app, `${BASE}-query`);
    await app.type(`id:${BASE}-query`, "missing");
    await app.keyboard.press("down");
    await app.keyboard.press("enter");
    await app.keyboard.press("tab");
    expect(app.shows(`id:${BASE} >> text:No skills found`)).toBe(true);
    expect(app.count(row(BASE, 0))).toBe(0);
    expect(probeCount(app, `${BASE}-select-oc-scroll`)).toBe(0);
    expect(probeCount(app, `${BASE}-select-review`)).toBe(0);
    expect(probeCount(app, `${BASE}-select-system:lint`)).toBe(0);
  });

  test("visible options each call selection once and a denied option cannot be pressed", async () => {
    const names = ["oc-scroll", "review", "system:lint"];
    for (const [index, name] of names.entries()) {
      const app = await openUnit(UNIT);
      await expect(app.press("label:disabled-skill")).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
      expect(probeCount(app, `${BASE}-select-disabled-skill`)).toBe(0);
      await app.press(row(BASE, index));
      expect(probeCount(app, `${BASE}-select-${name}`)).toBe(1);
      expect(probeCount(app, `${BASE}-close`)).toBe(0);
    }
  });
});
