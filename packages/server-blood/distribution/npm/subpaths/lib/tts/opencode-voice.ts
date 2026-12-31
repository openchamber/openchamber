import type { ExperimentalGenerateSpeechInput, ExperimentalGenerateTranscriptionInput } from '@opencode/client';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { z } from 'zod';
import type { ModelInfo } from '@opencode/client';
import { binding } from '../../native.js';
import { pcm16ToWav } from '../dictation/audio.js';
import { ENTERPRISE_MODE_ERROR, isEnterpriseMode } from '../enterprise-mode.js';
import { readLaunchEnvironment } from '../opencode/auth.js';
import { isOpenCodeOlderThan } from '../opencode/compatibility.js';
import { LOCATION_PLUGINS_NOT_READY, waitForLocationPlugins } from '../opencode/location-plugins.js';
import { getSmallModelClient } from '../small-model/client.js';
import type * as API from '../../../contracts/lib/tts/opencode-voice.js';
export type { OpenCodeVoiceModel, OpenCodeVoiceModels, OpenCodeSpeechOptions, OpenCodeTranscriptionOptions } from '../../../contracts/lib/tts/opencode-voice.js';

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
const parse = binding<(value: string, error: typeof OpenCodeVoiceError) => ReturnType<typeof API.parseOpenCodeVoiceModel>>('speech.model');
const failure = binding<(tag: string, message: string, model: string, error: typeof OpenCodeVoiceError) => OpenCodeVoiceError | null>('speech.failure');
const sniff = binding<(hex: string, second: number) => string | null>('speech.sniff');
const tagged = z.object({ _tag: z.string(), message: z.string().catch('') });
export const parseOpenCodeVoiceModel: typeof API.parseOpenCodeVoiceModel = value => parse(value?.trim() ?? '', OpenCodeVoiceError);
export function assertOpenCodeVoiceAllowed() {
  if (isEnterpriseMode()) throw new OpenCodeVoiceError(ENTERPRISE_MODE_ERROR, 403);
}
function directory() {
  const env = readLaunchEnvironment();
  if (!env) return null;
  if (env.OPENCODE_CONFIG_DIR) return path.resolve(env.OPENCODE_CONFIG_DIR);
  const home = env.HOME || env.USERPROFILE;
  const root = env.XDG_CONFIG_HOME || (home && path.join(home, '.config'));
  return root ? path.join(root, 'opencode') : null;
}
const OPENAI_TTS_1_VOICES = ['nova', 'alloy', 'ash', 'coral', 'echo', 'fable', 'onyx', 'sage', 'shimmer'];
const OPENAI_VOICES = [...OPENAI_TTS_1_VOICES, 'ballad', 'verse', 'marin', 'cedar'];
const GEMINI_VOICES = [
  'Kore', 'Achernar', 'Achird', 'Algenib', 'Algieba', 'Alnilam', 'Aoede', 'Autonoe', 'Callirrhoe', 'Charon',
  'Despina', 'Enceladus', 'Erinome', 'Fenrir', 'Gacrux', 'Iapetus', 'Laomedeia', 'Leda', 'Orus', 'Puck',
  'Pulcherrima', 'Rasalgethi', 'Sadachbia', 'Sadaltager', 'Schedar', 'Sulafat', 'Umbriel', 'Vindemiatrix',
  'Zephyr', 'Zubenelgenubi',
];
function voices(id: string) {
  if (/(^|\/)tts-1(-hd)?(-|$)/.test(id)) return OPENAI_TTS_1_VOICES;
  if (/(^|\/)gpt-.*-tts(-|$)/.test(id)) return OPENAI_VOICES;
  return /(^|\/)gemini-.*-tts(-|$)/.test(id) ? GEMINI_VOICES : [];
}
const compare = (a: API.OpenCodeVoiceModel, b: API.OpenCodeVoiceModel) => a.provider.localeCompare(b.provider) || a.name.localeCompare(b.name);
const catalog = binding<(models: readonly ModelInfo[], names: Map<string, string>, lookup: typeof voices, order: typeof compare) => API.OpenCodeVoiceModels>('speech.catalog');
export async function readOpenCodeVoiceModels(): Promise<API.OpenCodeVoiceModels> {
  if (isEnterpriseMode()) return { status: 'enterprise' };
  const dir = directory();
  const signal = AbortSignal.timeout(10000);
  const client = getSmallModelClient(dir, { signal, timeoutMs: 10000 });
  if (!client) throw new Error('OpenCode is not running');
  if (isOpenCodeOlderThan((await client.server.info()).version, '2.6.0')) return { status: 'unsupported' };
  if (!dir) return { status: 'external' };
  if (!await waitForLocationPlugins(client, signal)) throw new Error(LOCATION_PLUGINS_NOT_READY);
  const [models, providers] = await Promise.all([client.model.list({ types: ['speech', 'transcription'] }), client.provider.list()]);
  return catalog(models.data, new Map(providers.data.map(p => [p.id, p.name])), voices, compare);
}
type SpeechRequest = { -readonly [K in keyof ExperimentalGenerateSpeechInput]: ExperimentalGenerateSpeechInput[K] };
type TranscriptionRequest = { -readonly [K in keyof ExperimentalGenerateTranscriptionInput]: ExperimentalGenerateTranscriptionInput[K] };
type Client = NonNullable<ReturnType<typeof getSmallModelClient>>;
async function generate<T>(model: string, signal: AbortSignal, send: (client: Client, bounded: AbortSignal) => Promise<T>) {
  assertOpenCodeVoiceAllowed();
  const dir = directory();
  if (!dir) throw new OpenCodeVoiceError('OpenCode voice needs the OpenCode server managed by OpenChamber. Choose another source in Settings > Voice.', 409);
  const deadline = AbortSignal.timeout(180000);
  const bounded = AbortSignal.any([signal, deadline]);
  const client = getSmallModelClient(dir, { signal: bounded, timeoutMs: 180000 });
  if (!client) throw new OpenCodeVoiceError('OpenCode is not running', 503);
  for (let attempt = 0; ; attempt++) {
    try { return await send(client, bounded); }
    catch (error) {
      signal.throwIfAborted();
      if (deadline.aborted) throw new OpenCodeVoiceError(`${model} did not finish within 3 minutes`, 504);
      const info = tagged.safeParse(error).data;
      if (info?._tag === 'ModelNotFoundError' && attempt < 3) {
        await delay(500 * 2 ** attempt, undefined, { signal: bounded });
        continue;
      }
      const message = info?.message || (error instanceof Error ? error.message : String(error));
      const mapped = failure(info?._tag ?? '', message, model, OpenCodeVoiceError);
      if (mapped) throw mapped;
      const version = await client.server.info().then(data => data.version, () => null);
      if (version !== null && isOpenCodeOlderThan(version, '2.6.0')) throw new OpenCodeVoiceError(`OpenCode ${version} has no voice models. Update it to 2.6.0 or newer.`, 409);
      throw new OpenCodeVoiceError(`${model}: ${message}`, 502);
    }
  }
}
export const generateOpenCodeSpeech: typeof API.generateOpenCodeSpeech = async ({ model, text, voice, signal }) => {
  const ref = parseOpenCodeVoiceModel(model);
  const name = `${ref.providerID}/${ref.id}`;
  const request: SpeechRequest = { model: ref, text };
  if (voice?.trim()) request.voice = voice.trim();
  const { audio, pcm } = await generate(name, signal, async (client, bounded) => {
    const speak = (format: 'mp3' | 'pcm') => client.experimental.generate.speech({ ...request, format }, { signal: bounded });
    try { return { audio: await speak('mp3'), pcm: false }; }
    catch (error) {
      const info = tagged.safeParse(error).data;
      if (info?._tag !== 'InvalidRequestError' || !info.message.includes('only accepts raw PCM as an explicit format')) throw error;
      return { audio: await speak('pcm'), pcm: true };
    }
  });
  const buffer = Buffer.from(audio);
  if (!buffer.length) throw new OpenCodeVoiceError(`${name} returned no audio`, 502);
  const contentType = sniff(buffer.toString('hex', 0, 8), buffer[1] ?? 0);
  if (contentType) return { buffer, contentType };
  if (pcm && buffer.length % 2 === 0) return { buffer: pcm16ToWav(buffer, 24000), contentType: 'audio/wav' };
  throw new OpenCodeVoiceError(`${name} returned audio in an unrecognized format`, 502);
};
export const transcribeWithOpenCode: typeof API.transcribeWithOpenCode = async ({ model, wav, language, prompt, signal }) => {
  const ref = parseOpenCodeVoiceModel(model);
  const audio = { data: wav.toString('base64'), mime: 'audio/wav', name: 'audio.wav' };
  const input: TranscriptionRequest = { model: ref, audio };
  if (language) input.language = language;
  if (prompt) input.prompt = prompt;
  const response = await generate(`${ref.providerID}/${ref.id}`, signal,
    (client, bounded) => client.experimental.generate.transcription(input, { signal: bounded }));
  return response.text;
};
