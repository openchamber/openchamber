import { existsSync } from 'fs';
import path from 'path';
import type { Session, SessionOptions, TranscribeModel, TranscribeOptions } from 'transcribe-cpp';

import { pcm16lePeakAbs, pcm16leToFloat32 } from '../audio.js';
import { resolveModelLanguage } from './model-language.js';
import { sanitizeTranscriptText } from './sherpa-recognizer.js';
import { loadTranscribeCppModule } from './transcribe-cpp-loader.js';
import type { TranscribeCppModule } from './transcribe-cpp-loader.js';

const DEFAULT_SAMPLE_RATE = 16000;
const MIN_COHERE_PCM16_BYTES = 320 * 2;

export interface TranscribeCppRecognizerConfig {
  modelId?: string;
  type: string;
  modelDir: string;
  modelFile: string;
  language?: string | undefined;
  numThreads?: number;
  loadModule?: () => Promise<TranscribeCppModule>;
}

function isPositiveFiniteNumber(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value > 0;
}

function disposeQuietly(resource: { dispose(): void } | null | undefined) {
  try {
    resource?.dispose();
  } catch {
    return;
  }
}

export class TranscribeCppRecognizerEngine {
  language: string;
  type: string;
  sampleRate: number;
  model: TranscribeModel;
  session: Session;
  OutputTruncated: TranscribeCppModule['OutputTruncated'];

  private constructor(params: {
    language: string;
    type: string;
    sampleRate: number;
    model: TranscribeModel;
    session: Session;
    OutputTruncated: TranscribeCppModule['OutputTruncated'];
  }) {
    this.language = params.language;
    this.type = params.type;
    this.sampleRate = params.sampleRate;
    this.model = params.model;
    this.session = params.session;
    this.OutputTruncated = params.OutputTruncated;
  }

  static async create(config: TranscribeCppRecognizerConfig) {
    const modelPath = path.join(config.modelDir, config.modelFile);
    if (!existsSync(modelPath)) {
      throw new Error(`Missing model: ${modelPath}`);
    }

    const language = resolveModelLanguage(config.modelId, config.type, config.language);
    const mod = await (config.loadModule ?? loadTranscribeCppModule)();

    let model: TranscribeModel;
    try {
      model = await mod.TranscribeModel.load(modelPath);
    } catch (error) {
      if (error instanceof mod.ModelLoadError) {
        throw new Error(`Load model: ${error.message}`);
      }
      throw error;
    }

    let session: Session;
    try {
      const sessionOptions: SessionOptions = {};
      if (config.numThreads && config.numThreads > 0) {
        sessionOptions.nThreads = config.numThreads;
      }
      session = model.createSession(sessionOptions);
    } catch (error) {
      disposeQuietly(model);
      throw error;
    }

    const nativeRate = model.capabilities.nativeSampleRate;
    const sampleRate = isPositiveFiniteNumber(nativeRate) ? nativeRate : DEFAULT_SAMPLE_RATE;

    return new TranscribeCppRecognizerEngine({
      language,
      type: config.type,
      sampleRate,
      model,
      session,
      OutputTruncated: mod.OutputTruncated,
    });
  }

  async decodePcm16(pcm16: Buffer) {
    if (pcm16.length < MIN_COHERE_PCM16_BYTES) {
      return '';
    }

    const peak = pcm16lePeakAbs(pcm16);
    const peakFloat = peak / 32768.0;
    const targetPeak = 0.6;
    const maxGain = 50;
    const gain =
      peakFloat > 0 && peakFloat < targetPeak ? Math.min(maxGain, targetPeak / peakFloat) : 1;

    const floatSamples = pcm16leToFloat32(pcm16, gain);
    try {
      const runOptions: TranscribeOptions = {
        transcriptStyle: 'clean',
        timestamps: 'none',
      };
      if (this.language) {
        runOptions.language = this.language;
      }
      const result = await this.session.run(floatSamples, runOptions);
      return sanitizeTranscriptText(result.text);
    } catch (error) {
      if (error instanceof this.OutputTruncated && error.partialResult) {
        return sanitizeTranscriptText(error.partialResult.text);
      }
      throw error;
    }
  }

  free() {
    disposeQuietly(this.session);
    disposeQuietly(this.model);
  }
}
