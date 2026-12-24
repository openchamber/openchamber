import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { settingsSidebarItemOpenState } from "../../src/ui/settings-sidebar-item.states";
import interactions from "../../units/settings-sidebar-item/interactions.json";
import reactDark from "../../units/settings-sidebar-item/react.dark.layout.json";
import reactLight from "../../units/settings-sidebar-item/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const base = "settings-sidebar-item-base";
const desktop = "settings-sidebar-item-desktop";
const empty = "settings-sidebar-item-empty-actions";
const touch = "settings-sidebar-item-touch";
const id = (value: string) => `id:${value}`;

async function play(app: App, state: string) {
  const interaction = interactions.find((entry) => entry.id === `settings-sidebar-item-${state}`);
  if (!interaction) throw new Error(`Unknown sidebar item state: ${state}`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(id(step.press));
    if ("hover" in step && step.hover) await app.hover(id(step.hover));
    if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    if ("waitFor" in step && step.waitFor) await app.waitFor(id(step.waitFor));
  }
}

async function openSidebar(scheme: "light" | "dark" = "light") {
  const app = await openUnit("settings-sidebar-item", { colorScheme: scheme });
  await app.waitFor(id(`${base}-select`));
  return app;
}

describe("SettingsSidebarItem", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openSidebar(scheme);
      for (const node of react.nodes) {
        const selector = id(node.testID);
        expectReactBox({ id: node.testID, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });

    test(`hover and keyboard focus take the interactive fill, ${scheme}`, async () => {
      const hover = react.nodes.find((node: { testID: string }) => node.testID === base)?.states.hover.background;
      const app = await openSidebar(scheme);
      await play(app, "hovered");
      expectReactBox({ id: base, hover: app.viewStyle(id(base))?.backgroundColor ?? null }, { id: base, hover });
      await app.hover(id("fixture"));
      await play(app, "focused");
      expectReactBox({ id: `${base}-select`, hover: app.viewStyle(id(`${base}-select`))?.backgroundColor ?? null }, {
        id: `${base}-select`, hover,
      });
      expect(probeCount(app, `${base}:select`)).toBe(0);
    });
  }

  test("shows React's texts", async () => {
    const app = await openSidebar();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  for (const state of ["pressed", "key-selected"]) {
    test(`${state} selects the row once`, async () => {
      const app = await openSidebar();
      const expected = reactLight.nodes.find((node: { testID: string }) => node.testID === "settings-sidebar-item-selected");
      await play(app, state);
      expect(probeCount(app, `${base}:select`)).toBe(1);
      expectReactBox({ id: base, fill: app.viewStyle(id(base))?.backgroundColor ?? null }, { id: base, fill: expected?.background });
    });
  }

  test("Space selects the focused row once", async () => {
    const app = await openSidebar();
    await play(app, "focused");
    await app.keyboard.press("space");
    expect(probeCount(app, `${base}:select`)).toBe(1);
  });

  test("a row with an empty action list still selects and opens no menu", async () => {
    const app = await openSidebar();
    await app.press(id(`${empty}-select`));
    await expect(app.press(id(`${empty}-more`))).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
    expect(probeCount(app, `${empty}:select`)).toBe(1);
    expect(app.count(id(`${empty}-more`))).toBe(0);
    expect(app.count(id(`${empty}-context-action-0`))).toBe(0);
  });

  test("Shift+F10 opens the context menu and Escape dismisses without selecting", async () => {
    const app = await openSidebar();
    await play(app, "context-dismissed");
    await app.waitFor(id(`${desktop}-context-action-0`), { state: "gone" });
    expect(probeCount(app, `${desktop}:select`)).toBe(0);
    expect(probeCount(app, `${desktop}:action:0`)).toBe(0);
    expect(probeCount(app, `${desktop}:action:1`)).toBe(0);
  });

  test("Shift+F10 also opens the context menu from the row's selection button", async () => {
    const app = await openSidebar();
    for (let stop = 0; stop < 3; stop += 1) await app.keyboard.press("tab");
    await app.keyboard.press("shift+f10");
    await app.waitFor(id(`${desktop}-context-action-0`));
    // As in React, no item is highlighted until an arrow key moves there.
    const fill = () => app.viewStyle(id(`${desktop}-context-action-0`))?.backgroundColor ?? null;
    expect(fill()).toBe(null);
    await app.keyboard.press("down");
    expect(fill()).not.toBe(null);
    expect(probeCount(app, `${desktop}:select`)).toBe(0);
  });

  test("right click opens the menu; arrow navigation and Enter choose one action", async () => {
    const app = await openSidebar();
    await app.rightClick(id(desktop));
    await app.waitFor(id(`${desktop}-context-action-0`));
    await app.keyboard.press("home");
    await app.keyboard.press("down");
    await app.keyboard.press("enter");
    await app.waitFor(id(`${desktop}-context-action-0`), { state: "gone" });
    expect(probeCount(app, `${desktop}:action:0`)).toBe(0);
    expect(probeCount(app, `${desktop}:action:1`)).toBe(1);
    expect(probeCount(app, `${desktop}:select`)).toBe(0);
  });

  test("an action can be pressed without also selecting the row", async () => {
    const app = await openSidebar();
    await play(app, "context-open");
    const action = app.accessibility(id(`${desktop}-context-action-0`));
    expect(action?.role).toBe("menuitem");
    expect(action?.name).toBe("Umbenennen");
    await app.press(id(`${desktop}-context-action-0`));
    expect(probeCount(app, `${desktop}:action:0`)).toBe(1);
    expect(probeCount(app, `${desktop}:select`)).toBe(0);
    await app.waitFor(id(`${desktop}-context-action-0`), { state: "gone" });
    await play(app, "touch-action");
    expect(probeCount(app, `${touch}:action:1`)).toBe(1);
    expect(probeCount(app, `${touch}:select`)).toBe(0);
    await app.waitFor(id(`${touch}-dropdown-action-0`), { state: "gone" });
  });

  test("the selection, more actions and menu items have accessible names", async () => {
    const app = await openSidebar();
    const select = app.accessibility(id(`${base}-select`));
    expect(select?.role).toBe("button");
    expect(select?.name).toBe("Projekte");
    expect(app.count(id(`${desktop}-more`))).toBe(0);
    await play(app, "touch-menu-opened");
    const more = app.accessibility(id(`${touch}-more`));
    expect(more?.role).toBe("button");
    expect(more?.name).toBe("Weitere Aktionen");
    expect(more?.expanded).toBe(true);
    for (const [index, name] of ["Umbenennen", "Löschen"].entries()) {
      const item = app.accessibility(id(`${touch}-dropdown-action-${index}`));
      expect(item?.role).toBe("menuitem");
      expect(item?.name).toBe(name);
    }
  });

  test("the open fixture starts with its real menu visible", async () => {
    const app = await openUnit("settings-sidebar-item-open");
    await app.waitFor(id(`${settingsSidebarItemOpenState.id}-dropdown-action-0`));
  });
});
