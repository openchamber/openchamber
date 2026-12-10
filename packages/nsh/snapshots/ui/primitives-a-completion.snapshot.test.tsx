import { expect, test } from "nsh/test";
import { openUnit } from "../../tests/helpers/open-unit";

for (const unit of ["about-logo", "about-dialog", "attached-overlay-scrollbar", "action-toolbar", "context-usage-display", "code-mirror-editor", "command-palette"]) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`${unit}, ${colorScheme}`, async () => {
      const app = await openUnit(unit, { colorScheme });
      const frame = app.layout("id:fixture");
      expect(frame).not.toBe(null);
      if (!frame) return;
      await app.setViewport(Math.ceil(frame.width), Math.ceil(frame.height));
      expect(app.layout("id:fixture")?.clipped).toBe(false);
      try { app.workCounts(); } catch {
        await app.screenshot(`units/${unit}/macos.${colorScheme}.png`);
      }
    });
  }
}
