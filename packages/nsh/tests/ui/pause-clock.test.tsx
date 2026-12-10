import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";
import { open } from "nsh/test";

function lit(app: App, id: string): number {
  return Array.from({ length: 8 }, (_, bar) => app.viewStyle(`id:${id}-bar-${bar}`)?.opacity ?? 0).indexOf(1);
}

describe("PauseClock", () => {
  test("stops the clock for everything inside it, and a nested clock cannot restart it", async () => {
    const app = await open("../../harness/Harness.tsx", { platform: "macos", clock: {}, host: { params: { unit: "pause-clock", animate: true } } });
    const start = { running: lit(app, "running"), paused: lit(app, "paused"), nested: lit(app, "nested") };
    await app.clock?.runFor(250);
    expect(lit(app, "running")).toBe((start.running + 1) % 8);
    expect(lit(app, "paused")).toBe(start.paused);
    expect(lit(app, "nested")).toBe(start.nested);
  });
});
