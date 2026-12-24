import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { promptNavigatorRailStates } from "../../src/ui/prompt-navigator-rail.states";
import interactions from "../../units/prompt-navigator-rail/interactions.json";
import reactDark from "../../units/prompt-navigator-rail/react.dark.layout.json";
import reactLight from "../../units/prompt-navigator-rail/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const prefix = "prompt-navigator-rail-";
const search = `id:${prefix}search-search`;
const option = (state: string, turn: string) => `id:${prefix}${state}-row-${state}-${turn}`;
const selected = (app: App, state: string, turn: string) => app.accessibility(option(state, turn))?.selected;
const keyNames = new Map([["ArrowDown", "down"], ["ArrowUp", "up"]]);

function openRail(state: string, keyboard = false) {
  return openUnit("prompt-navigator-rail", { clock: {} }, { railState: `${prefix}${state}`, keyboard: String(keyboard) });
}

describe("PromptNavigatorRail", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("prompt-navigator-rail", { colorScheme: scheme });
      for (const { id } of promptNavigatorRailStates) {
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
    const app = await openUnit("prompt-navigator-rail");
    const texts = app.texts();
    for (const node of reactLight.nodes) {
      if (node.text && !app.layout(`id:${node.testID}`)?.clipped) expect(texts).toContain(node.text);
    }
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openRail(from.slice(prefix.length));
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        else if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        else if ("type" in step && step.type) await app.type(`id:${step.type}`, step.text);
        else if ("key" in step && step.key) await app.keyboard.press(keyNames.get(step.key) ?? step.key);
      }

      switch (id.slice(prefix.length)) {
        case "hover-open":
          expect(selected(app, "base", "t0")).toBe(true);
          break;
        case "picked":
          expect(probeCount(app, "select:base-t0")).toBe(1);
          break;
        case "keyboard-picked":
          expect(probeCount(app, "select:search-t5")).toBe(1);
          break;
        case "filtered":
          expect(app.count("role:option")).toBe(1);
          expect(selected(app, "search", "t5")).toBe(true);
          break;
        case "no-matches":
          expect(app.count("role:option")).toBe(0);
          expect(app.texts()).toContain("No matching prompts");
          expect(app.shows(search)).toBe(true);
          break;
        case "keyboard-highlight":
          expect(selected(app, "search", "t1")).toBe(true);
          expect(app.value(search)).toBe("prompt");
          break;
        case "prepended":
          expect(probeCount(app, "load-earlier")).toBe(1);
          expect(app.count(option("search", "e0"))).toBe(1);
          expect(selected(app, "search", "t1")).toBe(true);
          expect(app.value(search)).toBe("prompt");
          break;
      }
    });
  }

  test("opens at the keyboard cursor, respects the search cutoff, and supports list navigation", async () => {
    const app = await openRail("threshold", true);
    expect(app.count("role:combobox")).toBe(0);
    expect(app.count("role:option")).toBe(20);
    expect(selected(app, "threshold", "t19")).toBe(true);
    await app.keyboard.press("home");
    await app.keyboard.press("up");
    expect(selected(app, "threshold", "t0")).toBe(true);
    await app.keyboard.press("end");
    await app.keyboard.press("up");
    expect(selected(app, "threshold", "t18")).toBe(true);
    await app.keyboard.press("space");
    expect(probeCount(app, "select:threshold-t18")).toBe(1);
    expect(app.shows(`id:${prefix}threshold-indicator`)).toBe(true);
  });

  test("finds a match that is beyond the displayed preview", async () => {
    const app = await openRail("search", true);
    await app.type(search, "quartz");
    expect(app.count("role:option")).toBe(1);
    expect(selected(app, "search", "t8")).toBe(true);
    expect(app.accessibility(option("search", "t8"))?.name).not.toContain("quartz");
  });

  test("keyboard search clamps movement and restores the current prompt after an external close", async () => {
    const app = await openRail("search", true);
    expect(app.count("role:option")).toBe(21);
    await app.keyboard.press("up");
    expect(selected(app, "search", "t19")).toBe(true);
    await app.type(search, "prompt");
    for (const key of ["ctrl+n", "ctrl+n", "ctrl+p"]) await app.keyboard.press(key);
    expect(selected(app, "search", "t1")).toBe(true);
    await app.keyboard.press("up");
    await app.keyboard.press("up");
    expect(selected(app, "search", "t0")).toBe(true);
    await app.clear(search);
    expect(selected(app, "search", "t0")).toBe(false);
    await app.keyboard.press("up");
    expect(selected(app, "search", "t19")).toBe(true);
    await app.type(search, "needle");
    await app.press("id:rail-shortcut");
    expect(app.count(search)).toBe(0);
    await app.press("id:rail-shortcut");
    expect(app.value(search)).toBe("");
    expect(selected(app, "search", "t20")).toBe(true);
    await app.keyboard.press("enter");
    expect(probeCount(app, "select:search-t20")).toBe(1);
  });

  test("an IME confirmation leaves the search open until a later Enter", async () => {
    const app = await openRail("search", true);
    await app.type(search, "needle");
    await app.compose(search, "に");
    await app.keyboard.press("enter");
    expect(probeCount(app, "select:search-t5")).toBe(0);
    expect(app.shows(search)).toBe(true);
    await app.compose(search, "");
    await app.clear(search);
    await app.type(search, "needle");
    await app.keyboard.press("enter");
    expect(probeCount(app, "select:search-t5")).toBe(1);
  });

  test("pointer open keeps focus outside, and leaving dismisses only after the hide delay", async () => {
    const app = await openRail("base");
    const indicator = `id:${prefix}base-indicator`;
    const list = `id:${prefix}base-list`;
    await app.hover(indicator);
    await app.wait(100);
    expect(app.count(list)).toBe(0);
    await app.waitFor(list);
    const before = ["t0", "t1", "t2"].filter((turn) => selected(app, "base", turn));
    await app.keyboard.press("up");
    expect(["t0", "t1", "t2"].filter((turn) => selected(app, "base", turn))).toEqual(before);
    await app.hover("id:rail-shortcut");
    await app.wait(100);
    expect(app.shows(list)).toBe(true);
    await app.waitFor(indicator);
  });

  test("controls expose their roles and labels and disabled history cannot load", async () => {
    const app = await openUnit("prompt-navigator-rail");
    const nav = `id:${prefix}base`;
    const loading = `id:${prefix}loading-load`;
    expect(app.accessibility(nav)).toMatchObject({ role: "navigation", name: "Prompt navigation" });
    expect(app.accessibility(`${nav}-indicator`)).toMatchObject({ role: "button", name: "Prompt navigation", expanded: false });
    expect(app.accessibility(`id:${prefix}open-list`)).toMatchObject({ role: "listbox", name: "Prompt navigation" });
    expect(app.accessibility(option("open", "t0"))).toMatchObject({ role: "option", name: "Prompt 0" });
    expect(app.accessibility(search)).toMatchObject({ role: "combobox", name: "Search prompts...", expanded: true });
    expect(app.accessibility(loading)).toMatchObject({ role: "button", name: "Load more prompts", disabled: true });
    await expect(app.press(loading)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "load-earlier")).toBe(0);
    await app.press(`id:${prefix}open-load`);
    expect(probeCount(app, "load-earlier")).toBe(1);
  });
});
