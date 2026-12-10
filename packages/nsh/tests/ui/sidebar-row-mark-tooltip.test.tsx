import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { sidebarRowMarkTooltipFixture as fixture } from "../../src/ui/sidebar-row-mark-tooltip.states";
import reactChanged from "../../units/sidebar-row-mark-tooltip/react.changed-label.light.layout.json";
import reactClosedDark from "../../units/sidebar-row-mark-tooltip/react.dark.layout.json";
import reactHoverDark from "../../units/sidebar-row-mark-tooltip/react.hover.dark.layout.json";
import reactHoverLight from "../../units/sidebar-row-mark-tooltip/react.hover.light.layout.json";
import reactClosedLight from "../../units/sidebar-row-mark-tooltip/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const unit = "sidebar-row-mark-tooltip";
const trigger = `id:${fixture.triggerId}`;
const popup = `id:${fixture.popupId}`;
const next = `id:${fixture.nextFocusId}`;
const initialLabel = reactHoverLight.nodes.find((node) => node.testID === fixture.popupId)!.text!;
const changedLabel = reactChanged.nodes.find((node) => node.testID === fixture.popupId)!.text!;

function expectTopGap(app: App) {
  const anchor = app.layout(trigger);
  const tip = app.layout(popup);
  expect(anchor).not.toBeNull();
  expect(tip).not.toBeNull();
  expect(anchor!.y - (tip!.y + tip!.height)).toBe(6);
}

describe("SidebarRowMarkTooltip", () => {
  for (const [scheme, closed, hover] of [
    ["light", reactClosedLight, reactHoverLight],
    ["dark", reactClosedDark, reactHoverDark],
  ] as const) {
    test(`starts closed and opens above the real mark after hover (${scheme})`, async () => {
      const app = await openUnit(unit, { platform: "linux", colorScheme: scheme, clock: {} });
      expect(app.shows(popup)).toBe(false);
      expect(app.accessibility(trigger)?.name).toBe(initialLabel);
      expectReferenceBoxes(app, closed);

      await app.hover(trigger);
      await app.clock?.runFor(299);
      expect(app.shows(popup)).toBe(false);
      await app.clock?.runFor(301);
      expect(app.texts()).toContain(initialLabel);
      expectReferenceBoxes(app, hover);
      expectTopGap(app);

      await app.hover(next);
      await app.clock?.runFor(300);
      expect(app.shows(popup)).toBe(false);
      expect(probeCount(app, "row-mark-press")).toBe(0);
    });
  }

  for (const platform of ["linux", "macos"] as const) {
    test(`Tab opens, F2 updates the open label, and the next Tab closes (${platform})`, async () => {
      const app = await openUnit(unit, { platform, clock: {} });
      await app.keyboard.press("tab");
      await app.clock?.runFor(300);
      expect(app.count(popup)).toBe(1);
      expect(app.texts()).toContain(initialLabel);

      await app.keyboard.press(fixture.changeLabelKey.toLowerCase());
      await app.clock?.runFor(300);
      expect(app.count(popup)).toBe(1);
      expect(app.texts()).toContain(changedLabel);
      expect(app.texts()).not.toContain(initialLabel);
      expect(app.accessibility(trigger)?.name).toBe(initialLabel);
      expectTopGap(app);

      await app.keyboard.press("tab");
      await app.clock?.runFor(300);
      expect(app.shows(popup)).toBe(false);
      expect(probeCount(app, "row-mark-press")).toBe(0);
    });
  }

  test("press closes the hovered tooltip and invokes the child once", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} });
    await app.hover(trigger);
    await app.clock?.runFor(600);
    expect(app.count(popup)).toBe(1);
    await app.press(trigger);
    await app.clock?.runFor(300);
    expect(app.shows(popup)).toBe(false);
    expect(probeCount(app, "row-mark-press")).toBe(1);
  });

  test("an open keyboard hint follows its mark when the containing view scrolls", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} }, { scroll: "true" });
    await app.keyboard.press("tab");
    await app.clock?.runFor(300);
    expectTopGap(app);
    const initialY = app.layout(trigger)!.y;

    await app.scroll("id:sidebar-row-mark-scroll", 16);
    await app.waitUntil(() => (app.layout(trigger)?.y ?? initialY) < initialY);
    expectTopGap(app);
    expect(probeCount(app, "row-mark-press")).toBe(0);
  });
});
