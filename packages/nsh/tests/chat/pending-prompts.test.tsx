import "../../src/host/install";

import { effect, signal } from "nsh";
import { expect, test } from "nsh/test";
import type { MessageShell, SessionShell, TranscriptChange } from "openchamber-native";

import { contextPayloadFromDraft, createContextPart } from "@/lib/messages/contextParts";
import { opencodeClient } from "@/lib/opencode/client";
import { useGlobalBlockingRequestsStore } from "@/sync/global-blocking-requests";

import { createMessageContexts } from "../../src/chat/message-contexts";
import { addPendingPrompt, admitPendingPrompt, dropPendingPrompt, pendingContexts, pendingPrompts, pendingPromptText, sendingSessions, syncInboxPrompts } from "../../src/chat/pending-prompts";
import { canOpenPromptFile, userFilePart } from "../../src/chat/prompt-file-preview";
import type { TranscriptSource } from "../../src/sources/transcript-source";
import { createTranscriptStore } from "../../src/stores/transcript";

const session: SessionShell = { id: "s", title: "t", directory: "/p", messages: 0, parts: 0 };
const fromServer = (id: string): MessageShell => ({
  id, role: "user", created: 1,
  parts: [{ id: `${id}:text:0`, messageId: id, kind: "text", additions: 0, deletions: 0, hasDiff: false, size: 0, live: false }],
});

function open(initial: MessageShell[]) {
  let listener: ((changes: TranscriptChange[]) => void) | undefined;
  const source: TranscriptSource = {
    open: () => session,
    messages: () => initial,
    subscribe: (next) => {
      listener = next;
      return () => { listener = undefined; };
    },
    send: async () => {},
  };
  const store = createTranscriptStore(source);
  store.load();
  return { store, emit: (changes: TranscriptChange[]) => listener?.(changes) };
}

const add = (id: string, sessionID = "s") => addPendingPrompt({
  sessionID,
  message: { id, role: "user", sessionID, time: { created: 5 } },
  parts: [{ id: `${id}:text:0`, type: "text", text: "Hello", sessionID, messageID: id }],
});
/** Runs `act` with the timer it starts held: the returned function lets it fire. */
const heldTimer = (act: () => void): (() => void) => {
  const real = globalThis.setTimeout;
  let fire = () => {};
  Object.assign(globalThis, { setTimeout: (run: () => void) => { fire = run; return 0; } });
  try {
    act();
  } finally {
    globalThis.setTimeout = real;
  }
  return () => fire();
};
const waitForNothingPending = () => new Promise<void>((resolve) => {
  effect(() => { if (pendingContexts().length === 0) resolve(); });
});
const prompts = (store: ReturnType<typeof open>["store"]) => store.rows().flatMap((row) => (row.kind === "user" ? [row.messageId] : []));

test("a prompt on its way is the transcript's last message and leaves it when the send fails", () => {
  const { store } = open([fromServer("m1")]);
  add("m2");
  expect(prompts(store)).toEqual(["m1", "m2"]);
  expect(pendingPromptText("m2:text:0")).toBe("Hello");
  expect([...sendingSessions()]).toEqual(["s"]);
  dropPendingPrompt("m2");
  expect(prompts(store)).toEqual(["m1"]);
  expect([...sendingSessions()]).toEqual([]);
  store.dispose();
});

test("the server's message takes the row of the prompt with its id", () => {
  const { store, emit } = open([fromServer("m1")]);
  add("m2");
  admitPendingPrompt("m2");
  expect(prompts(store)).toEqual(["m1", "m2"]);
  emit([{ kind: "message", message: fromServer("m2") }]);
  expect(prompts(store)).toEqual(["m1", "m2"]);
  expect(pendingPrompts()).toEqual([]);
  expect(pendingPromptText("m2:text:0")).toBe(null);
  store.dispose();
});

test("the server's message may come before the send's answer", () => {
  const { store, emit } = open([]);
  add("m2");
  emit([{ kind: "message", message: fromServer("m2") }]);
  admitPendingPrompt("m2");
  expect(prompts(store)).toEqual(["m2"]);
  expect(pendingPrompts()).toEqual([]);
  store.dispose();
});

test("a page read while the prompt is out keeps its row", () => {
  const { store, emit } = open([fromServer("m1")]);
  add("m2");
  emit([{ kind: "replace", messages: [fromServer("m0"), fromServer("m1")] }]);
  expect(prompts(store)).toEqual(["m0", "m1", "m2"]);
  dropPendingPrompt("m2");
  store.dispose();
});

test("another session's prompt is not drawn, and a transcript opened mid-send draws its own", () => {
  const { store } = open([]);
  add("m9", "other");
  expect(prompts(store)).toEqual([]);
  store.dispose();
  add("m2");
  const again = open([fromServer("m1")]);
  expect(prompts(again.store)).toEqual(["m1", "m2"]);
  dropPendingPrompt("m2");
  dropPendingPrompt("m9");
  again.store.dispose();
});

test("a prompt whose event never came stops the session's work for good, also when the next one is sent", () => {
  const { store, emit } = open([]);
  add("m1");
  const giveUpOnEvent = heldTimer(() => admitPendingPrompt("m1"));
  expect(sendingSessions().has("s")).toBe(true);
  giveUpOnEvent();
  expect(sendingSessions().has("s")).toBe(false);
  add("m2");
  expect(sendingSessions().has("s")).toBe(true);
  emit([{ kind: "message", message: fromServer("m2") }]);
  expect(sendingSessions().has("s")).toBe(false);
  expect(prompts(store)).toEqual(["m1", "m2"]);
  dropPendingPrompt("m1");
  store.dispose();
});

test("a comment sent ahead of a prompt shows with it at once and once after the server has it", async () => {
  const part = createContextPart(contextPayloadFromDraft({
    id: "draft", sessionKey: "s", createdAt: 1, source: "file", fileLabel: "a.ts", startLine: 1, endLine: 1, code: "a", language: "ts", text: "Rename this",
  }));
  const { store, emit } = open([]);
  const contextsOf = createMessageContexts({ sessionId: () => "s", prompts: store.prompts, notices: store.notices });
  const record = { id: "m1", text: part.text, metadata: part.metadata };
  addPendingPrompt({ sessionID: "s", message: { ...record, role: "synthetic", sessionID: "s", time: { created: 4 } }, parts: [] });
  add("m2");
  expect(contextsOf("m2")).toHaveLength(1);

  const saved: MessageShell = { id: "m1", role: "notice", created: 4, parts: [] };
  emit([{ kind: "replace", messages: [saved, fromServer("m2")] }]);
  expect(contextsOf("m2")).toHaveLength(1);
  expect(pendingContexts()).toHaveLength(1);

  emit([{ kind: "replace", messages: [{ ...saved, notice: JSON.stringify({ text: part.text, metadata: part.metadata, created: 4 }) }, fromServer("m2")] }]);
  await waitForNothingPending();
  expect(contextsOf("m2")).toHaveLength(1);
  store.dispose();
});

const held = (id: string, change: { steer?: boolean; delivered?: boolean; text?: string; notice?: string } = {}) => ({ id, text: "Look here", created: 7, steer: true, delivered: false, files: [], scheduled: false, ...change });
const working = (id: string): MessageShell => ({ id, role: "assistant", created: 2, finish: "tool-calls", parts: [] });
const userRow = (store: ReturnType<typeof open>["store"], id: string) => store.rows().flatMap((row) => (row.kind === "user" && row.messageId === id ? [row] : []))[0];

test("a steer the server holds waits below the running work until its message comes", () => {
  const { store, emit } = open([fromServer("m1"), working("a1")]);
  syncInboxPrompts("s", [held("m2")]);
  expect(prompts(store)).toEqual(["m1", "m2"]);
  expect(userRow(store, "m2").steering).toBe(true);
  expect(pendingPromptText("m2:text:0")).toBe("Look here");
  expect(sendingSessions().has("s")).toBe(false);

  emit([{ kind: "message", message: working("a2") }]);
  expect(prompts(store)).toEqual(["m1", "m2"]);
  expect(store.assistantMessageIds("m1")).toEqual(["a1", "a2"]);

  syncInboxPrompts("s", [held("m2", { delivered: true })]);
  expect(userRow(store, "m2").steering).toBe(false);
  emit([{ kind: "message", message: fromServer("m2") }]);
  expect(prompts(store)).toEqual(["m1", "m2"]);
  expect(pendingPrompts()).toEqual([]);
  store.dispose();
});

test("a held prompt that is cancelled leaves, and a queued one does not read as steering", () => {
  const { store } = open([fromServer("m1")]);
  syncInboxPrompts("s", [held("m2"), held("m3", { steer: false })]);
  expect(userRow(store, "m3").steering).toBe(false);
  syncInboxPrompts("s", [held("m3")]);
  expect(prompts(store)).toEqual(["m1", "m3"]);
  expect(userRow(store, "m3").steering).toBe(true);
  syncInboxPrompts("s", []);
  expect(prompts(store)).toEqual(["m1"]);
  store.dispose();
});

test("a notice the server holds for an idle session stands under the finished reply until its message comes", () => {
  const { store, emit } = open([fromServer("m1"), { ...working("a1"), finish: "stop" }]);
  const notices = () => store.rows().flatMap((row) => (row.kind === "notice" ? [row.messageId] : []));
  const note = held("n1", { steer: false, text: "", notice: JSON.stringify({ text: "Restarted", description: "Plugin" }) });
  syncInboxPrompts("s", [note]);
  expect(notices()).toEqual(["n1"]);
  expect(prompts(store)).toEqual(["m1"]);
  expect(sendingSessions().has("s")).toBe(false);
  emit([{ kind: "message", message: { id: "n1", role: "notice", created: 9, parts: [], notice: note.notice } }]);
  expect(notices()).toEqual(["n1"]);
  expect(pendingPrompts()).toEqual([]);
  store.dispose();
});

test("a held notice stays out of the chat while a page waits for an answer", () => {
  const { store } = open([fromServer("m1"), { ...working("a1"), finish: "stop" }]);
  const notices = () => store.rows().flatMap((row) => (row.kind === "notice" ? [row.messageId] : []));
  const waitsOn = (ids: string[]) => useGlobalBlockingRequestsStore.setState({
    bySession: new Map([["s", { directory: "/p", permissions: [], forms: [], pages: ids.map((id) => ({ id, sessionID: "s", title: "Question" })) }]]),
  });
  waitsOn(["page_1"]);
  syncInboxPrompts("s", [held("n1", { steer: false, text: "", notice: JSON.stringify({ text: "Restarted", description: "Plugin" }) })]);
  expect(notices()).toEqual([]);
  waitsOn([]);
  expect(notices()).toEqual(["n1"]);
  syncInboxPrompts("s", []);
  expect(notices()).toEqual([]);
  store.dispose();
});

test("the window's own prompt takes the server's word that it waits", () => {
  const { store } = open([fromServer("m1")]);
  add("m2");
  syncInboxPrompts("s", []);
  expect(prompts(store)).toEqual(["m1", "m2"]);
  syncInboxPrompts("s", [held("m2")]);
  expect(prompts(store)).toEqual(["m1", "m2"]);
  expect(userRow(store, "m2").steering).toBe(true);
  expect(pendingPromptText("m2:text:0")).toBe("Hello");
  dropPendingPrompt("m2");
  store.dispose();
});

test("a session the server does not run is idle over an unanswered prompt, until a new message comes", async () => {
  const read = opencodeClient.getActiveSessionStatuses;
  let active = {};
  opencodeClient.getActiveSessionStatuses = async () => active;
  const { store, emit } = open([fromServer("m1")]);
  const idle = (wanted: boolean) => new Promise<void>((resolve) => {
    effect(() => { if (store.idleOnServer() === wanted) resolve(); });
  });
  emit([{ kind: "busy", busy: true }]);
  expect(store.running()).toBe(true);
  await idle(true);
  expect(store.running()).toBe(false);
  emit([{ kind: "replace", messages: [fromServer("m1")] }, { kind: "busy", busy: true }]);
  expect(store.running()).toBe(false);

  active = { s: { type: "busy" } };
  emit([{ kind: "message", message: fromServer("m2") }]);
  expect(store.running()).toBe(true);
  await idle(false);
  expect(store.running()).toBe(true);
  opencodeClient.getActiveSessionStatuses = read;
  store.dispose();
});

test("a new chat's first prompt stays while its answer streams in before the history is read", () => {
  const { store, emit } = open([]);
  add("m1");
  syncInboxPrompts("s", [held("m1")]);
  syncInboxPrompts("s", [held("m1", { delivered: true })]);
  emit([{ kind: "message", message: working("a1") }]);
  expect(prompts(store)).toEqual(["m1"]);
  expect(store.assistantMessageIds("m1")).toEqual(["a1"]);
  expect(pendingPromptText("m1:text:0")).toBe("Hello");
  emit([{ kind: "replace", messages: [fromServer("m1"), working("a1")] }]);
  expect(prompts(store)).toEqual(["m1"]);
  expect(pendingPrompts()).toEqual([]);
  store.dispose();
});

test("a prompt delivered unseen keeps its row until a history read settles it", () => {
  const { store, emit } = open([fromServer("m1")]);
  syncInboxPrompts("s", [held("m2"), held("m3")]);
  syncInboxPrompts("s", [held("m2", { delivered: true }), held("m3", { delivered: true })]);
  expect(prompts(store)).toEqual(["m1", "m2", "m3"]);
  emit([{ kind: "replace", messages: [fromServer("m1"), fromServer("m2")] }]);
  expect(prompts(store)).toEqual(["m1", "m2"]);
  expect(pendingPrompts()).toEqual([]);
  store.dispose();
});

test("a mentioned file on its way keeps the address its card opens, an uploaded one has none", () => {
  const { store } = open([]);
  const file = (index: number, filename: string, url: string) => ({ id: `m9:file:${index}`, type: "file" as const, mime: "text/plain", filename, url, sessionID: "s", messageID: "m9" });
  addPendingPrompt({
    sessionID: "s",
    message: { id: "m9", role: "user", sessionID: "s", time: { created: 5 } },
    parts: [file(0, "retry.ts", "file:///p/src/api/retry.ts"), file(1, "notes.txt", "data:text/plain;base64,aGk=")],
  });
  const row = store.rows().find((item) => item.kind === "user");
  expect(row?.kind === "user" ? row.files.map((item) => [item.target, item.url]) : []).toEqual([["retry.ts", "file:///p/src/api/retry.ts"], ["notes.txt", undefined]]);
  expect(row?.kind === "user" ? row.files.map(canOpenPromptFile) : []).toEqual([true, true]);
  dropPendingPrompt("m9");
  store.dispose();
});

test("a waiting prompt's file opens when the server gave its content, and shows no size yet", () => {
  const { store } = open([]);
  syncInboxPrompts("s", [held("m8", { files: [{ name: "tree.json", mime: "application/json", size: 51 }, { name: "gone.json", mime: "application/json", size: 0 }] })]);
  const row = store.rows().find((item) => item.kind === "user");
  expect(row?.kind === "user" ? row.files.map((item) => [item.id, userFilePart(item).size, canOpenPromptFile(item)]) : [])
    .toEqual([["m8:file:0", undefined, true], ["m8:file:1", undefined, false]]);
  dropPendingPrompt("m8");
  store.dispose();
});
