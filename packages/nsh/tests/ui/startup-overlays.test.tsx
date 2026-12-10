import { describe, expect, test } from "nsh/test";

import { OVERLAY_FRAME, SLOW_START_HINT_DELAY_MS, startupStrings } from "../../src/ui/startup-overlays.states";
import { openUnit } from "../helpers/open-unit";

const frame = { width: OVERLAY_FRAME.width, height: OVERLAY_FRAME.height };

describe("AppStartupOverlay", () => {
  test("a start still on the logo after ten seconds says it is slow", async () => {
    const app = await openUnit("startup-overlays", { ...frame, clock: {} });
    await app.wait(SLOW_START_HINT_DELAY_MS - 1);
    expect(app.texts()).not.toContain(startupStrings.slow);
    expect(app.shows("id:startup-logo")).toBe(true);
    await app.wait(1);
    expect(app.texts()).toContain(startupStrings.slow);
  });

  test("a start that finishes in time never shows the hint and fades away", async () => {
    const app = await openUnit("startup-overlays", { ...frame, clock: {} });
    await app.wait(SLOW_START_HINT_DELAY_MS - 1);
    await app.keyboard.press("mod+r");
    await app.wait(SLOW_START_HINT_DELAY_MS);
    expect(app.texts()).not.toContain(startupStrings.slow);
    expect(app.count("id:startup")).toBe(0);
  });

  test("a start that begins again waits its own ten seconds", async () => {
    const app = await openUnit("startup-overlays", { ...frame, clock: {} });
    await app.wait(SLOW_START_HINT_DELAY_MS);
    expect(app.texts()).toContain(startupStrings.slow);
    await app.keyboard.press("mod+r");
    await app.keyboard.press("mod+r");
    expect(app.texts()).not.toContain(startupStrings.slow);
    await app.wait(SLOW_START_HINT_DELAY_MS);
    expect(app.texts()).toContain(startupStrings.slow);
  });
});

describe("ConfigUpdateOverlay", () => {
  test("shows the logo over the screen only while a config update runs", async () => {
    const app = await openUnit("startup-overlays", frame);
    expect(app.count("id:config")).toBe(0);
    await app.keyboard.press("mod+u");
    expect(app.shows("id:config-logo")).toBe(true);
    await app.keyboard.press("mod+u");
    expect(app.count("id:config")).toBe(0);
  });
});
