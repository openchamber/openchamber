import { describe, expect, open, test } from "nsh/test";

import { lineValueAt } from "../../src/ui/ui-block-kit";

const openCharts = async () => {
  const app = await open("./ui-block-charts-app.tsx", { platform: "macos", width: 800, height: 3000 });
  await app.waitFor("text:Total");
  return app;
};

describe("UiBlock charts", () => {
  test("a heat map names the highest reading until a cell is picked", async () => {
    const app = await openCharts();
    expect(app.texts()).toContain("API · Tue · 48 ms");
    expect(app.count("label:API · Wed · –")).toBe(1);
    await app.press("label:Web · Mon · 30 ms");
    expect(app.texts()).toContain("Web · Mon · 30 ms");
  });

  test("a heat map sets its readings in rows and columns", async () => {
    const app = await openCharts();
    const cell = (label: string) => app.layout(`label:${label}`);
    const [first, right, below] = [cell("API · Mon · 12 ms"), cell("API · Tue · 48 ms"), cell("Web · Mon · 30 ms")];
    if (!first || !right || !below) throw new Error("missing heat map cells");
    expect(right.y).toBe(first.y);
    expect(right.x).toBeGreaterThan(first.x);
    expect(below.x).toBe(first.x);
    expect(below.y).toBeGreaterThan(first.y);
  });

  test("a waterfall keeps the running total exact and signs its changes", async () => {
    const app = await openCharts();
    for (const text of ["+$40.1", "$-25", "$115.1", "$100 → $115.1"]) expect(app.texts()).toContain(text);
  });

  test("tasks show their length and their place on the axis", async () => {
    const app = await openCharts();
    expect(app.texts()).toContain("6 days");
    expect(app.count("label:Build · 2 days → 8 days")).toBe(1);
  });

  test("a share chart reads the total, then the part that is picked", async () => {
    const app = await openCharts();
    expect(app.texts()).toContain("1\u202f000 k");
    await app.press("text:Input");
    expect(app.texts()).not.toContain("1\u202f000 k");
    expect(app.texts().filter((text) => text === "300 k")).toHaveLength(2);
  });

  test("a block keeps up with a reply that is still being written", async () => {
    const app = await openCharts();
    expect(app.texts()).toContain("Wri");
    await app.press("id:stream");
    expect(app.texts()).toContain("Written");
    expect(app.texts()).not.toContain("Wri");
  });

  test("bars with negative values are measured from a shared zero", async () => {
    const app = await openCharts();
    for (const text of ["12", "-4", "10", "6", "-5"]) expect(app.texts()).toContain(text);
  });

  test("a history is drawn in a stat and in table cells, not written as text", async () => {
    const app = await openCharts();
    expect(app.count("label:120, 98, –, 104, 87")).toBe(1);
    expect(app.count("label:1, 4, 2, 8")).toBe(1);
    expect(app.texts()).toContain("2 min");
  });

  test("a table with a history reads its cells as one line of text", async () => {
    const app = await openCharts();
    expect(app.texts()).toContain("# Web");
    expect(app.texts()).toContain("Last week");
  });

  test("a table with a history is copied with its values", async () => {
    const app = await openCharts();
    await app.press("id:carded >> label:Copy table");
    await app.press("text:CSV");
    expect(app.clipboard()).toBe('Worker,Load,Week\nMail,33,"3, –, 2.5"\nLogin,9,–');
  });

  test("the pointer is measured against the curve that is drawn", () => {
    const line = [10, 100, 20, 80].map((point, index) => ({ index, point }));
    expect(lineValueAt(line, 1)).toBe(100);
    expect(Math.round(lineValueAt(line, 0.5) ?? 0)).toBe(55);
    expect(lineValueAt(line, 0.75)).toBeGreaterThan(77.5);
    expect(lineValueAt(line.slice(0, 2), 0.75)).toBe(77.5);
    expect(lineValueAt(line, 3.2)).toBe(null);
  });
});
