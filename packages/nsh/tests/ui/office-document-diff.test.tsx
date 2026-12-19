import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { officeDocumentDiffStates, officeDocumentDiffTruncatedState } from "../../src/ui/office-document-diff.states";
import interactions from "../../units/office-document-diff/interactions.json";
import reactDark from "../../units/office-document-diff/react.dark.layout.json";
import reactLight from "../../units/office-document-diff/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

const unit = "office-document-diff";
const stateId = (name: string) => `id:${unit}-${name}`;
const unchanged = "El contenido de este documento no cambió.";

async function openGallery(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(unit, { colorScheme });
  await app.waitFor(stateId("loading-label"));
  await app.waitFor(stateId("text-modified"));
  await app.waitFor(stateId("added-text-modified"));
  await app.waitFor(stateId("removed-text-original"));
  await app.waitFor(stateId("failed-title"));
  await app.waitFor(stateId("empty-workbook-title"));
  await app.waitFor(stateId("same-text-title"));
  return app;
}

function name(app: App, part: string) {
  return app.accessibility(stateId(part))?.name;
}

describe("OfficeDocumentDiff", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's state heights, fills and text in ${scheme}`, async () => {
      const app = await openGallery(scheme);
      const nodes: ReferenceNode[] = react.nodes;
      const texts = app.texts();
      for (const { id } of officeDocumentDiffStates) {
        if (id === officeDocumentDiffTruncatedState.id) continue;
        const expected = nodes.find((node) => node.testID === id);
        if (!expected) throw new Error(`React did not capture ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      for (const node of nodes) {
        if (node.text?.trim()) expect(texts).toContain(node.text);
      }
      for (const variant of ["before", "after"]) {
        const cell = `${unit}-changed-sheet-0-row-A2-${variant}`;
        const expected = nodes.find((node) => node.testID === cell);
        expect(expected?.background).toBeTruthy();
        expect(app.viewStyle(`id:${cell}`)?.backgroundColor).toBeTruthy();
      }
    });
  }

  test("keeps the loading status named immediately and adds its indicator after 200 ms", async () => {
    const app = await openUnit(unit, { clock: {} }, { locale: "en" });
    expect(app.accessibility(stateId("loading"))?.label).toBe("Loading diff...");
    expect(app.count(stateId("loading-label"))).toBe(0);
    expect(app.count(stateId("loading-spinner"))).toBe(0);
    await app.wait(199);
    expect(app.count(stateId("loading-label"))).toBe(0);
    await app.wait(1);
    expect(app.shows(stateId("loading-label"))).toBe(true);
    expect(app.shows(stateId("loading-spinner"))).toBe(true);
  });

  test("sends extracted versions to renderText and uses distinct unchanged and failed states", async () => {
    const app = await openGallery();
    expect(app.texts()).toContain("# Document\n\nQuarterly plan");
    expect(app.texts()).toContain("# Document\n\nRevised quarterly plan");
    expect(app.count(stateId("text-original"))).toBe(1);
    expect(app.count(stateId("text-modified"))).toBe(1);
    expect(app.count(stateId("added-text-original"))).toBe(0);
    expect(app.count(stateId("removed-text-modified"))).toBe(0);
    expect(app.count(stateId("same-text-original"))).toBe(0);
    expect(app.count(stateId("same-text-modified"))).toBe(0);
    expect(app.texts().filter((text) => text === unchanged)).toHaveLength(2);
    expect(app.texts()).toContain("No se pudo comparar este documento.");
    expect(app.shows(stateId("failed-icon"))).toBe(true);
  });

  test("shows the ordered changes and gives workbook tables, columns and headings their roles and names", async () => {
    const app = await openGallery();
    const sheet = "changed-sheet-0";
    expect(app.accessibility(stateId(`${sheet}-table`))?.role).toBe("table");
    expect(app.accessibility(stateId(`${sheet}-row-A2`))?.role).toBe("row");
    expect(app.accessibility(stateId(`${sheet}-row-A2-before`))?.role).toBe("cell");
    for (const [column, label] of [["cell", "Celda"], ["before", "Antes"], ["after", "Después"]]) {
      expect(app.accessibility(stateId(`${sheet}-header-${column}`))).toMatchObject({ role: "columnheader", name: label });
    }
    expect(app.count(stateId(`${sheet}-name`))).toBe(0);
    expect(app.count(stateId(`${sheet}-row-A1`))).toBe(0);
    expect(name(app, `${sheet}-row-A2-before`)).toBe("10");
    expect(name(app, `${sheet}-row-A2-after`)).toBe("12");
    expect(name(app, `${sheet}-row-A3-before`)).toBe("70");
    expect(name(app, `${sheet}-row-A3-after`)).toBe("");
    expect(name(app, `${sheet}-row-B4-before`)).toBe("");
    expect(name(app, `${sheet}-row-B4-after`)).toBe("80");
    expect(app.layout(stateId(`${sheet}-row-A3`))!.y).toBeLessThan(app.layout(stateId(`${sheet}-row-B4`))!.y);
    expect(app.accessibility(stateId("sheets-sheet-0-name"))).toMatchObject({ role: "header", name: "Budget", level: 3 });
    expect(name(app, "sheets-sheet-1-name")).toBe("Previsión");
    expect(name(app, "sheets-sheet-2-name")).toBe("Vacía");
    expect(name(app, "sheets-sheet-3-name")).toBe("Archived");
    expect(app.texts().filter((text) => text === "Hoja nueva")).toHaveLength(2);
    expect(app.texts()).toContain("Hoja eliminada");
    expect(app.layout(stateId("rtl-sheet-0-header-cell"))!.x).toBeGreaterThan(app.layout(stateId("rtl-sheet-0-header-after"))!.x);
  });

  test("Tabs to the overflowing table and scrolls both ways with the arrow keys", async () => {
    const cell = stateId("narrow-sheet-0-header-cell");
    const viewport = stateId("narrow-sheet-0-scroll");
    for (const { steps } of interactions) {
      const app = await openGallery();
      const start = app.layout(cell)!.x;
      const frame = app.layout(viewport);
      for (const { key } of steps) await app.keyboard.press(key.toLowerCase());
      const current = app.layout(cell)!.x;
      if (steps.at(-1)?.key === "ArrowLeft") {
        expect(current).toBe(start);
        await app.scroll(viewport, 24);
        expect(app.layout(cell)!.x).toBeLessThan(start);
      } else {
        expect(current).toBeLessThan(start);
      }
      expect(app.layout(viewport)).toEqual(frame);
    }
  });

  test("shows the first 2,000 workbook changes and reports the full count", async () => {
    const app = await openUnit(officeDocumentDiffTruncatedState.id);
    await app.waitFor(stateId("truncated-sheet-0-truncated"));
    expect(app.texts()).toContain("Primeras 2000 de 2001 celdas cambiadas");
    expect(name(app, "truncated-sheet-0-row-A2000-after")).toBe("12");
    expect(app.count(stateId("truncated-sheet-0-row-A2001"))).toBe(0);
  });
});
