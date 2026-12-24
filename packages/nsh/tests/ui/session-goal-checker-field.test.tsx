import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { sessionGoalFieldStates } from "../../src/ui/session-goal-checker-field.states";
import reactDark from "../../units/session-goal-checker-field/react.dark.layout.json";
import reactLight from "../../units/session-goal-checker-field/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const states = sessionGoalFieldStates.filter((state) => !state.behaviorOnly);
const ids = states.flatMap((state) => [state.id, `${state.id}-note`, `${state.id}-reset`]);
const behavior = () => openUnit("session-goal-checker-field", {}, { behavior: "true" });

describe("SessionGoalCheckerField", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every field is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("session-goal-checker-field", { colorScheme: scheme });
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
    const app = await openUnit("session-goal-checker-field");
    expectReactTexts(app, reactLight.nodes);
  });

  test("without Jev the small model checks the goal and the note says Jev is missing, with set-up offered", async () => {
    const app = await openUnit("session-goal-checker-field");
    const texts = app.texts().join("\n");
    expect(texts).toContain(t("settings.openchamber.visual.goal.checker.jevMissing"));
    expect(texts).toContain(t("settings.jevAccess.setUp"));
    await app.press(`id:goal-checker >> text:${t("settings.jevAccess.setUp")}`);
    expect(probeCount(app, "goal-checker:providers")).toBe(1);
  });

  test("with Jev and the classifier chosen, the access note replaces the small model note", async () => {
    const app = await behavior();
    expect(app.count("id:goal-checker-jev-note")).toBe(0);
  });

  test("at the default the reset is disabled; away from it, reset restores the default", async () => {
    const app = await openUnit("session-goal-checker-field");
    expect(app.enabled("id:goal-max-turns-reset")).toBe(false);
    expect(app.accessibility("id:goal-max-turns-reset")?.name).toBe(t("settings.openchamber.visual.goal.maxTurnsResetAria"));
    const changed = await behavior();
    expect(changed.enabled("id:goal-max-turns-reset")).toBe(true);
    await changed.press("id:goal-max-turns-reset");
    expect(changed.enabled("id:goal-max-turns-reset")).toBe(false);
    expect(changed.enabled("id:goal-max-turns-disabled-reset")).toBe(false);
  });

  test("the seconds show only for a custom timeout", async () => {
    const app = await openUnit("session-goal-checker-field", {}, { timeout: "true" });
    expect(app.count("id:goal-audit-timeout-seconds")).toBe(0);
    await app.press(`id:goal-audit-timeout-mode >> text:${t("settings.openchamber.visual.goal.auditTimeout.custom")}`);
    await app.waitFor("id:goal-audit-timeout-seconds");
    await app.press(`id:goal-audit-timeout-mode >> text:${t("settings.openchamber.visual.goal.auditTimeout.default")}`);
    await app.waitFor("id:goal-audit-timeout-seconds", { state: "gone" });
  });
});
