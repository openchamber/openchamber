import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { addCatalogDialogStates } from "../../src/ui/add-catalog-dialog.states";
import reactDark from "../../units/add-catalog-dialog/react.dark.layout.json";
import reactLight from "../../units/add-catalog-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const PARTS = ["", "-title", "-description", "-name", "-source", "-subpath", "-identity", "-cancel", "-scan", "-add"];

const open = (state: string, scheme: "light" | "dark" = "light") => openUnit("add-catalog-dialog", { colorScheme: scheme }, { state });

describe("AddCatalogDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark)]] as const) {
    test(`the default state is drawn where React draws it, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("add-catalog-dialog", { colorScheme: scheme });
      for (const part of PARTS) {
        const id = `catalog-edit${part}`;
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("add-catalog-dialog");
    expectReactTexts(app, reactLight.nodes);
  });

  test("every state opens with its title", async () => {
    for (const state of addCatalogDialogStates) {
      const app = await open(state.id);
      await app.waitFor(`id:${state.id}-title`);
      expect(app.texts()).toContain(state.catalogId ? t("settings.skills.catalog.edit.title") : t("settings.skills.catalog.add.title"));
    }
  });

  test("editing fills the fields from the saved catalog and saves without a new scan", async () => {
    const app = await open("catalog-edit");
    await app.waitUntil(() => app.value("id:catalog-edit-name") === "acme/skills");
    expect(app.value("id:catalog-edit-source")).toBe("https://github.com/acme/skills.git");
    expect(app.value("id:catalog-edit-subpath")).toBe("skills");
    expect(app.enabled("id:catalog-edit-add")).toBe(true);
    await app.press("id:catalog-edit-add");
    await app.waitUntil(() => probeCount(app, "catalog-edit-close") === 1);
    expect(probeCount(app, "catalog-edit-save")).toBe(1);
  });

  test("a new catalog cannot be added or scanned before it has a repository", async () => {
    const app = await open("catalog-add");
    expect(app.enabled("id:catalog-add-scan")).toBe(false);
    expect(app.enabled("id:catalog-add-add")).toBe(false);
    await app.press("id:catalog-add-add").catch(() => undefined);
    expect(probeCount(app, "catalog-add-save")).toBe(0);
    expect(app.count("id:catalog-add-identity")).toBe(0);
  });

  test("scanning a repository runs once and reports how many skills it found", async () => {
    const app = await open("catalog-add");
    await app.type("id:catalog-add-source", "acme/new-skills");
    expect(app.enabled("id:catalog-add-scan")).toBe(true);
    await app.press("id:catalog-add-scan");
    await app.waitFor("id:catalog-add-scan-result");
    expect(probeCount(app, "catalog-add-scan")).toBe(1);
    expect(app.texts()).toContain(t("settings.skills.catalog.add.scanResult", { count: 0 }));
    expect(app.value("id:catalog-add-name")).toBe("acme/new-skills");
  });

  test("a repository that is already a catalog is named a duplicate and cannot be added", async () => {
    const app = await open("catalog-add");
    await app.type("id:catalog-add-name", "Docs");
    await app.type("id:catalog-add-source", "openchamber/docs-skills");
    await app.waitFor("id:catalog-add-duplicate");
    expect(app.enabled("id:catalog-add-add")).toBe(false);
  });

  test("the identity picker shows with identities and is labelled", async () => {
    const app = await open("catalog-add-identities");
    expect(app.count(`label:${t("settings.skills.catalog.shared.auth.description")}`)).toBeGreaterThan(0);
  });

  test("cancel closes once", async () => {
    const app = await open("catalog-add");
    await app.press("id:catalog-add-cancel");
    expect(probeCount(app, "catalog-add-close")).toBe(1);
  });
});
