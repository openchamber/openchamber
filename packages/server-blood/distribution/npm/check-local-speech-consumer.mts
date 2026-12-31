import { resolveEngineThreads } from '@openchamber/web/server/lib/dictation/local/engine-threads.js';
import { phonemizeWithEspeak } from '@openchamber/web/server/lib/dictation/local/espeak-phonemizer.js';
import { holosAssets } from '@openchamber/web/server/lib/dictation/local/holos-assets.js';
import { pronounceEnglish, ukrainianSounds } from '@openchamber/web/server/lib/dictation/local/holos-english.js';
import { openTtsVectors } from '@openchamber/web/server/lib/dictation/local/holos-voices.js';
import { createSpeechEngine } from '@openchamber/web/server/lib/dictation/local/holos.js';
import { japaneseReadings } from '@openchamber/web/server/lib/dictation/local/japanese-readings.js';
import { kokoroPhonemes, type KokoroLexicon, type KokoroTokens } from '@openchamber/web/server/lib/dictation/local/kokoro-frontend.js';
import { getLocalSttModelSpec, holosBackend, isLocalModelId, type LocalModelCatalog, type LocalModelCatalogEntry } from '@openchamber/web/server/lib/dictation/local/model-catalog.js';
import { ensureLocalSttModel, type EnsureLocalSttModelOptions, type ModelDownloadProgress } from '@openchamber/web/server/lib/dictation/local/model-downloader.js';
import { resolveModelLanguage } from '@openchamber/web/server/lib/dictation/local/model-language.js';
import { multilingualProgram } from '@openchamber/web/server/lib/dictation/local/multilingual-tts.js';
import type { NodeFetch, NodeFetchResponse } from '@openchamber/web/server/lib/dictation/local/node-fetch.js';
import { preparePiperModel } from '@openchamber/web/server/lib/dictation/local/piper-model.js';
import { applySherpaLoaderEnv, loadSherpaOnnxNode, type SherpaNodeModule } from '@openchamber/web/server/lib/dictation/local/sherpa-loader.js';
import { SherpaOfflineRecognizerEngine, SherpaSegmentTranscriptionSession, type PendingSegment, type SherpaRecognizerConfig } from '@openchamber/web/server/lib/dictation/local/sherpa-recognizer.js';
import { SherpaTtsEngine, type SherpaTtsConfig, type SherpaTtsOptions } from '@openchamber/web/server/lib/dictation/local/sherpa-tts.js';
import { speechAssets } from '@openchamber/web/server/lib/dictation/local/speech-assets.js';
import { speechWav } from '@openchamber/web/server/lib/dictation/local/speech-controls.js';
import { kokoroLanguage, qwenLanguages, speechModels } from '@openchamber/web/server/lib/dictation/local/speech-models.js';
import { DictationWorkerClient, WorkerBackedTranscriptionSession, type LocalModelConfig } from '@openchamber/web/server/lib/dictation/local/worker-client.js';
import type {} from '@openchamber/web/server/lib/dictation/local/worker-process.js';
import { workerRequestSchema, type TranscriptPayload, type WorkerMessage, type WorkerRequest, type WorkerResult } from '@openchamber/web/server/lib/dictation/local/worker-protocol.js';
import type {} from '@openchamber/web/server/lib/dictation/local/worker-runtime.js';

type Backend = Parameters<typeof createSpeechEngine>[2];
const backends = ['mlx', 'onnx', 'supertonic', 'qwenMlx', 'qwenOnnx'] satisfies Backend[];

export async function speak(dir: string, python: string, backend: Backend) {
  const engine = createSpeechEngine(dir, python, backend);
  const plain: Buffer<ArrayBuffer> = await engine.synthesize('text');
  const voiced: Buffer<ArrayBuffer> = await engine.synthesize('text', 0, 1, 1, { voice: 'F1', language: 'uk' });
  engine.close();
  // @ts-expect-error closed is read-only
  engine.closed = false;
  // @ts-expect-error unknown backend
  createSpeechEngine(dir, python, 'other');
  const wave: Buffer<ArrayBuffer> = await speechWav(plain, 24000, 1.2);
  return { closed: engine.closed satisfies boolean, audio: Buffer.concat([wave, voiced]), backends };
}

export async function install(options: EnsureLocalSttModelOptions, fetcher: NodeFetch): Promise<string> {
  const progress: ModelDownloadProgress = (bytes, total) => { total satisfies number | null; bytes satisfies number; };
  const response: NodeFetchResponse = await fetcher('https://offline.invalid');
  await preparePiperModel('model', 'tokens', Buffer.from(await response.arrayBuffer()));
  return ensureLocalSttModel({ ...options, onProgress: progress });
}

export async function dictate(config: SherpaRecognizerConfig, model: LocalModelConfig, tts: SherpaTtsConfig<'lexicon'>, options: SherpaTtsOptions) {
  const engine = new SherpaOfflineRecognizerEngine(config);
  const session = new SherpaSegmentTranscriptionSession({ engine });
  await session.connect();
  const segment: PendingSegment | null = session.takePendingSegment();
  if (segment) session.decodeSegment(segment);
  const client = new DictationWorkerClient();
  const remote = new WorkerBackedTranscriptionSession(client, model);
  remote.on('transcript', (payload: TranscriptPayload) => payload.transcript);
  const voice: SherpaTtsEngine<'lexicon'> = new SherpaTtsEngine(tts);
  const { pcm16, sampleRate } = voice.synthesize('text', options);
  const request: WorkerRequest = workerRequestSchema.parse({ type: 'tts.english', requestId: '1', text: 'Hello' });
  return { pcm16, sampleRate, request };
}

export function details(message: WorkerMessage, result: WorkerResult, tokens: KokoroTokens, lexicon: KokoroLexicon) {
  const catalog: LocalModelCatalog = speechModels('onnx');
  const entry: LocalModelCatalogEntry | undefined = catalog['supertonic-3'];
  const native: SherpaNodeModule = loadSherpaOnnxNode();
  const texts: string[] = [multilingualProgram, openTtsVectors, pronounceEnglish('Hello'), ukrainianSounds('h'), kokoroLanguage(0),
    japaneseReadings('dir')('text'), resolveModelLanguage(undefined, 'whisper', 'uk'), holosBackend('linux', 'x64', '6')];
  const phones: number[][] = [...phonemizeWithEspeak('text', 'uk'), ...kokoroPhonemes('text', 'en', tokens, lexicon)];
  if (isLocalModelId(message)) texts.push(getLocalSttModelSpec(message).extractedDir);
  return { message, result, entry, native, texts, phones, threads: resolveEngineThreads(), env: applySherpaLoaderEnv({}),
    groups: [Object.keys(holosAssets), Object.keys(speechAssets), [...qwenLanguages.keys()]] };
}
