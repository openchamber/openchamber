import { expect, test } from "nsh/test";
import type { MessageShell, PartShell } from "openchamber-native";

import { activityLabels } from "../../src/chat/activity-summary";
import { splitTurns, turnRows } from "../../src/chat/rows";

const part = (id: string, fields: Partial<PartShell>): PartShell => ({
  id, messageId: "a1", kind: "tool", tool: null, status: null, target: null, size: 0, additions: 0, deletions: 0,
  hasDiff: false, hasUiBlock: false, preview: null, live: false, started: 1, ended: null, ...fields,
});
const message = (id: string, role: "user" | "assistant", parts: PartShell[], completed: number | null = null): MessageShell => ({
  id, role, created: 0, completed, modelId: "m", agent: "build", finish: null, error: null, parts,
});
const prompt = message("u1", "user", [part("u1:text", { messageId: "u1", kind: "text", hasVisibleText: true })]);
const read = part("read", { tool: "read", status: "completed", target: "/p/a.ts", ended: 2 });
const kinds = (parts: PartShell[], completed: number | null = null, live = true) => {
  const [turn] = splitTurns([prompt, message("a1", "assistant", parts, completed)]);
  return turnRows(turn, { open: new Set() }, live).filter((row) => row.kind === "group" || row.kind === "text").map((row) => row.kind);
};

test("the last call stays a live group until the streaming answer after it shows something", () => {
  const text = part("text", { kind: "text", live: true, hasVisibleText: false });
  expect(kinds([read])).toEqual(["group"]);
  expect(kinds([read, text])).toEqual(["group"]);
  expect(kinds([read, { ...text, hasVisibleText: true }])).toEqual(["text"]);
});

test("a completed step shows its text even before the part settles", () => {
  expect(kinds([read, part("text", { kind: "text", live: true, hasVisibleText: false })], 3)).toEqual(["text"]);
});

test("a reply that stopped midway keeps the few words it wrote", () => {
  const rows = kinds([part("text", { kind: "text", live: true, hasVisibleText: false })], null, false);
  expect(rows).toEqual(["text"]);
});

test("a running command has its heading above it, and one line sums it up after the answer", () => {
  const intro = part("intro", { kind: "text", hasVisibleText: true, ended: 2 });
  const answer = part("answer", { messageId: "a2", kind: "text", hasVisibleText: true, ended: 4 });
  const lines = (messages: MessageShell[], live: boolean) => turnRows(splitTurns([prompt, ...messages])[0], { open: new Set() }, live)
    .flatMap((row) => (row.kind === "group" || row.kind === "fold" ? [[row.kind, row.live, ...activityLabels(row.summary)]] : row.kind === "tool" ? [[row.kind]] : []));
  const shell = part("shell", { tool: "shell", status: "running", live: true });
  expect(lines([message("a1", "assistant", [intro, shell])], true)).toEqual([["fold", true, "Ran 1 command"], ["group", true, "Ran 1 command"], ["tool"]]);
  const ended = message("a1", "assistant", [intro, { ...shell, status: "completed", live: false, ended: 3 }], 3);
  const last = { ...message("a2", "assistant", [answer], 4), finish: "stop" };
  expect(lines([ended, last], false)).toEqual([["fold", false, "Ran 1 command"]]);
});
