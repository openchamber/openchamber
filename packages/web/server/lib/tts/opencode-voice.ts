import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';

import type { ExperimentalGenerateSpeechInput, ExperimentalGenerateTranscriptionInput, ModelInfo } from '@opencode/client';
import { z } from 'zod';

import { pcm16ToWav } from '../dictation/audio.js';
import { ENTERPRISE_MODE_ERROR, isEnterpriseMode } from '../enterprise-mode.js';
import { readLaunchEnvironment } from '../opencode/auth.js';
import { isOpenCodeOlderThan } from '../opencode/compatibility.js';
import { LOCATION_PLUGINS_NOT_READY, waitForLocationPlugins } from '../opencode/location-plugins.js';
import { getSmallModelClient } from '../small-model/client.js';

// external: https://github.com/anomalyco/opencode/blob/v2.6.0/packages/protocol/src/groups/generate.ts 2.6.0 is the first release with generate.speech, generate.transcription and the speech model type.
const MINIMUM_OPENCODE = '2.6.0';
const REQUEST_TIMEOUT_MS = 3 * 60 * 1000;
const CATALOG_TIMEOUT_MS = 10_000;
// external: https://github.com/anomalyco/opencode/blob/v2.6.0/packages/server/src/handlers/generate.ts A location that just started answers ModelNotFoundError until its provider plugins load.
const CATALOG_RETRY_DELAYS_MS = [500, 1_000, 2_000];
// external: https://ai.google.dev/gemini-api/docs/speech-generation Gemini speech is 24 kHz, 16-bit mono PCM without a header.
const HEADERLESS_SAMPLE_RATE = 24_000;

const OPENAI_TTS_1_VOICES = ['nova', 'alloy', 'ash', 'coral', 'echo', 'fable', 'onyx', 'sage', 'shimmer'];
const OPENAI_VOICES = [...OPENAI_TTS_1_VOICES, 'ballad', 'verse', 'marin', 'cedar'];
const GEMINI_VOICES = [
  'Kore', 'Achernar', 'Achird', 'Algenib', 'Algieba', 'Alnilam', 'Aoede', 'Autonoe', 'Callirrhoe', 'Charon',
  'Despina', 'Enceladus', 'Erinome', 'Fenrir', 'Gacrux', 'Iapetus', 'Laomedeia', 'Leda', 'Orus', 'Puck',
  'Pulcherrima', 'Rasalgethi', 'Sadachbia', 'Sadaltager', 'Schedar', 'Sulafat', 'Umbriel', 'Vindemiatrix',
  'Zephyr', 'Zubenelgenubi',
];

const taggedError = z.object({ _tag: z.string(), message: z.string().catch('') });
const tagOf = (cause: unknown) => taggedError.safeParse(cause).data?._tag;

export class OpenCodeVoiceError extends Error {
  status: number;
  reasonCode?: string;

  constructor(message: string, status: number, reasonCode?: string) {
    super(message);
    this.name = 'OpenCodeVoiceError';
    this.status = status;
    if (reasonCode) this.reasonCode = reasonCode;
  }
}

export interface OpenCodeVoiceModel {
  id: string;
  name: string;
  provider: string;
  voices: string[];
}

export type OpenCodeVoiceModels =
  | { status: 'ready'; speech: OpenCodeVoiceModel[]; transcription: OpenCodeVoiceModel[] }
  | { status: 'unsupported' | 'enterprise' | 'external' };

type VoiceClient = NonNullable<ReturnType<typeof getSmallModelClient>>;
type SpeechRequest = { -readonly [Key in keyof ExperimentalGenerateSpeechInput]: ExperimentalGenerateSpeechInput[Key] };
type TranscriptionRequest = { -readonly [Key in keyof ExperimentalGenerateTranscriptionInput]: ExperimentalGenerateTranscriptionInput[Key] };

const knownVoices = ({ modelID }: ModelInfo) => {
  if (/(^|\/)tts-1(-hd)?(-|$)/.test(modelID)) return OPENAI_TTS_1_VOICES;
  if (/(^|\/)gpt-.*-tts(-|$)/.test(modelID)) return OPENAI_VOICES;
  if (/(^|\/)gemini-.*-tts(-|$)/.test(modelID)) return GEMINI_VOICES;
  return [];
};

const generationDirectory = () => {
  const env = readLaunchEnvironment();
  if (!env) return null;
  if (env.OPENCODE_CONFIG_DIR) return path.resolve(env.OPENCODE_CONFIG_DIR);
  const home = env.HOME || env.USERPROFILE;
  const configRoot = env.XDG_CONFIG_HOME || (home ? path.join(home, '.config') : null);
  return configRoot ? path.join(configRoot, 'opencode') : null;
};

export const readOpenCodeVoiceModels = async (): Promise<OpenCodeVoiceModels> => {
  if (isEnterpriseMode()) return { status: 'enterprise' };
  const directory = generationDirectory();
  const signal = AbortSignal.timeout(CATALOG_TIMEOUT_MS);
  const client = getSmallModelClient(directory, { signal, timeoutMs: CATALOG_TIMEOUT_MS });
  if (!client) throw new Error('OpenCode is not running');
  const { version } = await client.server.info();
  if (isOpenCodeOlderThan(version, MINIMUM_OPENCODE)) return { status: 'unsupported' };
  if (!directory) return { status: 'external' };
  if (!(await waitForLocationPlugins(client, signal))) throw new Error(LOCATION_PLUGINS_NOT_READY);
  const [models, providers] = await Promise.all([
    client.model.list({ types: ['speech', 'transcription'] }),
    client.provider.list(),
  ]);
  const providerNames = new Map(providers.data.map((provider) => [provider.id, provider.name]));
  const ofType = (type: 'speech' | 'transcription') => models.data
    .filter((model) => model.enabled && model.type === type)
    .map((model) => ({
      id: `${model.providerID}/${model.id}`,
      name: model.name,
      provider: providerNames.get(model.providerID) ?? model.providerID,
      voices: type === 'speech' ? knownVoices(model) : [],
    }))
    .toSorted((left, right) => left.provider.localeCompare(right.provider) || left.name.localeCompare(right.name));
  return { status: 'ready', speech: ofType('speech'), transcription: ofType('transcription') };
};

export const parseOpenCodeVoiceModel = (value: string | undefined) => {
  const text = value?.trim() ?? '';
  const separator = text.indexOf('/');
  if (separator <= 0 || separator === text.length - 1) {
    throw new OpenCodeVoiceError('No OpenCode model is chosen. Pick one in Settings > Voice.', 400);
  }
  return { providerID: text.slice(0, separator), id: text.slice(separator + 1) };
};

export const assertOpenCodeVoiceAllowed = () => {
  if (isEnterpriseMode()) throw new OpenCodeVoiceError(ENTERPRISE_MODE_ERROR, 403);
};

const requireGenerationDirectory = () => {
  const directory = generationDirectory();
  if (!directory) {
    throw new OpenCodeVoiceError('OpenCode voice needs the OpenCode server managed by OpenChamber. Choose another source in Settings > Voice.', 409);
  }
  return directory;
};

const toVoiceError = async (cause: unknown, model: string, client: VoiceClient) => {
  const tagged = taggedError.safeParse(cause).data;
  const message = tagged?.message || (cause instanceof Error ? cause.message : String(cause));
  if (tagged?._tag === 'ModelNotFoundError') {
    return new OpenCodeVoiceError(`${model} is not available in OpenCode now. Pick another model in Settings > Voice.`, 409);
  }
  if (tagged?._tag === 'UnsupportedModelError') return new OpenCodeVoiceError(message, 409);
  if (tagged?._tag === 'InvalidRequestError') return new OpenCodeVoiceError(message, 400);
  if (tagged?._tag === 'ServiceUnavailableError') return new OpenCodeVoiceError(message, 503);
  // external: https://github.com/anomalyco/opencode/blob/v2.6.0/packages/ai/src/route/media-protocol.ts Speech and transcription decoders both end this way when they cannot read a frame; it does not prove the model is unsupported (anomalyco/opencode#74232).
  if (tagged?._tag === 'ProviderRequestError' && message.endsWith('sent an invalid stream event')) {
    return new OpenCodeVoiceError(`OpenCode could not read the response from ${model}. Try again, or pick another model in Settings > Voice.`, 502, 'provider_response_unreadable');
  }
  if (tagged?._tag === 'ProviderRequestError') return new OpenCodeVoiceError(`${model}: ${message}`, 502);
  const version = await client.server.info().then((info) => info.version, () => null);
  if (version !== null && isOpenCodeOlderThan(version, MINIMUM_OPENCODE)) {
    return new OpenCodeVoiceError(`OpenCode ${version} has no voice models. Update it to ${MINIMUM_OPENCODE} or newer.`, 409);
  }
  return new OpenCodeVoiceError(`${model}: ${message}`, 502);
};

const withVoiceClient = async <T>(
  model: string,
  signal: AbortSignal,
  run: (client: VoiceClient, signal: AbortSignal) => Promise<T>,
): Promise<T> => {
  assertOpenCodeVoiceAllowed();
  const deadline = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const bounded = AbortSignal.any([signal, deadline]);
  const client = getSmallModelClient(requireGenerationDirectory(), { signal: bounded, timeoutMs: REQUEST_TIMEOUT_MS });
  if (!client) throw new OpenCodeVoiceError('OpenCode is not running', 503);
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await run(client, bounded);
    } catch (error) {
      signal.throwIfAborted();
      if (deadline.aborted) throw new OpenCodeVoiceError(`${model} did not finish within 3 minutes`, 504);
      const retry = tagOf(error) === 'ModelNotFoundError' ? CATALOG_RETRY_DELAYS_MS[attempt] : undefined;
      if (retry === undefined) throw await toVoiceError(error, model, client);
      await delay(retry, undefined, { signal: bounded });
    }
  }
};

const sniffAudio = (bytes: Buffer) => {
  const [first = 0, second = 0] = bytes;
  const text = (start: number, end: number) => bytes.toString('latin1', start, end);
  if (text(0, 4) === 'RIFF') return 'audio/wav';
  if (text(0, 3) === 'ID3' || (first === 0xff && (second & 0xe6) === 0xe2)) return 'audio/mpeg';
  if (text(0, 4) === 'OggS') return 'audio/ogg';
  if (text(0, 4) === 'fLaC') return 'audio/flac';
  if (first === 0xff && (second & 0xf6) === 0xf0) return 'audio/aac';
  if (text(4, 8) === 'ftyp') return 'audio/mp4';
  if (bytes.length >= 4 && bytes.readUInt32BE(0) === 0x1a45dfa3) return 'audio/webm';
  return null;
};

export interface OpenCodeSpeechOptions {
  model: string | undefined;
  text: string;
  voice?: string | undefined;
  signal: AbortSignal;
}

export const generateOpenCodeSpeech = async ({ model, text, voice, signal }: OpenCodeSpeechOptions) => {
  const ref = parseOpenCodeVoiceModel(model);
  const name = `${ref.providerID}/${ref.id}`;
  const plain: SpeechRequest = { model: ref, text };
  if (voice?.trim()) plain.voice = voice.trim();
  const preferred: SpeechRequest = { ...plain, format: 'mp3' };
  const { audio, headerless } = await withVoiceClient(name, signal, async (client, bounded) => {
    const speak = async (request: SpeechRequest, headerless: boolean) => ({
      audio: await client.experimental.generate.speech(request, { signal: bounded }),
      headerless,
    });
    try {
      return await speak(preferred, false);
    } catch (cause) {
      const failure = taggedError.safeParse(cause).data;
      if (failure?._tag !== 'InvalidRequestError') throw cause;
      if (failure.message.includes('only accepts raw PCM as an explicit format')) {
        return speak({ ...plain, format: 'pcm' }, true);
      }
      throw cause;
    }
  });
  const bytes = Buffer.from(audio);
  if (bytes.length === 0) throw new OpenCodeVoiceError(`${name} returned no audio`, 502);
  const contentType = sniffAudio(bytes);
  if (contentType) return { buffer: bytes, contentType };
  if (headerless && bytes.length % 2 === 0) {
    return { buffer: pcm16ToWav(bytes, HEADERLESS_SAMPLE_RATE), contentType: 'audio/wav' };
  }
  throw new OpenCodeVoiceError(`${name} returned audio in an unrecognized format`, 502);
};

export interface OpenCodeTranscriptionOptions {
  model: string | undefined;
  wav: Buffer;
  language?: string | undefined;
  prompt?: string | undefined;
  signal: AbortSignal;
}

export const transcribeWithOpenCode = async ({ model, wav, language, prompt, signal }: OpenCodeTranscriptionOptions) => {
  const ref = parseOpenCodeVoiceModel(model);
  const request: TranscriptionRequest = {
    model: ref,
    audio: { data: wav.toString('base64'), mime: 'audio/wav', name: 'audio.wav' },
  };
  if (language) request.language = language;
  if (prompt) request.prompt = prompt;
  const result = await withVoiceClient(`${ref.providerID}/${ref.id}`, signal, (client, bounded) => (
    client.experimental.generate.transcription(request, { signal: bounded })
  ));
  return result.text;
};
