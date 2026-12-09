import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { applyLocale, t, tRich, template } from "../../src/lib/i18n";
import { openUnit } from "../helpers/open-unit";

const text = (app: App, id: string) => app.accessibility(`id:${id}`)?.name ?? null;

describe("i18n", () => {
  test("switches the language live, without reopening", async () => {
    const app = await openUnit("i18n");
    expect(text(app, "title")).toBe("Language");
    expect(text(app, "row-status-value")).toBe("Opus is reading 3 files");
    await app.press("id:switch-uk");
    expect(text(app, "title")).toBe("Мова");
    expect(text(app, "row-status-value")).toBe("Opus читає 3 файли");
    expect(text(app, "row-relative-value")).toBe("учора");
    await app.press("id:switch-ar");
    expect(text(app, "title")).toBe("اللغة");
    await app.press("id:switch-en");
    expect(text(app, "title")).toBe("Language");
  });

  test("Arabic mirrors the layout and English does not", async () => {
    const app = await openUnit("i18n");
    const left = (id: string) => app.layout(`id:${id}`)?.x ?? Number.NaN;
    expect(left("start-mark")).toBeLessThan(left("title"));
    expect(left("switch-en")).toBeLessThan(left("switch-uk"));
    await app.press("id:switch-ar");
    expect(left("start-mark")).toBeGreaterThan(left("title"));
    expect(left("switch-en")).toBeGreaterThan(left("switch-uk"));
    const row = app.layout("id:row-spent");
    const value = app.layout("id:row-spent-value");
    expect(row && value ? value.x - row.x : Number.NaN).toBeLessThan(1);
  });

  test("a chosen language is saved and comes back", async () => {
    const app = await openUnit("i18n");
    await app.press("id:switch-uk");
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

  test("opens in the language the harness asks for", async () => {
    const app = await openUnit("i18n", {}, { locale: "ar" });
    expect(text(app, "title")).toBe("اللغة");
  });

  test("fills parameters as React does, isolating them in right-to-left text", () => {
    applyLocale("en");
    expect(t("aboutDialog.appVersionLabel", { version: "1.9.0" })).toBe("App version 1.9.0");
    expect(t("aboutDialog.appVersionLabel", { version: undefined })).toBe("App version {version}");
    expect(template("aboutDialog.appVersionLabel")).toBe("App version {version}");
    applyLocale("ar");
    expect(t("chat.chatInput.agentStatus.selected", { agent: "Build" })).toContain("⁨Build⁩");
    applyLocale("tr");
    expect(t("contextSidebar.context.percentUsed", { percent: 42 })).toBe("%42 kullanıldı");
    applyLocale("uk");
    expect(t("chat.agentStatus.read.count", { count: 5 })).toBe("читає 5 файлів");
    applyLocale("en");
  });

  test("places a node inside a sentence where its parameter stands", () => {
    applyLocale("en");
    const node = { kind: "code" };
    expect(tRich("aboutDialog.appVersionLabel", { version: node })).toEqual(["App version ", node]);
    applyLocale("ar");
    const parts = tRich("chat.chatInput.agentStatus.selected", { agent: node });
    expect(parts).toContain(node);
    expect(parts.filter((part) => typeof part === "string").join("")).not.toContain("%{");
    applyLocale("en");
  });
});
