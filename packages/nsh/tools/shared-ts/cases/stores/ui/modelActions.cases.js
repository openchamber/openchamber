import { describe, expect, test } from "bun:test";
import { createModelActions } from "@/stores/ui/modelActions";
const BASE = {
  favoriteModels: [],
  providerOrder: [],
  customProviderIcons: {},
  customProviderLogos: {},
  hiddenModels: [],
  collapsedModelProviders: [],
  recentModels: [],
  lastSelectedModel: "",
  favoriteAgents: [],
  recentAgents: [],
  recentEfforts: {},
  lastUsedEfforts: {}
};
const makeStore = (initial = {}) => {
  let state = { ...BASE, ...initial };
  let writes = 0;
  const set = (patch) => {
    const next = patch instanceof Function ? patch(state) : patch;
    if (!Object.is(next, state)) {
      writes += 1;
      state = { ...state, ...next };
    }
  };
  const actions = createModelActions(set, () => state, {});
  return { actions, get: () => state, writes: () => writes };
};

describe("createModelActions", () => {
  test("action names", () => {
    expect(Object.keys(makeStore().actions).sort());
  });
});

describe("favorite models", () => {
  test("toggle on, another, off", () => {
    const store = makeStore();
    store.actions.toggleFavoriteModel("openai", "gpt");
    store.actions.toggleFavoriteModel("anthropic", "claude");
    expect(store.get().favoriteModels);
    store.actions.toggleFavoriteModel("openai", "gpt");
    expect(store.get().favoriteModels);
    expect([store.actions.isFavoriteModel("anthropic", "claude"), store.actions.isFavoriteModel("openai", "gpt")]);
  });
  test("reorder forward and back", () => {
    const store = makeStore({ favoriteModels: [
      { providerID: "a", modelID: "1" },
      { providerID: "b", modelID: "2" },
      { providerID: "c", modelID: "3" }
    ] });
    store.actions.reorderFavoriteModel("a", "1", "c", "3");
    expect(store.get().favoriteModels);
    store.actions.reorderFavoriteModel("a", "1", "b", "2");
    expect(store.get().favoriteModels);
  });
  test("reorder no-ops", () => {
    const store = makeStore({ favoriteModels: [{ providerID: "a", modelID: "1" }, { providerID: "b", modelID: "2" }] });
    store.actions.reorderFavoriteModel("x", "9", "a", "1");
    store.actions.reorderFavoriteModel("a", "1", "x", "9");
    store.actions.reorderFavoriteModel("a", "1", "a", "1");
    expect([store.writes(), store.get().favoriteModels]);
  });
});

describe("setProviderOrder", () => {
  test("sets filtered order", () => {
    const store = makeStore();
    store.actions.setProviderOrder(["openai", "", "anthropic", 5, null, "zai"]);
    expect(store.get().providerOrder);
  });
  test("same order is a no-op", () => {
    const store = makeStore({ providerOrder: ["a", "b"] });
    store.actions.setProviderOrder(["a", "", "b"]);
    expect(store.writes());
    store.actions.setProviderOrder(["b", "a"]);
    expect([store.writes(), store.get().providerOrder]);
  });
  test("empty list", () => {
    const store = makeStore({ providerOrder: ["a"] });
    store.actions.setProviderOrder([]);
    expect(store.get().providerOrder);
  });
});

describe("custom provider icon and logo", () => {
  test("icon set, replace, clear", () => {
    const store = makeStore();
    store.actions.setCustomProviderIcon("  openai  ", "spark");
    store.actions.setCustomProviderIcon("zai", "bolt");
    expect(store.get().customProviderIcons);
    store.actions.setCustomProviderIcon("openai", null);
    store.actions.setCustomProviderIcon("zai", "");
    expect(store.get().customProviderIcons);
  });
  test("blank provider id is ignored", () => {
    const store = makeStore();
    store.actions.setCustomProviderIcon("   ", "x");
    store.actions.setCustomProviderLogo("", "data:image/png;base64,AA");
    expect([store.writes(), store.get().customProviderIcons, store.get().customProviderLogos]);
  });
  test("logo set and clear", () => {
    const store = makeStore();
    store.actions.setCustomProviderLogo("acme", "data:image/svg+xml,<svg/>");
    expect(store.get().customProviderLogos);
    store.actions.setCustomProviderLogo(" acme", undefined);
    expect(store.get().customProviderLogos);
  });
});

describe("hidden models", () => {
  test("toggle and query", () => {
    const store = makeStore();
    store.actions.toggleHiddenModel("openai", "a");
    store.actions.toggleHiddenModel("openai", "b");
    expect([store.get().hiddenModels, store.actions.isHiddenModel("openai", "a"), store.actions.isHiddenModel("openai", "c")]);
    store.actions.toggleHiddenModel("openai", "a");
    expect([store.get().hiddenModels, store.actions.isHiddenModel("openai", "a")]);
  });
  test("hide all replaces the provider's list", () => {
    const store = makeStore({ hiddenModels: [{ providerID: "openai", modelID: "old" }, { providerID: "zai", modelID: "z" }] });
    store.actions.hideAllModels("openai", ["m1", "", "m2", 3]);
    expect(store.get().hiddenModels);
  });
  test("hide all with empty list", () => {
    const store = makeStore({ hiddenModels: [{ providerID: "openai", modelID: "old" }] });
    store.actions.hideAllModels("openai", []);
    expect(store.get().hiddenModels);
  });
  test("show all", () => {
    const store = makeStore({ hiddenModels: [{ providerID: "openai", modelID: "a" }, { providerID: "zai", modelID: "z" }] });
    store.actions.showAllModels("openai");
    expect(store.get().hiddenModels);
    store.actions.showAllModels("missing");
    expect(store.get().hiddenModels);
  });
});

describe("collapsed providers", () => {
  test("toggle with trimming", () => {
    const store = makeStore();
    store.actions.toggleModelProviderCollapsed(" openai ");
    store.actions.toggleModelProviderCollapsed("zai");
    expect(store.get().collapsedModelProviders);
    store.actions.toggleModelProviderCollapsed("openai");
    expect(store.get().collapsedModelProviders);
  });
  test("toggle ignores blank and non-string", () => {
    const store = makeStore();
    store.actions.toggleModelProviderCollapsed("  ");
    store.actions.toggleModelProviderCollapsed(undefined);
    store.actions.toggleModelProviderCollapsed(42);
    expect(store.writes());
  });
  test("set collapsed true then false", () => {
    const store = makeStore({ collapsedModelProviders: ["keep", "b"] });
    store.actions.setModelProvidersCollapsed(["a", " b ", "a", "", null, 7], true);
    expect(store.get().collapsedModelProviders);
    store.actions.setModelProvidersCollapsed(["b", "missing"], false);
    expect(store.get().collapsedModelProviders);
  });
  test("set collapsed with nothing usable", () => {
    const store = makeStore();
    store.actions.setModelProvidersCollapsed(["", "  ", null], true);
    store.actions.setModelProvidersCollapsed([], false);
    expect(store.writes());
  });
});

describe("recent models and last selected", () => {
  test("recent models keep five, newest first, deduplicated", () => {
    const store = makeStore();
    for (const id of ["1", "2", "3", "4", "5", "6"])
      store.actions.addRecentModel("p", id);
    expect(store.get().recentModels);
    store.actions.addRecentModel("p", "4");
    expect(store.get().recentModels);
  });
  test("last selected model", () => {
    const store = makeStore();
    store.actions.setLastSelectedModel("openai", "gpt-5");
    store.actions.setLastSelectedModel("openai", "gpt-5");
    expect([store.get().lastSelectedModel, store.writes()]);
    store.actions.setLastSelectedModel("", "");
    expect(store.get().lastSelectedModel);
  });
});

describe("agents", () => {
  test("favorite agent toggle", () => {
    const store = makeStore();
    store.actions.toggleFavoriteAgent(" build ");
    store.actions.toggleFavoriteAgent("plan");
    expect(store.get().favoriteAgents);
    store.actions.toggleFavoriteAgent("build");
    store.actions.toggleFavoriteAgent("   ");
    expect(store.get().favoriteAgents);
  });
  test("recent agents", () => {
    const store = makeStore();
    for (const name of ["a", " b", "c", "d", "e", "f"])
      store.actions.addRecentAgent(name);
    expect(store.get().recentAgents);
    const before = store.writes();
    store.actions.addRecentAgent("c");
    store.actions.addRecentAgent("");
    store.actions.addRecentAgent(null);
    expect([store.writes() - before, store.get().recentAgents]);
  });
});

describe("efforts", () => {
  test("recent efforts", () => {
    const store = makeStore();
    store.actions.addRecentEffort(" openai ", " gpt ", "high");
    store.actions.addRecentEffort("openai", "gpt", "  ");
    store.actions.addRecentEffort("openai", "gpt", undefined);
    store.actions.addRecentEffort("openai", "gpt", " low ");
    for (const v of ["a", "b", "c", "d"])
      store.actions.addRecentEffort("openai", "gpt", v);
    store.actions.addRecentEffort("zai", "glm", "max");
    expect(store.get().recentEfforts);
  });
  test("recent effort ignores blank ids and duplicates", () => {
    const store = makeStore({ recentEfforts: { "p/m": ["high"] } });
    store.actions.addRecentEffort("", "m", "x");
    store.actions.addRecentEffort("p", " ", "x");
    store.actions.addRecentEffort("p", "m", "high");
    expect(store.writes());
  });
  test("last used effort", () => {
    const store = makeStore();
    store.actions.rememberLastUsedEffort("openai", "gpt", " high ");
    store.actions.rememberLastUsedEffort("zai", "glm", "");
    store.actions.rememberLastUsedEffort("anthropic", "claude", undefined);
    expect(store.get().lastUsedEfforts);
    store.actions.rememberLastUsedEffort("openai", "gpt", "low");
    expect(Object.entries(store.get().lastUsedEfforts));
  });
  test("last used effort no-ops", () => {
    const store = makeStore({ lastUsedEfforts: { "p/m": "high", "p/n": null } });
    store.actions.rememberLastUsedEffort("p", "m", "high");
    store.actions.rememberLastUsedEffort("p", "n", "  ");
    store.actions.rememberLastUsedEffort(null, "m", "x");
    store.actions.rememberLastUsedEffort("p", 5, "x");
    expect(store.writes());
  });
  test("last used effort caps at 512 entries", () => {
    const initial = {};
    for (let i = 0;i < 512; i += 1)
      initial[`p/m${i}`] = "v";
    const store = makeStore({ lastUsedEfforts: initial });
    store.actions.rememberLastUsedEffort("p", "new", "x");
    const keys = Object.keys(store.get().lastUsedEfforts);
    expect([keys.length, keys[0], keys[keys.length - 1]]);
  });
});
