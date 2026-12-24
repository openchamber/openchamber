import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";
import type { App } from "nsh/test";

import { workflowQuestionBlockFailure, workflowQuestionBlockInteractionStates, workflowQuestionBlockStates, workflowQuestionBlockToastID } from "../../src/ui/workflow-question-block.states";
import reactDark from "../../units/workflow-question-block/react.dark.layout.json";
import reactLight from "../../units/workflow-question-block/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...workflowQuestionBlockStates];
const release = "workflow-question-block-choices-release";
const freeText = "workflow-question-block-text-note";
const first = "workflow-question-block-multiple-first";
const second = "workflow-question-block-multiple-second";
const retry = "workflow-question-block-failure-retry";
const field = (id: string, withChoices: boolean) => `id:${id}-input >> label:${withChoices ? "Add a note (optional)" : "Your answer"}`;

async function play(app: App, name: string) {
  const interaction = workflowQuestionBlockInteractionStates.find(({ id }) => id === `workflow-question-block-${name}`);
  if (!interaction) throw new Error(`No interaction ${name}`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step) await app.hover(`id:${step.hover}`);
    else if ("type" in step && step.type) await app.type(`id:${step.type}`, step.text);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    else if ("waitFor" in step && step.waitFor) {
      const selector = `id:${step.waitFor}`;
      await app.waitUntil(() => app.count(selector) === 1);
    }
  }
}

const checked = (app: App, id: string) => app.accessibility(`id:${id}`)?.pressed;

describe("WorkflowQuestionBlock", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("workflow-question-block", { colorScheme: scheme });
      for (const { id, props: { run } } of states) {
        for (const testID of [id, ...run.questions.map(({ key }) => `${id}-${key}`)]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          if (!expected) {
            expect({ testID, shown: app.count(`id:${testID}`) }).toEqual({ testID, shown: 0 });
            continue;
          }
          expectReactBox({ testID, height: app.layout(`id:${testID}`)?.height, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
            testID, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
    });

    test(`the option row takes React's hover fill, ${scheme}`, async () => {
      const app = await openUnit("workflow-question-block", { colorScheme: scheme });
      await play(app, "hovered");
      const node = react.nodes.find((entry: { testID: string | null }) => entry.testID === `${release}-choice-0`);
      expectReactBox({ id: `${release}-choice-0`, hover: app.viewStyle(`id:${release}-choice-0`)?.backgroundColor ?? null }, {
        id: `${release}-choice-0`, hover: node?.states.hover.background,
      });
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("workflow-question-block");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("names every question and control, and filters out closed and answered questions", async () => {
    const app = await openUnit("workflow-question-block");
    for (const { id, props: { run } } of states) {
      for (const question of run.questions) {
        const card = `${id}-${question.key}`;
        if (run.state === "completed" || question.answer) {
          expect(app.count(`id:${card}`)).toBe(0);
          continue;
        }
        const choices = question.choices ?? [];
        if (choices.length > 0) {
          expect(app.accessibility(`id:${card}-choices`)).toMatchObject({ role: "group", name: question.question });
          for (const [index, option] of choices.entries()) {
            for (const kind of ["choice", "radio"]) {
              expect(app.accessibility(`id:${card}-${kind}-${index}`)).toMatchObject({ role: "button", name: option, pressed: "false" });
            }
          }
        }
        const input = field(card, choices.length > 0);
        expect(app.accessibility(input)?.name).toBe(choices.length > 0 ? "Add a note (optional)" : "Your answer");
        expect(app.value(input)).toBe("");
        expect(app.accessibility(`id:${card}-send`)).toMatchObject({ role: "button", name: "Send answer", disabled: true });
      }
    }
  });

  test("a picked option is cleared by its circle and by its row", async () => {
    const app = await openUnit("workflow-question-block");
    await play(app, "selected");
    expect(checked(app, `${release}-choice-0`)).toBe("true");
    expect(checked(app, `${release}-radio-0`)).toBe("true");
    expect(app.enabled(`id:${release}-send`)).toBe(true);
    await app.press(`id:${release}-radio-0`);
    expect(checked(app, `${release}-choice-0`)).toBe("false");
    await app.press(`id:${release}-choice-0`);
    expect(checked(app, `${release}-choice-0`)).toBe("true");
    await app.press(`id:${release}-choice-0`);
    expect(checked(app, `${release}-choice-0`)).toBe("false");
    expect(app.enabled(`id:${release}-send`)).toBe(false);
    expect(probeCount(app, "answer:workflow-question-block-choices:release")).toBe(0);
  });

  test("the shared clear-selection steps leave no answer ready", async () => {
    const app = await openUnit("workflow-question-block");
    await play(app, "cleared");
    expect(checked(app, `${release}-choice-0`)).toBe("false");
    expect(app.enabled(`id:${release}-send`)).toBe(false);
  });

  test("Tab focuses the first row without choosing it", async () => {
    const app = await openUnit("workflow-question-block");
    await play(app, "focused");
    expect(checked(app, `${release}-choice-0`)).toBe("false");
    await app.keyboard.press("enter");
    expect(checked(app, `${release}-choice-0`)).toBe("true");
  });

  test("Space selects the focused option", async () => {
    const app = await openUnit("workflow-question-block");
    await play(app, "keyboard-selection");
    expect(checked(app, `${release}-choice-0`)).toBe("true");
  });

  test("send dispatches once and the pending card rejects new presses and edits", async () => {
    const app = await openUnit("workflow-question-block");
    const call = "answer:workflow-question-block-choices:release";
    await expect(app.press(`id:${release}-send`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, call)).toBe(0);
    await play(app, "sending");
    for (const control of ["choice-0", "radio-1", "send"]) {
      await expect(app.press(`id:${release}-${control}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    const input = field(release, true);
    await expect(app.type(input, "ignored")).rejects.toMatchObject({ message: `the input \`${input}\` is not editable` });
    expect(checked(app, `${release}-choice-0`)).toBe("true");
    expect(app.value(input)).toBe("");
    expect(probeCount(app, call)).toBe(1);
    expect(probeCount(app, 'payload:workflow-question-block-choices:release:{"choice":"Publish now","note":""}')).toBe(1);
  });

  test("typing prepares a free-text answer without sending it", async () => {
    const app = await openUnit("workflow-question-block");
    await app.type(`id:${freeText}-input`, " ");
    expect(app.enabled(`id:${freeText}-send`)).toBe(false);
    await play(app, "typed");
    expect(app.enabled(`id:${freeText}-send`)).toBe(true);
    expect(probeCount(app, "answer:workflow-question-block-text:note")).toBe(0);
  });

  test("Enter on an answer field sends one trimmed answer without a choice", async () => {
    const app = await openUnit("workflow-question-block");
    await play(app, "keyboard-submit");
    expect(app.enabled(`id:${freeText}-send`)).toBe(false);
    expect(probeCount(app, "answer:workflow-question-block-text:note")).toBe(1);
    expect(probeCount(app, 'payload:workflow-question-block-text:note:{"choice":null,"note":"Updated translations."}')).toBe(1);
  });

  test("the run update removes only the answered card and keeps the next card's draft", async () => {
    const app = await openUnit("workflow-question-block");
    await play(app, "answer-removed");
    await app.waitUntil(() => app.count(`id:${first}`) === 0);
    expect(app.value(field(second, false))).toBe("Staging");
    expect(probeCount(app, "answer:workflow-question-block-multiple:first")).toBe(1);
    expect(probeCount(app, "answer:workflow-question-block-multiple:second")).toBe(0);
  });

  test("a rejected answer shows the error and lets the user retry with the same draft", async () => {
    const app = await openUnit("workflow-question-block");
    await play(app, "rejected");
    expect(app.accessibility(`id:${workflowQuestionBlockToastID}`)?.name).toContain(workflowQuestionBlockFailure);
    expect(app.texts()).toContain("Could not send the answer");
    expect(app.value(field(retry, true))).toBe("Fix a regression");
    expect(checked(app, `${retry}-choice-0`)).toBe("true");
    expect(app.enabled(`id:${retry}-send`)).toBe(true);
    const call = "answer:workflow-question-block-failure:retry";
    expect(probeCount(app, call)).toBe(1);
    await app.press(`id:${retry}-send`);
    expect(probeCount(app, call)).toBe(2);
    expect(probeCount(app, 'payload:workflow-question-block-failure:retry:{"choice":"Bug fix","note":"Fix a regression"}')).toBe(2);
  });
});
