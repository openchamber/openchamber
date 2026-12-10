import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { showLocale, t, tRich, template } from "../../src/lib/i18n";
import { openUnit } from "../helpers/open-unit";

const text = (app: App, id: string) => app.accessibility(`id:${id}`)?.name ?? null;

describe("i18n", () => {
  test("switches the language live, without reopening", async () => {
    const app = await openUnit("i18n");
    expect(text(app, "title")).toBe("Language");
    expect(text(app, "row-status-value")).toBe("Opus is reading 3 files");
    await app.press("id:switch-uk");
    await app.waitUntil(() => text(app, "title") === "Мова");
    expect(text(app, "row-status-value")).toBe("Opus читає 3 файли");
    expect(text(app, "row-relative-value")).toBe("учора");
    await app.press("id:switch-ar");
    await app.waitUntil(() => text(app, "title") === "اللغة");
    await app.press("id:switch-en");
    expect(text(app, "title")).toBe("Language");
  });

  test("Arabic mirrors the layout and English does not", async () => {
    const app = await openUnit("i18n");
    const left = (id: string) => app.layout(`id:${id}`)?.x ?? Number.NaN;
    expect(left("start-mark")).toBeLessThan(left("title"));
    expect(left("switch-en")).toBeLessThan(left("switch-uk"));
    await app.press("id:switch-ar");
    await app.waitUntil(() => text(app, "title") === "اللغة");
    expect(left("start-mark")).toBeGreaterThan(left("title"));
    expect(left("switch-en")).toBeGreaterThan(left("switch-uk"));
    const row = app.layout("id:row-spent");
    const value = app.layout("id:row-spent-value");
    expect(row && value ? value.x - row.x : Number.NaN).toBeLessThan(1);
  });

  test("a chosen language is saved and comes back", async () => {
    const app = await openUnit("i18n");
    await app.press("id:switch-uk");
    await app.waitUntil(() => app.storage()["openchamber.i18n.v1"] !== undefined);
    expect(app.storage()["openchamber.i18n.v1"]).toBe(JSON.stringify({ locale: "uk" }));
    const reopened = await openUnit("i18n", { storage: app.storage() });
    await reopened.waitUntil(() => text(reopened, "title") === "Мова");
    expect(text(reopened, "title")).toBe("Мова");
  });

  test("without a saved choice, follows the system's language", async () => {
    const app = await openUnit("i18n", { locale: "uk-UA", localeSettings: { languages: ["de-CH", "uk-UA"] } });
    await app.waitUntil(() => text(app, "title") === "Sprache");
    expect(text(app, "title")).toBe("Sprache");
  });

  test("the latest choice wins over one still loading", async () => {
    await showLocale("en");
    const loads = [showLocale("de"), showLocale("uk")];
    expect(await loads[0]).toBe(false);
    expect(await loads[1]).toBe(true);
    expect(t("settings.appearance.language.label")).toBe("Мова");
    await showLocale("en");
  });

  test("opens in the language the harness asks for", async () => {
    const app = await openUnit("i18n", {}, { locale: "ar" });
    await app.waitUntil(() => text(app, "title") === "اللغة");
    expect(text(app, "title")).toBe("اللغة");
  });

  test("fills parameters as React does, isolating them in right-to-left text", async () => {
    await showLocale("en");
    expect(t("aboutDialog.appVersionLabel", { version: "1.9.0" })).toBe("App version 1.9.0");
    expect(t("aboutDialog.appVersionLabel", { version: undefined })).toBe("App version {version}");
    expect(template("aboutDialog.appVersionLabel")).toBe("App version {version}");
    await showLocale("ar");
    expect(t("chat.chatInput.agentStatus.selected", { agent: "Build" })).toContain("⁨Build⁩");
    await showLocale("tr");
    expect(t("contextSidebar.context.percentUsed", { percent: 42 })).toBe("%42 kullanıldı");
    await showLocale("uk");
    expect(t("chat.agentStatus.read.count", { count: 5 })).toBe("читає 5 файлів");
    await showLocale("en");
  });

  test("places a node inside a sentence where its parameter stands", async () => {
    await showLocale("en");
    const node = { kind: "code" };
    expect(tRich("aboutDialog.appVersionLabel", { version: node })).toEqual(["App version ", node]);
    await showLocale("ar");
    const parts = tRich("chat.chatInput.agentStatus.selected", { agent: node });
    expect(parts).toContain(node);
    expect(parts.filter((part) => typeof part === "string").join("")).not.toContain("%{");
    await showLocale("en");
  });
});
