import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { CALLS_KEY, DIRECTORY, PROJECT_LABEL, TITLE_A, TITLE_B } from "./shell-keys";

const openShell = (params: Record<string, string> = {}) =>
  open("./shell-app.tsx", { platform: "macos", width: 1280, height: 860, host: { params } });

const calls = (app: App): string[] => JSON.parse(app.storage()[CALLS_KEY] ?? "[]");

describe("AppShell", () => {
  test("the slots render inside the shell frame", async () => {
    const app = await openShell();
    expect(app.count("id:slot-sidebar")).toBe(1);
    expect(app.count("id:slot-center")).toBe(1);
    expect(app.count("id:slot-panel")).toBe(1);
    expect(app.count("id:shell-header")).toBe(1);
  });

  test("the header shows the selected session from the global session store and follows the selection", async () => {
    const app = await openShell();
    expect(app.texts()).toContain(TITLE_A);
    expect(app.texts()).toContain(PROJECT_LABEL);
    await app.press("id:select-b");
    expect(app.texts()).toContain(TITLE_B);
    expect(app.texts()).not.toContain(TITLE_A);
  });

  test("an open chat can decline a shared project action without a draft composer", async () => {
    const app = await openShell();
    expect(app.texts()).toContain(TITLE_A);
    await app.press("id:request-shared-trust");
    await app.waitFor("label:Run the commands stored in this repository?");
    await app.press("label:Not this time");
    await app.waitFor("label:Run the commands stored in this repository?", { state: "gone" });
    expect(calls(app)).toContain("trusted:false");
  });

  test("without a session the header names the active project and the rail serves the current directory", async () => {
    const app = await openShell({ empty: "true" });
    expect(app.texts()).toContain(PROJECT_LABEL);
    expect(app.count("id:shell-rail")).toBe(1);
  });

  test("closing the sidebar in the UI store shows the header's session switcher", async () => {
    const app = await openShell();
    expect(app.count("id:shell-header-switcher")).toBe(0);
    await app.press("id:close-sidebar");
    expect(app.count("id:shell-header-switcher")).toBe(1);
  });

  test("a closed sidebar shows while the mouse rests at the window's edge, until it leaves", async () => {
    const app = await openShell();
    await app.press("id:close-sidebar");
    await app.waitUntil(() => !app.shows("id:slot-sidebar"));
    await app.hover("id:window-edge");
    await app.waitUntil(() => app.shows("id:slot-sidebar"));
    await app.hover("id:slot-sidebar");
    await app.wait(600);
    expect(app.shows("id:slot-sidebar")).toBe(true);
    await app.hover("id:slot-center");
    await app.waitUntil(() => !app.shows("id:slot-sidebar"));
  });

  test("a press beside the shown sidebar hides it at once, and the setting keeps it hidden", async () => {
    const app = await openShell();
    await app.press("id:close-sidebar");
    await app.waitUntil(() => !app.shows("id:slot-sidebar"));
    await app.hover("id:window-edge");
    await app.waitUntil(() => app.shows("id:slot-sidebar"));
    await app.press("id:shell-header-work-status");
    await app.waitUntil(() => !app.shows("id:slot-sidebar"));
    await app.press("id:edge-peek-off");
    await app.hover("id:window-edge");
    await app.wait(400);
    expect(app.shows("id:slot-sidebar")).toBe(false);
  });

  test("the work status toggle calls the UI store's setter", async () => {
    const app = await openShell();
    await app.press("id:shell-header-work-status");
    expect(calls(app)).toContain("work-enabled:true");
    expect(app.accessibility("id:shell-header-work-status")?.pressed).toBe("true");
  });

  test("the rail opens a surface in the session's directory through the UI store", async () => {
    const app = await openShell();
    expect(app.count("id:shell-rail")).toBe(1);
    await app.press("id:shell-rail-surface-git");
    expect(calls(app)).toContain(`open:${DIRECTORY}:git`);
  });

  test("the rail counts the shared pages waiting for an answer and drops the count when none wait", async () => {
    const app = await openShell();
    const pages = "id:shell-rail-surface-pages";
    await app.press("id:page-waits");
    await app.waitUntil(() => app.accessibility(pages)?.name === "Shared pages · Waiting for your answer: 1");
    expect(app.shows(`${pages}-pages`)).toBe(true);
    await app.press("id:page-answered");
    await app.waitUntil(() => app.accessibility(pages)?.name === "Shared pages");
    expect(app.shows(`${pages}-pages`)).toBe(false);
  });

  test("the rail's place is held until it loads, so the chat keeps its width", async () => {
    const app = await openShell({ waiting: "true" });
    expect(app.count("id:shell-rail")).toBe(0);
    const before = app.layout("id:shell-row")?.width;
    await app.press("id:chrome-ready");
    await app.waitFor("id:shell-rail");
    expect(app.layout("id:shell-row")?.width).toBe(before);
  });

  test("a rail icon stays in hand while the rail's own data changes", async () => {
    const app = await openShell({ zones: "true" });
    await app.dragAndHold("id:shell-rail-surface-git", { x: -900 });
    await app.waitFor("id:shell-zone-drop");
    await app.press("id:hide-surface");
    expect(app.count("id:shell-zone-drop")).toBe(1);
    await app.drop();
    await app.waitFor("id:shell-zone-drop", { state: "gone" });
    expect(calls(app)).toContain(`open:${DIRECTORY}:git`);
  });

  test("clearing the selection keeps the rail while a directory is current", async () => {
    const app = await openShell();
    await app.press("id:clear-session");
    expect(app.count("id:shell-rail")).toBe(1);
    await app.press("id:clear-directory");
    expect(app.count("id:shell-rail")).toBe(0);
  });
});
