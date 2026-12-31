import { existsSync, readFileSync } from 'fs';
import { gunzipSync } from 'zlib';
import path from 'path';
import { z } from 'zod';

import { pcm16lePeakAbs, pcm16leToFloat32 } from '../audio.js';

export interface TinyAsrRecognizerConfig {
  modelDir: string;
  files: Record<string, string>;
  language?: string | undefined;
  beam?: number;
}

export interface TinyAsrWord {
  text: string;
  join: boolean;
}

const SAMPLE_RATE = 16000;
const DEFAULT_BEAM = 4;
const PUSH_CHUNK_SAMPLES = 80000;

type WasmFunction = (...args: number[]) => number;

const wasmModules = new Map<string, WebAssembly.Module>();
const decoder = new TextDecoder();

class TinyAsrWasm {
  readonly memory: WebAssembly.Memory;
  private readonly exports: WebAssembly.Exports;

  constructor(module: WebAssembly.Module) {
    const instance = new WebAssembly.Instance(module, {
      env: { now: () => performance.now() / 1000 },
    });
    const memory = instance.exports.memory;
    if (!(memory instanceof WebAssembly.Memory)) {
      throw new TypeError('TinyASR wasm does not export memory');
    }
    this.memory = memory;
    this.exports = instance.exports;
  }

  private function(name: string): WasmFunction {
    const fn = this.exports[name];
    if (!(fn instanceof Function)) {
      throw new TypeError(`TinyASR wasm is missing ${name}`);
    }
    // SAFETY: TinyASR's wasm C ABI takes and returns wasm32 scalars (i32/f64).
    return fn as WasmFunction;
  }

  number(name: string, ...args: number[]): number {
    return this.function(name)(...args);
  }

  void(name: string, ...args: number[]): void {
    this.function(name)(...args);
  }

  alloc(size: number): number {
    return this.number('tinyasr_alloc', size);
  }

  dealloc(pointer: number, size: number): void {
    this.void('tinyasr_dealloc', pointer, size);
  }

  putBytes(bytes: Uint8Array): number {
    const pointer = this.alloc(bytes.length);
    new Uint8Array(this.memory.buffer, pointer, bytes.length).set(bytes);
    return pointer;
  }

  putFloat32(samples: Float32Array): number {
    const pointer = this.alloc(samples.length * 4);
    new Float32Array(this.memory.buffer, pointer, samples.length).set(samples);
    return pointer;
  }

  putCString(text: string) {
    const encoded = new TextEncoder().encode(text);
    const bytes = new Uint8Array(encoded.length + 1);
    bytes.set(encoded);
    return { pointer: this.putBytes(bytes), length: bytes.length };
  }

  readCString(pointer: number): string {
    if (!pointer) return '';
    const view = new Uint8Array(this.memory.buffer);
    let end = pointer;
    while (end < view.length && view[end] !== 0) end += 1;
    return decoder.decode(view.subarray(pointer, end));
  }

  readError(pointer: number): string {
    return this.readCString(pointer).trim();
  }
}

function readModelFile(filePath: string): Buffer {
  try {
    const raw = readFileSync(filePath);
    if (raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) {
      return gunzipSync(raw);
    }
    return raw;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Load model failed: ${reason}`);
  }
}

function loadWasmModule(filePath: string): WebAssembly.Module {
  const cached = wasmModules.get(filePath);
  if (cached) return cached;
  try {
    const module = new WebAssembly.Module(readFileSync(filePath));
    wasmModules.set(filePath, module);
    return module;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Load model failed: ${reason}`);
  }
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

export function normalizeTinyAsrLanguageCode(code: string): string {
  return code.trim().toLowerCase().replace(/_/g, '-');
}

export function matchTinyAsrLanguage(languages: readonly string[], hint: string | undefined): string | undefined {
  const wanted = normalizeTinyAsrLanguageCode(String(hint ?? ''));
  if (!wanted || wanted === 'auto') return undefined;
  const exact = languages.find((language) => normalizeTinyAsrLanguageCode(language) === wanted);
  if (exact) return exact;
  const base = wanted.split('-')[0];
  return languages.find((language) => normalizeTinyAsrLanguageCode(language).split('-')[0] === base);
}

const tinyAsrWordSchema = z.object({ text: z.string(), join: z.boolean().optional() });
const tinyAsrWordsSchema = z.array(z.unknown());

export function parseTinyAsrWords(json: string): TinyAsrWord[] {
  const parsed = tinyAsrWordsSchema.safeParse(JSON.parse(json));
  if (!parsed.success) return [];
  const words: TinyAsrWord[] = [];
  for (const entry of parsed.data) {
    const word = tinyAsrWordSchema.safeParse(entry);
    if (!word.success) continue;
    words.push({ text: word.data.text, join: word.data.join === true });
  }
  return words;
}

export function joinTinyAsrWords(words: readonly TinyAsrWord[]): string {
  let text = '';
  for (const [index, word] of words.entries()) {
    if (index > 0 && !word.join) text += ' ';
    text += word.text;
  }
  return replaceC0(text.replace(/\r\n/g, '\n'), (char) => char === '\t' || char === '\n' || char === '\r' ? ' ' : '')
    .replace(/\s+/g, ' ')
    .trim();
}

export class TinyAsrOfflineRecognizerEngine {
  sampleRate: number;
  private readonly wasm: TinyAsrWasm;
  private model = 0;
  private lid = 0;
  private readonly modelDir: string;
  private readonly files: Record<string, string>;
  private readonly beam: number;
  private readonly availableLanguages: string[] = [];
  private readonly fixedLanguage: string | undefined;

  constructor(config: TinyAsrRecognizerConfig) {
    this.modelDir = config.modelDir;
    this.files = config.files;
    this.beam = config.beam && config.beam > 0 ? config.beam : DEFAULT_BEAM;
    this.sampleRate = SAMPLE_RATE;
    this.wasm = new TinyAsrWasm(loadWasmModule(this.filePath('wasm')));

    let asrPointer = 0;
    let asrSize = 0;
    let vadPointer = 0;
    let vadSize = 0;
    let errPointer = 0;
    try {
      const asr = readModelFile(this.filePath('asr'));
      const vad = readModelFile(this.filePath('vad'));
      asrSize = asr.length;
      vadSize = vad.length;
      asrPointer = this.wasm.putBytes(new Uint8Array(asr));
      vadPointer = this.wasm.putBytes(new Uint8Array(vad));
      errPointer = this.wasm.alloc(512);
      new Uint8Array(this.wasm.memory.buffer)[errPointer] = 0;
      this.model = this.wasm.number('tinyasr_load', asrPointer, asrSize, vadPointer, vadSize, errPointer, 512);
      if (!this.model) {
        throw new Error(`Load model failed: ${this.wasm.readError(errPointer) || 'invalid TinyASR model'}`);
      }
      const languageCount = this.wasm.number('tinyasr_lang_count', this.model);
      for (let index = 0; index < languageCount; index += 1) {
        const code = this.wasm.readCString(this.wasm.number('tinyasr_lang', this.model, index));
        if (code) this.availableLanguages.push(code);
      }
      if (this.availableLanguages.length === 0) {
        throw new Error('Load model failed: TinyASR model names no languages');
      }
      this.fixedLanguage = matchTinyAsrLanguage(this.availableLanguages, config.language)
        ?? (this.availableLanguages.length === 1 ? this.availableLanguages[0] : undefined);
      if (!this.fixedLanguage) {
        const lidBytes = readModelFile(this.filePath('lid'));
        const lidPointer = this.wasm.putBytes(new Uint8Array(lidBytes));
        try {
          this.lid = this.wasm.number('tinylid_load', lidPointer, lidBytes.length);
          if (!this.lid) throw new Error('Load model failed: invalid TinyASR language identification model');
          if (this.wasm.number('tinylid_set_vad', this.lid, vadPointer, vadSize) !== 0) {
            throw new Error('Load model failed: TinyASR language identification rejected the VAD model');
          }
        } finally {
          this.wasm.dealloc(lidPointer, lidBytes.length);
        }
      }
      new Uint8Array(this.wasm.memory.buffer)[errPointer] = 0;
    } catch (error) {
      this.free();
      throw error;
    } finally {
      if (asrPointer) this.wasm.dealloc(asrPointer, asrSize);
      if (vadPointer) this.wasm.dealloc(vadPointer, vadSize);
      if (errPointer) this.wasm.dealloc(errPointer, 512);
    }
  }

  private filePath(role: string): string {
    const name = this.files[role];
    if (name === undefined) {
      throw new Error(`Missing ${role}: the model names no such file`);
    }
    const filePath = path.join(this.modelDir, name);
    if (!existsSync(filePath)) {
      throw new Error(`Missing ${role}: ${filePath}`);
    }
    return filePath;
  }

  private detectLanguage(audioPointer: number, sampleCount: number): string | null {
    if (this.fixedLanguage) return this.fixedLanguage;
    if (!this.lid) return this.availableLanguages[0] ?? null;
    const candidates = this.wasm.putCString(this.availableLanguages.join(','));
    const output = this.wasm.alloc(64);
    try {
      new Uint8Array(this.wasm.memory.buffer)[output] = 0;
      const result = this.wasm.number(
        'tinylid_detect',
        this.lid,
        audioPointer,
        sampleCount,
        candidates.pointer,
        output,
        64,
        0,
      );
      if (result <= 0) return null;
      const detected = matchTinyAsrLanguage(this.availableLanguages, this.wasm.readCString(output));
      return detected ?? this.availableLanguages[0] ?? null;
    } finally {
      this.wasm.dealloc(candidates.pointer, candidates.length);
      this.wasm.dealloc(output, 64);
    }
  }

  decodePcm16(pcm16: Buffer): string {
    if (pcm16.length === 0) return '';

    const peak = pcm16lePeakAbs(pcm16);
    const peakFloat = peak / 32768;
    const targetPeak = 0.6;
    const maxGain = 50;
    const gain = peakFloat > 0 && peakFloat < targetPeak
      ? Math.min(maxGain, targetPeak / peakFloat)
      : 1;
    const samples = pcm16leToFloat32(pcm16, gain);
    const audioPointer = this.wasm.putFloat32(samples);
    try {
      const language = this.detectLanguage(audioPointer, samples.length);
      if (!language) return '';
      const languageText = this.wasm.putCString(language);
      const errPointer = this.wasm.alloc(512);
      let file = 0;
      try {
        new Uint8Array(this.wasm.memory.buffer)[errPointer] = 0;
        file = this.wasm.number('tinyasr_file_new', this.model, languageText.pointer, this.beam, errPointer, 512);
        if (!file) {
          throw new Error(`TinyASR could not start: ${this.wasm.readError(errPointer) || 'unknown error'}`);
        }
        for (let offset = 0; offset < samples.length; offset += PUSH_CHUNK_SAMPLES) {
          const count = Math.min(PUSH_CHUNK_SAMPLES, samples.length - offset);
          this.wasm.void('tinyasr_file_push', file, audioPointer + offset * 4, count);
        }
        this.wasm.void('tinyasr_file_finish', file);
        const words: TinyAsrWord[] = [];
        for (;;) {
          const resultPointer = this.wasm.number('tinyasr_file_next', file);
          if (!resultPointer) break;
          words.push(...parseTinyAsrWords(this.wasm.readCString(resultPointer)));
        }
        return joinTinyAsrWords(words);
      } finally {
        if (file) this.wasm.void('tinyasr_file_free', file);
        this.wasm.dealloc(errPointer, 512);
        this.wasm.dealloc(languageText.pointer, languageText.length);
      }
    } finally {
      this.wasm.dealloc(audioPointer, samples.length * 4);
    }
  }

  free() {
    try {
      if (this.lid) {
        this.wasm.void('tinylid_free', this.lid);
        this.lid = 0;
      }
      if (this.model) {
        this.wasm.void('tinyasr_free', this.model);
        this.model = 0;
      }
    } catch {
      return;
    }
  }
}
