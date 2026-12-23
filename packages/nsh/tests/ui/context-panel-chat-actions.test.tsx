import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  actionFixtureUnit as unit,
  baseActionState,
  contextPanelChatActionsStates,
  effectiveDirectory,
  explicitDirectory,
  indexedDirectory,
  menuItemID,
  menuTriggerID,
  panelDirectory,
} from "../../src/ui/context-panel-chat-actions.states";
import interactions from "../../units/context-panel-chat-actions/interactions.json";
import reactDark from "../../units/context-panel-chat-actions/react.dark.layout.json";
import reactLight from "../../units/context-panel-chat-actions/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { referenceState } from "../helpers/react-reference";
import { expectHeightsAndFills } from "../helpers/reference-a";

const base = baseActionState.id;
const toolbar = `id:${base}`;
const tooltip = `id:${base}-tooltip`;
const menuItem = `id:${menuItemID}`;
const menuClose = `id:${unit}-menu-close`;
const label = "Ouvrir dans le chat principal";

async function ready(app: App) {
  await app.waitFor(toolbar);
  return app;
}

function expectMoved(app: App, state: string, directory: string | null) {
  expect(probeCount(app, `select:ses_${state}:${directory}`)).toBe(1);
  expect(probeCount(app, "close-main")).toBe(1);
  expect(probeCount(app, `close-tab:${panelDirectory}:${unit}-${state}`)).toBe(state === "no-directory" ? 0 : 1);
}

describe("Context panel chat actions", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`each state matches React's heights and fills, ${scheme}`, async () => {
      const app = await ready(await openUnit(unit, { colorScheme: scheme }));
      expectHeightsAndFills(app, react);
      for (const { id } of contextPanelChatActionsStates) {
        const expected = react.nodes.some((node: { testID: string | null }) => node.testID === id);
        expect({ id, shown: app.shows(`id:${id}`) }).toEqual({ id, shown: expected });
      }
      expect(app.layout(toolbar)?.y).toBe((app.layout(`${toolbar}-frame`)?.y ?? 0) + 6);
    });
  }

  test("shows React's texts and names the toolbar action in the fixture language", async () => {
    const app = await ready(await openUnit(unit));
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    for (const { id } of contextPanelChatActionsStates) {
      if (app.shows(`id:${id}`)) {
        expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "button", name: label });
      }
    }
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await ready(await openUnit(unit, { clock: {} }, { state: interaction.from }));
      for (const step of interaction.steps) {
        if ("press" in step) await app.press(`id:${step.press}`);
        else if ("hover" in step) await app.hover(`id:${step.hover}`);
        else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        else if ("waitFor" in step) await app.waitFor(`id:${step.waitFor}`);
      }

      if (interaction.id.endsWith("-dismiss")) {
        await app.waitFor(interaction.id.includes("-menu-") ? menuItem : tooltip, { state: "gone" });
        expect(probeCount(app, "close-main")).toBe(0);
      } else if (interaction.id.endsWith("-hover") || interaction.id.endsWith("-focus")) {
        expect(app.texts()).toContain(label);
        expect(app.layout(tooltip)?.y).toBe((app.layout(toolbar)?.y ?? 0) + 34);
        expectReactBox({ id: toolbar, hover: app.viewStyle(toolbar)?.backgroundColor ?? null }, {
          id: toolbar, hover: referenceState(reactLight, base, "hover"),
        });
      } else if (interaction.id.endsWith("-open")) {
        expect(app.accessibility(menuItem)).toMatchObject({ role: "menuitem", name: label });
        expect(app.shows(`id:${menuItemID}-separator`)).toBe(true);
      } else {
        expectMoved(app, "base", effectiveDirectory);
        expect(app.shows(toolbar)).toBe(false);
        await app.waitFor(menuItem, { state: "gone" });
      }
    });
  }

  test("an unavailable menu action is disabled and a press cannot open the chat", async () => {
    const app = await ready(await openUnit(unit, {}, { state: `${unit}-menu-disabled` }));
    await app.rightClick(`id:${menuTriggerID}`);
    expect(app.accessibility(menuItem)).toMatchObject({ role: "menuitem", name: label, disabled: true });
    await expect(app.press(menuItem)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "close-main")).toBe(0);
    expect(probeCount(app, `select:ses_menu-disabled:${effectiveDirectory}`)).toBe(0);
  });

  test("a hidden action leaves neither a menu item nor its separator", async () => {
    const app = await ready(await openUnit(unit, {}, { state: `${unit}-hidden` }));
    await app.rightClick(`id:${menuTriggerID}`);
    await app.waitFor(menuClose);
    expect(app.shows(menuItem)).toBe(false);
    expect(app.shows(`id:${menuItemID}-separator`)).toBe(false);
  });

  for (const [state, directory] of [
    ["explicit", explicitDirectory],
    ["indexed", indexedDirectory],
    ["no-directory", null],
    ["already-selected", effectiveDirectory],
    ["later", effectiveDirectory],
  ] as const) {
    test(`moves the tab once with the ${state} session destination`, async () => {
      const app = await ready(await openUnit(unit));
      await app.press(`id:${unit}-${state}`);
      await app.waitUntil(() => probeCount(app, "close-main") === 1);
      expectMoved(app, state, directory);
    });
  }

  for (const state of ["reject", "superseded"] as const) {
    test(`keeps the panel tab when the session selection is ${state}`, async () => {
      const app = await ready(await openUnit(unit));
      const id = `id:${unit}-${state}`;
      await app.press(id);
      expect(probeCount(app, `select:ses_${state}:${effectiveDirectory}`)).toBe(1);
      expect(probeCount(app, "close-main")).toBe(0);
      expect(probeCount(app, `close-tab:${panelDirectory}:${unit}-${state}`)).toBe(0);
      expect(app.shows(id)).toBe(true);
    });
  }
});
