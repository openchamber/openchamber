import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactTexts } from "../helpers/react-text";

import { workflowRunCardStates } from "../../src/ui/workflow-run-card.states";
import reactDark from "../../units/workflow-run-card/react.dark.layout.json";
import reactLight from "../../units/workflow-run-card/react.light.layout.json";
import { heightAroundTexts } from "../helpers/wrapped-text";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...workflowRunCardStates];
const card = (key: string) => `workflow-run-card-${key}`;

describe("WorkflowRunCard", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("workflow-run-card", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        const description = react.nodes.find((node: { testID: string | null }) => node.testID === `${id}-description`)?.bounds.height;
        const around = (height: number | undefined, text: number | undefined) =>
          id !== card("narrow") ? height : heightAroundTexts(height, [{ height: text, line: 20 }]);
        expectReactBox({ id, height: around(app.layout(`id:${id}`)?.height, app.layout(`id:${id}-description`)?.height), fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: around(expected.bounds.height, description) ?? 0, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("workflow-run-card");
    expectReactTexts(app, reactLight.nodes);
  });

  test("without a run the card says whether it is loading, failed or gone", async () => {
    const app = await openUnit("workflow-run-card");
    const texts = app.texts();
    expect(texts.join("")).toContain("Loading the workflow");
    expect(app.shows(`id:${card("loading")}-loading-dots`)).toBe(true);
    expect(app.shows(`id:${card("load-failed")}-loading-dots`)).toBe(false);
    expect(app.shows(`id:${card("missing")}-loading-dots`)).toBe(false);
  });

  test("each state shows its actions: run and decline, stop, resume, or none", async () => {
    const app = await openUnit("workflow-run-card");
    expect(app.shows(`id:${card("awaiting-approval")}-approve`)).toBe(true);
    expect(app.shows(`id:${card("awaiting-approval")}-decline`)).toBe(true);
    expect(app.shows(`id:${card("running")}-stop`)).toBe(true);
    expect(app.shows(`id:${card("waiting")}-stop`)).toBe(true);
    expect(app.shows(`id:${card("failed")}-resume`)).toBe(true);
    expect(app.shows(`id:${card("stopped-old")}-resume`)).toBe(false);
    for (const key of ["completed", "declined"]) {
      for (const action of ["approve", "decline", "stop", "resume"]) expect(app.shows(`id:${card(key)}-${action}`)).toBe(false);
    }
  });

  test("an action is sent once and the buttons wait for it", async () => {
    const app = await openUnit("workflow-run-card");
    await app.press(`id:${card("running")}-stop`);
    expect(probeCount(app, "run-running:stop")).toBe(1);
    await app.press(`id:${card("narrow")}-approve`);
    expect(probeCount(app, "run-narrow:approve")).toBe(1);
    expect(app.enabled(`id:${card("narrow")}-approve`)).toBe(false);
    expect(app.enabled(`id:${card("narrow")}-decline`)).toBe(false);
    await expect(app.press(`id:${card("narrow")}-decline`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "run-narrow:decline")).toBe(0);
  });

  test("the run's name opens it in the workflows panel", async () => {
    const app = await openUnit("workflow-run-card");
    expect(app.accessibility(`id:${card("running")}-name`)?.role).toBe("button");
    await app.press(`id:${card("running")}-name`);
    expect(probeCount(app, "open:/home/dev/openchamber:ses-run-running:run-running")).toBe(1);
  });

  test("phases count finished agents, and an agent without a phase is unphased", async () => {
    const app = await openUnit("workflow-run-card");
    expect(app.accessibility(`id:${card("running")}-phase-0-count`)?.name).toBe("1/1");
    expect(app.accessibility(`id:${card("running")}-phase-1-count`)?.name).toBe("1/3");
    expect(app.shows(`id:${card("awaiting-approval")}-phase-0`)).toBe(true);
    expect(app.shows(`id:${card("awaiting-approval")}-phase-1`)).toBe(true);
    expect(app.count(`id:${card("awaiting-approval")}-phase-0-count`)).toBe(0);
    expect(app.count(`id:${card("awaiting-approval")}-phase-1-count`)).toBe(0);
  });

  test("a failed run shows its error, a stopped one too", async () => {
    const app = await openUnit("workflow-run-card");
    expect(app.texts()).toContain("Agent audit-2 failed: the model returned no answer after 3 attempts.");
    expect(app.texts()).toContain("Stopped by the user.");
    expect(app.shows(`id:${card("running")}-error`)).toBe(false);
  });
});
