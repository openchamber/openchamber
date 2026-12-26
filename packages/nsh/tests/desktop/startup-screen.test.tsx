import { describe, expect, open, test } from "nsh/test";

import theme from "../../theme/themes/openchamber.theme.json";

describe("StartupScreen", () => {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`has the theme's background and text colour in ${colorScheme}`, async () => {
      const app = await open("./startup-screen-app.tsx", { platform: "macos", colorScheme });
      const colors = theme.cssVars[colorScheme];
      expect(app.viewStyle("id:desktop-startup")?.backgroundColor).toBe(colors.background);
      expect(app.spanStyle("text:Connecting to OpenChamber…").color).toBe(colors["muted-foreground"]);
    });
  }

  test("a failure replaces the text and offers a restart", async () => {
    const app = await open("./startup-screen-app.tsx", { platform: "macos" });
    expect(app.texts()).toContain("Connecting to OpenChamber…");
    await app.press("id:fail");
    expect(app.texts()).toContain("Could not start OpenChamber.");
    expect(app.texts()).not.toContain("Connecting to OpenChamber…");
    await app.press("text:Restart OpenChamber");
    expect(app.texts()).toContain("restarts 1");
  });
});
