import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';

import { SherpaSegmentTranscriptionSession } from './sherpa-recognizer.js';
import { TranscribeCppRecognizerEngine } from './transcribe-cpp-recognizer.js';

class FakeModelLoadError extends Error {}
class FakeOutputTruncated extends Error {
  constructor(message, partialResult) {
    super(message);
    this.partialResult = partialResult;
  }
}

function pcm16Samples(count, amplitude = 1000) {
  const buf = Buffer.alloc(count * 2);
  for (let i = 0; i < count; i += 1) {
    buf.writeInt16LE(i % 2 === 0 ? amplitude : -amplitude, i * 2);
  }
  return buf;
}

describe('TranscribeCppRecognizerEngine', () => {
  let modelDir;

  beforeEach(async () => {
    modelDir = await mkdtemp(path.join(os.tmpdir(), 'oc-cohere-engine-'));
    await writeFile(path.join(modelDir, 'nano.gguf'), 'GGUF');
  });

  afterEach(async () => {
    await rm(modelDir, { recursive: true, force: true });
  });

  function fakeModule({ runImpl, loadError } = {}) {
    const calls = { load: [], createSession: [], run: [], disposed: [] };
    const session = {
      async run(pcm, opts) {
        calls.run.push({ pcm, opts });
        if (runImpl) return runImpl(pcm, opts);
        return { text: '  hello\u0000\tworld\r\n ' };
      },
      dispose() {
        calls.disposed.push('session');
      },
    };
    const model = {
      capabilities: { nativeSampleRate: 16000 },
      createSession(opts) {
        calls.createSession.push(opts);
        return session;
      },
      dispose() {
        calls.disposed.push('model');
      },
    };
    const mod = {
      ModelLoadError: FakeModelLoadError,
      OutputTruncated: FakeOutputTruncated,
      TranscribeModel: {
        async load(filePath) {
          calls.load.push(filePath);
          if (loadError) throw loadError;
          return model;
        },
      },
    };
    return { mod, calls };
  }

  it('decodes in clean mode without timestamps and normalizes quiet audio', async () => {
    const { mod, calls } = fakeModule();
    const engine = await TranscribeCppRecognizerEngine.create({
      modelId: 'cohere-transcribe-2.0-nano-q4',
      type: 'cohere_transcribe_2',
      modelDir,
      modelFile: 'nano.gguf',
      language: 'fr-FR',
      numThreads: 4,
      loadModule: async () => mod,
    });

    const text = await engine.decodePcm16(pcm16Samples(400, 1000));
    expect(text).toBe('hello world');
    expect(calls.createSession).toEqual([{ nThreads: 4 }]);
    expect(calls.run).toHaveLength(1);
    expect(calls.run[0].opts).toEqual({
      language: 'fr',
      transcriptStyle: 'clean',
      timestamps: 'none',
    });
    expect(calls.run[0].pcm.length).toBe(400);
    expect(Math.max(...calls.run[0].pcm)).toBeCloseTo(0.6, 2);

    engine.free();
    expect(calls.disposed).toEqual(['session', 'model']);
  });

  it('skips segments shorter than 20 ms and drops unsupported languages to auto', async () => {
    const { mod, calls } = fakeModule();
    const engine = await TranscribeCppRecognizerEngine.create({
      modelId: 'cohere-transcribe-2.0-nano-q4',
      type: 'cohere_transcribe_2',
      modelDir,
      modelFile: 'nano.gguf',
      language: 'uk',
      loadModule: async () => mod,
    });

    expect(await engine.decodePcm16(pcm16Samples(319))).toBe('');
    expect(calls.run).toHaveLength(0);

    await engine.decodePcm16(pcm16Samples(320));
    expect(calls.run[0].opts.language).toBeUndefined();
    engine.free();
  });

  it('recovers partial text when decode hits OutputTruncated', async () => {
    const { mod } = fakeModule({
      runImpl: async () => {
        throw new FakeOutputTruncated('truncated', { text: 'partial\tresult\n' });
      },
    });
    const engine = await TranscribeCppRecognizerEngine.create({
      modelId: 'cohere-transcribe-2.0-nano-q4',
      type: 'cohere_transcribe_2',
      modelDir,
      modelFile: 'nano.gguf',
      loadModule: async () => mod,
    });

    expect(await engine.decodePcm16(pcm16Samples(400))).toBe('partial result');
    engine.free();
  });

  it('prefixes ModelLoadError with Load model so corrupt files trigger recovery', async () => {
    const { mod } = fakeModule({
      loadError: new FakeModelLoadError('invalid gguf header'),
    });
    await expect(
      TranscribeCppRecognizerEngine.create({
        modelId: 'cohere-transcribe-2.0-nano-q4',
        type: 'cohere_transcribe_2',
        modelDir,
        modelFile: 'nano.gguf',
        loadModule: async () => mod,
      }),
    ).rejects.toThrow(/^Load model: invalid gguf header$/);
  });

  it('emits committed immediately and transcript when an async engine resolves', async () => {
    let resolveDecode;
    const engine = {
      sampleRate: 16000,
      decodePcm16: () => new Promise((resolve) => {
        resolveDecode = resolve;
      }),
    };
    const session = new SherpaSegmentTranscriptionSession({ engine });
    await session.connect();

    const events = [];
    session.on('committed', () => events.push('committed'));
    session.on('transcript', ({ transcript }) => events.push(`transcript:${transcript}`));

    session.appendPcm16(pcm16Samples(400));
    const pending = session.takePendingSegment();
    expect(events).toEqual(['committed']);

    const done = session.decodeSegment(pending);
    expect(events).toEqual(['committed']);
    resolveDecode('cohere works');
    await done;
    expect(events).toEqual(['committed', 'transcript:cohere works']);
  });
});
