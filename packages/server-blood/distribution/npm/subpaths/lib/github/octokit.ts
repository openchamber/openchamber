import { createHash } from 'node:crypto';
import { Octokit } from '@octokit/rest';
import { binding } from '../../native.js';
import { gitHubApiBaseUrl } from './api-host.js';
import * as auth from './auth.js';
import { forgetGhCliToken, getGhCliToken } from './gh-cli-credential.js';
import { findGhCliLogin, getGhCliLoginToken } from './gh-cli-logins.js';
import { isTrustedGitHubHostOrStored } from './host-trust.js';

type API = typeof import('../../../contracts/lib/github/octokit.js');
type Options = Parameters<API['getOctokitForHost']>[1];
type Cached = { etag: string; headers: Headers; body: ArrayBuffer };
const cache = new Map<string, Cached>();
const remember = binding<(cache: Map<string, Cached>, key: string, value: Cached) => void>('ghc.cache');

function transport(identity: string, host: string) {
  return async (url: RequestInfo | URL, options: RequestInit = {}) => {
    const get = (options.method || 'GET').toUpperCase() === 'GET';
    const key = `${identity}\n${url}`;
    const prior = get ? cache.get(key) : undefined;
    let init = options;
    if (prior) init = { ...init, headers: { ...init.headers, 'if-none-match': prior.etag } };
    if (host && host !== 'github.com') init = { ...init, redirect: 'error' };
    if (!init.signal) init = { ...init, signal: AbortSignal.timeout(8000) };
    const response = await fetch(url, init);
    if (prior && response.status === 304) {
      remember(cache, key, prior);
      return new Response(prior.body, { status: 200, headers: prior.headers });
    }
    const etag = get && response.ok && response.headers.get('etag');
    if (!etag) return response;
    const body = await response.arrayBuffer();
    remember(cache, key, { body, etag, headers: response.headers });
    return new Response(body, { status: response.status, headers: response.headers });
  };
}
const unauthorized = (error: unknown) => error && typeof error === 'object' && 'status' in error && error.status === 401;
export const createOctokit: API['createOctokit'] = (token, account = '', host = '') => {
  const hash = createHash('sha256').update(account).update('\0');
  if (typeof token === 'string') hash.update(token);
  else if (ArrayBuffer.isView(token)) hash.update(new Uint8Array(token.buffer, token.byteOffset, token.byteLength));
  else throw new TypeError('Expected a GitHub token');
  const identity = `github:${hash.digest('base64url')}`;
  const instance = String(host ?? '').trim().toLowerCase();
  const options: ConstructorParameters<typeof Octokit>[0] = {
    auth: token, request: { fetch: transport(identity, host) },
    log: {
      debug() {}, info() {}, warn: console.warn.bind(console),
      error(message: string, ...args: unknown[]) {
        if (!/^GET \/user\/emails\b.* - (403|404)\b/.test(message)) console.error(message, ...args);
      },
    },
  };
  if (instance && instance !== 'github.com') options.baseUrl = gitHubApiBaseUrl(instance);
  const client = new Octokit(options);
  client.hook.error('request', error => {
    if (unauthorized(error)) forgetGhCliToken(instance, token);
    throw error;
  });
  return Object.defineProperties(client, {
    openChamberCacheIdentity: { value: identity }, openChamberHost: { value: instance || 'github.com' },
  });
};
function attach(client: Octokit, instance: string, accountId: string | null | undefined, persisted: boolean, options: Options = {}) {
  client.hook.error('request', async error => {
    const identity = { provider: 'github', instance, accountId };
    Object.assign(error, { sourceControlIdentity: identity, sourceControlPersistedAccount: persisted });
    if (unauthorized(error)) {
      await options.onUnauthorized?.(identity, persisted);
      Object.assign(error, { sourceControlInvalidated: true });
    }
    throw error;
  });
}
const api = {
  ...auth, attach, createOctokit, isTrustedGitHubHostOrStored, findGhCliLogin, getGhCliToken, getGhCliLoginToken,
  cliId: /^([^#]+)#cli:(\d+)$/,
};
type Resolvers = { default: API['getOctokitOrNull']; cli: API['getGitHubCliCredential']; host: API['getOctokitForHost']; account: API['getOctokitForAccountId'] };
const resolve = binding<<K extends keyof Resolvers>(context: typeof api, kind: K, ...args: Parameters<Resolvers[K]>) => ReturnType<Resolvers[K]>>('ghc.resolve');
export const getOctokitCacheIdentity: API['getOctokitCacheIdentity'] = client => client?.openChamberCacheIdentity || '';
export const selectTokenForHost = binding<API['selectTokenForHost']>('ghc.select');
export const getOctokitOrNull: API['getOctokitOrNull'] = host => resolve(api, 'default', host);
export const getGitHubCliCredential: API['getGitHubCliCredential'] = (id, revision) => resolve(api, 'cli', id, revision);
export const getOctokitForHost: API['getOctokitForHost'] = (host, opts = {}) => resolve(api, 'host', host, opts);
export const getOctokitForAccountId: API['getOctokitForAccountId'] = (id, opts = {}) => resolve(api, 'account', id, opts);
