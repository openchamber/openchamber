import { expect, open, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { probeCount } from "../helpers/open-unit";

test("a running command can move to the background, a refusal says so, and the button leaves with the command", async () => {
  const app = await open("./chat-app.tsx", { platform: "macos", width: 1280, height: 800, host: { params: { case: "background-work" } } });
  const move = `label:${t("chat.statusRow.background.action")}`;
  await app.waitFor("id:run-shell");
  expect(app.count(move)).toBe(0);
  await app.press("id:run-shell");
  await app.waitFor(move);
  await app.press(move);
  await app.waitUntil(() => app.texts().includes(t("chat.statusRow.background.failed")));
  expect(app.count(move)).toBe(1);
  await app.press(move);
  await app.waitUntil(() => app.count(move) === 0);
  expect(probeCount(app, "session.background:child:/work/app")).toBe(2);
});
