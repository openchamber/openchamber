import { describe, expect, open, test } from "nsh/test";
import type { App, OpenOptions } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import reactDark from "../../units/row-tooltip/react.dark.layout.json";
import reactLight from "../../units/row-tooltip/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

function openClocked(platform: "macos" | "ios" = "macos"): Promise<App> {
  const options: OpenOptions = {
    platform,
    clock: {},
    host: { params: { unit: "row-tooltip" } },
  };
  if (platform === "macos") {
    options.width = 1280;
    options.height = 800;
  }
  return open("../../harness/Harness.tsx", options);
}

describe("Row tooltip", () => {
  test("opens after the hover delay on the hovered control", async () => {
    const app = await openClocked();
    await app.hover("id:row-send");
    expect(app.shows("id:row-send-tooltip")).toBe(false);
    await app.clock?.runFor(350);
    expect(app.shows("id:row-send-tooltip")).toBe(true);
    expect(app.texts()).toContain("Send it");
  });

  test("moving to the next control right after one closed shows it at once, and leaving closes it", async () => {
    const app = await openClocked();
    await app.hover("id:row-send");
    await app.clock?.runFor(350);
    await app.hover("id:row-plain");
    await app.clock?.runFor(150);
    expect(app.shows("id:row-send-tooltip")).toBe(false);
    await app.hover("id:row-send");
    await app.clock?.runFor(16);
    expect(app.shows("id:row-send-tooltip")).toBe(true);
  });

  test("a press closes it and runs the control's own press", async () => {
    const app = await openClocked();
    await app.hover("id:row-send");
    await app.clock?.runFor(350);
    await app.press("id:row-send");
    await app.clock?.runFor(200);
    expect(app.shows("id:row-send-tooltip")).toBe(false);
    expect(probeCount(app, "press:row-send")).toBe(1);
  });

  test("a control without a label has no tooltip", async () => {
    const app = await openClocked();
    await app.hover("id:row-plain");
    await app.clock?.runFor(1000);
    expect(app.count("id:row-plain-tooltip")).toBe(0);
  });

  test("on a touch screen a long press shows the label without pressing the control, and it closes after 1.6 s", async () => {
    const app = await openClocked("ios");
    await app.longPress("id:row-send");
    expect(app.shows("id:row-send-tooltip")).toBe(true);
    expect(probeCount(app, "press:row-send")).toBe(0);
    await app.clock?.runFor(1700);
    expect(app.shows("id:row-send-tooltip")).toBe(false);
    await app.press("id:row-send");
    expect(probeCount(app, "press:row-send")).toBe(1);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`controls and open tooltips have the React size and fill, 6 points off the control (${scheme})`, async () => {
      const app = await openUnit("row-tooltip", { colorScheme: scheme });
      expectReferenceBoxes(app, reference[scheme]);
      const control = app.layout("id:row-pin");
      expect(app.layout("id:row-pin-tooltip")!.y + app.layout("id:row-pin-tooltip")!.height + 6).toBe(control?.y);
    });
  }
});
