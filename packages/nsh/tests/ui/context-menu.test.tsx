import { describe, expect, test } from "nsh/test";

import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";
import reactDark from "../../units/context-menu/react.dark.layout.json";
import reactLight from "../../units/context-menu/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

describe("ContextMenu", () => {
  test("a right click on the trigger opens the menu and an item's press runs it and closes the menu", async () => {
    const app = await openUnit("context-menu");
    expect(app.shows("id:item-rename")).toBe(false);
    await app.rightClick("id:trigger");
    expect(app.shows("id:item-rename")).toBe(true);
    expect(probeCount(app, "open")).toBe(1);
    await app.press("id:item-archive");
    expect(probeCount(app, "select:archive")).toBe(1);
    await app.waitFor("id:item-rename", { state: "gone" });
  });

  test("Shift+F10 on the focused trigger opens the menu", async () => {
    const app = await openUnit("context-menu");
    await app.keyboard.press("tab");
    await app.keyboard.press("shift+f10");
    expect(app.shows("id:item-rename")).toBe(true);
  });

  for (const [key, first] of [["down", "item-rename"], ["up", "item-delete"]] as const) {
    test(`Shift+F10 highlights no item until ${key} goes to ${first}`, async () => {
      const app = await openUnit("context-menu");
      const highlighted = () => ["item-rename", "item-archive", "item-share", "item-delete"].filter((id) => app.viewStyle(`id:${id}`)?.backgroundColor);
      await app.keyboard.press("tab");
      await app.keyboard.press("shift+f10");
      await app.waitFor("id:item-rename");
      expect(highlighted()).toEqual([]);
      await app.keyboard.press(key);
      expect(highlighted()).toEqual([first]);
    });
  }

  test("after a right click was dismissed, Shift+F10 still highlights no item", async () => {
    const app = await openUnit("context-menu");
    await app.rightClick("id:trigger");
    await app.keyboard.press("escape");
    await app.waitFor("id:item-rename", { state: "gone" });
    await app.keyboard.press("tab");
    await app.keyboard.press("shift+f10");
    await app.waitFor("id:item-rename");
    expect(app.viewStyle("id:item-rename")?.backgroundColor ?? null).toBe(null);
    await app.keyboard.press("down");
    await app.keyboard.press("enter");
    expect(probeCount(app, "select:rename")).toBe(1);
  });

  test("the second Down after a right click selects the second enabled item", async () => {
    const app = await openUnit("context-menu", {}, { nearBottom: "true" });
    await app.rightClick("id:trigger");
    await app.keyboard.press("down");
    await app.keyboard.press("down");
    await app.keyboard.press("enter");
    expect(probeCount(app, "select:archive")).toBe(1);
  });

  test("Escape closes it without running an item", async () => {
    const app = await openUnit("context-menu");
    await app.rightClick("id:trigger");
    await app.keyboard.press("escape");
    await app.waitFor("id:item-rename", { state: "gone" });
    expect(probeCount(app, "select:rename")).toBe(0);
  });

  test("a disabled item takes no press and is dimmed to half", async () => {
    const app = await openUnit("context-menu");
    await app.rightClick("id:trigger");
    await app.press("id:item-move").catch(() => undefined);
    expect(probeCount(app, "select:move")).toBe(0);
    expect(app.viewStyle("id:item-move")?.effectiveOpacity).toBe(0.5);
    expect(app.accessibility("id:item-move")?.disabled).toBe(true);
  });

  test("the items are menu items and the destructive one is drawn in the destructive color", async () => {
    const app = await openUnit("context-menu");
    await app.rightClick("id:trigger");
    expect(app.accessibility("id:item-rename")?.role).toBe("menuitem");
    const destructive = reactLight.nodes.find((node) => node.testID === "item-delete")?.color;
    expect(app.spanStyle("text:Delete").color).toBe(destructive);
  });

  test("the submenu's item opens it and its items run", async () => {
    const app = await openUnit("context-menu");
    await app.rightClick("id:trigger");
    await app.hover("id:item-share");
    await app.waitFor("id:item-copy-link");
    await app.press("id:item-copy-link");
    expect(probeCount(app, "select:copy-link")).toBe(1);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`every part has the React height and fill (${scheme})`, async () => {
      const app = await openUnit("context-menu", { colorScheme: scheme });
      await app.rightClick("id:trigger");
      expectHeightsAndFills(app, reference[scheme]);
    });

    test(`hover takes the React fill, the destructive item its own (${scheme})`, async () => {
      const app = await openUnit("context-menu", { colorScheme: scheme });
      await app.rightClick("id:trigger");
      await expectHoverFill(app, reference[scheme], "item-rename");
      await expectHoverFill(app, reference[scheme], "item-delete");
    });
  }
});
