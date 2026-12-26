import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { catalogFailure, fixtureDirectory } from "../../src/ui/skills-catalog-page.states";
import reactDark from "../../units/skills-catalog-page/react.dark.layout.json";
import reactLight from "../../units/skills-catalog-page/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (state: string) => `skills-catalog-page-${state}`;
const part = (state: string, name: string) => `id:${id(state)}-${name}`;
const open = (state: string) => openUnit("skills-catalog-page", {}, { state: id(state) });

describe("SkillsCatalogPage", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the base page and search compare against React, ${scheme}`, async () => {
      const app = await openUnit("skills-catalog-page", { colorScheme: scheme });
      for (const [testID, view] of [[id("base"), id("base")], [`${id("base")}-search`, `${id("base")}-search-box`]]) {
        const node = react.nodes.find((item: { testID: string | null }) => item.testID === testID);
        expect(node).toBeDefined();
        if (!node) continue;
        expectReactBox({ id: testID, height: app.layout(`id:${view}`)?.height }, { id: testID, height: node.bounds.height });
        expectReactBox({ id: testID, fill: app.viewStyle(`id:${view}`)?.backgroundColor ?? null }, { id: testID, fill: node.background });
      }
      // The title is there for screen readers alone.
      // CSS draws the heading of the list in capitals and leaves textContent as written.
      expectReactTexts(app, react.nodes.map((node: { testID: string | null; text: string | null }) => ({
        ...node, text: node.text?.replace("Public tools4 skill(s)", "PUBLIC TOOLS4 skill(s)"),
      })), ["Skills catalog"]);
    });
  }

  test("search includes other catalogs and clearing restores the selected source", async () => {
    const app = await open("base");
    expect(app.texts()).not.toContain("release-review");
    const search = part("base", "search");
    await app.type(search, "release");
    expect(app.texts()).toContain("release-review");
    expect(app.texts()).toContain("release-notes");
    expect(app.texts()).not.toContain("terminal-help");
    await app.press(part("base", "clear"));
    expect(app.value(search)).toBe("");
    expect(app.texts()).toContain("terminal-help");
    expect(app.texts()).not.toContain("release-review");
  });

  test("selection is limited to one source and excludes unusable skills", async () => {
    const app = await open("base");
    expect(app.accessibility(part("base", "select-public:not-installable"))?.disabled).toBe(true);
    await app.type(part("base", "search"), "release");
    await app.press(part("base", "select-public:release-notes"));
    expect(app.accessibility(part("base", "select-public:release-notes"))?.checked).toBe("true");
    expect(app.accessibility(part("base", "select-custom:work:release-review"))?.disabled).toBe(true);
    expect(app.shows(part("base", "install-selected"))).toBe(true);
  });

  test("refresh calls the source without a query and the whole catalog with a query", async () => {
    const app = await open("base");
    const refresh = part("base", "refresh");
    expect(app.accessibility(refresh)?.name).toBe(t("settings.skills.catalog.page.actions.refreshTitle"));
    await app.press(refresh);
    expect(probeCount(app, "load-source:public:true")).toBe(1);
    await app.type(part("base", "search"), "release");
    await app.press(refresh);
    expect(probeCount(app, "load-catalog:true")).toBe(1);
  });

  test("uninstall sends the location and refreshes the specific catalog", async () => {
    const app = await open("base");
    await app.press(part("base", "delete-public:terminal-help"));
    await app.press(part("base", "confirm"));
    expect(probeCount(app, `delete:terminal-help:${fixtureDirectory}:user:opencode:fixture-installation`)).toBe(1);
    expect(probeCount(app, "load-source:public:true")).toBe(1);
    expect(app.count(part("base", "delete-public:terminal-help"))).toBe(0);
    expect(app.shows(part("base", "install-public:terminal-help"))).toBe(true);
  });

  test("removing a custom source saves its ID and directory, closes the dialog and reloads", async () => {
    const app = await open("custom");
    await app.press(part("custom", "remove"));
    expect(app.count("role:dialog")).toBe(1);
    await app.press(part("custom", "confirm"));
    expect(probeCount(app, `remove:custom:work:${fixtureDirectory}`)).toBe(1);
    expect(probeCount(app, "load-catalog:true")).toBe(1);
    expect(app.count("role:dialog")).toBe(0);
    expect(app.count(part("custom", "source-custom:work"))).toBe(0);
  });

  test("loading, empty and catalog failure are distinct", async () => {
    const loading = await open("loading");
    expect(loading.texts()).toContain(t("settings.skills.catalog.page.loading.skills"));
    expect(loading.accessibility(part("loading", "refresh"))?.disabled).toBe(true);
    expect((await open("empty")).texts()).toContain(t("settings.skills.catalog.page.empty.noSkillsTitle"));
    expect((await open("auth")).texts()).toContain(catalogFailure);
  });
});

import { expectEnterKeepsCaret } from "../helpers/enter-keeps-caret";
import { expectReactTexts } from "../helpers/react-text";

test("Enter keeps the cursor in the catalog search", async () => {
  await expectEnterKeepsCaret(await openUnit("skills-catalog-page", {}, { state: "skills-catalog-page-base" }), "id:skills-catalog-page-base-search");
});
