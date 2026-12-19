import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { projectSettingsBitsProjectSetupUnavailableStates, projectSettingsBitsStates } from "../../src/ui/project-settings-bits.states";
import reactDark from "../../units/project-settings-bits/react.dark.layout.json";
import reactLight from "../../units/project-settings-bits/react.light.layout.json";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "project-settings-bits";
const states = [...projectSettingsBitsStates, ...projectSettingsBitsProjectSetupUnavailableStates];

describe("ProjectScopeChip and ProjectSetupUnavailable", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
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
      expectHeightsAndFills(app, react);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a shared project is the team's, a personal one is yours", async () => {
    const app = await openUnit(UNIT);
    expect(app.texts()).toContain("Team");
    expect(app.texts()).toContain("Only me");
  });

  test("a failed read offers a retry that reloads once; loading says so", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:project-setup-loading-retry")).toBe(0);
    expect(app.accessibility("id:project-setup-failed-retry")?.role).toBe("button");
    await app.press("id:project-setup-failed-retry");
    expect(probeCount(app, "project-setup-failed:reload")).toBe(1);
  });
});
