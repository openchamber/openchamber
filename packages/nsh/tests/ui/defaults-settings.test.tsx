import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { DEFAULTS_SETTINGS_ID, SESSION_CONTEXT_SETTINGS_ID } from "../../src/ui/defaults-settings.states";
import reactDark from "../../units/defaults-settings/react.dark.layout.json";
import reactLight from "../../units/defaults-settings/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("DefaultsSettings", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`both sections have React's height, ${scheme}`, async () => {
      const app = await openUnit("defaults-settings", { colorScheme: scheme });
      for (const id of [DEFAULTS_SETTINGS_ID, SESSION_CONTEXT_SETTINGS_ID]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        await app.waitFor(`id:${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height }, { id, height: expected.bounds.height });
      }
    });
  }

  test("shows the section titles once the saved settings load", async () => {
    const app = await openUnit("defaults-settings");
    await app.waitFor(`id:${DEFAULTS_SETTINGS_ID}`);
    const texts = app.texts().join("\n");
    expect(texts).toContain("Other models");
    expect(texts).toContain("Prompt cache");
  });
});
