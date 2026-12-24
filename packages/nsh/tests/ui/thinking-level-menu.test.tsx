import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import interactions from "../../units/thinking-level-menu/interactions.json";
import reactDark from "../../units/thinking-level-menu/react.dark.layout.json";
import reactLight from "../../units/thinking-level-menu/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "thinking-level-menu";
const BASE = `${UNIT}-base`;
const COMPOSER = `${UNIT}-composer`;
const option = (id: string, index: number) => `id:${id}-option-${index}`;
const opened = (app: App, id: string) => app.shows(option(id, 0));
const closed = (app: App, id: string) => app.waitUntil(() => !opened(app, id));
const fill = (app: App, id: string) => app.viewStyle(id)?.backgroundColor ?? null;
const choices = (app: App, id: string, value: string) => probeCount(app, `${id}:select:${value}`);
const keys = new Map([["ArrowDown", "down"], ["ArrowUp", "up"], ["Enter", "enter"], ["Escape", "escape"]]);

describe("ThinkingLevelMenu", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's heights and fills in ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      const defaultOption = `${UNIT}-empty-option-0`;
      expect(react.nodes.some((node: { testID: string | null }) => node.testID === defaultOption)).toBe(true);
      await app.waitFor(`id:${defaultOption}`);
      for (const node of react.nodes) {
        if (!node.testID?.startsWith(UNIT)) continue;
        // The engine's menu popup takes no id of its own, only its role.
        const selector = node.testID.endsWith("-popup") ? "role:menu" : `id:${node.testID}`;
        expectReactBox({ id: node.testID, height: app.layout(selector)?.height, fill: fill(app, selector) }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts().map((text) => text.trim().toLowerCase());
    for (const node of reactLight.nodes) {
      if (node.testID?.startsWith(UNIT) && node.text) expect(texts).toContain(node.text.trim().toLowerCase());
    }
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const { id, from, steps } = interaction;
      const app = await openUnit(UNIT, { clock: {} }, { state: from });
      expect(opened(app, from)).toBe(false);

      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        if ("focus" in step && step.focus) {
          expect(app.accessibility(`id:${step.focus}`)?.role).toBe("button");
          await app.keyboard.press("tab");
        }
        if ("key" in step && step.key) await app.keyboard.press(keys.get(step.key) ?? step.key);
      }

      if (id.endsWith("-pointer-open")) {
        expect(opened(app, from)).toBe(true);
        expect(fill(app, option(from, 2))).not.toBeNull();
        expect(choices(app, from, "high")).toBe(0);
      } else if (id.endsWith("-pointer-select") || id.endsWith("-keyboard-select")) {
        await closed(app, from);
        const value = id.endsWith("-pointer-select") ? "high" : "low";
        expect(choices(app, from, value)).toBe(1);
        expect(app.accessibility(`id:${from}`)?.name).toBe(`Thinking: ${value === "high" ? "High" : "Low"}`);
      } else if (id.endsWith("-keyboard-dismiss")) {
        await closed(app, from);
        expect(choices(app, from, "default")).toBe(0);
        await app.keyboard.press("enter");
        await app.waitFor(option(from, 0));
      } else if (id.endsWith("-tooltip-hover")) {
        expect(app.shows(`id:${from}-tooltip`)).toBe(true);
        expect(opened(app, from)).toBe(false);
      } else {
        expect(opened(app, from)).toBe(true);
        expect(app.accessibility(`id:${COMPOSER}`)?.role).toBe("button");
        expect(app.accessibility(`id:${COMPOSER}`)?.name).toBe("Thinking: High");
        expect(app.shows(`id:${from}-hints`)).toBe(true);
      }
    });
  }

  test("names the trigger and every option, and selecting default clears a named level", async () => {
    const app = await openUnit(UNIT, {}, { state: BASE });
    expect(app.accessibility(`id:${BASE}`)).toMatchObject({ role: "button", name: "Thinking: Default" });
    await app.press(`id:${BASE}`);
    expect(app.accessibility(`id:${BASE}`)?.expanded).toBe(true);
    for (const [index, name] of ["Default", "Low", "High", "2.5"].entries()) {
      expect(app.accessibility(option(BASE, index))).toMatchObject({ role: "menuitem", name });
    }
    expect(app.shows(`id:${BASE}-check-0`)).toBe(true);
    await app.press(option(BASE, 3));
    await closed(app, BASE);
    expect(choices(app, BASE, " 2.5 ")).toBe(1);
    await app.press(`id:${BASE}`);
    expect(app.shows(`id:${BASE}-check-3`)).toBe(true);
    await app.press(option(BASE, 0));
    await closed(app, BASE);
    expect(choices(app, BASE, "default")).toBe(1);
    expect(app.accessibility(`id:${BASE}`)?.name).toBe("Thinking: Default");
  });

  test("a disabled trigger never opens the menu", async () => {
    const id = `${UNIT}-disabled`;
    const app = await openUnit(UNIT, {}, { state: id });
    expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "button", name: "Thinking: Low", disabled: true });
    await expect(app.press(`id:${id}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(opened(app, id)).toBe(false);
    expect(choices(app, id, "low")).toBe(0);
  });

  test("Ctrl+N and Ctrl+P take the same path through the list as arrows", async () => {
    const app = await openUnit(UNIT, {}, { state: BASE });
    await app.press(`id:${BASE}`);
    await app.keyboard.press("down");
    await app.keyboard.press("ctrl+n");
    await app.waitUntil(() => fill(app, option(BASE, 1)) !== null);
    await app.keyboard.press("ctrl+p");
    await app.waitUntil(() => fill(app, option(BASE, 0)) !== null && fill(app, option(BASE, 1)) === null);
    await app.keyboard.press("enter");
    expect(choices(app, BASE, "default")).toBe(1);
    await closed(app, BASE);
  });

  test("the composer tooltip waits 600 ms and a press replaces it with the menu", async () => {
    const app = await openUnit(UNIT, { clock: {} }, { state: COMPOSER });
    await app.hover(`id:${COMPOSER}`);
    await app.clock?.runFor(500);
    expect(app.shows(`id:${COMPOSER}-tooltip`)).toBe(false);
    await app.waitFor(`id:${COMPOSER}-tooltip`);
    await app.press(`id:${COMPOSER}`);
    await app.waitFor(option(COMPOSER, 0));
    await app.waitUntil(() => !app.shows(`id:${COMPOSER}-tooltip`));
    expect(choices(app, COMPOSER, "high")).toBe(0);
  });

  test("an empty variant list still offers the checked default", async () => {
    const id = `${UNIT}-empty`;
    const app = await openUnit(UNIT, {}, { state: id });
    expect(app.accessibility(option(id, 0))).toMatchObject({ role: "menuitem", name: "Default" });
    expect(app.shows(option(id, 1))).toBe(false);
    expect(app.shows(`id:${id}-check-0`)).toBe(true);
  });
});
