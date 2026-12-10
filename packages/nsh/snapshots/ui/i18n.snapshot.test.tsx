import { expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { openUnit } from "../../tests/helpers/open-unit";

function headless(app: App): boolean {
  try {
    app.workCounts();
    return true;
  } catch {
    return false;
  }
}

const TITLE = { en: "Language", uk: "Мова", ar: "اللغة" } as const;

for (const locale of ["en", "uk", "ar"] as const) {
  test(`i18n fixture, ${locale}`, async () => {
    const app = await openUnit("i18n", { colorScheme: "light" }, { locale });
    await app.waitUntil(() => app.accessibility("id:title")?.name === TITLE[locale]);
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBe(null);
    if (!fixture) return;
    await app.setViewport(Math.ceil(fixture.width), Math.ceil(fixture.height));
    expect(app.layout("id:fixture")?.clipped).toBe(false);
    if (!headless(app)) await app.screenshot(`units/i18n/macos.${locale}.png`);
  });
}
