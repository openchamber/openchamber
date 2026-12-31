import { binding } from '../../native.js';
import { gitHubApiBaseUrl } from './api-host.js';

type Contract = typeof import('../../../contracts/lib/github/media.js');
type Request = Contract['gitHubMediaRequest'];
export const gitHubMediaRequest = binding<(api: typeof gitHubApiBaseUrl, ...args: Parameters<Request>) => ReturnType<Request>>(
  'github.mediaRequest',
).bind(null, gitHubApiBaseUrl);
export const decodeGitHubMediaSecret = binding<Contract['decodeGitHubMediaSecret']>('github.decodeMedia');
export const sniffMediaType = binding<Contract['sniffMediaType']>('github.sniff');
const headers = binding<(raw: boolean, token?: string, range?: string) => Record<string, string>>('github.mediaHeaders');
const redirect = binding<(location: string | null, base: string) => string>('github.redirect');
type Action = 'return' | 'retry' | 'sniff' | 'unsupported' | 'redirect';
const action = binding<(response: Response, more: boolean, redirected: boolean) => Action>('github.mediaAction');

async function withType(response: Response, stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (length < 12) {
    const chunk = await reader.read();
    if (chunk.done) break;
    length += chunk.value.length;
    chunks.push(chunk.value);
  }
  const prefix = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    prefix.set(chunk, offset);
    offset += chunk.length;
  }
  const mime = sniffMediaType(prefix);
  if (!mime) {
    await reader.cancel().catch(() => undefined);
    return new Response(null, { status: 415 });
  }
  const fields = new Headers(response.headers);
  fields.set('content-type', mime);
  for (const key of ['content-length', 'content-range', 'accept-ranges', 'content-encoding']) fields.delete(key);
  return new Response(new ReadableStream<Uint8Array>({
    start: controller => controller.enqueue(prefix),
    async pull(controller) {
      const chunk = await reader.read();
      if (chunk.done) controller.close();
      else controller.enqueue(chunk.value);
    },
    cancel: reason => reader.cancel(reason),
  }), { headers: fields, statusText: response.statusText });
}

export const readGitHubMedia: Contract['readGitHubMedia'] = async ({ secret, instance, repository, token, range, signal, fetch: send = fetch }) => {
  const { urls, raw } = gitHubMediaRequest(secret, instance, repository);
  const timeout = new AbortController();
  const handle = setTimeout(() => timeout.abort(), 20_000);
  try {
    const combined = AbortSignal.any([signal, timeout.signal]);
    for (const [index, url] of urls.entries()) {
      const more = index + 1 < urls.length;
      let response = await send(url, { signal: combined, redirect: 'manual', headers: headers(raw, token, range) });
      let next = action(response, more, false);
      if (next === 'redirect') {
        await response.body?.cancel().catch(() => undefined);
        response = await send(redirect(response.headers.get('location'), url), {
          signal: combined, redirect: 'error', headers: headers(raw, undefined, range),
        });
        next = action(response, more, true);
      }
      if (next === 'return') return response;
      if (next === 'sniff' && response.body) return await withType(response, response.body);
      const cancelled = response.body?.cancel().catch(() => undefined);
      if (next === 'unsupported') return new Response(null, { status: 415 });
      await cancelled;
    }
    throw Object.assign(new Error('GitHub attachment target is invalid'), { status: 400 });
  } finally {
    clearTimeout(handle);
  }
};
