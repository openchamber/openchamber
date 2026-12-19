import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { formatPublished } from "../../src/ui/web-search-results";
import { webSearchResultsStates } from "../../src/ui/web-search-results.states";
import reactDark from "../../units/web-search-results/react.dark.layout.json";
import reactLight from "../../units/web-search-results/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [...webSearchResultsStates];

describe("WebSearchResults", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("web-search-results", { colorScheme: scheme });
      let compared = 0;
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        compared += 1;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared).toBe(states.length);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("web-search-results");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a result shows its title, or its host without one, the host and the published date", async () => {
    const app = await openUnit("web-search-results");
    const texts = app.texts();
    expect(texts).toContain("Native Shell layout");
    expect(texts).toContain("example.org");
    expect(texts).toContain("Mar 2, 2026");
    expect(app.count("id:web-search-results-results-result-1-published")).toBe(0);
    expect(app.count("id:web-search-results-results-result-2-snippet")).toBe(0);
  });

  test("the published date is formatted for the locale, and an invalid one is left out", () => {
    expect(formatPublished("2026-03-02")).toBe("Mar 2, 2026");
    expect(formatPublished("not a date")).toBe(null);
  });

  test("no results says so; the provider line names the provider, or its ID when the store does not know it", async () => {
    const app = await openUnit("web-search-results");
    expect(app.texts()).toContain("No results found.");
    expect(app.count("id:web-search-results-results-provider")).toBe(0);
    expect(app.texts().some((text) => text === "Searched with Exa")).toBe(true);
    expect(app.texts().some((text) => text === "Searched with custom-search")).toBe(true);
  });

  test("each result is a link", async () => {
    const app = await openUnit("web-search-results");
    expect(app.accessibility("id:web-search-results-results-result-0")?.role).toBe("link");
  });
});
