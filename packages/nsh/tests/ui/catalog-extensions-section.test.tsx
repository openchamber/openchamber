import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { catalogExtensionsSectionStates } from "../../src/ui/catalog-extensions-section.states";
import reactDark from "../../units/catalog-extensions-section/react.dark.layout.json";
import reactLight from "../../units/catalog-extensions-section/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = catalogExtensionsSectionStates.flatMap((state) => [
  state.id,
  `${state.id}-frame`,
  ...["excalidraw", "resource-monitor"].flatMap((guest) => [`${state.id}-${guest}`, `${state.id}-${guest}-trigger`]),
]);
const card = (guest: string, part?: string) => `id:catalog-wide-${guest}${part ? `-${part}` : ""}`;
const open = async (app: Awaited<ReturnType<typeof openUnit>>, guest: string) => {
  await app.press(card(guest, "trigger"));
  await app.waitFor(card(guest, "docs"));
};

describe("CatalogExtensionsSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("catalog-extensions-section", { colorScheme: scheme });
      let compared = 0;
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        compared++;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared > 0).toBe(true);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("catalog-extensions-section");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("each catalog extension says whether it is installed or has an update, and the catalog loads once", async () => {
    const app = await openUnit("catalog-extensions-section");
    const texts = app.texts();
    expect(texts).toContain(t("settings.integrations.extensionCatalog.title"));
    expect(texts).toContain(t("settings.integrations.thirdParty.status.notInstalled"));
    expect(texts).toContain(t("settings.integrations.thirdParty.status.updateAvailable", { version: "1.3.0" }));
    expect(probeCount(app, "catalog-wide-load")).toBe(1);
  });

  test("a card opens to its actions: install for a missing extension, update and remove for one with an update", async () => {
    const app = await openUnit("catalog-extensions-section");
    expect(app.count(card("excalidraw", "install"))).toBe(0);
    await open(app, "excalidraw");
    expect(app.count(card("excalidraw", "install"))).toBe(1);
    expect(app.count(card("excalidraw", "remove"))).toBe(0);
    await open(app, "resource-monitor");
    expect(app.count(card("resource-monitor", "update"))).toBe(1);
    expect(app.count(card("resource-monitor", "remove"))).toBe(1);
  });

  test("install sends the extension's repository once and keeps the card busy meanwhile", async () => {
    const app = await openUnit("catalog-extensions-section");
    await open(app, "excalidraw");
    await app.press(card("excalidraw", "install"));
    expect(probeCount(app, "catalog-wide-install:https://github.com/openchamber/openchamber-excalidraw")).toBe(1);
    expect(app.accessibility(card("excalidraw", "install"))?.disabled).toBe(true);
    expect(app.accessibility(card("resource-monitor", "trigger"))?.disabled ?? false).toBe(false);
  });

  test("remove asks first; cancel removes nothing and the confirm removes that extension", async () => {
    const app = await openUnit("catalog-extensions-section");
    await open(app, "resource-monitor");
    await app.press(card("resource-monitor", "remove"));
    await app.waitFor("id:catalog-wide-remove-dialog");
    expect(app.texts()).toContain(t("settings.integrations.extensionCatalog.dialog.remove.title"));
    await app.press("id:catalog-wide-remove-cancel");
    await app.waitFor("id:catalog-wide-remove-dialog", { state: "gone" });
    expect(probeCount(app, "catalog-wide-uninstall")).toBe(0);
    await app.press(card("resource-monitor", "remove"));
    await app.press("id:catalog-wide-remove-confirm");
    expect(probeCount(app, "catalog-wide-uninstall:resource-monitor")).toBe(1);
  });

  test("approval outranks a pause and an update; a paused extension is enabled from its card", async () => {
    const app = await openUnit("catalog-extensions-section", {}, { guests: "approval-paused" });
    const texts = app.texts();
    expect(texts).toContain(t("settings.integrations.extensionCatalog.status.needsApproval"));
    expect(texts).toContain(t("settings.integrations.extensionCatalog.status.paused"));
    expect(texts).not.toContain(t("settings.integrations.thirdParty.status.updateAvailable", { version: "2.0.0" }));
    await open(app, "excalidraw");
    expect(app.count(card("excalidraw", "manage"))).toBe(1);
    await open(app, "resource-monitor");
    await app.press(card("resource-monitor", "enable"));
    await app.waitUntil(() => probeCount(app, "catalog-wide-enable:resource-monitor:true") === 1);
  });

  test("a blocked extension is managed, an installed one without a version says installed and has no primary action", async () => {
    const app = await openUnit("catalog-extensions-section", {}, { guests: "blocked-installed" });
    const texts = app.texts();
    expect(texts).toContain(t("settings.extensions.status.enterpriseBlocked"));
    expect(texts).toContain(t("settings.integrations.thirdParty.status.installed"));
    await open(app, "resource-monitor");
    for (const key of ["install", "update", "enable", "manage"]) expect({ key, shown: app.count(card("resource-monitor", key)) }).toEqual({ key, shown: 0 });
    expect(app.count(card("resource-monitor", "remove"))).toBe(1);
  });

  test("an installed extension names its version", async () => {
    const app = await openUnit("catalog-extensions-section", {}, { guests: "installed-version" });
    expect(app.texts()).toContain(t("settings.integrations.thirdParty.status.installedVersion", { version: "0.9.1" }));
  });

  test("while the catalog loads every card says so and its actions wait", async () => {
    const app = await openUnit("catalog-extensions-section", {}, { guests: "loading" });
    expect(app.texts()).toContain(t("common.loading"));
    await open(app, "excalidraw");
    expect(app.accessibility(card("excalidraw", "install"))?.disabled).toBe(true);
  });

  test("a server without extensions shows no section", async () => {
    const app = await openUnit("catalog-extensions-section", {}, { guests: "unsupported" });
    expect(app.count("id:catalog-wide")).toBe(0);
    expect(app.texts()).not.toContain(t("settings.integrations.extensionCatalog.title"));
  });

  test("the docs button opens the extension's homepage", async () => {
    const app = await openUnit("catalog-extensions-section");
    await open(app, "excalidraw");
    await app.press(card("excalidraw", "docs"));
    await app.waitUntil(() => app.openedUrls().includes("https://github.com/openchamber/openchamber-excalidraw"));
  });
});
