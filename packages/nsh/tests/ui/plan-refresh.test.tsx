import { expect, open, test } from "nsh/test";

const openPlan = async (holdRead = false) => {
  const app = await open("./plan-refresh-app.tsx", {
    platform: "macos", width: 600, height: 560, host: { params: { holdRead: String(holdRead) } },
  });
  await app.waitFor("text:Markdown renderer ready");
  await app.press("label:Open plan");
  await app.waitUntil(() => app.texts().some((text) => text.includes("First step")));
  return app;
};

test("an open plan's preview refreshes when the Markdown renderer was already loaded", async () => {
  const app = await openPlan();
  await app.press("label:Edit file");
  await app.waitFor("text:Updated plan");
  await app.waitUntil(() => app.texts().some((text) => text.includes("Agent rewrote the step")));
  expect(app.texts()).not.toContain("First step");
  await app.wait(400);
  expect(app.storage().lastSave).toBeUndefined();
});

test("a read started before a pending local edit does not replace the draft", async () => {
  const app = await openPlan(true);
  await app.press("id:plan-mode");
  await app.press("label:Read from disk");
  await app.waitFor("text:Reads: 1");
  await app.type("id:plan-editor", "\nUser's draft");
  await app.waitUntil(() => (app.storage().lastSave ?? "").includes("User's draft"));
  await app.press("label:Edit file");
  await app.press("id:plan-mode");
  await app.waitUntil(() => app.texts().some((text) => text.includes("User's draft")));
  expect(app.texts()).not.toContain("Updated plan");
  expect(app.storage().lastSave).not.toContain("Agent rewrote the step");
  await app.press("label:Resolve save");
});
