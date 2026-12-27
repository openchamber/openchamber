import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { DOCUMENTS_KEY, RECEIVED, TABS_KEY } from "./surfaces-keys";

const openSurface = (surface: string, params: Record<string, string> = {}) =>
  open("./surfaces-app.tsx", { platform: "macos", width: 720, height: 860, host: { params: { surface, ...params } } });

type TabsRecord = { afterOpen: string[]; openedActive: string | null; pages: string[]; activeAfterRename: string | null };
const tabs = (app: App): TabsRecord => JSON.parse(app.storage()[TABS_KEY] ?? "null");

describe("surfaces", () => {
  test("workflows turned on in the UI store mount the panel body, which shows its empty state without runs", async () => {
    const app = await openSurface("workflows");
    expect(app.count("id:surface")).toBe(1);
    expect(app.count("id:surface-empty")).toBe(1);
  });

  test("workflows turned off in the UI store show the enable state instead of the body", async () => {
    const app = await openSurface("workflows", { workflows: "off" });
    expect(app.count("id:surface")).toBe(1);
    expect(app.count("id:surface-empty")).toBe(0);
  });

  test("subagents mount the panel for the directory", async () => {
    const app = await openSurface("subagents");
    expect(app.count("id:surface")).toBe(1);
  });

  test("a pages tab without a received page shows the received pages list", async () => {
    const app = await openSurface("pages");
    expect(app.count("id:surface")).toBe(1);
    await app.waitFor("text:Couldn't load the shared pages.");
  });

  test("a pages tab with a received page shows that page's panel, not the list", async () => {
    const app = await openSurface("page");
    expect(app.count("id:surface")).toBe(1);
    expect(app.shows("text:Couldn't load the shared pages.")).toBe(false);
  });

  test("a received page loads its document once into the page's web view", async () => {
    const app = await openSurface("page");
    await app.waitFor("label:Shared plan");
    expect(app.texts()).not.toContain("Couldn't load the page.");
    expect(app.texts()).toContain("Waiting for your answer");
    expect(app.storage()[DOCUMENTS_KEY]).toBe("1");
  });

  test("opening a received page opens a pages tab in the UI store, and a title renames it without revealing it", async () => {
    const app = await openSurface("tabs");
    const record = tabs(app);
    expect(record.afterOpen).toEqual([`pages:${RECEIVED}:Shared plan`]);
    expect(record.openedActive).toBe("pages");
    expect(record.pages).toEqual([`${RECEIVED}:Renamed plan`]);
    expect(record.activeAfterRename).toBe("git");
  });
});
