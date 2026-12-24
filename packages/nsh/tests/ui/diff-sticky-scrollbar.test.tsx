import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import {
  diffBodyHeight,
  diffScrollOffset,
  diffStickyScrollbarStates,
  diffViewportHeight,
} from "../../src/ui/diff-sticky-scrollbar.states";
import interactions from "../../units/diff-sticky-scrollbar/interactions.json";
import reactDark from "../../units/diff-sticky-scrollbar/react.dark.layout.json";
import reactLight from "../../units/diff-sticky-scrollbar/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "diff-sticky-scrollbar";
const unified = `id:${unit}-unified`;

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

describe("DiffStickyScrollbar", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const nodes: readonly ReferenceNode[] = react.nodes;
      for (const { id, columns } of diffStickyScrollbarStates) {
        const tracks = columns?.filter((column) => column.scrollWidth - column.clientWidth > 1) ?? [];
        const visibleIDs = [`${id}-frame`, ...tracks.map((column) => `${id}-${column.id}`)];
        if (tracks.length) visibleIDs.push(id);
        for (const visibleID of visibleIDs) {
          const expected = nodes.find((node) => node.testID === visibleID);
          if (!expected) throw new Error(`React did not draw ${visibleID}`);
          expectReactBox({
            id: visibleID,
            height: app.layout(`id:${visibleID}`)?.height,
            fill: app.viewStyle(`id:${visibleID}`)?.backgroundColor ?? null,
          }, { id: visibleID, height: expected.bounds.height, fill: expected.background });
        }
        if (!tracks.length) {
          expect(nodes.some((node) => node.testID === id)).toBe(false);
          expect(app.count(`id:${id}`)).toBe(0);
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const nodes: readonly ReferenceNode[] = reactLight.nodes;
    expect(app.texts()).toEqual(nodes.flatMap((node) => node.text ? [node.text] : []));
  });

  test("positions tracks over their physical columns, including in an RTL frame", async () => {
    const app = await openUnit(unit);
    for (const { id, columns, tall } of diffStickyScrollbarStates) {
      if (tall) await app.scroll(`id:${id}-${columns?.[0]?.id}`, 100 + 10 - diffViewportHeight);
      const frame = app.layout(`id:${id}-frame`);
      if (!frame) throw new Error(`Missing ${id} frame`);
      for (const column of columns ?? []) {
        const track = app.layout(`id:${id}-${column.id}`);
        if (column.scrollWidth - column.clientWidth <= 1) {
          expect(track).toBeNull();
          continue;
        }
        if (!track) throw new Error(`Missing ${id} track for ${column.id}`);
        expect({ x: track.x - frame.x, y: track.y - frame.y, width: track.width }).toEqual({
          x: column.left,
          y: tall ? diffViewportHeight - 10 : diffBodyHeight,
          width: column.clientWidth,
        });
      }
    }
  });

  test("the track is a pointer-only mirror and moving it scrolls the source column", async () => {
    const app = await openUnit(unit);
    const names = [
      ["scroll", "Open this file at first changed line"],
      ["split", "Side-by-side view"],
      ["wrap", "Wrap lines"],
    ];
    for (const [id, label] of names) {
      expect(app.accessibility(`${unified}-${id}`)).toMatchObject({ role: "button", label });
    }
    expect(app.count("role:scrollbar")).toBe(0);
    await app.drag(`${unified}-thumb`, { x: 45 });
    await app.waitFor(`${unified}-offset`);
    expect(app.layout(`${unified}-offset`)?.width).toBe(135);
  });

  for (const scenario of interactions) {
    test(scenario.id, async () => {
      const app = await openUnit(unit);
      for (const step of scenario.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : "tab");
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      switch (scenario.id) {
        case "diff-sticky-scrollbar-column-scrolled":
        case "diff-sticky-scrollbar-track-skipped-by-tab":
          expect(probeCount(app, "diff-scroll")).toBe(1);
          expect(app.layout(`${unified}-offset`)?.width).toBe(diffScrollOffset);
          break;
        case "diff-sticky-scrollbar-columns-rebuilt":
          expect(probeCount(app, "diff-split")).toBe(1);
          expect(app.count(`${unified}-unified`)).toBe(0);
          expect(app.count(`${unified}-deletions`)).toBe(1);
          expect(app.count(`${unified}-additions`)).toBe(1);
          expect(app.count(`${unified}-offset`)).toBe(0);
          break;
        case "diff-sticky-scrollbar-tracks-removed":
          expect(probeCount(app, "diff-split")).toBe(1);
          expect(probeCount(app, "diff-wrap")).toBe(1);
          expect(app.count(unified)).toBe(0);
          expect(app.count(`${unified}-deletions`)).toBe(0);
          expect(app.count(`${unified}-additions`)).toBe(0);
          break;
        case "diff-sticky-scrollbar-track-hovered":
          expect(app.count(`${unified}-unified`)).toBe(1);
          expect(app.count(`${unified}-offset`)).toBe(0);
          break;
      }
    });
  }
});
