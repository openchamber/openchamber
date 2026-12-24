import { expectReactBox, reactPaintedFill } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { guestToolTableStates, longGuestToolValue } from "../../src/ui/guest-tool-table.states";
import interactions from "../../units/guest-tool-table/interactions.json";
import reactDark from "../../units/guest-tool-table/react.dark.layout.json";
import reactLight from "../../units/guest-tool-table/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string | null;
  bounds: { y: number; width: number; height: number };
  background: string | null;
  text: string | null;
};

const narrow = "guest-tool-table-narrow";
const capped = "guest-tool-table-capped";
const moreRows = "+3 lignes de plus";

describe("GuestToolTable", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("guest-tool-table", { colorScheme: scheme });
      await app.waitFor(`text:${moreRows}`);
      for (const { id } of guestToolTableStates) {
        for (const part of [id, `${id}-tile`]) {
          const expected = react.nodes.find((node: ReferenceNode) => node.testID === part);
          if (!expected) throw new Error(`React did not render ${part}`);
          expectReactBox({ id: part, height: app.layout(`id:${part}`)?.height }, { id: part, height: expected.bounds.height });
          expectReactBox({ id: part, fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null }, {
            id: part, fill: reactPaintedFill(expected),
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("guest-tool-table");
    await app.waitFor(`text:${moreRows}`);
    const texts = app.texts();
    const frame: ReferenceNode | undefined = reactLight.nodes.find((node: ReferenceNode) => node.testID === `${capped}-frame`);
    if (!frame) throw new Error("Missing capped table frame in the React layout");
    const expected = reactLight.nodes.flatMap((node: ReferenceNode) => {
      if (!node.text || (node.testID?.startsWith(capped) && node.bounds.y < frame.bounds.y)) return [];
      return [node.text];
    });
    expect(expected).toContain(moreRows);
    for (const text of expected) expect(texts).toContain(text);
  });

  test("keeps column order and exposes the read-only table semantics", async () => {
    const app = await openUnit("guest-tool-table");
    const base = "guest-tool-table-base";
    expect(app.accessibility(`id:${base}-table`)?.role).toBe("table");
    expect(app.accessibility(`id:${base}-header`)?.role).toBe("row");
    expect(app.accessibility(`id:${base}-header-cell-1`)).toMatchObject({
      role: "columnheader", name: "details.0.enabled",
    });
    expect(app.accessibility(`id:${base}-row-0-cell-1`)).toMatchObject({ role: "cell", name: "false" });
    expect(app.accessibility(`id:${base}-row-0-cell-2`)).toMatchObject({ role: "cell", name: "0" });
    expect(app.accessibility("id:guest-tool-table-values-row-0-cell-0")?.name).toBe('["blue",7]');
    expect(app.accessibility("id:guest-tool-table-values-row-1-cell-0")?.name).toBe('{"tag":"green"}');
    expect(app.accessibility("id:guest-tool-table-values-row-0-cell-1")?.name ?? "").toBe("");
    expect(app.accessibility("id:guest-tool-table-values-row-0-cell-2")?.name ?? "").toBe("");
    const rtl = "guest-tool-table-rtl-header";
    expect(app.layout(`id:${rtl}-cell-0`)!.x).toBeGreaterThan(app.layout(`id:${rtl}-cell-1`)!.x);
    expect(app.count("role:button")).toBe(0);
  });

  test("keeps headers for empty data, wraps bounded values and reports omitted rows", async () => {
    const app = await openUnit("guest-tool-table");
    await app.waitFor(`text:${moreRows}`);
    expect(app.count("id:guest-tool-table-empty-rows-header-cell-0")).toBe(1);
    expect(app.count("id:guest-tool-table-empty-rows-row-0")).toBe(0);
    expect(app.count("id:guest-tool-table-empty-columns-row-0-cell-0")).toBe(0);
    const wrapped = "guest-tool-table-wrapped";
    expect(app.accessibility(`id:${wrapped}-row-0-cell-0`)?.name).toBe(`${longGuestToolValue.slice(0, 199)}…`);
    const header = app.layout(`id:${wrapped}-header`)!.height;
    for (const index of [0, 1]) expect(app.layout(`id:${wrapped}-row-${index}`)!.height).toBeGreaterThan(header);
    expect(app.accessibility(`id:${capped}-row-199-cell-0`)?.name).toBe("Item 200");
    expect(app.count(`id:${capped}-row-200`)).toBe(0);
    expect(app.count(`id:${capped}-more`)).toBe(1);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit("guest-tool-table");
      const firstCell = `id:${narrow}-header-cell-0`;
      const thumb = `id:${narrow}-thumb`;
      const initialX = app.layout(firstCell)!.x;
      const stops = [...new Set(guestToolTableStates.map(({ id }) => id))];
      const overflows = (id: string) => (app.layout(`id:${id}-table`)?.width ?? 0) > (app.layout(`id:${id}-viewport`)?.width ?? 0);
      const earlier = stops.slice(0, stops.indexOf(narrow)).filter(overflows).length;
      if (interaction.id.endsWith("-keyboard")) for (let stop = 0; stop < earlier; stop++) await app.keyboard.press("tab");
      for (const step of interaction.steps) {
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      await app.waitUntil(() => (app.viewStyle(thumb)?.effectiveOpacity ?? 0) > 0);
      if (interaction.id.endsWith("-keyboard")) {
        await app.waitUntil(() => (app.layout(firstCell)?.x ?? initialX) < initialX);
        await app.keyboard.press("left");
        await app.waitUntil(() => app.layout(firstCell)?.x === initialX);
      } else {
        expect(app.layout(firstCell)?.x).toBe(initialX);
      }
    });
  }

  test("horizontal scrolling reaches the last column", async () => {
    const app = await openUnit("guest-tool-table");
    const viewport = `id:${narrow}-viewport`;
    const lastCell = `id:${narrow}-header-cell-2`;
    const rightEdge = app.layout(viewport)!.x + app.layout(viewport)!.width;
    expect(app.layout(lastCell)!.x).toBeGreaterThan(rightEdge);
    await app.scroll(viewport, 1000);
    await app.waitUntil(() => {
      const cell = app.layout(lastCell);
      return cell !== null && cell.x < rightEdge;
    });
  });
});
