import { describe, expect, test } from "nsh/test";

import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";
import reactDark from "../../units/collapsible/react.dark.layout.json";
import reactLight from "../../units/collapsible/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

describe("Collapsible", () => {
  test("the trigger is a button that says whether it is expanded", async () => {
    const app = await openUnit("collapsible");
    expect(app.accessibility("id:closed-trigger")).toMatchObject({ role: "button", name: "Advanced options", expanded: false });
    expect(app.accessibility("id:open-trigger")?.expanded).toBe(true);
  });

  test("a press on the trigger opens the content and a second closes it", async () => {
    const app = await openUnit("collapsible");
    expect(app.shows("id:closed-content")).toBe(false);
    await app.press("id:closed-trigger");
    expect(app.shows("id:closed-content")).toBe(true);
    expect(app.accessibility("id:closed-trigger")?.expanded).toBe(true);
    await app.press("id:closed-trigger");
    await app.waitUntil(() => !app.shows("id:closed-content"));
    expect(app.shows("id:closed-content")).toBe(false);
    expect(probeCount(app, "closed:open")).toBe(1);
    expect(probeCount(app, "closed:close")).toBe(1);
  });

  test("Space on the focused trigger toggles it", async () => {
    const app = await openUnit("collapsible");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(app.shows("id:closed-content")).toBe(true);
  });

  test("a disabled collapsible takes no press and stays closed", async () => {
    const app = await openUnit("collapsible");
    expect(app.enabled("id:disabled-trigger")).toBe(false);
    await expect(app.press("id:disabled-trigger")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(app.shows("id:disabled-content")).toBe(false);
    expect(probeCount(app, "disabled:open")).toBe(0);
  });

  test("content opened again fades in again", async () => {
    const app = await openUnit("collapsible", { clock: {} });
    await app.press("id:open-trigger");
    await app.press("id:open-trigger");
    expect(app.viewStyle("id:open-content")?.opacity).toBe(1);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`every part has the React height and fill (${scheme})`, async () => {
      const app = await openUnit("collapsible", { colorScheme: scheme });
      expectHeightsAndFills(app, reference[scheme]);
    });

    test(`the trigger's hover takes the React fill (${scheme})`, async () => {
      const app = await openUnit("collapsible", { colorScheme: scheme });
      await expectHoverFill(app, reference[scheme], "closed-trigger");
    });
  }
});
