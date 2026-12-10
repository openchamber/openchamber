import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { toolScrollableMaxHeight } from "../../src/ui/tool-scrollable-section";
import { toolScrollableStates } from "../../src/ui/tool-scrollable-section.states";
import reactDark from "../../units/tool-scrollable-section/react.dark.layout.json";
import reactLight from "../../units/tool-scrollable-section/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const unit = "tool-scrollable-section";
const reference = { light: reactLight, dark: reactDark };

// HOLD: nsh/test has no wheel step, so the scripted wheel-up cell cannot reach
// React's state; it stays out of every comparison until a native wheel drives it.
const WHEEL_HOLD = "tss-follow-wheel-up";
const held = (testID: string) => testID === WHEEL_HOLD || testID.startsWith(`${WHEEL_HOLD}-`);

const offset = (app: App, id: string) => app.layout(`id:${id}`)!.y - app.layout(`id:${id}-row-0`)!.y;

function lastShadow(app: App, id: string): string {
  const prefix = `shadow:${id}:`;
  const calls = (app.storage()[PROBE_KEY] ?? "").split("\n").filter((call) => call.startsWith(prefix));
  return calls.length ? calls[calls.length - 1].slice(prefix.length) : "none";
}

async function openScripted(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(unit, { colorScheme });
  await app.waitUntil(() => probeCount(app, "tss:done") === 1, { timeout: 10_000 });
  return app;
}

async function openLive() {
  const app = await openUnit(unit, {}, { live: "true" });
  expect(offset(app, "tss-live")).toBe(0);
  return app;
}

describe("ToolScrollableSection", () => {
  test("max heights resolve as React's classes do in a 1280×800 window", () => {
    expect(toolScrollableMaxHeight("max-h-60", 800)).toBe(240);
    expect(toolScrollableMaxHeight("max-h-[40vh]", 800)).toBe(320);
    expect(toolScrollableMaxHeight("max-h-[46vh]", 800)).toBe(368);
    expect(toolScrollableMaxHeight("max-h-[50vh]", 800)).toBe(400);
    expect(toolScrollableMaxHeight("max-h-[60vh]", 800)).toBe(480);
    expect(() => toolScrollableMaxHeight("h-60", 800)).toThrow();
  });

  test("every scripted state ends at React's height, offset and shadow", async () => {
    const app = await openScripted();
    for (const state of toolScrollableStates) {
      if (held(state.id)) continue;
      expect({ id: state.id, height: app.layout(`id:${state.id}`)?.height }).toEqual({ id: state.id, height: state.final.height });
      expect({ id: state.id, offset: offset(app, state.id) }).toEqual({ id: state.id, offset: state.final.scrollTop });
      expect({ id: state.id, shadow: lastShadow(app, state.id) }).toEqual({ id: state.id, shadow: state.final.shadow });
      const first = app.layout(`id:${state.id}-row-${state.final.firstVisibleRow}`)!;
      expect(first.y).toBe(app.layout(`id:${state.id}`)!.y);
    }
    expect(probeCount(app, `hold:${WHEEL_HOLD}:step-2:native-wheel`)).toBe(1);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`frames, scrollers and rows sit where React puts them (${scheme})`, async () => {
      const app = await openScripted(scheme);
      const nodes = reference[scheme].nodes.filter((node) => !held(node.testID));
      expectReferenceBoxes(app, { nodes }, []);
      const fixture = app.layout("id:fixture")!;
      for (const node of nodes) {
        const layout = app.layout(`id:${node.testID}`);
        const y = layout ? layout.y - fixture.y : null;
        expect({ id: node.testID, near: y !== null && Math.abs(y - node.bounds.y) <= 1 }).toEqual({ id: node.testID, near: true });
      }
    });
  }

  test("streamed output that grows keeps the end in view", async () => {
    const app = await openLive();
    await app.press("id:live-rows-20");
    expect(offset(app, "tss-live")).toBe(160);
    await app.press("id:live-rows-30");
    expect(offset(app, "tss-live")).toBe(360);
    await app.press("id:live-rows-40");
    expect(offset(app, "tss-live")).toBe(560);
    expect(lastShadow(app, "tss-live")).toBe("top");
  });

  test("scrolling back releases follow and scrolling to the end resumes it", async () => {
    const app = await openLive();
    await app.press("id:live-rows-20");
    await app.scroll("id:tss-live", -100);
    expect(offset(app, "tss-live")).toBe(60);
    await app.press("id:live-rows-30");
    expect(offset(app, "tss-live")).toBe(60);
    expect(lastShadow(app, "tss-live")).toBe("both");
    await app.scroll("id:tss-live", 1000);
    expect(offset(app, "tss-live")).toBe(360);
    await app.press("id:live-rows-40");
    expect(offset(app, "tss-live")).toBe(560);
  });

  test("two points from the end still follow; three points release", async () => {
    const near = await openLive();
    await near.press("id:live-rows-30");
    await near.scroll("id:tss-live", -2);
    expect(offset(near, "tss-live")).toBe(358);
    await near.press("id:live-rows-40");
    expect(offset(near, "tss-live")).toBe(560);

    const far = await openLive();
    await far.press("id:live-rows-30");
    await far.scroll("id:tss-live", -3);
    expect(offset(far, "tss-live")).toBe(357);
    await far.press("id:live-rows-40");
    expect(offset(far, "tss-live")).toBe(357);
  });

  test("rewritten output that shrinks clamps at the end and keeps following", async () => {
    const app = await openLive();
    await app.press("id:live-rows-40");
    expect(offset(app, "tss-live")).toBe(560);
    await app.press("id:live-rows-16");
    expect(offset(app, "tss-live")).toBe(80);
    await app.press("id:live-rows-25");
    expect(offset(app, "tss-live")).toBe(260);
  });

  test("a finished call stops following without moving, and a new stream starts at the end", async () => {
    const app = await openLive();
    await app.press("id:live-rows-30");
    await app.scroll("id:tss-live", -240);
    expect(offset(app, "tss-live")).toBe(120);
    await app.press("id:live-complete");
    expect(offset(app, "tss-live")).toBe(120);
    await app.press("id:live-rows-40");
    expect(offset(app, "tss-live")).toBe(120);
    await app.press("id:live-stream");
    expect(offset(app, "tss-live")).toBe(560);
  });

  test("output that grows and finishes in one update stays where follow left it", async () => {
    const app = await openLive();
    await app.press("id:live-rows-30");
    expect(offset(app, "tss-live")).toBe(360);
    await app.press("id:live-complete-40");
    expect(offset(app, "tss-live")).toBe(360);
    expect(lastShadow(app, "tss-live")).toBe("both");
    await app.press("id:live-stream");
    expect(offset(app, "tss-live")).toBe(560);
  });

  test.todo("HOLD: a wheel up stops following before any scroll arrives (nsh/test has no wheel step; prove in a real window)");
});
