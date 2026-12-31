import { binding } from './native.js';
import { normalizeCustomOpenAIBaseURL } from './lib/tts/base-url.js';
import { createEndpointPathFetch, normalizeEndpointPath } from './lib/tts/endpoint-path.js';
import type { ClientOptions, SpeechClientOptions } from 'openai';
import type { SpeechOptions } from '../contracts/lib/tts/service.js';
import type { TranscribeAudioOptions } from '../contracts/lib/tts/stt.js';

const options = binding<(input: SpeechOptions | TranscribeAudioOptions, stt: boolean,
  base: typeof normalizeCustomOpenAIBaseURL, endpoint: typeof normalizeEndpointPath, rewrite: typeof createEndpointPathFetch) => SpeechClientOptions | null>('speech.options');
export function clientOptions(input: SpeechOptions, stt: false): ClientOptions | null;
export function clientOptions(input: TranscribeAudioOptions, stt: true): SpeechClientOptions;
export function clientOptions(input: SpeechOptions | TranscribeAudioOptions, stt: boolean): SpeechClientOptions | ClientOptions | null {
  return options(input, stt, normalizeCustomOpenAIBaseURL, normalizeEndpointPath, createEndpointPathFetch);
}
export const mediaType = binding<(mime: string | null, extension: boolean) => string | null>('speech.mime');
