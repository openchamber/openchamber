import { expect, open, test } from "nsh/test";

import { t } from "../../src/lib/i18n";

const openShell = () => open("./mobile-shell-back-app.tsx", { platform: "web", width: 390, height: 844 });

test("the browser's Back closes the workspace drawer", async () => {
  const app = await openShell();
  await app.press("id:ms-header-workspace");
  await app.waitFor("id:ms-workspace-close");
  await app.back();
  await app.waitUntil(() => app.count("id:ms-workspace-dialog") === 0);
  expect(app.count("id:center")).toBe(1);
});

test("the browser's Back steps from a settings page to the list, then out of Settings onto the sessions sheet", async () => {
  const app = await openShell();
  const appearance = `text:${t("settings.page.appearance.title")}`;
  await app.press("id:ms-header-sessions");
  await app.waitFor("id:ms-sessions-settings");
  await app.press("id:ms-sessions-settings");
  await app.waitFor(appearance);
  await app.press(appearance);
  await app.waitUntil(() => app.count(`text:${t("settings.page.chat.title")}`) === 0);
  await app.back();
  await app.waitFor(`text:${t("settings.page.chat.title")}`);
  await app.back();
  await app.waitUntil(() => app.count("id:ms-surface-settings") === 0);
  expect(app.count("id:ms-sessions-drawer")).toBe(1);
});
