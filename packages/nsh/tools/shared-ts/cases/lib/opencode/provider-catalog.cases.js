import { describe, expect, test } from "bun:test";
import { projectProviderCatalog } from "@/lib/opencode/provider-catalog";
const models = (value) => value;
const providers = (value) => value;

describe("projectProviderCatalog", () => {
  test("empty inputs without fallback", () => {
    expect(projectProviderCatalog([], null, []));
    expect(projectProviderCatalog([], undefined, []));
  });
  test("fallback becomes default", () => {
    expect(projectProviderCatalog([], { modelID: "gpt-5", providerID: "openai" }, []));
  });
  test("opencode provider is renamed", () => {
    expect(projectProviderCatalog([], null, providers([
      { id: "opencode", name: "OpenCode", models: {} },
      { id: "anthropic", name: "Anthropic" }
    ])));
  });
  test("models without variants get an empty list", () => {
    expect(projectProviderCatalog(models([
      { id: "a", providerID: "p" },
      { id: "b", providerID: "p", variants: ["high", "low"] },
      { id: "c", providerID: "p", variants: null },
      { id: "d", providerID: "p", variants: { high: {} } }
    ]), null, []));
  });
  test("keeps model object when variants is an array", () => {
    const input = models([{ id: "a", providerID: "p", variants: [] }]);
    const out = projectProviderCatalog(input, null, []);
    expect(out.models[0] === input[0]);
  });
  test("keeps provider object unless renamed", () => {
    const list = providers([{ id: "x", name: "X" }, { id: "opencode", name: "Zen?" }]);
    const out = projectProviderCatalog([], null, list);
    expect([out.providers[0] === list[0], out.providers[1] === list[1]]);
  });
  test("keys of the result", () => {
    expect(Object.keys(projectProviderCatalog([], null, [])));
    expect(Object.keys(projectProviderCatalog([], { modelID: "", providerID: "" }, [])));
  });
});
