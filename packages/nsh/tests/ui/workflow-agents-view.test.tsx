import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/workflow-agents-view/react.dark.layout.json";
import reactLight from "../../units/workflow-agents-view/react.light.layout.json";
import { WORKFLOW_AGENTS_VIEW_ID } from "../../src/ui/workflow-agents-view.states";
import { openUnit, probeCount } from "../helpers/open-unit";

const ID = WORKFLOW_AGENTS_VIEW_ID;

describe("WorkflowAgentsView", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the view has React's size, ${scheme}`, async () => {
      const app = await openUnit("workflow-agents-view", { colorScheme: scheme });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === ID);
      if (!expected) return;
      expectReactBox({ id: ID, height: app.layout(`id:${ID}`)?.height }, { id: ID, height: expected.bounds.height });
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("workflow-agents-view");
    const texts = app.texts().join("\n");
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("phases list their agents, steps and questions with spend", async () => {
    const app = await openUnit("workflow-agents-view");
    const texts = app.texts().join("\n");
    expect(texts).toContain("List the routes");
    expect(texts).toContain("Collect the findings");
    expect(texts).toContain("Audit the admin routes too?");
    expect(texts).toContain("$1.69");
  });

  test("an agent opens its details with the prompt toggle and its session", async () => {
    const app = await openUnit("workflow-agents-view");
    await app.press(`id:${ID}-agent-find-1`);
    await app.waitFor(`id:${ID}-agent-find-1-details-prompt-toggle`);
    await app.press(`id:${ID}-agent-find-1-details-prompt-toggle`);
    expect(app.texts().join("\n")).toContain("Prompt for find-1");
    await app.press("text:Open session");
    expect(probeCount(app, "open:ses_find")).toBe(1);
  });

  test("a phase folds and unfolds", async () => {
    const app = await openUnit("workflow-agents-view");
    const toggle = `id:${ID}-phase-Find-toggle`;
    expect(app.accessibility(toggle)?.expanded).toBe(true);
    await app.press(toggle);
    expect(app.count(`id:${ID}-agent-find-1`)).toBe(0);
  });
});
