import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { commitInputStates } from "../../src/ui/commit-input.states";
import interactions from "../../units/commit-input/interactions.json";
import reactDark from "../../units/commit-input/react.dark.layout.json";
import reactLight from "../../units/commit-input/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const BASE = "id:commit-input-base";
const DISABLED = "id:commit-input-disabled";

async function play(app: App, id: string) {
  const scenario = interactions.find((interaction) => interaction.id === id);
  if (!scenario) throw new Error(`Unknown interaction: ${id}`);
  for (const step of scenario.steps) {
    if (step.key) await app.keyboard.press(step.key);
    if (step.type) await app.type(`id:${step.type}`, step.text);
  }
}

describe("CommitInput", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("commit-input", { colorScheme: scheme });
      expectReferenceBoxes(app, react);
    });
  }

  test("shows React's values, with a named textbox in every state", async () => {
    const app = await openUnit("commit-input");
    for (const { id, props } of commitInputStates) {
      const expected = reactLight.nodes.find((node: { testID: string | null }) => node.testID === id);
      expect(app.value(`id:${id}`)).toBe(expected?.text ?? "");
      expect(app.accessibility(`id:${id}`)).toMatchObject({
        role: "textbox",
        name: props.placeholder ?? "Commit message",
        disabled: props.disabled === true,
      });
    }
  });

  test("Tab focuses the textbox and Enter edits and grows it", async () => {
    const app = await openUnit("commit-input");
    await play(app, "commit-input-focused");
    await app.keyboard.press("Control+Enter");
    expect(probeCount(app, "commit-input-base:onSubmit")).toBe(1);

    const editing = await openUnit("commit-input");
    await play(editing, "commit-input-edited");
    expect(editing.value(BASE)).toBe("A\nB");
    expect(editing.layout(BASE)?.height).toBe(56);
    expect(probeCount(editing, "commit-input-base:onChange")).toBe(3);
    expect(probeCount(editing, "commit-input-base:onSubmit")).toBe(0);
    await editing.clear(BASE);
    expect(editing.layout(BASE)?.height).toBe(38);
  });

  test("Control+Enter and Meta+Enter each submit once without editing", async () => {
    const app = await openUnit("commit-input");
    await play(app, "commit-input-submitted");
    expect(app.value(BASE)).toBe("A");
    expect(probeCount(app, "commit-input-base:onChange")).toBe(1);
    expect(probeCount(app, "commit-input-base:onSubmit")).toBe(2);
    await app.keyboard.press("Control+Shift+Enter");
    await app.keyboard.press("Meta+Alt+Enter");
    expect(probeCount(app, "commit-input-base:onSubmit")).toBe(2);
  });

  test("a disabled textbox skips focus and ignores input", async () => {
    const app = await openUnit("commit-input");
    expect(app.enabled(DISABLED)).toBe(false);
    await expect(app.press(DISABLED)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await expect(app.type(DISABLED, "x")).rejects.toMatchObject({ message: "the input `id:commit-input-disabled` is not editable" });
    await play(app, "commit-input-disabled-skipped");
    expect(app.value(DISABLED)).toBe("Keep staged changes");
    expect(probeCount(app, "commit-input-disabled:onChange")).toBe(0);
    expect(probeCount(app, "commit-input-disabled:onSubmit")).toBe(0);
    expect(probeCount(app, "commit-input-base:onSubmit")).toBe(0);
    expect(probeCount(app, "commit-input-filled:onSubmit")).toBe(1);
  });
});
