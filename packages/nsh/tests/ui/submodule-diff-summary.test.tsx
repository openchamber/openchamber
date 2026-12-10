import { describe, expect, test } from "nsh/test";

import { submoduleDiffSummaryStates } from "../../src/ui/submodule-diff-summary.states";
import reactDark from "../../units/submodule-diff-summary/react.dark.layout.json";
import reactLight from "../../units/submodule-diff-summary/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const reference = { light: reactLight, dark: reactDark };

describe("SubmoduleDiffSummary", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`matches the React rows, heights, and colors in ${scheme}`, async () => {
      const app = await openUnit("submodule-diff-summary", { colorScheme: scheme });
      const expected = reference[scheme];
      expect(app.texts()).toEqual(expected.nodes.flatMap((node) => node.text ? [node.text] : []));
      expectReferenceBoxes(app, expected);

      for (const { id } of submoduleDiffSummaryStates) {
        for (const row of ["title", "commit", "tracked", "untracked"]) {
          const testID = `${id}-${row}`;
          expect(app.shows(`id:${testID}`)).toBe(expected.nodes.some((node) => node.testID === testID));
        }
      }

      for (const node of expected.nodes) {
        if (node.text) expect(app.spanStyle(`id:${node.testID} >> text:${node.text}`).color).toBe(node.color);
      }
    });
  }

  test("updates the mounted summary when the comparison side and state change", async () => {
    const app = await openUnit("submodule-diff-summary", {}, { live: "true" });
    const advance = () => app.press("id:advance-summary");

    expect(app.texts()).toEqual(["Submodule", "Commit 1a2b3c4 → 2b3c4d5"]);
    await advance();
    expect(app.texts()).toEqual(["Submodule", "Commit 2b3c4d5 → 3c4d5e6", "Has uncommitted changes", "Has untracked files"]);
    await advance();
    expect(app.texts()).toEqual(["Submodule", "Merge conflict on the recorded commit"]);
    await advance();
    expect(app.texts()).toEqual(["Submodule"]);
    await advance();
    expect(app.texts()).toEqual(["Submodule", "Has uncommitted changes"]);
    await advance();
    expect(app.texts()).toEqual(["Submodule", "Commit 1a2b3c4 → 2b3c4d5"]);
  });
});
