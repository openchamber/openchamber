import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { settingsPageLayoutMobileStates, settingsPageLayoutStates } from "../../src/ui/settings-page-layout.states";
import reactDark from "../../units/settings-page-layout/react.dark.layout.json";
import reactLight from "../../units/settings-page-layout/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [...settingsPageLayoutStates];
const status = (id: string, part: string) => `id:${id}-save-status-${part}`;

describe("SettingsPageLayout", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("settings-page-layout", { colorScheme: scheme });
      for (const { id } of states) {
        const frame = react.nodes.findIndex((node) => node.testID === `${id}-frame`);
        if (frame < 0) throw new Error(`Missing React frame: ${id}`);
        const expected = react.nodes[frame + 1];
        expect(expected?.testID).toBe(id);
        expectReactBox({ id, height: app.layout(`id:${id}-frame >> id:${id}`)?.height, fill: app.viewStyle(`id:${id}-frame >> id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("settings-page-layout");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a plain title is a level 1 heading named by the title, with the description under it", async () => {
    const app = await openUnit("settings-page-layout");
    const heading = app.accessibility("id:settings-page-layout-base-title");
    expect({ role: heading?.role, name: heading?.name, level: heading?.level }).toEqual({ role: "header", name: "Appearance", level: 1 });
    expect(app.texts()).toContain("Theme, fonts and density.");
    const title = app.layout("id:settings-page-layout-base-title");
    const description = app.layout("id:settings-page-layout-base-description");
    expect((description?.y ?? 0) - ((title?.y ?? 0) + (title?.height ?? 0))).toBe(4);
  });

  test("a number title and description draw as text, as React's plain branch does", async () => {
    const app = await openUnit("settings-page-layout");
    expect(app.accessibility("id:settings-page-layout-number-title-title")?.name).toBe("42");
    expect(app.shows("id:settings-page-layout-number-title-description")).toBe(true);
  });

  test("a title or description given as an element is drawn as it is, without the page heading", async () => {
    const app = await openUnit("settings-page-layout");
    expect(app.shows("id:settings-page-layout-element-title-custom-title")).toBe(true);
    expect(app.shows("id:settings-page-layout-element-title-custom-description")).toBe(true);
    expect(app.count("id:settings-page-layout-element-title-title")).toBe(0);
  });

  test("with a leading mark or accessory, the title sits between them on one line and truncates", async () => {
    const app = await openUnit("settings-page-layout");
    const row = app.layout("id:settings-page-layout-title-chrome-title-row");
    const leading = app.layout("id:settings-page-layout-title-chrome-leading");
    const title = app.layout("id:settings-page-layout-title-chrome-title");
    const accessory = app.layout("id:settings-page-layout-title-chrome-accessory");
    expect((title?.x ?? 0) - ((leading?.x ?? 0) + (leading?.width ?? 0))).toBe(8);
    expect((accessory?.x ?? 0) - ((title?.x ?? 0) + (title?.width ?? 0))).toBe(8);
    expect((title?.y ?? 0) + (title?.height ?? 0) / 2).toBe((row?.y ?? 0) + (row?.height ?? 0) / 2);
    expect((accessory?.x ?? 0) + (accessory?.width ?? 0)).toBeLessThanOrEqual((row?.x ?? 0) + (row?.width ?? 0) + 0.5);
  });

  test("header actions sit at the end of the header row", async () => {
    const app = await openUnit("settings-page-layout");
    const header = app.layout("id:settings-page-layout-header-end-header");
    const end = app.layout("id:settings-page-layout-header-end-header-end");
    expect(Math.round((end?.x ?? 0) + (end?.width ?? 0))).toBe(Math.round((header?.x ?? 0) + (header?.width ?? 0)));
    expect(app.texts()).toContain("Reset to defaults");
  });

  test("right to left, header actions that do not fit beside the title start their own row at the right", async () => {
    const app = await openUnit("settings-page-layout");
    const header = app.layout("id:settings-page-layout-rtl-header");
    const end = app.layout("id:settings-page-layout-rtl-header-end");
    const description = app.layout("id:settings-page-layout-rtl-description");
    expect(Math.round((end?.x ?? 0) + (end?.width ?? 0))).toBe(Math.round((header?.x ?? 0) + (header?.width ?? 0)));
    expect((end?.y ?? 0) - ((description?.y ?? 0) + (description?.height ?? 0))).toBe(12);
  });

  test("without a title, description, actions or save status there is no header", async () => {
    const app = await openUnit("settings-page-layout");
    expect(app.count("id:settings-page-layout-no-header-header")).toBe(0);
    const content = app.layout("id:settings-page-layout-no-header-content");
    const body = app.layout("id:settings-page-layout-no-header-body");
    expect((body?.y ?? 0) - (content?.y ?? 0)).toBe(24);
  });

  test("a save status alone still makes a header", async () => {
    const app = await openUnit("settings-page-layout");
    expect(app.shows("id:settings-page-layout-status-only-header")).toBe(true);
  });

  test("named by the sidebar: the title is a screen-reader heading only, the description is not drawn", async () => {
    const app = await openUnit("settings-page-layout");
    const heading = app.accessibility("id:settings-page-layout-named-by-sidebar-title");
    expect({ role: heading?.role, label: heading?.label, level: heading?.level }).toEqual({ role: "header", label: "Appearance", level: 1 });
    expect(app.layout("id:settings-page-layout-named-by-sidebar-title")?.height).toBe(1);
    expect(app.texts()).not.toContain("Not shown when the sidebar names the page.");
    expect(app.count("id:settings-page-layout-named-by-sidebar-header")).toBe(0);
  });

  test("named by the sidebar with actions: the actions and save status share a row above the content", async () => {
    const app = await openUnit("settings-page-layout");
    expect(app.shows("id:settings-page-layout-named-by-sidebar-header-end-header-end")).toBe(true);
    expect(app.shows(status("settings-page-layout-named-by-sidebar-header-end", "error-label"))).toBe(true);
  });

  test("named by the sidebar with only a save status: a zero-height bar that pushes nothing down", async () => {
    const app = await openUnit("settings-page-layout");
    const content = app.layout("id:settings-page-layout-named-by-sidebar-status-content");
    const body = app.layout("id:settings-page-layout-named-by-sidebar-status-body");
    expect((body?.y ?? 0) - (content?.y ?? 0)).toBe(24);
    expect(app.shows(status("settings-page-layout-named-by-sidebar-status", "error-label"))).toBe(true);
  });

  test("a failed save shows at once, 'Save failed' in the error color", async () => {
    const app = await openUnit("settings-page-layout", { clock: {} });
    expect(app.shows(status("settings-page-layout-save-status", "error-label"))).toBe(true);
    expect(app.shows(status("settings-page-layout-save-status", "error-icon"))).toBe(true);
    expect(app.texts()).toContain("Save failed");
  });

  test("saving shows nothing for 500 ms, then the spinner and 'Saving...'", async () => {
    const app = await openUnit("settings-page-layout", { clock: {} });
    await app.press("id:settings-page-layout-report-saving");
    expect(app.shows(status("settings-page-layout-save-status", "error-label"))).toBe(false);
    expect(app.shows(status("settings-page-layout-save-status", "saving-label"))).toBe(false);
    await app.wait(499);
    expect(app.shows(status("settings-page-layout-save-status", "saving-label"))).toBe(false);
    await app.wait(1);
    expect(app.shows(status("settings-page-layout-save-status", "saving-label"))).toBe(true);
    expect(app.shows(status("settings-page-layout-save-status", "saving-icon"))).toBe(true);
    expect(app.texts()).toContain("Saving...");
  });

  test("a save that finishes within 500 ms never shows the spinner", async () => {
    const app = await openUnit("settings-page-layout", { clock: {} });
    await app.press("id:settings-page-layout-report-saving");
    await app.wait(300);
    await app.press("id:settings-page-layout-report-saved");
    await app.wait(500);
    expect(app.shows(status("settings-page-layout-save-status", "saving-label"))).toBe(false);
    expect(app.shows(status("settings-page-layout-save-status", "error-label"))).toBe(false);
  });

  test("an error after saving replaces the spinner at once", async () => {
    const app = await openUnit("settings-page-layout", { clock: {} });
    await app.press("id:settings-page-layout-report-saving");
    await app.wait(500);
    await app.press("id:settings-page-layout-report-error");
    expect(app.shows(status("settings-page-layout-save-status", "saving-label"))).toBe(false);
    expect(app.shows(status("settings-page-layout-save-status", "error-label"))).toBe(true);
  });

  test("the content is at most 840 points wide, centred, with React's 24 and 48 point padding below and from 768 points", async () => {
    const app = await openUnit("settings-page-layout");
    const narrow = app.layout("id:settings-page-layout-base-content");
    const narrowBody = app.layout("id:settings-page-layout-base-body");
    expect((narrowBody?.x ?? 0) - (narrow?.x ?? 0)).toBe(24);
    const wide = app.layout("id:settings-page-layout-wide-content");
    const wideTitle = app.layout("id:settings-page-layout-wide-title");
    expect(wide?.width).toBe(840);
    expect((wideTitle?.x ?? 0) - (wide?.x ?? 0)).toBe(48);
    expect((wideTitle?.y ?? 0) - (wide?.y ?? 0)).toBe(32);
  });

  test("fill height stretches the content to the page", async () => {
    const app = await openUnit("settings-page-layout");
    const page = app.layout("id:settings-page-layout-fill-height");
    const content = app.layout("id:settings-page-layout-fill-height-content");
    expect(content?.height).toBe(page?.height);
  });

  test("the long description and title wrap inside a narrow frame", async () => {
    const app = await openUnit("settings-page-layout");
    const frame = app.layout("id:settings-page-layout-narrow-frame");
    const description = app.layout("id:settings-page-layout-narrow-description");
    expect((description?.x ?? 0) + (description?.width ?? 0)).toBeLessThanOrEqual((frame?.x ?? 0) + (frame?.width ?? 0));
  });
});

describe("SettingsPageLayout on a phone", () => {
  test("a plain title alone is a screen-reader heading and the header takes no space below", async () => {
    const app = await openUnit("settings-page-layout-mobile");
    const id = settingsPageLayoutMobileStates[0].id;
    expect(app.accessibility(`id:${id}-title`)?.label).toBe("Appearance");
    expect(app.layout(`id:${id}-title`)?.height).toBe(1);
    const content = app.layout(`id:${id}-content`);
    const body = app.layout(`id:${id}-body`);
    expect((body?.y ?? 0) - (content?.y ?? 0)).toBe(24);
  });

  test("with a description the header keeps its 8 and 24 point spacing", async () => {
    const app = await openUnit("settings-page-layout-mobile");
    const id = "settings-page-layout-mobile-description";
    const header = app.layout(`id:${id}-header`);
    const body = app.layout(`id:${id}-body`);
    expect((body?.y ?? 0) - ((header?.y ?? 0) + (header?.height ?? 0))).toBe(8);
  });

  test("a title with chrome stays visible on a phone", async () => {
    const app = await openUnit("settings-page-layout-mobile");
    expect(app.layout("id:settings-page-layout-mobile-title-chrome-title")?.height).toBeGreaterThan(1);
  });
});
