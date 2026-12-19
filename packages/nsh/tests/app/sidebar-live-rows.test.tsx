import { expect, open, test } from "nsh/test";

test("a project's menu stays open when the sidebar list under it changes", async () => {
  const app = await open("./sidebar-live-rows-app.tsx", { width: 900, height: 700, platform: "macos" });
  await app.waitFor("text:Second project");
  await app.rightClick("text:Second project");
  await app.waitFor("text:Close project");
  expect(app.texts()).toContain("updates:0");
  await app.keyboard.press("f6");
  await app.waitUntil(() => app.texts().includes("Renamed project"));
  expect(app.count("text:Close project")).toBe(1);
});
