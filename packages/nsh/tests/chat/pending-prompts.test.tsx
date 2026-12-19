import { effect, signal } from "nsh";
import { expect, test } from "nsh/test";
import type { MessageShell, SessionShell, TranscriptChange } from "openchamber-native";

import { contextPayloadFromDraft, createContextPart } from "@/lib/messages/contextParts";

import { createMessageContexts, type ContextRecord } from "../../src/chat/message-contexts";
import { addPendingPrompt, admitPendingPrompt, dropPendingPrompt, pendingContexts, pendingPrompts, pendingPromptText, sendingSessions } from "../../src/chat/pending-prompts";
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
  const onServer: ContextRecord[] = [];
  const prompt = signal<readonly string[]>(["m2"]);
  const contextsOf = createMessageContexts({ sessionId: () => "s", directory: () => "/p", prompts: prompt, load: async () => onServer });
  const record = { id: "m1", text: part.text, metadata: part.metadata };
  addPendingPrompt({ sessionID: "s", message: { ...record, role: "synthetic", sessionID: "s", time: { created: 4 } }, parts: [] });
  add("m2");
  expect(contextsOf("m2")).toHaveLength(1);

  onServer.push(record);
  dropPendingPrompt("m2");
  await waitForNothingPending();
  expect(contextsOf("m2")).toHaveLength(1);
});
