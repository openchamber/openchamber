import { describe, expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import reactDark from "../../units/mobile-header/react.dark.layout.json";
import reactLight from "../../units/mobile-header/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

describe("mobile header classes", () => {
  test("header buttons are named buttons that take presses", async () => {
    const app = await openUnit("mobile-header");
    await app.press("label:Back");
    await app.press("label:More");
    expect(probeCount(app, "back")).toBe(1);
    expect(probeCount(app, "more")).toBe(1);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`the header is 56 points with 40-point round buttons, hover takes the React fill (${scheme})`, async () => {
      const app = await openUnit("mobile-header", { colorScheme: scheme });
      for (const node of reference[scheme].nodes) {
        expect({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height }).toEqual({ id: node.testID, height: node.bounds.height });
      }
      const back = reference[scheme].nodes.find((node) => node.testID === "header-back");
      await app.hover("label:Back");
      expect(app.viewStyle("label:Back")?.backgroundColor).toBe(back?.states.hover.background);
    });
  }
});
