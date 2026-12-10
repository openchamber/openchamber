import { describe, expect, test } from "bun:test";
import {
  BUILT_IN_CONTEXT_PANEL_MODES,
  isContextPanelMode,
  isPluginContextPanelMode,
  pluginIdFromMode,
  pluginModeFromId
} from "@/lib/surfaces/modes";
const modes = [
  "diff",
  "pages",
  "chat",
  "Diff",
  "",
  "plugin:",
  "plugin:abc",
  "plugin:a-1",
  "plugin:1a",
  "plugin:A",
  "plugin:a_b",
  "plugin:a b",
  `plugin:abc
`,
  "plugin:ab-",
  "plugin:тест",
  "plugins:abc",
  "xplugin:abc"
];

describe("BUILT_IN_CONTEXT_PANEL_MODES", () => {
  test("list", () => {
    expect(BUILT_IN_CONTEXT_PANEL_MODES);
  });
});

describe("isPluginContextPanelMode", () => {
  test("modes", () => {
    expect(modes.map(isPluginContextPanelMode));
  });
});

describe("isContextPanelMode", () => {
  test("modes", () => {
    expect(modes.map(isContextPanelMode));
  });
  test("every built-in mode", () => {
    expect(BUILT_IN_CONTEXT_PANEL_MODES.map(isContextPanelMode));
  });
});

describe("plugin ids", () => {
  test("pluginModeFromId", () => {
    expect(["abc", "", "Upper", "a:b"].map(pluginModeFromId));
  });
  test("pluginIdFromMode", () => {
    expect([pluginIdFromMode("plugin:abc"), pluginIdFromMode("plugin:"), pluginIdFromMode("plugin:a:b")]);
  });
  test("round trip", () => {
    expect(pluginIdFromMode(pluginModeFromId("my-plugin")));
  });
});
