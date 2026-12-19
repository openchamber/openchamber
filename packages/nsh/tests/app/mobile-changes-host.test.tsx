import { expect, open, test } from "nsh/test";

import { t } from "../../src/lib/i18n";

const start = async () => {
  const app = await open("./mobile-changes-host-app.tsx", { platform: "ios", width: 390, height: 844 });
  await app.waitFor("text:first.ts");
  return app;
};

test("a chosen mode goes to the host, and the surface draws the mode the host holds", async () => {
  const app = await start();
  await app.press("id:changes-mode");
  await app.press("id:changes-mode-commit");
  await app.waitFor("text:commit list");
  expect(app.shows("text:first.ts")).toBe(false);
});

test("a file the chat asked for shows loading until the host opens it", async () => {
  const app = await start();
  await app.press("id:request");
  await app.waitFor(`text:${t("diffView.state.loadingChanges")}`);
  expect(app.shows("text:first.ts")).toBe(false);
  await app.press("id:found");
  await app.waitFor("text:turn turn");
  await app.waitFor("text:first.ts");
});

test("the last turn's files stay shown while a newer turn is read", async () => {
  const app = await start();
  await app.press("id:newer");
  await app.wait(50);
  expect(app.shows("text:first.ts")).toBe(true);
  expect(app.shows(`text:${t("diffView.state.loadingChanges")}`)).toBe(false);
});
