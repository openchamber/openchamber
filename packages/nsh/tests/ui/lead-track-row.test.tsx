import { expectReactBox } from "../helpers/react-box";
import { expectReactText } from "../helpers/react-text";
import { describe, expect, test } from "nsh/test";

import { leadTrackRowStates } from "../../src/ui/lead-track-row.states";
import reactDark from "../../units/lead-track-row/react.dark.layout.json";
import reactLight from "../../units/lead-track-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

describe("LeadTrackRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("lead-track-row", { colorScheme: scheme });
      for (const { id } of leadTrackRowStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("lead-track-row");
    for (const node of reactLight.nodes) if (node.text) expectReactText(app.texts(), node.text);
  });

  test("backticks are dropped from the track's text", async () => {
    const app = await openUnit("lead-track-row");
    expect(app.texts().join("\n")).toContain("port the icon set");
  });

  test("a waiting track says what for and how long", async () => {
    const app = await openUnit("lead-track-row");
    const texts = app.texts().join("\n");
    expect(texts).toContain("Waiting: CI · 7 of ~20 min");
  });

  test("a row with a child session opens it once; a plain row is not a button", async () => {
    const app = await openUnit("lead-track-row");
    await app.press("id:lead-track-row-done-open");
    expect(probeCount(app, "lead-track-row-done:open:ses_done")).toBe(1);
    expect(app.count("id:lead-track-row-plain-open")).toBe(0);
    expect(app.accessibility("id:lead-track-row-done-open")?.role).toBe("button");
  });

  test("Tab reaches the first row with a child and Space opens it once", async () => {
    const app = await openUnit("lead-track-row");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(probeCount(app, "lead-track-row-asks:open:ses_asks")).toBe(1);
  });

  test("each state reads as React's words", async () => {
    const app = await openUnit("lead-track-row");
    const texts = app.texts().join("\n");
    for (const text of ["Waiting · 3 min", "Failed", "Done"]) expect(texts).toContain(text);
  });
});
