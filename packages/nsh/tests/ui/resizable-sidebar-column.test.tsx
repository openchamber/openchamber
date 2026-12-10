import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import reactDark from "../../units/resizable-sidebar-column/react.dark.layout.json";
import reactLight from "../../units/resizable-sidebar-column/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

async function focusGrip(app: App, which: "ltr" | "rtl") {
  await app.keyboard.press("tab");
  if (which === "rtl") await app.keyboard.press("tab");
}

describe("ResizableSidebarColumn", () => {
  test("the grip is an adjustable control named by its label, with the width as its value", async () => {
    const app = await openUnit("resizable-sidebar-column");
    const node = app.accessibility("id:column-ltr-grip");
    expect(node?.role).toBe("adjustable");
    expect(node?.name).toBe("Resize sidebar");
    expect(node?.value).toContain("240");
  });

  test("arrow keys step 16 points, 64 with Shift, toward the end of the line", async () => {
    const app = await openUnit("resizable-sidebar-column");
    await focusGrip(app, "ltr");
    await app.keyboard.press("arrowright");
    expect(probeCount(app, "width:column-ltr:256")).toBe(1);
    await app.keyboard.press("shift+arrowleft");
    expect(probeCount(app, "width:column-ltr:192")).toBe(1);
    expect(app.layout("id:column-ltr")?.width).toBe(192);
  });

  test("in a right-to-left row ArrowLeft widens the column", async () => {
    const app = await openUnit("resizable-sidebar-column");
    await focusGrip(app, "rtl");
    await app.keyboard.press("arrowleft");
    expect(probeCount(app, "width:column-rtl:256")).toBe(1);
  });

  test("Home goes to the minimum, End to the most the row leaves, Return back to the default", async () => {
    const app = await openUnit("resizable-sidebar-column");
    await focusGrip(app, "ltr");
    await app.keyboard.press("home");
    expect(probeCount(app, "width:column-ltr:180")).toBe(1);
    await app.keyboard.press("end");
    expect(probeCount(app, "width:column-ltr:360")).toBe(1);
    await app.keyboard.press("enter");
    expect(probeCount(app, "width:column-ltr:260")).toBe(1);
  });

  test("a drag resizes the column and reports the width once, when it ends", async () => {
    const app = await openUnit("resizable-sidebar-column");
    await app.drag("id:column-ltr-grip", { x: 40 });
    expect(probeCount(app, "width:column-ltr:280")).toBe(1);
    expect(app.layout("id:column-ltr")?.width).toBe(280);
  });

  test("a drag in a right-to-left row widens the column toward the left", async () => {
    const app = await openUnit("resizable-sidebar-column");
    await app.drag("id:column-rtl-grip", { x: -40 });
    expect(probeCount(app, "width:column-rtl:280")).toBe(1);
  });

  test("a drag stops at the column's limits", async () => {
    const app = await openUnit("resizable-sidebar-column");
    await app.drag("id:column-ltr-grip", { x: 400 });
    expect(probeCount(app, "width:column-ltr:360")).toBe(1);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`rows, columns and grips sit where React puts them, both directions (${scheme})`, async () => {
      const app = await openUnit("resizable-sidebar-column", { colorScheme: scheme });
      expectReferenceBoxes(app, reference[scheme]);
    });
  }
});
