import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { CUSTOM_PROVIDER_FORM_ID } from "../../src/ui/custom-provider-form.states";
import reactDark from "../../units/custom-provider-form/react.dark.layout.json";
import reactLight from "../../units/custom-provider-form/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ID = CUSTOM_PROVIDER_FORM_ID;
const part = (name: string) => `id:${ID}-${name}`;
const open = (state = "create", params: Record<string, string> = {}) =>
  openUnit("custom-provider-form", {}, { state: `custom-provider-form-${state}`, ...params });
const field = (name: string, label: string) => `${part(name)} >> label:${label}`;

describe("CustomProviderForm", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the default state has React's heights and fills, ${scheme}`, async () => {
      const app = await openUnit("custom-provider-form", { colorScheme: scheme });
      for (const node of react.nodes) {
        if (!node.testID || node.testID === "fixture") continue;
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("custom-provider-form");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a new provider has the create title, Save, and Back once", async () => {
    const app = await open();
    expect(app.texts()).toContain(t("settings.providers.page.custom.title"));
    expect(app.accessibility(part("submit"))?.label).toBe(t("settings.providers.page.custom.actions.save"));
    await app.press(part("back"));
    expect(probeCount(app, "cancel")).toBe(1);
    expect(app.count(part("disconnect"))).toBe(0);
  });

  test("saving an empty form shows the field errors and submits nothing", async () => {
    const app = await open();
    await app.press(part("submit"));
    expect(app.shows(part("provider-id-error"))).toBe(true);
    expect((app.storage().__probe__ ?? "").includes("submit:")).toBe(false);
  });

  test("typing into a field clears its error", async () => {
    const app = await open();
    await app.press(part("submit"));
    await app.type(field("provider-id", t("settings.providers.page.custom.field.providerID.label")), "acme");
    expect(app.count(part("provider-id-error"))).toBe(0);
  });

  test("the icon group is a group of pressed toggles, Default first", async () => {
    const app = await open();
    expect(app.accessibility(part("icons"))?.role).toBe("group");
    expect(app.accessibility(part("icon-default"))?.pressed).toBe("true");
    await app.press(part("icon-cloud"));
    expect(app.accessibility(part("icon-cloud"))?.pressed).toBe("true");
    expect(app.accessibility(part("icon-default"))?.pressed).toBe("false");
    expect(app.accessibility(part("icon-cloud"))?.label).toBe(t("settings.providers.page.custom.field.icon.option.cloud"));
  });

  test("editing shows the update title, the auth hint, a disabled provider id, disconnect and the open certificate", async () => {
    const app = await open("edit");
    expect(app.texts()).toContain(t("settings.providers.page.custom.editTitle"));
    expect(app.texts()).toContain("The saved key was rejected by the gateway. Enter a new key to reconnect.");
    expect(app.accessibility(part("submit"))?.label).toBe(t("settings.providers.page.custom.actions.update"));
    expect(app.accessibility(field("provider-id", t("settings.providers.page.custom.field.providerID.label")))?.disabled).toBe(true);
    expect(app.shows(part("tls-cert"))).toBe(true);
    await app.press(part("disconnect"));
    expect(probeCount(app, "disconnect")).toBe(1);
  });

  test("a valid edit submits once", async () => {
    const app = await open("edit");
    await app.press(part("submit"));
    expect(probeCount(app, "submit:acme-gateway:Acme gateway")).toBe(1);
    expect(probeCount(app, "large-context:128000")).toBe(1);
  });

  test("the first new model starts open, while a saved model starts with its summary", async () => {
    const created = await open();
    expect(created.accessibility(part("model-0-toggle"))?.expanded).toBe(true);
    const saved = await open("edit");
    expect(saved.accessibility(part("model-0-toggle"))?.expanded).toBe(false);
    expect(saved.texts().some((text) => text.includes("128K") && text.includes("image"))).toBe(true);
    await saved.press(part("model-0-toggle"));
    expect(saved.accessibility(part("model-0-toggle"))?.expanded).toBe(true);
    expect(saved.count(part("model-0-input-contextWindow"))).toBe(1);
  });

  test("the client certificate section opens and closes from its title", async () => {
    const app = await open();
    expect(app.accessibility(part("tls-trigger"))?.expanded).toBe(false);
    await app.press(part("tls-trigger"));
    expect(app.accessibility(part("tls-trigger"))?.expanded).toBe(true);
    expect(app.shows(part("tls-cert"))).toBe(true);
    await app.press(part("tls-trigger"));
    expect(app.count(part("tls-cert"))).toBe(0);
  });

  test("saving an incomplete certificate reopens the section without submitting", async () => {
    const app = await open("edit-invalid-tls");
    await app.press(part("tls-trigger"));
    await app.press(part("submit"));
    expect(app.accessibility(part("tls-trigger"))?.expanded).toBe(true);
    expect(app.count(part("tls-key-error"))).toBe(1);
    expect(probeCount(app, "submit:acme-gateway:Acme gateway")).toBe(0);
  });

  test("headers add a row and remove it, never the last one", async () => {
    const app = await open();
    expect(app.accessibility(part("header-0-remove"))?.disabled).toBe(true);
    await app.press(part("add-header"));
    expect(app.shows(part("header-1"))).toBe(true);
    await app.press(part("header-1-remove"));
    expect(app.count(part("header-1"))).toBe(0);
  });

  test("model discovery needs a base URL, says when it fails and lists what it found", async () => {
    const app = await open();
    expect(app.accessibility(part("discover"))?.disabled).toBe(true);
    await app.type(field("base-url", t("settings.providers.page.custom.field.baseURL.label")), "https://api.example.com");
    await app.press(part("discover"));
    await app.waitUntil(() => app.shows(part("discovery-error")));
    expect(app.texts()).toContain(t("settings.providers.page.custom.discovery.failed"));
    const found = await open("create", { discovery: "ok" });
    await found.type(field("base-url", t("settings.providers.page.custom.field.baseURL.label")), "https://api.example.com");
    await found.press(part("discover"));
    await found.waitUntil(() => probeCount(found, "discover:https://api.example.com") === 1);
    expect(found.count(part("discovery-error"))).toBe(0);
    expect(found.count(`${part("discovery")} >> text:vision-pro`)).toBe(1);
  });

  test("importing discovered models keeps saved models and leaves imported rows collapsed", async () => {
    const app = await open("edit-discovery");
    await app.press(part("discover"));
    await app.waitUntil(() => app.count(`${part("discovery")} >> text:Already added`) === 1);
    await app.press(part("discovery-import"));
    expect(app.count(part("discovery"))).toBe(0);
    expect(app.accessibility(part("model-2-toggle"))?.expanded).toBe(false);
    expect(app.count(`${part("model-2")} >> text:Vision Pro`)).toBe(1);
    await app.press(part("submit"));
    expect(probeCount(app, "models:acme-large,acme-small,vision-pro,tiny")).toBe(1);
  });

  test("a failed catalog says the canonical list is unavailable", async () => {
    const app = await open("catalog-failed");
    expect(app.texts()).toContain(t("settings.providers.page.custom.field.canonical.unavailable"));
    const edit = await open("edit-catalog-failed");
    expect(edit.count(`${part("canonical")} >> text:command-code`)).toBe(1);
    await edit.press(part("submit"));
    expect(probeCount(edit, "canonical:command-code")).toBe(1);
  });

  test("the form names the inherited provider and configuration path", async () => {
    const app = await open("edit-inherited");
    expect(app.texts()).toContain(t("settings.providers.page.custom.field.canonical.inherited", {
      provider: "OpenRouter",
      path: "/home/me/.config/opencode/opencode.json",
    }));
  });

  test("the current provider cannot be its own source, and choosing None distinguishes unread from cleared", async () => {
    const app = await open("edit-unread-canonical");
    await app.press(part("canonical"));
    expect(app.count(`${part("canonical-command")} >> text:OpenAI`)).toBe(0);
    await app.press(`${part("canonical-command")} >> text:None`);
    await app.press(part("submit"));
    expect(probeCount(app, "canonical:undefined")).toBe(1);
    await app.press(part("canonical"));
    await app.press(`${part("canonical-command")} >> text:OpenRouter`);
    await app.press(part("canonical"));
    await app.press(`${part("canonical-command")} >> text:None`);
    await app.press(part("submit"));
    expect(probeCount(app, "canonical:null")).toBe(1);
  });

  test("a remote form rejects local credential references", async () => {
    const app = await open("create-remote");
    expect(app.count(part("canonical"))).toBe(0);
    expect(app.count(part("tls-trigger"))).toBe(0);
    await app.type(field("api-key", t("settings.providers.page.custom.field.apiKey.label")), "{env:EXAMPLE_PROVIDER_KEY}");
    expect(app.count(part("remote-credentials"))).toBe(1);
    expect(app.accessibility(part("submit"))?.disabled).toBe(true);
  });

  test("while busy, saving and the buttons are disabled", async () => {
    const app = await open("edit-busy");
    expect(app.accessibility(part("submit"))?.label).toBe(t("settings.providers.page.actions.saving"));
    expect(app.accessibility(part("submit"))?.disabled).toBe(true);
    expect(app.accessibility(part("disconnect"))?.disabled).toBe(true);
  });
});
