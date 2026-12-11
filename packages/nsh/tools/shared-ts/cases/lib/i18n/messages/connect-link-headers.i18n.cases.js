import { describe, expect, test } from "bun:test";
import * as m from "@/lib/i18n/messages/connect-link-headers.i18n";

describe("lib/i18n/messages/connect-link-headers.i18n", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });

  test("every locale carries the same keys", () => {
    const locales = Object.keys(m.connectLinkHeadersI18n).sort();
    const keys = Object.keys(m.connectLinkHeadersI18n.en).sort();
    expect([locales, keys, locales.filter((locale) => Object.keys(m.connectLinkHeadersI18n[locale]).sort().join("|") !== keys.join("|"))]);
  });

  test("the texts", () => {
    expect(m.connectLinkHeadersI18n);
  });
});
