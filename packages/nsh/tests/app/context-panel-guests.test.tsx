import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { GUEST_PANE_KEY } from "./context-panel-guests-keys";

const MODE = "plugin:print-queue";

const log = (app: App): string[] => JSON.parse(app.storage()[GUEST_PANE_KEY] ?? "[]");
const canvas = "id:live-guest-canvas";
const openSurface = async () => {
  const app = await open("./context-panel-guests-app.tsx", {
    platform: "macos", width: 1280, height: 860, host: { params: { serviceOnly: "true" } },
  });
  await app.waitFor(canvas);
  await app.waitUntil(() => app.texts().includes("Print frame 1"));
  return app;
};

// The app's first catalog read (no server here) ends in an error, which counts as loaded; the pane has settled after it.
const openSettled = async () => {
  const app = await open("./context-panel-guests-app.tsx", { platform: "macos", width: 1280, height: 860 });
  await app.waitUntil(() => log(app).includes("catalog:error") && log(app).at(-1) === "active:true");
  const from = log(app).length;
  return { app, since: () => log(app).slice(from).filter((entry) => !entry.startsWith("catalog:")) };
};

describe("ContextPanelScreen keeps an extension's pane as React's ContextSurfacePanes keeps seenPluginTabs", () => {
  test("a service-only extension keeps its tab and shows the shared surface without mounting the page host", async () => {
    const app = await openSurface();
    const surface = "role:group[Live view of Print Queue]";
    await app.waitFor(surface);
    await app.press("id:show-git");
    await app.waitFor("id:body-git");
    await app.waitUntil(() => !app.shows(surface));
    await app.press("id:show-guest");
    await app.waitFor(surface);
    expect(log(app)).not.toContain("page-host-mounted");
    expect(log(app)).not.toContain("guest-tab-closed");
  });

  test("reopening a service surface reads the latest frame pushed while its tab was hidden", async () => {
    const app = await openSurface();
    await app.press("id:show-git");
    await app.waitUntil(() => log(app).includes("surface-closed"));
    expect(app.shows(canvas)).toBe(false);
    await app.press("id:push-frame");
    await app.press("id:show-guest");
    await app.waitFor(canvas);
    await app.waitUntil(() => app.texts().includes("Print frame 2"));
    expect(app.texts()).not.toContain("Print frame 1");
    expect(log(app).filter((entry) => entry === "surface-opened")).toHaveLength(2);
  });

  for (const target of ["lose-scope", "remove-guest", "switch-runtime"] as const) {
    test(`a service surface unsubscribes and drops stale frames on ${target}`, async () => {
      const app = await openSurface();
      await app.press(`id:${target}`);
      await app.waitUntil(() => log(app).includes("surface-closed"));
      await app.press("id:late-frame");
      expect(app.shows(canvas)).toBe(false);
      expect(app.texts()).not.toContain("Print frame 1");
      expect(app.texts()).not.toContain("Retired frame");
      expect(log(app).filter((entry) => entry === "surface-opened")).toHaveLength(1);
    });
  }

  test("the pane stays mounted, inactive, while another tab shows and is active again on return", async () => {
    const { app, since } = await openSettled();
    await app.press("id:show-git");
    await app.waitUntil(() => since().at(-1) === "active:false");
    await app.press("id:show-guest");
    await app.waitUntil(() => since().at(-1) === "active:true");
    expect(since()).toEqual(["active:false", "active:true"]);
  });

  test("a catalog that is no longer loaded unmounts the pane, and the shown tab mounts a new one once the catalog is back", async () => {
    const { app, since } = await openSettled();
    await app.press("id:lose-catalog");
    await app.waitUntil(() => since().at(-1) === `unmount:${MODE}`);
    await app.press("id:restore-catalog");
    await app.waitUntil(() => since().at(-1) === "active:true");
    expect(since()).toEqual([`unmount:${MODE}`, `mount:${MODE}`, "active:true"]);
  });

  test("another runtime unmounts a pane kept behind another tab and does not mount it again", async () => {
    const { app, since } = await openSettled();
    await app.press("id:show-git");
    await app.waitUntil(() => since().at(-1) === "active:false");
    await app.press("id:switch-runtime");
    await app.waitUntil(() => since().includes(`unmount:${MODE}`));
    await app.wait(300);
    expect(since().filter((entry) => entry.startsWith("mount:"))).toEqual([]);
  });

  test("another runtime replaces the pane of the tab shown at that moment with a new one, active", async () => {
    const { app, since } = await openSettled();
    await app.press("id:switch-runtime");
    await app.waitUntil(() => since().includes(`unmount:${MODE}`) && since().at(-1) === "active:true");
    expect(since()[0]).toBe(`unmount:${MODE}`);
    expect(since().lastIndexOf(`mount:${MODE}`)).toBeGreaterThan(since().lastIndexOf(`unmount:${MODE}`));
  });
});
