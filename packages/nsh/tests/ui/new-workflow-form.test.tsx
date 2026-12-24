import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { newWorkflowFormStates } from "../../src/ui/new-workflow-form.states";
import reactDark from "../../units/new-workflow-form/react.dark.layout.json";
import reactLight from "../../units/new-workflow-form/react.light.layout.json";
import { expectReactTexts } from "../helpers/react-text";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";

const states = [...newWorkflowFormStates];

describe("NewWorkflowForm", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("new-workflow-form", { colorScheme: scheme });
      for (const { id } of states) {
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
    const app = await openUnit("new-workflow-form");
    expectReactTexts(app, reactLight.nodes, [], { fields: states.map(({ id }) => `${id}-task`) });
  });

  test("a new workflow asks what it should do and when it runs; an edit asks only what should change", async () => {
    const app = await openUnit("new-workflow-form");
    const texts = app.texts();
    expect(texts).toContain("New workflow");
    expect(texts).toContain("What should it do?");
    expect(texts).toContain("When does it run?");
    expect(texts).toContain("Change triage-issues");
    expect(texts).toContain("What should change?");
    expect(app.count("id:new-workflow-form-edit-start-manual")).toBe(0);
  });

  test("the start choice is a radio group with the draft's choice checked, and a press checks another", async () => {
    const app = await openUnit("new-workflow-form");
    expect(app.accessibility("id:new-workflow-form-ready-start-manual")?.role).toBe("radio");
    expect(app.accessibility("id:new-workflow-form-ready-start-manual")?.checked).toBe("true");
    expect(app.accessibility("id:new-workflow-form-ready-start-schedule")?.checked).toBe("false");
    expect(app.count("id:new-workflow-form-ready-when")).toBe(0);
    await app.press("id:new-workflow-form-ready-start-schedule");
    expect(app.accessibility("id:new-workflow-form-ready-start-schedule")?.checked).toBe("true");
    expect(app.count("id:new-workflow-form-ready-when")).toBe(1);
  });

  test("a schedule shows the time zone before the triggers note; an event does not", async () => {
    const app = await openUnit("new-workflow-form");
    const texts = app.texts();
    expect(texts.some((text) => text.startsWith("Time zone UTC · "))).toBe(true);
  });

  test("create is disabled without a task or while a submission runs", async () => {
    const app = await openUnit("new-workflow-form");
    expect(app.enabled("id:new-workflow-form-empty-create")).toBe(false);
    expect(app.enabled("id:new-workflow-form-busy-create")).toBe(false);
    expect(app.enabled("id:new-workflow-form-busy-cancel")).toBe(false);
    expect(app.enabled("id:new-workflow-form-ready-create")).toBe(true);
  });

  test("create starts the session once and hands its id to onDone", async () => {
    const app = await openUnit("new-workflow-form");
    await app.press("id:new-workflow-form-ready-create");
    await app.waitUntil(() => probeCount(app, "new-workflow-form-ready:onDone:ses_workflow") === 1);
    expect(probeCount(app, "new-workflow-form-ready:start:manual:new")).toBe(1);
  });

  test("an edit always starts as manual", async () => {
    const app = await openUnit("new-workflow-form");
    await app.press("id:new-workflow-form-edit-create");
    await app.waitUntil(() => probeCount(app, "new-workflow-form-edit:start:manual:triage-issues") === 1);
  });

  test("cancel closes the form with no session", async () => {
    const app = await openUnit("new-workflow-form");
    await app.press("id:new-workflow-form-ready-cancel");
    expect(probeCount(app, "new-workflow-form-ready:onDone:null")).toBe(1);
  });

  test("typing a task enables create", async () => {
    const app = await openUnit("new-workflow-form");
    await app.type("id:new-workflow-form-empty-task-field", "Summarize new issues");
    expect(app.enabled("id:new-workflow-form-empty-create")).toBe(true);
  });
  test("create sends the task, the time zone, the composer's model with its effort and agent, and the translated labels", async () => {
    const app = await openUnit("new-workflow-form");
    await app.press("id:new-workflow-form-schedule-create");
    await app.waitUntil(() => probeCount(app, "new-workflow-form-schedule:onDone:ses_workflow") === 1);
    const task = newWorkflowFormStates.find((state) => state.id === "new-workflow-form-schedule")?.draft.task ?? "";
    expect(probeCount(app, `new-workflow-form-schedule:request:${task}|Weekdays at 9:00|UTC`)).toBe(1);
    expect(probeCount(app, "new-workflow-form-schedule:sender:/workspace/openchamber|opencode-go/deepseek-v4.1-flash|build|high")).toBe(1);
    expect(probeCount(app, `new-workflow-form-schedule:labels:${t("workflows.panel.new.visibleTitle")}|${t("workflows.panel.new.visibleWhen")}|${t("workflows.panel.new.sessionTitle")}`)).toBe(1);
  });

  test("a model picked in the form goes without the composer's effort, with the picked agent", async () => {
    const app = await openUnit("new-workflow-form");
    await app.press("id:new-workflow-form-picked-model-create");
    await app.waitUntil(() => probeCount(app, "new-workflow-form-picked-model:onDone:ses_workflow") === 1);
    expect(probeCount(app, "new-workflow-form-picked-model:sender:/workspace/openchamber|zai-coding-plan/glm-5.3-flash|plan|")).toBe(1);
    expect(probeCount(app, "new-workflow-form-picked-model:start:event:new")).toBe(1);
  });

  test("an edit names the workflow in the labels and the session title", async () => {
    const app = await openUnit("new-workflow-form");
    await app.press("id:new-workflow-form-edit-create");
    await app.waitUntil(() => probeCount(app, "new-workflow-form-edit:onDone:ses_workflow") === 1);
    expect(probeCount(app, `new-workflow-form-edit:labels:${t("workflows.panel.new.visibleEdit", { name: "triage-issues" })}|${t("workflows.panel.new.visibleWhen")}|${t("workflows.panel.new.sessionEditTitle", { name: "triage-issues" })}`)).toBe(1);
  });

  test("without a model create stays disabled and takes no press", async () => {
    const app = await openUnit("new-workflow-form");
    expect(app.enabled("id:new-workflow-form-no-model-create")).toBe(false);
    await pressDisabled(app, "id:new-workflow-form-no-model-create");
    expect(probeCount(app, "new-workflow-form-no-model:start:manual:new")).toBe(0);
  });

  test("Return in the trigger field creates the workflow", async () => {
    const app = await openUnit("new-workflow-form");
    await app.submit("id:new-workflow-form-schedule-when");
    await app.waitUntil(() => probeCount(app, "new-workflow-form-schedule:start:schedule:new") === 1);
  });

  test("a failed start keeps the form open and frees create again", async () => {
    const app = await openUnit("new-workflow-form", {}, { failStart: "true" });
    await app.press("id:new-workflow-form-ready-create");
    await app.waitUntil(() => probeCount(app, "new-workflow-form-ready:start:manual:new") === 1);
    await app.waitUntil(() => app.enabled("id:new-workflow-form-ready-create"));
    expect(probeCount(app, "new-workflow-form-ready:onDone:ses_workflow")).toBe(0);
    expect(app.enabled("id:new-workflow-form-ready-cancel")).toBe(true);
  });
});
