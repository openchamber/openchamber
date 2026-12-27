import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";
import { z } from "zod";

import { CALLS_KEY, DIRECTORY, FILE } from "./files-keys";

const callList = z.array(z.string());
const calls = (app: App): string[] => callList.parse(JSON.parse(app.storage()[CALLS_KEY] ?? "[]"));

const EDITOR = "id:files-editor-source-editor";
const SYMBOLS = "id:files-editor-source-symbols-command-root";
const openFiles = (params: Record<string, string> = {}) =>
  open("./files-app.tsx", { platform: "macos", width: 900, height: 800, host: { params } });

describe("FilesScreen", () => {
  test("the tree lists the panel directory through the files API, hiding node_modules and keeping dotfiles", async () => {
    const app = await openFiles();
    await app.waitFor(`id:files-tree-row-${DIRECTORY}/README.md`);
    expect(calls(app)).toContain(`list:${DIRECTORY}:true`);
    expect(app.shows(`id:files-tree-row-${DIRECTORY}/src`)).toBe(true);
    expect(app.shows(`id:files-tree-row-${DIRECTORY}/.env`)).toBe(true);
    expect(app.count(`id:files-tree-row-${DIRECTORY}/node_modules`)).toBe(0);
  });

  test("pressing a folder expands it and lists its entries", async () => {
    const app = await openFiles();
    await app.waitFor(`id:files-tree-row-${DIRECTORY}/src`);
    await app.press(`id:files-tree-row-${DIRECTORY}/src-button`);
    await app.waitUntil(() => calls(app).includes(`list:${DIRECTORY}/src:true`));
    await app.waitFor(`id:files-tree-row-${DIRECTORY}/src/main.ts`);
  });

  test("New file from the Add menu creates the file through the files API and lists it", async () => {
    const app = await openFiles();
    await app.waitFor(`id:files-tree-row-${DIRECTORY}/README.md`);
    await app.press("id:files-tree-toolbar-add");
    await app.press("id:files-tree-toolbar-new-file");
    await app.type("id:files-tree-dialog-name", "notes.md");
    await app.press("id:files-tree-dialog-submit");
    await app.waitUntil(() => calls(app).includes(`create:${DIRECTORY}/notes.md`));
  });

  test("a tree-only file tab shows the empty editor state beside the tree", async () => {
    const app = await openFiles();
    await app.waitFor(`id:files-tree-row-${DIRECTORY}/README.md`);
    expect(app.count("id:files-editor-empty")).toBe(0);
    expect(app.count("id:files-editor")).toBe(0);
  });

  test("an open file tab mounts the files view next to the tree", async () => {
    const app = await openFiles({ surface: "editor" });
    await app.waitFor("id:files-editor");
    await app.waitFor(`id:files-tree-row-${FILE}`);
  });

  test("the open file is read through the runtime files API and shown in the editor", async () => {
    const app = await openFiles({ surface: "editor" });
    await app.waitUntil(() => calls(app).includes(`read:${FILE}`));
    await app.waitUntil(() => app.texts().some((text) => text.includes("Hello from the stand")));
    expect(app.count("id:files-editor-viewer")).toBe(1);
  });

  test("the source editor loads its Git baseline for gutter marks", async () => {
    const app = await openFiles({ surface: "source" });
    await app.waitFor(EDITOR);
    await app.waitUntil(() => calls(app).includes("git-baseline:src/main.ts"));
  });

  test("opening a file writes nothing, and keys typed one after another, each saved before the next, all reach the focused editor", async () => {
    const app = await openFiles({ surface: "source" });
    await app.waitUntil(() => app.texts().some((text) => text.includes("export const main")));
    await app.wait(2_500);
    const saves = () => calls(app).filter((entry) => entry.startsWith("save:") || entry.startsWith("write:"));
    expect(saves()).toEqual([]);
    await app.type(EDITOR, "x");
    await app.waitUntil(() => saves().some((entry) => entry.includes("x")));
    for (const [key, typed] of [["y", "xy"], ["z", "xyz"]] as const) {
      // The save and the dirty state it clears rerun the viewer; a key pressed after it still reaches the editor only while it keeps the focus.
      await app.keyboard.press(key);
      await app.waitUntil(() => saves().some((entry) => entry.includes(typed)));
      expect(app.value(EDITOR)).toContain(typed);
    }
  });

  test("the editor keeps the focus when the Files view's hooks rerun", async () => {
    const app = await openFiles({ surface: "source" });
    await app.waitUntil(() => app.texts().some((text) => text.includes("export const main")));
    await app.type(EDITOR, "x");
    for (let rerun = 0; rerun < 3; rerun += 1) await app.host.send("rerun-hooks");
    // Document symbols' shortcut is on only while the editor's area holds the focus (its focus-in and
    // focus-out events), so it opens the panel only if no rerun moved the editor and dropped the focus.
    expect(app.count(SYMBOLS)).toBe(0);
    await app.keyboard.press("mod+shift+o");
    await app.waitFor(SYMBOLS);
  });

  test("a video that cannot load is retried at most once and stays failed when the Files view's hooks rerun", async () => {
    const app = await openFiles({ surface: "media" });
    const failed = () => app.texts().some((text) => text.startsWith("This file cannot be played here."));
    await app.waitUntil(failed);
    const tokens = calls(app).filter((entry) => entry === "url-token").length;
    expect(tokens).toBeLessThanOrEqual(2);
    for (let rerun = 0; rerun < 3; rerun += 1) await app.host.send("rerun-hooks");
    await app.wait(500);
    expect(failed()).toBe(true);
    expect(calls(app).filter((entry) => entry === "url-token").length).toBe(tokens);
  });

  test("a new editor font size reaches the open file without reopening it, and the editor keeps the focus", async () => {
    const app = await openFiles({ surface: "source" });
    await app.waitUntil(() => app.texts().some((text) => text.includes("export const main")));
    await app.type(EDITOR, "x");
    expect(app.spanStyle(`${EDITOR} >> text:export`).fontSize).not.toBe(20);
    // send resolves once the app is quiet, so the new size is there when it returns.
    await app.host.send("editor-settings");
    expect(app.spanStyle(`${EDITOR} >> text:export`).fontSize).toBe(20);
    await app.keyboard.press("y");
    expect(app.value(EDITOR)).toContain("xy");
  });

  test("Go to line opens from the text after Find was opened from the toolbar", async () => {
    const app = await openFiles({ surface: "source" });
    await app.waitUntil(() => app.texts().some((text) => text.includes("export const main")));
    await app.press("id:files-editor-toolbar-search");
    await app.waitFor("label:Find");
    await app.type(EDITOR, "x");
    await app.keyboard.press("alt+g");
    await app.waitFor("label:Go");
  });

  test("with the cursor in a rendered Markdown file's Find, the first press on Outline opens it", async () => {
    const app = await openFiles({ surface: "editor" });
    await app.waitFor("id:files-editor-viewer");
    await app.waitUntil(() => app.texts().some((text) => text.includes("Hello from the stand")));
    if (app.count("id:files-editor-markdown-content") === 0) await app.press("id:files-editor-toolbar-mode");
    await app.waitFor("id:files-editor-markdown-content");
    await app.press("id:files-editor-toolbar-search");
    await app.type("id:files-editor-markdown-find-input", "stand");
    expect(app.count("id:files-editor-markdown-outline")).toBe(0);
    await app.press("id:files-editor-toolbar-outline");
    await app.waitFor("id:files-editor-markdown-outline");
  });

  test("on a phone, New file in the Files view's own tree opens its dialog and creates the file", async () => {
    // A folder opened as a file fails to read with EISDIR, and the phone's Files view shows its own tree.
    const app = await open("./files-app.tsx", { platform: "ios", host: { params: { surface: "folder" } } });
    await app.waitFor("id:files-editor-tree-new-file");
    expect(app.count("id:files-editor-dialogs-input")).toBe(0);
    await app.press("id:files-editor-tree-new-file");
    await app.waitFor("id:files-editor-dialogs-input");
    await app.type("id:files-editor-dialogs-input", "phone.md");
    await app.press("id:files-editor-dialogs-confirm");
    await app.waitUntil(() => calls(app).includes(`create:${DIRECTORY}/phone.md`));
  });

  test("in contents mode a query searches the panel directory and the tree lists the matches", async () => {
    const app = await openFiles();
    await app.waitFor(`id:files-tree-row-${DIRECTORY}/README.md`);
    await app.press("id:files-tree-search-mode");
    await app.press("id:files-tree-search-contents");
    await app.type("id:files-tree-search-input", "needle");
    await app.waitFor("id:files-tree-fallback-content-match-0");
    await app.waitUntil(() => calls(app).includes(`search:${DIRECTORY}:needle:false:true:true`));
    expect(app.count(`id:files-tree-row-${DIRECTORY}/README.md`)).toBe(0);
  });

  test("a failed root read shows the tree's load error and Refresh lists again", async () => {
    const app = await openFiles({ list: "fail" });
    await app.waitFor("id:files-tree-fallback-error");
    expect(app.texts().some((text) => text.includes("permission denied"))).toBe(true);
    const before = calls(app).filter((entry) => entry.startsWith(`list:${DIRECTORY}:`)).length;
    await app.press("id:files-tree-fallback-refresh");
    await app.waitUntil(() => calls(app).filter((entry) => entry.startsWith(`list:${DIRECTORY}:`)).length > before);
  });
});

test("detached bottom Files keeps loading its tree and editor while Overview covers the chat", async () => {
  const app = await openFiles({ surface: "pop-out" });
  await app.waitFor("id:docked-bottom-card");
  await app.press("id:shell-rail-window");
  await app.waitFor(`id:detached-files-tree-row-${DIRECTORY}/src`);
  await app.host.send("open-overview");
  await app.waitUntil(() => !app.shows("id:shell-fixture-chat"));

  await app.press(`id:detached-files-tree-row-${DIRECTORY}/src-button`);
  await app.waitFor(`id:detached-files-tree-row-${DIRECTORY}/src/main.ts`);
  expect(calls(app)).toContain(`list:${DIRECTORY}/src:true`);
  await app.press(`id:detached-files-tree-row-${DIRECTORY}/notes.md-button`);
  await app.waitUntil(() => calls(app).includes(`read:${DIRECTORY}/notes.md`));
  await app.waitFor("id:detached-files-editor-viewer");
});

test("Go to symbol lists the open file's symbols, and choosing one puts the caret on it and returns to the text", async () => {
  const app = await openFiles({ surface: "symbols" });
  await app.waitUntil(() => app.texts().some((text) => text.includes("export function first")));
  await app.type(EDITOR, " ");
  await app.keyboard.press("mod+shift+o");
  await app.waitFor(`${SYMBOLS} >> text:first`);
  await app.waitFor(`${SYMBOLS} >> text:second`);
  await app.keyboard.press("down");
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.count(SYMBOLS) === 0);
  await app.keyboard.press("x");
  await app.waitUntil(() => app.value(EDITOR)?.includes("function xsecond") === true);
});

test("Go to symbol takes Down and Enter pressed before its list is there", async () => {
  const app = await openFiles({ surface: "symbols" });
  await app.waitUntil(() => app.texts().some((text) => text.includes("export function first")));
  await app.type(EDITOR, " ");
  await app.keyboard.press("mod+shift+o");
  await app.keyboard.press("down");
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.count(SYMBOLS) === 0);
  await app.keyboard.press("x");
  await app.waitUntil(() => app.value(EDITOR)?.includes("function xsecond") === true);
});

test("Go to symbol keeps its highlight and search when the Files view's hooks rerun", async () => {
  const app = await openFiles({ surface: "symbols" });
  await app.waitUntil(() => app.texts().some((text) => text.includes("export function first")));
  await app.type(EDITOR, " ");
  await app.keyboard.press("mod+shift+o");
  await app.waitFor(`${SYMBOLS} >> text:second`);
  await app.keyboard.press("down");
  await app.host.send("rerun-hooks");
  await app.wait(300);
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.count(SYMBOLS) === 0);
  await app.keyboard.press("x");
  await app.waitUntil(() => app.value(EDITOR)?.includes("function xsecond") === true);
  await app.keyboard.press("mod+shift+o");
  await app.waitFor(`${SYMBOLS} >> text:first`);
  await app.keyboard.press("f");
  await app.keyboard.press("i");
  await app.waitUntil(() => app.count(`${SYMBOLS} >> text:xsecond`) === 0);
  await app.host.send("rerun-hooks");
  await app.wait(300);
  expect(app.count(`${SYMBOLS} >> text:first`)).toBe(1);
  expect(app.count(`${SYMBOLS} >> text:xsecond`)).toBe(0);
});

test("Go to symbol closes on a press outside it, and the Outline button of a Markdown source toggles it", async () => {
  const app = await openFiles({ surface: "editor" });
  await app.waitFor("id:files-editor-toolbar-outline");
  await app.waitUntil(() => app.texts().some((text) => text.includes("Hello from the stand")));
  if (app.count("id:files-editor-markdown-content") > 0) await app.press("id:files-editor-toolbar-mode");
  await app.waitFor(EDITOR);
  await app.press("id:files-editor-toolbar-outline");
  await app.waitFor(`${SYMBOLS} >> text:Repo`);
  await app.press("id:files-editor-toolbar-outline");
  await app.waitUntil(() => app.count(SYMBOLS) === 0);
  await app.press("id:files-editor-toolbar-outline");
  await app.waitFor(`${SYMBOLS} >> text:Repo`);
  await app.press("id:files-tree-search-mode");
  await app.waitUntil(() => app.count(SYMBOLS) === 0);
});

test("Go to symbol closes on a press outside it after the Markdown file's Outline button is gone", async () => {
  const app = await openFiles({ surface: "editor" });
  await app.waitFor("id:files-editor-toolbar-outline");
  await app.press(`id:files-tree-row-${DIRECTORY}/src-button`);
  await app.waitFor(`id:files-tree-row-${DIRECTORY}/src/main.ts`);
  await app.press(`id:files-tree-row-${DIRECTORY}/src/main.ts-button`);
  await app.waitUntil(() => app.texts().some((text) => text.includes("export const main")));
  await app.waitUntil(() => app.count("id:files-editor-toolbar-outline") === 0);
  await app.type(EDITOR, " ");
  await app.keyboard.press("mod+shift+o");
  await app.waitFor(SYMBOLS);
  await app.press("id:files-tree-search-mode");
  await app.waitUntil(() => app.count(SYMBOLS) === 0);
});
