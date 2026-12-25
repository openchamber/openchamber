import { expect, open, test } from "nsh/test";

const OFFER = "text:Version 99.1.2 available.";

test("a new version the server announces is offered at once", async () => {
  const app = await open("./opencode-update-switch-app.tsx");
  await app.press("id:event");
  await app.waitFor("text:held:true");
  await app.press("id:answer");
  await app.waitFor(OFFER);
});

test("a version of the server the person left is not offered on the next one", async () => {
  const app = await open("./opencode-update-switch-app.tsx");
  await app.press("id:event");
  await app.waitFor("text:held:true");
  await app.press("id:switch");
  await app.waitFor("text:checks:2");
  await app.press("id:answer");
  await app.press("id:event");
  await app.waitFor("text:checks:3");
  expect(app.count(OFFER)).toBe(0);
});
