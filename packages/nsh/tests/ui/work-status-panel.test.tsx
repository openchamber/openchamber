import { expectReactBox, reactPaintedFill } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { panelFixtures } from "../../src/ui/work-status-panel.states";
import reactDark from "../../units/work-status-panel/react.dark.layout.json";
import reactLight from "../../units/work-status-panel/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = () => openUnit("work-status-panel");

describe("WorkStatusPanel", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the docked, closed and floating panels in ${scheme}`, async () => {
      const app = await openUnit("work-status-panel", { colorScheme: scheme });
      for (const { id } of panelFixtures) {
        const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React Work status fixture ${id}`);
        expectReactBox({ id: expected?.testID, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id: expected?.testID, height: expected.bounds.height, fill: reactPaintedFill(expected) });
      }
    });
  }

  test("the docked panel is a square 310 px column, and closed it takes no width", async () => {
    const app = await open();
    expect(app.layout("id:work-panel-docked")?.width).toBe(310);
    expect(app.viewStyle("id:work-panel-docked")?.borderRadius ?? 0).toBe(0);
    expect(app.layout("id:work-panel-closed")?.width ?? 0).toBe(0);
  });

  test("an operator can open Choose sections with the keyboard, then Escape closes the dialog", async () => {
    const app = await open();
    const trigger = "id:work-panel-docked-choose";
    expect(app.accessibility(trigger)?.role).toBe("button");
    expect(app.accessibility(trigger)?.name).toBe("Choose sections");
    expect(app.shows("id:work-panel-closed-choose")).toBe(false);
    // Four fixture buttons, the turn stats, then the trigger. React reaches the trigger before the
    // sections; NSH walks siblings in their z order and the trigger lies above them.
    for (let index = 0; index < 6; index++) await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitFor("role:dialog[Panel sections]");
    expect(probeCount(app, "todos:work-panel-docked")).toBe(1);
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count("role:dialog[Panel sections]") === 0);
    // The floating panel beside it leaves this Escape to the dialog and the next one to the hint
    // that the returned focus opens, as in React, and takes the third.
    expect(probeCount(app, "overlay:dismiss")).toBe(0);
    const hints = () => app.texts().filter((text) => text === "Choose sections").length;
    await app.waitUntil(() => hints() === 1);
    await app.keyboard.press("escape");
    await app.waitUntil(() => hints() === 0);
    expect(probeCount(app, "overlay:dismiss")).toBe(0);
    await app.keyboard.press("escape");
    expect(probeCount(app, "overlay:dismiss")).toBe(1);
  });

  test("the hint of a focused Choose sections closes when the pointer leaves the button, as React's does", async () => {
    const app = await open();
    const hints = () => app.texts().filter((text) => text === "Choose sections").length;
    for (let index = 0; index < 6; index++) await app.keyboard.press("tab");
    await app.waitUntil(() => hints() === 1);
    await app.hover("id:work-panel-docked-choose");
    expect(hints()).toBe(1);
    await app.hover("id:work-panel-hide");
    await app.waitUntil(() => hints() === 0);
  });

  test("the all-hidden state keeps the column and offers a second named trigger", async () => {
    const app = await open();
    expect(probeCount(app, "column:true:true")).toBe(1);
    await app.press("id:work-panel-hide");
    expect(app.texts()).toContain("No sections selected");
    const trigger = "id:work-panel-docked-choose-empty";
    expect(app.accessibility(trigger)?.name).toBe("Choose sections");
    await app.press(trigger);
    expect(probeCount(app, "todos:work-panel-docked")).toBe(1);
  });

  test("an enabled layout with no content releases its column without an empty-state prompt", async () => {
    const app = await open();
    await app.press("id:work-panel-no-data");
    expect(app.shows("id:work-panel-docked-empty")).toBe(false);
    await app.waitUntil(() => !app.shows("id:work-panel-docked-choose"));
    expect(app.layout("id:work-panel-docked")?.width ?? 0).toBe(0);
    expect(probeCount(app, "column:false:false")).toBeGreaterThan(0);
  });

  for (const method of ["outside", "escape"]) {
    test(`${method} dismisses the floating panel once`, async () => {
      const app = await open();
      const trigger = "id:work-panel-overlay-choose";
      expect(app.enabled(trigger)).toBe(true);
      if (method === "outside") await app.press("id:work-panel-outside");
      else await app.keyboard.press("escape");
      expect(app.enabled(trigger)).toBe(false);
      expect(probeCount(app, "overlay:dismiss")).toBe(1);
    });
  }

  test("Escape closes the floating panel while the pointer shows a button's hint", async () => {
    const app = await open();
    const hints = () => app.texts().filter((text) => text === "Choose sections").length;
    const before = hints();
    await app.hover("id:work-panel-overlay-choose");
    await app.waitUntil(() => hints() === before + 1);
    await app.keyboard.press("escape");
    expect(probeCount(app, "overlay:dismiss")).toBe(1);
    await app.waitUntil(() => hints() === before);
  });

  test("a press in a menu the floating card opened leaves the card open, as React's popup mark does", async () => {
    const app = await openUnit("work-status-panel", {}, { popup: "true" });
    const mode = "role:button[Mode: Short]";
    const full = "role:menuitemradio[Full]";
    await app.waitFor(mode);
    await app.press(mode);
    await app.waitFor(full);
    await app.press(full);
    await app.waitUntil(() => probeCount(app, 'popup:post:{"id":"mode","value":"full"}') === 1);
    await app.wait(200);
    expect(probeCount(app, "popup:dismiss")).toBe(0);
    expect(app.shows("label:Work status")).toBe(true);
  });

  test("a press beside the card right after choosing a menu option still closes it", async () => {
    const app = await openUnit("work-status-panel", {}, { popup: "true" });
    const mode = "role:button[Mode: Short]";
    const full = "role:menuitemradio[Full]";
    await app.waitFor(mode);
    await app.press(mode);
    await app.waitFor(full);
    await app.press(full);
    expect(probeCount(app, "popup:dismiss")).toBe(0);
    await app.press("id:work-panel-popup-outside");
    await app.waitUntil(() => probeCount(app, "popup:dismiss") === 1);
    expect(probeCount(app, "popup:outside-pressed")).toBe(1);
  });

  test("a press where a closed menu was, outside the card, closes the card", async () => {
    const app = await openUnit("work-status-panel", {}, { popup: "true" });
    const mode = "role:button[Mode: Short]";
    const short = "role:menuitemradio[Short]";
    const full = "role:menuitemradio[Full]";
    await app.waitFor(mode);
    await app.press(mode);
    await app.waitFor(full);
    const first = app.layout(short);
    const last = app.layout(full);
    const card = app.layout("label:Work status");
    const surface = app.layout("id:work-panel-popup-surface");
    if (!first || !last || !card || !surface) throw new Error("the menu items, the card or the surface have no layout");
    // A point on the menu's items below the card's bottom edge.
    const top = Math.min(first.y, last.y);
    const bottom = Math.max(first.y + first.height, last.y + last.height);
    const y = Math.max(top + 2, card.y + card.height + 2);
    if (y >= bottom - 1) throw new Error(`the menu (${top}..${bottom}) does not reach below the card (${JSON.stringify(card)})`);
    const x = last.x + last.width / 2;
    // A choice leaves the menu open, as React's does; Escape closes the menu alone. Its rect stays registered but inactive.
    await app.press(full);
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count(full) === 0);
    expect(probeCount(app, "popup:dismiss")).toBe(0);
    await app.press("id:work-panel-popup-surface", { position: { x: x - surface.x, y: y - surface.y } });
    await app.waitUntil(() => probeCount(app, "popup:dismiss") === 1);
    expect(probeCount(app, "popup:surface-pressed")).toBe(1);
  });

  test("the same card closes on a press outside it and its popups", async () => {
    const app = await openUnit("work-status-panel", {}, { popup: "true" });
    await app.waitFor("role:button[Mode: Short]");
    await app.press("id:work-panel-popup-outside");
    await app.waitUntil(() => probeCount(app, "popup:dismiss") === 1);
    expect(probeCount(app, "popup:outside-pressed")).toBe(1);
  });

  test("Choose sections opened by a press takes the focus from a field outside, and Escape closes the dialog", async () => {
    const app = await openUnit("work-status-panel", {}, { popup: "true" });
    await app.type("id:work-panel-popup-field", "draft");
    await app.press("id:work-panel-popup-choose");
    await app.waitFor("role:dialog[Panel sections]");
    await app.waitUntil(() => probeCount(app, "popup:field-blur") === 1);
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count("role:dialog[Panel sections]") === 0);
    expect(app.value("id:work-panel-popup-field")).toBe("draft");
    expect(probeCount(app, "popup:dismiss")).toBe(0);
  });
});
