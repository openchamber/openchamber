import { expect, open, test } from "nsh/test";

import { t } from "../../src/lib/i18n";

test("the phone Workspace drawer's Project knowledge tab belongs to the open project instead of asking to select one", async () => {
  const app = await open("./knowledge-owner-app.tsx", { platform: "ios", width: 390, height: 844 });
  await app.waitUntil(() => app.texts().length > 0);
  await app.wait(500);
  expect(app.texts()).not.toContain(t("rightSidebar.contextNotesTodo.empty.selectProject"));
  expect(app.texts()).toContain(t("rightSidebar.contextNotesTodo.tabs.notes"));
});

test("the notes composer leads with the same field dictation mic React draws when the platform can capture audio", async () => {
  const app = await open("./knowledge-owner-app.tsx", { platform: "ios", width: 390, height: 844, host: { params: { capture: "on" } } });
  await app.waitUntil(() => app.texts().length > 0);
  await app.waitFor(`label:${t("chat.dictation.start")}`);
  expect(app.count(`label:${t("chat.dictation.start")}`)).toBe(1);
});

test("the notes composer keeps the mic out where the platform cannot capture audio", async () => {
  const app = await open("./knowledge-owner-app.tsx", { platform: "ios", width: 390, height: 844 });
  await app.waitUntil(() => app.texts().length > 0);
  await app.wait(500);
  expect(app.count(`label:${t("chat.dictation.start")}`)).toBe(0);
});
