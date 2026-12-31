import type { JsonValue } from '../magic-prompts/runtime.js';
import { binding } from '../../native.js';
import { readBoundedResponseText } from '../guests/response-body.js';
import { echoesKey } from './keyed-call.js';
import type { VoiceListAnswer, listCustomServerVoices as list } from '../../../contracts/lib/tts/voices.js';
export type { VoiceListAnswer } from '../../../contracts/lib/tts/voices.js';

const ids = binding<(value: JsonValue) => string[]>('speech.ids');
const status = binding<(code: number, samePath: boolean) => VoiceListAnswer | undefined>('speech.status');
export function parseVoiceList(text: string) {
  try { return ids(JSON.parse(text)); } catch { return []; }
}

export const listCustomServerVoices: typeof list = async (baseURL, { apiKey, providerKey } = {}, timeoutMs = 5000) => {
  const url = `${baseURL}/audio/voices`;
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${providerKey || apiKey || 'not-required'}` },
      signal: AbortSignal.timeout(timeoutMs), redirect: 'manual',
    });
    const location = response.headers.get('location');
    const destination = location && URL.parse(location, url);
    const early = status(response.status, Boolean(destination && destination.pathname.replace(/\/$/, '').endsWith('/audio/voices')));
    if (early) {
      await response.body?.cancel().catch(() => undefined);
      return early;
    }
    const body = await readBoundedResponseText(response, 1024 * 1024);
    if (body.tooLarge) return { code: 'list_too_large' };
    const voices = parseVoiceList(body.text);
    return echoesKey(providerKey, ...voices) ? { code: 'upstream_error' } : { voices };
  } catch { return { code: 'unreachable' }; }
};
