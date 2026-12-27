import { computed, signal } from "nsh";
import { expect, test } from "nsh/test";
import type { MessageShell } from "openchamber-native";

import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { createEntryPosition } from "../../src/app/chat/entry-position";
import { holdVisit } from "../../src/app/chat/visit-baseline";
import {
  findUnreadReply,
  opensAtUnreadStart,
  readSessionScrollPosition,
  rememberOutgoingSessionScrollPosition,
  sessionScrollKey,
} from "../../src/chat/open-position";
import { splitTurns, turnRows } from "../../src/chat/rows";
import { unreadReplyStart } from "../../src/ui/unread-reply-start";

const message = (id: string, role: "user" | "assistant", completed: number | null): MessageShell => ({
  id, role, created: 0, completed, modelId: "m", agent: "build", finish: role === "assistant" ? "stop" : null, error: null,
  parts: [{
    id: `${id}:text`, messageId: id, kind: "text", tool: null, status: null, target: null, additions: 0, deletions: 0,
    hasDiff: false, chars: 1, preview: "x", live: false, started: null, ended: null,
  }],
});

const history = [message("u1", "user", null), message("a1", "assistant", 100), message("u2", "user", null), message("a2", "assistant", 200)];
const turns = splitTurns(history);
const rows = turns.flatMap((turn) => turnRows(turn, { open: new Set() }, false));
const owner = (partId: string) => partId.split(":")[0];

test("the first turn answered after the visit is the unread reply, anchored past its prompt", () => {
  expect(findUnreadReply(turns, rows, 150, false, owner)).toEqual({ rowKey: "t:a2:text", messageId: "a2" });
  expect(findUnreadReply(turns, rows, 50, false, owner)).toEqual({ rowKey: "t:a1:text", messageId: "a1" });
  expect(findUnreadReply(turns, rows, 200, false, owner)).toBeNull();
  expect(findUnreadReply(turns, rows, undefined, false, owner)).toBeNull();
});

test("the last turn of a running session is never the unread reply", () => {
  expect(findUnreadReply(turns, rows, 150, true, owner)).toBeNull();
  expect(findUnreadReply(turns, rows, 50, true, owner)).toEqual({ rowKey: "t:a1:text", messageId: "a1" });
});

test("the unread start resolves through the shared helper", () => {
  const unread = findUnreadReply(turns, rows, 150, false, owner);
  const start = unreadReplyStart(unread, (anchor) => rows.findIndex((row) => row.key === anchor.rowKey));
  expect(start?.index).toBe(rows.findIndex((row) => row.key === "t:a2:text"));
  expect(unreadReplyStart(null, () => 0)).toBeNull();
});

test("a reply opens at its start only when it runs past the viewport scrolled to the end", () => {
  expect(opensAtUnreadStart(3, { index: 5, offset: 0 })).toBe(true);
  expect(opensAtUnreadStart(5, { index: 5, offset: 20 })).toBe(true);
  expect(opensAtUnreadStart(5, { index: 5, offset: 0 })).toBe(false);
  expect(opensAtUnreadStart(6, { index: 5, offset: 40 })).toBe(false);
  expect(opensAtUnreadStart(0, { index: 0, offset: -48 })).toBe(false);
  expect(opensAtUnreadStart(3, null)).toBe(false);
});

test("a position is remembered only when leaving away from the bottom, and leaving at the bottom forgets it", () => {
  const anchor = { rowKey: "u:u2", messageId: "u2", offsetTop: -30 };
  rememberOutgoingSessionScrollPosition("s", false, anchor);
  expect(readSessionScrollPosition("s")).toEqual(anchor);
  rememberOutgoingSessionScrollPosition("s", false, null);
  expect(readSessionScrollPosition("s")).toEqual(anchor);
  rememberOutgoingSessionScrollPosition("s", true, anchor);
  expect(readSessionScrollPosition("s")).toBeNull();
});

test("the visit's baseline is the one known when the first rows are drawn; without a record the chat opens at the end", async () => {
  const opened = async (sessionId: string, recorded: "before the rows" | "after the rows" | "never") => {
    const record = () => useGlobalSessionsStore.getState().upsertSessions([{
      id: sessionId, title: sessionId, projectID: "project", directory: "/work", cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 1, updated: 200, idle: 200, viewed: 150 },
    }]);
    const laidOut = signal(false);
    const shownRows = signal(false);
    const scrolled: number[] = [];
    const asked: (number | undefined)[] = [];
    const entry = createEntryPosition({
      data: { sessions: () => [], opened: () => ({ session: sessionId, loaded: true }) },
      transcript: {
        rows: computed(() => (shownRows() ? rows : [])),
        running: computed(() => false),
        unreadReply: (since) => {
          asked.push(since);
          return findUnreadReply(turns, rows, since, false, owner);
        },
        indexOfRowKey: (anchor) => rows.findIndex((row) => row.key === anchor.rowKey),
        indexOfAnchor: () => -1,
        rowOfMessage: () => -1,
        firstMessageId: () => undefined,
        scrollToEnd: () => undefined,
      },
      sessionId: () => sessionId,
      directory: () => "/work",
      view: () => ({
        endPosition: async () => ({ index: rows.length, offset: 0 }),
        scrollToRow: (index) => { scrolled.push(index); },
        holdAnchor: () => undefined,
        anchor: () => null,
        atEnd: () => true,
      }),
      hasLayout: laidOut,
      hasOlder: () => false,
      loaded: () => true,
    });
    entry.enter(sessionId);
    entry.show();
    if (recorded === "before the rows") record();
    shownRows.set(true);
    entry.showAtEnd();
    if (recorded === "after the rows") record();
    laidOut.set(true);
    entry.show();
    await Promise.resolve();
    await Promise.resolve();
    return { asked: [...new Set(asked)], scrolled };
  };
  expect(await opened("known", "before the rows")).toEqual({ asked: [150], scrolled: [rows.findIndex((row) => row.key === "t:a2:text")] });
  holdVisit("page", undefined);
  expect(await opened("page", "before the rows")).toEqual({ asked: [undefined], scrolled: [] });
  expect((await opened("page", "before the rows")).asked).toEqual([150]);
  holdVisit("page", undefined);
  await opened("known", "before the rows");
  expect((await opened("page", "before the rows")).asked).toEqual([150]);
  expect(await opened("late", "after the rows")).toEqual({ asked: [undefined], scrolled: [] });
  expect(await opened("unknown", "never")).toEqual({ asked: [undefined], scrolled: [] });
});

test("a record that arrives after the chat was shown at its end does not move it to the unread reply", async () => {
  const sessionId = "late-record";
  const scrolled: number[] = [];
  const laidOut = signal(false);
  const entry = createEntryPosition({
    data: { sessions: () => [], opened: () => ({ session: sessionId, loaded: true }) },
    transcript: {
      rows: computed(() => rows),
      running: computed(() => false),
      unreadReply: (since) => findUnreadReply(turns, rows, since, false, owner),
      indexOfRowKey: (anchor) => rows.findIndex((row) => row.key === anchor.rowKey),
      indexOfAnchor: () => -1,
      rowOfMessage: () => -1,
      firstMessageId: () => undefined,
      scrollToEnd: () => undefined,
    },
    sessionId: () => sessionId,
    directory: () => "/work",
    view: () => ({
      endPosition: async () => ({ index: rows.length, offset: 0 }),
      scrollToRow: (index) => { scrolled.push(index); },
      holdAnchor: () => undefined,
      anchor: () => null,
      atEnd: () => true,
    }),
    hasLayout: laidOut,
    hasOlder: () => false,
    loaded: () => true,
  });
  entry.enter(sessionId);
  entry.showAtEnd();
  expect(entry.findingPlace()).toBe(false);
  useGlobalSessionsStore.getState().upsertSessions([{
    id: sessionId, title: sessionId, projectID: "project", directory: "/work", cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 200, idle: 200, viewed: 150 },
  }]);
  laidOut.set(true);
  entry.show();
  await Promise.resolve();
  await Promise.resolve();
  expect(scrolled).toEqual([]);
});

const withFramesAtOnce = async (run: () => Promise<void>) => {
  const frame = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (callback) => {
    queueMicrotask(() => callback(0));
    return 0;
  };
  try {
    await run();
  } finally {
    globalThis.requestAnimationFrame = frame;
  }
};

test("a chat whose saved reply is not finished yet waits for the finished one and opens at its start", async () => {
  const sessionId = "finished-while-away";
  const finished = signal(false);
  const scrolled: number[] = [];
  let measures = 0;
  const session = { id: sessionId, title: sessionId, projectID: "project", directory: "/work", cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } };
  useGlobalSessionsStore.getState().upsertSessions([{ ...session, time: { created: 1, updated: 200, idle: 200, viewed: 150 } }]);
  const entry = createEntryPosition({
    data: {
      sessions: () => [{ id: sessionId, title: sessionId, updated: 200, busy: false, projectId: "project", created: 1, idle: 200, viewed: 150 }],
      opened: () => ({ session: sessionId, loaded: true }),
    },
    transcript: {
      rows: computed(() => rows),
      running: computed(() => false),
      unreadReply: (since) => (finished() ? findUnreadReply(turns, rows, since, false, owner) : null),
      lastReplyUnfinished: () => !finished(),
      indexOfRowKey: (anchor) => rows.findIndex((row) => row.key === anchor.rowKey),
      indexOfAnchor: () => -1,
      rowOfMessage: () => -1,
      firstMessageId: () => undefined,
      scrollToEnd: () => undefined,
    },
    sessionId: () => sessionId,
    directory: () => "/work",
    view: () => ({
      endPosition: async () => ({ index: (measures += 1) > 2 ? rows.length : 0, offset: 0 }),
      scrollToRow: (index) => { scrolled.push(index); },
      holdAnchor: () => undefined,
      anchor: () => null,
      atEnd: () => true,
    }),
    hasLayout: () => true,
    hasOlder: () => false,
    loaded: () => true,
  });
  entry.enter(sessionId);
  entry.show();
  await Promise.resolve();
  expect(scrolled).toEqual([]);
  expect(entry.findingPlace()).toBe(true);
  finished.set(true);
  await withFramesAtOnce(async () => {
    entry.show();
    for (let turns = 0; turns < 100 && scrolled.length === 0; turns += 1) await Promise.resolve();
  });
  expect(scrolled).toEqual([rows.findIndex((row) => row.key === "t:a2:text")]);
});

test("a chat whose reply stays unfinished goes to its remembered place in time, and still takes a reply that comes later", async () => {
  const sessionId = "unfinished-for-long";
  const place = { rowKey: "t:a1:text", messageId: "a1", offsetTop: 40 };
  rememberOutgoingSessionScrollPosition(sessionScrollKey(sessionId, "/work"), false, place);
  const finished = signal(false);
  const scrolled: number[] = [];
  const held: unknown[] = [];
  const waits: (() => void)[] = [];
  const session = { id: sessionId, title: sessionId, projectID: "project", directory: "/work", cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } };
  useGlobalSessionsStore.getState().upsertSessions([{ ...session, time: { created: 1, updated: 200, idle: 200, viewed: 150 } }]);
  const entry = createEntryPosition({
    data: {
      sessions: () => [{ id: sessionId, title: sessionId, updated: 200, busy: false, projectId: "project", created: 1, idle: 200, viewed: 150 }],
      opened: () => ({ session: sessionId, loaded: true }),
    },
    transcript: {
      rows: computed(() => rows),
      running: computed(() => false),
      unreadReply: (since) => (finished() ? findUnreadReply(turns, rows, since, false, owner) : null),
      lastReplyUnfinished: () => !finished(),
      indexOfRowKey: (anchor) => rows.findIndex((row) => row.key === anchor.rowKey),
      indexOfAnchor: () => 0,
      rowOfMessage: () => -1,
      firstMessageId: () => undefined,
      scrollToEnd: () => undefined,
    },
    sessionId: () => sessionId,
    directory: () => "/work",
    view: () => ({
      endPosition: async () => ({ index: rows.length, offset: 0 }),
      scrollToRow: (index) => { scrolled.push(index); },
      holdAnchor: (anchor) => { held.push(anchor); },
      anchor: () => null,
      atEnd: () => true,
    }),
    hasLayout: () => true,
    hasOlder: () => false,
    loaded: () => true,
  });
  const timeout = globalThis.setTimeout;
  // SAFETY: the entry only keeps the timer to clear it.
  globalThis.setTimeout = ((run: () => void) => waits.push(run)) as typeof setTimeout;
  try {
    entry.enter(sessionId);
    entry.show();
    expect(held).toEqual([]);
    for (const run of waits.splice(0)) run();
  } finally {
    globalThis.setTimeout = timeout;
  }
  expect(held).toEqual([place]);
  expect(entry.findingPlace()).toBe(false);
  finished.set(true);
  await withFramesAtOnce(async () => {
    entry.show();
    for (let turns = 0; turns < 100 && scrolled.length === 0; turns += 1) await Promise.resolve();
  });
  expect(scrolled).toEqual([rows.findIndex((row) => row.key === "t:a2:text")]);
});
