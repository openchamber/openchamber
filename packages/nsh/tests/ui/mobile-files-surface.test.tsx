import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { MOBILE_FILES_NO_DIRECTORY_ID, MOBILE_FILES_PREPARING_ID, MOBILE_FILES_ROOT, MOBILE_FILES_TRANSLATED_ID, mobileFilesSurfaceStates } from "../../src/ui/mobile-files-surface.states";
import reactDark from "../../units/mobile-files-surface/react.dark.layout.json";
import reactLight from "../../units/mobile-files-surface/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const states = [...mobileFilesSurfaceStates];
const LISTED = "mobile-files-surface-listed";
const SEARCH = `id:${LISTED}-search-input`;

const ready = async () => {
  const app = await openUnit("mobile-files-surface");
  await app.waitFor(`id:${LISTED}-row-4`);
  return app;
};

describe("MobileFilesSurface", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("mobile-files-surface", { colorScheme: scheme });
      await app.waitFor(`id:${LISTED}-row-4`);
      for (const { id, width, height } of states) {
        const frame = react.nodes.find((node: { testID: string | null }) => node.testID === `${id}-frame`);
        expect(frame?.bounds.width).toBe(width);
        expect(frame?.bounds.height).toBe(height);
        expect(app.layout(`id:${id}-frame`)?.width).toBe(width);
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await ready();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("lists the project root once, folders first, each file with its size", async () => {
    const app = await ready();
    expect(probeCount(app, `${LISTED}:list:${MOBILE_FILES_ROOT}`)).toBe(1);
    const names = [0, 1, 2, 3, 4].map((index) => app.accessibility(`id:${LISTED}-row-${index}`)?.name);
    expect(names).toEqual(["docs", "src", "a-configuration-file-with-a-rather-long-name-for-the-release-pipeline.yaml 5.1 MB", "package.json 812 B", "readme.md 2.1 KB"]);
    expect(probeCount(app, `${LISTED}:respect-gitignore:true`)).toBe(1);
    const texts = app.texts();
    expect(texts).toContain("2.1 KB");
    expect(texts).toContain("812 B");
    expect(texts).toContain("5.1 MB");
    expect(app.shows(`id:${LISTED}-row-0-meta`)).toBe(false);
    expect(app.shows(`id:${LISTED}-back`)).toBe(false);
  });

  test("empty, failed and loading listings say so", async () => {
    const app = await ready();
    await app.waitFor("id:mobile-files-surface-empty-empty");
    expect(app.texts()).toContain("This directory is empty.");
    await app.waitFor("id:mobile-files-surface-error-state");
    expect(app.texts()).toContain("Permission denied: /home/dev/openchamber");
    expect(app.shows("id:mobile-files-surface-loading-empty")).toBe(false);
    expect(app.shows("id:mobile-files-surface-loading-row-0")).toBe(false);
  });

  test("a folder opens with a way back to its parent, and back lists the parent again", async () => {
    const app = await ready();
    await app.press(`id:${LISTED}-row-1`);
    await app.waitFor(`id:${LISTED}-back`);
    expect(probeCount(app, `${LISTED}:list:${MOBILE_FILES_ROOT}/src`)).toBe(1);
    expect(app.accessibility(`id:${LISTED}-back`)).toMatchObject({ role: "button", name: "Back to openchamber" });
    expect(app.count(`id:${LISTED}-back >> text:src`)).toBe(1);
    expect(app.texts()).toContain("12 KB");
    await app.press(`id:${LISTED}-back`);
    await app.waitFor(`id:${LISTED}-row-4`);
    expect(probeCount(app, `${LISTED}:list:${MOBILE_FILES_ROOT}`)).toBe(2);
    expect(app.shows(`id:${LISTED}-back`)).toBe(false);
  });

  test("a file opens in the editor view, and its back button returns to the list", async () => {
    const app = await ready();
    await app.press(`id:${LISTED}-row-3`);
    expect(probeCount(app, `mobile-files-surface:select:${MOBILE_FILES_ROOT}/package.json`)).toBe(1);
    await app.waitFor(`id:${LISTED}-file-header`);
    expect(app.texts()).toContain("package.json");
    expect(app.accessibility(`id:${LISTED}-file-back`)).toMatchObject({ role: "button", name: "Back" });
    await app.press(`id:${LISTED}-file-back`);
    await app.waitFor(`id:${LISTED}-row-4`);
  });

  test("search waits for typing to pause, shows paths relative to the project, and says when nothing matched", async () => {
    const app = await ready();
    await app.type(SEARCH, "readme");
    await app.waitFor(`id:${LISTED}-result-1`);
    expect(probeCount(app, `${LISTED}:search:readme`)).toBe(1);
    expect(probeCount(app, `${LISTED}:search-scope:${MOBILE_FILES_ROOT}:40`)).toBe(1);
    expect(probeCount(app, `${LISTED}:search:r`)).toBe(0);
    expect(app.texts()).toContain("docs/readme-ru.md");
    await app.press(`id:${LISTED}-result-0`);
    expect(probeCount(app, `mobile-files-surface:select:${MOBILE_FILES_ROOT}/readme.md`)).toBe(1);
  });

  test("pending and failed searches do not show a previous query's rows as the result", async () => {
    const app = await ready();
    await app.type(SEARCH, "pending");
    await app.waitUntil(() => app.texts().some((text) => text.startsWith("Loading")));
    expect(app.shows(`id:${LISTED}-result-0`)).toBe(false);
    await app.clear(SEARCH);
    await app.type(SEARCH, "failed");
    await app.waitUntil(() => app.texts().includes("No files found."));
    expect(app.shows(`id:${LISTED}-result-0`)).toBe(false);
  });

  test("without a directory the file browser is replaced by the project prompt", async () => {
    const app = await openUnit(MOBILE_FILES_NO_DIRECTORY_ID);
    await app.waitFor("text:Select a project to browse files.");
    expect(app.count(`id:${MOBILE_FILES_NO_DIRECTORY_ID}-search-input`)).toBe(0);
    expect(app.layout(`id:${MOBILE_FILES_NO_DIRECTORY_ID}-frame`)?.width).toBe(390);
  });

  test("a preparing space has no active search or list", async () => {
    const app = await openUnit(MOBILE_FILES_PREPARING_ID);
    expect(app.count(`id:${MOBILE_FILES_PREPARING_ID}`)).toBe(1);
    expect(app.count(`id:${MOBILE_FILES_PREPARING_ID}-list`)).toBe(0);
    expect(app.count(`id:${MOBILE_FILES_PREPARING_ID}-refresh`)).toBe(0);
  });

  test("the translated narrow browser keeps the search name and usable row buttons", async () => {
    const app = await openUnit(MOBILE_FILES_TRANSLATED_ID);
    await app.waitFor("label:البحث في الملفات");
    expect(app.layout(`id:${MOBILE_FILES_TRANSLATED_ID}-frame`)?.width).toBe(290);
    const folder = `id:${MOBILE_FILES_TRANSLATED_ID}-row-1`;
    expect(app.accessibility(folder)).toMatchObject({ role: "button", name: "src", disabled: false });
    await app.press(folder);
    await app.waitFor(`id:${MOBILE_FILES_TRANSLATED_ID}-back`);
  });

  test("the row menu copies its own path without opening the file", async () => {
    const app = await ready();
    await app.rightClick(`id:${LISTED}-row-3`);
    const copy = `id:${LISTED}-row-3-copy-path`;
    await app.waitFor(copy);
    expect(app.accessibility(copy)).toMatchObject({ role: "menuitem", name: "Copy Path", disabled: false });
    await app.press(copy);
    await app.waitUntil(() => !app.shows(copy));
    expect(probeCount(app, `${LISTED}:copy:${MOBILE_FILES_ROOT}/package.json`)).toBe(1);
    expect(probeCount(app, `mobile-files-surface:select:${MOBILE_FILES_ROOT}/package.json`)).toBe(0);
  });

  test("the keyboard moves from search to refresh and activates it", async () => {
    const app = await ready();
    if (headless(app)) return;
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitUntil(() => probeCount(app, `${LISTED}:list:${MOBILE_FILES_ROOT}`) === 2);
  });

  test("a search with no match shows the empty result", async () => {
    const app = await ready();
    await app.type(SEARCH, "zzz");
    await app.waitUntil(() => app.texts().includes("No files found."));
  });

  test("refresh lists the folder again and close calls the owner once", async () => {
    const app = await ready();
    expect(app.accessibility(`id:${LISTED}-refresh`)).toMatchObject({ role: "button", name: "Refresh files" });
    await app.press(`id:${LISTED}-refresh`);
    expect(probeCount(app, `${LISTED}:list:${MOBILE_FILES_ROOT}`)).toBe(2);
    expect(app.shows(`id:${LISTED}-close`)).toBe(false);
    expect(app.accessibility("id:mobile-files-surface-closable-close")).toMatchObject({ role: "button", name: "Close" });
    await app.press("id:mobile-files-surface-closable-close");
    expect(probeCount(app, "mobile-files-surface-closable:close")).toBe(1);
  });
});
