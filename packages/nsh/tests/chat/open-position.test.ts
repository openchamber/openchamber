import { expect, test } from "nsh/test";
import type { MessageShell } from "openchamber-native";

import {
  findUnreadReply,
  opensAtUnreadStart,
  readSessionScrollPosition,
  rememberOutgoingSessionScrollPosition,
  visitBaseline,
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

test("the visit baseline is the global record's, and the native row's viewed time (or 0) only without a record", () => {
  expect(visitBaseline({ baseline: 300 }, { viewed: 120 })).toBe(300);
  expect(visitBaseline({ baseline: undefined }, { viewed: 120 })).toBeUndefined();
  expect(visitBaseline(null, { viewed: 120 })).toBe(120);
  expect(visitBaseline(null, { viewed: null })).toBe(0);
  expect(visitBaseline(null, { parentId: "p", viewed: 120 })).toBeUndefined();
  expect(visitBaseline(null, { archived: 5, viewed: 120 })).toBeUndefined();
  expect(visitBaseline(null, undefined)).toBeUndefined();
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
