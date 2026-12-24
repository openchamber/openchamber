import { expectReactBox, matchesReactColor } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import reactDark from "../../units/dropdown-menu/react.dark.layout.json";
import reactLight from "../../units/dropdown-menu/react.light.layout.json";
import { DROPDOWN_MENU_ITEM_CLASS, DROPDOWN_MENU_SUB_TRIGGER_CLASS } from "../../src/ui/dropdown-menu/dropdown-menu";
import { FOCUS_FILL } from "../../src/ui/focus";

const reference = { light: reactLight, dark: reactDark };
const SUBMENU_ITEMS = new Set(["menu-sub-item", "menu-sub-item-2"]);
const POPUPS = new Set(["menu-content", "menu-sub-content"]);

const isOpen = (app: App) => app.count("id:menu-item") > 0;
const closed = (app: App) => app.waitUntil(() => !isOpen(app), { timeout: 1000 });
const fill = (app: App, id: string) => app.viewStyle(`id:${id}`)?.backgroundColor ?? null;
const lit = (app: App, id: string, color: string | null | undefined) =>
  app
    .waitUntil(() => matchesReactColor(fill(app, id), color), { timeout: 1000 })
    .then(
      () => fill(app, id),
      () => `${id}: ${fill(app, id)}`,
    );
const highlight = (scheme: "light" | "dark") => reference[scheme].nodes.find((node) => node.testID === "menu-item")?.states.hover.background;

describe("DropdownMenu", () => {
  test("an item and a submenu's row ask for React's second fill layer while focused, which the test host does not report", () => {
    expect(DROPDOWN_MENU_ITEM_CLASS).toContain(FOCUS_FILL);
    expect(DROPDOWN_MENU_SUB_TRIGGER_CLASS).toContain(FOCUS_FILL);
  });

  test("is a menu of items, checkable items and a submenu, each with its role and state", async () => {
    const app = await openUnit("dropdown-menu");
    expect(app.accessibility("id:menu-trigger")?.expanded).toBe(true);
    expect(app.accessibility("id:menu-item")?.role).toBe("menuitem");
    expect(app.accessibility("id:menu-item")?.name).toBe("Rename");
    expect(app.accessibility("id:menu-checkbox")?.role).toBe("menuitemcheckbox");
    expect(app.accessibility("id:menu-checkbox")?.checked).toBe("true");
    expect(app.accessibility("id:menu-checkbox-off")?.checked).toBe("false");
    expect(app.accessibility("id:menu-radio-name")?.role).toBe("menuitemradio");
    expect(app.accessibility("id:menu-radio-name")?.checked).toBe("true");
    expect(app.accessibility("id:menu-radio-date")?.checked).toBe("false");
    expect(app.shows("id:menu-sub-item")).toBe(true);
  });

  test("choosing an item reports it and closes the menu", async () => {
    const app = await openUnit("dropdown-menu");
    await app.press("id:menu-item");
    expect(probeCount(app, "select:menu-item")).toBe(1);
    expect(probeCount(app, "open-change:false:select")).toBe(1);
    await closed(app);
    expect(app.accessibility("id:menu-trigger")?.expanded ?? false).toBe(false);
  });

  test("checkable items toggle in place and keep the menu open", async () => {
    const app = await openUnit("dropdown-menu");
    await app.press("id:menu-checkbox-off");
    expect(app.accessibility("id:menu-checkbox-off")?.checked).toBe("true");
    await app.press("id:menu-radio-date");
    expect(app.accessibility("id:menu-radio-date")?.checked).toBe("true");
    expect(app.accessibility("id:menu-radio-name")?.checked).toBe("false");
    expect(isOpen(app)).toBe(true);
  });

  test("a disabled item takes no choice or highlight and is dimmed", async () => {
    const app = await openUnit("dropdown-menu");
    expect(app.accessibility("id:menu-item-disabled")?.disabled).toBe(true);
    await expect(app.press("id:menu-item-disabled")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(isOpen(app)).toBe(true);
    await app.hover("id:menu-item-disabled");
    expect(fill(app, "menu-item-disabled")).toBe(null);
  });

  test("a reason line heads its group and disables every item and submenu under it", async () => {
    const app = await openUnit("dropdown-menu");
    expect(app.texts()).toContain("Connect a provider first");
    expect(app.accessibility("id:menu-reason-item")?.disabled).toBe(true);
    await expect(app.press("id:menu-reason-item")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "select:menu-reason-item")).toBe(0);
    expect(app.accessibility("id:menu-reason-sub")?.disabled).toBe(true);
    await expect(app.press("id:menu-reason-sub")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await app.hover("id:menu-reason-sub");
    await app.wait(300);
    expect(app.count("text:JSON")).toBe(0);
    expect(app.accessibility("id:menu-sub-trigger")?.disabled ?? false).toBe(false);
  });

  test("Ctrl+N and Ctrl+P move the highlight down and up past disabled items, and wrap", async () => {
    const app = await openUnit("dropdown-menu");
    const on = highlight("light");
    await app.keyboard.press("ctrl+n");
    expectReactBox({ id: "menu-item", hover: fill(app, "menu-item") }, { id: "menu-item", hover: on });
    await app.keyboard.press("ctrl+n");
    expectReactBox({ id: "menu-item-inset", hover: fill(app, "menu-item-inset") }, { id: "menu-item-inset", hover: on });
    expect(fill(app, "menu-item")).toBe(null);
    await app.keyboard.press("ctrl+n");
    expectReactBox({ id: "menu-checkbox", hover: fill(app, "menu-checkbox") }, { id: "menu-checkbox", hover: on });
    expect(fill(app, "menu-item-disabled")).toBe(null);
    await app.keyboard.press("ctrl+p");
    expectReactBox({ id: "menu-item-inset", hover: fill(app, "menu-item-inset") }, { id: "menu-item-inset", hover: on });
    await app.keyboard.press("ctrl+p");
    await app.keyboard.press("ctrl+p");
    expectReactBox({ id: "menu-item-destructive", hover: fill(app, "menu-item-destructive") }, {
      id: "menu-item-destructive", hover: reference.light.nodes.find((node) => node.testID === "menu-item-destructive")?.states.hover.background,
    });
    expect(isOpen(app)).toBe(true);
  });

  test("Ctrl+N goes on from where the arrow keys left the highlight", async () => {
    const app = await openUnit("dropdown-menu");
    await app.keyboard.press("down");
    await app.keyboard.press("down");
    expectReactBox({ id: "menu-item-inset", hover: fill(app, "menu-item-inset") }, { id: "menu-item-inset", hover: highlight("light") });
    await app.keyboard.press("ctrl+n");
    expectReactBox({ id: "menu-checkbox", hover: fill(app, "menu-checkbox") }, { id: "menu-checkbox", hover: highlight("light") });
  });

  for (const unit of ["dropdown-menu-keyboard", "dropdown-menu"]) {
    test(`Ctrl+N walks the submenu, then skips disabled items (${unit})`, async () => {
      const app = await openUnit(unit);
      const on = highlight("light");
      for (let step = 0; step < 7; step++) await app.keyboard.press("ctrl+n");
      expectReactBox({ id: "menu-sub-trigger", hover: await lit(app, "menu-sub-trigger", on) }, { id: "menu-sub-trigger", hover: on });
      await app.keyboard.press("right");
      expectReactBox({ id: "menu-sub-item", hover: await lit(app, "menu-sub-item", on) }, { id: "menu-sub-item", hover: on });
      await app.keyboard.press("ctrl+n");
      expectReactBox({ id: "menu-sub-item-2", hover: await lit(app, "menu-sub-item-2", on) }, { id: "menu-sub-item-2", hover: on });
      await app.keyboard.press("ctrl+n");
      expectReactBox({ id: "menu-sub-item", hover: await lit(app, "menu-sub-item", on) }, { id: "menu-sub-item", hover: on });
      await app.keyboard.press("left");
      expectReactBox({ id: "menu-sub-trigger", hover: await lit(app, "menu-sub-trigger", on) }, { id: "menu-sub-trigger", hover: on });
      await app.keyboard.press("ctrl+n");
      expectReactBox({ id: "menu-item-destructive", hover: await lit(app, "menu-item-destructive", reference.light.nodes.find((node) => node.testID === "menu-item-destructive")?.states.hover.background) }, { id: "menu-item-destructive", hover: reference.light.nodes.find((node) => node.testID === "menu-item-destructive")?.states.hover.background });
      await app.keyboard.press("ctrl+p");
      expectReactBox({ id: "menu-sub-trigger", hover: await lit(app, "menu-sub-trigger", on) }, { id: "menu-sub-trigger", hover: on });
    });
  }

  test("a chord with another modifier moves nothing", async () => {
    const app = await openUnit("dropdown-menu");
    await app.keyboard.press("ctrl+shift+n");
    await app.keyboard.press("ctrl+alt+n");
    await app.keyboard.press("cmd+n");
    expect(fill(app, "menu-item")).toBe(null);
    expect(isOpen(app)).toBe(true);
  });

  test("the window losing the focus closes the open menu", async () => {
    const app = await openUnit("dropdown-menu");
    await app.setLifecycle("inactive");
    await closed(app);
    expect(probeCount(app, "open-change:false:windowBlur")).toBe(1);
  });

  test("Escape closes the submenu, then the menu; a menu the keyboard opened stays open as the pointer leaves it, and a press outside closes it", async () => {
    const app = await openUnit("dropdown-menu");
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count("id:menu-sub-item") === 0, { timeout: 1000 });
    expect(isOpen(app)).toBe(true);
    await app.keyboard.press("escape");
    await closed(app);
    expect(probeCount(app, "open-change:false:cancel")).toBe(1);
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(isOpen(app)).toBe(true);
    expectReactBox({ id: "menu-item", hover: fill(app, "menu-item") }, { id: "menu-item", hover: highlight("light") });
    await app.hover("id:fixture");
    await app.wait(300);
    expect(isOpen(app)).toBe(true);
    await app.keyboard.press("escape");
    await closed(app);
    await app.press("id:menu-trigger");
    expect(isOpen(app)).toBe(true);
    await app.press("label:Outside");
    await closed(app);
    expect(probeCount(app, "open-change:false:pressOutside")).toBe(1);
  });

  test("a menu taller than the window is capped to the room below its trigger and scrolls its items", async () => {
    const app = await openUnit("dropdown-menu-long");
    const last = app.layout("id:long-item-59");
    expect((last?.y ?? 0) > 800).toBe(true);
    await app.keyboard.press("end");
    expect(app.shows("id:long-item-59")).toBe(true);
    const shown = app.layout("id:long-item-59");
    expect((shown?.y ?? 0) + (shown?.height ?? 0) <= 800).toBe(true);
  });

  test("a menu opened while the window is inactive stays open until the window is left again", async () => {
    const app = await openUnit("dropdown-menu");
    await app.setLifecycle("inactive");
    await closed(app);
    await app.press("id:menu-trigger");
    expect(isOpen(app)).toBe(true);
    await app.setLifecycle("active");
    expect(isOpen(app)).toBe(true);
    await app.setLifecycle("background");
    await closed(app);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`every part has the React height, fill and dimming (${scheme})`, async () => {
      const app = await openUnit("dropdown-menu", { colorScheme: scheme });
      for (const node of reference[scheme].nodes) {
        if (POPUPS.has(node.testID)) continue;
        const layout = app.layout(`id:${node.testID}`);
        expectReactBox({ id: node.testID, height: layout?.height }, { id: node.testID, height: node.bounds.height });
        if (!SUBMENU_ITEMS.has(node.testID)) expect({ id: node.testID, y: layout?.y }).toEqual({ id: node.testID, y: node.bounds.y });
        expectReactBox({ id: node.testID, fill: fill(app, node.testID) }, { id: node.testID, fill: node.background });
      }
    });

    test(`hover takes the React highlight, the destructive one its tint (${scheme})`, async () => {
      const app = await openUnit("dropdown-menu", { colorScheme: scheme });
      for (const id of ["menu-item", "menu-checkbox", "menu-radio-date", "menu-sub-trigger", "menu-item-destructive"]) {
        await app.hover(`id:${id}`);
        const node = reference[scheme].nodes.find((entry) => entry.testID === id);
        expectReactBox({ id, fill: fill(app, id) }, { id, fill: node?.states.hover.background });
      }
    });
  }
});
