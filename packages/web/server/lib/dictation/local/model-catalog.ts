
import path from 'path';
import { release } from 'node:os';
import { speechModels } from './speech-models.js';

export type LocalModelCatalogEntry = {
  type: 'nemo_transducer' | 'whisper' | 'qwen3_asr' | 'kokoro' | 'vits' | 'holos' | 'supertonic' | 'qwen';
  speakers?: string[];
  extractedDir: string;
  replacesDirs?: string[];
  files: Record<string, string>;
  description: string;
  languages?: string[];
  defaultSpeakerByLanguage?: Record<string, number>;
  lexicon?: string[];
} & (
  | { archiveUrl: string; archiveSha256: string }
  | { type: 'holos'; backend: 'mlx' | 'onnx' }
  | { bundle: 'kokoro' | 'supertonic' | 'qwenMlx' | 'qwenOnnx'; speakers: string[] }
  | { filesUrl: string; downloads: Record<string, { bytes: number; sha256: string }> }
  | { type: 'vits'; piperUrl: string; modelSha256: string; configSha256: string; files: { model: string; tokens: string } }
);

export interface LocalModelCatalog {
  [modelId: string]: LocalModelCatalogEntry;
}

export const LOCAL_STT_MODEL_CATALOG: LocalModelCatalog = {
  'parakeet-tdt-0.6b-v2-int8': {
    type: 'nemo_transducer',
    archiveUrl:
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8.tar.bz2',
      archiveSha256: '32138e576b4f074155bb3c51f3a7c242c741948b5fce2c6e670cfbf43ccd4775',
    extractedDir: 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8',
    files: {
      encoder: 'encoder.int8.onnx',
      decoder: 'decoder.int8.onnx',
      joiner: 'joiner.int8.onnx',
      tokens: 'tokens.txt',
    },
    description: 'NVIDIA Parakeet TDT v2 (English)',
  },
  'parakeet-tdt-0.6b-v3-int8': {
    type: 'nemo_transducer',
    archiveUrl:
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2',
      archiveSha256: '45894326b0394a80b928be7f80dad937e94275acd0ebbd8de356c95f4d539f9d',
    extractedDir: 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8',
    files: {
      encoder: 'encoder.int8.onnx',
      decoder: 'decoder.int8.onnx',
      joiner: 'joiner.int8.onnx',
      tokens: 'tokens.txt',
    },
    description: 'NVIDIA Parakeet TDT v3 (25 European languages, auto-detected)',
  },
  'parakeet-ultra-int8': {
    type: 'nemo_transducer',
    archiveUrl:
      'https://github.com/openchamber/openchamber/releases/download/asr-models/sherpa-onnx-nemo-parakeet-ultra-int8-2026-12-09.tar.bz2',
    archiveSha256: 'f129b5c67c9c601f7c10d6456717fbdff3f38ec026129ba39c840abe02fef99e',
    extractedDir: 'sherpa-onnx-nemo-parakeet-ultra-int8-2026-12-09',
    replacesDirs: ['sherpa-onnx-nemo-parakeet-ultra-int8'],
    files: {
      encoder: 'encoder.int8.onnx',
      decoder: 'decoder.int8.onnx',
      joiner: 'joiner.int8.onnx',
      tokens: 'tokens.txt',
    },
    description: 'Moondream Parakeet Ultra (25 European languages, auto-detected)',
  },
  'parakeet-uk-v3-int8': {
    type: 'nemo_transducer',
    description: 'Parakeet Ukrainian v3 by Yurii Ihnatov (Ukrainian and English)',
    extractedDir: 'sherpa-onnx-parakeet-uk-v3-int8-8edc8db7',
    filesUrl: 'https://huggingface.co/byte24/parakeet-tdt-0.6b-v3-uk-int8-sherpa/resolve/8edc8db756eda3cdb15093b86241d6eb6e1bf690/',
    files: {
      encoder: 'encoder.int8.onnx',
      decoder: 'decoder.int8.onnx',
      joiner: 'joiner.int8.onnx',
      tokens: 'tokens.txt',
    },
    downloads: {
      'tokens.txt': { bytes: 93939, sha256: 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d' },
      'decoder.int8.onnx': { bytes: 11845274, sha256: '46427cd2a708c9982492b286464738980f124eff78003d88e24025b63229ab0d' },
      'joiner.int8.onnx': { bytes: 6355277, sha256: 'cbaf41a8d824cfa6c33d9db30a3765408b81fbc4b1e6a89967e5e9c1e203277e' },
      'encoder.int8.onnx': { bytes: 652836023, sha256: 'e0ee98f1a7dcd862f8ad124a7483ebd3fb97ed26f7d7705ec8e37fcfae955128' },
    },
  },
  'whisper-large-v3-turbo-int8': {
    type: 'whisper',
    archiveUrl:
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-turbo.tar.bz2',
      archiveSha256: 'b11acbbcd660b44a8e0df33724feb5aaa709cf65668f2823d59f656312544f22',
    extractedDir: 'sherpa-onnx-whisper-turbo',
    files: {
      encoder: 'turbo-encoder.int8.onnx',
      decoder: 'turbo-decoder.int8.onnx',
      tokens: 'turbo-tokens.txt',
    },
    description: 'OpenAI Whisper large-v3 turbo (99 languages, auto-detected)',
  },
  'qwen3-asr-0.6b-int8': {
    type: 'qwen3_asr',
    archiveUrl:
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25.tar.bz2',
      archiveSha256: '393f8a14e2f5fb96746aaab342997a40641001fbd5bf9592a080a8329178ee96',
    extractedDir: 'sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25',
    files: {
      convFrontend: 'conv_frontend.onnx',
      encoder: 'encoder.int8.onnx',
      decoder: 'decoder.int8.onnx',
      tokenizer: 'tokenizer',
    },
    description: 'Qwen3-ASR 0.6B (30 languages, auto-detected)',
  },
  'whisper-tiny-int8': {
    type: 'whisper',
    archiveUrl:
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-tiny.tar.bz2',
      archiveSha256: 'c46116994e539aa165266d96b325252728429c12535eb9d8b6a2b10f129e66b1',
    extractedDir: 'sherpa-onnx-whisper-tiny',
    files: {
      encoder: 'tiny-encoder.int8.onnx',
      decoder: 'tiny-decoder.int8.onnx',
      tokens: 'tiny-tokens.txt',
    },
    description: 'OpenAI Whisper tiny (multilingual, fastest and lightest)',
  },
};

function ukrainianPiper(name: string, modelSha256: string, configSha256: string): LocalModelCatalogEntry {
  const revision = '614fc090ceb399b07c52e6c9e4c8cc6523a44b9f';
  const speaker = name.toLowerCase();
  const stem = `uk_UA-${speaker}-high`;
  return {
    type: 'vits',
    languages: ['uk'],
    piperUrl: `https://huggingface.co/rhasspy/piper-voices/resolve/${revision}/uk/uk_UA/${speaker}/high/${stem}.onnx`,
    modelSha256,
    configSha256,
    extractedDir: `vits-piper-${stem}`,
    files: { model: `${stem}.onnx`, tokens: 'tokens.txt' },
    description: `Piper ${name} (Ukrainian, high)`,
  };
}

export function holosBackend(platform: string, arch: string, kernel: string) {
  return platform === 'darwin' && arch === 'arm64' && Number.parseInt(kernel, 10) >= 23 ? 'mlx' : 'onnx';
}

const backend = holosBackend(process.platform, process.arch, release());
export const LOCAL_TTS_MODEL_CATALOG: LocalModelCatalog = {
  ...speechModels(backend),
  'kokoro-en-v0_19': {
    type: 'kokoro',
    languages: ['en'],
    archiveUrl:
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-en-v0_19.tar.bz2',
      archiveSha256: '912804855a04745fa77a30be545b3f9a5d15c4d66db00b88cbcd4921df605ac7',
    extractedDir: 'kokoro-en-v0_19',
    files: {
      model: 'model.onnx',
      voices: 'voices.bin',
      tokens: 'tokens.txt',
      espeakData: 'espeak-ng-data',
    },
    description: 'Kokoro TTS (English, natural voices)',
  },
  'kokoro-multi-lang-v1_1': {
    type: 'kokoro',
    languages: ['zh', 'en'],
    defaultSpeakerByLanguage: { en: 0, zh: 3 },
    archiveUrl:
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-multi-lang-v1_1.tar.bz2',
      archiveSha256: '6875844c082121da6e448dcb1e7f22f579042589e48611907a7d4913e88bed62',
    extractedDir: 'kokoro-multi-lang-v1_1',
    files: {
      model: 'model.onnx',
      voices: 'voices.bin',
      tokens: 'tokens.txt',
      espeakData: 'espeak-ng-data',
      lexiconEnglish: 'lexicon-us-en.txt',
      lexiconChinese: 'lexicon-zh.txt',
    },
    lexicon: ['lexiconEnglish', 'lexiconChinese'],
    description: 'Kokoro TTS (Chinese and English, 103 voices)',
  },
  'holos-uk-v1': {
    type: 'holos',
    backend,
    languages: ['uk'],
    extractedDir: `holos-uk-v1-${process.platform}-${process.arch}-${backend}`,
    description: 'HolosTTS (Українська · Тетяна, Микита, Олекса)',
    files: {
      ...(backend === 'mlx'
        ? { model: 'model.safetensors', config: 'config.json' }
        : { model: 'encoder.onnx', config: 'holos_onnx.json', decoder: 'decoder.onnx', source: 'source.onnx', prosody: 'prosody.onnx' }),
      python: process.platform === 'win32' ? 'python/python.exe' : 'python/bin/python3.11',
      dictionary: 'stress.trie',
      ipa: 'ipa_uk.py',
      voices: 'voices.npz',
    },
  },
  'piper-uk_UA-lada-x_low': {
    type: 'vits',
    languages: ['uk'],
    archiveUrl:
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-uk_UA-lada-x_low.tar.bz2',
      archiveSha256: '7a2228f249299d19016cd6ca170bf6916f8664231bcbd9e61f447b861a039cf5',
    extractedDir: 'vits-piper-uk_UA-lada-x_low',
    files: {
      model: 'uk_UA-lada-x_low.onnx',
      tokens: 'tokens.txt',
      espeakData: 'espeak-ng-data',
    },
    description: 'Piper Lada (Ukrainian, x_low)',
  },
  'piper-uk_UA-tetiana-high': ukrainianPiper(
    'Tetiana', '1206d8447b99632badeb63d6132241f76cf551874e5254eb8836db36aed7c85c',
    'c96a051028976afc74269f73470651384deb6872431f890cad3b6424d09e812b',
  ),
  'piper-uk_UA-mykyta-high': ukrainianPiper(
    'Mykyta', '081d253cd246d7d4d698c6dd147b74cad498dafd213527887a3a490519138243',
    'b5db6b4efb02d4a0e8f128253fd64e82dfa72d1105e9060b0c6fd9610eec6a4f',
  ),
  'piper-uk_UA-oleksa-high': ukrainianPiper(
    'Oleksa', 'e5524d8d6b3685abd6daa616edae22c782b1eaa1541c0e5922183cf5f2d155b7',
    '296374263ad11d2c6c187a9e4cedf72a5b7ba3ddfc438da5eb8bf32fda3ede42',
  ),
  'piper-de_DE-thorsten-medium': {
    type: 'vits',
    languages: ['de'],
    archiveUrl:
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-de_DE-thorsten-medium.tar.bz2',
      archiveSha256: '50487d9c95fdf2191f31d2588569381063ba1591dcd4c7d4bdd30f12b2191714',
    extractedDir: 'vits-piper-de_DE-thorsten-medium',
    files: {
      model: 'de_DE-thorsten-medium.onnx',
      tokens: 'tokens.txt',
      espeakData: 'espeak-ng-data',
    },
    description: 'Piper TTS (German)',
  },
  'piper-fr_FR-siwis-medium': {
    type: 'vits',
    languages: ['fr'],
    archiveUrl:
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-fr_FR-siwis-medium.tar.bz2',
      archiveSha256: '375909aa30842b3a4efa10b1beb1d761af792960ae6873b4d53889f96c66195b',
    extractedDir: 'vits-piper-fr_FR-siwis-medium',
    files: {
      model: 'fr_FR-siwis-medium.onnx',
      tokens: 'tokens.txt',
      espeakData: 'espeak-ng-data',
    },
    description: 'Piper TTS (French)',
  },
  'piper-es_ES-davefx-medium': {
    type: 'vits',
    languages: ['es'],
    archiveUrl:
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-es_ES-davefx-medium.tar.bz2',
      archiveSha256: 'a3f6beb54a9cb893279f72978a22f807a4d9fc9c7848157b524d5cc7b7f58b22',
    extractedDir: 'vits-piper-es_ES-davefx-medium',
    files: {
      model: 'es_ES-davefx-medium.onnx',
      tokens: 'tokens.txt',
      espeakData: 'espeak-ng-data',
    },
    description: 'Piper TTS (Spanish)',
  },
  'piper-it_IT-paola-medium': {
    type: 'vits',
    languages: ['it'],
    archiveUrl:
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-it_IT-paola-medium.tar.bz2',
      archiveSha256: '7541f75778afa164e44e34baaef63befad7698595df26a95ca944b63ef1a16b4',
    extractedDir: 'vits-piper-it_IT-paola-medium',
    files: {
      model: 'it_IT-paola-medium.onnx',
      tokens: 'tokens.txt',
      espeakData: 'espeak-ng-data',
    },
    description: 'Piper TTS (Italian)',
  },
  'piper-pt_BR-faber-medium': {
    type: 'vits',
    languages: ['pt'],
    archiveUrl:
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-pt_BR-faber-medium.tar.bz2',
      archiveSha256: '7add3f923ad6bc25ca8a192805fd1a64d1b3893e4611c4a9719545a825039a83',
    extractedDir: 'vits-piper-pt_BR-faber-medium',
    files: {
      model: 'pt_BR-faber-medium.onnx',
      tokens: 'tokens.txt',
      espeakData: 'espeak-ng-data',
    },
    description: 'Piper TTS (Portuguese (Brazil))',
  },
  'piper-pl_PL-gosia-medium': {
    type: 'vits',
    languages: ['pl'],
    archiveUrl:
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-pl_PL-gosia-medium.tar.bz2',
      archiveSha256: '75bd34dcbdc4dd98d763954756b4b34b4208100497c836381542e4d73dcefa9c',
    extractedDir: 'vits-piper-pl_PL-gosia-medium',
    files: {
      model: 'pl_PL-gosia-medium.onnx',
      tokens: 'tokens.txt',
      espeakData: 'espeak-ng-data',
    },
    description: 'Piper TTS (Polish)',
  },
  'piper-ru_RU-irina-medium': {
    type: 'vits',
    languages: ['ru'],
    archiveUrl:
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-ru_RU-irina-medium.tar.bz2',
      archiveSha256: '1fc0f54e5e084fe287c07909f2f6e0ba6d857864cf800e3ab80286a4e8233008',
    extractedDir: 'vits-piper-ru_RU-irina-medium',
    files: {
      model: 'ru_RU-irina-medium.onnx',
      tokens: 'tokens.txt',
      espeakData: 'espeak-ng-data',
    },
    description: 'Piper TTS (Russian)',
  },
  'piper-nl_NL-pim-medium': {
    type: 'vits',
    languages: ['nl'],
    archiveUrl:
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-nl_NL-pim-medium.tar.bz2',
      archiveSha256: 'e78ed301bf6fc66561a04c110754cd6928d772630a3b80b09a83f89410130171',
    extractedDir: 'vits-piper-nl_NL-pim-medium',
    files: {
      model: 'nl_NL-pim-medium.onnx',
      tokens: 'tokens.txt',
      espeakData: 'espeak-ng-data',
    },
    description: 'Piper TTS (Dutch)',
  },
  'piper-cs_CZ-jirka-medium': {
    type: 'vits',
    languages: ['cs'],
    archiveUrl:
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-cs_CZ-jirka-medium.tar.bz2',
      archiveSha256: '321aafd83dd89b3d5b2c36c5898e0710d4f472f3c191cb7f73901a89b7f8539f',
    extractedDir: 'vits-piper-cs_CZ-jirka-medium',
    files: {
      model: 'cs_CZ-jirka-medium.onnx',
      tokens: 'tokens.txt',
      espeakData: 'espeak-ng-data',
    },
    description: 'Piper TTS (Czech)',
  },
  'piper-tr_TR-dfki-medium': {
    type: 'vits',
    languages: ['tr'],
    archiveUrl:
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-tr_TR-dfki-medium.tar.bz2',
      archiveSha256: 'b63babaefcdd63202c7079aba25b72a2013825ad5895e2aeff03d1ae5a5b3bbf',
    extractedDir: 'vits-piper-tr_TR-dfki-medium',
    files: {
      model: 'tr_TR-dfki-medium.onnx',
      tokens: 'tokens.txt',
      espeakData: 'espeak-ng-data',
    },
    description: 'Piper TTS (Turkish)',
  },
  'piper-sv_SE-nst-medium': {
    type: 'vits',
    languages: ['sv'],
    archiveUrl:
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-sv_SE-nst-medium.tar.bz2',
      archiveSha256: '5aed0f5ab75135fc3ba6a4f3567e171d72df753305b08a01ca42f79411587f67',
    extractedDir: 'vits-piper-sv_SE-nst-medium',
    files: {
      model: 'sv_SE-nst-medium.onnx',
      tokens: 'tokens.txt',
      espeakData: 'espeak-ng-data',
    },
    description: 'Piper TTS (Swedish)',
  },
};

export const DEFAULT_LOCAL_STT_MODEL = 'parakeet-ultra-int8';

export const PREVIOUS_DEFAULT_LOCAL_STT_MODEL = 'parakeet-tdt-0.6b-v2-int8';

export const REPLACED_DEFAULT_LOCAL_STT_MODEL = 'parakeet-tdt-0.6b-v3-int8';

export const RETIRED_LOCAL_MODEL_DIRS = ['sherpa-onnx-whisper-base'];

export const DEFAULT_LOCAL_TTS_MODEL = 'kokoro-v1_0';

export const LOCAL_STT_MODEL_IDS = Object.keys(LOCAL_STT_MODEL_CATALOG);
export const LOCAL_TTS_MODEL_IDS = Object.keys(LOCAL_TTS_MODEL_CATALOG);

export function isLocalSttModelId(modelId: unknown): modelId is string {
  return typeof modelId === 'string' && Object.hasOwn(LOCAL_STT_MODEL_CATALOG, modelId);
}

export function isLocalTtsModelId(modelId: unknown): modelId is string {
  return typeof modelId === 'string' && Object.hasOwn(LOCAL_TTS_MODEL_CATALOG, modelId);
}

export function isLocalModelId(modelId: unknown): modelId is string {
  return isLocalSttModelId(modelId) || isLocalTtsModelId(modelId);
}

export function getLocalSttModelSpec(modelId: string) {
  const spec = LOCAL_STT_MODEL_CATALOG[modelId] ?? LOCAL_TTS_MODEL_CATALOG[modelId];
  if (!spec) {
    throw new Error(`Unknown local speech model id: ${modelId}`);
  }
  return {
    id: modelId,
    ...spec,
    requiredFiles: [...new Set(Object.values(spec.files))],
  };
}

export function resolveLocalTtsModelForLanguage(language: string, preferredModelId?: string) {
  const speaks = (modelId: string) => LOCAL_TTS_MODEL_CATALOG[modelId]?.languages?.includes(language) === true;
  if (preferredModelId && speaks(preferredModelId)) return preferredModelId;
  if (language === 'uk') return 'holos-uk-v1';
  const candidate = LOCAL_TTS_MODEL_IDS.find(speaks);
  return candidate ?? null;
}

export function getLocalTtsDefaultSpeaker(modelId: string, language: string) {
  const speaker = LOCAL_TTS_MODEL_CATALOG[modelId]?.defaultSpeakerByLanguage?.[language];
  return Number.isInteger(speaker) ? speaker : undefined;
}

export function getLocalSttModelDir(modelsDir: string, modelId: string) {
  return path.join(modelsDir, getLocalSttModelSpec(modelId).extractedDir);
}
