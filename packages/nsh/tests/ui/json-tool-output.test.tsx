import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { jsonToolOutputStates } from "../../src/ui/json-tool-output.states";
import reactDark from "../../units/json-tool-output/react.dark.layout.json";
import reactLight from "../../units/json-tool-output/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("JsonToolOutput", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height, ${scheme}`, async () => {
      const app = await openUnit("json-tool-output", { colorScheme: scheme });
      for (const { id } of jsonToolOutputStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height }, { id, height: expected.bounds.height });
      }
    });
  }

  test("text blocks show as plain text in the summary", async () => {
    const app = await openUnit("json-tool-output");
    expect(app.texts().join("\n")).toContain("Found 3 matching sessions.");
  });

  test("the view buttons switch every output between summary, tree and raw JSON", async () => {
    const app = await openUnit("json-tool-output");
    const id = "json-tool-output-object";
    expect(app.accessibility(`id:${id}-formatted`)?.label).toBe("Show formatted JSON");
    await app.press(`id:${id}-raw`);
    expect(app.count(`id:${id}-code`)).toBe(1);
    expect(app.count("id:json-tool-output-text-blocks-code")).toBe(1);
    await app.press(`id:${id}-formatted`);
    expect(app.count(`id:${id}-tree`)).toBe(1);
    expect(app.count(`id:${id}-code`)).toBe(0);
  });

  test("a tree longer than 400 px stays inside that height", async () => {
    const app = await openUnit("json-tool-output", { width: 1280, height: 6000 }, { long: "true" });
    const id = "json-tool-output-long";
    await app.press(`id:${id}-formatted`);
    expect(app.layout(`id:${id}-tree`)?.height).toBe(400);
    expect(app.count(`id:${id}-tree-row-1`)).toBe(1);
    expect(app.count(`id:${id}-tree-row-60`)).toBe(0);
    await app.scroll(`id:${id}-tree-row-1`, 5000);
    const frame = app.layout(`id:${id}-tree`);
    const last = app.layout(`id:${id}-tree-row-60`);
    expect(last && frame && last.y + last.height <= frame.y + frame.height).toBe(true);
  });
});
