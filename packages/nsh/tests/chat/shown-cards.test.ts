import { expect, test } from "nsh/test";
import type { MessageShell, PartShell } from "openchamber-native";

import type { Metadata } from "@/lib/opencode/model";

import { splitTurns, turnRows } from "../../src/chat/rows";

const part = (id: string, tool: string, status: string): PartShell => ({
  id, messageId: "a1", kind: "tool", tool, status, target: null, size: 0, additions: 0, deletions: 0,
  hasDiff: false, hasUiBlock: false, preview: null, live: status === "running", started: 1, ended: status === "running" ? null : 2,
});
const prompt: MessageShell = {
  id: "u1", role: "user", created: 0, completed: null, modelId: "m", agent: "build", finish: null, error: null,
  parts: [{ ...part("u1:text", "", ""), messageId: "u1", kind: "text", tool: null, status: null, hasVisibleText: true }],
};
const rowsOf = (tool: string, status: string, input: Metadata, { output = "", live = true } = {}) => {
  const answer: MessageShell = { ...prompt, id: "a1", role: "assistant", parts: [part("read", "read", "completed"), part("call", tool, status)] };
  const [turn] = splitTurns([prompt, answer]);
  const states = (id: string) => (id === "call" ? JSON.stringify({ callID: "call_1", status, input }) : null);
  return turnRows(turn, { open: new Set() }, live, states, live, undefined, live, { outputOf: () => output });
};
const cards = (rows: ReturnType<typeof rowsOf>) => rows.flatMap((row) => (row.kind === "card" ? [row] : []));
const waitingOf = (rows: ReturnType<typeof rowsOf>) => rows.flatMap((row) => ((row.kind === "page" || row.kind === "card") && row.waits ? [row] : [])).at(-1);

const request = { action: "secret.request", parameters: { label: "Photo service key", reason: "It reads the photos." } };
const run = { action: "secret.run", parameters: { program: "photos", reason: "It reads the photos.", inputs: [{ env: "PHOTO_KEY", label: "Photo key" }] } };
const forget = { action: "secret.forget", parameters: { saved: true } };

test("each running secret call is a card that waits for the user", () => {
  for (const input of [request, run, forget]) {
    const rows = rowsOf("openchamber_secret", "running", input);
    expect(cards(rows).map((row) => [row.part.callID, row.waits])).toEqual([["call_1", true]]);
    expect(waitingOf(rows)?.partId).toBe("call");
  }
});

test("a secret call that ended, or whose turn stopped, is an ordinary tool row", () => {
  expect(cards(rowsOf("openchamber_secret", "completed", request))).toEqual([]);
  expect(cards(rowsOf("openchamber_secret", "running", request, { live: false }))).toEqual([]);
});

test("generated images are a card from the call's output, also in a folded turn", () => {
  const images = rowsOf("openchamber_image", "completed", {}, { output: JSON.stringify({ ok: true, action: "image.generate", data: { images: [{ path: "/p/a.png" }] } }) });
  expect(cards(images)).toHaveLength(1);
});

const call = (id: string, tool: string, status: string, input: Metadata, openchamber?: Metadata) => ({
  tool, status, input, metadata: { openchamberCallID: id, ...(openchamber && { openchamber }) },
});
const page = { action: "render.page", parameters: { title: "Release day", html: "<p>Which day?</p>", awaitAnswer: true } };
const script = (status: string, calls: ReturnType<typeof call>[], live = true) => {
  const answer: MessageShell = { ...prompt, id: "a1", role: "assistant", parts: [part("call", "execute", status)] };
  const [turn] = splitTurns([prompt, answer]);
  const states = () => JSON.stringify({ callID: "call_1", status, input: { code: "x" }, metadata: { toolCalls: calls } });
  return turnRows(turn, { open: new Set() }, live, states, live, undefined, live).filter((row) => row.kind !== "user" && row.kind !== "fold");
};

test("a script's only page or secret call is drawn in its place and waits under the call's own id", () => {
  for (const [kind, tool, input] of [["page", "openchamber_render", page], ["card", "openchamber_secret", request]] as const) {
    const rows = script("running", [call("inner", tool, "running", input)]);
    expect(rows.map((row) => row.kind)).toEqual([kind]);
    const waiting = waitingOf(rows);
    expect([waiting?.partId, waiting?.part.callID]).toEqual(["call:inner", "inner"]);
  }
});

test("a script with other calls keeps its row and shows each card under it", () => {
  const rows = script("completed", [
    call("w", "openchamber_workflow", "completed", {}, { ok: true, action: "workflow.run", runId: "run_1" }),
    call("i", "openchamber_image", "completed", {}, { ok: true, action: "image.generate", images: [{ path: "/p/a.png" }] }),
    call("s", "shell", "completed", {}),
  ]);
  expect(rows.map((row) => row.kind)).toEqual(["tool", "card"]);
});

test("a secret a stopped script asked for no longer waits", () => {
  expect(script("running", [call("inner", "openchamber_secret", "running", request)], false).some((row) => row.kind === "card")).toBe(false);
});

test("a card counts a text as its neighbour only inside its own message, as the margins collapse only there", () => {
  const text = (id: string, messageId: string): PartShell => ({ ...part(id, "", ""), messageId, kind: "text", tool: null, status: null, hasVisibleText: true });
  const neighbours = (own: boolean) => {
    const answer: MessageShell = { ...prompt, id: "a1", role: "assistant", parts: [text("before", "a1"), part("call", "openchamber_secret", "running"), ...(own ? [text("after", "a1")] : [])] };
    const next: MessageShell = { ...prompt, id: "a2", role: "assistant", parts: [text("later", "a2")] };
    const [turn] = splitTurns([prompt, answer, ...(own ? [] : [next])]);
    const states = (id: string) => (id === "call" ? JSON.stringify({ callID: "call_1", status: "running", input: request }) : null);
    return cards(turnRows(turn, { open: new Set() }, true, states, true, undefined, true)).map(({ above, below }) => [above, below]);
  };
  expect(neighbours(true)).toEqual([["text", "text"]]);
  expect(neighbours(false)).toEqual([["text", undefined]]);
});
