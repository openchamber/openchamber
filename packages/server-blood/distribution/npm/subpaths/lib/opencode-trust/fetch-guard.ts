import { createSessionDirectoryResolver } from './session-directory.js';
import type { OpenCodeTrust, SessionDirectoryOptions, OpenCodeTrustJsonBody } from './contracts.js';

const notices = new WeakMap<RequestInit, () => void>();

export function noticeWhenSent(init: RequestInit, notice: () => void) {
  notices.set(init, notice);
  return init;
}

async function readBody(input: RequestInfo | URL, init?: RequestInit): Promise<OpenCodeTrustJsonBody | undefined> {
  if (init?.body != null) {
    if (init.body instanceof ReadableStream) throw new Error('Cannot read a streamed body');
    return new Response(init.body).json();
  }
  if (input instanceof Request) return JSON.parse(await input.clone().text());
  return undefined;
}

export function guardOpenCodeFetch({ fetchImpl, openCodeTrust, buildOpenCodeUrl, getOpenCodeAuthHeaders }:
  SessionDirectoryOptions & { openCodeTrust: OpenCodeTrust }): typeof fetch {
  const resolveSessionDirectory = createSessionDirectoryResolver({ fetchImpl, buildOpenCodeUrl, getOpenCodeAuthHeaders });
  return async (input, init) => {
    const send = () => {
      if (init) notices.get(init)?.();
      return fetchImpl(input, init);
    };
    const request = input instanceof Request ? input : undefined;
    let url: URL;
    let origin: string;
    try {
      url = new URL(request?.url ?? String(input));
      origin = new URL(buildOpenCodeUrl('/', '')).origin;
    } catch {
      return send();
    }
    if (url.origin !== origin) return send();
    const headers = new Headers(request?.headers);
    new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
    const refusal = await openCodeTrust.refusalFor({
      resolveSessionDirectory,
      method: init?.method ?? request?.method ?? 'GET',
      path: url.pathname + url.search,
      headers: Object.fromEntries(headers),
      readBody: () => readBody(input, init),
    });
    if (!refusal) return send();
    return new Response(JSON.stringify(refusal.body), {
      headers: { 'content-type': 'application/json' },
      status: refusal.status,
    });
  };
}
