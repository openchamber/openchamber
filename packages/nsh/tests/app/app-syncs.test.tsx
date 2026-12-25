import { expect, open, test } from "nsh/test";

const NOTICE = "text:Acme: Work hit its usage limit, switched to Home";

test("the app reads the usage providers again when they change, and says when a limit switched the account", async () => {
  const app = await open("./app-syncs-app.tsx");
  await app.press("id:app");
  await app.press("id:providers");
  await app.waitFor("text:provider-reads:1");
  await app.press("id:limit");
  await app.waitFor(NOTICE);
});

test("a panel window follows the usage providers and leaves the notices to its owner", async () => {
  const app = await open("./app-syncs-app.tsx");
  await app.press("id:panel");
  await app.press("id:limit");
  await app.press("id:providers");
  await app.waitFor("text:provider-reads:1");
  expect(app.count(NOTICE)).toBe(0);
});

test("an app that left the screen stops following, and one shown again follows once", async () => {
  const app = await open("./app-syncs-app.tsx");
  await app.press("id:toggle");
  await app.waitFor("text:owned");
  await app.press("id:toggle");
  await app.press("id:providers");
  await app.press("id:toggle");
  await app.waitFor("text:owned");
  expect(app.count("text:provider-reads:0")).toBe(1);
  await app.press("id:providers");
  await app.waitFor("text:provider-reads:1");
});
