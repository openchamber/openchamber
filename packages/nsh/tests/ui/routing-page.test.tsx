import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import type { RoutingConfig } from "@/lib/routing/routingApi";

import { PROBE_KEY } from "../../harness/probe";
import { t } from "../../src/lib/i18n";
import {
  routingBuiltins, routingConfig, routingDefaultFallback, routingNoFallback, routingPageStates,
} from "../../src/ui/routing-page.states";
import steps from "../../units/routing-page/interactions.json";
import reactDark from "../../units/routing-page/react.dark.layout.json";
import reactLight from "../../units/routing-page/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

type RoutingReference = { nodes: (ReferenceDump["nodes"][number] & { text: string | null })[] };

const page = "routing-wide";
const part = (name: string) => `id:${page}-${name}`;
const add = part("add-category");
const newCategory = part("new-category");
const open = () => openUnit("routing-page", { clock: {}, height: 4500 });

const play = async (app: App, id: string) => {
  const interaction = steps.find((step) => step.id === id);
  if (!interaction) throw new Error(`Unknown routing interaction: ${id}`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("type" in step && step.type) await app.type(`id:${step.type}`, step.text);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    else throw new Error(`Use Tab from an adjacent control to test focus in ${id}`);
  }
};

const saves = (app: App): RoutingConfig[] => {
  const prefix = `${page}-saved:`;
  return (app.storage()[PROBE_KEY] ?? "").split("\n")
    .filter((line) => line.startsWith(prefix))
    .map((line) => JSON.parse(line.slice(prefix.length)));
};

const saved = async (app: App, count = 1) => {
  await app.waitUntil(() => saves(app).length === count);
  expect(probeCount(app, `${page}-save`)).toBe(count);
  return saves(app)[count - 1];
};

describe("RoutingPage", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`has the React heights, fills and text in every base frame (${scheme})`, async () => {
      const app = await openUnit("routing-page", { colorScheme: scheme, height: 4500 });
      // The page scrolls inside a frame of the fixture's own height, so those two have none to compare.
      const ids = routingPageStates.flatMap(({ id }) => [
        `${id}-readiness`, `${id}-categories`, `${id}-add-category`,
        ...routingConfig.categories.map((_, index) => `${id}-category-${index}`),
      ]);
      const reference: RoutingReference = react;
      const nodes = reference.nodes.filter((node) => ids.includes(node.testID));
      expect(nodes.map((node) => node.testID).sort()).toEqual(ids.sort());
      expectReferenceBoxes(app, { nodes });
      const readiness = reference.nodes.find((node) => node.testID === `${page}-readiness`);
      expect(readiness?.text).toBe(t("settings.routing.status.ready"));
      const texts = app.texts();
      for (const id of [
        `${page}-readiness`, `${page}-add-category`, `${page}-restore-0`,
        ...routingConfig.categories.flatMap((_, index) => [`${page}-category-${index}-title`, `${page}-category-${index}-summary`]),
      ]) {
        const text = reference.nodes.find((node) => node.testID === id)?.text;
        expect(text).toBeTruthy();
        expect(texts).toContain(text);
      }
      await play(app, "routing-wide-category-hover");
      expectReactBox({ id: `${page}-category-0-toggle`, hover: app.viewStyle(part("category-0-toggle"))?.backgroundColor ?? null }, {
        id: `${page}-category-0-toggle`, hover: referenceState(reference, `${page}-category-0-toggle`, "hover"),
      });
    });
  }

  test("loading and a missing config leave no controls; an unavailable server and load errors explain why", async () => {
    const app = await open();
    expect(probeCount(app, `${page}-load`)).toBe(1);
    for (const id of ["loading", "no-config", "unavailable", "load-error"]) {
      await play(app, `routing-${id}`);
      expect(app.count(`id:${page}`)).toBe(1);
      expect(app.count(part("categories"))).toBe(0);
    }
    const message = t("settings.routing.loadError", { error: "Fixture server did not respond." });
    expect(app.texts()).toContain(message);
    await play(app, "routing-unavailable");
    expect(app.texts()).toContain(t("settings.routing.unavailable"));
    await play(app, "routing-stale-error");
    expect(app.texts()).toContain(message);
    expect(app.texts()).toContain(t("settings.routing.status.ready"));
    expect(app.count(part("categories"))).toBe(1);
  });

  test("readiness, optional cache checkbox, empty categories, name fallback and obsolete variants", async () => {
    const app = await open();
    expect(app.texts()).toContain("gpt-5-mini / high");
    expect(app.texts()).toContain(`${t("settings.routing.model.useFallback")} · build`);
    for (const [scenario, key] of [
      ["disabled", "settings.routing.status.disabled"],
      ["no-fallback", "settings.routing.status.noFallback"],
      ["too-few", "settings.routing.status.tooFewCategories"],
      ["empty", "settings.routing.status.tooFewCategories"],
      ["not-ready", "settings.routing.status.notReady"],
    ] as const) {
      await play(app, `routing-${scenario}`);
      expect(app.texts()).toContain(t(key));
      expect(app.count(part("preserve-cache"))).toBe(scenario === "disabled" ? 0 : 1);
      if (scenario === "empty") expect(app.count(part("category-0"))).toBe(0);
      if (scenario === "not-ready") expect(app.count(part("restore-0"))).toBe(0);
    }
    await play(app, "routing-unknown-variant");
    expect(app.accessibility(part("category-0-toggle"))?.name).toBe("quick-question gpt-5-mini");
    await play(app, "routing-translated");
    expect(app.texts()).toContain("Категорії");
  });

  test("a disclosure keeps its name and keyboard focus when it changes expansion", async () => {
    const app = await open();
    const toggle = part("category-0-toggle");
    expect(app.accessibility(toggle)).toMatchObject({ role: "button", name: "Quick question gpt-5-mini / high", expanded: false });
    await play(app, "routing-wide-category-open");
    expect(app.accessibility(toggle)?.expanded).toBe(true);
    await app.type(part("category-0-name"), "");
    await app.keyboard.press("shift+tab");
    expect(app.accessibility(part("category-0-enabled"))).toMatchObject({
      role: "switch", name: t("settings.routing.category.enabledAria", { name: "Quick question" }), checked: "true",
    });
    await app.keyboard.press("shift+tab");
    await app.keyboard.press("space");
    expect(app.accessibility(toggle)?.expanded).toBe(false);
    expect(app.count(part("category-0-details"))).toBe(0);
    await app.keyboard.press("enter");
    expect(app.accessibility(toggle)?.expanded).toBe(true);
    expect(saves(app)).toEqual([]);
  });

  test("disabled categories can still be opened, and custom categories have no Reset", async () => {
    const app = await open();
    await play(app, "routing-narrow-custom-open");
    expect(app.count("id:routing-narrow-category-2-reset")).toBe(0);
    await play(app, "routing-rtl-disabled-open");
    expect(app.accessibility("id:routing-rtl-category-1-enabled")).toMatchObject({ role: "switch", checked: "false" });
    expect(app.enabled("id:routing-rtl-category-1-enabled")).toBe(true);
    expect(app.value("id:routing-rtl-category-1-name")).toBe("Coding");
  });

  test("enable, cache and category switches write just their own flag", async () => {
    const app = await open();
    expect(app.accessibility(part("enabled"))?.role).toBe("button");
    expect(app.accessibility(part("preserve-cache"))?.role).toBe("button");
    await app.press(part("enabled"));
    expect(await saved(app)).toEqual({ ...routingConfig, enabled: false });
    await app.press(part("preserve-cache"));
    expect(await saved(app, 2)).toEqual({ ...routingConfig, enabled: false, preserveCache: false });
    await app.press(part("category-1-enabled"));
    expect(app.accessibility(part("category-1-enabled"))?.checked).toBe("true");
    expect((await saved(app, 3)).categories.map(({ enabled }) => enabled)).toEqual([true, true, true]);
  });

  test("the keyboard stays where it is through an edit and its save", async () => {
    const app = await open();
    await play(app, "routing-wide-category-open");
    await app.type(part("category-0-name"), "");
    await app.keyboard.press("a");
    await saved(app);
    await app.keyboard.press("b");
    expect(app.value(part("category-0-name"))).toBe("Quick questionab");
    expect((await saved(app, 2)).categories[0].name).toBe("Quick questionab");
    await app.keyboard.press("shift+tab");
    await app.keyboard.press("space");
    await saved(app, 3);
    await app.keyboard.press("space");
    expect((await saved(app, 4)).categories[0].enabled).toBe(true);
  });

  test("a name stops at its limit in the field too", async () => {
    const app = await open();
    await play(app, "routing-wide-category-open");
    await app.type(part("category-0-name"), "x".repeat(70));
    const { name } = (await saved(app)).categories[0];
    expect(name).toHaveLength(60);
    expect(app.value(part("category-0-name"))).toBe(name);
  });

  test("an emoji that does not fit a name is left out whole", async () => {
    const app = await open();
    await play(app, "routing-wide-category-open");
    const field = part("category-0-name");
    const full = (app.value(field) ?? "").padEnd(59, "x");
    await app.type(field, `${full.slice((app.value(field) ?? "").length)}😀`);
    expect((await saved(app)).categories[0].name).toBe(full);
    expect(app.value(field)).toBe(full);
  });

  test("Tab reaches the category switch before its fields and Space toggles only that category", async () => {
    const app = await open();
    await play(app, "routing-wide-category-open");
    await app.type(part("category-0-name"), "");
    await app.keyboard.press("shift+tab");
    await app.keyboard.press("space");
    expect(app.accessibility(part("category-0-enabled"))?.checked).toBe("false");
    expect(app.accessibility(part("category-0-toggle"))?.expanded).toBe(true);
    expect((await saved(app)).categories[0]).toEqual({ ...routingConfig.categories[0], enabled: false });
  });

  test("edits save once with the latest name and multiline description, and Reset restores the full built-in", async () => {
    const app = await open();
    await play(app, "routing-category-edit");
    expect(app.accessibility(`label:${t("settings.routing.category.name")}`)?.name).toBe(t("settings.routing.category.name"));
    expect(app.accessibility(part("category-0-description-field"))?.name).toBe(t("settings.routing.category.description"));
    expect(app.accessibility(part("category-0-description-resize"))?.name).toBe(t("textarea.resizeHandleAria"));
    expect((await saved(app)).categories[0]).toEqual({
      ...routingConfig.categories[0], name: "Quick question edited", description: "Edited instructions.\nDetails",
    });
    expect(app.accessibility(part("category-0-reset"))).toMatchObject({ role: "button", name: t("settings.routing.category.reset") });
    await app.press(part("category-0-reset"));
    expect((await saved(app, 2)).categories[0]).toEqual({
      ...routingBuiltins[0], builtin: true, enabled: true, agent: null, model: null, variant: null,
    });
  });

  test("Remove makes its built-in restorable, and keyboard Restore appends the original values", async () => {
    const app = await open();
    await play(app, "routing-wide-category-open");
    expect(app.accessibility(part("category-0-remove"))).toMatchObject({ role: "button", name: t("settings.routing.category.remove") });
    await app.press(part("category-0-remove"));
    expect((await saved(app)).categories).toEqual(routingConfig.categories.slice(1));
    const restore = part("restore-1");
    expect(app.accessibility(restore)).toMatchObject({ role: "button", name: t("settings.routing.category.restore", { name: "Planning" }) });
    await app.type(newCategory, " ");
    await app.keyboard.press("shift+tab");
    await app.keyboard.press("enter");
    expect((await saved(app, 2)).categories.at(-1)).toEqual({
      ...routingBuiltins[2], builtin: true, enabled: true, agent: null, model: null, variant: null,
    });
  });

  test("Add is disabled for whitespace, and Enter adds, expands and saves a category with a unique id", async () => {
    const app = await open();
    expect(app.accessibility(add)).toMatchObject({ role: "button", name: t("settings.routing.categories.add"), disabled: true });
    expect(app.accessibility(`${newCategory} >> label:${t("settings.routing.categories.addLabel")}`)?.name).toBe(t("settings.routing.categories.addLabel"));
    await play(app, "routing-add-disabled");
    await expect(app.press(add)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(saves(app)).toEqual([]);
    await app.clear(newCategory);
    await play(app, "routing-add-enter");
    expect(app.value(newCategory)).toBe("");
    expect(app.value(part("category-3-name"))).toBe("Quick question");
    expect(app.enabled(add)).toBe(false);
    expect((await saved(app)).categories.at(-1)).toEqual({
      id: "quick-question-2", builtin: false, enabled: true, name: "Quick question", description: "", model: null, variant: null, agent: null,
    });
  });

  test("Add takes either a press or Tab then Space, trims the name and writes once", async () => {
    for (const id of ["routing-add-press", "routing-add-tab"]) {
      const app = await open();
      await app.type(newCategory, "  ");
      await play(app, id);
      expect((await saved(app)).categories.at(-1)).toMatchObject({ name: "Docs", id: "docs", enabled: true });
    }
  });

  test("prefills an empty fallback on the first load, and a stored fallback disarms prefill", async () => {
    const app = await open();
    await play(app, "routing-stored-fallback-cleared");
    expect(app.texts()).toContain(t("settings.routing.status.noFallback"));
    await app.wait(600);
    expect(saves(app)).toEqual([]);
    await play(app, "routing-prefilled");
    expect(app.accessibility(part("fallback-trigger"))?.name).toBe("big-pickle");
    expect(await saved(app)).toEqual({ ...routingNoFallback, fallback: routingDefaultFallback });
  });

  test("choosing no fallback before the default arrives keeps it empty until a fresh mount", async () => {
    const app = await open();
    await play(app, "routing-no-fallback");
    const fallback = part("fallback-trigger");
    expect(app.accessibility(fallback)).toMatchObject({ role: "button", name: t("settings.routing.model.placeholder") });
    await app.press(part("category-0-toggle"));
    await app.type(part("category-0-name"), "");
    for (let step = 0; step < 3; step++) await app.keyboard.press("shift+tab");
    await app.keyboard.press("enter");
    expect(app.accessibility(fallback)?.expanded).toBe(true);
    await app.keyboard.press("escape");
    expect(app.accessibility(fallback)?.expanded).toBe(false);
    await app.wait(300);
    await app.keyboard.press("enter");
    await app.press(`role:menu >> text:${t("settings.routing.model.placeholder")}`);
    expect(await saved(app)).toEqual(routingNoFallback);
    await app.press("id:routing-default-arrives");
    await app.wait(600);
    expect(saves(app)).toEqual([routingNoFallback]);
    await play(app, "routing-prefilled");
    expect((await saved(app, 2)).fallback).toEqual(routingDefaultFallback);
  });

  test("a category can choose a primary agent and a model; changing the model clears the old variant", async () => {
    const app = await open();
    await play(app, "routing-wide-category-open");
    const agent = part("category-0-agent");
    const model = part("category-0-model-trigger");
    expect(app.accessibility(agent)).toMatchObject({ role: "button", name: t("settings.commands.agentSelector.notSelected") });
    expect(app.accessibility(model)).toMatchObject({ role: "button", name: "gpt-5-mini" });
    await app.press(agent);
    expect(app.count("text:Helper")).toBe(0);
    await app.press(`role:menuitem[${t("agents.builtin.build")}]`);
    expect((await saved(app)).categories[0].agent).toBe("build");
    await app.press(model);
    await app.press("role:menu >> text:claude-sonnet");
    expect((await saved(app, 2)).categories[0]).toMatchObject({
      agent: "build", model: { providerID: "anthropic", modelID: "claude-sonnet" }, variant: null,
    });
  });

  test("a pending or failed save shows the matching React status and leaves the edit visible", async () => {
    for (const [id, key] of [
      ["routing-saving", "settings.common.actions.saving"],
      ["routing-save-error", "settings.common.status.saveFailed"],
    ] as const) {
      const app = await open();
      await play(app, id);
      expect(app.texts()).toContain(t(key));
      expect(app.texts()).toContain(t("settings.routing.status.disabled"));
      expect((await saved(app)).enabled).toBe(false);
    }
  });
});
