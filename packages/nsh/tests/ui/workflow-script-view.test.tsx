import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { fixtureCode, workflowScriptViewStates } from "../../src/ui/workflow-script-view.states";
import reactDark from "../../units/workflow-script-view/react.dark.layout.json";
import reactLight from "../../units/workflow-script-view/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const unit = "workflow-script-view";
const target = (suffix: string) => `id:${unit}-${suffix}`;

describe("WorkflowScriptView", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("workflow-script-view", { colorScheme: scheme });
      for (const { id } of workflowScriptViewStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`The React fixture did not render ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("workflow-script-view");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("load errors leave out the script, and the loaded file keeps its saved status", async () => {
    const app = await openUnit(unit);
    expect(app.count(target("failed-script"))).toBe(0);
    expect(app.texts()).toContain("Could not load the run.");
    expect(app.count(target("unsaved-path"))).toBe(0);
    expect(app.count(target("saved-status"))).toBe(0);
    expect(app.texts()).toContain("The file changed after this run; this is the script the run used.");
    expect(app.texts()).toContain("The saved file is gone; this is the script the run used.");
  });

  test("live logs take precedence, including a live empty list", async () => {
    const app = await openUnit(unit);
    expect(app.count(target("saved-log-0"))).toBe(1);
    expect(app.count(target("missing-log-list"))).toBe(0);
    expect(app.count(target("live-log-1"))).toBe(1);
    expect(app.count(target("live-log-2"))).toBe(0);
    expect(app.texts()).toContain("Live entry two\nwith a second line");
  });

  test("renders boolean labels, scalar chips and structured values", async () => {
    const app = await openUnit(unit);
    expect(app.texts()).toContain("Yes");
    expect(app.texts()).toContain("No");
    expect(app.count(target("saved-arg-2-chip-2"))).toBe(1);
    expect(app.texts()).toContain("compact");
    expect(app.texts()).toContain("Review all files");
  });

  test("decodes highlighted source without exposing markup", async () => {
    const app = await openUnit(unit);
    expect(app.count(target("saved-script-line-1"))).toBe(1);
    expect(app.texts()).toContain("// A script for <review> & filing");
    expect(app.texts().join("\n")).not.toContain("&lt;review&gt;");
  });

  test("the copy button copies the original source including its line endings", async () => {
    const app = await openUnit(unit);
    const copy = target("saved-copy");
    const access = app.accessibility(copy);
    expect({ role: access?.role, label: access?.label, disabled: access?.disabled }).toEqual({ role: "button", label: "Copy the script", disabled: false });
    await app.press(copy);
    await app.waitUntil(() => app.clipboard() === fixtureCode);
  });

  test("the copy button also responds to the keyboard", async () => {
    const app = await openUnit(unit);
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitUntil(() => app.clipboard() === fixtureCode);
  });
});
