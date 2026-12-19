import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { workStatusGoalRowStates } from "../../src/ui/work-status-goal-row.states";
import reactDark from "../../units/work-status-goal-row/react.dark.layout.json";
import reactLight from "../../units/work-status-goal-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...workStatusGoalRowStates];
const ACTIVE = "work-status-goal-row-active";
const PAUSED = "work-status-goal-row-paused";

describe("WorkStatusGoalRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("work-status-goal-row", { colorScheme: scheme });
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
    const app = await openUnit("work-status-goal-row");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("no goal draws nothing", async () => {
    const app = await openUnit("work-status-goal-row");
    expect(app.count("id:work-status-goal-row-none")).toBe(0);
  });

  test("an active goal offers pause, a paused or blocked one resume, a complete one neither", async () => {
    const app = await openUnit("work-status-goal-row");
    expect(app.accessibility(`id:${ACTIVE}-action`)?.label).toBe(t("chat.workStatus.goal.pause"));
    expect(app.accessibility(`id:${PAUSED}-action`)?.label).toBe(t("chat.workStatus.goal.resume"));
    expect(app.accessibility("id:work-status-goal-row-blocked-action")?.label).toBe(t("chat.workStatus.goal.resume"));
    expect(app.count("id:work-status-goal-row-complete-action")).toBe(0);
  });

  test("pausing and resuming set the goal status once", async () => {
    const app = await openUnit("work-status-goal-row");
    await app.press(`id:${ACTIVE}-action`);
    expect(probeCount(app, `${ACTIVE}:status:paused:/work/app`)).toBe(1);
    await app.press(`id:${PAUSED}-action`);
    expect(probeCount(app, `${PAUSED}:status:active:/work/app`)).toBe(1);
  });

  test("a failed status change shows an error toast", async () => {
    const app = await openUnit("work-status-goal-row", {}, { update: "fail" });
    await app.press(`id:${ACTIVE}-action`);
    await app.waitUntil(() => app.texts().includes(t("chat.workStatus.goal.updateFailed")));
  });

  test("the row opens the goal dialog and is named for it", async () => {
    const app = await openUnit("work-status-goal-row");
    expect(app.accessibility(`id:${ACTIVE}`)?.label).toBe(t("chat.workStatus.goal.open"));
  });
});
