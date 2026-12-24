import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { crossfadeZoneHeadersStates } from "../../src/ui/crossfade-zone-headers.states";
import reactDark from "../../units/crossfade-zone-headers/react.dark.layout.json";
import reactLight from "../../units/crossfade-zone-headers/react.light.layout.json";
import { PROBE_KEY } from "../../harness/probe";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "crossfade-zone-headers";
const virtual = `${unit}-virtual`;
const pinnedButton = `${virtual}-header-0-button`;
const disabledButton = `${virtual}-header-1-button`;

function yFrom(app: App, id: string, origin: string) {
  const box = app.layout(`id:${id}`);
  const base = app.layout(`id:${origin}`);
  return box && base ? box.y - base.y : undefined;
}

/** The test host lays a sticky header out at its own row. The window draws the one the list holds no higher than the list's top. */
function headerY(app: App, id: string, index: number) {
  const key = `${id}-header-${index}`;
  const own = yFrom(app, key, id);
  const pinned = (app.storage()[PROBE_KEY] ?? "").split("\n").filter((call) => call.startsWith(`${id}-pinned:`)).at(-1);
  return own !== undefined && pinned === `${id}-pinned:${key}` ? Math.max(own, 0) : own;
}

describe("CrossfadeZoneHeaders", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's placement, height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id, zones, interactive } of crossfadeZoneHeadersStates) {
        const viewport = react.nodes.find((node) => node.testID === id)?.bounds;
        if (!viewport) throw new Error(`Missing React viewport for ${id}`);
        const ids = [
          `${id}-frame`,
          id,
          ...zones.flatMap((zone, index) => [
            `${id}-header-${index}`,
            `${id}-header-${index}-${interactive ? "button" : "label"}`,
            ...zone.rows.map((_, rowIndex) => `${id}-row-${index}-${rowIndex}`),
          ]),
        ];
        for (const nodeID of ids) {
          const matches = react.nodes.filter((node: { testID: string | null }) => node.testID === nodeID);
          expect({ nodeID, count: matches.length }).toEqual({ nodeID, count: 1 });
          const [expected] = matches;
          if (!expected) throw new Error(`Missing React layout for ${nodeID}`);
          if (nodeID !== id && nodeID !== `${id}-frame`
            && (expected.bounds.y + expected.bounds.height <= viewport.y || expected.bounds.y >= viewport.y + viewport.height)) continue;
          const selector = `id:${nodeID}`;
          expectReactBox({ id: expected?.testID, nodeID, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
            id: expected?.testID, nodeID, height: expected.bounds.height, fill: expected.background,
          });
          const header = zones.findIndex((_, index) => nodeID.startsWith(`${id}-header-${index}`));
          const held = header < 0 ? 0 : (headerY(app, id, header) ?? Infinity) - (yFrom(app, `${id}-header-${header}`, id) ?? 0);
          const y = (yFrom(app, nodeID, "fixture") ?? Infinity) + held;
          expect({ nodeID, aligned: Math.abs(y - expected.bounds.y) <= 1 }).toEqual({ nodeID, aligned: true });
        }
      }

      const texts = app.texts();
      const expectedTexts = react.nodes.filter((node: { text: string | null }) => node.text);
      expect(expectedTexts.length).toBeGreaterThan(0);
      for (const node of expectedTexts) {
        const frame = crossfadeZoneHeadersStates.find(({ id }) =>
          node.testID?.startsWith(`${id}-header-`) || node.testID?.startsWith(`${id}-row-`));
        const scroller = react.nodes.find((view: { testID: string | null }) => view.testID === frame?.id);
        const bounds = node.textBounds;
        if (bounds && scroller && bounds.y >= scroller.bounds.y && bounds.y + bounds.height <= scroller.bounds.y + scroller.bounds.height) {
          expect(texts).toContain(node.text);
        }
      }
    });
  }

  test("uses virtual row starts for zone handoffs and skips the fade with reduced motion", async () => {
    const app = await openUnit(unit, { reducedMotion: true });
    await app.scroll(`id:${virtual}`, 99);
    await app.waitUntil(() => yFrom(app, `${virtual}-row-0-0`, virtual) === -71);
    expect(headerY(app, virtual, 0)).toBe(0);
    expect(headerY(app, virtual, 1)).toBe(1);
    await app.press(`id:${pinnedButton}`);
    expect(probeCount(app, `${virtual}-header-0-activate:Pinned`)).toBe(1);

    await app.scroll(`id:${virtual}`, 1);
    await app.waitUntil(() => headerY(app, virtual, 1) === 0);
    expect(headerY(app, virtual, 0)).toBe(-100);
    expect(yFrom(app, `${virtual}-row-1-0`, virtual)).toBe(28);
    expect(probeCount(app, `${virtual}-header-0-fade`)).toBe(0);

    await app.scroll(`id:${virtual}`, -100);
    await app.waitUntil(() => headerY(app, virtual, 1) === 100);
    expect(headerY(app, virtual, 0)).toBe(0);
    expect(yFrom(app, `${virtual}-row-0-0`, virtual)).toBe(28);
  });

  test("a pointer press activates the pinned button exactly once", async () => {
    const app = await openUnit(unit);
    await app.press(`id:${pinnedButton}`);
    expect(probeCount(app, `${virtual}-header-0-activate:Pinned`)).toBe(1);
    expect(probeCount(app, `${virtual}-header-1-activate:Projects`)).toBe(0);
  });

  test("keeps the first header's focus and the list's scroll offset through a handoff", async () => {
    const app = await openUnit(unit);
    const button = `id:${pinnedButton}`;
    const disabled = `id:${disabledButton}`;
    expect(app.accessibility(button)).toMatchObject({ role: "button", name: "Pinned", disabled: false });
    expect(app.enabled(button)).toBe(true);

    const atRest = app.viewStyle(button)?.backgroundColor;
    await app.keyboard.press("tab");
    expect(probeCount(app, `${virtual}-header-0-focus`)).toBe(1);
    expect(app.viewStyle(button)?.backgroundColor).not.toBe(atRest);
    await app.keyboard.press("enter");
    expect(probeCount(app, `${virtual}-header-0-activate:Pinned`)).toBe(1);
    await app.keyboard.press("space");
    expect(probeCount(app, `${virtual}-header-0-activate:Pinned`)).toBe(2);

    await app.keyboard.press("arrowdown");
    await app.waitUntil(() => headerY(app, virtual, 0) === -100);
    expect(headerY(app, virtual, 1)).toBe(0);
    expect(yFrom(app, `${virtual}-row-0-0`, virtual)).toBe(-72);
    expect(probeCount(app, `${virtual}-header-0-fade`)).toBeGreaterThan(0);
    expect(probeCount(app, `${virtual}-header-0-focus`)).toBe(1);
    expect(probeCount(app, `${virtual}-header-0-blur`)).toBe(0);
    await app.keyboard.press("enter");
    expect(probeCount(app, `${virtual}-header-0-activate:Pinned`)).toBe(3);
    expect(app.shows(`id:${virtual}-row-1-0 >> text:Pinned`)).toBe(true);
    expect(yFrom(app, `${virtual}-row-0-0`, virtual)).toBe(-72);
    await app.waitUntil(() => app.layout(`id:${virtual}-fade`) === null);

    expect(app.accessibility(disabled)).toMatchObject({ role: "button", name: "Projects", disabled: true });
    expect(app.enabled(disabled)).toBe(false);
    await expect(app.press(disabled)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await app.keyboard.press("tab");
    expect(probeCount(app, `${virtual}-header-1-focus`)).toBe(0);
    expect(probeCount(app, `${virtual}-header-1-activate:Projects`)).toBe(0);
  });
});
