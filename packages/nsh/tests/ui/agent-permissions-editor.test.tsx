import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { BUILTIN_ACTIONS, OPENCHAMBER_ACTIONS, parseRules, serializeRules, type PermissionModel } from "@/components/sections/agents/agentPermissionModel";
import type { PermissionRule } from "@/stores/useAgentsStore";

import { t } from "../../src/lib/i18n";
import { agentPermissionsEditorStates, LONG_CUSTOM_KEY } from "../../src/ui/agent-permissions-editor.states";
import reactDark from "../../units/agent-permissions-editor/react.dark.layout.json";
import reactLight from "../../units/agent-permissions-editor/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const states = [...agentPermissionsEditorStates];
const base = "agent-permissions-editor-base";
const empty = "agent-permissions-editor-empty";
const patternsOnly = "agent-permissions-editor-patterns-only";
const kept = "agent-permissions-editor-kept";
const baseRules = (() => {
  const envelope = states.find((state) => state.id === base)?.scenario.envelope;
  return envelope && envelope !== "pending" ? envelope.agent : [];
})();
const written = (rules: PermissionRule[], edit: (model: PermissionModel) => void) => {
  const model = parseRules(rules);
  edit(model);
  return JSON.stringify(serializeRules(model));
};
const row = (state: string, key: string, part?: string) => `id:${state}-row-${key}${part ? `-${part}` : ""}`;

// Headless text has approximate glyph widths and wraps by character, so it takes fewer lines than React's.
// A live pair draws both states as high as React.
const HEADLESS_SHORTER = new Map([
  ["agent-permissions-editor-long", 2 * 16.1875], // the longest label: 8 lines, 10 in React
  ["agent-permissions-editor-narrow", 6 * 17], // six OpenChamber tools: one line each, two in React
]);

describe("AgentPermissionsEditor", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("agent-permissions-editor", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height - (headless(app) ? (HEADLESS_SHORTER.get(id) ?? 0) : 0), fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("agent-permissions-editor");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a pending read shows the loading line and a failed read offers a retry that reads again", async () => {
    const app = await openUnit("agent-permissions-editor");
    expect(app.shows("id:agent-permissions-editor-loading-loading")).toBe(true);
    expect(app.texts()).toContain("Loading...");
    expect(app.shows("id:agent-permissions-editor-load-failed-load-failed-text")).toBe(true);
    expect(app.texts()).toContain("Could not load the agent permission config.");
    await app.press("id:agent-permissions-editor-load-failed-retry");
    await app.waitFor("id:agent-permissions-editor-load-failed-retry");
    expect(app.accessibility("id:agent-permissions-editor-load-failed-retry")?.role).toBe("button");
    expect(app.accessibility("id:agent-permissions-editor-load-failed-retry")?.name).toBe("Retry");
  });

  test("every built-in and OpenChamber tool has a row, a stored custom key gets its own, and an MCP key sits under its server", async () => {
    const app = await openUnit("agent-permissions-editor");
    for (const key of [...BUILTIN_ACTIONS, ...OPENCHAMBER_ACTIONS, "playwright_click"]) {
      expect({ key, rows: app.count(row(base, key)) }).toEqual({ key, rows: 1 });
    }
    expect(app.count(row(base, "github_*"))).toBe(1);
    expect(app.count(row(base, "linear_*"))).toBe(1);
    expect(app.count(row(base, "sentry_*"))).toBe(1);
    expect(app.shows(`id:${base}-mcp-title`)).toBe(true);
    expect(app.count(`id:${empty}-mcp`)).toBe(0);
    expect(app.count(row("agent-permissions-editor-long", LONG_CUSTOM_KEY))).toBe(1);
  });

  test("a tool's label is its key in words, an MCP row is named after its server", async () => {
    const app = await openUnit("agent-permissions-editor");
    expect(app.accessibility(row(base, "external_directory", "label"))?.name).toBe("External Directory");
    expect(app.accessibility(row(base, "openchamber_schedule", "label"))?.name).toBe("Openchamber Schedule");
    expect(app.accessibility(row(base, "github_*", "label"))?.name).toBe("github");
  });

  test("an unset key shows the answer it inherits, a set one does not", async () => {
    const app = await openUnit("agent-permissions-editor");
    expect(app.accessibility(`id:${empty}-default-hint`)?.name).toBe("→ Allow");
    expect(app.accessibility(row(empty, "shell", "hint"))?.name).toBe("→ Deny");
    expect(app.accessibility(row(empty, "external_directory", "hint"))?.name).toBe("→ Ask");
    expect(app.accessibility(row(empty, "edit", "hint"))?.name).toBe("→ Allow");
    expect(app.count(`id:${base}-default-hint`)).toBe(0);
    expect(app.count(row(base, "shell", "hint"))).toBe(0);
    expect(app.accessibility(row(base, "edit", "hint"))?.name).toBe("→ Ask");
  });

  test("an MCP row names its server's state, and a server without one shows none", async () => {
    const app = await openUnit("agent-permissions-editor");
    expect(app.accessibility(row(base, "github_*", "status"))?.name).toBe("Connected");
    expect(app.accessibility(row(base, "linear_*", "status"))?.name).toBe("Needs auth");
    expect(app.count(row(base, "sentry_*", "status"))).toBe(0);
    expect(app.accessibility(row("agent-permissions-editor-long", "сервер-документації-компанії_*", "status"))?.name).toBe("Failed");
    expect(app.accessibility(row("agent-permissions-editor-long", "خادم-المستندات_*", "status"))?.name).toBe("Starting");
  });

  test("a key with patterns counts them and opens to list them; a key without pattern support does not open", async () => {
    const app = await openUnit("agent-permissions-editor");
    expect(app.accessibility(row(base, "shell", "count"))?.name).toBe("2 rules");
    expect(app.accessibility(row(base, "shell", "toggle"))?.expanded).toBe(false);
    expect(app.count(row(base, "shell", "patterns"))).toBe(0);
    await app.press(row(base, "shell", "toggle"));
    expect(app.accessibility(row(base, "shell", "toggle"))?.expanded).toBe(true);
    expect(app.shows(row(base, "shell", "pattern-0-input"))).toBe(true);
    expect(app.shows(row(base, "shell", "pattern-1-input"))).toBe(true);
    expect(app.count("label:Action for shell pattern")).toBe(4);
    await app.press(row(base, "shell", "toggle"));
    expect(app.count(row(base, "shell", "patterns"))).toBe(0);

    expect(app.accessibility(row(base, "websearch", "toggle"))?.expanded ?? null).toBeNull();
    await expect(app.press(row(base, "websearch", "toggle"))).rejects.toThrow("no pressable view");
    expect(app.count(row(base, "websearch", "patterns"))).toBe(0);
  });

  test("adding a rule opens an empty pattern and does not save; removing one saves once", async () => {
    const app = await openUnit("agent-permissions-editor");
    await app.press(row(base, "read", "toggle"));
    await app.press(row(base, "read", "add-rule"));
    expect(app.shows(row(base, "read", "pattern-0-input"))).toBe(true);
    expect(app.accessibility(row(base, "read", "count"))?.name).toBe("1 rules");
    expect(probeCount(app, `${base}:requestSave`)).toBe(0);

    await app.press(row(base, "shell", "toggle"));
    expect(app.accessibility(row(base, "shell", "pattern-0-remove"))?.name).toBe("Remove rule");
    expect(app.accessibility(row(base, "shell", "pattern-0-remove"))?.role).toBe("button");
    await app.press(row(base, "shell", "pattern-0-remove"));
    expect(probeCount(app, `${base}:requestSave`)).toBe(1);
    expect(app.accessibility(row(base, "shell", "count"))?.name).toBe("1 rules");
    expect(app.count(row(base, "shell", "pattern-1"))).toBe(0);
  });

  test("typing a pattern keeps its row and saves nothing until the action changes", async () => {
    const app = await openUnit("agent-permissions-editor");
    await app.press(row(base, "edit", "toggle"));
    await app.press(row(base, "edit", "add-rule"));
    await app.type(row(base, "edit", "pattern-0-input"), "src/**");
    expect(app.shows(row(base, "edit", "pattern-0-input"))).toBe(true);
    expect(probeCount(app, `${base}:requestSave`)).toBe(0);
  });

  test("a custom key is added by the button or Return, saves once and clears the field; an empty or * key is not", async () => {
    const app = await openUnit("agent-permissions-editor");
    expect(app.accessibility(`id:${base}-add-key`)?.disabled).toBe(true);
    await expect(app.press(`id:${base}-add-key`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(app.count("label:Custom permission key…")).toBe(states.filter(({ id }) => app.count(`id:${id}-custom-input`) > 0).length);

    await app.type(`id:${base}-custom-input`, "my_tool");
    expect(app.accessibility(`id:${base}-add-key`)?.disabled).toBe(false);
    await app.press(`id:${base}-add-key`);
    expect(app.count(row(base, "my_tool"))).toBe(1);
    expect(app.accessibility(row(base, "my_tool", "label"))?.name).toBe("My Tool");
    expect(probeCount(app, `${base}:requestSave`)).toBe(1);
    expect(app.accessibility(`id:${base}-add-key`)?.disabled).toBe(true);

    await app.type(`id:${base}-custom-input`, "other_tool");
    await app.submit(`id:${base}-custom-input`);
    expect(app.count(row(base, "other_tool"))).toBe(1);
    expect(probeCount(app, `${base}:requestSave`)).toBe(2);

    await app.type(`id:${base}-custom-input`, "*");
    await app.press(`id:${base}-add-key`);
    expect(app.count(row(base, "*"))).toBe(0);
    expect(probeCount(app, `${base}:requestSave`)).toBe(2);
  });

  test("each editor registers its save handle once when it mounts", async () => {
    const app = await openUnit("agent-permissions-editor");
    for (const { id } of states) expect({ id, registered: probeCount(app, `${id}:registerSave`) }).toEqual({ id, registered: 1 });
  });

  test("removing a pattern writes the stored rules back without only that one, in their order", async () => {
    const app = await openUnit("agent-permissions-editor");
    await app.press(row(base, "shell", "toggle"));
    await app.press(row(base, "shell", "pattern-0-remove"));
    const expected = written(baseRules, (model) => {
      model.keys.shell.patterns.splice(0, 1);
    });
    await app.waitUntil(() => probeCount(app, `${base}:updateAgent:${expected}`) === 1);
    expect(expected.includes("git status")).toBe(false);
    expect(probeCount(app, `${base}:saved:true:true`)).toBe(1);
  });

  test("a new custom key is written last, asking", async () => {
    const app = await openUnit("agent-permissions-editor");
    await app.type(`id:${base}-custom-input`, "my_tool");
    await app.press(`id:${base}-add-key`);
    const expected = JSON.stringify([...serializeRules(parseRules(baseRules)), { action: "my_tool", resource: "*", effect: "ask" }]);
    await app.waitUntil(() => probeCount(app, `${base}:updateAgent:${expected}`) === 1);
  });

  test("a kept change is drawn instead of the stored rules", async () => {
    const app = await openUnit("agent-permissions-editor");
    await app.waitFor(`id:${kept}-default`);
    expect(app.count(row(kept, "grep", "hint"))).toBe(0);
    expect(app.count(row(base, "grep", "hint"))).toBe(1);
    expect(app.count(row(kept, "shell", "count"))).toBe(0);
    expect(app.accessibility(row(kept, "shell", "hint"))?.name).toBe(
      t("settings.agents.page.permissionsEditor.effectiveHint", { action: t("settings.agents.page.permissionsEditor.action.deny") }),
    );
  });

  test("a key with only pattern rules inherits its answer, counts its rules and opens even when it is not a pattern tool", async () => {
    const app = await openUnit("agent-permissions-editor");
    await app.waitFor(`id:${patternsOnly}-default`);
    expect(app.accessibility(row(patternsOnly, "webfetch", "hint"))?.name).toBe(
      t("settings.agents.page.permissionsEditor.effectiveHint", { action: t("settings.agents.page.permissionsEditor.action.deny") }),
    );
    expect(app.accessibility(row(patternsOnly, "playwright_click", "count"))?.name).toBe(
      t("settings.agents.page.permissionsEditor.ruleCount", { count: "1" }),
    );
    expect(app.accessibility(row(patternsOnly, "playwright_click", "toggle"))?.expanded).toBe(false);
    await app.press(row(patternsOnly, "playwright_click", "toggle"));
    expect(app.value(row(patternsOnly, "playwright_click", "pattern-0-input"))).toBe("https://staging.*");
  });

  test("a disabled MCP server is labelled so", async () => {
    const app = await openUnit("agent-permissions-editor");
    await app.waitFor(`id:${patternsOnly}-mcp`);
    expect(app.accessibility(row(patternsOnly, "docs_*", "status"))?.name).toBe(t("settings.agents.page.permissionsEditor.mcpStatus.disabled"));
  });

  test("the row toggle opens and closes with Return and Space as with a press", async () => {
    const app = await openUnit("agent-permissions-editor");
    const expanded = () => app.accessibility(row(base, "shell", "toggle"))?.expanded;
    // Two info buttons and the four default answers come before the first row.
    for (let tab = 0; tab < 7; tab++) await app.keyboard.press("tab");
    for (const key of ["return", "space"]) {
      await app.keyboard.press(key);
      expect({ key, expanded: expanded() }).toEqual({ key, expanded: true });
      await app.keyboard.press(key);
      expect({ key, expanded: expanded() }).toEqual({ key, expanded: false });
      expect(app.count(row(base, "shell", "patterns"))).toBe(0);
    }
    await app.press(row(base, "shell", "toggle"));
    expect(expanded()).toBe(true);
  });
});
