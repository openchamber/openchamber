import { isString } from '../shared/object-guards.js';
import { binding } from '../../native.js';
import { isEnterpriseMode } from '../enterprise-mode.js';
import type * as API from '../../../contracts/lib/tts/base-url.js';

const normalize = binding<(url: URL | null | undefined, enterprise: typeof isEnterpriseMode, allow: string, runtime: string) => ReturnType<typeof API.normalizeCustomOpenAIBaseURL>>('speech.base');
export const normalizeCustomOpenAIBaseURL: typeof API.normalizeCustomOpenAIBaseURL = input => {
  const text = isString(input) ? input.trim() : '';
  return normalize(text ? URL.parse(text) : undefined, isEnterpriseMode,
    process.env.OPENCHAMBER_ALLOW_REMOTE_OPENAI_COMPAT_URLS?.trim().toLowerCase() ?? '',
    process.env.OPENCHAMBER_RUNTIME?.trim().toLowerCase() ?? '');
};
