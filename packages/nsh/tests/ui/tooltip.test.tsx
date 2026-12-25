import { describe, expect, open, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import reactDark from "../../units/tooltip/react.dark.layout.json";
import reactLight from "../../units/tooltip/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

describe("Tooltip", () => {
  test("an open tooltip shows its text against its trigger", async () => {
    const app = await openUnit("tooltip");
    expect(app.shows("id:tooltip-top-content")).toBe(true);
    expect(app.texts()).toContain("Copy message");
    const trigger = app.layout("id:tooltip-top-trigger");
    const content = app.layout("id:tooltip-top-content");
    expect(content && trigger ? content.y + content.height : 0).toBe(trigger?.y);
    const below = app.layout("id:tooltip-bottom-content");
    expect(below?.y).toBe(app.layout("id:tooltip-bottom-trigger")?.y! + 28);
  });

  test("a closed tooltip shows 300 ms after the pointer rests on its trigger, and hides when it presses", async () => {
    const app = await open("../../harness/Harness.tsx", {
      platform: "macos",
      width: 1280,
      height: 800,
      clock: {},
      host: { params: { unit: "tooltip" } },
    });
    expect(app.shows("id:tooltip-closed-content")).toBe(false);
    await app.hover("id:tooltip-closed-trigger");
    await app.clock?.runFor(200);
    expect(app.shows("id:tooltip-closed-content")).toBe(false);
    await app.clock?.runFor(150);
    expect(app.shows("id:tooltip-closed-content")).toBe(true);
    expect(probeCount(app, "open:tooltip-closed:true")).toBe(1);
    await app.press("text:Closed");
    expect(probeCount(app, "press:tooltip-closed")).toBe(1);
    await app.clock?.runFor(200);
    expect(app.shows("id:tooltip-closed-content")).toBe(false);
  });

  test("Escape hides a tooltip the pointer opened until the pointer comes back", async () => {
    const app = await openUnit("tooltip", { clock: {} });
    const tooltip = "id:tooltip-closed-content";
    await app.hover("id:tooltip-closed-trigger");
    await app.waitFor(tooltip);
    await app.keyboard.press("escape");
    await app.waitFor(tooltip, { state: "gone", timeout: 200 });
    await app.clock?.runFor(1000);
    expect(app.shows(tooltip)).toBe(false);
    expect(probeCount(app, "open:tooltip-closed:false")).toBe(1);
    await app.hover("id:tooltip-top-trigger");
    await app.clock?.runFor(500);
    await app.hover("id:tooltip-closed-trigger");
    await app.waitFor(tooltip);
  });

  test("a tooltip its owner hid leaves the next Escape to the page", async () => {
    const app = await openUnit("tooltip", {}, { case: "owned" });
    const tooltip = "id:tooltip-owned-content";
    await app.hover("id:tooltip-owned-trigger");
    await app.waitFor(tooltip);
    await app.keyboard.press("x");
    await app.waitFor(tooltip, { state: "gone" });
    await app.keyboard.press("escape");
    expect(probeCount(app, "page:escape")).toBe(1);
  });

  test("a tooltip its owner hid and showed again closes on Escape", async () => {
    const app = await openUnit("tooltip", {}, { case: "owned" });
    const tooltip = "id:tooltip-owned-content";
    await app.hover("id:tooltip-owned-trigger");
    await app.waitFor(tooltip);
    await app.keyboard.press("x");
    await app.waitFor(tooltip, { state: "gone" });
    await app.keyboard.press("s");
    await app.waitFor(tooltip);
    await app.keyboard.press("escape");
    await app.waitFor(tooltip, { state: "gone" });
  });

  test("on a touch screen a long press shows it, and it hides 1.6 s after", async () => {
    const app = await open("../../harness/Harness.tsx", {
      platform: "ios",
      clock: {},
      host: { params: { unit: "tooltip" } },
    });
    expect(app.shows("id:tooltip-closed-content")).toBe(false);
    await app.longPress("id:tooltip-closed-trigger");
    expect(app.shows("id:tooltip-closed-content")).toBe(true);
    await app.clock?.runFor(1750);
    expect(app.shows("id:tooltip-closed-content")).toBe(false);
  });

  test("a finger held on a button for 600 ms shows it, and lifting that finger does not press the button", async () => {
    const app = await open("../../harness/Harness.tsx", {
      platform: "ios",
      clock: {},
      host: { params: { unit: "tooltip" } },
    });
    await app.dragAndHold("text:Closed", { x: 0 }, { hold: 500 });
    expect(app.shows("id:tooltip-closed-content")).toBe(false);
    await app.clock?.runFor(150);
    expect(app.shows("id:tooltip-closed-content")).toBe(true);
    await app.clock?.runFor(3000);
    expect(app.shows("id:tooltip-closed-content")).toBe(true);
    await app.drop();
    expect(probeCount(app, "press:tooltip-closed")).toBe(0);
    await app.dragAndHold("text:Closed", { x: 0 }, { hold: 100 });
    await app.drop();
    expect(probeCount(app, "press:tooltip-closed")).toBe(1);
    await app.clock?.runFor(150);
    expect(app.shows("id:tooltip-closed-content")).toBe(false);
  });

  test("a finger that moves more than 10 px does not show it", async () => {
    const app = await open("../../harness/Harness.tsx", {
      platform: "ios",
      clock: {},
      host: { params: { unit: "tooltip" } },
    });
    await app.dragAndHold("text:Closed", { x: 12 }, { hold: 100 });
    await app.clock?.runFor(1000);
    expect(app.shows("id:tooltip-closed-content")).toBe(false);
    await app.drop();
    await app.press("text:Closed");
    expect(probeCount(app, "press:tooltip-closed")).toBe(1);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`triggers and bubbles have the React size and fill (${scheme})`, async () => {
      const app = await openUnit("tooltip", { colorScheme: scheme });
      expectReferenceBoxes(app, reference[scheme]);
    });
  }
});
