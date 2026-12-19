import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import reactDark from "../../units/session-goal-button/react.dark.layout.json";
import reactLight from "../../units/session-goal-button/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const P = "session-goal-button";
const SESSION = `${P}-session`;

describe("SessionGoalButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(P, { colorScheme: scheme });
      for (const node of react.nodes) {
        if (!node.testID || !node.testID.startsWith(`${P}-`)) continue;
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(P);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("an armed goal button offers to disarm, and pressing it disarms once", async () => {
    const app = await openUnit(P);
    const node = app.accessibility(`id:${SESSION}-button`);
    expect({ role: node?.role, name: node?.name, selected: node?.selected }).toEqual({
      role: "button", name: t("chat.goal.button.disarmAria"), selected: true,
    });
    await app.press(`id:${SESSION}-button`);
    expect(probeCount(app, `${SESSION}:armed:false`)).toBe(1);
    await app.waitUntil(() => app.accessibility(`id:${SESSION}-button`)?.name === t("chat.goal.button.armAria"));
    expect(app.count(`id:${P}-counter-counter`)).toBe(0);
  });

  test("a disarmed button arms", async () => {
    const app = await openUnit(P, {}, { armed: "false" });
    expect(app.accessibility(`id:${SESSION}-button`)?.selected).toBe(false);
    await app.press(`id:${SESSION}-button`);
    expect(probeCount(app, `${SESSION}:armed:true`)).toBe(1);
  });

  test("without a session or a draft there is no button", async () => {
    const app = await openUnit(P);
    expect(app.count(`id:${P}-hidden-button`)).toBe(0);
    expect(app.count(`id:${P}-draft-button`)).toBe(1);
  });

  test("with a goal the button manages it instead of arming", async () => {
    const app = await openUnit(P, {}, { goal: "active" });
    expect(app.accessibility(`id:${SESSION}-button`)?.name).toBe(t("chat.goal.button.manageAria"));
    await app.press(`id:${SESSION}-button`);
    expect(probeCount(app, `${SESSION}:armed:false`)).toBe(0);
  });

  test("without a small model the button says so and does not arm", async () => {
    const app = await openUnit(P, {}, { noSmallModel: "true", armed: "false" });
    expect(app.accessibility(`id:${SESSION}-button`)?.name).toBe(t("chat.goal.button.noSmallModel"));
    await app.press(`id:${SESSION}-button`);
    expect(probeCount(app, `${SESSION}:armed:true`)).toBe(0);
  });

  test("the counter shows the length against the limit, and nothing for an empty objective", async () => {
    const app = await openUnit(P);
    expect(app.texts()).toContain("120/5000");
    expect(app.texts()).toContain("6000/5000");
    expect(app.count(`id:${P}-counter-empty-counter`)).toBe(0);
    expect(app.accessibility(`id:${P}-counter-counter`)?.label).toBe(t("chat.goal.counter.aria"));
  });
});
