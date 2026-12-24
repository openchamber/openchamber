import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { referenceLinkChipsOf, withReferenceLinkChips } from "../../src/ui/reference-link-chips";
import { referenceChips, referenceLinkChipsStates, referenceLinkStarts } from "../../src/ui/reference-link-chips.states";
import reactDark from "../../units/reference-link-chips/react.dark.layout.json";
import reactLight from "../../units/reference-link-chips/react.light.layout.json";
import { expectReactTexts } from "../helpers/react-text";
import { openUnit } from "../helpers/open-unit";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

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
        // The text wraps at 22 a line; a chip keeps its own height.
        expectReactHeightAroundLines(app, react.nodes, id, { lines: /-\d+$/.test(id) ? [] : [22] });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("reference-link-chips");
    expectReactTexts(app, reactLight.nodes);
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
