import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { contextRailDetailStates, contextRailRingStates } from "../../src/ui/context-rail-usage.states";
import reactDark from "../../units/context-rail-usage/react.dark.layout.json";
import reactLight from "../../units/context-rail-usage/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

const states = [...contextRailRingStates, ...contextRailDetailStates];
const unit = "context-rail-usage";
const details = `${unit}-details`;
const LINE = 17;

describe("ContextRailUsage", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitUntil(() => app.texts().some((text) => text.startsWith("تم ضغط السياق.")));
      for (const { id } of states) {
        const frame = `${id}-frame`;
        const around = react.nodes.find((node: { testID: string | null }) => node.testID === frame);
        if (!around) throw new Error(`Missing React layout for ${frame}`);
        expect(around.bounds.height > 0).toBe(id !== `${details}-missing`);
        expect(app.count(`id:${frame}`)).toBe(around.bounds.height > 0 ? 1 : 0);
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (id === `${details}-missing`) {
          expect(expected).toBeUndefined();
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
        if (id.startsWith(details)) {
          const used = expectReactHeightAroundLines(app, react.nodes, `${id}-used`, { lines: [LINE] });
          expectReactHeightAroundLines(app, react.nodes, id, { inside: [used] });
        } else {
          expectReactBox({ id, height: app.layout(`id:${id}`)?.height }, { id, height: expected.bounds.height });
        }
      }
    });
  }

  test("shows the same translated text as React", async () => {
    const app = await openUnit(unit);
    await app.waitUntil(() => app.texts().some((text) => text.startsWith("تم ضغط السياق.")));
    const texts = app.texts();
    const rows = reactLight.nodes.filter((node: { testID: string | null; text?: string }) =>
      node.testID?.startsWith(details) && node.testID.endsWith("-used") && node.text);
    expect(rows.length).toBe(contextRailDetailStates.length - 1);
    for (const node of rows) expect(texts).toContain(node.text);
  });

  test("the ring is decorative and does not create a focusable control", async () => {
    const app = await openUnit(unit, {}, { locale: "en" });
    for (const { id } of contextRailRingStates) {
      expect(app.count(`id:${id}`)).toBe(1);
      expect(app.accessibility(`id:${id}`)).toBeNull();
    }
  });

  test("shows the total and the separate session and recursive subagent costs", async () => {
    const app = await openUnit(unit, {}, { locale: "en" });
    const text = (row: string) => app.accessibility(`id:${details}-breakdown-${row}`)?.name;
    expect(text("cost")).toBe("Cost: $4.842");
    expect(text("session")).toBe("Session: $4.1593");
    expect(text("subagents")).toBe("Subagents: $0.6827");
    expect(app.accessibility(`id:${details}-own-only-cost`)?.name).toBe("Cost: $4.1593");
    expect(app.accessibility(`id:${details}-own-only-subagents`)?.name).toBe("Subagents: $0");
  });

  test("the rail uses currency precision without the header breakdown", async () => {
    const app = await openUnit(unit, {}, { locale: "en" });
    expect(app.accessibility(`id:${details}-rail-cost`)?.name).toBe("Cost: $4.16");
    expect(app.accessibility(`id:${details}-millions-cost`)?.name).toBe("Cost: $0.0012");
    expect(app.count(`id:${details}-rail-session`)).toBe(0);
    expect(app.count(`id:${details}-rail-subagents`)).toBe(0);
  });

  test("keeps context while cost is zero or unavailable, and omits missing readings", async () => {
    const app = await openUnit(unit, {}, { locale: "en" });
    for (const state of ["zero", "unavailable"]) {
      expect(app.accessibility(`id:${details}-${state}-used`)?.name).toBe("Used tokens: 28.6K");
      expect(app.accessibility(`id:${details}-${state}-limit`)?.name).toBe("Context limit: 200.0K");
      for (const row of ["cost", "session", "subagents"]) expect(app.count(`id:${details}-${state}-${row}`)).toBe(0);
    }
    expect(app.count(`id:${details}-missing`)).toBe(0);

    const noSession = await openUnit(unit, {}, { locale: "en", noSession: "true" });
    expect(noSession.count("id:context-rail-usage-ring-default-frame")).toBe(1);
    expect(noSession.count(`id:${details}-rail`)).toBe(0);
  });

  test("keeps the limit and cost after compaction and formats token counts at each scale", async () => {
    const app = await openUnit(unit, {}, { locale: "en" });
    const text = (row: string) => app.accessibility(`id:${details}-${row}`)?.name;
    expect(text("narrow-used")).toBe("Context compacted. Usage updates after the next response.");
    expect(text("narrow-limit")).toBe("Context limit: 200.0K");
    expect(text("narrow-cost")).toBe("Cost: $4.16");
    expect(text("millions-used")).toBe("Used tokens: 1.2M");
    expect(text("millions-limit")).toBe("Context limit: 2.0M");
    expect(text("small-used")).toBe("Used tokens: 120");
  });
});
