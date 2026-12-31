import type OpenAI from 'openai';
let loading: Promise<typeof OpenAI> | undefined;
export function loadOpenAI() {
  return loading ??= import('openai').then(sdk => sdk.default);
}
