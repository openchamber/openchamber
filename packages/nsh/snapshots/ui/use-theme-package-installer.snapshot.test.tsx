import { expect, test } from "nsh/test";

import { installerFixtureIDs as ids, themePackageInstallerStates } from "../../src/ui/use-theme-package-installer.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const colorScheme of ["light", "dark"] as const) {
  for (const { id, start, mode, width, height } of themePackageInstallerStates) {
    test(`${id} in ${colorScheme}`, async () => {
      const app = await openUnit(id, { colorScheme, width, height });
      const target = start === "link" ? ids.link
        : mode === "replace" ? ids.replace
          : start === "install" && mode !== "busy" ? ids.toast : ids.start;
      await app.waitFor(`id:${target}`);
      expect(app.layout("id:fixture")?.clipped).toBe(false);
      if (!headless(app)) {
        const suffix = id.slice("use-theme-package-installer".length);
        await app.screenshot(`units/use-theme-package-installer/macos${suffix}.${colorScheme}.png`);
      }
    });
  }
}
