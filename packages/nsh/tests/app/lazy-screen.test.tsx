import { describe, expect, open, test } from "nsh/test";

const openApp = () => open("./lazy-screen-app.tsx", { platform: "web", width: 600, height: 500 });

describe("a screen whose code loads when it first opens", () => {
  test("loads once, on the first open, and follows its props from then on", async () => {
    const app = await openApp();
    await app.waitFor("id:loads");
    expect(app.texts()).toContain("0");
    await app.press("id:toggle");
    await app.waitUntil(() => app.texts().includes("1"));
    expect(app.layout("id:page")).toBeNull();
    await app.press("id:rename");
    await app.press("id:arrive");
    await app.waitFor("id:page");
    expect(app.texts()).toContain("second open");
    await app.press("id:toggle");
    expect(app.texts()).toContain("second closed");
    await app.press("id:mount");
    expect(app.layout("id:page")).toBeNull();
    await app.press("id:mount");
    expect(app.texts()).toContain("second closed");
    expect(app.texts()).toContain("1");
  });

  test("a failed load of an engine module closes the screen with a notice, and the next open tries again", async () => {
    const app = await openApp();
    await app.waitFor("id:loads");
    await app.press("id:flaky");
    expect(app.texts()).toContain("flaky open");
    await app.waitUntil(() => app.texts().includes("flaky closed"));
    expect(app.texts()).toContain("notice");
    expect(app.texts()).not.toContain("came later");
    await app.press("id:flaky");
    await app.waitUntil(() => app.texts().includes("came later"));
  });
});
