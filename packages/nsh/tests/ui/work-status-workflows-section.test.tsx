import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactTexts } from "../helpers/react-text";

import {
  workflowRowIds,
  workflowRunActionIds,
  workStatusWorkflowsSectionStates,
} from "../../src/ui/work-status-workflows-section.states";
import reactDark from "../../units/work-status-workflows-section/react.dark.layout.json";
import reactLight from "../../units/work-status-workflows-section/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = workStatusWorkflowsSectionStates.flatMap((state) => [
  state.id,
  ...workflowRowIds(state),
  ...state.runs.flatMap((run) => workflowRunActionIds(state, run)),
]);

const PANEL = "work-status-workflows-section-panel";
const TREE = "work-status-workflows-section-tree";

describe("WorkStatusWorkflowsSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("work-status-workflows-section", { colorScheme: scheme });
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
    const app = await openUnit("work-status-workflows-section");
    expectReactTexts(app, reactLight.nodes);
  });

  test("runs are listed newest first, and the summary counts the open ones", async () => {
    const app = await openUnit("work-status-workflows-section");
    const ys = ["run-approval", "run-review", "run-waiting", "run-done"].map((run) => app.layout(`id:${PANEL}-run-${run}`)?.y ?? -1);
    expect(ys.every((y, index) => index === 0 || y > ys[index - 1])).toBe(true);
    expect(app.texts()).toContain("3/7");
  });

  test("with the panel, a run row opens the run there and shows its progress, wait or resume", async () => {
    const app = await openUnit("work-status-workflows-section");
    await app.press("role:button[Open audit-routes in the Workflows panel. Running]");
    expect(probeCount(app, `${PANEL}:panel:run-review`)).toBe(1);
    expect(app.texts()).toContain("Audit 0/3");
    expect(app.count(`id:${PANEL}-run-run-review-stop`)).toBe(0);
    expect(app.count(`id:${PANEL}-run-run-failed-resume`)).toBe(1);
    expect(app.count(`id:${PANEL}-run-run-old-resume`)).toBe(0);
    expect(app.count(`id:${PANEL}-agent-audit-1`)).toBe(0);
  });

  test("each run action calls its handler once", async () => {
    const app = await openUnit("work-status-workflows-section");
    await app.press(`id:${PANEL}-run-run-approval-approve`);
    await app.press(`id:${PANEL}-run-run-approval-decline`);
    await app.press(`id:${PANEL}-run-run-failed-resume`);
    await app.press(`id:${TREE}-run-run-review-stop`);
    expect([
      probeCount(app, `${PANEL}:approve:run-approval`),
      probeCount(app, `${PANEL}:decline:run-approval`),
      probeCount(app, `${PANEL}:resume:run-failed`),
      probeCount(app, `${TREE}:stop:run-review`),
    ]).toEqual([1, 1, 1, 1]);
    expect(probeCount(app, `${PANEL}:panel:run-approval`)).toBe(0);
  });

  test("without the panel, open runs show their phases and agents, and a press folds or unfolds a run", async () => {
    const app = await openUnit("work-status-workflows-section");
    expect(app.count(`id:${TREE}-run-run-review-phase-0`)).toBe(1);
    expect(app.count(`id:${TREE}-agent-audit-1`)).toBe(1);
    expect(app.count(`id:${TREE}-run-run-done-phase-0`)).toBe(0);
    const texts = app.texts();
    for (const text of ["Find", "2/2", "Audit", "0/3", "Other agents", "1/1", "Reused", "Failed"]) expect(texts).toContain(text);
    expect(app.accessibility(`id:${TREE}-run-run-review`)).toMatchObject({ role: "button", name: "audit-routes. Running" });
    await app.press(`id:${TREE}-run-run-review`);
    expect(app.count(`id:${TREE}-agent-audit-1`)).toBe(0);
    await app.press(`id:${TREE}-run-run-review`);
    expect(app.count(`id:${TREE}-agent-audit-1`)).toBe(1);
  });

  test("an agent row opens its session, and a waiting agent says what it waits for", async () => {
    const app = await openUnit("work-status-workflows-section");
    expect(app.accessibility(`id:${TREE}-agent-audit-1`)).toMatchObject({ role: "button", name: "Open agent Audit routes/session.ts. Working" });
    await app.press(`id:${TREE}-agent-audit-1`);
    expect(probeCount(app, `${TREE}:child:ses_audit-1`)).toBe(1);
    const texts = app.texts();
    expect(texts).toContain("asked a question");
    expect(app.count("role:button[Open agent Request write access. needs permission]")).toBe(1);
  });
});
