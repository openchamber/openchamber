import { expect, open, test } from "nsh/test";

import { t } from "../../src/lib/i18n";

const line = (texts: string[], prefix: string) => texts.find((text) => text.startsWith(prefix)) ?? "";

test("the shell marks the app as mobile, shows the chat and titles the header with the current session from the global sessions store", async () => {
  const app = await open("./mobile-shell-app.tsx");
  await app.waitFor("id:center");
  await app.waitFor("text:Alpha root");
  expect(line(app.texts(), "settings:")).toContain("mobile:true");
});

test("the sessions sheet lists the projects store's projects and the native lists' sessions", async () => {
  const app = await open("./mobile-shell-app.tsx");
  await app.press("id:seed-sessions");
  await app.press("id:ms-header-sessions");
  await app.waitFor("id:ms-sessions-drawer");
  await app.waitFor("text:Alpha");
  await app.waitFor("text:Beta first");
});

test("pressing a session in the sheet selects it in the session store and tells the host", async () => {
  const app = await open("./mobile-shell-app.tsx");
  await app.press("id:seed-sessions");
  await app.press("id:ms-header-sessions");
  await app.waitFor("text:Beta first");
  await app.press("text:Beta first");
  expect(line(app.texts(), "log:")).toContain("store:select:b1");
  expect(line(app.texts(), "log:")).toContain("host:open:b1");
  await app.waitUntil(() => app.count("id:ms-sessions-drawer") === 0);
});

test("a half-typed name in the sheet survives new sessions arriving", async () => {
  const app = await open("./mobile-shell-app.tsx");
  await app.press("id:seed-sessions");
  await app.press("id:ms-header-sessions");
  await app.waitFor("text:Beta first");
  await app.longPress("text:Beta first");
  await app.press(`text:${t("sessions.sidebar.session.menu.rename")}`);
  const field = `label:${t("sessions.sidebar.session.rename.save")}`;
  await app.waitFor(field);
  await app.type(field, "Checks again");
  await app.keyboard.press("f7");
  await app.waitFor("text:Added 1");
  await app.keyboard.press("x");
  expect(app.value(field)).toBe("Checks againx");
});

test("New chat in the sheet opens the store's new-session draft and tells the host", async () => {
  const app = await open("./mobile-shell-app.tsx");
  await app.press("id:ms-header-sessions");
  await app.waitFor("id:ms-sessions-new-chat");
  await app.press("id:ms-sessions-new-chat");
  expect(line(app.texts(), "log:")).toContain("store:draft:-");
  expect(line(app.texts(), "log:")).toContain("host:new:-");
});

test("the sessions drawer is built by its first opening, leaves the screen when closed and opens again", async () => {
  const app = await open("./mobile-shell-app.tsx", { clock: {} });
  expect(app.count("id:ms-sessions-drawer")).toBe(0);
  await app.press("id:ms-header-sessions");
  await app.clock!.runFor(600);
  expect(app.count("id:ms-sessions-drawer")).toBe(1);
  await app.press("id:ms-sessions-close");
  await app.clock!.runFor(600);
  expect(app.count("id:ms-sessions-close")).toBe(0);
  await app.press("id:ms-header-sessions");
  await app.clock!.runFor(600);
  expect(app.count("id:ms-sessions-close")).toBe(1);
});

test("the sheet's Settings button opens Settings full screen, as React's mobile shell", async () => {
  const app = await open("./mobile-shell-app.tsx");
  await app.press("id:ms-header-sessions");
  await app.waitFor("id:ms-sessions-settings");
  await app.press("id:ms-sessions-settings");
  await app.waitFor("id:ms-surface-settings");
  expect(line(app.texts(), "settings:")).toContain("settings:closed");
});

test("a settings request through the UI store opens Settings full screen", async () => {
  const app = await open("./mobile-shell-app.tsx");
  await app.waitFor("id:center");
  await app.press("id:open-settings");
  await app.waitFor("id:ms-surface-settings");
  expect(line(app.texts(), "settings:")).toContain("settings:closed");
});

test("the header's workspace button opens the workspace drawer", async () => {
  const app = await open("./mobile-shell-app.tsx");
  await app.press("id:ms-header-workspace");
  await app.waitFor("id:ms-workspace-dialog");
  await app.waitFor("id:ms-workspace-close");
});

test("the More menu survives a found update and closes with the drawer", async () => {
  const app = await open("./mobile-shell-app.tsx", { clock: {} });
  await app.press("id:change-later");
  await app.press("id:ms-header-sessions");
  await app.clock!.runFor(600);
  await app.press("id:ms-sessions-more");
  await app.clock!.runFor(600);
  expect(app.count("id:ms-sessions-archive")).toBe(1);
  await app.clock!.runFor(4500);
  expect(app.count("id:ms-sessions-update")).toBe(1);
  expect(app.count("id:ms-sessions-archive")).toBe(1);
  await app.clock!.runFor(5500);
  expect(app.count("id:ms-sessions-archive")).toBe(0);
});

test("a found update adds the sessions sheet button, which opens the update page", async () => {
  const app = await open("./mobile-shell-app.tsx");
  await app.press("id:offer-update");
  await app.press("id:ms-header-sessions");
  await app.waitFor("id:ms-sessions-update");
  await app.press("id:ms-sessions-update");
  await app.waitFor("id:ms-surface-update");
  await app.waitFor("id:update-page");
});

test("the header's title opens the recent sessions and a press on one selects it", async () => {
  const app = await open("./mobile-shell-app.tsx");
  await app.waitFor("text:Alpha root");
  await app.press("id:ms-header-title");
  await app.waitFor("id:ms-header-switcher-panel >> text:Beta first");
  await app.press("id:ms-header-switcher-panel >> text:Beta first");
  expect(line(app.texts(), "log:")).toContain("store:select:b1");
});

test("the AI name button in the sheet's rename form can be pressed once the chat was read", async () => {
  const app = await open("./mobile-shell-app.tsx");
  await app.press("id:seed-sessions");
  await app.press("id:ms-header-sessions");
  await app.waitFor("text:Beta first");
  await app.longPress("text:Beta first");
  await app.press(`text:${t("sessions.sidebar.session.menu.rename")}`);
  await app.waitFor(`label:${t("sessions.sidebar.session.rename.save")}`);
  await app.waitUntil(() => app.accessibility(`label:${t("sessions.aiRename.action")}`)?.state?.disabled !== true);
});

test("the workspace drawer shows the shared pages tab with the count waiting for an answer", async () => {
  const app = await open("./mobile-shell-app.tsx");
  await app.press("id:page-waits");
  await app.press("id:ms-header-workspace");
  await app.waitFor("label:Shared pages · Waiting for your answer: 1");
  expect(app.count("id:ms-workspace-waiting")).toBe(1);
  await app.press("label:Shared pages · Waiting for your answer: 1");
  await app.waitFor("text:Quarterly budget");
  expect(app.accessibility("id:ms-workspace-tabs-pages")?.name).toBe("Waiting for your answer: 1 Shared pages");
  await app.press("id:ms-workspace-close");
  await app.waitUntil(() => app.count("id:ms-workspace-dialog") === 0);
  await app.press("id:page-answered");
  await app.press("id:ms-header-workspace");
  await app.waitFor("label:Shared pages");
  expect(app.count("id:ms-workspace-waiting")).toBe(0);
});

test("the link of the notice about a new account page closes Settings and opens Shared pages", async () => {
  const app = await open("./mobile-shell-app.tsx");
  await app.press("id:pages-link-soon");
  await app.waitFor("id:ms-surface-settings");
  await app.waitFor("text:Quarterly budget");
  expect(app.accessibility("id:ms-workspace-tabs-pages")?.selected).toBe(true);
  await app.waitUntil(() => app.count("id:ms-surface-settings") === 0);
});
