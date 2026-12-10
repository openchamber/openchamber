import { describe, expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import nshDark from "../../units/overlay-scrollbar/nsh.dark.layout.json";
import nshLight from "../../units/overlay-scrollbar/nsh.light.layout.json";
import reactDark from "../../units/overlay-scrollbar/react.dark.layout.json";
import reactLight from "../../units/overlay-scrollbar/react.light.layout.json";

const react = { light: reactLight, dark: reactDark };
const nsh = { light: nshLight, dark: nshDark };
const HIT_BORDER = 3;

type DumpNode = { id: number; parent: number | null; testID?: string | null; bounds: { x: number; y: number; width: number; height: number } };

function thumbOf(nodes: DumpNode[], barID: string): DumpNode | undefined {
  const bar = nodes.find((node) => node.testID === barID);
  let current = bar;
  for (let depth = 0; current && depth < 4; depth += 1) {
    const child = nodes.find((node) => node.parent === current?.id);
    if (!child) return current;
    current = child;
  }
  return current;
}

async function opacity(app: Awaited<ReturnType<typeof openUnit>>, id: string) {
  return app.viewStyle(`id:${id}`)?.opacity;
}

describe("OverlayScrollbar", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`the laid-out thumbs have React's length and place, the fill inside its 3-point hit borders (${scheme})`, () => {
      const fixture = nsh[scheme].nodes.find((node) => node.testID === "fixture");
      if (!fixture) throw new Error(`Missing fixture in ${scheme} layout`);
      for (const expected of react[scheme].nodes.filter((node) => node.testID.endsWith("-thumb"))) {
        const id = expected.testID.replace(/-thumb$/, "");
        const thumb = thumbOf(nsh[scheme].nodes, `${id}-bar`);
        if (expected.bounds.width === 0) continue;
        const horizontal = expected.bounds.height < expected.bounds.width;
        const box = thumb ? { ...thumb.bounds, x: thumb.bounds.x - fixture.bounds.x, y: thumb.bounds.y - fixture.bounds.y } : null;
        const along = horizontal ? (["x", "width"] as const) : (["y", "height"] as const);
        for (const key of along) {
          expect({ id, key, close: Math.abs((box?.[key] ?? -99) - expected.bounds[key]) <= 1 }).toEqual({ id, key, close: true });
        }
        const across = horizontal ? (["y", "height"] as const) : (["x", "width"] as const);
        expect({ id, start: box?.[across[0]] }).toEqual({ id, start: expected.bounds[across[0]] + HIT_BORDER });
        expect({ id, size: box?.[across[1]] }).toEqual({ id, size: expected.bounds[across[1]] - 2 * HIT_BORDER });
      }
    });
  }

  test("starts hidden and hides again after scrolling by default", async () => {
    const app = await openUnit("overlay-scrollbar-live", { clock: {} });
    expect(await opacity(app, "live-bar")).toBe(0);
    await app.scroll("id:live", 120);
    expect(await opacity(app, "live-bar")).toBe(1);
    await app.wait(600);
    expect(await opacity(app, "live-bar")).toBe(0);
  });

  test("the pointer over the scroller shows it, leaving hides it after the delay", async () => {
    const app = await openUnit("overlay-scrollbar-live", { clock: {} });
    await app.hover("id:live");
    expect(await opacity(app, "live-bar")).toBe(1);
    await app.wait(1000);
    expect(await opacity(app, "live-bar")).toBe(1);
    await app.hover("id:outside");
    await app.wait(600);
    expect(await opacity(app, "live-bar")).toBe(0);
  });

  test("the always-visible preference shows it at once and keeps it", async () => {
    const app = await openUnit("overlay-scrollbar-live", { clock: {} });
    await app.press("id:toggle-always");
    expect(await opacity(app, "live-bar")).toBe(1);
    await app.wait(2000);
    expect(await opacity(app, "live-bar")).toBe(1);
  });

  test("a user-intent-only bar stays hidden for a programmatic scroll and shows for the user's", async () => {
    const app = await openUnit("overlay-scrollbar-live", { clock: {} });
    expect(await opacity(app, "intent-bar")).toBe(0);
    await app.scroll("id:intent", 120);
    expect(await opacity(app, "intent-bar")).toBe(1);
  });

  test("a drag on the bar reports a thumb drag to the owner and keeps the bar shown", async () => {
    const app = await openUnit("overlay-scrollbar-live", { clock: {} });
    await app.hover("id:live");
    await app.drag("id:live-bar", { x: 0, y: 40 }, { hold: 50 });
    expect(probeCount(app, "thumb-drag")).toBe(1);
    expect(await opacity(app, "live-bar")).toBe(1);
  });
});
