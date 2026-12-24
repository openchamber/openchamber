import { expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { openUnit, probeCount } from "../helpers/open-unit";

test("the General page takes new data without being built again", async () => {
  const app = await openUnit("settings-pages-refresh");
  await app.waitFor("Read 0");
  const built = () => ["tools built", "environment built"].map((name) => probeCount(app, name));
  expect(built()).toEqual([1, 1]);
  expect(app.texts()).not.toContain(t("settings.environment.user.enterpriseNote"));
  await app.keyboard.press("f9");
  await app.waitFor("Read 1");
  expect(app.texts()).toContain(t("settings.environment.user.enterpriseNote"));
  expect(built()).toEqual([1, 1]);
});
