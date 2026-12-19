import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { leadDigestRowStates } from "../../src/ui/lead-digest-row.states";
import reactDark from "../../units/lead-digest-row/react.dark.layout.json";
import reactLight from "../../units/lead-digest-row/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [...leadDigestRowStates];

describe("LeadDigestRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("lead-digest-row", { colorScheme: scheme });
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
    });
  }

  test("the row says how many questions wait and how old the digest is", async () => {
    const app = await openUnit("lead-digest-row");
    const texts = app.texts();
    expect(texts).toContain("5m ago");
    expect(app.accessibility("id:lead-digest-row-tracks-summary")?.name).toBe("Docs: rewriting the setup guide");
    expect(app.count("id:lead-digest-row-none")).toBe(0);
  });

  test("pressing the row opens the digest with its sections", async () => {
    const app = await openUnit("lead-digest-row");
    await app.press("id:lead-digest-row-full");
    await app.waitFor("id:lead-digest-row-full-popup");
    expect(app.shows("id:lead-digest-row-full-suggestions")).toBe(true);
    expect(app.shows("id:lead-digest-row-full-tracks")).toBe(true);
    expect(app.accessibility("id:lead-digest-row-full-send")?.disabled).toBe(true);
  });
});
