import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { sessionGoalRowStates } from "../../src/ui/session-goal-row.states";
import interactions from "../../units/session-goal-row/interactions.json";
import reactDark from "../../units/session-goal-row/react.dark.layout.json";
import reactLight from "../../units/session-goal-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "session-goal-row";
const evaluating = "id:session-goal-row-evaluating";
const waiting = "Attente des sous-agents…";
const evaluation = "Évaluation…";
const pauseLabel = "Mettre en pause";
const resumeLabel = "Reprendre";

function probeName(state: string, next: "active" | "paused") {
  return `${unit}-${state}:ses_${state}:/session-goal-fixture:${next}`;
}

async function openGoals() {
  const app = await openUnit(unit, { clock: {} });
  await app.waitFor(evaluating);
  return app;
}

describe("SessionGoalRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(evaluating);
      for (const { id } of sessionGoalRowStates) {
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
    const app = await openGoals();
    await app.waitFor(`id:${unit}-paused-usage`);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a paused row hides its usage below the container breakpoint", async () => {
    const app = await openGoals();
    await app.waitFor(`id:${unit}-paused-usage`);
    expect(app.shows(`id:${unit}-narrow-usage`)).toBe(false);
    expect(app.shows(`id:${unit}-active-usage`)).toBe(true);
  });

  test("an idle active goal evaluates unless a subagent of its session is running", async () => {
    const app = await openGoals();
    const status = `${evaluating}-status-active`;
    expect(app.shows(`${status} >> text:${evaluation}`)).toBe(true);
    expect(app.shows(`id:${unit}-subagents-status-active >> text:${waiting}`)).toBe(true);

    await app.host.send("session-goal-row:activity", "child");
    expect(app.shows(`${status} >> text:${waiting}`)).toBe(true);
    expect(app.shows(`${status} >> text:${evaluation}`)).toBe(false);

    await app.host.send("session-goal-row:activity", "");
    expect(app.shows(`${status} >> text:${evaluation}`)).toBe(true);

    await app.host.send("session-goal-row:activity", "unrelated");
    expect(app.shows(`${status} >> text:${evaluation}`)).toBe(true);
  });

  test("names the row and its action, and omits the action on a completed goal", async () => {
    const app = await openGoals();
    for (const { id, props } of sessionGoalRowStates) {
      if (!props.goal || !props.sessionId) {
        expect(app.shows(`id:${id}`)).toBe(false);
        continue;
      }
      expect(app.accessibility(`id:${id}`)).toMatchObject({
        role: "group", label: "Objectif de session — ouvrir les détails",
      });
      const action = `id:${id}-action`;
      if (props.goal.status === "complete") {
        expect(app.shows(action)).toBe(false);
      } else {
        expect(app.accessibility(action)).toMatchObject({
          role: "button", name: props.goal.status === "active" ? pauseLabel : resumeLabel,
          disabled: props.busy === true,
        });
      }
    }
  });

  test("a disabled action cannot issue a status change", async () => {
    const app = await openGoals();
    const action = `id:${unit}-busy-action`;
    expect(app.enabled(action)).toBe(false);
    await expect(app.press(action)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, probeName("busy", "active"))).toBe(0);
  });

  test("a status change disables subsequent presses while the write is pending", async () => {
    const app = await openGoals();
    const action = `id:${unit}-active-action`;
    await app.press(action);
    await app.waitUntil(() => !app.enabled(action));
    await expect(app.press(action)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, probeName("active", "paused"))).toBe(1);
  });

  test("the goals preference hides an existing goal", async () => {
    const app = await openUnit(unit, {}, { goalsDisabled: "true" });
    // The frames appear with the French strings. Without a row they are empty, so only their widths show.
    await app.waitUntil(() => (app.layout("id:fixture")?.width ?? 0) > 500);
    for (const { id } of sessionGoalRowStates) expect(app.count(`id:${id}`)).toBe(0);
  });

  test("blocked and budget-limited goals both resume through the regular action", async () => {
    const app = await openGoals();
    for (const state of ["blocked", "budget-limited"]) {
      await app.press(`id:${unit}-${state}-action`);
      await app.waitFor(`id:${unit}-${state}-status-active`);
      expect(probeCount(app, probeName(state, "active"))).toBe(1);
    }
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openGoals();
      const action = `id:${from}-action`;
      const restingFill = app.viewStyle(action)?.backgroundColor;
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      if (id.includes("-hover-")) {
        expect(app.shows(`id:${from}-tooltip`)).toBe(true);
      } else if (id.endsWith("-focus-action")) {
        expect(app.viewStyle(action)?.backgroundColor).not.toBe(restingFill);
      } else if (id.endsWith("-resume-failed")) {
        expect(app.texts()).toContain("Échec de la mise à jour de l'objectif");
        expect(app.shows(`id:${from}-status-blocked`)).toBe(true);
        expect(app.enabled(action)).toBe(true);
        expect(probeCount(app, probeName("failure", "active"))).toBe(1);
      } else {
        const state = from.slice(unit.length + 1);
        const next = state === "paused" ? "active" : "paused";
        expect(probeCount(app, probeName(state, next))).toBe(1);
        expect(app.accessibility(`id:${from}-action`)?.name).toBe(next === "active" ? pauseLabel : resumeLabel);
      }
    });
  }
});
