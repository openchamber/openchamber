import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { referenceLinkChipsOf, withReferenceLinkChips } from "../../src/ui/reference-link-chips";
import { referenceChips, referenceLinkChipsStates, referenceLinkStarts } from "../../src/ui/reference-link-chips.states";
import reactDark from "../../units/reference-link-chips/react.dark.layout.json";
import reactLight from "../../units/reference-link-chips/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const ids = referenceLinkChipsStates.flatMap((state) => [
  state.id,
  `${state.id}-frame`,
  ...referenceLinkStarts(state.text).map((start) => `${state.id}-${start}`),
]);

describe("referenceLinkChips", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("reference-link-chips", { colorScheme: scheme });
      for (const id of ids) {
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
    const app = await openUnit("reference-link-chips");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a link with a chip becomes the chip; other links and text stay", () => {
    const text = "See https://github.com/openchamber/openchamber/issues/6308 for details.";
    const nodes = withReferenceLinkChips(text, referenceChips, "k");
    expect(nodes.length).toBe(3);
    expect(nodes[0]).toBe("See ");
    expect(nodes[2]).toBe(" for details.");
    expect(withReferenceLinkChips("Read https://example.com/docs first.", referenceChips, "k")).toEqual(["Read https://example.com/docs first."]);
    expect(withReferenceLinkChips(text, new Map(), "k")).toEqual([text]);
  });

  test("without the display-part sources nothing becomes a chip", () => {
    const urls = { match: () => null, descriptorOf: () => { throw new Error("unused"); } };
    expect(referenceLinkChipsOf(["https://github.com/a/b/issues/1"], [], urls, () => null).size).toBe(0);
  });
});
