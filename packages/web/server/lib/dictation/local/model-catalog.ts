
import path from 'path';
import { release } from 'node:os';
import { speechModels } from './speech-models.js';

export type LocalModelCatalogEntry = {
  type: 'nemo_transducer' | 'whisper' | 'qwen3_asr' | 'tinyasr' | 'kokoro' | 'vits' | 'holos' | 'supertonic' | 'qwen';
  speakers?: string[];
  extractedDir: string;
  replacesDirs?: string[];
  files: Record<string, string>;
  description: string;
  languages?: string[];
  defaultSpeakerByLanguage?: Record<string, number>;
  lexicon?: string[];
} & (
  | { archiveUrl: string; archiveSha256?: string }
  | { type: 'holos'; backend: 'mlx' | 'onnx' }
  | { bundle: 'kokoro' | 'supertonic' | 'qwenMlx' | 'qwenOnnx'; speakers: string[] }
  | { filesUrl: string; downloads: Record<string, { bytes: number; sha256: string; url?: string }> }
  | { type: 'vits'; piperUrl: string; modelSha256: string; configSha256: string; files: { model: string; tokens: string } }
);

const TINYASR_REVISION = '0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239';
const TINYASR_WASM_URL = 'https://raw.githubusercontent.com/dkaraush/tinyasr/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/web/tinyasr.wasm';
const TINYASR_VAD = { bytes: 1936861, sha256: '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13' };
const TINYASR_LID = { bytes: 3877996, sha256: '40237963d6012b31ac8a62a3efe887f0a1a1a07ed6dd99bf0b3e48b739029876' };
const TINYASR_WASM = { bytes: 885977, sha256: 'feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7', url: TINYASR_WASM_URL };

const TINYASR_PACKS = [
  { file: 'en-ru-uk', name: 'English, Russian, Ukrainian', languages: ['en', 'ru', 'uk'], bytes: 33400935, sha256: '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53' },
  { file: 'en-es-it-pt', name: 'Spanish, Italian, Portuguese', languages: ['es', 'it', 'pt'], bytes: 32201841, sha256: '7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20' },
  { file: 'uz', name: 'Uzbek', languages: ['uz-Latn', 'uz-Latin-Russian', 'uz-Cyrl'], bytes: 34192838, sha256: '28593eb4d94907077162a508c3953913e25ee1ae7e1c49888812e86e4a955546' },
  { file: 'fa', name: 'Persian', languages: ['fa'], bytes: 35815690, sha256: '88dce8f9af55e337f325834222808017fe5764a35e5a8ac52375b4779808e71f' },
  { file: 'en-km', name: 'Khmer', languages: ['km'], bytes: 30127841, sha256: '3c967ecf85208ef859f8610084df306b844f01a82f072aeda1413f960774d590' },
  { file: 'ar', name: 'Arabic (standard + 11 dialects)', languages: ['ar', 'ar-EG', 'ar-Levantine', 'ar-Gulf', 'ar-IQ', 'ar-MA', 'ar-DZ', 'ar-TN', 'ar-LY', 'ar-SD', 'ar-YE', 'ar-MR'], bytes: 31288180, sha256: 'ab77dcb6a17fd2b4b0d0ecf1534f6b1147ab28dbabcd6e5a4c4340bdd5eeb4e3' },
  { file: 'id-ms', name: 'Indonesian, Malay', languages: ['id', 'ms'], bytes: 31307736, sha256: '5f4dc3a9a59b4ffbac3dfcef3cbd487c1859cb3967f38c1400e7a85230ae7eac' },
  { file: 'fr-de', name: 'French, German', languages: ['fr', 'de'], bytes: 32274593, sha256: 'bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226' },
  { file: 'zh', name: 'Chinese (Simplified, Traditional)', languages: ['zh-Hans', 'zh-Hant'], bytes: 37248428, sha256: '533cd1ccf30fc6f4e0308dfa81f80f0323bacc51a927c1850a24e7a8e176bb59' },
  { file: 'tr-az', name: 'Turkish, Azerbaijani', languages: ['tr', 'az'], bytes: 31313496, sha256: '8c24de3262e4615cb0734a32be7ebf9e48eaddf60d9a9bfd4f95d16bb0691a78' },
  { file: 'hi-mr-ur', name: 'Hindi, Marathi, Urdu', languages: ['hi', 'hi-Deva', 'mr', 'mr-Deva', 'ur'], bytes: 31845582, sha256: 'e3e961db0dfb0fc7508b70015280a1e7aae97d5a458840ca08b7d475e59a94ed' },
  { file: 'pl-cs-sk', name: 'Polish, Czech, Slovak', languages: ['pl', 'cs', 'sk'], bytes: 31813763, sha256: '66ecf9a7b787e9dc77e8b1eb56357e38f309101ea8c531825b34961f8da891fd' },
  { file: 'bg-sr-hr-bs-sl-mk', name: 'Bulgarian, Serbian, Croatian, Bosnian, Slovenian, Macedonian', languages: ['bg', 'sr', 'sr_latn', 'hr', 'bs', 'sl', 'mk'], bytes: 36792910, sha256: '5a0818f88129b4ca15a6e5684901329a056661d9b8b8025d69ac8bb242d9d189' },
  { file: 'ko', name: 'Korean', languages: ['ko'], bytes: 37771646, sha256: '90628502ceb88b0d06f7d47a0d01f2a2c5be7ff5df940050c8a58837396a24f0' },
  { file: 'vi', name: 'Vietnamese', languages: ['vi'], bytes: 36794068, sha256: '57435cb0ccc03aabd571b15fe550dcb5474f7abc75d4e7f541aaa7d5cf6d25fe' },
  { file: 'nl-sv-no-da-is-af', name: 'Dutch, Swedish, Norwegian, Danish, Icelandic, Afrikaans', languages: ['nl', 'sv', 'no-Bokmål', 'no-Nynorsk', 'da', 'is', 'af'], bytes: 38278216, sha256: 'f3953e13b986071c11fc333ae6d9ca973fc0a67e9364fb5203e4ac7082e8d234' },
  { file: 'ja', name: 'Japanese (Standard, Hiragana, Katakana)', languages: ['ja', 'ja-Hira', 'ja-Kana'], bytes: 38764152, sha256: 'a45ae9ceefd835f445129186d305162ee40a2c7603b2c8bd762e4a51cbb303d7' },
  { file: 'he', name: 'Hebrew', languages: ['he'], bytes: 37799563, sha256: 'dcda824d137c690816796803af6dfccaab82beb3a1d9387e446803b12aa2d365' },
  { file: 'kk-ky', name: 'Kazakh, Kyrgyz', languages: ['kk', 'ky'], bytes: 37766858, sha256: '9af0bc3bb49824d7c5e02a9f81118b19d5d8984af75479a8ab18e8e0ccc7bd12' },
  { file: 'th-lo', name: 'Thai, Lao', languages: ['th', 'lo'], bytes: 36804870, sha256: '0293cfe94a3a344c308365e348570427d6436f7bcc737da961d69eedc4c2b7d8' },
  { file: 'my', name: 'Burmese', languages: ['my'], bytes: 35838550, sha256: 'd0deec7b8c745e5f66424c3b98e745d300b0c5f881372a040216dfcbdffda7ce' },
  { file: 'gu-bn-pa-si-or-as', name: 'Gujarati, Bengali, Punjabi, Sinhala, Odia, Assamese', languages: ['gu', 'bn', 'pa', 'si', 'or', 'as'], bytes: 38290793, sha256: '5199fb8981ed019731d7baa1b078043607814b9c10ee76f0ef741a4583d9c83d' },
  { file: 'ta-te-kn-ml', name: 'Tamil, Telugu, Kannada, Malayalam', languages: ['ta', 'te', 'kn', 'ml'], bytes: 38749394, sha256: '650a602c38c3472f0edc7aed79419fa059dc1b8887dc2e49e2333503add04853' },
  { file: 'hu-fi-et', name: 'Hungarian, Finnish, Estonian', languages: ['hu', 'fi', 'et'], bytes: 37774766, sha256: '1a9748a89206e1dd0d34111d36e9c26e6ce81118da9258287601adcaaebca353' },
  { file: 'ro-sq', name: 'Romanian, Albanian', languages: ['ro', 'sq'], bytes: 36809390, sha256: '3ded1e7a2330cf38ebabbf1521d90f91ab6f3c32fbf01be009910fc190546d91' },
  { file: 'el', name: 'Greek', languages: ['el'], bytes: 35845004, sha256: 'd3f8672c1908d2bcc34c92ee33b32ea89deea0c0e94559b923d5b4a7f3cc2361' },
  { file: 'ka-hy', name: 'Georgian, Armenian', languages: ['ka', 'hy'], bytes: 36813389, sha256: '28977ea8f4dae34968e1bc8f717dc8c34773fdbad97e5991c4fa369e22e5d73b' },
  { file: 'yue', name: 'Cantonese', languages: ['yue'], bytes: 39728127, sha256: '8e7cce5aed5c546930259bb7f0eb5073b72194c2a403775b5b30e00c32fec29e' },
  { file: 'lt-lv', name: 'Lithuanian, Latvian', languages: ['lt', 'lv'], bytes: 36807639, sha256: '908d833e27a77289c20ff114b9567e45836d33eb7b79af037df649906b7d6991' },
  { file: 'ku', name: 'Kurdish (Kurmanji, Sorani)', languages: ['ku-Kurmanji', 'ku-Sorani'], bytes: 36787158, sha256: '142e1985f19571e75761fecd7d40d27d67f6c21090e4245cdebbb28205b08ae8' },
  { file: 'tt-ba', name: 'Tatar, Bashkir', languages: ['tt', 'ba'], bytes: 37754681, sha256: '3417ec872ce7cd9fff0935534a01d788d05b66d5c3e1b6c84f2b46d020442052' },
  { file: 'mn', name: 'Mongolian', languages: ['mn'], bytes: 36715471, sha256: '4ad0c074a4996f2e7de27a96504b5967fb53dc218b1c701c7c7b34d87f50f295' },
  { file: 'tg', name: 'Tajik', languages: ['tg'], bytes: 36742394, sha256: '362f72d70df36b7c7dfeb78b440165d2c3035468dcb39eed0997aa371ebe2f69' },
  { file: 'tk', name: 'Turkmen', languages: ['tk'], bytes: 36778359, sha256: '17c8a03f92f6a80f3d20536fea81b685b8fe801f7b2226c767cf0f27fb27c967' },
  { file: 'am', name: 'Amharic', languages: ['am'], bytes: 36730123, sha256: '51a75b6df8bdc1b1d220015c5a9849499dfe63b8e1c59b7e9d4fa5777f6bb827' },
  { file: 'be', name: 'Belarusian', languages: ['be'], bytes: 36771925, sha256: '550c75a2e67f7d9a8f9a294a30d174ea3d4e6823035ce7905581f034c406f744' },
  { file: 'bn', name: 'Bengali', languages: ['bn'], bytes: 35834382, sha256: 'acf676cdf33b97072f83224a5af7af105f1a4d86d7e448b6a4afc5d387cba791' },
] as const;

function tinyAsrModels(): LocalModelCatalog {
  const catalog: LocalModelCatalog = {};
  for (const pack of TINYASR_PACKS) {
    const asr = `${pack.file}.tzf.gz`;
    catalog[`tinyasr-${pack.file}`] = {
      type: 'tinyasr',
      filesUrl: `https://huggingface.co/TelegramMessenger/TinyASR/resolve/${TINYASR_REVISION}/models/`,
      extractedDir: `tinyasr-${pack.file}`,
      files: { asr, vad: 'silero_vad.onnx.gz', lid: 'tinylid.bin.gz', wasm: 'tinyasr.wasm' },
      downloads: {
        [asr]: { bytes: pack.bytes, sha256: pack.sha256 },
        'silero_vad.onnx.gz': TINYASR_VAD,
        'tinylid.bin.gz': TINYASR_LID,
        'tinyasr.wasm': TINYASR_WASM,
      },
      languages: [...pack.languages],
      description: `TinyASR (${pack.name})`,
    };
  }
  return catalog;
}

export interface LocalModelCatalog {
  [modelId: string]: LocalModelCatalogEntry;
}

export const LOCAL_STT_MODEL_CATALOG: LocalModelCatalog = {
  'parakeet-tdt-0.6b-v2-int8': {
    type: 'nemo_transducer',
    archiveUrl:
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8.tar.bz2',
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
    extractedDir: 'sherpa-onnx-whisper-tiny',
    files: {
      encoder: 'tiny-encoder.int8.onnx',
      decoder: 'tiny-decoder.int8.onnx',
      tokens: 'tiny-tokens.txt',
    },
    description: 'OpenAI Whisper tiny (multilingual, fastest and lightest)',
  },
  ...tinyAsrModels(),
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
