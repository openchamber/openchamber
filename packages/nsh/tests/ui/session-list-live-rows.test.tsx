import { expect, open, test } from "nsh/test";

import { t } from "../../src/lib/i18n";

test("a run's half-typed name survives a change of the list", async () => {
  const app = await open("./session-list-live-rows-app.tsx");
  const field = `label:${t("multirun.overview.rename.aria")}`;
  await app.press(`label:${t("sessions.sidebar.work.menu.label", { label: "Build checks" })}`);
  await app.press(field);
  await app.waitFor(field);
  await app.type(field, "Checks again");
  await app.keyboard.press("f9");
  await app.waitFor("text:changes:1");
  expect(app.count(field)).toBe(1);
  await app.keyboard.press("x");
  expect(app.value(field)).toBe("Checks againx");
});
