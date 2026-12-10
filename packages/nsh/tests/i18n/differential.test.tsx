import { expect, test } from "nsh/test";

import fixture from "./differential.fixture.json";
import { LOCALES, loadLocale } from "../../src/lib/i18n";
import { report, sameZone, type Fixture } from "./differential-run";

test("200 formatted values match the React implementation", async () => {
  await Promise.all(LOCALES.map(loadLocale));
  // SAFETY: tools/i18n/differential.mjs writes the fixture from cases.ts, whose keys come from the catalog this app is generated from.
  const data = fixture as Fixture;
  expect(data.headline.length).toBe(200);
  const found = report("differential", sameZone(data) ? data.headline : data.headline.filter((entry) => !entry.zoned), data);
  expect(found).toBe(0);
});
