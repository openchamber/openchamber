import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { baseCommit, dropdownStates, headCommit, panelRows } from "../../src/ui/commit-list-panel.states";
import interactions from "../../units/commit-list-panel/interactions.json";
import reactDark from "../../units/commit-list-panel/react.dark.layout.json";
import reactLight from "../../units/commit-list-panel/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...panelRows.flat(), ...dropdownStates];
const base = "commit-list-panel-base";
const headRow = `${base}-row-${headCommit.hash}`;
const baseRow = `${base}-row-${baseCommit.hash}`;
const actions = "commit-list-panel-actions";
const id = (testID: string) => `id:${testID}`;

const labels = {
  copy: "Copy SHA",
  checkout: "Checkout",
  openCreateBranch: "Create branch here",
  cherryPick: "Cherry-pick",
  revert: "Revert",
  "reset-soft": "Soft — keep staged",
  "reset-mixed": "Mixed — unstage changes",
  "reset-hard": "Hard — discard all changes",
};

function expectControl(app: App, testID: string, role: string, name: string) {
  expect(app.accessibility(id(testID))).toMatchObject({ role, name });
}

async function play(app: App, name: string) {
  const script = interactions.find((interaction) => interaction.id === `commit-list-panel-${name}`);
  if (!script) throw new Error(`Unknown interaction: ${name}`);
  for (const step of script.steps) {
    if ("type" in step && step.type !== undefined) await app.type(id(step.type), step.text);
    if ("press" in step && step.press !== undefined) await app.press(id(step.press));
    if ("hover" in step && step.hover !== undefined) await app.hover(id(step.hover));
    if ("key" in step && step.key !== undefined) await app.keyboard.press(step.key.replace(/^Arrow/, "").toLowerCase());
    if ("waitFor" in step && step.waitFor !== undefined) await app.waitFor(id(step.waitFor));
  }
}

describe("CommitListPanel", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("commit-list-panel", { colorScheme: scheme });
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

  test("shows React's texts", async () => {
    const app = await openUnit("commit-list-panel");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("loading takes precedence over an error, and stale rows remain visible during load or error", async () => {
    const app = await openUnit("commit-list-panel");
    expect(app.texts()).toContain("Loading changes...");
    expect(app.shows(id("commit-list-panel-loading-retry"))).toBe(false);
    expect(app.shows(id("commit-list-panel-loading-more-search"))).toBe(true);
    expect(app.shows(id("commit-list-panel-narrow-retry"))).toBe(false);
    expect(app.shows(id("commit-list-panel-empty-empty"))).toBe(true);
  });

  test("selects the pressed commit and focuses the requested selection for keyboard activation", async () => {
    const app = await openUnit("commit-list-panel");
    const focused = "commit-list-panel-focused";
    expect(probeCount(app, `${focused}:focused`)).toBe(1);
    await app.keyboard.press("enter");
    expect(probeCount(app, `${focused}:select:6d12ab3000`)).toBe(1);
    await play(app, "selected-baseline");
    expect(probeCount(app, `${base}:select:${baseCommit.hash}`)).toBe(1);
    expect(probeCount(app, `${base}:select:${headCommit.hash}`)).toBe(0);
    const row = app.accessibility(id(baseRow));
    expect(row?.role).toBe("button");
    expect(row?.name).toMatch(/^Record baseline Lin · Mar 13.*09:05 · 7f10bc2$/);
    expect(app.viewStyle(id(baseRow))?.backgroundColor).toBeTruthy();
  });

  test("retry and pagination each call their handler once; pending pagination is disabled", async () => {
    const app = await openUnit("commit-list-panel");
    const retry = "commit-list-panel-error-retry";
    const more = `${base}-more`;
    const loading = "commit-list-panel-loading-more-more";
    expectControl(app, retry, "button", "Retry");
    expectControl(app, more, "button", "Load more");
    expectControl(app, loading, "button", "Loading...");
    await app.press(id(retry));
    await app.press(id(more));
    expect(app.enabled(id(loading))).toBe(false);
    await app.press(id(loading)).catch(() => undefined);
    expect(probeCount(app, "commit-list-panel-error:retry")).toBe(1);
    expect(probeCount(app, `${base}:more`)).toBe(1);
    expect(probeCount(app, "commit-list-panel-loading-more:more")).toBe(0);
  });

  test("search by subject hides the divider and pagination; clearing restores the list", async () => {
    const app = await openUnit("commit-list-panel");
    expect(app.accessibility(`id:${base} >> label:Search commits...`)?.name).toBe("Search commits...");
    await play(app, "filtered");
    expect(app.shows(id(baseRow))).toBe(true);
    for (const hidden of [headRow, `${base}-divider`, `${base}-more`]) expect(app.shows(id(hidden))).toBe(false);
    expectControl(app, `${base}-clear`, "button", "Cancel");
    await app.press(id(`${base}-clear`));
    expect(app.value(id(`${base}-search`))).toBe("");
    await play(app, "cleared");
    expect(app.shows(id(headRow))).toBe(true);
    expect(app.shows(id(`${base}-more`))).toBe(true);
  });

  test("matches an author or SHA and handles a query with no results", async () => {
    const app = await openUnit("commit-list-panel");
    await play(app, "no-match");
    expect(app.shows(id(baseRow))).toBe(false);
    for (const query of ["Lin", "7f10bc2"]) {
      await app.press(id(`${base}-clear`));
      await app.type(id(`${base}-search`), query);
      expect(app.shows(id(baseRow))).toBe(true);
      expect(app.shows(id(headRow))).toBe(false);
    }
  });

  for (const [scenario, text] of [
    ["divider-hint", "Above: the commit only in topic. Below: already in main."],
    ["divider-plural-hint", "Above: 2 commits only in topic. Below: already in main."],
    ["actions-hint", "More actions"],
  ] as const) {
    test(`${scenario} opens on hover`, async () => {
      const app = await openUnit("commit-list-panel");
      await play(app, scenario);
      expect(app.texts()).toContain(text);
    });
  }

  test("the context menu opens by keyboard or right click without selecting on right click", async () => {
    const app = await openUnit("commit-list-panel");
    const focusedRow = "commit-list-panel-focused-row-6d12ab3000";
    await play(app, "context-open");
    expectControl(app, `${focusedRow}-copy`, "menuitem", "Copy SHA");
    await app.keyboard.press("escape");
    await app.waitFor(id(`${focusedRow}-copy`), { state: "gone" });
    await app.rightClick(id(headRow));
    await app.waitFor(id(`${headRow}-copy`));
    await app.press(id(`${headRow}-copy`));
    expect(probeCount(app, `${base}:${headCommit.hash}:copy`)).toBe(1);
    expect(probeCount(app, `${base}:select:${headCommit.hash}`)).toBe(0);
  });
});

describe("CommitActionsDropdown", () => {
  test("every menu item is labelled and calls only its action once", async () => {
    const app = await openUnit("commit-list-panel");
    expectControl(app, actions, "button", "More actions");
    for (const [action, label] of Object.entries(labels)) {
      await play(app, action.startsWith("reset-") ? "reset-open" : "dropdown-open");
      expectControl(app, `${actions}-${action}`, "menuitem", label);
      await app.press(id(`${actions}-${action}`));
      await app.waitFor(id(`${actions}-copy`), { state: "gone" });
    }
    for (const action of Object.keys(labels)) expect(probeCount(app, `${actions}:${headCommit.hash}:${action}`)).toBe(1);
  });

  test("busy blocks mutations but still allows copying", async () => {
    const app = await openUnit("commit-list-panel");
    const busy = "commit-list-panel-busy";
    await play(app, "actions-disabled");
    for (const action of ["checkout", "openCreateBranch", "cherryPick", "revert", "reset"]) {
      const target = id(`${busy}-${action}`);
      expect(app.accessibility(target)?.disabled).toBe(true);
      await app.press(target).catch(() => undefined);
      expect(probeCount(app, `${busy}:${headCommit.hash}:${action}`)).toBe(0);
    }
    expect(app.shows(id(`${busy}-reset-hard`))).toBe(false);
    await app.press(id(`${busy}-copy`));
    expect(probeCount(app, `${busy}:${headCommit.hash}:copy`)).toBe(1);
  });

  test("the menu contains only actions the controller offers", async () => {
    const app = await openUnit("commit-list-panel");
    const readOnly = "commit-list-panel-read-only";
    const resetOnly = "commit-list-panel-reset-only";
    await play(app, "copy-only");
    expect(app.shows(id(`${readOnly}-checkout`))).toBe(false);
    expect(app.shows(id(`${readOnly}-reset`))).toBe(false);
    await app.keyboard.press("escape");
    await app.waitFor(id(`${readOnly}-copy`), { state: "gone" });
    await play(app, "only-reset-offered");
    expect(app.shows(id(`${resetOnly}-copy`))).toBe(true);
    expect(app.shows(id(`${resetOnly}-checkout`))).toBe(false);
  });

  test("arrows move through items, Enter invokes the highlighted action and Escape dismisses", async () => {
    const app = await openUnit("commit-list-panel");
    await play(app, "dropdown-dismissed");
    await app.waitFor(id(`${actions}-copy`), { state: "gone" });
    expect(probeCount(app, `${actions}:${headCommit.hash}:copy`)).toBe(0);
    await play(app, "dropdown-open");
    await app.keyboard.press("home");
    await app.keyboard.press("down");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${actions}:${headCommit.hash}:checkout`)).toBe(1);
    expect(probeCount(app, `${actions}:${headCommit.hash}:copy`)).toBe(0);
  });

  test("opens the reset submenu with the keyboard and dismisses it without resetting", async () => {
    const app = await openUnit("commit-list-panel");
    await play(app, "reset-from-keyboard");
    expectControl(app, `${actions}-reset`, "menuitem", "Reset...");
    await app.keyboard.press("escape");
    await app.waitFor(id(`${actions}-reset-soft`), { state: "gone" });
    expect(app.shows(id(`${actions}-copy`))).toBe(true);
    expect(probeCount(app, `${actions}:${headCommit.hash}:reset-soft`)).toBe(0);
  });
});
