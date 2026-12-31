import { isRecord } from '../shared/object-guards.js';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { readVoiceKey } from '../tts/voice-keys.js';
import { approvedProviderKey } from '../tts/provider-keys.js';
import { detectTextLanguage } from '../tts/language-detect.js';
import type { createSpeechEngine } from './local/holos.js';
import { kokoroLanguage, qwenLanguages } from './local/speech-models.js';
import { DictationWorkerClient, WorkerBackedTranscriptionSession } from './local/worker-client.js';
import { OpenAICompatibleTranscriptionSession } from './openai-compatible-session.js';
import { OpenCodeTranscriptionSession } from './opencode-session.js';
import { PendingTranscriptionSession } from './pending-session.js';
import * as catalog from './local/model-catalog.js';
import * as assets from './local/model-downloader.js';
import type { DictationSessionResult, DictationStartOptions } from './stream-manager.js';
import type * as API from '../../../contracts/lib/dictation/service.js';
export type { DictationStatusOptions, SynthesizeSpeechOptions } from '../../../contracts/lib/dictation/service.js';

type Service = ReturnType<typeof API.createDictationService>;
type Status = Awaited<ReturnType<Service['getStatus']>>;
type Failure = Extract<Awaited<ReturnType<Service['synthesizeSpeech']>>, { error: string }>;
type Choice = ReturnType<typeof API.preferredSpeaker>;
const { DEFAULT_LOCAL_STT_MODEL: current, PREVIOUS_DEFAULT_LOCAL_STT_MODEL: previous,
  REPLACED_DEFAULT_LOCAL_STT_MODEL: replaced, DEFAULT_LOCAL_TTS_MODEL: defaultVoice } = catalog;
export const languageVoicesSchema = z.array(z.object({
  language: z.string().regex(/^[a-z]{2,3}$/), model: z.string().max(100), speakerId: z.number().int().nonnegative(),
})).max(100);
const preferred = binding<(input: z.infer<typeof languageVoicesSchema>, language: string, valid: typeof catalog.isLocalTtsModelId,
  models: catalog.LocalModelCatalog, model: string, locale: typeof kokoroLanguage) => Choice>('speech.preferred');
export const preferredSpeaker: typeof API.preferredSpeaker = (input, language) =>
  preferred(input, language, catalog.isLocalTtsModelId, catalog.LOCAL_TTS_MODEL_CATALOG, defaultVoice, kokoroLanguage);
const choose = binding<(model: string, speaker: number | undefined, language: string | null, selected: Choice, fallback: string | null,
  defaultModel: string, locale: typeof kokoroLanguage, getDefault: typeof catalog.getLocalTtsDefaultSpeaker) =>
  { modelId: string; speakerId: number | undefined }>('speech.choice');
const missing = binding<(id: string, tts: boolean, states: Map<string, string>, errors: Map<string, unknown>, start: (id: string) => Promise<void>) => Failure>('speech.missing');
const status = binding<(provider: string | undefined, id: string, models: Status['models'], voices: Status['ttsModels']) => Status>('speech.serviceStatus');
const message = (error: DictationSessionResult['error']) => (isRecord(error) && error.message) || String(error);
const remove = (path: string) => rm(path, { recursive: true, force: true });
const vocabulary = z.string().max(300).regex(/^(?:[а-щьюяєіїґa-z]{5,24}(?: [а-щьюяєіїґa-z]{5,24}){0,11})?$/u);
const remote = z.object({ model: z.string().catch(''), prompt: z.string().trim().optional().catch(undefined) }).catch({ model: '' });
const compatible = z.object({ baseUrl: z.unknown(), model: z.unknown(), apiKey: z.unknown(), endpointPath: z.unknown(),
  keyProvider: z.string().optional().catch(undefined), prompt: z.string().trim().min(1).optional().catch(undefined) }).partial().catch({});
function remoteSession(options: DictationStartOptions) {
  if (options.provider === 'opencode') {
    return new OpenCodeTranscriptionSession({ ...remote.parse(options.opencode), language: z.string().trim().safeParse(options.language).data });
  }
  const config = compatible.parse(options.openaiCompatible);
  const apiKey = config.apiKey || readVoiceKey('stt');
  const address = z.string().safeParse(config.baseUrl).data;
  return new OpenAICompatibleTranscriptionSession({ baseURL: config.baseUrl, model: config.model, apiKey,
    resolveProviderKey: apiKey ? undefined : () => approvedProviderKey(config.keyProvider, address),
    language: options.language || undefined, prompt: config.prompt, endpointPath: config.endpointPath });
}

export function createDictationService({ modelsDir }: { modelsDir: string }): Service {
  for (const dir of catalog.RETIRED_LOCAL_MODEL_DIRS) void remove(join(modelsDir, dir)).catch(() => undefined);
  for (const id of catalog.LOCAL_STT_MODEL_IDS) void assets.removeReplacedLocalSttModelDirs(modelsDir, id);
  const worker = new DictationWorkerClient();
  const engines = new Map<string, ReturnType<typeof createSpeechEngine>>();
  const states = new Map<string, string>();
  const downloads = new Map<string, Promise<void>>();
  const errors = new Map<string, unknown>();
  const progress = new Map<string, number | null>();
  const installed = (id: string) => assets.isLocalSttModelInstalled(modelsDir, id);
  function download(modelId: string) {
    const existing = downloads.get(modelId);
    if (existing) return existing;
    states.set(modelId, 'downloading');
    errors.delete(modelId);
    progress.set(modelId, 0);
    const pending = assets.ensureLocalSttModel({ modelsDir, modelId, onProgress(bytes, total) {
      progress.set(modelId, total ? Math.min(100, Math.round(bytes / total * 100)) : null);
    } }).then(() => { states.delete(modelId); }, error => {
      states.set(modelId, 'error');
      errors.set(modelId, message(error));
    }).finally(() => { downloads.delete(modelId); progress.delete(modelId); });
    downloads.set(modelId, pending);
    return pending;
  }
  async function resolveModel(id: DictationStartOptions['localModel']) {
    if (catalog.isLocalSttModelId(id)) return id;
    if (await installed(previous)) return previous;
    return !await installed(current) && await installed(replaced) ? replaced : current;
  }
  async function createSttSession(options: DictationStartOptions = {}): Promise<DictationSessionResult> {
    if (options.provider === 'opencode' || options.provider === 'openai-compatible') {
      const session = remoteSession(options);
      try { await session.connect(); return { session }; }
      catch (error) { return { error: message(error), retryable: false, reasonCode: 'stt_not_configured' }; }
    }
    const modelId = await resolveModel(options.localModel);
    if (modelId === replaced && !catalog.isLocalSttModelId(options.localModel) && states.get(current) !== 'error') void download(current);
    const locate = () => assets.installedLocalSttModelDir(modelsDir, modelId);
    const dir = await locate();
    if (!dir) return missing(modelId, false, states, errors, download);
    if (!await assets.isLocalSttModelCurrent(modelsDir, modelId) && states.get(modelId) !== 'error') void download(modelId);
    async function connect(modelDir: string): Promise<DictationSessionResult> {
      const words = modelId === 'parakeet-uk-v3-int8' || modelId === 'parakeet-ultra-int8' ? vocabulary.safeParse(options.localVocabulary).data : undefined;
      const session = new WorkerBackedTranscriptionSession(worker, { modelDir, modelId, language: options.language, vocabulary: words });
      try { await session.connect(); return { session }; }
      catch (cause) {
        const error = message(cause);
        if (!/Load model|Protobuf parsing failed/i.test(String(error))) return { error, retryable: true, reasonCode: 'stt_unavailable' };
        await remove(modelDir).catch(() => undefined);
        return { error: 'Dictation model files were corrupt and have been removed; retry to re-download', retryable: true, reasonCode: 'model_corrupt' };
      }
    }
    return { session: new PendingTranscriptionSession({ async connect() {
      const result = await connect(dir);
      const next = result.session ? null : await locate();
      return next && next !== dir ? connect(next) : result;
    } }) };
  }
  function describe(ids: string[], models: catalog.LocalModelCatalog) {
    return Promise.all(ids.map(async id => {
      const model = models[id];
      if (!model) throw new TypeError("Cannot read properties of undefined (reading 'description')");
      return { id, description: model.description, downloadBytes: assets.speechDownloadBytes(id), speakers: model.speakers,
        languages: model.languages, installed: await installed(id), downloading: states.get(id) === 'downloading',
        downloadProgress: progress.get(id) ?? null, downloadError: errors.get(id) || null };
    }));
  }
  const getStatus: Service['getStatus'] = async (options = {}) => status(options.provider, await resolveModel(options.localModel),
    await describe(catalog.LOCAL_STT_MODEL_IDS, catalog.LOCAL_STT_MODEL_CATALOG), await describe(catalog.LOCAL_TTS_MODEL_IDS, catalog.LOCAL_TTS_MODEL_CATALOG));
  const synthesizeSpeech: Service['synthesizeSpeech'] = async input => {
    const { text, speed, pitch, languageSample, languageVoices } = input;
    const requested = catalog.isLocalTtsModelId(input.model) ? input.model : defaultVoice;
    const detect = () => detectTextLanguage(languageSample || text).language;
    const language = input.language === 'auto' ? detect() : null;
    const fallback = language ? catalog.resolveLocalTtsModelForLanguage(language, requested) : null;
    let selected = language && languageVoices ? preferredSpeaker(languageVoices, language) : undefined;
    if (selected && selected.model !== defaultVoice && !await installed(selected.model)) selected = undefined;
    let { modelId, speakerId } = choose(requested, input.speakerId, language, selected, fallback, defaultVoice, kokoroLanguage, catalog.getLocalTtsDefaultSpeaker);
    let available = await installed(modelId);
    if (!available && modelId === 'supertonic-3' && language) {
      for (const id of catalog.LOCAL_TTS_MODEL_IDS) {
        if (id.startsWith('piper-') && catalog.LOCAL_TTS_MODEL_CATALOG[id]?.languages?.includes(language) && await installed(id)) {
          modelId = id; speakerId = 0; available = true; break;
        }
      }
    }
    if (!available) return missing(modelId, true, states, errors, download);
    const spec = catalog.getLocalSttModelSpec(modelId);
    const backend = 'backend' in spec ? spec.backend : 'bundle' in spec ? spec.bundle : undefined;
    if (!backend || backend === 'kokoro') {
      const { audio, format } = await worker.synthesizeSpeech({ modelsDir, modelId, text, speakerId, speed, pitch });
      return { audio, format, modelId, language };
    }
    if (!spec.files.python) throw new Error('Missing speech runtime');
    const spoken = 'backend' in spec && /[a-z]/i.test(text) ? await worker.pronounceEnglish(text) : text;
    const holos = await import('./local/holos.js');
    let engine = engines.get(modelId);
    if (!engine || engine.closed) {
      engine = holos.createSpeechEngine(join(modelsDir, spec.extractedDir), spec.files.python, backend);
      engines.set(modelId, engine);
    }
    const detected = language ?? detect();
    const code = spec.languages?.includes(detected) ? detected : 'na';
    const voice = spec.speakers?.[speakerId ?? 0] ?? spec.speakers?.[0];
    const target = spec.type === 'qwen' ? qwenLanguages.get(code) ?? 'auto' : code;
    const audio = await engine.synthesize(spoken, speakerId, speed, pitch, voice ? { voice, language: target } : undefined);
    return { audio, format: 'audio/wav', modelId, language };
  };
  return {
    createSttSession, synthesizeSpeech, getStatus,
    async requestModelDownload(id, license) {
      if (!catalog.isLocalModelId(id)) return { ok: false, error: 'Unknown model id' };
      if (id === 'supertonic-3' && license !== 'OpenRAIL-M-2022-08-18') return { ok: false, error: 'Accept the Supertonic 3 license in Voice settings.' };
      const available = await installed(id);
      if (!available) void download(id);
      return { ok: true, installed: available };
    },
    async deleteModel(id) {
      if (!catalog.isLocalModelId(id)) return { ok: false, error: 'Unknown model id' };
      if (states.get(id) === 'downloading') return { ok: false, error: 'Model is downloading' };
      states.delete(id);
      const spec = catalog.getLocalSttModelSpec(id);
      engines.get(id)?.close();
      engines.delete(id);
      for (const dir of [spec.extractedDir, ...spec.replacesDirs ?? []]) await remove(join(modelsDir, dir));
      errors.delete(id);
      return { ok: true };
    },
    shutdown() {
      for (const engine of engines.values()) engine.close();
      engines.clear();
      worker.shutdown();
    },
  };
}
