import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { SCROLL_TARGET_KEY } from "./use-scroll-to-line-target-keys";

const logOf = (app: App): string[] => JSON.parse(app.storage()[SCROLL_TARGET_KEY] ?? "[]");
const start = (renderAfter: number) => open("./use-scroll-to-line-target-app.tsx", {
  platform: "macos", clock: {}, host: { params: { renderAfter } },
});

describe("useScrollToLineTarget", () => {
  test("does nothing without a target", async () => {
    const app = await start(0);
    await app.wait(100);
    expect(logOf(app)).toEqual([]);
  });

  test("tries each frame until the viewer has the line, then reports it once", async () => {
    const app = await start(3);
    await app.press("id:go");
    await app.waitUntil(() => logOf(app).includes("reached"));
    const log = logOf(app);
    expect(log.filter((entry) => entry === "attempt:42:deletions:center")).toHaveLength(4);
    expect(log.filter((entry) => entry === "reached")).toHaveLength(1);
    await app.wait(200);
    expect(logOf(app)).toEqual(log);
  });

  test("gives up after five seconds and still reports, so the caller clears its target", async () => {
    const app = await start(-1);
    app.clock?.pause();
    await app.press("id:go");
    await app.clock?.runFor(4900);
    expect(logOf(app)).toContain("attempt:42:deletions:center");
    expect(logOf(app).includes("reached")).toBe(false);
    await app.clock?.runFor(300);
    expect(logOf(app).filter((entry) => entry === "reached")).toHaveLength(1);
  });
});
