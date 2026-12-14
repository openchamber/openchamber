import { expect, test } from "nsh/test";

import { sourceControlBindingSettingsStates } from "../../src/ui/source-control-binding-settings.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const colorScheme of ["light", "dark"] as const) {
  for (const { id, width, height, props } of sourceControlBindingSettingsStates) {
    test(`${id} fixture, ${colorScheme}`, async () => {
      const app = await openUnit("source-control-binding-settings", { colorScheme, width, height }, { state: id });
      await app.waitFor(`id:${props.open ? id : `${id}-trigger`}`);
      expect(app.layout("id:fixture")).not.toBeNull();
      if (headless(app)) return;
      const variant = id.replace("source-control-binding-settings-", "");
      await app.screenshot(`units/source-control-binding-settings/${variant}.${colorScheme}.png`);
    });
  }
}
