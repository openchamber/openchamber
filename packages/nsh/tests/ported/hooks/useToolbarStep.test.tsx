import { expect, open, test } from "nsh/test";

test("the open menu follows action folding and reads the latest value when reopened", async () => {
  const app = await open("./toolbar-step-app.tsx");
  await app.waitFor("text:Review on toolbar");
  await app.press("id:toggle-fold");
  await app.waitFor("text:Review in menu");
  await app.press("id:toggle-menu");
  await app.press("id:toggle-fold");
  expect(app.texts()).toContain("Review in menu");
  await app.press("id:toggle-menu");
  await app.waitFor("text:Review on toolbar");
});
