import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { referenceFilterLabelError, referenceFilterPanelStates } from "../../src/ui/reference-filter-panel.states";
import reactDark from "../../units/reference-filter-panel/react.dark.layout.json";
import reactLight from "../../units/reference-filter-panel/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const openFixture = () => openUnit("reference-filter-panel");
const openPanel = async (app: App, id: string, part: string) => {
  await app.press(`id:${id}`);
  await app.waitFor(`id:${id}-${part}`);
};

const savedSearch = t("references.picker.filter.group.saved");
const labelsSearch = t("references.picker.filter.labels.search");
const clearLabels = t("references.picker.filter.labels.clear");
const clearAll = t("session.githubPrPicker.filter.clearAll");

function mountedOptions(app: App, prefix: string, count: number) {
  return Array.from({ length: count }, (_, index) => {
    const row = `id:${prefix}-option-${index}`;
    return app.shows(row) ? app.accessibility(row)?.name ?? app.accessibility(row)?.label : undefined;
  }).filter((name) => name !== undefined);
}

describe("ReferenceFilterPanel", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark)]] as const) {
    test(`every trigger and frame has React's height, fill and text in ${scheme}`, async () => {
      const app = await openUnit("reference-filter-panel", { colorScheme: scheme });
      for (const { id, summary, appearance } of referenceFilterPanelStates) {
        const parts = [`${id}-frame`, id];
        if (appearance === "full" && summary) parts.push(`${id}-summary`);
        for (const part of parts) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === part);
          if (!expected) throw new Error(`React did not render ${part} in ${scheme}`);
          const selector = `id:${part}`;
          expect(app.count(selector)).toBe(1);
          expectReactBox({ id: expected?.testID, part, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
            id: expected?.testID, part, height: expected.bounds.height, fill: expected.background,
          });
          if (part.endsWith("-summary")) {
            expect(expected.text).toBe(summary);
            expect(app.texts()).toContain(summary);
          }
        }
      }
    });
  }

  test("a long summary stays inside its trigger, leaving React's room for the arrow", async () => {
    const app = await openFixture();
    const bounds = (part: string) => {
      const node = reactDark.nodes.find((entry: { testID: string | null }) => entry.testID === part);
      if (!node) throw new Error(`React did not render ${part}`);
      return node.bounds;
    };
    const trigger = app.layout("id:filter-long");
    const summary = app.layout("id:filter-long-summary");
    if (!trigger || !summary) throw new Error("the long filter was not laid out");
    expect(trigger.width).toBe(bounds("filter-long").width);
    expect(summary.width).toBe(bounds("filter-long-summary").width);
    expect(summary.x - trigger.x).toBe(bounds("filter-long-summary").x - bounds("filter-long").x);
  });

  test("styles and names the triggers as buttons and reports the active icon filter as pressed", async () => {
    const app = await openFixture();
    expect(app.accessibility("id:filter-full")).toMatchObject({ role: "button", label: "Filters", disabled: false, expanded: false });
    expect(app.accessibility("id:filter-full-active")?.label).toBe("Filters: Open");
    expect(app.accessibility("id:filter-icon")).toMatchObject({ role: "button", label: "Filters" });
    expect(app.viewStyle("id:filter-icon-active")?.backgroundColor ?? null).not.toBe(null);
    expect(app.accessibility("id:filter-mobile-icon")).toMatchObject({ role: "button", label: "Reference filters", disabled: false, pressed: "false" });
    expect(app.accessibility("id:filter-labels-limit-mobile")?.pressed).toBe("true");
    await app.hover("id:filter-icon");
    expect(app.viewStyle("id:filter-icon")?.backgroundColor ?? null).not.toBe(null);
  });

  test("the trigger's hover title can differ from its accessible name", async () => {
    const app = await openUnit("reference-filter-panel", { clock: {} });
    await app.hover("id:filter-mobile-icon");
    await app.waitFor("text:Filter references");
    expect(app.accessibility("id:filter-mobile-icon")?.label).toBe("Reference filters");
  });

  test("keyboard activation opens the menu, selects a radio value, and Escape returns to the trigger", async () => {
    const app = await openFixture();
    await app.keyboard.press("tab");
    await app.keyboard.press("down");
    await app.waitFor("id:filter-full-group-0-option-0");
    expect(app.accessibility("id:filter-full")?.expanded).toBe(true);
    expect(app.accessibility("id:filter-full-group-0-option-0")).toMatchObject({ role: "menuitemradio", name: "Open", disabled: false });
    expect(app.accessibility("id:filter-full-group-0-option-2")?.checked).toBe("true");
    await app.keyboard.press("down");
    await app.keyboard.press("return");
    expect(probeCount(app, "filter-full:group-0:closed")).toBe(1);
    expect(app.shows("id:filter-full-clear-all")).toBe(true);
    await app.keyboard.press("escape");
    await menuCloses(app, "filter-full", "clear-all");
    await app.keyboard.press("return");
    await app.waitFor("id:filter-full-clear-all");
    expect(app.accessibility("id:filter-full-clear-all")).toMatchObject({ role: "menuitem", name: clearAll, disabled: false });
    await app.press("id:filter-full-clear-all");
    await menuCloses(app, "filter-full", "clear-all");
    expect(probeCount(app, "filter-full:clear-all")).toBe(1);
  });

  test("a taken group's radio choices stay disabled", async () => {
    const app = await openFixture();
    await openPanel(app, "filter-taken", "group-0-option-1");
    const row = "id:filter-taken-group-0-option-1";
    expect(app.accessibility(row)).toMatchObject({ role: "menuitemradio", name: "Closed", disabled: true });
    await expect(app.press(row)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "filter-taken:group-0:closed")).toBe(0);
  });

  for (const [mobile, id, index] of [[false, "filter-saved", 0], [true, "filter-mobile", 1]] as const) {
    const prefix = `${id}-group-${index}`;
    test(`${mobile ? "mobile" : "desktop"} saved filters mount only the visible window and keep All reachable`, async () => {
      const app = await openFixture();
      await openPanel(app, id, `group-${index}-option-1`);
      const mounted = mountedOptions(app, prefix, 41);
      expect(mounted).toContain("All");
      expect(mounted).toContain("Queue 1");
      expect(mounted.length).toBeLessThan(41);
      expect(app.accessibility(`id:${prefix}-list`)).toMatchObject({ role: mobile ? "group" : "listbox", label: savedSearch });
    });

    test(`${mobile ? "mobile" : "desktop"} saved filters search the names and choose the exact row`, async () => {
      const app = await openFixture();
      await openPanel(app, id, `group-${index}-option-0`);
      const search = `id:${prefix}-search`;
      const field = app.accessibility(mobile ? `${search} >> label:${savedSearch}` : search);
      expect(field).toMatchObject({ label: savedSearch, disabled: false });
      // A plain text field leaves its role to the platform, which the headless host reports as none.
      expect(field?.role ?? "textbox").toBe(mobile ? "textbox" : "combobox");
      if (!mobile) {
        expect(app.accessibility(search)?.expanded).toBe(true);
        expect(app.accessibility(`id:${prefix}-option-0`)).toMatchObject({ role: "option", selected: true });
      }
      await app.type(search, "Queue 17");
      expect(app.value(search)).toBe("Queue 17");
      expect(mountedOptions(app, prefix, 41)).toEqual(["All", "Queue 17"]);
      await app.press(`id:${prefix}-option-1`);
      expect(probeCount(app, `${id}:group-${index}:f-17`)).toBe(1);
      await menuCloses(app, id, mobile ? "sheet" : `group-${index}-list`);
    });
  }

  for (const id of ["filter-saved-empty", "filter-saved-empty-mobile"]) {
    test(`${id} can select All before any names have loaded`, async () => {
      const app = await openFixture();
      await openPanel(app, id, "group-0-option-0");
      expect(mountedOptions(app, `${id}-group-0`, 2)).toEqual(["All"]);
      await app.press(`id:${id}-group-0-option-0`);
      expect(probeCount(app, `${id}:group-0:`)).toBe(1);
    });
  }

  const savedInput = "id:filter-saved-group-0-search";
  for (const [down, steps, up, value] of [["down", 30, null, 30], ["ctrl+n", 30, "ctrl+p", 29]] as const) {
    test(`${down} reaches past the first virtual window and Return selects the highlighted value`, async () => {
      const app = await openFixture();
      await openPanel(app, "filter-saved", "group-0-option-0");
      await app.type(savedInput, " ");
      for (let step = 0; step < steps; step++) await app.keyboard.press(down);
      if (up) await app.keyboard.press(up);
      expect(app.accessibility(`id:filter-saved-group-0-option-${value}`)?.name).toBe(`Queue ${value}`);
      await app.keyboard.press("return");
      expect(probeCount(app, `filter-saved:group-0:f-${value}`)).toBe(1);
      await menuCloses(app, "filter-saved", "group-0-list");
    });
  }

  test("keyboard can select All and preserves a whitespace-wrapped saved-filter ID", async () => {
    const app = await openFixture();
    const id = "filter-saved-exact";
    const search = `id:${id}-group-0-search`;
    await openPanel(app, id, "group-0-option-0");
    expect(mountedOptions(app, `${id}-group-0`, 3)).toEqual(["All", "Plain queue", "Spaced queue"]);
    await app.type(search, " ");
    await app.keyboard.press("up");
    await app.keyboard.press("return");
    expect(probeCount(app, `${id}:group-0:`)).toBe(1);
    await menuCloses(app, id, "group-0-list");
    await openPanel(app, id, "group-0-option-0");
    await app.type(search, " ");
    await app.keyboard.press("end");
    await app.keyboard.press("home");
    await app.keyboard.press("down");
    await app.keyboard.press("down");
    await app.keyboard.press("return");
    expect(probeCount(app, `${id}:group-0: f-1 `)).toBe(1);
    expect(probeCount(app, `${id}:group-0:f-1`)).toBe(0);
  });

  test("Escape dismisses a focused saved-filter search and reopening resets the query", async () => {
    const app = await openFixture();
    await openPanel(app, "filter-saved", "group-0-option-0");
    await app.type(savedInput, "nothing matches");
    expect(mountedOptions(app, "filter-saved-group-0", 41)).toEqual(["All"]);
    await app.keyboard.press("escape");
    await menuCloses(app, "filter-saved", "group-0-list");
    await openPanel(app, "filter-saved", "group-0-option-1");
    expect(app.value(savedInput)).toBe("");
  });

  for (const [id, mobile] of [["filter-labels", false], ["filter-labels-mobile", true]] as const) {
    test(`${id} discloses, searches, toggles and clears labels without closing`, async () => {
      const app = await openFixture();
      const prefix = `id:${id}-labels`;
      await openPanel(app, id, "labels-toggle");
      expect(app.accessibility(`${prefix}-toggle`)).toMatchObject({ role: mobile ? "button" : "menuitem", disabled: false });
      expect(app.shows(`${prefix}-choice-bug`)).toBe(false);
      await app.press(`${prefix}-toggle`);
      await app.waitFor(`${prefix}-choice-bug`);
      expect(app.shows(`${prefix}-choice-wontfix`)).toBe(true);
      const search = mobile ? `${prefix}-search` : `${prefix}-root >> label:${labelsSearch}`;
      await app.type(search, "enhancement");
      expect(app.value(search)).toBe("enhancement");
      expect(app.shows(`${prefix}-choice-bug`)).toBe(false);
      await app.press(`${prefix}-choice-enhancement`);
      expect(probeCount(app, `${id}:labels:bug,wontfix,enhancement`)).toBe(1);
      await app.clear(search);
      await app.press(`${prefix}-choice-bug`);
      expect(probeCount(app, `${id}:labels:wontfix`)).toBe(1);
      expect(app.accessibility(`role:${mobile ? "button" : "option"}[${clearLabels}]`)?.disabled).toBe(false);
      await app.press(`${prefix}-clear`);
      expect(probeCount(app, `${id}:labels:`)).toBe(1);
      await app.press(`${prefix}-toggle`);
      await app.waitFor(`${prefix}-choice-bug`, { state: "gone" });
      await app.press(`${prefix}-toggle`);
      await app.waitFor(`${prefix}-choice-bug`);
      expect(app.value(search)).toBe("");
    });
  }

  test("the label limit disables unapplied options and still lets an applied option be removed", async () => {
    const app = await openFixture();
    await openPanel(app, "filter-labels-limit", "labels-toggle");
    await app.press("id:filter-labels-limit-labels-toggle");
    const search = `id:filter-labels-limit-labels-root >> label:${labelsSearch}`;
    await app.type(search, "enhancement");
    expect(app.texts()).toContain(t("references.picker.filter.labels.limit", { count: 20 }));
    const disabled = "role:option[enhancement]";
    expect(app.accessibility(disabled)).toMatchObject({ role: "option", name: "enhancement", disabled: true });
    await expect(app.press(disabled)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await app.clear(search);
    await app.type(search, "bug");
    expect(app.enabled("role:option[bug]")).toBe(true);
    await app.press("role:option[bug]");
    const remaining = Array.from({ length: 19 }, (_, index) => `applied-${index + 1}`).join(",");
    expect(probeCount(app, `filter-labels-limit:labels:${remaining}`)).toBe(1);
  });

  test("label search keeps focus during Ctrl+N/P and Escape dismisses the menu", async () => {
    const app = await openFixture();
    await openPanel(app, "filter-labels", "labels-toggle");
    await app.press("id:filter-labels-labels-toggle");
    const search = `id:filter-labels-labels-root >> label:${labelsSearch}`;
    await app.type(search, "bug");
    await app.keyboard.press("ctrl+n");
    await app.keyboard.press("ctrl+p");
    await app.keyboard.press("return");
    expect(probeCount(app, "filter-labels:labels:wontfix")).toBe(1);
    expect(app.value(search)).toBe("bug");
    await app.keyboard.press("escape");
    await menuCloses(app, "filter-labels", "labels-toggle");
  });

  test("the mobile label limit dims an unapplied label and leaves clearing enabled", async () => {
    const app = await openFixture();
    const prefix = "id:filter-labels-limit-mobile-labels";
    await openPanel(app, "filter-labels-limit-mobile", "labels-toggle");
    await app.press(`${prefix}-toggle`);
    await app.type(`${prefix}-search`, "enhancement");
    expect(app.accessibility(`${prefix}-choice-enhancement`)).toMatchObject({ role: "button", name: "enhancement", disabled: true });
    await expect(app.press(`${prefix}-choice-enhancement`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await app.press(`${prefix}-clear`);
    expect(probeCount(app, "filter-labels-limit-mobile:labels:")).toBe(1);
  });

  for (const mobile of [false, true]) {
    test(`provider labels show the real empty, loading, error, ready and unsupported states, mobile=${mobile}`, async () => {
      const app = await openFixture();
      for (const status of ["loading", "empty", "error", "ready", "unsupported"] as const) {
        const id = `filter-provider-${status}${mobile ? "-mobile" : ""}`;
        await openPanel(app, id, "group-0-option-0");
        const root = `id:${id}-labels-${mobile ? "section" : "heading"}`;
        expect(app.shows(root)).toBe(status !== "unsupported");
        for (const notice of ["loading", "empty", "error"]) {
          expect(app.shows(`id:${id}-labels-${notice}`)).toBe(status === notice);
        }
        if (status === "empty") expect(app.texts()).toContain(t("references.picker.filter.labels.none"));
        if (status === "error") {
          expect(app.accessibility(`id:${id}-labels-error`)?.role).toBe("alert");
          expect(app.texts()).toContain(t("references.picker.filter.labels.failed"));
          expect(app.texts()).toContain(referenceFilterLabelError);
        }
        if (status === "error" || status === "ready") expect(app.shows(`id:${id}-labels-choice-wontfix`)).toBe(true);
        if (status === "ready") {
          await app.press(`id:${id}-labels-choice-bug`);
          expect(probeCount(app, `${id}:labels:wontfix,bug`)).toBe(1);
        }
        await app.keyboard.press("escape");
        await menuCloses(app, id, mobile ? "sheet" : "group-0-option-0");
      }
    });
  }

  test("absent provider choices hide Labels, while a local empty section shows the empty status", async () => {
    const app = await openFixture();
    await openPanel(app, "filter-provider", "group-0-option-0");
    expect(app.shows("id:filter-provider-labels-heading")).toBe(false);
    await app.keyboard.press("escape");
    await menuCloses(app, "filter-provider", "group-0-option-0");
    await openPanel(app, "filter-labels-empty", "labels-toggle");
    await app.press("id:filter-labels-empty-labels-toggle");
    await app.waitFor("id:filter-labels-empty-labels-empty");
    expect(app.texts()).toContain(t("references.picker.filter.labels.none"));
  });

  test("the mobile sheet is named, its enabled rows stay open, and its Close button dismisses it", async () => {
    const app = await openFixture();
    await openPanel(app, "filter-mobile", "group-0-option-1");
    expect(app.accessibility("id:filter-mobile-sheet")).toMatchObject({ role: "dialog", label: "Filters" });
    expect(app.accessibility("id:filter-mobile-group-0-option-1")).toMatchObject({ role: "button", name: "Closed", disabled: false });
    await app.press("id:filter-mobile-group-0-option-1");
    expect(probeCount(app, "filter-mobile:group-0:closed")).toBe(1);
    expect(app.accessibility("id:filter-mobile-clear-all")).toMatchObject({ role: "button", name: clearAll, disabled: false });
    await app.press("id:filter-mobile-clear-all");
    expect(probeCount(app, "filter-mobile:clear-all")).toBe(1);
    expect(app.accessibility("id:panel-close")).toMatchObject({ role: "button", label: t("dialog.common.actions.close"), disabled: false });
    await app.press("id:panel-close");
    await app.waitFor("id:filter-mobile-sheet", { state: "gone" });
    await openPanel(app, "filter-mobile-icon", "group-0-option-1");
    const taken = "id:filter-mobile-icon-group-0-option-1";
    expect(app.accessibility(taken)).toMatchObject({ role: "button", name: "Closed", disabled: true });
    await expect(app.press(taken)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "filter-mobile-icon:group-0:closed")).toBe(0);
  });
});

/** The desktop menu's test ID sits on its trigger, so the menu is gone when nothing in it is left. */
function menuCloses(app: App, id: string, part: string) {
  return app.waitUntil(() => app.count(`id:${id}-${part}`) === 0);
}
