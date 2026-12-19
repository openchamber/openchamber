import { expectReactText } from "../helpers/react-text";
import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { agentDirectory, agentRowID, frameHeight, mobileWorkflowsPanelStates } from "../../src/ui/mobile-workflows-panel.states";
import interactions from "../../units/mobile-workflows-panel/interactions.json";
import reactDark from "../../units/mobile-workflows-panel/react.dark.layout.json";
import reactLight from "../../units/mobile-workflows-panel/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "mobile-workflows-panel";

describe("MobileWorkflowsPanel", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor("id:fixture");
      for (const { id, run } of mobileWorkflowsPanelStates) {
        for (const part of [id, `${id}-header`, `${id}-body`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === part);
          if (!expected) throw new Error(`React did not render ${part}`);
          expect(app.count(`id:${part}`)).toBe(1);
          expectReactBox({ id: part, height: app.layout(`id:${part}`)?.height, fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null }, {
            id: part, height: expected.bounds.height, fill: expected.background,
          });
        }
        const header = app.layout(`id:${id}-header`);
        const body = app.layout(`id:${id}-body`);
        expect(header?.height).toBe(40);
        expect(body?.height).toBe(frameHeight - 40);
        expect(body?.y).toBe((header?.y ?? 0) + 40);
        expect(app.count(`id:${agentRowID(id)}`)).toBe(run ? 1 : 0);
        const back = `id:${id}-header >> label:Усі воркфлоу`;
        expect(app.count(back)).toBe(run ? 1 : 0);
        if (run) expect(app.accessibility(back)?.role).toBe("button");
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    await app.waitFor("id:fixture");
    const texts = app.texts();
    const referenceTexts = reactLight.nodes.flatMap((node: { text?: string | null }) => node.text ? [node.text] : []);
    expect(referenceTexts.length).toBeGreaterThan(0);
    for (const text of referenceTexts) expectReactText(texts, text);
  });

  for (const interaction of interactions) {
    test(`opens the waiting agent before leaving exactly once: ${interaction.id}`, async () => {
      const app = await openUnit(unit);
      const id = interaction.from;
      const agentLabel = mobileWorkflowsPanelStates.find((state) => state.id === id)?.run?.agents[0].label;
      if (!agentLabel) throw new Error(`No waiting agent for ${id}`);
      const agent = `id:${agentRowID(id)}`;
      await app.waitFor(agent);
      const accessibility = app.accessibility(agent);
      expect(accessibility?.role).toBe("button");
      expect(accessibility?.label).toContain(agentLabel);
      expect(app.enabled(agent)).toBe(true);
      expect(probeCount(app, `${id}:onLeave`)).toBe(0);

      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      const opened = `${id}:open:ses_${id}:${agentDirectory}`;
      const left = `${id}:onLeave`;
      expect(probeCount(app, opened)).toBe(1);
      expect(probeCount(app, left)).toBe(1);
      expect(app.storage()[PROBE_KEY]).toBe(`${opened}\n${left}`);
      expect(app.count(`id:${id}`)).toBe(0);
      expect(app.count(agent)).toBe(0);
    });
  }
});
