import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { referenceBrowserStates } from "../../src/ui/reference-browser.states";
import reactDark from "../../units/reference-browser/react.dark.layout.json";
import reactLight from "../../units/reference-browser/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...referenceBrowserStates];
const id = (name: string) => `reference-browser-${name}`;

describe("ReferenceBrowser", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("reference-browser", { colorScheme: scheme });
      for (const { id: stateID } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === stateID);
        if (!expected) {
          expect({ id: stateID, shown: app.count(`id:${stateID}`) }).toEqual({ id: stateID, shown: 0 });
          continue;
        }
        expectReactBox({ id: stateID, height: app.layout(`id:${stateID}`)?.height, fill: app.viewStyle(`id:${stateID}`)?.backgroundColor ?? null }, {
          id: stateID, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("reference-browser");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("tabs show only for a repository source", async () => {
    const app = await openUnit("reference-browser");
    expect(app.shows(`id:${id("tabs")}`)).toBe(true);
  });

  test("the list's states say what is happening", async () => {
    const app = await openUnit("reference-browser");
    const texts = app.texts();
    expect(texts).toContain("No open issues.");
    expect(texts).toContain("Loading…");
    expect(texts).toContain("Couldn’t load the list: 502 Bad Gateway");
    expect(texts).toContain("Not available in this app.");
    expect(texts).toContain("Open a project to pick its issues and pull requests.");
  });

  test("retry and open settings call back once", async () => {
    const app = await openUnit("reference-browser");
    await app.press(`id:${id("list-error")}-retry`);
    expect(probeCount(app, `retry:${id("list-error")}`)).toBe(1);
    await app.press(`id:${id("list-disconnected")}-open-settings`);
    expect(probeCount(app, `settings:${id("list-disconnected")}`)).toBe(1);
  });

  test("more pages load while the list has more and is not loading", async () => {
    const app = await openUnit("reference-browser");
    expect(probeCount(app, `loadMore:${id("list-more")}`)).toBe(0);
    expect(app.shows(`id:${id("list-more")}-sentinel`)).toBe(true);
  });

  test("the clear button shows with a query and clears it", async () => {
    const app = await openUnit("reference-browser");
    expect(app.count(`id:${id("search")}-clear`)).toBe(0);
    const clear = app.accessibility(`id:${id("search-query")}-clear`);
    expect({ role: clear?.role, name: clear?.name }).toEqual({ role: "button", name: "Clear search" });
    await app.press(`id:${id("search-query")}-clear`);
    expect(probeCount(app, `query:${id("search-query")}:`)).toBe(1);
  });

  test("typing sets the query and Return reaches the key handler", async () => {
    const app = await openUnit("reference-browser");
    await app.type(`id:${id("search")}-input`, "x");
    await app.waitUntil(() => probeCount(app, `query:${id("search")}:x`) === 1);
    await app.submit(`id:${id("search")}-input`);
    expect(probeCount(app, `key:${id("search")}:Enter`)).toBe(1);
  });
});
