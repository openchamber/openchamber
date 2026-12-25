import { expect, open, test } from "nsh/test";

const openPage = (platform: "web" | "macos") => open("./appearance-page-app.tsx", { platform, width: 1200, height: 3000 });

const reopen = async (app: Awaited<ReturnType<typeof openPage>>) => {
  await app.press("id:toggle");
  expect(app.shows("text:Install orientation")).toBe(false);
  await app.wait(2200);
  await app.press("id:toggle");
};

test("in a browser the page shows the saved install orientation and saves a new one", async () => {
  const app = await openPage("web");
  await app.waitFor("text:Portrait lock");
  await app.press("label:Reset install orientation");
  await app.waitUntil(() => (app.storage().saved ?? "").includes('"pwaOrientation":"system"'));
  expect(app.shows("text:Follow system")).toBe(true);
});

test("a later opening shows the last known install settings, also a saved one, before the server answers", async () => {
  const app = await openPage("web");
  await app.waitFor("text:Portrait lock");
  await reopen(app);
  expect(app.shows("text:Portrait lock")).toBe(true);
  await app.press("label:Reset install orientation");
  await app.waitUntil(() => (app.storage().saved ?? "").includes('"pwaOrientation":"system"'));
  await reopen(app);
  expect(app.shows("text:Follow system")).toBe(true);
  expect(app.shows("text:Portrait lock")).toBe(false);
});

test("a new time format is saved to the server", async () => {
  const app = await openPage("web");
  await app.press("label:Select time format");
  await app.press("text:24-hour");
  await app.waitUntil(() => (app.storage().saved ?? "").includes('"timeFormatPreference":"24h"'));
});

test("a native app offers no install settings", async () => {
  const app = await openPage("macos");
  await app.waitFor("label:Select time format");
  expect(app.shows("text:Install orientation")).toBe(false);
});

test("a language another client saved is chosen on the page", async () => {
  const app = await openPage("web");
  await app.waitFor("text:English");
  await app.press("id:language-from-server");
  await app.waitFor("text:German");
});
