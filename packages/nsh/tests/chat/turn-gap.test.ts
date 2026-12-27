import { expect, test } from "nsh/test";
import type { MessageShell, PartShell } from "openchamber-native";

import { splitTurns, turnRows } from "../../src/chat/rows";
import { lastTurn, lineFollows } from "../../src/chat/turns";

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

const notice = (id: string, created: number): MessageShell => ({
  id, role: "notice", created, parts: [],
  notice: JSON.stringify({ role: "synthetic", text: `${id} text`, description: id, time: { created } }),
});
const drawn = (messages: MessageShell[]) => splitTurns(messages).map((turn) => turnRows(turn, { open: new Set() }, false).map((row) => row.key));

test("a notice after a finished reply is a row of its own under the footer, before the next prompt", () => {
  const answered = [prompt("u1"), reply("a1", "stop", [part("a1", "text")])];
  expect(drawn([...answered, notice("n1", 5_000), notice("n2", 6_000)])).toEqual([["u:u1", "t:a1:text0", "f:a1"], ["n:n1"], ["n:n2"]]);
  expect(drawn([...answered, notice("n1", 5_000), prompt("u2")])).toEqual([["u:u1", "t:a1:text0", "f:a1"], ["n:n1"], ["u:u2"]]);
});

test("every late notice keeps React's space under it", () => {
  expect(gaps([prompt("u1"), reply("a1", "stop", [part("a1", "text")]), notice("n1", 5_000), notice("n2", 6_000)])).toEqual([[], ["notice"], ["notice"]]);
});

test("a notice still waits under a prompt that has no reply yet", () => {
  expect(drawn([prompt("u1"), notice("n1", 5_000)])).toEqual([["u:u1", "n:n1"]]);
});

test("a late notice does not become the turn the session works in", () => {
  const turns = splitTurns([prompt("u1"), reply("a1", "stop", [part("a1", "text")]), notice("n1", 5_000)]);
  expect(lastTurn(turns)?.id).toBe("u1");
});

test("the reply a later notice wakes leaves the earlier notice above it", () => {
  const turns = splitTurns([prompt("u1"), reply("a1", "stop", [part("a1", "text")]), notice("n1", 5_000), notice("n2", 6_000), reply("a2", "stop", [part("a2", "text")])]);
  expect(turns.map((turn) => turn.id)).toEqual(["u1", "n1", "n2"]);
});

test("a report the server still holds is not the turn the session works in", () => {
  const report = (source: string): MessageShell => ({
    id: "r1", role: "notice", created: 1_500, waiting: "steer", parts: [],
    notice: JSON.stringify({ text: "Done", description: "Look", metadata: { source, childID: "ses_2", runId: "run", name: "Fixture", state: "completed" } }),
  });
  for (const source of ["subagent", "openchamber-workflow"]) {
    const turns = splitTurns([prompt("u1"), calls("a1", 1), report(source)]);
    expect(turns.map((turn) => [turn.id, turn.inSteps?.length ?? 0])).toEqual([["u1", 0], ["r1", 0]]);
    expect(lastTurn(turns)?.id).toBe("u1");
  }
});

const pageCall: PartShell = { ...part("a1", "tool"), tool: "openchamber_render" };
const pageState = () => JSON.stringify({ status: "completed", input: { action: "render.page", parameters: { title: "Header", ui: "root = Bogus()" } }, content: [], metadata: { openchamber: { ok: true } } });
const flush = (parts: PartShell[]) => turnRows(splitTurns([prompt("u1"), reply("a1", "stop", parts)])[0], { open: new Set() }, false, pageState)
  .filter((row) => row.kind === "text" || row.kind === "page")
  .map((row) => `${row.kind}${row.flushAbove ? " above" : ""}${row.flushBelow ? ` ${row.flushBelow} below` : ""}`);

test("a page holds the gap to the texts and pages beside it, and texts apart from it keep their own", () => {
  expect(flush([part("a1", "text"), pageCall, part("a1", "text", 1)])).toEqual(["text block below", "page", "text above"]);
  expect(flush([{ ...pageCall, id: "p1" }, { ...pageCall, id: "p2" }])).toEqual(["page block below", "page"]);
  expect(flush([part("a1", "text"), part("a1", "text", 1)])).toEqual(["text", "text"]);
});
