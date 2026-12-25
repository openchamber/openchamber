import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { sidebarHeaderStates } from "../../src/ui/sidebar-header.states";
import reactDark from "../../units/sidebar-header/react.dark.layout.json";
import reactLight from "../../units/sidebar-header/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...sidebarHeaderStates];
const PARTS = ["customize", "display", "match-count"];
const ids = [...states.map(({ id }) => id), ...states.flatMap(({ id }) => PARTS.map((part) => `${id}-${part}`))];

describe("SidebarHeader", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("sidebar-header", { colorScheme: scheme });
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
    const app = await openUnit("sidebar-header");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the search field leads the row, then Customize sections and the display menu", async () => {
    const app = await openUnit("sidebar-header");
    const customize = app.accessibility("id:sidebar-header-base-customize");
    const display = app.accessibility("id:sidebar-header-base-display");
    expect(customize?.role).toBe("button");
    expect(customize?.name).toBe("Customize sections");
    expect(display?.role).toBe("button");
    expect(display?.name).toBe("Display mode");
    const row = app.layout("id:sidebar-header-base-customize");
    const menu = app.layout("id:sidebar-header-base-display");
    expect(row !== null && menu !== null && row.x < menu.x).toBe(true);
  });

  test("Customize sections is absent without section controls, and opens the manager in one press", async () => {
    const app = await openUnit("sidebar-header");
    expect(app.count("id:sidebar-header-no-sections-customize")).toBe(0);
    expect(app.count("id:sidebar-header-no-sections-display")).toBe(1);
    await app.press("id:sidebar-header-base-customize");
    expect(probeCount(app, "sidebar-header-base:openSectionsManager")).toBe(1);
    expect(app.accessibility("id:sidebar-header-base-customize")?.expanded ?? false).toBe(false);
  });

  test("the search-only header shows the match count, named for screen readers", async () => {
    const app = await openUnit("sidebar-header");
    expect(app.count("id:sidebar-header-search-only-customize")).toBe(0);
    expect(app.count("id:sidebar-header-search-only-display")).toBe(0);
    const matchCount = app.accessibility("id:sidebar-header-search-only-match-count");
    expect(matchCount?.label).toBe("3 matches");
    expect(app.layout("id:sidebar-header-search-only-match-count")).toEqual(app.layout("text:3"));
    expect(app.accessibility("id:sidebar-header-search-one-match-count")?.label).toBe("1 match");
    expect(app.count("id:sidebar-header-search-empty-match-count")).toBe(0);
  });

  test("the display menu lists its sections and runs each action once", async () => {
    const app = await openUnit("sidebar-header");
    await app.press("id:sidebar-header-base-display");
    await app.waitFor("id:sidebar-header-base-mark-all-read");
    expect(app.enabled("id:sidebar-header-base-mark-all-read")).toBe(false);
    for (const part of ["select-sessions", "grouping", "sort", "project-display", "detailed-rows", "show-subagents", "worktree-by-branch", "collapse-all", "expand-all"]) {
      expect({ part, shown: app.count(`id:sidebar-header-base-${part}`) }).toEqual({ part, shown: 1 });
    }
    await app.press("id:sidebar-header-base-collapse-all");
    expect(probeCount(app, "sidebar-header-base:collapseAll")).toBe(1);
    await app.press("id:sidebar-header-base-display");
    await app.press("id:sidebar-header-base-expand-all");
    expect(probeCount(app, "sidebar-header-base:expandAll")).toBe(1);
  });

  test("opening the display menu dismisses its hover tooltip", async () => {
    const app = await openUnit("sidebar-header");
    const trigger = "id:sidebar-header-base-display";
    const tooltip = `${trigger}-tooltip`;
    await app.hover(trigger);
    await app.waitFor(tooltip);
    await app.press(trigger);
    await app.waitFor("id:sidebar-header-base-select-sessions");
    await app.waitUntil(() => !app.shows(tooltip));
  });

  test("a finger held on the display button for 600 ms shows its hint, and lifting opens the menu", async () => {
    const app = await openUnit("sidebar-header", { platform: "ios", clock: {} });
    const button = "id:sidebar-header-base-display";
    const hint = "id:sidebar-header-base-display-tooltip";
    await app.dragAndHold(button, { x: 0 }, { hold: 500 });
    expect(app.shows(hint)).toBe(false);
    await app.clock?.runFor(150);
    expect(app.shows(hint)).toBe(true);
    await app.drop();
    await app.waitFor("id:sidebar-header-base-select-sessions");
    await app.waitFor(hint, { state: "gone" });
  });

  test("a finger held on Customize sections shows its hint for 1.6 s after lifting and presses nothing", async () => {
    const app = await openUnit("sidebar-header", { platform: "ios", clock: {} });
    const button = "id:sidebar-header-base-customize";
    const label = "text:Customize sections";
    await app.dragAndHold(button, { x: 0 }, { hold: 650 });
    expect(app.shows(label)).toBe(true);
    await app.drop();
    await app.clock?.runFor(1000);
    expect(app.shows(label)).toBe(true);
    expect(probeCount(app, "sidebar-header-base:openSectionsManager")).toBe(0);
    await app.clock?.runFor(1000);
    expect(app.shows(label)).toBe(false);
    await app.press(button);
    expect(probeCount(app, "sidebar-header-base:openSectionsManager")).toBe(1);
  });

  test("without project display controls the menu has no grouping or project display choice", async () => {
    const app = await openUnit("sidebar-header");
    await app.press("id:sidebar-header-no-sections-display");
    await app.waitFor("id:sidebar-header-no-sections-mark-all-read");
    expect(app.count("id:sidebar-header-no-sections-detailed-rows")).toBe(0);
    expect(app.count("id:sidebar-header-no-sections-grouping")).toBe(1);
  });

  test("without project display controls the menu keeps the sort but drops grouping and project display", async () => {
    const app = await openUnit("sidebar-header");
    await app.press("id:sidebar-header-no-project-display-display");
    await app.waitFor("id:sidebar-header-no-project-display-mark-all-read");
    expect(app.count("id:sidebar-header-no-project-display-grouping")).toBe(0);
    expect(app.count("id:sidebar-header-no-project-display-project-display")).toBe(0);
    expect(app.count("id:sidebar-header-no-project-display-sort")).toBe(1);
    expect(app.count("id:sidebar-header-no-project-display-collapse-all")).toBe(1);
  });

  test("Escape closes the display menu without running an action", async () => {
    const app = await openUnit("sidebar-header");
    await app.press("id:sidebar-header-base-display");
    await app.waitFor("id:sidebar-header-base-mark-all-read");
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows("id:sidebar-header-base-mark-all-read"), { timeout: 1000 });
    expect(probeCount(app, "sidebar-header-base:collapseAll")).toBe(0);
    expect(probeCount(app, "sidebar-header-base:expandAll")).toBe(0);
  });

  test("Select sessions is the first item and names the mode it enters", async () => {
    const app = await openUnit("sidebar-header");
    await app.press("id:sidebar-header-base-display");
    await app.waitFor("id:sidebar-header-base-select-sessions");
    expect(app.accessibility("id:sidebar-header-base-select-sessions")?.name).toBe("Select sessions");
    expect(app.accessibility("id:sidebar-header-base-select-sessions")?.role).toBe("menuitem");
  });
});
