import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'events';
import { createRequire } from 'node:module';
import path from 'node:path';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

import { SherpaOfflineRecognizerEngine, SherpaSegmentTranscriptionSession } from './sherpa-recognizer.js';

describe('SherpaOfflineRecognizerEngine', () => {
  afterEach(() => vi.restoreAllMocks());

  it('biases only the current Parakeet stream with tokens from its own vocabulary', () => {
    const require = createRequire(import.meta.url);
    const addon = createRequire(require.resolve('sherpa-onnx-node'))('./addon.js');
    const create = vi.spyOn(addon, 'createOfflineRecognizer').mockReturnValue({});
    const stream = vi.spyOn(addon, 'createOfflineStream').mockReturnValue({});
    const dir = mkdtempSync(path.join(tmpdir(), 'parakeet-test-'));
    try {
      writeFileSync(path.join(dir, 'tokens'), '▁полу 1\nни 2\nця 3\n▁по 4\nлу 5\n▁По 6\n');
      const engine = new SherpaOfflineRecognizerEngine({
        type: 'nemo_transducer', contextual: true, modelDir: dir,
        files: { encoder: 'tokens', decoder: 'tokens', joiner: 'tokens', tokens: 'tokens' },
      });
      engine.createStream('полуниця невідоме');
      engine.createStream();
      expect(create.mock.calls[0][0].decodingMethod).toBe('modified_beam_search');
      expect(stream.mock.calls[0][1]).toBe('▁полу ни ця/▁По лу ни ця');
      expect(stream.mock.calls[1]).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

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
    ['escaped controls', '{"text":"ok\\u0000\\tword\\r\\nnext\\r!  "}', 'ok word next !'],
    ['ordinary text', '{"text":"  two  spaces  "}', 'two  spaces'],
  ])('returns clean transcript text for %s', (_label, json, transcript) => {
    expect(decodeNativeResult(json)).toBe(transcript);
  });

  it.each([
    ['truncated text', '{"text":"truncated'],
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

    const packet = pcm(2);
    session.appendPcm16(packet);
    const first = session.takePendingSegment();

    const tail = pcm(10).subarray(-32000);
    session.appendPcm16(tail);
    const second = session.takePendingSegment();

    expect(first.pcm16).toBe(packet);
    expect(second.pcm16.equals(tail)).toBe(true);
    expect(second.pcm16.buffer).not.toBe(tail.buffer);
    expect(first.segmentId).not.toBe(second.segmentId);
  });
});
