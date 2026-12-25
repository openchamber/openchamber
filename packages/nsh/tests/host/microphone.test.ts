import "../../src/host/install";

import { afterEach, beforeAll, expect, test } from "nsh/test";

import { connectedDictationClient } from "../../src/lib/dictation/connected-client";
import { isDictationCaptureSupported } from "../../src/lib/dictation/capture-support";
import { installCapture } from "../../src/host/microphone";
import { composerRecordingEngine as engine, showRecordingComposer } from "../../src/app/composer/composer-recording";
import { toasterOf } from "../../src/ui/toast";

type Start = { id?: number | null; refused?: string | null };

const chunks: string[] = [];
const inserted: string[] = [];
const closed: number[] = [];
const asked: number[] = [];
let start: () => Promise<Start> = async () => ({ id: 1 });
let blocks = 0;

const settle = async () => {
  for (let turn = 0; turn < 80; turn++) await Promise.resolve();
};
const messages = () => Object.values(toasterOf().contents()).map(({ title, description }) => `${title}: ${description}`);

beforeAll(() => {
  installCapture({
    open: async () => {
      const { id = null, refused = null } = await start();
      return { id, refused };
    },
    read: (_id, frames) => {
      asked.push(frames);
      if (blocks === 0) return new Promise(() => undefined);
      blocks -= 1;
      return Promise.resolve(new Uint8Array(new Float32Array(frames).fill(0.5).buffer));
    },
    close: (id) => { closed.push(id); },
  });
  const client = connectedDictationClient();
  Object.defineProperty(client, "isConnected", { configurable: true, value: true });
  Object.assign(client, {
    startDictationStream: () => Promise.resolve({ ackSeq: -1 }),
    sendDictationStreamChunk: (_id: string, _seq: number, audio: string) => { chunks.push(audio); return true; },
    finishDictationStream: () => Promise.resolve({ text: "fix the tests" }),
    cancelDictationStream: () => undefined,
    takeCompletedFinal: () => null,
    isStreamActive: () => true,
    hasPendingFinish: () => false,
  });
  showRecordingComposer({
    place: () => ({ newSessionDraftId: null, identity: null }),
    insert: (text) => inserted.push(text),
    send: () => undefined,
    keep: () => undefined,
  });
});

afterEach(() => {
  chunks.length = inserted.length = closed.length = asked.length = 0;
  start = async () => ({ id: 1 });
  blocks = 0;
});

test("the native microphone's sound reaches the speech server as 16 kHz PCM and the words come back", async () => {
  expect(isDictationCaptureSupported()).toBe(true);
  blocks = 13;
  engine.startDictation();
  await settle();
  expect(engine.status).toBe("recording");
  expect(asked[0]).toBe(1365);
  engine.confirmDictation("insert");
  await settle();
  const sent = chunks.map((chunk) => Uint8Array.from(atob(chunk), (letter) => letter.charCodeAt(0)));
  expect(sent.reduce((total, bytes) => total + bytes.byteLength, 0)).toBe(13 * 1365 * 2);
  expect(new Int16Array(sent[0].buffer)[0]).toBe(16384);
  expect(inserted).toEqual(["fix the tests"]);
  expect(closed).toEqual([1]);
});

test("a refused microphone ends the recording with the system's reason", async () => {
  start = async () => ({ refused: "denied" });
  engine.startDictation();
  await settle();
  expect(engine.status).toBe("idle");
  expect(messages()).toEqual(["Transcription failed: Permission denied by system"]);
  expect(inserted).toEqual([]);
});

test("a microphone allowed after the dictation was cancelled is let go at once", async () => {
  let allow: (start: Start) => void = () => undefined;
  start = () => new Promise((resolve) => { allow = resolve; });
  engine.startDictation();
  await settle();
  engine.cancelDictation();
  allow({ id: 7 });
  await settle();
  expect(closed).toEqual([7]);
  expect(engine.status).toBe("idle");
});
