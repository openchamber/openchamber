import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { pullRequestListPanelStates } from "../../src/ui/pull-request-list-panel.states";
import reactDark from "../../units/pull-request-list-panel/react.dark.layout.json";
import reactLight from "../../units/pull-request-list-panel/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...pullRequestListPanelStates];
const id = (name: string) => `pull-request-list-panel-${name}`;

describe("PullRequestListPanel", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("pull-request-list-panel", { colorScheme: scheme });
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
    const app = await openUnit("pull-request-list-panel");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a row selects its pull request once, and the selected one is marked", async () => {
    const app = await openUnit("pull-request-list-panel");
    await app.press(`id:${id("list")}-pr-acme/app#13`);
    expect(probeCount(app, `select:${id("list")}:13`)).toBe(1);
    expect(app.accessibility(`id:${id("selected")}-pr-acme/app#12`)?.selected).toBe(true);
  });

  test("refresh, retry, load more and clearing the search call back once", async () => {
    const app = await openUnit("pull-request-list-panel");
    await app.press(`id:${id("list")}-refresh`);
    await app.press(`id:${id("error")}-retry`);
    await app.press(`id:${id("more")}-more`);
    await app.press(`id:${id("more")}-clear`);
    expect(probeCount(app, `refresh:${id("list")}`)).toBe(1);
    expect(probeCount(app, `refresh:${id("error")}`)).toBe(1);
    expect(probeCount(app, `more:${id("more")}`)).toBe(1);
    expect(probeCount(app, `query:${id("more")}:`)).toBe(1);
  });

  test("a loading refresh is disabled", async () => {
    const app = await openUnit("pull-request-list-panel");
    expect(app.accessibility(`id:${id("loading")}-refresh`)?.disabled).toBe(true);
  });
});

describe("PullRequestListPanel branches", () => {
  test("loading, error, empty and partial bodies say so", async () => {
    const app = await openUnit("pull-request-list-panel");
    expect(app.texts()).toContain("Loading pull requests...");
    expect(app.shows(`id:${id("error")}-error`)).toBe(true);
    expect(app.accessibility(`id:${id("error")}-retry`)?.name).toBe("Retry");
    expect(app.shows(`id:${id("empty")}-empty`)).toBe(true);
    expect(app.count(`id:${id("empty")}-retry`)).toBe(0);
    expect(app.texts()).toContain("Some pull requests couldn't be loaded");
  });

  test("a filter that hides every row says nothing was found, inside the list", async () => {
    const app = await openUnit("pull-request-list-panel");
    expect(app.shows(`id:${id("filtered")}-list`)).toBe(true);
    expect(app.count(`id:${id("filtered")}-pr-acme/app#12`)).toBe(0);
  });

  test("an error with rows stays inline and turns Load more into Retry", async () => {
    const app = await openUnit("pull-request-list-panel");
    expect(app.texts()).toContain("Rate limited");
    expect(app.accessibility(`id:${id("inline-error")}-more`)?.name).toBe("Retry");
    expect(app.accessibility(`id:${id("more")}-more`)?.name).toBe("Load more");
    expect(app.accessibility(`id:${id("loading-more")}-more`)?.disabled).toBe(true);
    await app.press(`id:${id("inline-partial")}-partial-retry`);
    expect(probeCount(app, `refresh:${id("inline-partial")}`)).toBe(1);
    expect(app.shows(`id:${id("error-more")}-list`)).toBe(true);
  });

  test("a merge request provider uses its own words and reference prefix", async () => {
    const app = await openUnit("pull-request-list-panel");
    expect(app.texts().join("\n")).toContain("!7");
    expect(app.count(`id:${id("gitlab")}-search`)).toBe(1);
    expect(app.count(`id:${id("gitlab")}-search >> label:Search using GitHub code search syntax`)).toBe(0);
  });

  test("with focusSelected the selected row takes the focus and reports it once", async () => {
    const app = await openUnit("pull-request-list-panel");
    await app.waitUntil(() => probeCount(app, `focused:${id("focus-selected")}`) === 1);
    expect(probeCount(app, `focused:${id("list")}`)).toBe(0);
  });

  test("the search is named by its hint and the refresh button by its action", async () => {
    const app = await openUnit("pull-request-list-panel");
    const search = `id:${id("list")}-search >> label:Search using GitHub code search syntax`;
    expect(app.accessibility(search)?.name).toBe("Search using GitHub code search syntax");
    await app.type(search, "retry");
    expect(probeCount(app, `query:${id("list")}:retry`)).toBe(1);
    const refresh = app.accessibility(`id:${id("list")}-refresh`);
    expect({ role: refresh?.role, name: refresh?.name }).toEqual({ role: "button", name: "Refresh" });
  });
});

describe("PullRequestListPanel filter choices", () => {
  test("requests from two repositories add the repository group the caller's choices list", async () => {
    const app = await openUnit("pull-request-list-panel");
    await app.press(`id:${id("projects")}-filter`);
    const texts = app.texts();
    expect(texts).toContain(t("session.githubPrPicker.filter.group.repository"));
    expect(texts).toContain("acme/docs");
  });

  test("one repository adds no repository group", async () => {
    const app = await openUnit("pull-request-list-panel");
    await app.press(`id:${id("list")}-filter`);
    expect(app.texts()).not.toContain(t("session.githubPrPicker.filter.group.repository"));
  });
});
