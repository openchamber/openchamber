import { describe, expect, test } from "nsh/test";

import { toolPartStates } from "../../src/ui/tool-part.states";
import reactDark from "../../units/tool-part/react.dark.layout.json";
import reactLight from "../../units/tool-part/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";

describe("ToolPart", () => {
  for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`tool rows match the size and fill of the React fixture, ${colorScheme}`, async () => {
      const app = await openUnit("tool-part", { colorScheme, width: 600, height: 2400 });
      const ids = toolPartStates.map((state) => state.id);
      for (const id of ids) expect(reference.nodes.some((node: { testID: string }) => node.testID === id)).toBe(true);
      expectHeightsAndFills(app, reference, ids);
    });
  }

  test("expands the pressed tool and reports its part ID once", async () => {
    const app = await openUnit("tool-part", { width: 600, height: 2400 });
    const row = "id:tool-part-collapsed-row-header";
    expect(app.accessibility(row)?.role).toBe("button");
    const before = app.layout("id:tool-part-collapsed")?.height ?? 0;
    await app.press(row);
    await app.waitUntil(() => probeCount(app, "tool-part-collapsed:toggle:part-collapsed") === 1);
    expect(app.layout("id:tool-part-collapsed")?.height).toBeGreaterThan(before);
  });

  test("passes shell output, subagent output, and the script summary to the selected rows", async () => {
    const app = await openUnit("tool-part", { width: 600, height: 2400 });
    const text = app.texts().join("\n");
    expect(text).toContain("fixture output");
    expect(text).toContain("Summary from child");
    expect(text).toContain("sample.list");
    expect(text).toContain("Missing fixture file");
  });
});
