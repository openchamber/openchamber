import "../../src/host/install";

import { afterEach, beforeAll, expect, test } from "nsh/test";

import { attachSelectionCommentEditor, deliverSelectionCommentText, endSelectionCommentDictation } from "@/components/chat/message/selectionCommentDictation";
import { useFieldDictationStore } from "@/lib/dictation/fieldDictation";

import { connectedDictationClient } from "../../src/lib/dictation/connected-client";
import { fieldRecording, startFieldDictation } from "../../src/lib/dictation/field-recording";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { toasterOf } from "../../src/ui/toast";
import { installSpeakingCapture } from "../helpers/fake-capture";

const written: string[] = [];
let answers: { resolve: (result: { text: string }) => void; reject: (error: Error) => void }[] = [];

const settle = async () => {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve();
};

const start = async (fieldKey: string, options: { showFailureToast?: boolean } = {}) => {
  startFieldDictation({ fieldKey, panelKey: "panel", insert: (text) => { written.push(`${fieldKey}: ${text}`); }, ...options });
  await settle();
};

const shown = (fieldKey: string) => fieldRecording(() => fieldKey)();

const hear = async (text: string) => {
  answers.shift()?.resolve({ text });
  await settle();
};

const notices = () => Object.values(toasterOf().contents()).filter((content) => content.pinned);

beforeAll(() => {
  installSpeakingCapture();
  bridgeI18n();
  const client = connectedDictationClient();
  Object.defineProperty(client, "isConnected", { configurable: true, value: true });
  Object.assign(client, {
    startDictationStream: () => Promise.resolve({ ackSeq: -1 }),
    sendDictationStreamChunk: () => true,
    finishDictationStream: () => new Promise<{ text: string }>((resolve, reject) => { answers.push({ resolve, reject }); }),
    cancelDictationStream: () => undefined,
  });
});

afterEach(async () => {
  for (const { actions } of useFieldDictationStore.getState().recordings) {
    actions?.discardFailedDictation();
    void actions?.cancelDictation();
  }
  await settle();
  written.length = 0;
  answers = [];
});

test("the words reach the field in which the recording started, and the field is free again", async () => {
  await start("note");
  expect(shown("note")?.view.status).toBe("recording");
  expect(shown("todo")).toBeUndefined();
  shown("note")?.actions?.finish();
  await settle();
  expect(shown("note")?.view.status).toBe("uploading");
  await hear("fix the tests");
  expect(written).toEqual(["note: fix the tests"]);
  expect(shown("note")).toBeUndefined();
});

test("starting in another field finishes the running recording into its own", async () => {
  await start("note");
  await start("todo");
  await hear("a note");
  expect(shown("todo")?.view.status).toBe("recording");
  shown("todo")?.actions?.finish();
  await settle();
  await hear("a todo");
  expect(written).toEqual(["note: a note", "todo: a todo"]);
});

test("a discarded recording writes nothing", async () => {
  await start("note");
  shown("note")?.actions?.cancel();
  await settle();
  expect(written).toEqual([]);
  expect(shown("note")).toBeUndefined();
});

test("a failed recording keeps a notice until its retry brings the words", async () => {
  await start("note");
  shown("note")?.actions?.finish();
  await settle();
  answers.shift()?.reject(new Error("The speech server is away"));
  await settle();
  expect(shown("note")?.view.status).toBe("failed");
  expect(notices().map(({ description, duration }) => [description, duration])).toEqual([["The speech server is away", Number.POSITIVE_INFINITY]]);
  shown("note")?.actions?.retry();
  await settle();
  await hear("fix the tests");
  expect(written).toEqual(["note: fix the tests"]);
  expect(useFieldDictationStore.getState().recordings).toEqual([]);
});

test("a comment shows its failure in its own field, without a notice", async () => {
  const before = notices().length;
  await start("comment", { showFailureToast: false });
  shown("comment")?.actions?.finish();
  await settle();
  answers.shift()?.reject(new Error("The speech server is away"));
  await settle();
  expect(shown("comment")?.view.status).toBe("failed");
  expect(notices().length).toBe(before);
});

test("a closed comment drops its recording", async () => {
  attachSelectionCommentEditor("selection", (text) => { written.push(text); });
  startFieldDictation({ fieldKey: "selection", panelKey: "selection", insert: (text) => deliverSelectionCommentText("selection", text) });
  await settle();
  endSelectionCommentDictation("selection");
  await settle();
  expect(written).toEqual([]);
  expect(shown("selection")).toBeUndefined();
});
