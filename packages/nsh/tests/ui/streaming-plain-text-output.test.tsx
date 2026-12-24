import { expectReactBox, matchesReactHeight } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { streamingPlainTextOutputStates } from "../../src/ui/streaming-plain-text-output.states";
import reactDark from "../../units/streaming-plain-text-output/react.dark.layout.json";
import reactLight from "../../units/streaming-plain-text-output/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("StreamingPlainTextOutput", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's height, fill and text in every state, ${scheme}`, async () => {
      const app = await openUnit("streaming-plain-text-output", { colorScheme: scheme });
      for (const { id, props } of streamingPlainTextOutputStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`React fixture is missing ${id}`);
        const selector = `id:${id}`;
        expectReactBox({
          id,
          height: app.layout(selector)?.height,
          fill: app.viewStyle(selector)?.backgroundColor ?? null,
        }, {
          id,
          height: expected.bounds.height,
          fill: expected.background,
        });
        expect(expected.text ?? "").toBe(props.output);
      }
      expect(app.texts().filter(Boolean)).toEqual(
        streamingPlainTextOutputStates.map(({ props }) => props.output).filter(Boolean),
      );
    });
  }

  test("displays append, repeat, rewrite, shorten and clear updates on the mounted output", async () => {
    const app = await openUnit("streaming-plain-text-output", {}, { live: "true" });
    const selector = "id:streaming-plain-text-output-live";
    expect(matchesReactHeight(app.layout(selector)?.height, 0)).toBe(true);

    for (const output of [
      "first\n",
      "first\nsecond\n",
      "first\nsecond\n",
      "progress 10%",
      "progress 20%",
      "long output",
      "short",
      "",
      "restarted",
    ]) {
      await app.host.send("streaming-plain-text-output:update", output);
      expect(app.texts().filter(Boolean)).toEqual(output ? [output] : []);
      if (!output) expect(matchesReactHeight(app.layout(selector)?.height, 0)).toBe(true);
    }
  });
});
