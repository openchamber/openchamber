
import { existsSync } from 'fs';
import path from 'path';
import { z } from 'zod';

import { loadSherpaOnnxNode } from './sherpa-loader.js';
import type { SherpaNodeModule } from './sherpa-loader.js';
import { phonemizeWithEspeak } from './espeak-phonemizer.js';
import { japaneseReadings } from './japanese-readings.js';
import { kokoroLanguage, kokoroSpeakers } from './speech-models.js';
import { kokoroPhonemes, loadKokoroLexicon, loadKokoroTokens } from './kokoro-frontend.js';

interface TtsFilePair {
  model: string;
  tokens: string;
}

export type SherpaTtsConfig<LexiconRole extends string> = {
  modelDir: string;
  numThreads?: number;
} & (
  | { type: 'vits'; files: TtsFilePair }
  | {
    type?: 'kokoro';
    multilingual?: boolean;
    files: TtsFilePair & { voices: string } & Record<LexiconRole, string>;
    lexicon?: LexiconRole[] | undefined;
  }
);

export interface SherpaTtsOptions {
  speakerId?: unknown;
  speed?: unknown;
}

interface OfflineTts {
  generate(request: {
    text: string;
    generationConfig: { phonemeCodepoints: number[][]; sid: number; speed: number };
    enableExternalBuffer: boolean;
  }): { samples?: unknown; sampleRate?: unknown } | null | undefined;
  sampleRate?: unknown;
  lang?: unknown;
  free?(): void;
}

type OfflineTtsConstructor = new (config: {
  model: ReturnType<typeof buildModelConfig> & { numThreads: number; provider: string };
  maxNumSentences: number;
}) => OfflineTts;

function hasOfflineTts(sherpa: SherpaNodeModule): sherpa is SherpaNodeModule & { OfflineTts: OfflineTtsConstructor } {
  return typeof sherpa.OfflineTts === 'function';
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && value > 0;
}

function isSpeakerId(value: unknown): value is number {
  return Number.isInteger(value);
}

function assertFileExists(filePath: string, label: string) {
  if (!existsSync(filePath)) {
    throw new Error(`Missing ${label}: ${filePath}`);
  }
}

function float32ToPcm16le(samples: Float32Array) {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i] ?? NaN));
    out[i] = Math.round(clamped * 32767);
  }
  return Buffer.from(out.buffer, out.byteOffset, out.byteLength);
}

const SILENCE_SECONDS = 0.2;

function modelFile(modelDir: string, name: string, label: string) {
  const filePath = path.join(modelDir, name);
  assertFileExists(filePath, label);
  return filePath;
}

function buildModelConfig<LexiconRole extends string>(config: SherpaTtsConfig<LexiconRole>) {
  const modelPath = modelFile(config.modelDir, config.files.model, 'TTS model');
  const tokensPath = modelFile(config.modelDir, config.files.tokens, 'TTS tokens');

  if (config.type === 'vits') {
    return { vits: { model: modelPath, tokens: tokensPath, lengthScale: 1.0 } };
  }

  const voicesPath = modelFile(config.modelDir, config.files.voices, 'TTS voices');
  return { kokoro: { model: modelPath, voices: voicesPath, tokens: tokensPath, lengthScale: 1.0 } };
}

function phonemizerFor<LexiconRole extends string>(config: SherpaTtsConfig<LexiconRole>, voice: string) {
  if (config.type === 'vits') {
    return (text: string) => phonemizeWithEspeak(text, voice);
  }
  const tokens = loadKokoroTokens(modelFile(config.modelDir, config.files.tokens, 'TTS tokens'));
  const lexicon = config.lexicon?.length
    ? loadKokoroLexicon(config.lexicon.map((key) => modelFile(config.modelDir, config.files[key], 'TTS lexicon')), tokens)
    : null;
  if (!config.multilingual) return (text: string) => kokoroPhonemes(text, voice, tokens, lexicon);
  let readings: ReturnType<typeof japaneseReadings> | undefined;
  return (text: string, speaker: number) => {
    const language = kokoroLanguage(speaker);
    if (language === 'zh') return kokoroPhonemes(text, 'en-us', tokens, lexicon);
    if (language === 'ja') {
      readings ??= japaneseReadings(config.modelDir);
      text = readings(text);
    }
    return kokoroPhonemes(text, language, tokens, null);
  };
}

export class SherpaTtsEngine<LexiconRole extends string> {
  tts: OfflineTts;
  phonemize: (text: string, speaker: number) => number[][];
  private readonly multilingual: boolean;

  constructor(config: SherpaTtsConfig<LexiconRole>) {
    const model = buildModelConfig(config);
    this.multilingual = config.type === 'kokoro' && config.multilingual === true;

    const sherpa = loadSherpaOnnxNode();
    if (!hasOfflineTts(sherpa)) {
      throw new Error('sherpa-onnx-node OfflineTts is unavailable');
    }

    this.tts = new sherpa.OfflineTts({
      model: { ...model, numThreads: config.numThreads ?? 2, provider: 'cpu' },
      maxNumSentences: 1,
    });

    const voice = z.string().min(1).safeParse(this.tts.lang);
    if (!voice.success) {
      this.free();
      throw new Error('Local TTS model names no espeak-ng voice in its metadata');
    }
    try {
      this.phonemize = phonemizerFor(config, voice.data);
    } catch (error) {
      this.free();
      throw error;
    }
  }

  synthesize(text: string, options: SherpaTtsOptions = {}) {
    const trimmed = String(text || '').trim();
    if (!trimmed) {
      throw new Error('Cannot synthesize empty text');
    }

    const requested = isSpeakerId(options.speakerId) ? options.speakerId : 0;
    const speaker = this.multilingual && !kokoroSpeakers[requested] ? 3 : requested;
    const phonemeCodepoints = this.phonemize(trimmed, speaker);
    const audio = phonemeCodepoints.length === 0 ? null : this.tts.generate({
      text: '',
      generationConfig: {
        phonemeCodepoints,
        sid: speaker,
        speed: isPositiveNumber(options.speed) ? options.speed : 1.0,
      },
      enableExternalBuffer: false,
    });

    const sampleRate =
      audio && isPositiveNumber(audio.sampleRate)
        ? audio.sampleRate
        : isPositiveNumber(this.tts.sampleRate)
          ? this.tts.sampleRate
          : 24000;

    let samples = null;
    if (!audio || (audio.samples instanceof Float32Array && audio.samples.length === 0)) {
      samples = new Float32Array(Math.round(sampleRate * SILENCE_SECONDS));
    } else if (audio.samples instanceof Float32Array) {
      samples = Float32Array.from(audio.samples);
    } else if (Array.isArray(audio.samples)) {
      samples = Float32Array.from(audio.samples);
    }
    if (!samples) {
      throw new Error('Unexpected sherpa TTS output: missing Float32 samples');
    }

    return { pcm16: float32ToPcm16le(samples), sampleRate };
  }

  free() {
    try {
      this.tts?.free?.();
    } catch {
      return;
    }
  }
}
