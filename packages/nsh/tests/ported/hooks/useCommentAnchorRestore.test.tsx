import { expect, open, test } from "nsh/test";

const fixture = () => open("./useCommentAnchorRestore-app.tsx", { platform: "macos" });

test("keeps the attached quote, coalesces changes, and publishes the restored anchor geometry", async () => {
  const app = await fixture();
  await app.press("id:notify");
  expect(app.texts()).toContain("requested:0");
  await app.press("id:detach");
  await app.waitUntil(() => app.texts().includes("requested:1"));
  expect(app.texts()).toContain("target:assistant-message:selected");
  await app.press("id:finish");
  expect(app.texts()).toContain("restored:12:34:40");
  await app.press("id:notify");
  expect(app.texts()).toContain("requested:1");
});

test("ignores an asynchronous range measured before the comment closed", async () => {
  const app = await fixture();
  await app.press("id:detach");
  await app.waitUntil(() => app.texts().includes("requested:1"));
  await app.press("id:disable");
  await app.press("id:finish");
  expect(app.texts()).not.toContain("restored:12:34:40");
});
