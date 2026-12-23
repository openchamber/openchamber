import { describe, expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";
import reactDark from "../../units/radio/react.dark.layout.json";
import reactLight from "../../units/radio/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

describe("Radio", () => {
  test("a press on an unchecked radio asks once to check it", async () => {
    const app = await openUnit("radio");
    await app.press("id:radio-off");
    expect(probeCount(app, "change:radio-off")).toBe(1);
    expect(app.accessibility("id:radio-off")?.checked).toBe("true");
  });

  test("a press on a checked radio reports nothing", async () => {
    const app = await openUnit("radio");
    await app.press("id:radio-on");
    expect(probeCount(app, "change:radio-on")).toBe(0);
  });

  test("is a radio named by its label and says whether it is checked", async () => {
    const app = await openUnit("radio");
    const off = app.accessibility("id:radio-off");
    expect(off?.role).toBe("radio");
    expect(off?.name).toBe("Off");
    expect(off?.checked).toBe("false");
    expect(app.accessibility("id:radio-on")?.checked).toBe("true");
  });

  test("a disabled radio takes no press and is dimmed to half", async () => {
    const app = await openUnit("radio");
    expect(app.enabled("id:radio-off-disabled")).toBe(false);
    await expect(app.press("id:radio-off-disabled")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "change:radio-off-disabled")).toBe(0);
    expect(app.viewStyle("id:radio-off-disabled")?.opacity).toBe(0.5);
    expect(app.accessibility("id:radio-off-disabled")?.disabled).toBe(true);
  });

  test("Space on the focused radio checks it", async () => {
    const app = await openUnit("radio");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(probeCount(app, "change:radio-off")).toBe(1);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`every state has the React size, fill and opacity (${scheme})`, async () => {
      const app = await openUnit("radio", { colorScheme: scheme });
      expectReferenceBoxes(app, reference[scheme]);
    });

    test(`hovered, it takes the React hover fill (${scheme})`, async () => {
      const app = await openUnit("radio", { colorScheme: scheme });
      await app.hover("id:radio-off");
      expectReactBox({ id: "radio-off", hover: app.viewStyle("id:radio-off")?.backgroundColor }, {
        id: "radio-off", hover: referenceState(reference[scheme], "radio-off", "hover"),
      });
    });
  }
});
