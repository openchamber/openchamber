import { describe, expect, test } from "nsh/test";

import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";
import reactDark from "../../units/column-resize-handle/react.dark.layout.json";
import reactLight from "../../units/column-resize-handle/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

describe("ColumnResizeHandle", () => {
  test("a drag on the handle resizes its column by the distance and reports the end width", async () => {
    const app = await openUnit("column-resize-handle");
    await app.drag("id:handle-name", { x: 40 });
    expect(app.layout("id:cell-name")?.width).toBe(240);
    expect(probeCount(app, "end:name:240")).toBe(1);
    expect(app.layout("id:cell-size")?.width).toBe(160);
  });

  test("a column never gets narrower than 40 points", async () => {
    const app = await openUnit("column-resize-handle");
    await app.drag("id:handle-size", { x: -300 });
    expect(app.layout("id:cell-size")?.width).toBe(40);
    expect(probeCount(app, "end:size:40")).toBe(1);
  });

  test("right to left, a drag towards the start widens the column", async () => {
    const app = await openUnit("column-resize-handle");
    const cell = app.layout("id:cell-rtl");
    const handle = app.layout("id:handle-rtl");
    expect(handle?.x).toBe(cell?.x);
    await app.drag("id:handle-rtl", { x: -30 });
    expect(app.layout("id:cell-rtl")?.width).toBe(150);
  });

  test("a double click resets the column", async () => {
    const app = await openUnit("column-resize-handle");
    await app.drag("id:handle-name", { x: 30 });
    await app.press("id:handle-name");
    await app.press("id:handle-name");
    expect(probeCount(app, "reset:name")).toBeGreaterThanOrEqual(1);
    expect(app.layout("id:cell-name")?.width).toBe(200);
  });

  test("screen readers hear an adjustable handle named by its label, with the width as its value", async () => {
    const app = await openUnit("column-resize-handle");
    expect(app.accessibility("id:handle-name")).toMatchObject({ role: "adjustable", label: "Resize Name", value: "200" });
  });

  test("the handle sits on the column's end edge, 8 points wide", async () => {
    const app = await openUnit("column-resize-handle");
    const cell = app.layout("id:cell-name");
    const handle = app.layout("id:handle-name");
    expect(handle?.width).toBe(8);
    expect((handle?.x ?? 0) + (handle?.width ?? 0)).toBe((cell?.x ?? 0) + (cell?.width ?? 0));
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`every part has the React height and fill (${scheme})`, async () => {
      const app = await openUnit("column-resize-handle", { colorScheme: scheme });
      expectHeightsAndFills(app, reference[scheme]);
    });
  }
});
