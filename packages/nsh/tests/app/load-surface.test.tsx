import { describe, expect, open, test } from "nsh/test";

describe("a screen whose code loads late", () => {
  test("closes with a notice when an engine module cannot be fetched, and the next open tries again", async () => {
    const app = await open("./load-surface-app.tsx", { platform: "web", width: 600, height: 500 });
    await app.waitFor("id:open");
    await app.press("id:open");
    expect(app.texts()).toContain("screen open");
    await app.waitUntil(() => app.texts().includes("screen closed"));
    expect(app.texts()).toContain("notice");
    expect(app.texts()).toContain("not loaded");
    await app.press("id:open");
    await app.waitUntil(() => app.texts().includes("came later"));
    expect(app.texts()).toContain("screen open");
  });
});
