import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { environmentVariablesEditorStates } from "../../src/ui/environment-variables-editor.states";
import reactDark from "../../units/environment-variables-editor/react.dark.layout.json";
import reactLight from "../../units/environment-variables-editor/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ID = "environment-variables-editor-base";
const row = (name: string) => `${ID}-row-${name}`;
const calls = (app: { storage(): Record<string, string> }, prefix: string) =>
  (app.storage()[PROBE_KEY] ?? "").split("\n").filter((call) => call.startsWith(prefix));

describe("EnvironmentVariablesEditor", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every editor, row and field is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("environment-variables-editor", { colorScheme: scheme });
      const ids = environmentVariablesEditorStates.flatMap((state) => [
        state.id,
        `${state.id}-add-form`,
        `${state.id}-name`,
        `${state.id}-value`,
        `${state.id}-add`,
        ...state.names.flatMap((name) => [`${state.id}-row-${name}`, `${state.id}-row-${name}-label`]),
      ]);
      for (const id of ids) {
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
    const app = await openUnit("environment-variables-editor");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("lists every variable by name and says so when there is none", async () => {
    const app = await openUnit("environment-variables-editor");
    const texts = app.texts();
    expect(texts).toContain("GITHUB_TOKEN");
    expect(texts).toContain("No variables yet.");
  });

  test("every control is named for the variable it acts on", async () => {
    const app = await openUnit("environment-variables-editor");
    expect(app.accessibility(`id:${row("GITHUB_TOKEN")}-replace`)?.name).toBe("Replace the value of GITHUB_TOKEN");
    expect(app.accessibility(`id:${row("GITHUB_TOKEN")}-remove`)?.name).toBe("Remove GITHUB_TOKEN");
    expect(app.accessibility(`id:${row("GITHUB_TOKEN")}-remove`)?.role).toBe("button");
    expect(app.count("label:Variable name")).toBeGreaterThan(0);
    expect(app.count("label:Variable value")).toBeGreaterThan(0);
  });

  test("Add is disabled until a name is typed; an invalid name says why and still cannot be added", async () => {
    const app = await openUnit("environment-variables-editor");
    expect(app.accessibility(`id:${ID}-add`)?.disabled).toBe(true);
    await app.type(`id:${ID}-name`, "1BAD");
    expect(app.texts()).toContain("Use letters, digits and underscores, and don't start with a digit.");
    expect(app.accessibility(`id:${ID}-add`)?.disabled).toBe(true);
  });

  test("Add sets the trimmed name with its value once, then clears both fields", async () => {
    const app = await openUnit("environment-variables-editor");
    await app.type(`id:${ID}-name`, " OPENAI_API_KEY ");
    await app.type(`id:${ID}-value`, "sk-test");
    await app.press(`id:${ID}-add`);
    await app.waitUntil(() => probeCount(app, `${ID}:onSet:OPENAI_API_KEY=sk-test`) === 1);
    await app.waitUntil(() => app.value(`id:${ID}-name`) === "");
    expect(app.value(`id:${ID}-value`)).toBe("");
    expect(app.accessibility(`id:${ID}-add`)?.disabled).toBe(true);
  });

  test("a failed add keeps the typed name and value", async () => {
    const app = await openUnit("environment-variables-editor", {}, { outcome: "fail" });
    await app.type(`id:${ID}-name`, "OPENAI_API_KEY");
    await app.type(`id:${ID}-value`, "sk-test");
    await app.press(`id:${ID}-add`);
    await app.waitUntil(() => probeCount(app, `${ID}:onSet:OPENAI_API_KEY=sk-test`) === 1);
    expect(app.value(`id:${ID}-name`)).toBe("OPENAI_API_KEY");
    expect(app.value(`id:${ID}-value`)).toBe("sk-test");
  });

  test("without a pattern prop the name follows React's rule: letters, digits, underscores, no leading digit", async () => {
    const app = await openUnit("environment-variables-editor");
    await app.type(`id:${ID}-name`, "_OK_1");
    expect(app.count(`id:${ID}-invalid`)).toBe(0);
    expect(app.accessibility(`id:${ID}-add`)?.disabled).toBe(false);
    await app.clear(`id:${ID}-name`);
    await app.type(`id:${ID}-name`, "BAD-NAME");
    expect(app.count(`id:${ID}-invalid`)).toBe(1);
    expect(app.accessibility(`id:${ID}-add`)?.disabled).toBe(true);
    await app.keyboard.press("enter");
    expect(calls(app, `${ID}:onSet:`).length).toBe(0);
  });

  test("a name of only spaces cannot be added", async () => {
    const app = await openUnit("environment-variables-editor");
    await app.type(`id:${ID}-name`, "   ");
    expect(app.count(`id:${ID}-invalid`)).toBe(0);
    expect(app.accessibility(`id:${ID}-add`)?.disabled).toBe(true);
    await app.keyboard.press("enter");
    expect(calls(app, `${ID}:onSet:`).length).toBe(0);
  });

  test("Replace focuses its value field, so Return right away saves that variable", async () => {
    const app = await openUnit("environment-variables-editor");
    await app.press(`id:${row("GITHUB_TOKEN")}-replace`);
    await app.keyboard.press("enter");
    await app.waitUntil(() => probeCount(app, `${ID}:onSet:GITHUB_TOKEN=`) === 1);
    await app.waitUntil(() => app.count(`id:${row("GITHUB_TOKEN")}-replace`) === 1);
  });

  test("Tab moves from the name field to the value field", async () => {
    const app = await openUnit("environment-variables-editor");
    await app.type(`id:${ID}-name`, "EDITOR");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${ID}:onSet:EDITOR=`)).toBe(1);
  });

  test("Replace, Save and Cancel are buttons named as React names them", async () => {
    const app = await openUnit("environment-variables-editor");
    await app.press(`id:${row("GITHUB_TOKEN")}-replace`);
    expect(app.accessibility(`id:${row("GITHUB_TOKEN")}-save`)).toMatchObject({ role: "button", name: "Save" });
    expect(app.accessibility(`id:${row("GITHUB_TOKEN")}-cancel`)).toMatchObject({ role: "button", name: "Cancel" });
    expect(app.accessibility(`id:${ID}-add`)).toMatchObject({ role: "button", name: "Add" });
  });

  test("Return in either field adds", async () => {
    const app = await openUnit("environment-variables-editor");
    await app.type(`id:${ID}-name`, "EDITOR");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${ID}:onSet:EDITOR=`)).toBe(1);
  });

  test("Replace opens a value field for that row; Save sets it once and closes, Cancel closes without setting", async () => {
    const app = await openUnit("environment-variables-editor");
    await app.press(`id:${row("GITHUB_TOKEN")}-replace`);
    expect(app.count(`id:${row("GITHUB_TOKEN")}-new-value`)).toBe(1);
    expect(app.count(`id:${row("GITHUB_TOKEN")}-replace`)).toBe(0);
    await app.type("label:New value for GITHUB_TOKEN", "ghp_new");
    await app.press(`id:${row("GITHUB_TOKEN")}-save`);
    await app.waitUntil(() => app.count(`id:${row("GITHUB_TOKEN")}-new-value`) === 0);
    expect(probeCount(app, `${ID}:onSet:GITHUB_TOKEN=ghp_new`)).toBe(1);

    await app.press(`id:${row("NODE_OPTIONS")}-replace`);
    await app.press(`id:${row("NODE_OPTIONS")}-cancel`);
    expect(app.count(`id:${row("NODE_OPTIONS")}-new-value`)).toBe(0);
    expect(calls(app, `${ID}:onSet:NODE_OPTIONS`).length).toBe(0);
  });

  test("a failed replace keeps the field open", async () => {
    const app = await openUnit("environment-variables-editor", {}, { outcome: "fail" });
    await app.press(`id:${row("GITHUB_TOKEN")}-replace`);
    await app.press(`id:${row("GITHUB_TOKEN")}-save`);
    await app.waitUntil(() => probeCount(app, `${ID}:onSet:GITHUB_TOKEN=`) === 1);
    expect(app.count(`id:${row("GITHUB_TOKEN")}-new-value`)).toBe(1);
  });

  test("Remove removes the variable once; while it runs every control waits", async () => {
    const app = await openUnit("environment-variables-editor", {}, { outcome: "pending" });
    await app.press(`id:${row("GITHUB_TOKEN")}-remove`);
    expect(probeCount(app, `${ID}:onRemove:GITHUB_TOKEN`)).toBe(1);
    expect(app.accessibility(`id:${row("NODE_OPTIONS")}-remove`)?.disabled).toBe(true);
    await expect(app.press(`id:${row("GITHUB_TOKEN")}-remove`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  });

  test("while a save runs, Save, Cancel and every other control wait", async () => {
    const app = await openUnit("environment-variables-editor");
    const id = "environment-variables-editor-pending";
    await app.press(`id:${id}-row-GITHUB_TOKEN-replace`);
    await app.press(`id:${id}-row-GITHUB_TOKEN-save`);
    expect(probeCount(app, `${id}:onSet:GITHUB_TOKEN=`)).toBe(1);
    expect(app.accessibility(`id:${id}-row-GITHUB_TOKEN-save`)?.disabled).toBe(true);
    expect(app.accessibility(`id:${id}-row-GITHUB_TOKEN-cancel`)?.disabled).toBe(true);
    expect(app.accessibility(`id:${id}-row-ANTHROPIC_API_KEY-remove`)?.disabled).toBe(true);
  });

  test("a disabled editor accepts no changes", async () => {
    const app = await openUnit("environment-variables-editor");
    const id = "environment-variables-editor-disabled";
    expect(app.accessibility(`id:${id}-row-ANTHROPIC_API_KEY-replace`)?.disabled).toBe(true);
    await expect(app.press(`id:${id}-row-ANTHROPIC_API_KEY-remove`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  });
});
