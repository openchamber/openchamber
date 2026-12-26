import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const FAR = "text:/^line 2400 /";

const openDiff = (params: { collapsed?: boolean; textPadding?: number } = {}) =>
  open("./inline-diff-app.tsx", { platform: "macos", width: 800, height: 600, host: { params } });

const rows = (app: App) => app.texts().filter((line) => line.startsWith("line "));

const isCentered = (app: App) => {
  const line = app.layout(FAR);
  const page = app.layout("id:page");
  if (!line || !page) return false;
  return Math.abs(line.y + line.height / 2 - (page.y + page.height / 2)) <= 1;
};

const says = (app: App, start: string) => app.texts().some((line) => line.startsWith(start));

const atPageTop = (app: App, selector: string) => {
  const row = app.layout(selector);
  const page = app.layout("id:page");
  return !!row && !!page && Math.abs(row.y - page.y) <= 1;
};

describe("an inline DiffView in the page's scroll", () => {
  test("makes only the rows in view, at its full height, and lets go of those scrolled past", async () => {
    const app = await openDiff();
    const first = rows(app);
    expect(app.layout("id:diff")?.height).toBe(3002 * 20);
    expect(first).toContain("line 2");
    expect(first).not.toContain("line 1500");
    expect(first.length).toBeGreaterThan(20);
    expect(first.length).toBeLessThan(300);

    await app.scroll("id:page", 3000);
    const next = rows(app);
    expect(next).toContain("line 140");
    expect(next).not.toContain("line 2");
    expect(next.length).toBeGreaterThan(20);
    expect(next.length).toBeLessThan(300);
    expect(app.layout("id:diff")?.height).toBe(3002 * 20);
  }, 60_000);

  test("keeps its rows across small scroll steps", async () => {
    const app = await openDiff();
    await app.scroll("id:page", 1000);
    let made = rows(app);
    let changes = 0;
    for (let step = 0; step < 10; step += 1) {
      const before = app.workCounts().mountItems;
      await app.scroll("id:page", 20);
      const now = rows(app);
      if (now.join("\n") === made.join("\n")) expect(app.workCounts().mountItems - before).toBeLessThan(made.length);
      else changes += 1;
      made = now;
    }
    expect(changes).toBeLessThanOrEqual(1);
  }, 60_000);

  test("tells how far its text scrolls sideways, and scrolls there", async () => {
    const app = await openDiff();
    const range = () => /^side (\d+) of (\d+)$/.exec(app.texts().find((line) => line.startsWith("side ")) ?? "")?.slice(1).map(Number);
    const end = range()?.[1] ?? 0;
    expect(range()).toEqual([0, end]);
    expect(end).toBeGreaterThan(500);
    await app.press("id:sideways");
    await app.waitUntil(() => range()?.[0] === 120);
    await app.press("id:sideways-end");
    await app.waitUntil(() => range()?.[0] === end);
  }, 60_000);

  test("does not scroll sideways for a long line that is collapsed", async () => {
    const app = await openDiff({ collapsed: true, textPadding: 8 });
    expect(app.texts()).toContain("side 0 of 0");
    await app.press("id:find");
    await app.waitUntil(() => app.texts().some((line) => /^side \d+ of \d{3,}$/.test(line)));
  }, 60_000);

  test("brings a far match into view, sideways too", async () => {
    const app = await openDiff();
    expect(app.shows(FAR)).toBe(false);
    await app.press("id:find");
    await app.waitUntil(() => isCentered(app));
    expect(app.texts()).toContain("top 48000");
    const line = app.layout(FAR);
    const page = app.layout("id:page");
    if (!line || !page) throw new Error("the match is not laid out");
    expect(line.x).toBeLessThan(0);
    expect(line.x + line.width).toBeGreaterThan(page.x + page.width / 2);
    expect(line.x + line.width).toBeLessThanOrEqual(page.x + page.width + 1);
    expect(rows(app).length).toBeLessThan(300);
  });

  test("opens the collapsed lines over a far match", async () => {
    const app = await openDiff({ collapsed: true });
    expect(app.shows(FAR)).toBe(false);
    await app.press("id:find");
    await app.waitUntil(() => says(app, "opening"));
    await app.press("id:find");
    await app.waitUntil(() => says(app, "top ") && isCentered(app));
    expect(rows(app).length).toBeLessThan(300);
  });

  test("marks the match", async () => {
    const app = await openDiff();
    await app.press("id:find");
    await app.waitFor(FAR);
    expect(app.spanStyle("id:page >> text:/needle/").backgroundColor).toBe("#ff000080");
  });

  test("navigates changes and ruler presses in the surrounding scroll", async () => {
    const app = await openDiff();
    await app.waitUntil(() => app.layout("id:diff")?.height === 3002 * 20);
    await app.press("id:first");
    await app.waitUntil(() => atPageTop(app, "text:/^old first$/"));
    await app.press("id:next");
    await app.waitUntil(() => atPageTop(app, "text:/^old last$/"));
    await app.press("id:previous");
    await app.waitUntil(() => atPageTop(app, "text:/^old first$/"));
    await app.scroll("id:page", 3000);
    await app.press("id:current");
    await app.waitFor("text:current none");
    await app.press("id:ruler");
    await app.waitUntil(() => atPageTop(app, "text:/^old last$/"));
  });
});
