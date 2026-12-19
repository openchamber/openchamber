import { expect, open, test } from "nsh/test";

test("replacing a webhook's address acts on the workflow that asked, not the one selected meanwhile", async () => {
  const app = await open("./workflow-webhook-target-app.tsx", { width: 900, height: 700, platform: "macos" });
  await app.waitFor("id:webhook-rotate");
  await app.press("id:webhook-rotate");
  await app.waitFor("id:webhook-confirm-popup");
  await app.keyboard.press("f6");
  await app.waitUntil(() => app.texts().includes("shown:second"));
  await app.press("id:webhook-confirm-action");
  await app.waitUntil(() => !app.texts().includes("reloaded:none"));
  expect(app.texts()).toContain("rotated:/work/first:first");
  expect(app.texts()).toContain("reloaded:/work/first");
});
