import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCAL_STT_MODEL,
  DEFAULT_LOCAL_TTS_MODEL,
  LOCAL_STT_MODEL_CATALOG,
  LOCAL_TTS_MODEL_CATALOG,
  RETIRED_LOCAL_MODEL_DIRS,
  getLocalSttModelSpec,
  getLocalTtsDefaultSpeaker,
  holosBackend,
  isLocalModelId,
  isLocalSttModelId,
  isLocalTtsModelId,
  resolveLocalTtsModelForLanguage,
} from './model-catalog.js';

describe('local STT catalog', () => {
  it('accepts only string ids owned by either catalog', () => {
    for (const guard of [isLocalModelId, isLocalSttModelId, isLocalTtsModelId]) {
      for (const id of [undefined, null, 0, {}, 'constructor', 'toString', '__proto__']) {
        expect(guard(id)).toBe(false);
      }
    }
    expect(isLocalSttModelId(DEFAULT_LOCAL_STT_MODEL)).toBe(true);
    expect(isLocalTtsModelId(DEFAULT_LOCAL_TTS_MODEL)).toBe(true);
    expect(isLocalModelId(DEFAULT_LOCAL_STT_MODEL)).toBe(true);
    expect(isLocalModelId(DEFAULT_LOCAL_TTS_MODEL)).toBe(true);
  });

  // The files the recognizer engine reads for each model type.
  const filesByType = {
    nemo_transducer: ['encoder', 'decoder', 'joiner', 'tokens'],
    whisper: ['encoder', 'decoder', 'tokens'],
    qwen3_asr: ['convFrontend', 'encoder', 'decoder', 'tokenizer'],
    tinyasr: ['asr', 'vad', 'lid', 'wasm'],
  };

  it('every entry has the files its model type loads', () => {
    for (const [id, spec] of Object.entries(LOCAL_STT_MODEL_CATALOG)) {
      expect(Object.keys(spec.files).sort(), id).toEqual([...filesByType[spec.type]].sort());
      if ('filesUrl' in spec) {
        if (spec.type === 'tinyasr') {
          expect(spec.filesUrl, id).toMatch(/^https:\/\/huggingface\.co\/TelegramMessenger\/TinyASR\/resolve\/[a-f0-9]{40}\/models\/$/);
          expect(spec.languages?.length, id).toBeGreaterThan(0);
          expect(spec.description, id).toContain('TinyASR');
        } else {
          expect(spec.filesUrl).toMatch(/^https:\/\/huggingface\.co\/byte24\/parakeet-tdt-0\.6b-v3-uk-int8-sherpa\/resolve\/[a-f0-9]{40}\/$/);
        }
        expect(Object.keys(spec.downloads).sort()).toEqual(Object.values(spec.files).sort());
        for (const file of Object.values(spec.downloads)) {
          expect(file.sha256).toMatch(/^[a-f0-9]{64}$/);
          expect(file.bytes).toBeGreaterThan(0);
        }
        continue;
      }
      expect(spec.archiveUrl, id).toMatch(/^https:\/\/github\.com\/(k2-fsa\/sherpa-onnx|openchamber\/openchamber)\/releases\/download\/asr-models\//);
    }
  });

  it('pins the TinyASR runtime and model revision per language pack', () => {
    const packs = Object.entries(LOCAL_STT_MODEL_CATALOG).filter(([, spec]) => spec.type === 'tinyasr');
    expect(packs.length).toBeGreaterThan(0);
    for (const [id, spec] of packs) {
      expect(id).toMatch(/^tinyasr-/);
      expect(spec.files.asr, id).toMatch(/\.tzf\.gz$/);
      expect(spec.downloads['tinyasr.wasm'].url, id).toMatch(/^https:\/\/raw\.githubusercontent\.com\/dkaraush\/tinyasr\/[a-f0-9]{40}\/web\/tinyasr\.wasm$/);
      expect('url' in spec.downloads[spec.files.asr], id).toBe(false);
    }
  });

  it('never deletes the directory of a model it still offers', () => {
    const offered = [...Object.values(LOCAL_STT_MODEL_CATALOG), ...Object.values(LOCAL_TTS_MODEL_CATALOG)]
      .map((spec) => spec.extractedDir);
    for (const dir of RETIRED_LOCAL_MODEL_DIRS) {
      expect(offered).not.toContain(dir);
    }
  });
});

describe('local TTS catalog', () => {
  it('requires macOS 14 and Apple Silicon for the MLX wheels', () => {
    expect(holosBackend('darwin', 'arm64', '22.6.0')).toBe('onnx');
    expect(holosBackend('darwin', 'arm64', '23.0.0')).toBe('mlx');
    expect(holosBackend('darwin', 'x64', '23.0.0')).toBe('onnx');
    expect(holosBackend('linux', 'arm64', '6.1')).toBe('onnx');
  });
  it('keeps the selected model when it speaks the language', () => {
    expect(resolveLocalTtsModelForLanguage('en', DEFAULT_LOCAL_TTS_MODEL)).toBe(DEFAULT_LOCAL_TTS_MODEL);
    expect(resolveLocalTtsModelForLanguage('zh', 'kokoro-multi-lang-v1_1')).toBe('kokoro-multi-lang-v1_1');
    for (const name of ['tetiana', 'mykyta', 'oleksa']) {
      const id = `piper-uk_UA-${name}-high`;
      expect(resolveLocalTtsModelForLanguage('uk', id)).toBe(id);
    }
  });

  it('picks a catalog model for a language the selected model lacks', () => {
    expect(resolveLocalTtsModelForLanguage('uk', DEFAULT_LOCAL_TTS_MODEL)).toBe('holos-uk-v1');
    expect(resolveLocalTtsModelForLanguage('zh', DEFAULT_LOCAL_TTS_MODEL)).toBe('kokoro-v1_0');
    expect(resolveLocalTtsModelForLanguage('de', DEFAULT_LOCAL_TTS_MODEL)).toBe('supertonic-3');
    expect(resolveLocalTtsModelForLanguage('ja', 'holos-uk-v1')).toBe('kokoro-v1_0');
    expect(resolveLocalTtsModelForLanguage('de', 'qwen3-tts-0.6b')).toBe('qwen3-tts-0.6b');
  });

  it('returns null for a language no model covers', () => {
    expect(resolveLocalTtsModelForLanguage('xx', DEFAULT_LOCAL_TTS_MODEL)).toBeNull();
  });

  it('gives Chinese a Chinese speaker on the multi-language Kokoro', () => {
    expect(getLocalTtsDefaultSpeaker('kokoro-multi-lang-v1_1', 'zh')).toBe(3);
    expect(getLocalTtsDefaultSpeaker('kokoro-multi-lang-v1_1', 'en')).toBe(0);
    expect(getLocalTtsDefaultSpeaker('piper-uk_UA-lada-x_low', 'uk')).toBeUndefined();
    expect(getLocalTtsDefaultSpeaker('kokoro-multi-lang-v1_1', 'constructor')).toBeUndefined();
  });

  it('every TTS entry declares its languages and installable files', () => {
    for (const [id, spec] of Object.entries(LOCAL_TTS_MODEL_CATALOG)) {
      expect(spec.languages.length, id).toBeGreaterThan(0);
      if ('bundle' in spec) {
        expect(new Set(spec.speakers).size).toBe(({kokoro: 54, supertonic: 10, qwenMlx: 9, qwenOnnx: 9})[spec.bundle]);
        for (const speaker of Object.values(spec.defaultSpeakerByLanguage ?? {})) expect(spec.speakers[speaker]).toBeTruthy();
      } else if ('backend' in spec) {
        expect(['mlx', 'onnx']).toContain(spec.backend);
        expect(spec.files.voices).toBe('voices.npz');
      } else if ('piperUrl' in spec) {
        expect(spec.piperUrl, id).toMatch(/^https:\/\/huggingface\.co\/rhasspy\/piper-voices\/resolve\/[a-f0-9]{40}\/uk\/uk_UA\//);
        expect(spec.piperUrl, id).toMatch(/\.onnx$/);
        expect(spec.modelSha256, id).toMatch(/^[a-f0-9]{64}$/);
        expect(spec.configSha256, id).toMatch(/^[a-f0-9]{64}$/);
      } else {
        expect(spec.archiveUrl, id).toMatch(/^https:\/\/github\.com\/k2-fsa\/sherpa-onnx\/releases\/download\/tts-models\//);
      }
      const resolved = getLocalSttModelSpec(id);
      expect(resolved.requiredFiles, id).toContain(spec.files.model);
      for (const key of spec.lexicon ?? []) {
        expect(spec.files[key], `${id} lexicon ${key}`).toBeTruthy();
      }
    }
  });
});
