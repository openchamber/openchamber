import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { openUnit } from "../helpers/open-unit";
import { matchSegments } from "../../src/ui/match-highlight/match-highlight.states";
import reactDark from "../../units/match-highlight/react.dark.layout.json";
import reactLight from "../../units/match-highlight/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

// React's bg-primary/25. Written out, because the theme's match-mark is what NSH itself paints.
const REACT_MARK_FILL = { light: "#b3501840", dark: "#db7c4840" };

describe("matchSegments", () => {
  test("splits a text at its matched ranges, clamping overlaps and the ends", () => {
    expect(matchSegments("dialog.tsx", [[0, 3], [2, 6], [8, 99]])).toEqual([
      { text: "dia", matched: true },
      { text: "log", matched: true },
      { text: ".t", matched: false },
      { text: "sx", matched: true },
    ]);
    expect(matchSegments("abc", [])).toEqual([{ text: "abc", matched: false }]);
    expect(matchSegments("abc", [[1, 1]])).toEqual([{ text: "abc", matched: false }]);
  });
});

describe("MatchHighlight", () => {
  test("keeps the whole text as one paragraph", async () => {
    const app = await openUnit("match-highlight");
    expect(app.shows("text:Open command palette")).toBe(true);
    expect(app.shows("text:packages/ui/src/components/ui/dialog.tsx")).toBe(true);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`a matched part is marked in the foreground color, the rest keeps its own (${scheme})`, async () => {
      const app = await openUnit("match-highlight", { colorScheme: scheme });
      const node = reference[scheme].nodes.find((entry) => entry.testID === "match-many");
      const label = reference[scheme].nodes.find((entry) => entry.testID === "match-start");
      const matched = app.spanStyle("text:pac");
      expectReactBox({ id: "match-many", fill: matched.backgroundColor ?? null }, {
        id: "match-many", fill: REACT_MARK_FILL[scheme],
      });
      expect(matched.color).toBe(label?.color);
      const plain = app.spanStyle("text:kages/ui/");
      expect(plain.backgroundColor ?? null).toBe(null);
      expect(plain.color).toBe(node?.color);
    });

    test(`every text has the React height (${scheme})`, async () => {
      const app = await openUnit("match-highlight", { colorScheme: scheme });
      for (const node of reference[scheme].nodes) {
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height }, { id: node.testID, height: node.bounds.height });
      }
    });
  }
});
