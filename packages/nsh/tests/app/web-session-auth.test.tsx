import { expect, open, test } from "nsh/test";

test("the sign-in check starts the session list on an open server and not on a locked one", async () => {
  const app = await open("./web-session-auth-app.tsx", { platform: "web" });
  await app.press("id:check");
  await app.waitFor("text:gate:locked");
  expect(app.texts()).toContain("lists:none");
  await app.press("id:unlock");
  await app.waitFor("text:gate:authenticated");
  await app.waitFor("text:loaded:true");
  expect(app.texts()).toContain("lists:roots");
});

test("the shell reads a list that was loaded before it once more, for the events nobody heard", async () => {
  const app = await open("./web-session-auth-app.tsx", { platform: "web" });
  await app.press("id:unlock");
  await app.waitFor("text:loaded:true");
  await app.press("id:shell");
  await app.waitFor("text:shell");
  await app.waitFor("text:lists:roots,roots");
});
