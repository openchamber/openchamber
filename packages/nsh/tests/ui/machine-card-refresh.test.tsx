import { expect, open, test } from "nsh/test";

import { t } from "../../src/lib/i18n";

const start = () => open("./machine-card-refresh-app.tsx", { platform: "macos", width: 900, height: 800 });

test("a machine card's open actions menu stays when the machine list arrives again, and its items follow the machine", async () => {
  const app = await start();
  await app.press("id:card-actions");
  await app.waitFor("id:card-rename");
  await app.host.send("refresh", "online");
  await app.host.send("refresh", "unreachable");
  await app.waitFor("id:card-retry");
  expect(app.count("id:card-rename")).toBe(1);
  expect(app.enabled("id:card-slots")).toBe(false);
  await app.press("id:card-rename");
  await app.waitFor("id:card-name-input");
});

test("an account computer's open actions menu stays when the machine list arrives again", async () => {
  const app = await start();
  const item = `role:menuitem[${t("settings.machines.window.switch")}]`;
  await app.press(`label:${t("settings.machines.actions", { name: "Build computer" })}`);
  await app.waitFor(item);
  await app.host.send("refresh", "unreachable");
  await app.waitFor("id:card-notice");
  expect(app.count(item)).toBe(1);
});
