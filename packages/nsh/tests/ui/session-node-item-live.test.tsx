import { expect, open, test } from "nsh/test";

import { t } from "../../src/lib/i18n";

test("the hint of a row's last turn time stays open while the session updates", async () => {
  const app = await open("./session-node-item-live-app.tsx", { platform: "web" });
  const hint = `text:${t("sessions.sidebar.session.status.lastTurnDuration", { duration: "1m 5s" })}`;
  await app.hover("text:1m 5s");
  await app.waitFor(hint);
  await app.keyboard.press("f7");
  await app.waitFor("text:change:2");
  expect(app.shows(hint)).toBe(true);
});
