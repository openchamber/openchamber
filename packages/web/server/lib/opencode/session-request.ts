import { assertOpenCodeApiResponse } from './prompt-response.js';
import { unwrapOpenCodeResponse } from './response-envelope.js';

interface OpenCodeRequestDependencies {
  buildOpenCodeUrl: (route: string, query: string) => string | URL;
  getOpenCodeAuthHeaders: () => Record<string, string>;
  fetchImpl: typeof fetch;
  timeoutMs: number;
}

type OpenCodeRequestHeaders = { Accept: string; 'Content-Type'?: string };

interface OpenCodeRequestOptions {
  method?: string;
  body?: object;
  query?: Record<string, string>;
}

export const createOpenCodeRequest = ({ buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl, timeoutMs }: OpenCodeRequestDependencies) => (
  async (route: string, { method = 'GET', body, query }: OpenCodeRequestOptions = {}) => {
    const base = buildOpenCodeUrl(route, '');
    const search = new URLSearchParams(query ?? {}).toString();
    const headers: OpenCodeRequestHeaders = { Accept: 'application/json', ...getOpenCodeAuthHeaders() };
    const init: RequestInit = { method, headers, signal: AbortSignal.timeout(timeoutMs) };
    if (body) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const response = await fetchImpl(search ? `${base}?${search}` : base, init);
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      const message = `OpenCode ${method} ${route} failed with ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`;
      throw Object.assign(new Error(message), { status: response.status, detail });
    }
    assertOpenCodeApiResponse(response, `OpenCode ${method} ${route}`);
    return unwrapOpenCodeResponse(await response.json().catch(() => null));
  }
);
