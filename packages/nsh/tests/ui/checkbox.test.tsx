import { describe, expect, test } from "nsh/test";

import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";
import reactDark from "../../units/checkbox/react.dark.layout.json";
import reactLight from "../../units/checkbox/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

describe("Checkbox", () => {
  test("a press on the box inside a pressable parent toggles once and never reaches the parent", async () => {
    const app = await openUnit("checkbox");
    await app.press("id:nested");
    expect(app.accessibility("id:nested")?.checked).toBe("true");
    expect(probeCount(app, "parent")).toBe(0);
  });

  test("is a checkbox named by its label, with its checked value", async () => {
    const app = await openUnit("checkbox");
    expect(app.accessibility("id:unchecked")).toMatchObject({ role: "checkbox", name: "Unchecked", checked: "false" });
    expect(app.accessibility("id:checked")).toMatchObject({ role: "checkbox", name: "Checked", checked: "true" });
    expect(app.accessibility("id:indeterminate")?.checked).toBe("mixed");
  });

  test("a press reports the next value, and an indeterminate box asks for checked", async () => {
    const app = await openUnit("checkbox");
    await app.press("id:unchecked");
    expect(probeCount(app, "unchecked:on")).toBe(1);
    await app.press("id:checked");
    expect(probeCount(app, "checked:off")).toBe(1);
    await app.press("id:indeterminate");
    expect(probeCount(app, "indeterminate:on")).toBe(1);
  });

  test("Tab reaches the box and Space toggles it", async () => {
    const app = await openUnit("checkbox");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(app.accessibility("id:unchecked")?.checked).toBe("false");
    await app.keyboard.press("space");
    expect(probeCount(app, "unchecked:on")).toBe(1);
    expect(app.accessibility("id:unchecked")?.checked).toBe("true");
  });

  test("the mark shows only while checked or indeterminate", async () => {
    const app = await openUnit("checkbox");
    expect(app.shows("id:unchecked-mark")).toBe(false);
    expect(app.shows("id:checked-mark")).toBe(true);
    expect(app.shows("id:indeterminate-mark")).toBe(true);
    await app.press("id:unchecked");
    expect(app.shows("id:unchecked-mark")).toBe(true);
  });

  test("a disabled box takes no press and, as in React, is not dimmed", async () => {
    const app = await openUnit("checkbox");
    await expect(app.press("id:disabled-unchecked")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "disabled-unchecked:on")).toBe(0);
    expect(app.accessibility("id:disabled-unchecked")?.disabled).toBe(true);
    expect(app.viewStyle("id:disabled-checked")?.effectiveOpacity).toBe(1);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`every part has the React height and fill (${scheme})`, async () => {
      const app = await openUnit("checkbox", { colorScheme: scheme });
      expectHeightsAndFills(app, reference[scheme]);
    });

    test(`hover takes the React fill (${scheme})`, async () => {
      const app = await openUnit("checkbox", { colorScheme: scheme });
      await expectHoverFill(app, reference[scheme], "unchecked");
      await expectHoverFill(app, reference[scheme], "checked");
    });
  }
});
