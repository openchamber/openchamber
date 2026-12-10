import { describe, expect, test } from "bun:test";
import { createEmptyDirectoryScopedConfig, hasLiveCatalog } from "@/stores/config/directorySnapshots";
const stateOf = (directoryScoped) => ({ directoryScoped });

describe("hasLiveCatalog", () => {
  test("missing directory", () => {
    expect(hasLiveCatalog(stateOf({}), "/repo"));
  });
  test("providers loaded", () => {
    expect(hasLiveCatalog(stateOf({ "/repo": { providersLoaded: true } }), "/repo"));
  });
  test("providers not loaded", () => {
    expect(hasLiveCatalog(stateOf({ "/repo": { providersLoaded: false } }), "/repo"));
  });
  test("flag absent", () => {
    expect(hasLiveCatalog(stateOf({ "/repo": {} }), "/repo"));
  });
  test("truthy non-boolean flag", () => {
    expect(hasLiveCatalog(stateOf({ "/repo": { providersLoaded: 1 } }), "/repo"));
  });
  test("other directory loaded", () => {
    expect(hasLiveCatalog(stateOf({ "/other": { providersLoaded: true } }), "/repo"));
  });
  test("windows key", () => {
    expect(hasLiveCatalog(stateOf({ "C:\\repo": { providersLoaded: true } }), "C:\\repo"));
  });
});

describe("createEmptyDirectoryScopedConfig", () => {
  test("no arguments", () => {
    expect(createEmptyDirectoryScopedConfig());
  });
  test("with providers and agents", () => {
    const providers = [{ id: "openai", name: "OpenAI", models: [] }];
    const agents = [{ name: "build", mode: "primary" }];
    const config = createEmptyDirectoryScopedConfig(providers, agents);
    expect(config);
    expect([config.providers === providers, config.agents === agents]);
  });
  test("fresh objects per call", () => {
    const a = createEmptyDirectoryScopedConfig();
    const b = createEmptyDirectoryScopedConfig();
    expect([a === b, a.providers === b.providers, a.agentModelSelections === b.agentModelSelections]);
  });
});
