import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/header-session-actions-menu-items/react.dark.layout.json";
import reactLight from "../../units/header-session-actions-menu-items/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "header-session-actions-menu-items";
const open = (state: string) => openUnit(unit, {}, { state });
const item = (id: string) => `id:header-session-action-${id}`;

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the initial menu has React's height and fill, ${colorScheme}`, async () => {
    const app = await openUnit(unit, { colorScheme });
    const menu = reference.nodes.find((entry: { testID: string | null }) => entry.testID === "header-session-menu");
    expect(menu).toBeDefined();
    await app.waitFor(item("archive"));
    expectReactBox({ id: menu?.testID, height: app.layout("id:header-session-menu")?.height }, { id: menu?.testID, height: menu?.bounds.height });
    expectReactBox({ id: "header-session-menu", fill: app.viewStyle("id:header-session-menu")?.backgroundColor ?? null }, {
      id: "header-session-menu", fill: menu?.background,
    });
  });
}

describe("HeaderSessionActionsMenuItems", () => {
  test("the archive shortcut hint appears only for the current active session and honors unassignment", async () => {
    const current = await open("current");
    expect(current.texts()).toContain("⇧⌘X");
    expect(current.accessibility(item("archive"))?.name).toBe("Archive");
    expect(current.accessibility(item("rename"))?.name).toBe("Rename");
    for (const state of ["active", "disabled-shortcut", "archived"]) {
      const app = await open(state);
      expect(app.texts()).not.toContain("⇧⌘X");
    }
  });

  for (const state of ["active", "timestamp-zero"]) {
    test(`${state} requests archive confirmation and leaves restore alone`, async () => {
      const app = await open(state);
      expect(app.accessibility(item("archive"))?.role).toBe("menuitem");
      expect(app.accessibility(item("archive"))?.name).toContain("Archive");
      await app.press(item("archive"));
      expect(probeCount(app, "archive:target")).toBe(1);
      expect(probeCount(app, "restore:target")).toBe(0);
    });
  }

  test("a press on Archive counts when the chat's record changes before the button is let go", async () => {
    const app = await openUnit(unit, { clock: {} }, { state: "late-record" });
    await app.dragAndHold(item("archive"), { x: 1, y: 0 }, { hold: 0 });
    expect(probeCount(app, "late")).toBe(0);
    await app.wait(3100);
    expect(probeCount(app, "late")).toBe(1);
    await app.drop();
    await app.wait(300);
    expect(probeCount(app, "archive:target")).toBe(1);
  });

  test("restores the menu target without changing the selected session", async () => {
    const app = await open("archived");
    expect(app.count(item("archive"))).toBe(0);
    await app.press(item("restore"));
    expect(probeCount(app, "restore:target")).toBe(1);
    expect(probeCount(app, "current:another-session")).toBe(1);
    await app.waitFor("text:Session restored");
    await app.press("id:header-session-trigger");
    expect(app.count(item("restore"))).toBe(0);
    expect(app.count(item("archive"))).toBe(1);
  });

  test("failed restore leaves the session archived and the same target can be retried", async () => {
    const app = await open("restore-failure");
    await app.press(item("restore"));
    await app.waitFor("text:Failed to restore session");
    expect(probeCount(app, "archive:target")).toBe(0);
    await app.press("id:header-session-trigger");
    expect(app.count(item("archive"))).toBe(0);
    await app.press(item("restore"));
    expect(probeCount(app, "restore:target")).toBe(2);
  });

  test("subsession restore requires an active parent", async () => {
    for (const state of ["archived-archived-parent", "archived-unknown-parent"]) {
      const app = await open(state);
      expect(app.count(item("restore"))).toBe(0);
      expect(app.count(item("archive"))).toBe(0);
      expect(app.count(item("delete"))).toBe(1);
    }
    const app = await open("archived-active-parent");
    expect(app.count(item("restore"))).toBe(1);
  });

  test("Export carries the authoritative session and normalized directory", async () => {
    const app = await open("active");
    await app.press(item("export-markdown"));
    expect(probeCount(app, "export:target:/workspace")).toBe(1);
  });

  test("an unknown session draws no action rows", async () => {
    const app = await open("empty");
    expect(app.count(item("rename"))).toBe(0);
    expect(app.count(item("archive"))).toBe(0);
    expect(app.count(item("delete"))).toBe(0);
  });

  test("a session listed by the native sidebar has actions before the global index loads", async () => {
    const app = await openUnit(unit, {}, { state: "empty", nativeOnly: "true" });
    await app.press(item("delete"));
    expect(probeCount(app, "delete:target")).toBe(1);
  });
});
