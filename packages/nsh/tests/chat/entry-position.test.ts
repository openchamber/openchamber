import { expect, test } from "nsh/test";
import type { MessageShell } from "openchamber-native";

import { createEntryPosition } from "../../src/app/chat/entry-position";
import { readSessionScrollPosition, rememberOutgoingSessionScrollPosition, sessionScrollKey } from "../../src/chat/open-position";
import { splitTurns, turnRows } from "../../src/chat/rows";

const message = (id: string, role: "user" | "assistant"): MessageShell => ({
  id, role, created: 0, completed: role === "assistant" ? 100 : null, modelId: "m", agent: "build",
  finish: role === "assistant" ? "stop" : null, error: null,
  parts: [{
    id: `${id}:text`, messageId: id, kind: "text", tool: null, status: null, target: null, additions: 0, deletions: 0,
    hasDiff: false, chars: 1, preview: "x", live: false, started: null, ended: null,
  }],
});
const turns = splitTurns([message("u1", "user"), message("a1", "assistant")]);
const answer = turns.flatMap((turn) => turnRows(turn, { open: new Set() }, false));

test("the conversation used here has rows", () => {
  expect(answer.length > 0).toBe(true);
});

const staysHidden = (sessionId: string, { rows = answer, unread = false } = {}) => {
  const entry = createEntryPosition({
    data: { sessions: () => [], opened: () => ({ session: sessionId, loaded: true }) },
    transcript: {
      rows: () => rows,
      running: () => false,
      unreadReply: () => (unread ? { rowKey: "t:a1:text", messageId: "a1" } : null),
      indexOfRowKey: () => 0,
      indexOfAnchor: () => 0,
      rowOfMessage: () => -1,
      firstMessageId: () => undefined,
      scrollToEnd: () => undefined,
    },
    sessionId: () => sessionId,
    directory: () => "/one",
    view: () => null,
    hasLayout: () => false,
    hasOlder: () => false,
    loaded: () => true,
  });
  entry.enter(sessionId);
  expect(entry.findingPlace()).toBe(true);
  entry.showAtEnd();
  return entry.findingPlace();
};

test("a chat that opens at its end shows at once, before the list was laid out", () => {
  expect(staysHidden("ses_plain")).toBe(false);
});

test("a chat stays hidden until its place is found when it was left scrolled, has an unread reply or has no rows yet", () => {
  rememberOutgoingSessionScrollPosition(sessionScrollKey("ses_scrolled", "/one"), false, { rowKey: "t:a1:text", messageId: "a1", offsetTop: 40 });
  expect(staysHidden("ses_scrolled")).toBe(true);
  expect(staysHidden("ses_unread", { unread: true })).toBe(true);
  expect(staysHidden("ses_empty", { rows: [] })).toBe(true);
});

test("a chat left again before its place settled keeps the place it had", async () => {
  const key = sessionScrollKey("ses_brief", "/one");
  const place = { rowKey: "t:a1:text", messageId: "a1", offsetTop: 40 };
  rememberOutgoingSessionScrollPosition(key, false, place);
  const held: unknown[] = [];
  const entry = createEntryPosition({
    data: { sessions: () => [], opened: () => ({ session: "ses_brief", loaded: true }) },
    transcript: {
      rows: () => answer,
      running: () => false,
      unreadReply: () => null,
      indexOfRowKey: () => 0,
      indexOfAnchor: () => 0,
      rowOfMessage: () => -1,
      firstMessageId: () => undefined,
      scrollToEnd: () => undefined,
    },
    sessionId: () => "ses_brief",
    directory: () => "/one",
    view: () => ({
      atEnd: () => true,
      anchor: () => null,
      holdAnchor: (anchor) => { held.push(anchor); },
      scrollToRow: () => undefined,
      endPosition: async () => ({ index: 0, offset: 0 }),
    }),
    hasLayout: () => true,
    hasOlder: () => false,
    loaded: () => true,
  });
  entry.enter("ses_brief");
  entry.show();
  expect(held).toEqual([place]);
  expect(entry.findingPlace()).toBe(true);
  entry.rememberPosition();
  expect(readSessionScrollPosition(key)).toEqual(place);
});

test("only a chat left at a place its saved rows lack needs the server's history to show", () => {
  const needs = (sessionId: string, savedAt: number) => {
    rememberOutgoingSessionScrollPosition(sessionScrollKey(sessionId, "/one"), false, { rowKey: "t:a1:text", messageId: "a1", offsetTop: 40 });
    const entry = createEntryPosition({
      data: { sessions: () => [], opened: () => ({ session: sessionId, loaded: true, cacheOnly: true }) },
      transcript: {
        rows: () => answer,
        running: () => false,
        unreadReply: () => null,
        indexOfRowKey: () => 0,
        indexOfAnchor: () => savedAt,
        rowOfMessage: () => -1,
        firstMessageId: () => undefined,
        scrollToEnd: () => undefined,
      },
      sessionId: () => sessionId,
      directory: () => "/one",
      view: () => ({
        atEnd: () => true,
        anchor: () => null,
        holdAnchor: () => undefined,
        scrollToRow: () => undefined,
        endPosition: async () => ({ index: 0, offset: 0 }),
      }),
      hasLayout: () => true,
      hasOlder: () => false,
      loaded: () => true,
    });
    entry.enter(sessionId);
    entry.show();
    return entry.needsHistory();
  };
  expect(needs("ses_saved_place", 0)).toBe(false);
  expect(needs("ses_older_place", -1)).toBe(true);
});

test("a reply being written counts as new only when the chat was read from its saved copy", () => {
  const opens = (sessionId: string, inMemory: boolean, saved: boolean, readAhead = false) => {
    let loaded = inMemory;
    const asked: unknown[] = [];
    const entry = createEntryPosition({
      data: {
        sessions: () => [], opened: () => ({ session: sessionId, loaded }),
        wasReadAhead: () => readAhead,
        persisted: { seed: async () => saved, shown: () => undefined, save: async () => undefined, forget: () => undefined },
      },
      transcript: {
        rows: () => answer,
        running: () => true,
        unreadReply: () => null,
        indexOfRowKey: () => 0,
        indexOfAnchor: () => 0,
        rowOfMessage: () => -1,
        firstMessageId: () => undefined,
        scrollToEnd: () => undefined,
      },
      sessionId: () => sessionId,
      directory: () => "/one",
      view: () => ({
        atEnd: () => true,
        anchor: () => null,
        holdAnchor: () => undefined,
        scrollToRow: () => undefined,
        endPosition: async (replyIsNew) => { asked.push(replyIsNew); return { index: 0, offset: 0 }; },
      }),
      hasLayout: () => true,
      hasOlder: () => false,
      loaded: () => loaded,
    });
    entry.enter(sessionId);
    loaded = true;
    entry.show();
    entry.savedCopy(sessionId, saved);
    return asked;
  };
  expect(opens("ses_read_saved", false, true)).toEqual([true]);
  expect(opens("ses_read_unsaved", false, false)).toEqual([false]);
  expect(opens("ses_in_memory", true, true)).toEqual([false]);
  expect(opens("ses_read_ahead", false, true, true)).toEqual([false]);
});
