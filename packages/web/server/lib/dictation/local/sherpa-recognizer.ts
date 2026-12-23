import { EventEmitter } from 'events';
import { existsSync, readFileSync } from 'fs';
import { randomUUID } from 'crypto';
import path from 'path';

import { loadSherpaOnnxNode } from './sherpa-loader.js';
import type { SherpaNodeModule } from './sherpa-loader.js';
import { resolveModelLanguage } from './model-language.js';
import { appendPcmChunk, pcm16lePeakAbs, pcm16leToFloat32 } from '../audio.js';

interface OfflineStream {
  acceptWaveform(request: { samples: Float32Array; sampleRate: number }): void;
  acceptWaveform(sampleRate: number, samples: Float32Array): void;
  setOption(name: string, value: string): void;
  free?(): void;
}

interface OfflineRecognizer {
  config?: { featConfig?: { sampleRate?: unknown } };
  createStream(hotwords?: string): OfflineStream;
  decode(stream: OfflineStream): void;
  getResult(stream: OfflineStream): { text?: unknown } | string | null | undefined;
  free?(): void;
}

interface RecognizerConfig {
  featConfig: { sampleRate: number; featureDim: number };
  modelConfig: ReturnType<typeof buildModelSpecificConfig> & { numThreads: number; provider: string; debug: number };
  decodingMethod: string;
  maxActivePaths: number;
  hotwordsScore?: number;
}

type OfflineRecognizerConstructor = new (config: RecognizerConfig) => OfflineRecognizer;

export interface SherpaRecognizerConfig {
  contextual?: boolean;
  modelId?: string;
  type: string;
  modelDir: string;
  files: Record<string, string>;
  language?: string | undefined;
  numThreads?: number;
}

export interface PendingSegment {
  segmentId: string;
  previousSegmentId: string | null;
  pcm16: Buffer;
}

function hasOfflineRecognizer(sherpa: SherpaNodeModule): sherpa is SherpaNodeModule & { OfflineRecognizer: OfflineRecognizerConstructor } {
  return typeof sherpa.OfflineRecognizer === 'function';
}

function isPositiveFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function hasTextField(value: ReturnType<OfflineRecognizer['getResult']>): value is { text: unknown } {
  return typeof value === 'object' && value !== null && 'text' in value;
}

function replaceC0(text: string, replace: (char: string) => string) {
  let result = '';
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) >= 0x20) continue;
    result += text.slice(start, i) + replace(text.charAt(i));
    start = i + 1;
  }
  return result + text.slice(start);
}

function hasWaveformInput(stream: OfflineStream | null | undefined): stream is OfflineStream {
  return Boolean(stream) && typeof stream?.acceptWaveform === 'function';
}

function freeQuietly(resource: { free?(): void } | null | undefined) {
  try {
    resource?.free?.();
  } catch {
    return;
  }
}

function assertFileExists(filePath: string, label: string) {
  if (!existsSync(filePath)) {
    throw new Error(`Missing ${label}: ${filePath}`);
  }
}

function buildModelSpecificConfig(type: string, file: (role: string) => string, language: string) {
  switch (type) {
    case 'nemo_transducer':
      return {
        transducer: { encoder: file('encoder'), decoder: file('decoder'), joiner: file('joiner') },
        tokens: file('tokens'),
        modelType: 'nemo_transducer',
      };
    case 'whisper':
      return {
        whisper: {
          encoder: file('encoder'),
          decoder: file('decoder'),
          // external: https://github.com/k2-fsa/sherpa-onnx/blob/master/sherpa-onnx/csrc/offline-model-config.h Whisper language belongs to the recognizer config; an empty hint enables detection.
          language,
          task: 'transcribe',
          tailPaddings: -1,
        },
        tokens: file('tokens'),
        modelType: 'whisper',
      };
    case 'qwen3_asr':
      return {
        qwen3Asr: {
          convFrontend: file('convFrontend'),
          encoder: file('encoder'),
          decoder: file('decoder'),
          tokenizer: file('tokenizer'),
          maxNewTokens: 512,
          hotwords: '',
        },
        tokens: '',
      };
    default:
      throw new Error(`Unsupported local speech model type: ${type}`);
  }
}

function encodeVocabulary(tokens: Set<string>, vocabulary: string) {
  const phrases: string[] = [];
  for (const word of vocabulary.split(' ').flatMap(term => [term, term.slice(0, 1).toUpperCase() + term.slice(1)])) {
    if (!word) continue;
    let rest = `▁${word}`;
    const pieces: string[] = [];
    while (rest && pieces.length < 6) {
      let size = rest.length;
      while (size && !tokens.has(rest.slice(0, size))) size--;
      if (!size) break;
      pieces.push(rest.slice(0, size));
      rest = rest.slice(size);
    }
    if (!rest) phrases.push(pieces.join(' '));
  }
  return phrases.join('/') || undefined;
}

export class SherpaOfflineRecognizerEngine {
  private readonly tokens?: Set<string>;
  language: string;
  type: string;
  recognizer: OfflineRecognizer;
  sampleRate: number;

  constructor(config: SherpaRecognizerConfig) {
    this.language = resolveModelLanguage(config.modelId, config.type, config.language);
    this.type = config.type;
    const file = (role: string) => {
      const name = config.files[role];
      if (name === undefined) {
        throw new Error(`Missing ${role}: the model names no such file`);
      }
      const filePath = path.join(config.modelDir, name);
      assertFileExists(filePath, role);
      return filePath;
    };
    const modelConfig = {
      ...buildModelSpecificConfig(config.type, file, this.language),
      numThreads: config.numThreads ?? 2,
      provider: 'cpu',
      debug: 0,
    };

    if (config.contextual && this.type === 'nemo_transducer') {
      this.tokens = new Set(readFileSync(file('tokens'), 'utf8').split(/\r?\n/).map(line => line.split(' ')[0] ?? ''));
    }
    const sherpa = loadSherpaOnnxNode();

    const recognizerConfig: RecognizerConfig = {
      featConfig: {
        sampleRate: 16000,
        featureDim: 80,
      },
      modelConfig,
      decodingMethod: this.tokens ? 'modified_beam_search' : 'greedy_search',
      maxActivePaths: 4,
    };
    if (this.tokens) recognizerConfig.hotwordsScore = 1.2;

    if (!hasOfflineRecognizer(sherpa)) {
      throw new TypeError('sherpa.OfflineRecognizer is not a constructor');
    }
    this.recognizer = new sherpa.OfflineRecognizer(recognizerConfig);
    const sr = this.recognizer?.config?.featConfig?.sampleRate;
    this.sampleRate = isPositiveFiniteNumber(sr) ? sr : recognizerConfig.featConfig.sampleRate;
  }

  createStream(vocabulary?: string) {
    return this.recognizer.createStream(this.tokens && vocabulary ? encodeVocabulary(this.tokens, vocabulary) : undefined);
  }

  acceptWaveform(stream: OfflineStream, sampleRate: number, samples: Float32Array) {
    if (!hasWaveformInput(stream)) {
      throw new Error('Unexpected sherpa offline stream: missing acceptWaveform()');
    }
    // external: https://github.com/k2-fsa/sherpa-onnx/blob/master/scripts/node-addon-api/lib/non-streaming-asr.js The Node binding takes acceptWaveform({ samples, sampleRate }); the WASM binding uses positional arguments.
    if (stream.acceptWaveform.length <= 1) {
      stream.acceptWaveform({ samples, sampleRate });
    } else {
      stream.acceptWaveform(sampleRate, samples);
    }
  }

  decodePcm16(pcm16: Buffer, vocabulary?: string) {
    if (pcm16.length === 0) {
      return '';
    }

    const peak = pcm16lePeakAbs(pcm16);
    const peakFloat = peak / 32768.0;
    const targetPeak = 0.6;
    const maxGain = 50;
    const gain =
      peakFloat > 0 && peakFloat < targetPeak ? Math.min(maxGain, targetPeak / peakFloat) : 1;

    const stream = this.createStream(vocabulary);
    try {
      // external: https://github.com/k2-fsa/sherpa-onnx/blob/master/sherpa-onnx/csrc/offline-recognizer-qwen3-asr-impl.h Qwen3-ASR reads the language hint from each stream.
      if (this.type === 'qwen3_asr' && this.language) {
        stream.setOption('language', this.language);
      }
      const floatSamples = pcm16leToFloat32(pcm16, gain);
      this.acceptWaveform(stream, this.sampleRate, floatSamples);
      this.recognizer.decode(stream);
      const result = this.recognizer.getResult(stream);
      const text = hasTextField(result) ? result.text : result;
      const lines = String(text ?? '').replace(/\r\n/g, '\n');
      return replaceC0(lines, (char) => char === '\t' || char === '\n' || char === '\r' ? ' ' : '').trim();
    } finally {
      freeQuietly(stream);
    }
  }

  free() {
    freeQuietly(this.recognizer);
  }
}

export class SherpaSegmentTranscriptionSession extends EventEmitter {
  engine: Pick<SherpaOfflineRecognizerEngine, 'sampleRate' | 'decodePcm16'>;
  requiredSampleRate: number;
  connected: boolean;
  currentSegmentId: string | null;
  previousSegmentId: string | null;
  private chunks: Buffer[] = [];
  private readonly vocabulary: string | undefined;

  constructor({ engine, vocabulary }: { engine: Pick<SherpaOfflineRecognizerEngine, 'sampleRate' | 'decodePcm16'>; vocabulary?: string | undefined }) {
    super();
    this.vocabulary = vocabulary;
    this.engine = engine;
    this.requiredSampleRate = engine.sampleRate;
    this.connected = false;
    this.currentSegmentId = null;
    this.previousSegmentId = null;
  }

  async connect() {
    if (this.connected) {
      return;
    }
    this.currentSegmentId = randomUUID();
    this.connected = true;
  }

  appendPcm16(chunk: Buffer) {
    if (!this.connected || !this.currentSegmentId) {
      this.emit('error', new Error('Sherpa transcription session not connected'));
      return;
    }
    appendPcmChunk(this.chunks, chunk);
  }

  takePendingSegment(): PendingSegment | null {
    if (!this.connected || !this.currentSegmentId) {
      this.emit('error', new Error('Sherpa transcription session not connected'));
      return null;
    }
    const segmentId = this.currentSegmentId;
    const previousSegmentId = this.previousSegmentId;
    const [first] = this.chunks;
    const pcm16 = first && this.chunks.length === 1 ? first : Buffer.concat(this.chunks);

    this.previousSegmentId = segmentId;
    this.currentSegmentId = randomUUID();
    this.chunks = [];

    this.emit('committed', { segmentId, previousSegmentId });

    if (pcm16.length === 0) {
      return null;
    }
    return { segmentId, previousSegmentId, pcm16 };
  }

  decodeSegment(pending: Pick<PendingSegment, 'segmentId' | 'pcm16'>) {
    let transcript: string;
    try {
      transcript = this.engine.decodePcm16(pending.pcm16, this.vocabulary);
    } catch (err) {
      this.emit('error', err instanceof Error ? err : new Error(String(err)));
      return;
    }
    this.emit('transcript', { segmentId: pending.segmentId, transcript, isFinal: true });
  }

  commit() {
    const pending = this.takePendingSegment();
    if (pending) {
      this.decodeSegment(pending);
    }
  }

  clear() {
    if (!this.connected) {
      return;
    }
    this.chunks = [];
    this.currentSegmentId = randomUUID();
  }

  close() {
    this.connected = false;
    this.currentSegmentId = null;
    this.chunks = [];
  }
}
