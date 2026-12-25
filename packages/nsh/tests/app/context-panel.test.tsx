import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { CALLS_KEY, DIRECTORY, FILE_B, TABS_KEY } from "./context-panel-keys";

const openPanel = (surface: string) =>
  open("./context-panel-app.tsx", { platform: "macos", width: 1280, height: 860, host: { params: { surface } } });

const calls = (app: App): string[] => JSON.parse(app.storage()[CALLS_KEY] ?? "[]");
const tabIds = (app: App): string[] => JSON.parse(app.storage()[TABS_KEY] ?? "[]");

const openSizingPanel = () =>
  open("./context-panel-app.tsx", { platform: "macos", width: 1600, height: 860, host: { params: { surface: "sizing" } } });

describe("ContextPanelScreen", () => {
  test("Expand panel folds the sidebar, leaves the chat its configured width and gives both back", async () => {
    const app = await openSizingPanel();
    const width = (id: string) => app.layout(`id:${id}`)?.width ?? 0;
    const row = width("shell-row");
    expect(width("panel")).toBe(640);

    await app.press("id:panel >> role:button[Expand panel]");
    await app.waitUntil(() => width("shell-row") === row + 360 && width("panel") === row);
    expect(width("shell-main")).toBe(360 - 8);

    await app.press("id:panel >> role:button[Collapse panel]");
    await app.waitUntil(() => width("shell-row") === row && width("panel") === 640);
  });

  test("dragging the resize handle stops at the shell width minus 320", async () => {
    const app = await openSizingPanel();
    const available = (app.layout("id:shell-main")?.width ?? 0) + 640;
    const maxWidth = available - 320;

    await app.drag("id:panel-resize", { x: -600 });
    await app.waitUntil(() => app.layout("id:panel")?.width === maxWidth);
    expect(app.layout("id:shell-main")?.width).toBe(320);

    await app.setViewport(1800, 860);
    expect(app.layout("id:panel")?.width).toBe(maxWidth);
  });

  test("shrinking the window clamps the panel without changing its saved width", async () => {
    const app = await openSizingPanel();
    const available = (app.layout("id:shell-main")?.width ?? 0) + 640;

    await app.setViewport(1180, 860);
    await app.waitUntil(() => app.layout("id:panel")?.width === available - 420 - 320);

    await app.setViewport(880, 860);
    await app.waitUntil(() => app.layout("id:panel")?.width === 320);

    await app.setViewport(1600, 860);
    await app.waitUntil(() => app.layout("id:panel")?.width === 640);
  });

  test("the Git surface open in the UI store shows the git body and its mode title", async () => {
    const app = await openPanel("git");
    expect(app.count("id:panel-card")).toBe(1);
    expect(app.count("id:body-git")).toBe(1);
    expect(app.count("id:body-terminal")).toBe(0);
    expect(app.count("id:body-files")).toBe(0);
  });

  test("the shell's Git rail shows a change dot even with the Git surface closed", async () => {
    const app = await openPanel("git-badge");
    await app.waitFor("id:shell-rail-surface-git-badge");
    expect(app.count("id:panel-card")).toBe(0);
  });

  test("a Changes tab shows the diff body for that tab", async () => {
    const app = await openPanel("diff");
    await app.waitFor("text:Diff body working shown");
    expect(app.count("id:body-git")).toBe(0);
  });

  test("the Walkthrough tab shows the walkthrough body for the panel directory", async () => {
    const app = await openPanel("walkthrough");
    await app.waitFor(`text:Walkthrough body ${DIRECTORY}`);
    expect(app.count("id:body-diff")).toBe(0);
  });

  test("the Terminal surface shows the terminal body", async () => {
    const app = await openPanel("terminal");
    expect(app.count("id:body-terminal")).toBe(1);
    expect(app.count("id:body-git")).toBe(0);
  });

  test("the work status host shows the card a chat column mounts and keeps it while the card reserves its column", async () => {
    const app = await openPanel("work-status");
    await app.waitFor("id:work-status-card");
    await app.waitUntil(() => calls(app).includes("work-status-card:reserved"));
    expect(app.count("id:work-status-card")).toBe(1);
    expect(calls(app).filter((entry) => entry === "work-status-card:setup")).toHaveLength(1);
  });

  test("a closed zone renders no card", async () => {
    const app = await openPanel("none");
    expect(app.count("id:panel-card")).toBe(0);
  });

  test("the close button closes the zone through the UI store", async () => {
    const app = await openPanel("git");
    await app.press("id:panel-close");
    expect(calls(app)).toContain(`close-zone:${DIRECTORY}:right`);
    expect(app.count("id:panel-card")).toBe(0);
  });

  test("file tabs show the files body, the tab strip and the file names from the store", async () => {
    const app = await openPanel("file");
    expect(app.count("id:body-files")).toBe(1);
    expect(app.count("id:panel-tabs")).toBe(1);
    expect(app.texts()).toContain("alpha.ts");
    expect(app.texts()).toContain("beta.ts");
  });

  test("typing in a file keeps the focus while its preview tab turns into a kept one", async () => {
    const app = await openPanel("file-preview");
    await app.type("id:body-field", "a");
    for (const letter of ["b", "c"]) await app.keyboard.press(letter);
    expect(app.value("id:body-field")).toBe("abc");
  });

  test("the close shortcut closes in the panel pressed last", async () => {
    const app = await openPanel("two-panels");
    const shortcuts = () => calls(app).filter((entry) => entry.startsWith("shortcut:"));
    await app.waitFor("id:closable-terminal");
    await app.waitFor("id:closable-file");
    for (const [index, name] of ["terminal", "file", "terminal"].entries()) {
      await app.press(`id:closable-${name}`);
      await app.host.send("close-tab");
      await app.waitUntil(() => shortcuts().length === index + 1);
    }
    expect(shortcuts()).toEqual(["shortcut:terminal", "shortcut:file", "shortcut:terminal"]);
  });

  test("with the editor hidden, the close shortcut closes the active file tab of the panel", async () => {
    const app = await openPanel("file-tree");
    const [first, second] = tabIds(app);
    await app.host.send("close-tab");
    await app.waitUntil(() => calls(app).includes(`close-tabs:${DIRECTORY}:${second}`));
    expect(calls(app)).not.toContain(`close-tabs:${DIRECTORY}:${first}`);
  });

  test("selecting and closing a file tab call the UI store's tab actions", async () => {
    const app = await openPanel("file");
    const [first, second] = tabIds(app);
    expect(second).toBeDefined();
    await app.press(`id:panel-tabs-${first}`);
    expect(calls(app)).toContain(`select:${DIRECTORY}:${first}`);
    await app.hover(`id:panel-tabs-${second}`);
    await app.press(`id:panel-tabs-${second}-close`);
    expect(calls(app)).toContain(`close-tabs:${DIRECTORY}:${second}`);
    expect(app.texts()).not.toContain("beta.ts");
  });

  test("closing a tab with unsaved edits waits for the draft decision", async () => {
    const app = await openPanel("file-draft");
    const [, id] = tabIds(app);
    await app.waitFor(`id:use-context-file-tab-drafts-${id}-mark`);
    await app.hover(`id:panel-tabs-${id}`);
    await app.press(`id:panel-tabs-${id}-close`);
    await app.waitUntil(() => calls(app).includes(`confirm-close:${FILE_B}`));
    expect(calls(app)).not.toContain(`close-tabs:${DIRECTORY}:${id}`);
    expect(app.texts()).toContain("beta.ts");
  });

  test("cancel keeps dirty canvas edits and discarding closes the file tab", async () => {
    const app = await openPanel("file-canvas");
    const [, id] = tabIds(app);
    const tab = `id:panel-tabs-${id}`;
    const close = async () => {
      await app.hover(tab);
      await app.press(`${tab}-close`);
      await app.waitFor("id:canvas-close");
    };
    await close();
    await app.press("id:canvas-close-cancel");
    await app.waitUntil(() => !app.shows("id:canvas-close"));
    expect(app.shows(tab)).toBe(true);
    expect(calls(app)).not.toContain(`close-tabs:${DIRECTORY}:${id}`);

    await close();
    await app.press("id:canvas-close-discard");
    await app.waitUntil(() => calls(app).includes(`close-tabs:${DIRECTORY}:${id}`));
    expect(app.shows(tab)).toBe(false);
  });

  test("discard closes the tab while the save still runs, and the late save answers no later question", async () => {
    const app = await openPanel("file-canvas-saving");
    const [, id] = tabIds(app);
    const tab = `id:panel-tabs-${id}`;
    const closed = `close-tabs:${DIRECTORY}:${id}`;
    await app.hover(tab);
    await app.press(`${tab}-close`);
    await app.waitFor("id:canvas-close");
    await app.press("id:canvas-close-save");
    await app.waitUntil(() => !app.enabled("id:canvas-close-save"));
    expect(app.enabled("id:canvas-close-cancel")).toBe(false);
    await app.press("id:canvas-close-discard");
    await app.waitUntil(() => calls(app).includes(closed));
    expect(app.shows("id:canvas-close")).toBe(false);

    await app.host.send("ask-again");
    await app.waitFor("id:canvas-close");
    await app.host.send("finish-save");
    await app.waitUntil(() => calls(app).includes("save-finished"));
    await app.waitUntil(() => app.enabled("id:canvas-close-save"));
    expect(app.shows("id:canvas-close")).toBe(true);
    expect(calls(app)).not.toContain("closed-again");
    expect(calls(app).filter((entry) => entry === closed)).toHaveLength(1);
  });

  test("the file tree toggle calls the UI store", async () => {
    const app = await openPanel("file");
    await app.press("id:panel-tree");
    expect(calls(app)).toContain("toggle-tree");
  });
});

describe("Context panel pop-out", () => {
  const openShell = (platform: "linux" | "web" | "ios" = "linux", layout?: "phone", storage?: Record<string, string>) =>
    open("./context-panel-app.tsx", { platform, width: 1440, height: 900, storage, host: { params: {
      surface: "pop-out", ...(layout ? { layout } : {}), ...(storage ? { restoring: "true" } : {}),
    } } });

  test("follows a new chat and returns its panel on close", async () => {
    const app = await openShell();
    await app.waitFor("id:docked-right-card");
    await app.press("id:shell-rail-window");
    expect(app.windowIds()).toEqual(["main", "context-panel"]);
    expect(app.shows("id:docked-right-card")).toBe(false);
    expect(app.shows("id:chat")).toBe(true);
    expect(app.shows("id:popped-right-card >> id:git-content")).toBe(true);

    await app.host.send("switch-chat");
    expect(app.shows("id:popped-right-card >> id:terminal-content")).toBe(true);
    await app.window("context-panel").pressClose();
    expect(app.windowIds()).toEqual(["main"]);
    expect(app.shows("id:docked-right-card >> id:terminal-content")).toBe(true);
  });

  test("raises and returns the same window, and closes it when the runtime changes", async () => {
    const app = await openShell();
    await app.press("id:shell-rail-window");
    await app.press("id:shell-detached-rail-show");
    expect(app.windowIds()).toEqual(["main", "context-panel"]);
    expect(app.window("context-panel").state()?.focused).toBe(true);
    await app.press("id:shell-detached-rail-return");
    expect(app.windowIds()).toEqual(["main"]);
    await app.press("id:shell-rail-window");
    await app.host.send("switch-runtime");
    expect(app.windowIds()).toEqual(["main"]);
    await app.press("id:shell-rail-window");
    await app.window("main").pressClose();
    expect(app.windowIds()).toEqual([]);
  });

  test("reopens a panel left open on quit and forgets a panel closed by the user", async () => {
    const app = await openShell();
    await app.press("id:shell-rail-window");
    await app.host.send("open-terminal");
    await app.waitFor("id:popped-right-card >> id:terminal-content");
    const frame = app.window("context-panel").state()?.bounds;
    await app.host.send("quit");
    expect(app.quit()).toBe(true);

    const restarted = await openShell("linux", undefined, app.storage());
    await restarted.waitFor("id:popped-right-card >> id:terminal-content");
    expect(restarted.window("context-panel").state()?.bounds).toEqual(frame);
    expect(tabIds(restarted)).toHaveLength(2);
    await restarted.window("context-panel").pressClose();
    expect(restarted.shows("id:docked-right-card >> id:terminal-content")).toBe(true);
    await restarted.host.send("quit");

    const docked = await openShell("linux", undefined, restarted.storage());
    expect(docked.windowIds()).toEqual(["main"]);
    expect(docked.shows("id:docked-right-card >> id:terminal-content")).toBe(true);
  });

  test("attaches a page in the panel to the main composer and focuses its window", async () => {
    const app = await openShell();
    await app.press("id:shell-rail-window");
    expect(app.window("context-panel").state()?.focused).toBe(true);
    await app.press("id:popped-right-card >> id:git-content");
    expect(calls(app)).toContain("focus:Review notes");
    expect(app.window("main").state()?.focused).toBe(true);
    await app.press("id:chat");
    expect(calls(app)).toContain("sent:shared-page:true");
  });

  test("hides the native window action in web and phone layouts", async () => {
    for (const app of [await openShell("web"), await openShell("ios"), await openShell("linux", "phone")]) {
      expect(app.shows("id:shell-rail")).toBe(true);
      expect(app.shows("id:shell-rail-window")).toBe(false);
    }
  });
});
