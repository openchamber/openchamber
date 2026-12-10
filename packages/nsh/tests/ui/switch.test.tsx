import { describe, expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import reactDark from "../../units/switch/react.dark.layout.json";
import reactLight from "../../units/switch/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

describe("Switch", () => {
  test("a press asks for the other value", async () => {
    const app = await openUnit("switch");
    await app.press("id:switch-default-off");
    expect(probeCount(app, "change:switch-default-off:true")).toBe(1);
    expect(app.accessibility("id:switch-default-off")?.checked).toBe("true");
    await app.press("id:switch-default-off");
    expect(probeCount(app, "change:switch-default-off:false")).toBe(1);
  });

  test("is a switch named by its label and says whether it is on", async () => {
    const app = await openUnit("switch");
    const node = app.accessibility("id:switch-sm-on");
    expect(node?.role).toBe("switch");
    expect(node?.name).toBe("On");
    expect(node?.checked).toBe("true");
    expect(app.accessibility("id:switch-sm-off")?.checked).toBe("false");
  });

  test("a disabled switch takes no press and, as in React, is not dimmed", async () => {
    const app = await openUnit("switch");
    await expect(app.press("id:switch-default-on-disabled")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "change:switch-default-on-disabled:false")).toBe(0);
    expect(app.accessibility("id:switch-default-on-disabled")?.disabled).toBe(true);
    expect(app.viewStyle("id:switch-default-on-disabled")?.effectiveOpacity).toBe(1);
  });

  test("a loading switch says it is busy and shows a spinner in its thumb", async () => {
    const app = await openUnit("switch");
    expect(app.accessibility("id:switch-default-loading")?.busy).toBe(true);
    expect(app.viewStyle("id:switch-default-loading-thumb")?.backgroundColor).toBe("#886914ff");
    expect(app.layout("id:switch-default-loading-spinner")?.width).toBe(12);
    expect(app.viewStyle("id:switch-default-on-thumb")?.backgroundColor).toBe("#ffffffff");
  });

  test("Space on the focused switch turns it on", async () => {
    const app = await openUnit("switch");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(probeCount(app, "change:switch-default-off:true")).toBe(1);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`every state has the React size and fill (${scheme})`, async () => {
      const app = await openUnit("switch", { colorScheme: scheme });
      expectReferenceBoxes(app, reference[scheme]);
    });
  }
});
