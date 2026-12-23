import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { workStatusSubagentsSectionStates } from "../../src/ui/work-status-subagents-section.states";
import reactDark from "../../units/work-status-subagents-section/react.dark.layout.json";
import reactLight from "../../units/work-status-subagents-section/react.light.layout.json";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "work-status-subagents-section";
const states = [...workStatusSubagentsSectionStates];

describe("WorkStatusSubagentsSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      expect(react.nodes.length).toBeGreaterThan(0);
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expectHeightsAndFills(app, react);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the summary counts running subagents among all of them, or all of them when none runs", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    expect(texts).toContain("1/3");
    expect(texts).toContain("2");
  });

  test("without subagents the section is absent and reports itself absent", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:subagents-empty")).toBe(0);
    expect(probeCount(app, "subagents-empty:presence:subagents:false")).toBeGreaterThan(0);
    expect(probeCount(app, "subagents-empty:presence:subagents:true")).toBe(0);
    expect(probeCount(app, "subagents-mixed:presence:subagents:true")).toBeGreaterThan(0);
  });

  test("orders the running subagent first, then the finished ones newest first", async () => {
    const app = await openUnit(UNIT);
    const top = (id: string) => app.layout(`id:subagents-mixed-row-ses_subagents-mixed_${id}`)?.y ?? Number.NaN;
    expect(top("busy")).toBeLessThan(top("failed"));
    expect(top("failed")).toBeLessThan(top("done"));
  });

  test("a finished subagent shows the time it took and the tokens it used", async () => {
    const app = await openUnit(UNIT, {}, { worked: "yes" });
    const texts = app.texts();
    expect(texts.some((text) => text.includes("21s"))).toBe(true);
    expect(texts.some((text) => text.includes("1.5K"))).toBe(true);
  });

  test("an untitled subagent is named Subagent", async () => {
    const app = await openUnit(UNIT);
    expect(app.texts()).toContain("Subagent");
  });

  test("the panel button is a named button that opens the panel for the directory, once", async () => {
    const app = await openUnit(UNIT);
    const button = "id:subagents-mixed-open-panel";
    expect(app.accessibility(button)?.role).toBe("button");
    expect(app.accessibility(button)?.name).toBe("Open in the Subagents panel");
    await app.press(button);
    expect(probeCount(app, "subagents-mixed:panel:/workspace/openchamber")).toBe(1);
  });
});
