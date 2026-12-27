import { expect, open, test } from "nsh/test";

import { t } from "../../src/lib/i18n";

const PASSWORD = `label:${t("settings.remoteInstances.page.field.sshPasswordOptional")}`;
const ADVANCED = t("settings.remoteInstances.page.section.advanced");

test("typed changes stay in the SSH form when the server stops answering", async () => {
  const app = await open("./ssh-form-outage-app.tsx", { platform: "macos", width: 1200, height: 1000 });
  await app.host.send("edit");
  await app.waitUntil(() => app.texts().includes(ADVANCED));
  await app.press(`text:${ADVANCED}`);
  await app.type(PASSWORD, "typed");
  await app.host.send("unavailable");
  await app.waitUntil(() => app.texts().some((text) => text.startsWith(t("connection.unavailable.server.title"))));
  expect(app.count(PASSWORD)).toBe(1);
  expect(app.value(PASSWORD)).toBe("typed");
});
