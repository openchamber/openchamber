import { describe, expect, open, test } from "nsh/test";

import { probeCount } from "../helpers/open-unit";

const openApp = (pages = "at once") => open("./search-history-app.tsx", { platform: "macos", width: 900, height: 700, host: { params: { pages } } });

describe("a search match in history that is not loaded", () => {
  test("loads as many older pages as it takes and brings the message into view", async () => {
    const app = await openApp();
    await app.press("id:find-old");
    await app.waitFor("text:shown", { timeout: 5000 });
    expect(probeCount(app, "older")).toBe(5);
    await app.waitUntil(() => {
      const row = app.layout("id:transcript-row-u:u5-0");
      const list = app.layout("id:transcript");
      return Boolean(row && list && row.y >= list.y && row.y < list.y + list.height);
    });
  });

  test("a chat still showing its saved copy asks the server for its history first", async () => {
    const app = await openApp("saved copy");
    await app.wait(200);
    expect(probeCount(app, "fresh")).toBe(0);
    await app.press("id:find-old");
    await app.waitFor("text:shown", { timeout: 5000 });
    expect(probeCount(app, "fresh")).toBe(1);
    expect(probeCount(app, "older")).toBe(5);
  });

  test("stops loading when the reader takes the view", async () => {
    const app = await openApp("by hand");
    await app.press("id:find-old");
    await app.press("id:page");
    await app.waitUntil(() => probeCount(app, "older") === 1);
    await app.press("id:reader");
    await app.waitFor("text:interrupted");
    await app.press("id:page");
    await app.wait(300);
    expect(probeCount(app, "older")).toBeLessThanOrEqual(2);
    expect(app.texts()).toContain("interrupted");
  });

  test("a message that is in no page is reported once history ends", async () => {
    const app = await openApp();
    await app.press("id:find-gone");
    await app.waitFor("text:not found", { timeout: 5000 });
    expect(probeCount(app, "older")).toBe(6);
  });
});
