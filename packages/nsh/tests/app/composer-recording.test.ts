import "../../src/host/install";

import { afterEach, beforeAll, expect, test } from "nsh/test";

import type { DictationOrigin } from "@/components/chat/composer/state/useDictationOrigin";
import type { ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { dictationClient } from "@/lib/dictation/dictation-client";

import { createComposerDictationHost } from "../../src/app/composer/composer-dictation-host";
import {
  composerRecording, composerRecordingEngine as engine, followMovedRecording, recordingActive, showRecordingComposer,
} from "../../src/app/composer/composer-recording";
import { installSpeakingCapture } from "../helpers/fake-capture";

const identity = (sessionId: string): ChatDraftIdentity => ({ runtimeKey: "local", directory: "/work", sessionId });
const session = (id: string): DictationOrigin => ({ newSessionDraftId: null, identity: identity(id) });
const draft = (draftId: number, id: string): DictationOrigin => ({ newSessionDraftId: draftId, identity: identity(id) });

const calls: string[] = [];
let place: DictationOrigin = session("ses_a");
let finish: (result: { text: string }) => void = () => undefined;

const settle = async () => {
  for (let turn = 0; turn < 30; turn++) await Promise.resolve();
};

beforeAll(() => {
  installSpeakingCapture();
  Object.defineProperty(dictationClient, "isConnected", { configurable: true, value: true });
  Object.assign(dictationClient, {
    startDictationStream: () => Promise.resolve({ ackSeq: -1 }),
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
  expect(composerRecording()?.view.status).toBe("recording");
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
