import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { binding } from '../../../native.js';
import { loadSherpaOnnxNode } from './sherpa-loader.js';
import { phonemizeWithEspeak } from './espeak-phonemizer.js';
import { japaneseReadings } from './japanese-readings.js';
import { kokoroLanguage, kokoroSpeakers } from './speech-models.js';
import { kokoroPhonemes, loadKokoroLexicon, loadKokoroTokens } from './kokoro-frontend.js';
import type { SherpaTtsConfig, SherpaTtsOptions, SherpaTtsEngine as Contract } from '../../../../contracts/lib/dictation/local/sherpa-tts.js';
export type { SherpaTtsConfig, SherpaTtsOptions };

type Engine = Contract<string>['tts'];
interface VoiceFiles { model: string; tokens: string; lengthScale: number }
interface EngineOptions {
  model: { vits?: VoiceFiles; kokoro?: VoiceFiles & { voices: string }; numThreads: number; provider: string };
  maxNumSentences: number;
}
const convert = binding<(samples: Float32Array, pcm: Int16Array, shift: undefined) => void>('speechLocal.pcm');
function positive(n: unknown): n is number { return typeof n === 'number' && n > 0; }
function constructorOf(value: unknown): value is new (config: EngineOptions) => Engine { return typeof value === 'function'; }

export class SherpaTtsEngine<Role extends string> {
  tts: Engine;
  phonemize: Contract<string>['phonemize'];
  private readonly multilingual: boolean;

  constructor(config: SherpaTtsConfig<Role>) {
    const file = (name: string, role: string) => {
      const path = join(config.modelDir, name);
      if (!existsSync(path)) throw new Error(`Missing TTS ${role}: ${path}`);
      return path;
    };
    const model = file(config.files.model, 'model');
    const tokens = file(config.files.tokens, 'tokens');
    const choice = config.type === 'vits' ? { vits: { model, tokens, lengthScale: 1 } }
      : { kokoro: { model, voices: file(config.files.voices, 'voices'), tokens, lengthScale: 1 } };
    const { OfflineTts } = loadSherpaOnnxNode();
    if (!constructorOf(OfflineTts)) throw new Error('sherpa-onnx-node OfflineTts is unavailable');
    this.multilingual = config.type === 'kokoro' && config.multilingual === true;
    this.tts = new OfflineTts({ model: { ...choice, numThreads: config.numThreads ?? 2, provider: 'cpu' }, maxNumSentences: 1 });
    try {
      const voice = this.tts.lang;
      if (!voice || typeof voice !== 'string') throw new Error('Local TTS model names no espeak-ng voice in its metadata');
      if (config.type === 'vits') {
        this.phonemize = text => phonemizeWithEspeak(text, voice);
        return;
      }
      const alphabet = loadKokoroTokens(tokens);
      const dictionary = config.lexicon?.length
        ? loadKokoroLexicon(config.lexicon.map(key => file(config.files[key], 'lexicon')), alphabet) : null;
      let readings: ReturnType<typeof japaneseReadings> | undefined;
      this.phonemize = (text, speaker) => {
        if (!config.multilingual) return kokoroPhonemes(text, voice, alphabet, dictionary);
        const language = kokoroLanguage(speaker);
        if (language === 'zh') return kokoroPhonemes(text, 'en-us', alphabet, dictionary);
        if (language === 'ja') text = (readings ??= japaneseReadings(config.modelDir))(text);
        return kokoroPhonemes(text, language, alphabet, null);
      };
    } catch (error) {
      this.free();
      throw error;
    }
  }

  synthesize(text: string, { speakerId, speed }: SherpaTtsOptions = {}) {
    const phrase = String(text || '').trim();
    if (!phrase) throw new Error('Cannot synthesize empty text');
    const index = typeof speakerId === 'number' && Number.isInteger(speakerId) ? speakerId : 0;
    const sid = this.multilingual && !kokoroSpeakers[index] ? 3 : index;
    const phonemeCodepoints = this.phonemize(phrase, sid);
    const result = phonemeCodepoints.length ? this.tts.generate({
      text: '', generationConfig: { phonemeCodepoints, sid, speed: positive(speed) ? speed : 1 }, enableExternalBuffer: false,
    }) : null;
    const sampleRate = positive(result?.sampleRate) ? result.sampleRate : positive(this.tts.sampleRate) ? this.tts.sampleRate : 24000;
    const samples = result?.samples;
    if (!result || (samples instanceof Float32Array && !samples.length)) {
      return { sampleRate, pcm16: Buffer.alloc(Math.round(sampleRate * .2) * 2) };
    }
    if (!(samples instanceof Float32Array) && !Array.isArray(samples)) throw new Error('Unexpected sherpa TTS output: missing Float32 samples');
    const output = new Int16Array(samples.length);
    convert(Float32Array.from(samples), output, undefined);
    return { sampleRate, pcm16: Buffer.from(output.buffer) };
  }

  free() {
    try { this.tts?.free?.(); } catch { return; }
  }
}
