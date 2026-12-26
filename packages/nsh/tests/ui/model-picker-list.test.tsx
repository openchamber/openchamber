import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { modelPickerListStates } from "../../src/ui/model-picker-list.states";
import reactDark from "../../units/model-picker-list/react.dark.layout.json";
import reactLight from "../../units/model-picker-list/react.light.layout.json";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";
import { expectReactText } from "../helpers/react-text";

const unit = "model-picker-list";
const row = (state: string, section: string, provider: string, model: string) => `id:model-picker-list-${state}-row-${section}-${provider}-${model}`;
const header = (state: string, key: string) => `id:model-picker-list-${state}-header-${key}`;
const one = (state: string) => openUnit(unit, {}, { state: `model-picker-list-${state}` });

const shownRows = (app: App, state: string) => {
  const ids: string[] = [];
  for (const candidate of modelPickerListStates.find(({ id }) => id === `model-picker-list-${state}`)?.props.providers ?? []) {
    for (const model of candidate.models) if (app.count(row(state, "provider", candidate.id, model.id)) > 0) ids.push(`${candidate.id}/${model.id}`);
  }
  return ids;
};

describe("ModelPickerList", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part React tags has React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      let compared = 0;
      for (const node of react.nodes) {
        if (!node.testID?.startsWith("model-picker-list-")) continue;
        compared++;
        expect({ id: node.testID, shown: app.count(`id:${node.testID}`) }).toEqual({ id: node.testID, shown: 1 });
        if (node.testID.endsWith("-frame") || node.testID.endsWith("-search")) continue;
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          id: node.testID,
          height: node.bounds.height,
          fill: node.background,
        });
      }
      expect(compared).toBeGreaterThan(modelPickerListStates.length * 3);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    // React keeps its rows in an order of their own in the page and places them by position, so a whole frame joins them differently.
    for (const node of reactLight.nodes) if (node.text && !node.testID.endsWith("-frame")) expectReactText(texts, node.text);
  });
});

describe("rows and sections", () => {
  test("favorites, recents, then providers in order, each model once per section", async () => {
    const app = await one("base");
    expect(app.shows(header("base", "favorites"))).toBe(true);
    expect(app.shows(row("base", "fav", "openai", "gpt-6"))).toBe(true);
    expect(app.shows(row("base", "fav", "anthropic", "claude-sonnet"))).toBe(true);
    expect(app.shows(row("base", "recent", "anthropic", "claude-haiku"))).toBe(true);
    expect(shownRows(app, "base")).toEqual(["anthropic/claude-sonnet", "anthropic/claude-haiku", "openai/gpt-6", "openai/gpt-6-mini", "openai/o-research"]);
    const favorites = app.layout(header("base", "favorites"))!;
    const recent = app.layout(header("base", "recent"))!;
    const anthropic = app.layout(header("base", "provider-anthropic"))!;
    expect(favorites.y).toBeLessThan(recent.y);
    expect(recent.y).toBeLessThan(anthropic.y);
  });

  test("a search keeps only matching models and drops sections that end up empty", async () => {
    const app = await one("search");
    expect(shownRows(app, "search")).toEqual(["openai/gpt-6", "openai/gpt-6-mini"]);
    expect(app.count(header("search", "provider-anthropic"))).toBe(0);
    expect(app.count(header("search", "recent"))).toBe(0);
  });

  test("nothing matching says so, and the list hugs the message as React's measured row does", async () => {
    const app = await one("empty");
    expect(app.texts()).toContain("No models found");
    expect(app.count("role:option")).toBe(0);
    const list = app.layout("id:model-picker-list-empty-list");
    const message = app.layout("id:model-picker-list-empty-no-results");
    expect(list?.height).toBe(message?.height);
  });

  test("hidden models and providers outside the allowed list are left out", async () => {
    const app = await one("filtered");
    expect(shownRows(app, "filtered")).toEqual(["openai/gpt-6", "openai/gpt-6-mini"]);
  });

  test("providers start folded except the one holding the selected model, and a header unfolds its section", async () => {
    const app = await one("collapsed");
    expect(shownRows(app, "collapsed")).toEqual(["anthropic/claude-sonnet", "anthropic/claude-haiku"]);
    expect(app.accessibility(header("collapsed", "provider-openai"))?.expanded).toBe(false);
    expect(app.accessibility(header("collapsed", "provider-anthropic"))?.expanded).toBe(true);
    await app.press(header("collapsed", "provider-openai"));
    expect(shownRows(app, "collapsed")).toContain("openai/gpt-6");
    expect(app.accessibility(header("collapsed", "provider-openai"))?.expanded).toBe(true);
  });

  test("a header folds its section and a second press unfolds it", async () => {
    const app = await one("base");
    await app.press(header("base", "provider-openai"));
    expect(shownRows(app, "base")).toEqual(["anthropic/claude-sonnet", "anthropic/claude-haiku"]);
    await app.press(header("base", "provider-openai"));
    expect(shownRows(app, "base")).toContain("openai/o-research");
  });
});

describe("spaces", () => {
  test("a space lists only its providers, favorites and recents included, and ends with Grant access", async () => {
    const app = await one("space");
    expect(shownRows(app, "space")).toEqual(["anthropic/claude-sonnet", "anthropic/claude-haiku"]);
    expect(app.count(row("space", "fav", "openai", "gpt-6"))).toBe(0);
    expect(app.shows(row("space", "fav", "anthropic", "claude-sonnet"))).toBe(true);
    expect(app.count(row("space", "leading", "openchamber-auto", "auto"))).toBe(0);
    expect(app.accessibility("id:model-picker-list-space-trailing-action")).toMatchObject({ role: "option", name: "Grant access" });
    await app.press("id:model-picker-list-space-trailing-action");
    expect(probeCount(app, "model-picker-list-space:give-access")).toBe(1);
  });

  test("a space without access shows its own empty text and only Grant access", async () => {
    const app = await one("space-empty");
    expect(app.texts()).toContain("This space has no access to any model");
    expect(app.texts()).not.toContain("No models found");
    expect(app.count("role:option")).toBe(1);
  });
});

describe("selection", () => {
  test("a press selects the model and marks it", async () => {
    const app = await one("base");
    await app.press(row("base", "provider", "anthropic", "claude-haiku"));
    expect(probeCount(app, "model-picker-list-base:select:anthropic:claude-haiku")).toBe(1);
    expect(app.accessibility(row("base", "provider", "anthropic", "claude-haiku"))?.selected).toBe(true);
    expect(app.accessibility(row("base", "provider", "openai", "gpt-6-mini"))?.selected).toBe(false);
  });

  test("a disabled list dims its rows and selects nothing", async () => {
    const app = await one("disabled");
    await pressDisabled(app, row("disabled", "provider", "openai", "gpt-6"));
    expect(probeCount(app, "model-picker-list-disabled:select:openai:gpt-6")).toBe(0);
    expect(app.accessibility(row("disabled", "provider", "openai", "gpt-6"))?.disabled).toBe(true);
    const opacity = app.viewStyle(row("disabled", "provider", "openai", "gpt-6"))?.effectiveOpacity ?? Number.NaN;
    expect(Math.abs(opacity - 0.6)).toBeLessThan(0.001);
  });

  test("Not selected clears the model and shows its check while nothing is selected", async () => {
    const app = await one("not-selected");
    await app.press(row("not-selected", "provider", "openai", "gpt-6"));
    await app.press("id:model-picker-list-not-selected-not-selected");
    expect(probeCount(app, "model-picker-list-not-selected:none")).toBe(1);
    expect(app.count("id:model-picker-list-not-selected-footer")).toBe(0);
  });

  test("the leading entry, the leading action and the selection count", async () => {
    const app = await one("leading");
    expect(app.shows(row("leading", "leading", "openchamber-auto", "auto"))).toBe(true);
    await app.press("id:model-picker-list-leading-leading-action");
    expect(probeCount(app, "model-picker-list-leading:leading-action")).toBe(1);
    expect(app.texts()).toContain("x2");
  });

  test("the star toggles a favorite without selecting the row", async () => {
    const app = await one("favorites");
    expect(app.accessibility(`${row("favorites", "provider", "anthropic", "claude-haiku")}-favorite`)?.name).toBe("Add to favorites");
    await app.press(`${row("favorites", "provider", "anthropic", "claude-haiku")}-favorite`);
    expect(probeCount(app, "model-picker-list-favorites:favorite:anthropic:claude-haiku")).toBe(1);
    expect(probeCount(app, "model-picker-list-favorites:select:anthropic:claude-haiku")).toBe(0);
    expect(app.shows(row("favorites", "fav", "anthropic", "claude-haiku"))).toBe(true);
    expect(app.accessibility(`${row("favorites", "fav", "anthropic", "claude-haiku")}-favorite`)?.name).toBe("Remove from favorites");
  });

  test("the search action runs its callback", async () => {
    const app = await one("favorites");
    expect(app.accessibility("id:model-picker-list-favorites-search-action")?.name).toBe("Refresh");
    await app.press("id:model-picker-list-favorites-search-action");
    expect(probeCount(app, "model-picker-list-favorites:search-action")).toBe(1);
  });
});

describe("keyboard", () => {
  test("arrows move the highlight from the selected model and wrap, Enter selects it, Escape asks to close", async () => {
    const app = await one("base");
    await app.keyboard.press("tab");
    await app.keyboard.press("down");
    await app.keyboard.press("return");
    expect(probeCount(app, "model-picker-list-base:select:openai:o-research")).toBe(1);
    await app.keyboard.press("down");
    await app.keyboard.press("return");
    expect(probeCount(app, "model-picker-list-base:select:openai:gpt-6")).toBe(1);
    await app.keyboard.press("up");
    await app.keyboard.press("return");
    expect(probeCount(app, "model-picker-list-base:select:openai:o-research")).toBe(2);
    await app.keyboard.press("escape");
    expect(probeCount(app, "model-picker-list-base:escape")).toBe(1);
  });

  test("Ctrl+N and Ctrl+P move as the arrows do", async () => {
    const app = await one("base");
    await app.keyboard.press("tab");
    await app.keyboard.press("ctrl+p");
    await app.keyboard.press("return");
    expect(probeCount(app, "model-picker-list-base:select:openai:gpt-6")).toBe(1);
    await app.keyboard.press("ctrl+n");
    await app.keyboard.press("return");
    expect(probeCount(app, "model-picker-list-base:select:anthropic:claude-sonnet")).toBe(1);
  });

  test("Enter on the trailing action runs it", async () => {
    const app = await one("space-empty");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(probeCount(app, "model-picker-list-space-empty:give-access")).toBe(1);
  });
});

describe("screen readers and the details card", () => {
  test("the list is a listbox of options named by model, provider and context", async () => {
    const app = await one("base");
    expect(app.accessibility("id:model-picker-list-base-list")).toMatchObject({ role: "listbox", name: "Models" });
    expect(app.accessibility(row("base", "fav", "openai", "gpt-6"))).toMatchObject({ role: "option", name: "GPT 6 OpenAI 400K" });
    expect(app.accessibility(row("base", "provider", "openai", "gpt-6"))).toMatchObject({ role: "option", name: "GPT 6 400K" });
    expect(app.accessibility(row("base", "provider", "openai", "gpt-6-mini"))?.selected).toBe(true);
    expect(app.accessibility(header("base", "favorites"))).toMatchObject({ role: "button", name: "Favorites", expanded: true });
  });

  test("on open the card describes the current model, not the first row", async () => {
    const app = await openUnit(unit, { width: 1100 }, { state: "model-picker-list-card" });
    await app.waitUntil(() => app.texts().includes("Provider"));
    expect(app.shows(`${row("card", "provider", "anthropic", "claude-haiku")}-card-provider`)).toBe(true);
    expect(app.count(`${row("card", "provider", "anthropic", "claude-sonnet")}-card-provider`)).toBe(0);
  });

  test("the details card stays hidden when neither side of the picker fits it", async () => {
    const app = await openUnit(unit, { width: 550 }, { state: "model-picker-list-card" });
    await app.wait(600);
    expect(app.shows("id:model-picker-list-card-search")).toBe(true);
    expect(app.texts()).not.toContain("Provider");
  });

  test("lists without tooltips show no card", async () => {
    const app = await one("base");
    await app.wait(600);
    expect(app.texts()).not.toContain("Provider");
  });
});
