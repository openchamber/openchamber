import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { leadToolOutputStates } from "../../src/ui/lead-tool-output.states";
import reactDark from "../../units/lead-tool-output/react.dark.layout.json";
import reactLight from "../../units/lead-tool-output/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("LeadToolOutput", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height, ${scheme}`, async () => {
      const app = await openUnit("lead-tool-output", { colorScheme: scheme });
      for (const { id } of leadToolOutputStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height }, { id, height: expected.bounds.height });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("lead-tool-output");
    const texts = app.texts().join("\n");
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a saved brief shows the brief text and its size", async () => {
    const app = await openUnit("lead-tool-output");
    const texts = app.texts().join("\n");
    expect(texts).toContain("Port the sidebar first.");
    expect(texts).toContain("412 of 3000 characters");
  });

  test("brief edits show what was replaced; a closed strand says so", async () => {
    const app = await openUnit("lead-tool-output");
    const texts = app.texts().join("\n");
    expect(texts).toContain("behind the flag");
    expect(texts).toContain("for everyone");
  });

  test("a digest marks the recommended option", async () => {
    const app = await openUnit("lead-tool-output");
    expect(app.texts().join("\n")).toContain("Opus (Recommended) · Sonnet");
  });

  test("the raw toggle is shown in the actions", async () => {
    const app = await openUnit("lead-tool-output");
    expect(app.count("id:lead-tool-output-digest-read-raw")).toBe(1);
  });
});
