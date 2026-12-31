import { expect, test } from 'bun:test';
import { clearRuntimeAuthCredentialProvider, setRuntimeAuthCredentialProvider } from '@/lib/runtime-auth';
import { captureRuntimeInstance, getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { getRuntimeUrlResolver, setRuntimeUrlResolver } from '@/lib/runtime-url';
import { publicationRequest, publicationScope } from './publication';

test('a PR retains its publication after rebinding and new commits, separately from other repositories', () => {
  const context = {
    provider: 'github' as const, instance: 'github.com', repositoryId: 'repo-1', directory: '/repo',
    bindingRevision: 1, primaryRemote: 'origin', accountId: 'account',
  };
  const source = { kind: 'pr' as const, number: 42, revision: 'a' };
  const key = publicationScope('/repo', { source, context });
  expect(publicationScope('/repo', {
    source: { ...source, revision: 'b' }, context: { ...context, bindingRevision: 2, primaryRemote: 'upstream' },
  })).toBe(key);
  expect(publicationScope('/repo', { source, context: { ...context, repositoryId: 'repo-2' } })).not.toBe(key);
});

test('switching servers during credential preparation cancels the walkthrough upload', async () => {
  const original = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
  const resolver = getRuntimeUrlResolver();
  const fetch = globalThis.fetch;
  const sent: string[] = [];
  let release = () => {};
  const credentials = new Promise<null>(resolve => { release = () => resolve(null); });
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    sent.push(String(input));
    return Response.json({ publication: null });
  }, fetch);
  try {
    switchRuntimeEndpoint({ apiBaseUrl: 'https://first.example', runtimeKey: 'first' });
    setRuntimeAuthCredentialProvider(() => credentials);
    const upload = publicationRequest({ scope: 'test', current: captureRuntimeInstance() }, { action: 'create', html: '<p>Local</p>' });
    switchRuntimeEndpoint({ apiBaseUrl: 'https://second.example', runtimeKey: 'second' });
    release();
    await expect(upload).rejects.toThrow('The server changed before the request was sent.');
    expect(sent.filter(url => url.includes('/share-pages/walkthrough'))).toEqual([]);
  } finally {
    release();
    switchRuntimeEndpoint(original);
    clearRuntimeAuthCredentialProvider();
    setRuntimeUrlResolver(resolver);
    globalThis.fetch = fetch;
  }
});
