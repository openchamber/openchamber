import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  debugFixtureText,
  laterDebugEntry,
  mobileConnectionDebugPanelStates,
  mobileConnectionDebugPanelUnit as unit,
} from "../../src/ui/mobile-connection-debug-panel.states";
import interactions from "../../units/mobile-connection-debug-panel/interactions.json";
import reactDark from "../../units/mobile-connection-debug-panel/react.dark.layout.json";
import reactLight from "../../units/mobile-connection-debug-panel/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const base = `${unit}-base`;
const empty = `${unit}-empty`;
const copy = "Copier";
const copied = "Copié";
const close = "Fermer";
const panelCopy = (id: string) => `id:${id}-copy`;
const panelClose = (id: string) => `id:${id}-close`;

async function play(app: App, steps: typeof interactions[number]["steps"]) {
  for (const step of steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step) await app.hover(`id:${step.hover}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("MobileConnectionDebugPanel", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { platform: "linux", colorScheme: scheme });
      await app.waitFor(`id:${base}`);
      for (const { id } of mobileConnectionDebugPanelStates) {
        expect(app.count(`id:${id}`)).toBe(1);
        expectHeightsAndFills(app, react, [id, `${id}-frame`, `${id}-header`, `${id}-copy`, `${id}-close`, `${id}-scroll`]);
      }
    });

    for (const action of ["copy", "close"]) {
      test(`${action} has React's hover fill, ${scheme}`, async () => {
        const app = await openUnit(unit, { platform: "linux", colorScheme: scheme });
        await app.waitFor(`id:${base}`);
        const interaction = interactions.find(({ id }) => id === `${unit}-${action}-hover`);
        if (!interaction) throw new Error(`Missing ${action} hover interaction`);
        await play(app, interaction.steps);
        const button = react.nodes.find((node: ReferenceNode) => node.testID === `${base}-${action}`);
        expectReactBox({ id: `${base}-${action}`, hover: app.viewStyle(`id:${base}-${action}`)?.backgroundColor ?? null }, {
          id: `${base}-${action}`, hover: button?.states?.hover?.background ?? undefined,
        });
      });
    }

    test(`keyboard focus takes the hover fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { platform: "linux", colorScheme: scheme });
      await app.waitFor(`id:${base}`);
      const interaction = interactions.find(({ id }) => id === `${unit}-copy-focused`);
      if (!interaction) throw new Error("Missing copy focus interaction");
      await play(app, interaction.steps);
      const button = react.nodes.find((node: ReferenceNode) => node.testID === `${base}-copy`);
      expectReactBox({ id: `${base}-copy`, hover: app.viewStyle(panelCopy(base))?.backgroundColor ?? null }, {
        id: `${base}-copy`, hover: button?.states?.hover?.background,
      });
    });
  }

  test("shows React's texts and labels every control", async () => {
    const app = await openUnit(unit);
    await app.waitFor(`id:${base}`);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    for (const { id, entries } of mobileConnectionDebugPanelStates) {
      expect(app.accessibility(`id:${id}-title`)?.role).toBe("header");
      expect(app.accessibility(panelCopy(id))).toMatchObject({ role: "button", name: copy, disabled: entries.length === 0 });
      expect(app.accessibility(panelClose(id))).toMatchObject({ role: "button", name: close });
    }
  });

  for (const scenario of interactions.filter(({ id }) => !id.endsWith("-hover") && !id.endsWith("-focused"))) {
    test(scenario.id, async () => {
      const id = scenario.from;
      const app = await openUnit(unit, { clock: {} }, { case: id });
      await app.waitFor(`id:${id}`);
      await play(app, scenario.steps);

      if (scenario.id.endsWith("-close") || scenario.id.endsWith("-closed")) {
        expect(probeCount(app, `${id}:close`)).toBe(1);
        expect(probeCount(app, `${id}:copy`)).toBe(0);
        expect(app.count(`id:${id}`)).toBe(0);
        return;
      }

      expect(probeCount(app, `${id}:copy`)).toBe(1);
      expect(probeCount(app, `${id}:copy-latest`)).toBe(1);
      expect(probeCount(app, `${id}:close`)).toBe(0);
      expect(app.texts().join("\n")).not.toContain(debugFixtureText([laterDebugEntry]));
      if (scenario.id.endsWith("-refused")) {
        expect(app.accessibility(panelCopy(id))?.name).toBe(copy);
        expect(app.count(`id:${id}-copied-icon`)).toBe(0);
        return;
      }

      expect(app.accessibility(panelCopy(id))?.name).toBe(copied);
      await app.wait(1900);
      expect(app.accessibility(panelCopy(id))?.name).toBe(copied);
      await app.wait(100);
      expect(app.accessibility(panelCopy(id))?.name).toBe(copy);
      expect(app.count(`id:${id}-copy-icon`)).toBe(1);
    });
  }

  test("an empty log never copies and Tab skips its disabled button", async () => {
    const app = await openUnit(unit, {}, { case: empty });
    await app.waitFor(`id:${empty}`);
    await expect(app.press(panelCopy(empty))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${empty}:copy`)).toBe(0);
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${empty}:close`)).toBe(1);
  });

  test("a long log scrolls below the stationary header", async () => {
    const id = `${unit}-narrow`;
    const app = await openUnit(unit, {}, { case: id });
    const log = `id:${id}-log`;
    const header = `id:${id}-header`;
    await app.waitFor(log);
    const headerBefore = app.layout(header);
    const logTop = app.layout(log)?.y ?? 0;
    await app.scroll(`id:${id}-scroll-target`, 40);
    expect(app.layout(log)?.y).toBeLessThan(logTop);
    expect(app.layout(header)).toEqual(headerBefore);
  });
});
