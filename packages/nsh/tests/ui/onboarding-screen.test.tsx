import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { onboardingScreenStates } from "../../src/ui/onboarding-screen.states";
import reactDark from "../../units/onboarding-screen/react.dark.layout.json";
import reactLight from "../../units/onboarding-screen/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("OnboardingScreen", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the default screen fills the frame as React's does, ${scheme}`, async () => {
      const app = await openUnit("onboarding-screen", { colorScheme: scheme });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === "onboarding-chooser");
      expectReactBox({ id: expected?.testID, height: app.layout("id:onboarding-chooser")?.height }, { id: expected?.testID, height: expected?.bounds.height });
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("onboarding-screen");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("every mode opens a screen", async () => {
    for (const state of onboardingScreenStates) {
      const app = await openUnit("onboarding-screen", {}, { state: state.id });
      expect({ id: state.id, shown: app.count(`id:${state.id}`) }).toEqual({ id: state.id, shown: 1 });
      expect(app.texts().length).toBeGreaterThan(0);
    }
  });
});
