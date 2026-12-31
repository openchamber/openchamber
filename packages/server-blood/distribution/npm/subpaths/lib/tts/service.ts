import { isRecord } from '../shared/object-guards.js';
import type { SpeechCreateParams } from 'openai/resources/audio/speech';
import type OpenAI from 'openai';
import { binding } from '../../native.js';
import { clientOptions, mediaType } from '../../speech-sdk.js';
import { readOpenCodeCredentials } from '../opencode/auth.js';
import { loadOpenAI } from './openai-sdk.js';
import { echoesKey, failureStatus, KeyedCallRefusal, keyedCallFailure, keyedCallRefused } from './keyed-call.js';
import type { SpeechOptions } from '../../../contracts/lib/tts/service.js';
export type { SpeechOptions } from '../../../contracts/lib/tts/service.js';

export const TTS_VOICES = 'alloy ash ballad coral echo fable nova onyx sage shimmer verse marin cedar'.split(' ');
const selectKey = binding<(credentials: Awaited<ReturnType<typeof readOpenCodeCredentials>>) => string | null>('speech.key');
const message = (error: Parameters<typeof isRecord>[0]) => isRecord(error) ? error.message : undefined;
async function readKey() {
  if (process.env.OPENAI_API_KEY) return process.env.OPENAI_API_KEY;
  try { return selectKey(await readOpenCodeCredentials()); }
  catch (error) {
    console.warn('[TTSService] Failed to read OpenCode credentials:', message(error));
    return null;
  }
}
export class TTSService {
  _client: OpenAI | null = null;
  _lastApiKey: string | null = null;
  async _getClient() {
    const apiKey = await readKey();
    if (apiKey && (!this._client || this._lastApiKey !== apiKey)) {
      const SDK = await loadOpenAI();
      this._client = new SDK({ apiKey });
      this._lastApiKey = apiKey;
    }
    return this._client;
  }
  async isAvailable() { return Boolean(await readKey()); }
  async generateSpeechStream(options: SpeechOptions) {
    const config = clientOptions(options, false);
    const client = config ? new (await loadOpenAI())(config) : await this._getClient();
    if (!client) throw new Error('TTS service not available. Configure OpenAI in OpenCode, provide an API key, or set a custom server URL in settings.');
    const { text, voice = 'coral', model = 'gpt-4o-mini-tts', speed = 1, instructions, providerKey } = options;
    if (!text.trim()) throw new Error('Text is required for TTS');
    try {
      const params: SpeechCreateParams = { model, voice, input: text, speed, response_format: 'mp3' };
      if (!config?.baseURL && instructions) params.instructions = instructions;
      console.log('[TTSService] Generating speech — model:', model, 'voice:', voice, 'baseURL:', config?.baseURL ?? '(openai)');
      const response = await client.audio.speech.create(params);
      const buffer = Buffer.from(await response.arrayBuffer());
      const header = response.headers.get('content-type');
      const contentType = providerKey ? mediaType(header, false) : header ?? 'audio/mpeg';
      if (contentType === null || echoesKey(providerKey, buffer)) throw keyedCallRefused('Speech');
      return { buffer, contentType };
    } catch (error) {
      if (error instanceof KeyedCallRefusal) throw error;
      if (providerKey) throw keyedCallFailure('Speech', failureStatus.safeParse(error).data?.status);
      console.error('[TTSService] Error generating speech:', error);
      throw new Error(`Failed to generate speech: ${message(error) || 'Unknown error'}`);
    }
  }
}
export const ttsService = new TTSService();
