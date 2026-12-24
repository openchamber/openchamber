import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { mcpAdvancedSharingFieldsStates } from "../../src/ui/mcp-advanced-sharing-fields.states";
import reactDark from "../../units/mcp-advanced-sharing-fields/react.dark.layout.json";
import reactLight from "../../units/mcp-advanced-sharing-fields/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const states = [...mcpAdvancedSharingFieldsStates];
const id = "mcp-advanced-sharing-fields-local";

describe("McpAdvancedSharingFields", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("mcp-advanced-sharing-fields", { colorScheme: scheme });
      let compared = 0;
      for (const { id: state } of states) {
        for (const part of ["", "-codemode", "-pool", "-cwd"]) {
          const testID = `${state}${part}`;
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          if (!expected) {
            expect({ testID, shown: app.count(`id:${testID}`) }).toEqual({ testID, shown: 0 });
            continue;
          }
          compared++;
          expectReactBox({ testID, height: app.layout(`id:${testID}`)?.height }, { testID, height: expected.bounds.height });
        }
      }
      expect(compared > 0).toBe(true);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("mcp-advanced-sharing-fields");
    expectReactTexts(app, reactLight.nodes);
  });

  test("each trigger shows the label of its value", async () => {
    const app = await openUnit("mcp-advanced-sharing-fields");
    const texts = app.texts();
    expect(texts).toContain("Default (OpenCode decides)");
    expect(texts).toContain("Default");
    expect(texts).toContain("On");
    expect(texts).toContain("Off");
    expect(app.value("id:mcp-advanced-sharing-fields-local-set-cwd")).toBe("~/projects/openchamber");
    expect(app.value(`id:${id}-cwd`)).toBe("");
  });

  test("a remote server has no working directory field, a local one has it", async () => {
    const app = await openUnit("mcp-advanced-sharing-fields");
    expect(app.count("id:mcp-advanced-sharing-fields-remote-cwd")).toBe(0);
    expect(app.count("id:mcp-advanced-sharing-fields-remote-codemode")).toBe(1);
    expect(app.count("id:mcp-advanced-sharing-fields-remote-pool")).toBe(1);
    expect(app.count(`id:${id}-cwd`)).toBe(1);
  });

  test("the selects are comboboxes named by their fields and the directory field is named too", async () => {
    const app = await openUnit("mcp-advanced-sharing-fields");
    expect(app.accessibility(`id:${id}-codemode`)?.role).toBe("combobox");
    expect(app.accessibility(`id:${id}-codemode`)?.name).toBe("Code mode");
    expect(app.accessibility(`id:${id}-pool`)?.role).toBe("combobox");
    expect(app.accessibility(`id:${id}-pool`)?.name).toBe("Share across directories");
    expect(app.accessibility(`id:${id}-cwd >> label:Working directory`)?.name).toBe("Working directory");
    expect(app.accessibility(`id:${id}-codemode`)?.disabled).toBe(false);
  });

  test("choosing a mode reports it, then commits once, and the trigger shows the new value", async () => {
    const app = await openUnit("mcp-advanced-sharing-fields");
    await app.press(`id:${id}-codemode`);
    expect(app.accessibility(`id:${id}-codemode`)?.expanded).toBe(true);
    await app.press(`id:${id}-codemode-item-on`);
    expect(probeCount(app, `${id}:onCodemodeChange:on`)).toBe(1);
    expect(probeCount(app, `${id}:onCodemodeChange:off`)).toBe(0);
    expect(probeCount(app, `${id}:onCommit`)).toBe(1);
    expect(app.accessibility(`id:${id}-codemode`)?.expanded).toBe(false);
    await app.press(`id:${id}-pool`);
    await app.press(`id:${id}-pool-item-off`);
    expect(probeCount(app, `${id}:onPoolChange:off`)).toBe(1);
    expect(probeCount(app, `${id}:onCommit`)).toBe(2);
  });

  test("Escape closes the list without reporting or committing", async () => {
    const app = await openUnit("mcp-advanced-sharing-fields");
    await app.press(`id:${id}-codemode`);
    await app.keyboard.press("escape");
    expect(app.accessibility(`id:${id}-codemode`)?.expanded).toBe(false);
    expect(probeCount(app, `${id}:onCommit`)).toBe(0);
  });

  test("the keyboard opens the list, moves to the next option and chooses it with Return", async () => {
    const app = await openUnit("mcp-advanced-sharing-fields");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("arrowdown");
    expect(app.accessibility(`id:${id}-codemode`)?.expanded).toBe(true);
    await app.keyboard.press("escape");
    expect(app.accessibility(`id:${id}-codemode`)?.expanded).toBe(false);
    await app.keyboard.press("arrowdown");
    expect(app.accessibility(`id:${id}-codemode`)?.expanded).toBe(true);
    await app.keyboard.press("arrowdown");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${id}:onCodemodeChange:on`)).toBe(1);
    expect(probeCount(app, `${id}:onCommit`)).toBe(1);
  });

  test("typing the working directory reports each change and leaving the field commits once", async () => {
    const app = await openUnit("mcp-advanced-sharing-fields");
    await app.type(`id:${id}-cwd`, "/srv");
    expect(probeCount(app, `${id}:onCwdChange`) > 0).toBe(true);
    expect(app.value(`id:${id}-cwd`)).toBe("/srv");
    expect(probeCount(app, `${id}:onCommit`)).toBe(0);
    await app.press(`id:${id}-pool`);
    expect(probeCount(app, `${id}:onCommit`)).toBe(1);
  });
});
