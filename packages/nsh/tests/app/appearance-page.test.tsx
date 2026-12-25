import { expect, open, test } from "nsh/test";

const openPage = (platform: "web" | "macos") => open("./appearance-page-app.tsx", { platform, width: 1200, height: 3000 });

test("in a browser the page shows the saved install orientation and saves a new one", async () => {
  const app = await openPage("web");
  await app.waitFor("text:Portrait lock");
  await app.press("label:Reset install orientation");
  await app.waitUntil(() => (app.storage().saved ?? "").includes('"pwaOrientation":"system"'));
  expect(app.shows("text:Follow system")).toBe(true);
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
