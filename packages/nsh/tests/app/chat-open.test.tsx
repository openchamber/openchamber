import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { UNREAD_REPLY_TOP_GAP } from "../../src/chat/open-position";
import { TURNS, type OpenCase } from "./chat-open-keys";

const TAIL_RESERVE = 208;

const openChat = (scenario: OpenCase, column: "kept" | "rebuild" = "kept") =>
  open("./chat-open-app.tsx", { platform: "macos", width: 1280, height: 800, host: { params: { case: scenario, column } } });

const rowId = (key: string) => `id:transcript-row-${key}`;

const topOf = (app: App, key: string): number => {
  const row = app.layout(rowId(key));
  const list = app.layout("id:transcript");
  if (!row || !list) throw new Error(`no layout for ${key}`);
  return row.y - list.y;
};

// The unread reply's first row: one lone call, which stands without a group as in React.
const UNREAD_REPLY = "x:main-a4:tool:0";

const lastFooter = (session: string) => `f:${session}-a${TURNS}`;

const settled = async (app: App, session: string) => {
  await app.waitFor(rowId(`u:${session}-u${TURNS}`), { timeout: 5000 });
  await app.wait(300);
};

const promptInView = (app: App, session: string): string => {
  const list = app.layout("id:transcript");
  const probe = Array.from({ length: TURNS }, (_, at) => `u:${session}-u${at + 1}`).find((key) => {
    const row = app.layout(rowId(key));
    return row !== null && list !== null && row.y > list.y + 100 && row.y < list.y + list.height - TAIL_RESERVE;
  });
  if (!probe) throw new Error("no prompt in view after scrolling");
  return probe;
};

const atBottom = (app: App, session: string): boolean => {
  const row = app.layout(rowId(lastFooter(session)));
  const list = app.layout("id:transcript");
  if (!row || !list) return false;
  return Math.abs(row.y + row.height - (list.y + list.height - TAIL_RESERVE)) <= 2;
};

describe("where the chat opens", () => {
  test("a read session opens at the bottom", async () => {
    const app = await openChat("read");
    await settled(app, "main");
    expect(atBottom(app, "main")).toBe(true);
  });

  test("an unread reply taller than the viewport opens at its start, below the top fade", async () => {
    const app = await openChat("unread-tall");
    await settled(app, "main");
    expect(Math.abs(topOf(app, UNREAD_REPLY) - UNREAD_REPLY_TOP_GAP)).toBeLessThanOrEqual(2);
    expect(atBottom(app, "main")).toBe(false);
  });

  test("an unread reply that fits the viewport opens at the bottom", async () => {
    const app = await openChat("unread-short");
    await settled(app, "main");
    expect(atBottom(app, "main")).toBe(true);
  });

  test("a tall unread last turn opens at its start while the session is idle", async () => {
    const app = await openChat("last-idle");
    await app.waitFor(rowId(`t:main-s${TURNS}-0:text:0`), { timeout: 5000 });
    await app.wait(300);
    expect(Math.abs(topOf(app, `t:main-s${TURNS}-0:text:0`) - UNREAD_REPLY_TOP_GAP)).toBeLessThanOrEqual(2);
  });

  test("the unread last turn of a session still running opens at the bottom", async () => {
    const app = await openChat("last-running");
    await app.waitFor(rowId(`t:main-a${TURNS}:text:1`), { timeout: 5000 });
    await app.wait(300);
    expect(atBottom(app, "main")).toBe(true);
  });

  test("after reading an unread session, coming back opens at the remembered position, not the unread reply", async () => {
    const app = await openChat("unread-tall");
    await settled(app, "main");
    expect(Math.abs(topOf(app, UNREAD_REPLY) - UNREAD_REPLY_TOP_GAP)).toBeLessThanOrEqual(2);
    await app.scroll("id:transcript", 400);
    await app.wait(300);
    const probe = promptInView(app, "main");
    const before = topOf(app, probe);

    await app.press("id:open-other");
    await settled(app, "other");
    await app.press("id:open-main");
    await settled(app, "main");
    expect(Math.abs(topOf(app, probe) - before)).toBeLessThanOrEqual(2);
    const reply = app.layout(rowId(UNREAD_REPLY));
    expect(reply === null || Math.abs(topOf(app, UNREAD_REPLY) - UNREAD_REPLY_TOP_GAP) > 2).toBe(true);
  });

  test("leaving scrolled up and coming back restores the position; leaving at the bottom returns to the bottom", async () => {
    const app = await openChat("read");
    await settled(app, "main");
    await app.scroll("id:transcript", -700);
    await app.wait(300);
    expect(atBottom(app, "main")).toBe(false);
    const probe = promptInView(app, "main");
    const before = topOf(app, probe);

    await app.press("id:open-other");
    await settled(app, "other");
    await app.press("id:open-main");
    await settled(app, "main");
    expect(Math.abs(topOf(app, probe) - before)).toBeLessThanOrEqual(2);

    await app.scroll("id:transcript", 5000);
    await app.wait(300);
    expect(atBottom(app, "main")).toBe(true);
    await app.press("id:open-other");
    await settled(app, "other");
    await app.press("id:open-main");
    await settled(app, "main");
    expect(atBottom(app, "main")).toBe(true);
  });

  test("a column made anew for each session, with rows that arrive after it mounts, returns to the remembered row", async () => {
    const app = await openChat("read", "rebuild");
    await settled(app, "main");
    expect(atBottom(app, "main")).toBe(true);
    await app.scroll("id:transcript", -700);
    await app.wait(300);
    const probe = promptInView(app, "main");
    const before = topOf(app, probe);

    await app.press("id:open-other");
    await settled(app, "other");
    await app.press("id:open-main");
    await settled(app, "main");
    expect(Math.abs(topOf(app, probe) - before)).toBeLessThanOrEqual(2);
    expect(atBottom(app, "main")).toBe(false);
  });

  test("the same session id in another directory has no remembered position and opens at the bottom", async () => {
    const app = await openChat("read", "rebuild");
    await settled(app, "main");
    await app.scroll("id:transcript", -700);
    await app.wait(300);
    expect(atBottom(app, "main")).toBe(false);

    await app.press("id:open-other");
    await settled(app, "other");
    await app.press("id:open-main-elsewhere");
    await settled(app, "main");
    expect(atBottom(app, "main")).toBe(true);
  });

  test("a subagent's row that appears after the chat opened at its end is scrolled fully into view", async () => {
    const app = await openChat("read");
    await settled(app, "main");
    expect(atBottom(app, "main")).toBe(true);
    await app.press("id:start-subagent");
    const subagent = rowId("n:subagent-run:child");
    await app.waitFor(subagent, { timeout: 5000 });
    await app.wait(1500);
    const row = app.layout(subagent);
    const list = app.layout("id:transcript");
    if (!row || !list) throw new Error("no layout for the subagent's row");
    expect(Math.abs(row.y + row.height - (list.y + list.height - TAIL_RESERVE))).toBeLessThanOrEqual(2);
  });
});

describe("a chat whose space is stopped", () => {
  const openStopped = (space: "unread" | "failed" | "other-first") =>
    open("./chat-open-app.tsx", { platform: "macos", width: 1280, height: 800, host: { params: { case: "read", column: "kept", space } } });

  const opens = (app: App) => app.texts().find((text) => text.startsWith("opened "));

  test("offers Start and reads the chat only once the space runs", async () => {
    const app = await openStopped("unread");
    await app.waitFor("id:chat-placeholder-space-start");
    expect(opens(app)).toBe("opened 0");
    await app.press("id:space-runs");
    await settled(app, "main");
    expect(opens(app)).toBe("opened 1");
    expect(app.count("id:chat-placeholder-space")).toBe(0);
  });

  test("a read that failed while it was stopped is repeated once it runs", async () => {
    const app = await openStopped("failed");
    await app.waitFor("id:chat-placeholder-space-start");
    expect(app.count("id:chat-placeholder-error")).toBe(0);
    await app.press("id:space-runs");
    await settled(app, "main");
    expect(opens(app)).toBe("opened 1");
  });

  test("does not leave the previous chat's messages on screen", async () => {
    const app = await openStopped("other-first");
    await settled(app, "other");
    await app.press("id:open-main-space");
    await app.waitFor("id:chat-placeholder-space-start");
    expect(opens(app)).toBe("opened 1");
    await app.press("id:open-other");
    await app.wait(300);
    expect(app.count("id:chat-placeholder-space")).toBe(0);
    expect(opens(app)).toBe("opened 1");
  });

  test("does not show the previous chat's running turn", async () => {
    const app = await open("./chat-open-app.tsx", { platform: "macos", width: 1280, height: 800, host: { params: { case: "last-running", column: "kept", space: "running-first" } } });
    await settled(app, "main");
    expect(app.texts()).toContain("composer working");
    await app.press("id:open-other-space");
    await app.waitFor("id:chat-placeholder-space-start");
    expect(app.texts()).toContain("composer idle");
    await app.press("id:space-runs");
    await settled(app, "other");
    expect(app.texts()).toContain("composer idle");
  });
});
