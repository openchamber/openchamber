import { speechAssets } from './speech-assets.js';
import type { LocalModelCatalog } from './model-catalog.js';

// external: https://github.com/k2-fsa/sherpa-onnx/blob/master/scripts/kokoro/v1.0/generate_voices_bin.py
// These indices address the pinned speaker bank. Santa was appended after the Chinese voices.
export const kokoroSpeakers = [
  'af_alloy', 'af_aoede', 'af_bella', 'af_heart', 'af_jessica', 'af_kore', 'af_nicole', 'af_nova', 'af_river', 'af_sarah', 'af_sky',
  'am_adam', 'am_echo', 'am_eric', 'am_fenrir', 'am_liam', 'am_michael', 'am_onyx', 'am_puck', 'am_santa',
  'bf_alice', 'bf_emma', 'bf_isabella', 'bf_lily', 'bm_daniel', 'bm_fable', 'bm_george', 'bm_lewis',
  'ef_dora', 'em_alex', 'ff_siwis', 'hf_alpha', 'hf_beta', 'hm_omega', 'hm_psi', 'if_sara', 'im_nicola',
  'jf_alpha', 'jf_gongitsune', 'jf_nezumi', 'jf_tebukuro', 'jm_kumo', 'pf_dora', 'pm_alex', 'pm_santa',
  'zf_xiaobei', 'zf_xiaoni', 'zf_xiaoxiao', 'zf_xiaoyi', 'zm_yunjian', 'zm_yunxi', 'zm_yunxia', 'zm_yunyang', 'em_santa',
];
const languages = new Map(Object.entries({ a: 'en-us', b: 'en', e: 'es', f: 'fr', h: 'hi', i: 'it', j: 'ja', p: 'pt-br', z: 'zh' }));
export function kokoroLanguage(speaker: number) {
  return languages.get(kokoroSpeakers[speaker]?.charAt(0) ?? '') ?? 'en-us';
}

export const qwenLanguages = new Map(Object.entries({
  en: 'english', de: 'german', fr: 'french', es: 'spanish', it: 'italian', pt: 'portuguese',
  ru: 'russian', ja: 'japanese', ko: 'korean', zh: 'chinese',
}));
const python = process.platform === 'win32' ? 'python/python.exe' : 'python/bin/python3.11';
function filesOf(group: keyof typeof speechAssets) {
  return Object.fromEntries(Object.keys(speechAssets[group]).filter(name => !name.endsWith('.whl')).map(name => [name, name]));
}
export function speechModels(backend: 'mlx' | 'onnx'): LocalModelCatalog {
  const qwen = backend === 'mlx' ? 'qwenMlx' : 'qwenOnnx';
  return {
    'kokoro-v1_0': {
      type: 'kokoro', bundle: 'kokoro', extractedDir: 'kokoro-v1_0',
      description: 'Kokoro 1.0', speakers: kokoroSpeakers,
      languages: ['en', 'es', 'fr', 'hi', 'it', 'ja', 'pt', 'zh'],
      defaultSpeakerByLanguage: { en: 3, es: 28, fr: 30, hi: 31, it: 35, ja: 37, pt: 42, zh: 47 },
      files: { ...filesOf('kokoro'), model: 'model.onnx', tokens: 'tokens.txt', voices: 'voices.bin', chinese: 'lexicon-zh.txt' },
      lexicon: ['chinese'],
    },
    'supertonic-3': {
      type: 'supertonic', bundle: 'supertonic', extractedDir: `supertonic-3-${process.platform}-${process.arch}`,
      description: 'Supertonic 3 · OpenRAIL-M', speakers: ['F1', 'F2', 'F3', 'F4', 'F5', 'M1', 'M2', 'M3', 'M4', 'M5'],
      languages: 'en ko ja ar bg cs da de el es et fi fr hi hr hu id it lt lv nl pl pt ro ru sk sl sv tr uk vi'.split(' '),
      files: { ...filesOf('supertonic'), python, model: 'onnx/vector_estimator.onnx', runtime: 'runtime/supertonic/core.py' },
    },
    'qwen3-tts-0.6b': {
      type: 'qwen', bundle: qwen, extractedDir: `qwen3-tts-0.6b-${process.platform}-${process.arch}-${backend}`,
      description: `Qwen3-TTS 0.6B · ${backend.toUpperCase()} · 4-bit`,
      speakers: ['Ryan', 'Aiden', 'Vivian', 'Serena', 'Uncle_Fu', 'Dylan', 'Eric', 'Ono_Anna', 'Sohee'],
      languages: [...qwenLanguages.keys()],
      files: { ...filesOf(qwen), python, model: backend === 'mlx' ? 'model.safetensors' : 'cpu_int4/talker_cache.onnx',
        runtime: backend === 'mlx' ? 'runtime/mlx_audio/tts/utils.py' : 'runtime/tokenizers/__init__.py' },
    },
  };
}
