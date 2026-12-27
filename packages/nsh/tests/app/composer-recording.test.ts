import "../../src/host/install";

import { jest } from "bun:test";
import { afterEach, beforeAll, expect, test } from "nsh/test";

import type { DictationOrigin } from "@/components/chat/composer/state/useDictationOrigin";
import type { ChatDraftIdentity } from "@/lib/chatDraftPersistence";

import { createComposerDictationHost } from "../../src/app/composer/composer-dictation-host";
import {
  mainComposerRecording, composerRecordingEngine as engine, focusRecordingComposer, followMovedRecording, ownsRecorder, recordingActive, recordingDownloadPercent, showRecordingComposer, takeRecorder,
  type RecordingComposer,
} from "../../src/app/composer/composer-recording";
import { connectedDictationClient } from "../../src/lib/dictation/connected-client";
import { installSpeakingCapture } from "../helpers/fake-capture";

const identity = (sessionId: string): ChatDraftIdentity => ({ runtimeKey: "local", directory: "/work", sessionId });
const session = (id: string): DictationOrigin => ({ newSessionDraftId: null, identity: identity(id) });
const draft = (draftId: number, id: string): DictationOrigin => ({ newSessionDraftId: draftId, identity: identity(id) });

const calls: string[] = [];
let place: DictationOrigin = session("ses_a");
let start: () => Promise<{ ackSeq: number }> = () => Promise.resolve({ ackSeq: -1 });
let finish: (result: { text: string }) => void = () => undefined;

const settle = async () => {
  for (let turn = 0; turn < 30; turn++) await Promise.resolve();
};

beforeAll(() => {
  installSpeakingCapture();
  const dictationClient = connectedDictationClient();
  Object.defineProperty(dictationClient, "isConnected", { configurable: true, value: true });
  Object.assign(dictationClient, {
    startDictationStream: () => start(),
    sendDictationStreamChunk: () => true,
    finishDictationStream: () => new Promise<{ text: string }>((resolve) => { finish = resolve; }),
    cancelDictationStream: () => undefined,
    takeCompletedFinal: () => null,
    isStreamActive: () => true,
    hasPendingFinish: () => false,
  });
  showRecordingComposer({
    place: () => place,
    insert: (text) => calls.push(`insert ${text}`),
    send: (text) => calls.push(`send ${text}`),
    keep: (kept, text) => calls.push(`keep ${kept.sessionId} ${text}`),
  });
});

const record = async () => {
  engine.startDictation();
  await settle();
  expect(engine.status).toBe("recording");
};
const hear = async (text: string) => {
  await settle();
  finish({ text });
  await settle();
};

afterEach(async () => {
  expect(recordingActive()).toBe(false);
  calls.length = 0;
  place = session("ses_a");
});

test("a recording goes into the composer it was started in", async () => {
  await record();
  expect(mainComposerRecording()?.view.status).toBe("recording");
  engine.confirmDictation("insert");
  await hear("fix the tests");
  expect(calls).toEqual(["insert fix the tests"]);
});

test("insert and send sends it", async () => {
  await record();
  engine.confirmDictation("send");
  await hear("fix the tests");
  expect(calls).toEqual(["send fix the tests"]);
});

test("another chat opened before the words arrive does not get them: they wait in the chat they were said in", async () => {
  await record();
  engine.confirmDictation("send");
  place = session("ses_b");
  await hear("fix the tests");
  expect(calls).toEqual(["keep ses_a fix the tests"]);
});

test("a new chat's draft that moves to another folder while the words arrive gets them without a send", async () => {
  place = draft(4, "draft");
  await record();
  engine.confirmDictation("send");
  place = draft(4, "draft-in-worktree");
  await hear("fix the tests");
  expect(calls).toEqual(["insert fix the tests"]);
});

test("a draft that became a chat while recording takes the words into that chat", async () => {
  place = draft(5, "draft");
  await record();
  followMovedRecording(5, identity("ses_new"));
  place = session("ses_new");
  engine.confirmDictation("insert");
  await hear("fix the tests");
  expect(calls).toEqual(["insert fix the tests"]);
});

test("a cancelled recording writes nothing", async () => {
  await record();
  engine.cancelDictation();
  await settle();
  expect(calls).toEqual([]);
});

test("the phone composer is let go when a recording asked to send ends without words", () => {
  const held: boolean[] = [];
  const { overlay } = createComposerDictationHost({
    mobile: true, classes: { footerIconButtonClass: "", footerPaddingClass: "", iconSizeClass: "", sendIconSizeClass: "" },
    mobileShell: { onDictationActiveChange: () => undefined, holdDictationSend: (hold) => { held.push(hold); } },
    drafts: { recover: () => undefined }, blocked: () => false, aside: () => true,
    editor: () => undefined, setText: () => undefined, shortcut: () => "", place: () => place,
  });
  overlay.onActiveChange(true);
  overlay.onSendStart();
  overlay.onActiveChange(false);
  expect(held).toEqual([true, false]);
});

test("the note about the speech model's download goes once the model has arrived", async () => {
  const started = start;
  const fetched = globalThis.fetch;
  let model = { id: "parakeet-ultra-int8", installed: false, downloadProgress: 40 };
  globalThis.fetch = async () => new Response(JSON.stringify({ activeModel: model.id, models: [model] }), { status: 200, headers: { "content-type": "application/json" } });
  start = () => Promise.reject(Object.assign(new Error("Dictation model is downloading"), { reasonCode: "model_download_in_progress" }));
  const poll = async () => {
    jest.advanceTimersByTime(2000);
    await settle();
    await settle();
  };
  jest.useFakeTimers();
  try {
    await record();
    await poll();
    expect(recordingDownloadPercent()).toBe(40);
    expect(engine.errorReason).toBe("model_download_in_progress");
    model = { ...model, installed: true, downloadProgress: 0 };
    await poll();
    expect(engine.errorReason).toBe(null);
    expect(engine.status).toBe("recording");
    start = started;
    engine.confirmDictation("insert");
    await hear("fix the tests");
    expect(calls).toEqual(["insert fix the tests"]);
  } finally {
    jest.useRealTimers();
    start = started;
    globalThis.fetch = fetched;
  }
});

test("a chat beside the main one records into its own field once it is used, and not during another recording", async () => {
  const aside: RecordingComposer = {
    place: () => session("ses_side"),
    insert: (text) => calls.push(`side insert ${text}`),
    send: (text) => calls.push(`side send ${text}`),
    keep: (kept, text) => calls.push(`side keep ${kept.sessionId} ${text}`),
  };
  showRecordingComposer(aside, true);
  expect(ownsRecorder(aside)).toBe(false);
  await record();
  takeRecorder(aside);
  expect(ownsRecorder(aside)).toBe(false);
  engine.confirmDictation("insert");
  await hear("for the main chat");
  takeRecorder(aside);
  expect(ownsRecorder(aside)).toBe(true);
  await record();
  engine.confirmDictation("insert");
  await hear("for the side chat");
  expect(calls).toEqual(["insert for the main chat", "side insert for the side chat"]);
});

test("a field shown or left during the side chat's recording takes nothing from it, and the main field is next", async () => {
  const field = (name: string): RecordingComposer => ({
    place: () => session(name),
    insert: (text) => calls.push(`${name} insert ${text}`),
    send: (text) => calls.push(`${name} send ${text}`),
    keep: (kept, text) => calls.push(`${name} keep ${kept.sessionId} ${text}`),
  });
  const side = field("side");
  const main = field("main");
  showRecordingComposer(side, true);
  focusRecordingComposer(side, true);
  expect(ownsRecorder(side)).toBe(true);
  await record();
  showRecordingComposer(main);
  focusRecordingComposer(side, false);
  focusRecordingComposer(main, true);
  expect(ownsRecorder(side)).toBe(true);
  expect(mainComposerRecording()).toBeNull();
  engine.confirmDictation("insert");
  await hear("for the side chat");
  expect(ownsRecorder(main)).toBe(true);
  await record();
  expect(mainComposerRecording()?.view.status).toBe("recording");
  engine.cancelDictation();
  await settle();
  focusRecordingComposer(main, false);
  expect(ownsRecorder(main)).toBe(true);
  expect(calls).toEqual(["side insert for the side chat"]);
});
