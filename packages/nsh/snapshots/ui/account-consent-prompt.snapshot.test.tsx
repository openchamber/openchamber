import os from "os";
import { expect, test } from "nsh/test";

import { accountConsentPromptStates } from "../../src/ui/account-consent-prompt.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";

const unit = "account-consent-prompt";
const platform = os.platform() === "linux" ? "linux" : "macos";

for (const colorScheme of ["light", "dark"] as const) {
  for (const { id, width, height, props } of accountConsentPromptStates) {
    test(`${id} fixture, ${colorScheme}`, async () => {
      const app = await openUnit(unit, { width, height, colorScheme, platform }, { state: id });
      if (props.current) await app.waitFor(`id:${id}`);
      expect(app.layout("id:fixture")?.width).toBe(width);
      if (headless(app)) return;
      const suffix = id === `${unit}-base` ? "" : `.${id.slice(unit.length + 1)}`;
      await app.screenshot(`units/${unit}/${platform}${suffix}.${colorScheme}.png`);
    });
  }
}
