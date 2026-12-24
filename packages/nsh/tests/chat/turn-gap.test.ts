import { expect, test } from "nsh/test";
import type { MessageShell, PartShell } from "openchamber-native";

import { splitTurns, turnRows } from "../../src/chat/rows";
import { lineFollows } from "../../src/chat/turns";

const part = (messageId: string, kind: "text" | "tool", index = 0): PartShell => ({
  id: `${messageId}:${kind}${index}`, messageId, kind, additions: 0, deletions: 0, hasDiff: false, size: 0, live: false,
  ...(kind === "tool" && { tool: "shell", status: "completed" }),
});
const prompt = (id: string): MessageShell => ({ id, role: "user", created: 0, parts: [part(id, "text")] });
const reply = (id: string, finish: string, parts: PartShell[]): MessageShell => ({ id, role: "assistant", created: 1_000, completed: 2_000, finish, parts });
const compaction = (id: string): MessageShell => ({
  id, role: "notice", created: 3_000, parts: [],
  notice: JSON.stringify({ role: "compaction", status: "completed", reason: "manual", summary: "Short.", time: { created: 3_000 } }),
});
const calls = (id: string, count: number) => reply(id, "tool-calls", Array.from({ length: count }, (_, index) => part(id, "tool", index)));

/** The rows of each turn that carry the space before the next one. */
const gaps = (messages: MessageShell[]) => {
  const turns = splitTurns(messages);
  return turns.map((turn, at) => turnRows(turn, { open: new Set() }, false, undefined, false, undefined, false, { lineFollows: lineFollows(turns[at + 1], false) })
    .map((row, index, rows) => (row.gapBelow ? `${row.kind}${index === rows.length - 1 ? "" : " (not last)"}` : null)).filter(Boolean));
};

test("a turn that ends without an answer keeps React's space under its last row, also at the end of the chat", () => {
  expect(gaps([prompt("u1"), calls("a1", 1), prompt("u2"), calls("a2", 2), prompt("u3")])).toEqual([["tool"], ["group"], ["user"]]);
});

test("the footer already draws the space, so an answered turn adds none", () => {
  expect(gaps([prompt("u1"), reply("a1", "stop", [part("a1", "text")])])).toEqual([[]]);
});

test("a closed group stands right above a compaction line, a single call keeps the space", () => {
  expect(gaps([prompt("u1"), calls("a1", 2), compaction("c1"), prompt("u2")])).toEqual([[], ["notice"], ["user"]]);
  expect(gaps([prompt("u1"), calls("a1", 1), compaction("c1")])).toEqual([["tool"], ["notice"]]);
});
