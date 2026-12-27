import { describe, expect, open, test } from "nsh/test";

const openPanel = (scenario: string, platform: "macos" | "ios" | "android" | "web" = "macos") =>
  open("./browser-app.tsx", { platform, width: 900, height: 700, host: { params: { scenario } } });

describe("BrowserPanel while preview isolation is unproven", () => {
  for (const [scenario, platform] of [["active", "macos"], ["first", "macos"], ["none", "macos"], ["active", "ios"], ["active", "android"]] as const) {
    test(`${scenario} mounts no preview or fallback on ${platform}`, async () => {
      const app = await openPanel(scenario, platform);
      expect(app.count("id:browser")).toBe(0);
      expect(app.count("id:browser-page")).toBe(0);
      expect(app.openedUrls()).toEqual([]);
    });
  }
});

describe("BrowserPanel on a Mac whose engine keeps pages apart", () => {
  const openMac = (scenario: string) => open("./browser-app.tsx", {
    platform: "macos", width: 900, height: 700, host: { params: { scenario } },
    modules: { "openchamber-native": { "BrowserNative.engineDrafts": () => true } },
  });

  test("a tab shows its address in the panel and opens nothing outside", async () => {
    const app = await openMac("first");
    await app.waitFor("id:browser-page");
    expect(app.count("id:browser-page")).toBe(1);
    expect(app.count("id:browser-empty")).toBe(0);
    expect(app.count("id:browser-failed")).toBe(0);
    expect(app.openedUrls()).toEqual([]);
  });

  test("a panel without a browser tab shows no page", async () => {
    const app = await openMac("none");
    expect(app.count("id:browser")).toBe(0);
  });

  test("a space's page is never made before its network rules", async () => {
    const app = await openMac("space");
    await app.waitFor("id:browser-toolbar");
    expect(app.count("id:browser-page")).toBe(0);
  });
});

describe("BrowserPanel on the web", () => {
  test("a tab shows its own address in a frame and never in the engine's web view", async () => {
    const app = await openPanel("first", "web");
    await app.waitFor("id:browser-page");
    expect(app.count("id:browser-page")).toBe(1);
    expect(app.count("id:browser-page-progress")).toBe(1);
    expect(app.count("id:browser-empty")).toBe(0);
    expect(app.openedUrls()).toEqual([]);
  });

  test("a panel without a browser tab shows no page", async () => {
    const app = await openPanel("none", "web");
    expect(app.count("id:browser")).toBe(0);
  });
});
