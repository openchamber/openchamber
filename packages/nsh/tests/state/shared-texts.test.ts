import { expect, test } from "nsh/test";

import { dict } from "@/lib/i18n/messages/en";
import { formatMessage, useI18nStore } from "@/lib/i18n/store";
import { Catalogs } from "openchamber-native";

import { applyLocale, loadLocale, t } from "../../src/lib/i18n";
import english from "../../src/lib/i18n/catalogs/en.json";
import ukrainian from "../../src/lib/i18n/catalogs/uk.json";
import { CATALOG_URLS } from "../../src/lib/i18n/catalog.generated";
import { bridgeI18n } from "../../src/state/i18n-bridge";

const react = (text: string) => text.replace(/%\{(\w+)\}/g, "{$1}");

test("the English dictionary of packages/ui reads every text from the native module", () => {
  const keys = Object.keys(english).sort();
  expect(Object.keys(dict)).toEqual(keys);
  expect({ ...dict }).toEqual(Object.fromEntries(Object.entries(english).map(([key, text]) => [key, react(text)])));
  expect(Object.hasOwn(dict, keys[0])).toBe(true);
  for (const missing of ["toString", "constructor", "no.such.key"]) {
    expect(Object.hasOwn(dict, missing)).toBe(false);
    expect(missing in dict).toBe(false);
  }
});

test("a language is read once for all windows, and packages/ui keeps the texts of the one it took", async () => {
  bridgeI18n();
  const key = "chat.promptHistorySearch.title";
  const before = useI18nStore.getState().dictionary;
  await loadLocale("uk");
  applyLocale("uk");
  const after = useI18nStore.getState().dictionary;
  expect(after).not.toBe(before);
  expect(formatMessage(after, key)).toBe(ukrainian[key]);
  expect(formatMessage(before, key)).toBe(english[key]);
  expect(Object.keys(after)).toEqual(Object.keys(before));
  expect(Object.hasOwn(after, "no.such.key")).toBe(false);
  expect(t("sessions.scheduledTasks.dialog.actions.openSessionAria", { taskName: "A" })).toContain("A");
  expect(Catalogs.text(CATALOG_URLS.uk, key)).toBe(ukrainian[key]);
  applyLocale("en");
  expect(formatMessage(useI18nStore.getState().dictionary, key)).toBe(english[key]);
});
