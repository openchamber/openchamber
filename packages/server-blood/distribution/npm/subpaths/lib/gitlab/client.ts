import { createRequire } from 'node:module';
import { binding } from '../../native.js';
import { isPlainObject } from './validation.js';
import { isInsecureHttpOrigin } from '../source-control/origin-instance.js';
import type { GitLabClientOptions, GitLabDownloadOptions, GitLabRequester, GitLabRequesterOptions, GitLabRequesterService } from '../../../contracts/lib/gitlab/client.js';
export type * from '../../../contracts/lib/gitlab/client.js';

const load = createRequire(import.meta.url);
type Fields = NonNullable<GitLabRequesterOptions['searchParams']>;
const queryString = binding<(fields: Fields, plain: typeof isPlainObject) => string>('forges.labQuery');
const bodyFields = binding<(fields: Fields, plain: typeof isPlainObject) => Fields>('forges.labBody');
const redirect = binding<(url: URL, location: string | null, insecure: typeof isInsecureHttpOrigin) => URL>('forges.labRedirect');
const action = binding<(status: number, type: string, ok: boolean, method: string, attempt: number) => string>('forges.action');

async function decode(response: Response, stream: boolean) {
  if (stream) return response.body;
  if (response.status === 204) return null;
  const type = response.headers.get('content-type')?.split(';')[0]?.trim();
  if (type === 'application/json') return (await response.json()) || {};
  return type?.startsWith('text/') ? response.text() : response.blob();
}

async function serviceError(request: Request, response: Response) {
  const content = await response.text().catch(() => '');
  let description = content;
  if (response.headers.get('content-type')?.includes('application/json')) {
    try {
      const data = JSON.parse(description);
      const info = data?.error || data?.message || '';
      description = typeof info === 'string' ? info : JSON.stringify(info);
    } catch { description = content; }
  }
  return new Error(description || `GitLab request failed with status ${response.status}`, { cause: { description, request, response } });
}

export function createGitLabClient({ origin, token, tokenType, fetch: send = request => fetch(request) }: GitLabClientOptions) {
  const { Gitlab }: typeof import('@gitbeaker/rest') = load('@gitbeaker/rest');
  function requesterFn(service: GitLabRequesterService): GitLabRequester {
    const verb = (method: string) => async (endpoint: string, options: GitLabRequesterOptions = {}) => {
      const headers = { ...service.headers };
      if (options.sudo) headers.sudo = String(options.sudo);
      let body: BodyInit | null = null;
      if (options.body instanceof FormData) body = options.body;
      else if (options.body) {
        body = JSON.stringify(bodyFields(options.body, isPlainObject));
        headers['content-type'] = 'application/json';
      }
      const [auth] = Object.entries(service.authHeaders ?? {});
      if (auth) headers[auth[0]] = await auth[1]();
      const url = new URL(endpoint, service.url.endsWith('/') ? service.url : `${service.url}/`);
      url.search = queryString(options.searchParams ?? {}, isPlainObject);
      for (let attempt = 1; ; attempt++) {
        const request = new Request(url, { method, headers, body, signal: options.signal ?? null, redirect: 'error' });
        const response = await send(request);
        if (response.ok) return {
          body: await decode(response, options.asStream ?? false), headers: Object.fromEntries(response.headers), status: response.status,
        };
        if (action(response.status, response.type, false, method, attempt) !== 'retry') throw await serviceError(request, response);
        await response.body?.cancel().catch(() => {});
        await new Promise(resolve => setTimeout(resolve, 250 * 2 ** attempt));
      }
    };
    return { get: verb('GET'), post: verb('POST'), put: verb('PUT'), patch: verb('PATCH'), delete: verb('DELETE') };
  }
  return new Gitlab({ host: origin, ...(tokenType === 'oauth' ? { oauthToken: token } : { token }), requesterFn });
}

export function createGitLabDownloader({ origin, token, tokenType, fetch: send = request => fetch(request) }: GitLabClientOptions) {
  const auth: Record<string, string> = tokenType === 'oauth' ? { authorization: `Bearer ${token}` } : { 'private-token': String(token) };
  return async (path: string, { range, signal }: GitLabDownloadOptions = {}) => {
    const headers: Record<string, string> = range ? { range } : {};
    const url = new URL(`api/v4/${path}`, `${origin}/`);
    const response = await send(new Request(url, { headers: { ...headers, ...auth }, signal: signal ?? null, redirect: 'manual' }));
    if (response.status < 300 || response.status >= 400) return response;
    await response.body?.cancel().catch(() => {});
    const next = redirect(url, response.headers.get('location'), isInsecureHttpOrigin);
    return send(new Request(next, { headers, signal: signal ?? null, redirect: 'error' }));
  };
}
