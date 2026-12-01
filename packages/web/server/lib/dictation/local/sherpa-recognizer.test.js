import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'events';
import { createRequire } from 'node:module';
import path from 'node:path';

import { SherpaOfflineRecognizerEngine, SherpaSegmentTranscriptionSession } from './sherpa-recognizer.js';

describe('SherpaOfflineRecognizerEngine', () => {
  afterEach(() => vi.restoreAllMocks());

  function decodeNativeResult(json) {
    const require = createRequire(import.meta.url);
    const wrapperPath = require.resolve('sherpa-onnx-node');
    const addon = createRequire(wrapperPath)('./addon.js');
    const streamHandle = {};
    vi.spyOn(addon, 'createOfflineRecognizer').mockReturnValue({});
    vi.spyOn(addon, 'createOfflineStream').mockReturnValue(streamHandle);
    vi.spyOn(addon, 'acceptWaveformOffline').mockReturnValue(undefined);
    vi.spyOn(addon, 'decodeOfflineStream').mockReturnValue(undefined);
    vi.spyOn(addon, 'getOfflineStreamResultAsJson').mockImplementation((handle) => {
      if (handle !== streamHandle) throw new TypeError('Expected the offline stream handle');
      return json;
    });

    const existingFile = path.basename(wrapperPath);
    const engine = new SherpaOfflineRecognizerEngine({
      type: 'whisper',
      modelDir: path.dirname(wrapperPath),
      files: { encoder: existingFile, decoder: existingFile, tokens: existingFile },
    });
    return engine.decodePcm16(Buffer.alloc(2));
  }

  it.each([
    ['unescaped controls in text and tokens', '{"text":"  你好 \\"quote\\" \\\\path\tline\nnext\u001f!  ", "tokens":["\u0001"]}', '你好 "quote" \\path line next!'],
    ['already escaped controls', '{"text":"ok\\u0000\\tword\\r\\nnext\\r!  "}', 'ok word next !'],
    ['a bare carriage return between words', '{"text":"one\rtwo"}', 'one two'],
    ['ordinary text', '{"text":"  two  spaces  "}', 'two  spaces'],
  ])('returns clean transcript text for %s', (_label, json, transcript) => {
    expect(decodeNativeResult(json)).toBe(transcript);
  });

  it.each([
    ['truncated text', '{"text":"truncated'],
    ['an unescaped control and truncated tokens', '{"text":"one\u001ftwo","tokens":['],
  ])('still reports invalid JSON with %s', (_label, json) => {
    expect(() => decodeNativeResult(json)).toThrow(SyntaxError);
  });
});

/**
 * Regression guard for the dictation timeout bug:
 * a segment's decode must NOT run inside the commit() call that the worker
 * acks. worker-process.js acks `session.commit` BEFORE decoding, which is only
 * correct if the session can hand the segment back without decoding it.
 *
 * If takePendingSegment() ever starts decoding inline again, a long segment
 * would block the worker's IPC past the parent's request timeout again — the
 * exact "Dictation worker request timed out: session.commit" failure.
 */

class RecordingEngine {
  constructor() {
    this.decoded = [];
    this.decodeCalls = 0;
  }
  decodePcm16(pcm16) {
    this.decodeCalls += 1;
    this.decoded.push(pcm16);
    return 'text';
  }
}

function pcm(seconds) {
  return Buffer.alloc(seconds * 16000 * 2, 1);
}

describe('SherpaSegmentTranscriptionSession', () => {
  it('takePendingSegment does not decode; decodeSegment does', async () => {
    const engine = new RecordingEngine();
    const session = new SherpaSegmentTranscriptionSession({ engine });
    await session.connect();

    session.appendPcm16(pcm(5));
    const pending = session.takePendingSegment();

    // The whole point: handing back the segment must be decode-free.
    expect(engine.decodeCalls).toBe(0);
    expect(pending).not.toBeNull();
    expect(pending.pcm16.length).toBe(pcm(5).length);

    session.decodeSegment(pending);
    expect(engine.decodeCalls).toBe(1);
  });

  it('emits committed before the caller decodes', async () => {
    const engine = new RecordingEngine();
    const session = new SherpaSegmentTranscriptionSession({ engine });
    await session.connect();

    const events = [];
    session.on('committed', () => events.push('committed'));
    session.on('transcript', () => events.push('transcript'));

    session.appendPcm16(pcm(5));
    const pending = session.takePendingSegment();
    expect(events).toEqual(['committed']);
    expect(engine.decodeCalls).toBe(0);

    session.decodeSegment(pending);
    expect(events).toEqual(['committed', 'transcript']);
  });

  it('takePendingSegment returns null for an empty segment', async () => {
    const engine = new RecordingEngine();
    const session = new SherpaSegmentTranscriptionSession({ engine });
    await session.connect();

    const pending = session.takePendingSegment();
    expect(pending).toBeNull();
    expect(engine.decodeCalls).toBe(0);
  });

  it('starts a fresh segment so appended audio is not lost', async () => {
    const engine = new RecordingEngine();
    const session = new SherpaSegmentTranscriptionSession({ engine });
    await session.connect();

    session.appendPcm16(pcm(2));
    const first = session.takePendingSegment();

    session.appendPcm16(pcm(3));
    const second = session.takePendingSegment();

    expect(first.pcm16.length).toBe(pcm(2).length);
    expect(second.pcm16.length).toBe(pcm(3).length);
    expect(first.segmentId).not.toBe(second.segmentId);
  });
});
