import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { fileContentSearchResultsStates, resultRowIds } from "../../src/ui/file-content-search-results.states";
import reactDark from "../../units/file-content-search-results/react.dark.layout.json";
import reactLight from "../../units/file-content-search-results/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = fileContentSearchResultsStates.flatMap((entry) => [
  entry.id,
  ...resultRowIds(entry).flatMap((rowId) => (rowId.includes("-match-") ? [rowId, `${rowId}-button`] : [rowId])),
]);

describe("FileContentSearchResults", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("file-content-search-results", { colorScheme: scheme });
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
    const app = await openUnit("file-content-search-results");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("says there are no matches only for a search that finished", async () => {
    const app = await openUnit("file-content-search-results");
    expect(app.count("id:file-content-search-results-empty-empty")).toBe(1);
    expect(app.count("id:file-content-search-results-deadline-empty-empty")).toBe(0);
    expect(app.count("id:file-content-search-results-deadline-empty-deadline")).toBe(1);
    expect(app.count("id:file-content-search-results-idle-empty")).toBe(0);
  });

  test("marks only the opened line when one file matches on several lines", async () => {
    const app = await openUnit("file-content-search-results");
    const id = "file-content-search-results-matches";
    expect([0, 1, 2].map((index) => app.accessibility(`id:${id}-match-${index}-button`)?.selected)).toEqual([false, false, true]);
  });

  test("a press opens the match once, unpinned", async () => {
    const app = await openUnit("file-content-search-results");
    const id = "file-content-search-results-matches";
    await app.press(`id:${id}-match-1-button`);
    expect(probeCount(app, `${id}:open:README.md:3`)).toBe(1);
    expect(probeCount(app, `${id}:open:README.md:3:pin`)).toBe(0);
  });

  test("a stopped search says why after its matches", async () => {
    const app = await openUnit("file-content-search-results");
    const texts = app.texts();
    expect(texts).toContain("Showing the first 3 matches.");
    expect(texts).toContain("The search stopped after 30 seconds, so the list may be incomplete.");
    expect(texts).toContain("The search failed: ripgrep exited with status 2 after reading a file it could not decode");
  });
});
