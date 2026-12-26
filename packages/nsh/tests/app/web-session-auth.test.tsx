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

test("the home folder is read beside the sign-in check, and a locked server's refusal stores none", async () => {
  const app = await open("./web-session-auth-app.tsx", { platform: "web" });
  await app.press("id:check");
  await app.waitFor("text:gate:locked");
  expect(app.texts()).toContain("home:none");
  await app.press("id:hold");
  await app.press("id:check");
  await app.waitFor("text:home:/home/me");
  expect(app.texts()).toContain("gate:locked");
  await app.press("id:release");
  await app.waitFor("text:gate:authenticated");
});

test("a check that was replaced stores no home folder", async () => {
  const app = await open("./web-session-auth-app.tsx", { platform: "web" });
  await app.press("id:hold");
  await app.press("id:release");
  await app.press("id:replaced");
  await app.waitFor("text:gate:authenticated");
  await app.waitFor("text:loaded:true");
  expect(app.texts()).toContain("home:none");
});
