import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { sessionTreeGuideStates } from "../../src/ui/session-tree-guides.states";
import reactDark from "../../units/session-tree-guides/react.dark.layout.json";
import reactLight from "../../units/session-tree-guides/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const reference = { light: reactLight, dark: reactDark };
const rtlTitles = new Set(
  sessionTreeGuideStates.filter((state) => state.direction === "rtl").map((state) => `${state.id}-title`),
);

function matchesReferenceFill(actual: string | null, expected: string | null): boolean {
  if (actual === expected) return true;
  if (!actual || !expected || actual.length !== 9 || expected.length !== 9) return false;
  const alpha = Number.parseInt(expected.slice(7, 9), 16);
  if (alpha === 0 || alpha === 255 || actual.slice(7, 9) !== expected.slice(7, 9)) return false;
  for (const offset of [1, 3, 5]) {
    const channel = Number.parseInt(actual.slice(offset, offset + 2), 16);
    const shown = Number.parseInt(expected.slice(offset, offset + 2), 16);
    if (Math.round((Math.round((channel * alpha) / 255) * 255) / alpha) !== shown) return false;
  }
  return true;
}

describe("SessionTreeGuides", () => {
  test("row and disclosure presses stay on the same mounted fixture and the guides take no press", async () => {
    const app = await openUnit("session-tree-guides");
    expect(app.count("id:guides-none-disclosure")).toBe(0);
    expect(app.accessibility("id:guides-deep-guide-1-line")).toBeNull();

    await app.press("id:guides-line-row");
    expect(probeCount(app, "row:guides-line")).toBe(1);
    expect(probeCount(app, "disclosure:guides-line")).toBe(0);

    await app.press("id:guides-line-disclosure");
    expect(probeCount(app, "disclosure:guides-line")).toBe(1);
    expect(probeCount(app, "row:guides-line")).toBe(1);

    await app.press("id:guides-deep-row", { position: { x: 13.5, y: 16 } });
    expect(probeCount(app, "row:guides-deep")).toBe(1);
    await app.press("id:guides-deep-row", { position: { x: 25.5, y: 16 } });
    expect(probeCount(app, "row:guides-deep")).toBe(2);

    await app.press("id:guides-line-row");
    expect(probeCount(app, "row:guides-line")).toBe(2);
    expect(probeCount(app, "disclosure:guides-line")).toBe(1);
  });

  test("a disclosure is a button named for its row", async () => {
    const app = await openUnit("session-tree-guides");
    expect(app.accessibility("id:guides-line-disclosure")?.role).toBe("button");
    expect(app.accessibility("id:guides-line-disclosure")?.name).toBe("Toggle Running sibling");
  });

  test("a focused disclosure activates on Enter without its row", async () => {
    const app = await openUnit("session-tree-guides");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(probeCount(app, "disclosure:guides-line")).toBe(1);
    expect(probeCount(app, "row:guides-line")).toBe(0);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`matches the React boxes, fills, opacity and text (${scheme})`, async () => {
      const app = await openUnit("session-tree-guides", { colorScheme: scheme });
      const expected = reference[scheme];
      expect(app.texts()).toEqual(expected.nodes.flatMap((node) => (node.text === null ? [] : [node.text])));

      for (const node of expected.nodes) {
        const layout = app.layout(`id:${node.testID}`);
        expect(layout).not.toBe(null);
        if (!layout) continue;
        if (node.text !== null) {
          expectReactBox({ id: node.testID, y: layout.y, height: layout.height }, {
            id: node.testID,
            y: node.bounds.y,
            height: node.bounds.height,
          });
          if (rtlTitles.has(node.testID)) {
            expect(layout.x + layout.width).toBe(node.bounds.x + node.bounds.width);
          } else {
            expect(layout.x).toBe(node.bounds.x);
          }
        } else {
          expect({ id: node.testID, x: layout.x, y: layout.y, width: layout.width, height: layout.height }).toEqual({
            id: node.testID,
            ...node.bounds,
          });
        }

        const style = app.viewStyle(`id:${node.testID}`);
        expect({
          id: node.testID,
          matches: matchesReferenceFill(style?.backgroundColor ?? null, node.background),
        }).toEqual({ id: node.testID, matches: true });
        expect({ id: node.testID, opacity: style?.effectiveOpacity }).toEqual({
          id: node.testID,
          opacity: node.effectiveOpacity,
        });
        if (node.text !== null) {
          expect(app.spanStyle(`id:${node.testID} >> text:${node.text}`)?.color).toBe(node.color);
        }
      }
    });

    test(`hover takes the React hover fill (${scheme})`, async () => {
      const app = await openUnit("session-tree-guides", { colorScheme: scheme });
      for (const id of ["guides-none-row", "guides-line-row", "guides-nested-rtl-row"]) {
        await app.hover(`id:${id}`);
        const node = reference[scheme].nodes.find((entry) => entry.testID === id);
        expect({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }).toEqual({
          id,
          fill: node?.states.hover.background ?? null,
        });
      }
    });
  }
});
