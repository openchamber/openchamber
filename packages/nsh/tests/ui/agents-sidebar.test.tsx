import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { t } from "../../src/lib/i18n";
import { AGENTS_SIDEBAR_DIR, agentsSidebarStates } from "../../src/ui/agents-sidebar.states";
import reactDark from "../../units/agents-sidebar/react.dark.layout.json";
import reactLight from "../../units/agents-sidebar/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReactTexts, inCapitals } from "../helpers/react-text";

const open = (state: string) => openUnit("agents-sidebar", {}, { state });

describe("AgentsSidebar", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the mixed sidebar matches React in ${scheme}`, async () => {
      const app = await openUnit("agents-sidebar", { colorScheme: scheme });
      for (const id of ["agents-mixed", "agents-mixed-header", "agents-mixed-create", "agents-mixed-agent-build", "agents-mixed-agent-review", "agents-mixed-enable-older"]) {
        const node = react.nodes.find((entry: { testID: string | null }) => entry.testID === id);
        if (!node) throw new Error(`Missing React measurement for ${id}`);
        expectReactBox({ id: node?.testID, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id: node?.testID, height: node.bounds.height, fill: node.background });
      }
      expectReactTexts(app, inCapitals(react.nodes, ["Built-in agents", "Custom agents", "Delivery", "Disabled"]));
    });
  }

  test("each state draws, including empty, no matches and disabled-only", async () => {
    for (const state of agentsSidebarStates) {
      const app = await open(state.id);
      expect(app.count(`id:${state.id}`)).toBe(1);
      if (state.id === "agents-disabled-only") expect(app.count(`id:${state.id}-enable-older`)).toBe(1);
      if (state.id === "agents-no-matches") expect(app.texts()).toContain(t("settings.common.sidebar.noMatches", { query: "absent" }));
    }
  });

  test("search matches the description and Escape restores the agent rows", async () => {
    const app = await open("agents-mixed");
    await app.type(`label:${t("settings.common.sidebar.searchPlaceholder")}`, "current diff");
    expect(app.count("id:agents-mixed-agent-review-select")).toBe(1);
    expect(app.count("id:agents-mixed-agent-docs-select")).toBe(0);
    await app.keyboard.press("escape");
    expect(app.count("id:agents-mixed-agent-docs-select")).toBe(1);
  });

  test("the search and the rename field keep the keyboard focus after each letter", async () => {
    const app = await open("agents-mixed");
    const search = `label:${t("settings.common.sidebar.searchPlaceholder")}`;
    await app.type(search, "d");
    await app.keyboard.press("o");
    await app.keyboard.press("c");
    expect(app.value(search)).toBe("doc");
    await app.keyboard.press("escape");
    expect(app.value(search)).toBe("");
    await app.rightClick("id:agents-mixed-agent-docs");
    await app.press("id:agents-mixed-agent-docs-context-rename");
    const name = `label:${t("settings.agents.sidebar.renameDialog.placeholder")}`;
    await app.type(name, "-");
    await app.keyboard.press("a");
    await app.keyboard.press("b");
    expect(app.value(name)).toBe("docs-ab");
  });

  test("the search keeps the keyboard focus when the agents load again while typing", async () => {
    const app = await openUnit("agents-sidebar", {}, { state: "agents-mixed", refresh: "1" });
    const search = `label:${t("settings.common.sidebar.searchPlaceholder")}`;
    await app.type(search, "d");
    await app.keyboard.press("o");
    await app.keyboard.press("c");
    expect(app.value(search)).toBe("doc");
  });

  test("create selects a user draft while selecting a row selects that exact agent", async () => {
    const app = await open("agents-mixed");
    expect(app.accessibility("id:agents-mixed-agent-build-select")?.role).toBe("button");
    await app.press("id:agents-mixed-agent-build-select");
    await app.waitUntil(() => app.storage()["selected-agent"] === JSON.stringify("build"));
    await app.press("id:agents-mixed-create");
    await app.waitUntil(() => Boolean(app.storage()["agent-draft"]));
    expect(JSON.parse(app.storage()["agent-draft"])).toEqual({ name: "new-agent", scope: "user" });
    expect(app.storage()["selected-agent"]).toBe(JSON.stringify("new-agent"));
  });

  test("the only available primary agent cannot be disabled or deleted", async () => {
    const app = await open("agents-primary-only");
    await app.rightClick("id:agents-primary-only-agent-build");
    expect(app.count("id:agents-primary-only-agent-build-context-duplicate")).toBe(1);
    expect(app.count("id:agents-primary-only-agent-build-context-disable")).toBe(0);
    expect(app.count("id:agents-primary-only-agent-build-context-delete")).toBe(0);
  });

  test("a disabled row's Enable action uses the selected project", async () => {
    const app = await open("agents-mixed");
    const node = app.accessibility("id:agents-mixed-enable-older");
    expect({ role: node?.role, label: node?.label, disabled: node?.disabled }).toEqual({ role: "button", label: t("settings.agents.sidebar.actions.enableAria", { name: "older" }), disabled: false });
    await app.press("id:agents-mixed-enable-older");
    await app.waitUntil(() => Boolean(app.storage()["agent-update"]));
    expect(JSON.parse(app.storage()["agent-update"])).toEqual({ name: "older", config: { disabled: false }, directory: AGENTS_SIDEBAR_DIR });
    expect(app.count("id:agents-mixed-enable-older")).toBe(0);
  });

  test("rename copies the project definition and removes only its old scope", async () => {
    const app = await open("agents-mixed");
    await app.rightClick("id:agents-mixed-agent-review");
    await app.press("id:agents-mixed-agent-review-context-rename");
    await app.type("id:agents-mixed-rename-input", " copy");
    await app.submit("id:agents-mixed-rename-input");
    await app.waitUntil(() => Boolean(app.storage()["agent-delete"]));
    expect(JSON.parse(app.storage()["agent-create"])).toEqual({ name: "review-copy", scope: "project", directory: AGENTS_SIDEBAR_DIR });
    expect(JSON.parse(app.storage()["agent-delete"])).toEqual({ name: "review", scope: "project", directory: AGENTS_SIDEBAR_DIR });
    expect(app.storage()["selected-agent"]).toBe(JSON.stringify("review-copy"));
  });
  test("Settings can duplicate a hidden custom agent and keeps unknown and built-in hidden agents out", async () => {
    const app = await open("agents-hidden-custom");
    expect(app.count("id:agents-hidden-custom-agent-internal")).toBe(0);
    expect(app.count("id:agents-hidden-custom-agent-hidden-unknown")).toBe(0);
    await app.rightClick("id:agents-hidden-custom-agent-hidden-custom");
    await app.press("id:agents-hidden-custom-agent-hidden-custom-context-duplicate");
    await app.waitUntil(() => Boolean(app.storage()["agent-draft"]));
    expect(JSON.parse(app.storage()["agent-draft"])).toMatchObject({ name: "hidden-custom-copy", hidden: true, system: "Stored instructions", scope: "project" });
  });

});
