import { describe, expect, test } from "nsh/test";

import { fileTreeRowPartsStates } from "../../src/ui/file-tree-row-parts.states";
import interactions from "../../units/file-tree-row-parts/interactions.json";
import reactDark from "../../units/file-tree-row-parts/react.dark.layout.json";
import reactLight from "../../units/file-tree-row-parts/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const unit = "file-tree-row-parts";
const modified = `${unit}-modified-markers-status`;
const renamed = `${unit}-status-status`;
const labels = {
  [modified]: "ملف معدّل",
  [`${unit}-added-markers-status`]: "ملف جديد",
  [`${unit}-deleted-markers-status`]: "ملف محذوف",
  [renamed]: "ملف أُعيدت تسميته",
};

describe("FileTreeRowParts", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's row and part heights, fills and texts in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id, depth, expanded, end } of fileTreeRowPartsStates) {
        const ids = [
          id, `${id}-frame`, `${id}-name`, `${id}-end`,
          ...Array.from({ length: depth }, (_, level) => `${id}-guide-${level}`),
        ];
        if (expanded !== undefined) ids.push(`${id}-chevron`);
        if (end.kind === "markers") {
          if (end.isOpen) ids.push(`${id}-markers-dot`);
          if (end.status) ids.push(`${id}-markers-status`);
        }
        if (end.kind === "status") ids.push(`${id}-status`);
        if (end.kind === "badge") {
          ids.push(`${id}-badge`);
          if (end.modified > 0) ids.push(`${id}-badge-modified`);
          if (end.added > 0) ids.push(`${id}-badge-added`);
        }
        for (const testID of ids) {
          expect(reference.nodes.filter((node: { testID: string }) => node.testID === testID)).toHaveLength(1);
        }
      }
      expectReferenceBoxes(app, reference);
      for (const node of reference.nodes) {
        if (!node.text) continue;
        expect(app.texts()).toContain(node.text);
        expect(app.spanStyle(`id:${node.testID} >> text:${node.text}`).color).toBe(node.color);
      }
    });
  }

  test("draws one guide per ancestor at the logical start and keeps guides and chevrons decorative", async () => {
    const app = await openUnit(unit);
    for (const { id, depth, direction, expanded } of fileTreeRowPartsStates) {
      const row = app.layout(`id:${id}`)!;
      for (let level = 0; level < depth; level += 1) {
        const selector = `id:${id}-guide-${level}`;
        const guide = app.layout(selector)!;
        const inset = direction === "rtl" ? row.x + row.width - guide.x - guide.width : guide.x - row.x;
        expect(inset).toBe(15 + level * 12);
        expect(guide.height).toBe(row.height);
        expect(app.accessibility(selector)).toBeNull();
      }
      expect(app.count(`id:${id}-guide-${depth}`)).toBe(0);
      if (expanded !== undefined) expect(app.accessibility(`id:${id}-chevron`)).toBeNull();
    }
  });

  test("keeps an open dot independent of git status and omits the zero folder counts", async () => {
    const app = await openUnit(unit);
    for (const { id, end } of fileTreeRowPartsStates) {
      if (end.kind === "markers") {
        const dot = `id:${id}-markers-dot`;
        expect(app.count(dot)).toBe(end.isOpen ? 1 : 0);
        expect(app.count(`id:${id}-markers-status`)).toBe(end.status ? 1 : 0);
        if (end.isOpen) expect(app.accessibility(dot)).toBeNull();
      } else if (end.kind === "badge") {
        expect(app.count(`id:${id}-badge-modified`)).toBe(end.modified > 0 ? 1 : 0);
        expect(app.count(`id:${id}-badge-added`)).toBe(end.added > 0 ? 1 : 0);
        if (end.modified > 0) expect(app.count(`id:${id}-badge-modified >> text:M${end.modified}`)).toBe(1);
        if (end.added > 0) expect(app.count(`id:${id}-badge-added >> text:A${end.added}`)).toBe(1);
      }
    }
    expect(app.layout(`id:${modified}`)!.x).toBeGreaterThan(app.layout(`id:${unit}-modified-markers-dot`)!.x);
  });

  test("names the letters with translated status labels and shows them on desktop hover", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} });
    await app.waitUntil(() => app.accessibility(`id:${modified}`)?.name === labels[modified]);
    for (const [id, label] of Object.entries(labels)) {
      expect(app.accessibility(`id:${id}`)?.name).toBe(label);
      expect(app.accessibility(`id:${id}`)?.role).toBe("text");
    }
    for (const { from, steps } of interactions) {
      for (const step of steps) {
        const label = Object.entries(labels).find(([id]) => id === step.hover)?.[1];
        if (!label) throw new Error(`Missing expected status title for ${step.hover}`);
        expect(app.texts()).not.toContain(label);
        await app.hover(`id:${step.hover}`);
        await app.clock?.runFor(600);
        await app.waitUntil(() => app.texts().includes(label));
        await app.hover(`id:${from}-name`);
        await app.clock?.runFor(600);
        await app.waitUntil(() => !app.texts().includes(label));
      }
    }
  });
});
