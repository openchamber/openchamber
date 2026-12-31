import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { binding } from '../../../native.js';
import { appendPcmChunk, pcm16lePeakAbs, pcm16leToFloat32 } from '../audio.js';
import { resolveModelLanguage } from './model-language.js';
import { loadSherpaOnnxNode } from './sherpa-loader.js';
import type { SherpaRecognizerConfig, PendingSegment, SherpaOfflineRecognizerEngine as Contract } from '../../../../contracts/lib/dictation/local/sherpa-recognizer.js';
export type { SherpaRecognizerConfig, PendingSegment };

type Recognizer = Contract['recognizer'];
type Stream = ReturnType<Recognizer['createStream']>;
interface RecognizerOptions {
  featConfig: { sampleRate: number; featureDim: number };
  modelConfig: {
    tokens: string; modelType?: string; numThreads: number; provider: string; debug: number;
    transducer?: { encoder: string; decoder: string; joiner: string };
    whisper?: { encoder: string; decoder: string; language: string; task: string; tailPaddings: number };
    qwen3Asr?: { convFrontend: string; encoder: string; decoder: string; tokenizer: string; maxNewTokens: number; hotwords: string };
  };
  maxActivePaths: number;
  decodingMethod: string;
  hotwordsScore?: number;
}
const tokenize = binding<(word: string, tokens: Set<string>, mode: 'asr', max: number) => string[] | undefined>('speechLocal.words');
const segment = binding<(session: SherpaSegmentTranscriptionSession, action: string, callback?: typeof randomUUID | typeof appendPcmChunk, data?: Buffer | typeof Buffer) => PendingSegment | null>('speechLocal.segment');

function release(resource?: { free?(): void }) {
  try { resource?.free?.(); } catch { return; }
}
function isConstructor(value: unknown): value is new (config: RecognizerOptions) => Recognizer { return typeof value === 'function'; }

export class SherpaOfflineRecognizerEngine {
  private readonly tokens?: Set<string>;
  type: string;
  language: string;
  recognizer: Recognizer;
  sampleRate: number;

  constructor(config: SherpaRecognizerConfig) {
    this.type = config.type;
    this.language = resolveModelLanguage(config.modelId, config.type, config.language);
    const file = (role: string) => {
      const name = config.files[role];
      if (name === undefined) throw new Error(`Missing ${role}: the model names no such file`);
      const path = join(config.modelDir, name);
      if (!existsSync(path)) throw new Error(`Missing ${role}: ${path}`);
      return path;
    };
    const model = () => {
      switch (config.type) {
        case 'nemo_transducer':
          return { transducer: { encoder: file('encoder'), decoder: file('decoder'), joiner: file('joiner') }, tokens: file('tokens'), modelType: config.type };
        case 'whisper':
          return { whisper: { encoder: file('encoder'), decoder: file('decoder'), language: this.language, task: 'transcribe', tailPaddings: -1 }, tokens: file('tokens'), modelType: config.type };
        case 'qwen3_asr':
          return { qwen3Asr: { convFrontend: file('convFrontend'), encoder: file('encoder'), decoder: file('decoder'), tokenizer: file('tokenizer'), maxNewTokens: 512, hotwords: '' }, tokens: '' };
        default: throw new Error(`Unsupported local speech model type: ${config.type}`);
      }
    };
    const modelConfig = { ...model(), numThreads: config.numThreads ?? 2, provider: 'cpu', debug: 0 };
    if (config.contextual && this.type === 'nemo_transducer') {
      this.tokens = new Set(readFileSync(file('tokens'), 'utf8').split(/\r?\n/).map(line => line.split(' ')[0] ?? ''));
    }
    const { OfflineRecognizer } = loadSherpaOnnxNode();
    if (!isConstructor(OfflineRecognizer)) throw new TypeError('sherpa.OfflineRecognizer is not a constructor');
    this.recognizer = new OfflineRecognizer({
      featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig, maxActivePaths: 4,
      ...(this.tokens ? { decodingMethod: 'modified_beam_search', hotwordsScore: 1.2 } : { decodingMethod: 'greedy_search' }),
    });
    const rate = this.recognizer.config?.featConfig?.sampleRate;
    this.sampleRate = typeof rate === 'number' && rate > 0 && Number.isFinite(rate) ? rate : 16000;
  }

  createStream(vocabulary?: string) {
    const tokens = this.tokens;
    const phrases = tokens && vocabulary ? vocabulary.split(' ').filter(Boolean)
      .flatMap(term => [term, term.slice(0, 1).toUpperCase() + term.slice(1)])
      .map(word => tokenize(`▁${word}`, tokens, 'asr', word.length + 1)?.join(' ')).filter(Boolean).join('/') : '';
    return this.recognizer.createStream(phrases || undefined);
  }

  acceptWaveform(stream: Stream, sampleRate: number, samples: Float32Array) {
    if (typeof stream?.acceptWaveform !== 'function') throw new Error('Unexpected sherpa offline stream: missing acceptWaveform()');
    if (stream.acceptWaveform.length > 1) stream.acceptWaveform(sampleRate, samples);
    else stream.acceptWaveform({ sampleRate, samples });
  }

  decodePcm16(pcm16: Buffer, vocabulary?: string) {
    if (!pcm16.length) return '';
    const peak = pcm16lePeakAbs(pcm16) / 32768;
    const stream = this.createStream(vocabulary);
    try {
      if (this.type === 'qwen3_asr' && this.language) stream.setOption('language', this.language);
      this.acceptWaveform(stream, this.sampleRate, pcm16leToFloat32(pcm16, peak > 0 && peak < .6 ? Math.min(50, .6 / peak) : 1));
      this.recognizer.decode(stream);
      const result = this.recognizer.getResult(stream);
      const text = result && typeof result === 'object' && 'text' in result ? result.text : result;
      return String(text ?? '').replace(/\r\n|[\t\n\r]/g, ' ').replace(/\p{Cc}/gu, c => c.charCodeAt(0) < 32 ? '' : c).trim();
    } finally { release(stream); }
  }
  free() { release(this.recognizer); }
}

type Decoder = Pick<Contract, 'sampleRate' | 'decodePcm16'>;
export class SherpaSegmentTranscriptionSession extends EventEmitter {
  engine: Decoder;
  requiredSampleRate: number;
  connected = false;
  currentSegmentId: string | null = null;
  previousSegmentId: string | null = null;
  chunks: Buffer[] = [];
  private readonly vocabulary: string | undefined;

  constructor({ engine, vocabulary }: { engine: Decoder; vocabulary?: string | undefined }) {
    super();
    this.engine = engine;
    this.requiredSampleRate = engine.sampleRate;
    this.vocabulary = vocabulary;
  }
  async connect() { segment(this, 'connect', randomUUID); }
  appendPcm16(chunk: Buffer) { segment(this, 'append', appendPcmChunk, chunk); }
  takePendingSegment() { return segment(this, 'take', randomUUID, Buffer); }
  decodeSegment({ segmentId, pcm16 }: Pick<PendingSegment, 'segmentId' | 'pcm16'>) {
    let transcript: string;
    try { transcript = this.engine.decodePcm16(pcm16, this.vocabulary); }
    catch (error) {
      this.emit('error', error instanceof Error ? error : new Error(String(error)));
      return;
    }
    this.emit('transcript', { segmentId, transcript, isFinal: true });
  }
  commit() {
    const pending = this.takePendingSegment();
    if (pending) this.decodeSegment(pending);
  }
  clear() { segment(this, 'clear', randomUUID); }
  close() { segment(this, 'close'); }
}
