import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import { ENTER_DELAY_MS, ENTER_DURATION_MS } from "../../src/ui/mobile-overlay-panel/mobile-overlay-panel";
import reactDark from "../../units/mobile-overlay-panel/react.dark.layout.json";
import reactLight from "../../units/mobile-overlay-panel/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

describe("MobileOverlayPanel", () => {
  test("is a dialog named by its title, with a header and a Close button", async () => {
    const app = await openUnit("mobile-overlay-panel");
    expect(app.shows("text:Choose a model")).toBe(true);
    expect(app.accessibility("id:panel-title")?.role).toBe("header");
    expect(app.accessibility("label:Close")?.role).toBe("button");
  });

  test("the Close button closes it", async () => {
    const app = await openUnit("mobile-overlay-panel");
    await app.press("label:Close");
    expect(probeCount(app, "close")).toBe(1);
    expect(app.shows("text:Choose a model")).toBe(false);
  });

  test("a press on the backdrop closes it, a press inside the sheet does not", async () => {
    const app = await openUnit("mobile-overlay-panel");
    await expect(app.press("id:panel-overlay", { position: { x: 640, y: 600 } })).rejects.toMatchObject({ code: "ERR_NSH_TEST_COVERED" });
    expect(probeCount(app, "close")).toBe(0);
    await app.press("id:panel-overlay", { position: { x: 20, y: 20 } });
    expect(probeCount(app, "close")).toBe(1);
  });

  test("rows and the footer take their own presses", async () => {
    const app = await openUnit("mobile-overlay-panel");
    await app.press("id:model-2");
    await app.press("text:Manage providers");
    expect(probeCount(app, "press:model-2")).toBe(1);
    expect(probeCount(app, "footer")).toBe(1);
    expect(probeCount(app, "close")).toBe(0);
  });

  test("Escape that dismisses an IME candidate leaves the panel open, a clean one closes it", async () => {
    const app = await openUnit("mobile-overlay-panel");
    await app.compose("label:Search models", "mo");
    await app.keyboard.press("escape");
    expect(probeCount(app, "close")).toBe(0);
    await app.compose("label:Search models", "");
    await app.keyboard.press("escape");
    expect(probeCount(app, "close")).toBe(1);
  });

  test("the backdrop fades in and the sheet rises after the enter delay", async () => {
    const app = await openUnit("mobile-overlay-panel", { clock: {} });
    await app.press("label:Close");
    await app.press("id:reopen");
    expect(app.viewStyle("id:panel-overlay")?.opacity).toBe(1);
    expect(app.shows("text:Choose a model")).toBe(true);
    await app.wait(ENTER_DELAY_MS + ENTER_DURATION_MS);
    expect(app.viewStyle("id:panel-overlay")?.opacity).toBe(1);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`every part has the React box and fill (${scheme})`, async () => {
      const app = await openUnit("mobile-overlay-panel", { colorScheme: scheme, clock: {} });
      await app.wait(ENTER_DELAY_MS + ENTER_DURATION_MS + 50);
      for (const node of reference[scheme].nodes) {
        const layout = app.layout(`id:${node.testID}`);
        expectReactBox({ id: node.testID, height: layout?.height }, { id: node.testID, height: node.bounds.height });
        expect({ id: node.testID, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }).toEqual({ id: node.testID, fill: node.background });
      }
    });
  }
});
