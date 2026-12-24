import { expectReactBox } from "../helpers/react-box";
import { expectReactTexts } from "../helpers/react-text";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/theme-catalog-dialog/react.dark.layout.json";
import reactLight from "../../units/theme-catalog-dialog/react.light.layout.json";
import { t } from "../../src/lib/i18n";
import { openUnit, probeCount } from "../helpers/open-unit";

const ID = "theme-catalog-dialog";
const RESULT = "catppuccin.catppuccin-vsc";
const MOCHA = "0:themes/mocha.json";
const LATTE = "1:themes/latte.json";
const PARTS = ["popup", "header", "search", "close", "footer", "choose-file", "status"].map((part) => `${ID}-${part}`);

const openPackage = async (app: Awaited<ReturnType<typeof openUnit>>, unit: string) => {
  await app.waitUntil(() => app.count(`id:${unit}-result-${RESULT}`) === 1);
  await app.press(`id:${unit}-result-${RESULT}`);
};

describe("ThemeCatalogDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the dialog's parts are drawn where React draws them, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(ID, { colorScheme: scheme });
      await app.waitUntil(() => app.count(`id:${ID}-result-${RESULT}`) === 1);
      for (const id of PARTS) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`React layout is missing ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(ID);
    await app.waitUntil(() => app.count(`id:${ID}-result-${RESULT}`) === 1);
    // The search step says its title and hint to screen readers alone.
    expectReactTexts(app, reactLight.nodes, ["Close", "Browse themes", t("settings.themeImport.catalogHint")]);
  });

  test("the catalog loads at once with an empty query and lists each extension with its publisher", async () => {
    const app = await openUnit(ID);
    await app.waitUntil(() => app.count(`id:${ID}-result-${RESULT}`) === 1);
    expect(probeCount(app, `${ID}:search:`)).toBe(1);
    const texts = app.texts();
    expect(texts).toContain("Catppuccin for VSCode");
    expect(texts).toContain("dracula-theme");
    expect(app.count("label:Search themes")).toBeGreaterThan(0);
  });

  test("while the catalog loads a skeleton shows; an empty or failed search says so", async () => {
    const loading = await openUnit(`${ID}-loading`);
    expect(loading.count(`id:${ID}-loading-skeleton`)).toBe(1);
    const empty = await openUnit(`${ID}-empty`);
    await empty.waitUntil(() => empty.texts().includes("No themes found in Open VSX."));
    const failed = await openUnit(`${ID}-error`);
    await failed.waitUntil(() => failed.texts().includes("Could not load themes from Open VSX. Try searching again."));
  });

  test("typing searches once after the pause, with the trimmed query", async () => {
    const app = await openUnit(ID);
    await app.waitUntil(() => app.count(`id:${ID}-result-${RESULT}`) === 1);
    await app.type("label:Search themes", " dracula ");
    await app.waitUntil(() => probeCount(app, `${ID}:search:dracula`) === 1);
  });

  test("an extension opens its variants, every readable one selected, the unreadable one marked", async () => {
    const app = await openUnit(ID);
    await openPackage(app, ID);
    await app.waitUntil(() => app.count(`id:${ID}-variant-${MOCHA}`) === 1);
    expect(probeCount(app, `${ID}:package:${RESULT}`)).toBe(1);
    expect(app.accessibility(`id:${ID}-variant-${MOCHA}`)?.role).toBe("checkbox");
    expect(app.accessibility(`id:${ID}-variant-${MOCHA}`)).toMatchObject({ name: "Catppuccin Mocha", disabled: false });
    expect(app.accessibility(`id:${ID}-variant-${MOCHA}`)?.checked).toBe("true");
    expect(app.texts()).toContain("This file is not a supported VS Code color theme.");
    expect(app.accessibility(`id:${ID}-variant-3:themes/broken.json`)?.disabled).toBe(true);
    expect(app.texts()).toContain("Catppuccin for VSCode");
    expect(app.texts()).toContain("Deselect all");
  });

  test("a press toggles a variant; Select all and Deselect all switch every readable one", async () => {
    const app = await openUnit(ID);
    await openPackage(app, ID);
    await app.waitUntil(() => app.count(`id:${ID}-variant-${MOCHA}`) === 1);
    await app.press(`id:${ID}-variant-${MOCHA}`);
    expect(app.accessibility(`id:${ID}-variant-${MOCHA}`)?.checked).toBe("false");
    await app.press(`id:${ID}-select-all`);
    expect(app.accessibility(`id:${ID}-variant-${MOCHA}`)?.checked).toBe("true");
    await app.press(`id:${ID}-select-all`);
    expect(app.accessibility(`id:${ID}-import`)?.disabled).toBe(true);
  });

  test("Import imports each selected variant once without activating it and marks it imported", async () => {
    const app = await openUnit(ID);
    await openPackage(app, ID);
    await app.waitUntil(() => app.count(`id:${ID}-import`) === 1);
    await app.press(`id:${ID}-variant-${LATTE}`);
    await app.press(`id:${ID}-import`);
    await app.waitUntil(() => probeCount(app, `${ID}:importTheme:Catppuccin Frappé`) === 1);
    expect(probeCount(app, `${ID}:importTheme:Catppuccin Mocha`)).toBe(1);
    expect(probeCount(app, `${ID}:importTheme:Catppuccin Latte`)).toBe(0);
    expect(probeCount(app, `${ID}:activate:false`)).toBe(2);
    expect(probeCount(app, `${ID}:activate:true`)).toBe(0);
    await app.waitUntil(() => app.texts().includes("Imported"));
  });

  test("a failed import keeps the others and says so in the status line", async () => {
    const unit = `${ID}-import-fail`;
    const app = await openUnit(unit);
    await openPackage(app, unit);
    await app.waitUntil(() => app.count(`id:${unit}-import`) === 1);
    await app.press(`id:${unit}-import`);
    await app.waitUntil(() => app.texts().includes("Some themes could not be saved. Successful imports were kept. You can retry the remaining variants."));
    expect(app.accessibility(`id:${unit}-variant-${LATTE}`)?.checked).toBe("true");
  });

  test("a package that is loading or failed shows a skeleton or the error, and Back returns to the search", async () => {
    const pending = await openUnit(`${ID}-package-pending`);
    await openPackage(pending, `${ID}-package-pending`);
    expect(pending.count(`id:${ID}-package-pending-variant-skeleton`)).toBe(1);
    expect(pending.accessibility(`id:${ID}-package-pending-back`)?.disabled).toBe(true);
    const failed = await openUnit(`${ID}-package-error`);
    await openPackage(failed, `${ID}-package-error`);
    await failed.waitUntil(() => failed.texts().includes("Could not load themes from Open VSX. Try searching again."));
    expect(failed.accessibility(`id:${ID}-package-error-back`)?.name).toBe("Back to search");
    await failed.press(`id:${ID}-package-error-back`);
    await failed.waitUntil(() => failed.count(`id:${ID}-package-error-search`) === 1);
  });

  test("a package with no readable theme says so", async () => {
    const unit = `${ID}-unreadable`;
    const app = await openUnit(unit);
    await openPackage(app, unit);
    await app.waitUntil(() => app.texts().includes("None of the color themes in this package could be read."));
  });

  test("Choose theme file picks a file once and is disabled while a file imports", async () => {
    const app = await openUnit(ID);
    await app.press(`id:${ID}-choose-file`);
    expect(probeCount(app, `${ID}:pickFile`)).toBe(1);
    const busy = await openUnit(`${ID}-file-busy`);
    expect(busy.accessibility(`id:${ID}-file-busy-choose-file`)?.disabled).toBe(true);
    await expect(busy.press(`id:${ID}-file-busy-choose-file`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(busy, `${ID}-file-busy:pickFile`)).toBe(0);
  });

  for (const action of ["press", "escape"]) {
    test(`${action} closes the dialog once`, async () => {
      const app = await openUnit(ID);
      expect(app.accessibility(`id:${ID}-close`)).toMatchObject({ role: "button", name: "Close", disabled: false });
      if (action === "press") await app.press(`id:${ID}-close`);
      else await app.keyboard.press("escape");
      expect(probeCount(app, `${ID}:onClose`)).toBe(1);
      await app.waitUntil(() => app.count(`id:${ID}-popup`) === 0);
    });
  }

  test("on a phone the catalog is a panel", async () => {
    const app = await openUnit(`${ID}-mobile`);
    expect(app.count(`id:${ID}-mobile-panel`)).toBe(1);
    expect(app.count(`id:${ID}-mobile-popup`)).toBe(0);
  });
});
