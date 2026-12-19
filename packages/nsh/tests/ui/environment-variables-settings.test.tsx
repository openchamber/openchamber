import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/environment-variables-settings/react.dark.layout.json";
import reactLight from "../../units/environment-variables-settings/react.light.layout.json";
import { ENVIRONMENT_SETTINGS_ID } from "../../src/ui/environment-variables-settings.states";
import { openUnit } from "../helpers/open-unit";

describe("EnvironmentVariablesSettings", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the section has React's height, ${scheme}`, async () => {
      const app = await openUnit("environment-variables-settings", { colorScheme: scheme });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === ENVIRONMENT_SETTINGS_ID);
      if (!expected) return;
      expectReactBox({ id: ENVIRONMENT_SETTINGS_ID, height: app.layout(`id:${ENVIRONMENT_SETTINGS_ID}`)?.height }, { id: ENVIRONMENT_SETTINGS_ID, height: expected.bounds.height });
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("environment-variables-settings");
    const texts = app.texts().join("\n");
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the loaded names and secrets reach the editor and the secrets list", async () => {
    const app = await openUnit("environment-variables-settings");
    await app.waitUntil(() => app.texts().join("\n").includes("ANTHROPIC_BASE_URL"));
    expect(app.texts().join("\n")).toContain("GITHUB_TOKEN");
    expect(app.count(`id:${ENVIRONMENT_SETTINGS_ID}-failed`)).toBe(0);
    expect(app.count(`id:${ENVIRONMENT_SETTINGS_ID}-restart-row`)).toBe(0);
  });
});
