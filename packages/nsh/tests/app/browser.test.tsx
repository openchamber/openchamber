import { describe, expect, open, test } from "nsh/test";

const openPanel = (scenario: string) =>
  open("./browser-app.tsx", { platform: "macos", width: 900, height: 700, host: { params: { scenario } } });

describe("BrowserPanel while preview isolation is unproven", () => {
  for (const scenario of ["active", "first", "none"]) {
    test(`${scenario} mounts no preview or fallback`, async () => {
      const app = await openPanel(scenario);
      expect(app.count("id:browser")).toBe(0);
      expect(app.count("id:browser-page")).toBe(0);
      expect(app.openedUrls()).toEqual([]);
    });
  }
});
