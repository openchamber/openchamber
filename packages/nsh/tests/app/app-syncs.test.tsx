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

test("the cleanup of old sessions waits for the settings of the server", async () => {
  const app = await open("./app-syncs-app.tsx");
  await app.press("id:cleanup");
  await app.press("id:app");
  await app.press("id:providers");
  await app.waitFor("text:provider-reads:1");
  expect(app.count("text:list-reads:0")).toBe(1);
  await app.press("id:settings");
  await app.waitFor("text:list-reads:1");
});

test("a press or a key on the page around the app lets a due cleanup run again", async () => {
  const app = await open("./app-syncs-app.tsx");
  await app.press("id:cleanup");
  await app.press("id:app");
  await app.press("id:settings");
  await app.waitFor("text:list-reads:1");
  await app.press("id:page-press");
  await app.waitFor("text:list-reads:2");
  await app.press("id:page-key");
  await app.waitFor("text:list-reads:3");
});

test("an app that quits reports itself hidden once, whatever takes the focus after that", async () => {
  const app = await open("./app-syncs-app.tsx", { platform: "macos" });
  await app.press("id:app");
  await app.waitFor("text:reports:1");
  await app.press("id:quit");
  await app.waitFor("text:reports:2");
  await app.press("id:blur");
  await app.press("id:providers");
  await app.waitFor("text:provider-reads:1");
  expect(app.count("text:reports:2")).toBe(1);
});
