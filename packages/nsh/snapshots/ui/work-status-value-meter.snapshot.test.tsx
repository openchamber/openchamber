import os from "os";
import { expect, test } from "nsh/test";

import { workStatusValueMeterLayouts, workStatusValueMeterPhases } from "../../src/ui/work-status-value-meter.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";

const unit = "work-status-value-meter";
const [initial, updated] = workStatusValueMeterPhases;

for (const { id } of workStatusValueMeterLayouts) {
  for (const scheme of ["light", "dark"] as const) {
    test(`${unit} captures both phases (${id}, ${scheme})`, async () => {
      const app = await openUnit(unit, { platform: "linux", colorScheme: scheme }, { "work-status-layout": id });
      const fixture = app.layout("id:fixture");
      expect(fixture).not.toBeNull();
      if (!fixture || headless(app)) return;

      await app.setViewport(Math.ceil(fixture.width), Math.ceil(fixture.height));
      expect(app.layout("id:fixture")?.clipped).toBe(false);
      await app.waitFor(`text:${initial.percent.toFixed(1)}%`);
      await app.screenshot(`units/${unit}/${os.platform()}.${id}-${initial.id}.${scheme}.png`);

      await app.host.send("work-status-value-meter:phase", updated.id);
      await app.waitFor(`text:${updated.percent.toFixed(1)}%`);
      expect(app.texts()).not.toContain(`${initial.percent.toFixed(1)}%`);
      await app.screenshot(`units/${unit}/${os.platform()}.${id}-${updated.id}.${scheme}.png`);
    });
  }
}
