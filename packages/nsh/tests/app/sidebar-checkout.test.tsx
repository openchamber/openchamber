import { expect, open, test } from "nsh/test";

test("opening a checkout from Remote instances leaves search, expands its project and scrolls the list to it", async () => {
  const app = await open("./sidebar-checkout-app.tsx", { width: 320, height: 640, platform: "macos" });
  await app.waitFor("text:Place 0");
  expect(app.shows("text:Place 20")).toBe(false);
  await app.type("label:Search sessions", "Task 3");
  await app.waitUntil(() => !app.shows("text:Place 0"));
  await app.press("id:reveal-20");
  await app.waitFor("text:Place 20");
  await app.waitFor("text:Task 20");
  const top = () => app.layout("text:Place 20")?.y ?? Infinity;
  await app.waitUntil(() => top() < 160);
  await app.wait(500);
  expect(top()).toBeGreaterThan(50);
  expect(top()).toBeLessThan(160);
});

test("on the phone the sessions sheet opens at the revealed checkout, not at the current session, every time", async () => {
  const app = await open("./sidebar-checkout-app.tsx", { width: 390, height: 760, platform: "ios" });
  for (const index of [20, 30]) {
    await app.press(`id:reveal-${index}`);
    await app.waitFor(`text:Task ${index}`);
    await app.wait(500);
    expect(app.shows(`text:Task ${index}`)).toBe(true);
    expect(app.shows("text:Task 0")).toBe(false);
    await app.press("id:ms-sessions-close");
    await app.waitUntil(() => !app.shows("id:ms-sessions-drawer"));
  }
});
