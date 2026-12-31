import { assertOpenCodeApiResponse } from './prompt-response.js';
import { unwrapOpenCodeResponse } from './response-envelope.js';

interface RequestOptions {
  method?: string;
  body?: object;
  query?: Record<string, string>;
}

export function createOpenCodeRequest({ buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl, timeoutMs }: {
  buildOpenCodeUrl(path: string, query: string): string | URL;
  getOpenCodeAuthHeaders(): Record<string, string>;
  fetchImpl: typeof fetch;
  timeoutMs: number;
}) {
  return async (route: string, { method = 'GET', body, query }: RequestOptions = {}) => {
    const url = buildOpenCodeUrl(route, '');
    const params = new URLSearchParams(query).toString();
    const headers = {
      Accept: 'application/json', ...getOpenCodeAuthHeaders(), ...(body && { 'Content-Type': 'application/json' }),
    };
    const init: RequestInit = { method, headers, signal: AbortSignal.timeout(timeoutMs) };
    if (body) init.body = JSON.stringify(body);
    const response = await fetchImpl(params ? `${url}?${params}` : url, init);
    const operation = `OpenCode ${method} ${route}`;
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      const message = `${operation} failed with ${response.status}${detail && `: ${detail.slice(0, 200)}`}`;
      throw Object.assign(new Error(message), { status: response.status, detail });
    }
    assertOpenCodeApiResponse(response, operation);
    return unwrapOpenCodeResponse(await response.json().catch(() => null));
  };
}
