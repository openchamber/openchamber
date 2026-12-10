import { describe, expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import reactDark from "../../units/scrollable-overlay/react.dark.layout.json";
import reactLight from "../../units/scrollable-overlay/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

describe("ScrollableOverlay and ScrollShadow", () => {
  test("a list that overflows below shows the bottom fade at rest, both once scrolled, the top one at the end", async () => {
    const app = await openUnit("scrollable-overlay");
    expect(probeCount(app, "shadow:scroll-shadow-top:bottom")).toBe(1);
    await app.scroll("id:scroll-shadow-top", 40);
    expect(probeCount(app, "shadow:scroll-shadow-top:both")).toBe(1);
    await app.scroll("id:scroll-shadow-top", 400);
    expect(probeCount(app, "shadow:scroll-shadow-top:top")).toBe(1);
  });

  test("a list scrolled into its middle starts with both fades", async () => {
    const app = await openUnit("scrollable-overlay");
    expect(probeCount(app, "shadow:scroll-shadow-middle:both")).toBe(1);
  });

  test("a list that fits shows no fade", async () => {
    const app = await openUnit("scrollable-overlay");
    expect(probeCount(app, "shadow:scroll-short:none") + probeCount(app, "shadow:scroll-short:bottom")).toBe(0);
  });

  test("a scroller without the shadow reports none", async () => {
    const app = await openUnit("scrollable-overlay");
    await app.scroll("id:scroll-plain", 40);
    expect(probeCount(app, "scroll:scroll-plain")).toBeGreaterThan(0);
    expect(probeCount(app, "shadow:scroll-plain:both")).toBe(0);
  });

  test("the frame keeps 6 points on its end for the overlay thumb", async () => {
    const app = await openUnit("scrollable-overlay");
    expect(app.layout("id:scroll-plain-frame")!.width - app.layout("id:scroll-plain")!.width).toBe(6);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`frames, scrollers and rows sit where React puts them, scrolled or not (${scheme})`, async () => {
      const app = await openUnit("scrollable-overlay", { colorScheme: scheme });
      expectReferenceBoxes(app, reference[scheme]);
      expect(app.layout("id:scroll-shadow-middle-row-0")?.y).toBe(-68);
    });
  }
});
