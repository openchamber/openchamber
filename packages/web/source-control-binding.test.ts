import { expect, test } from 'vitest';
import type { SourceControlRepositoryBinding, SourceControlRepositoryContext } from '@openchamber/ui/lib/api/types';

import * as server from './server/lib/source-control/binding-contract';
import * as serverIds from './server/lib/source-control/provider-id';
import * as page from '../ui/browser/src/api/source-control-binding';

const endpoint = (fingerprint: string, displayUrl = 'https://example.com/team/repo.git') => ({ displayUrl, fingerprint });
const https = { status: 'available', transport: 'https', provider: 'gerrit', instance: 'https://review.example.com', source: 'pat', username: 'alice', providerUserId: 'https://review.example.com#7' };
const valid = {
  repositoryId: 'repo_one', revision: 1, state: 'bound', configRevision: 'config',
  providers: [{ provider: 'gerrit', instance: 'https://review.example.com', accountId: 'one', primaryRemote: 'origin', readiness: 'ready', endpoint: endpoint('fetch'), repository: { owner: 'team', name: 'repo' } }],
  remotes: [
    { name: 'origin', fetch: endpoint('fetch'), push: endpoint('push'), mode: 'managed', credentialId: 'credential', readiness: 'ready', inherited: true, presentation: https },
    { name: 'mirror', fetch: endpoint('m'), push: endpoint('m'), mode: 'anonymous', readiness: 'ready' },
  ],
  auxiliary: [{ kind: 'lfs', endpoint: endpoint('lfs'), mode: 'system', readiness: 'ready' }],
};

// Every field of the answer, replaced by each of these in turn or removed.
const values: unknown[] = [
  undefined, null, '', 0, 1.5, 2, true, 'x', ' x', [], {}, 'bound', 'needs-attention', 'ready', 'confirmation-required', 'account-unavailable', 'config-changed',
  'managed', 'system', 'anonymous', 'submodule', 'lfs', 'github', 'ext-forge', 'ext-', 'Gerrit', 'alice:x', 'jane@corp.com', 'jane\u0085',
  'https://review.example.com', 'https://review.example.com/', 'http://review.example.com', 'http://127.0.0.2:8080', 'http://nas.lan', 'http://[fd12::1]', 'review.example.com',
  'https://review.example.com#member:mona', `https://review.example.com#${'1'.repeat(300)}`, 'git@github_work:team/repo.git', 'git@_bad:team/repo.git', 'ssh://git@example.com/team/repo.git',
  'https://user@example.com/team/repo.git', 'https://example.com/team/%2e%2e/repo.git', 'https://example.com/', 'http://example.com/team/repo.git', 'x'.repeat(129),
  { status: 'unavailable' }, { status: 'unavailable', extra: 1 }, { status: 'available', transport: 'ssh', fingerprint: `SHA256:${'A'.repeat(43)}` }, { status: 'available', transport: 'ssh', fingerprint: 'SHA256:A' },
  { ...https, provider: 'ext-forge', providerUserId: 'https://review.example.com#member:mona' }, { ...https, instance: 'http://nas.lan', providerUserId: 'http://nas.lan#7' },
];
const paths = (value: unknown, prefix: string[] = []): string[][] => [prefix, ...(value !== null && typeof value === 'object'
  ? Object.entries(value).flatMap(([key, child]) => paths(child, [...prefix, key])) : [])];
const changed = (path: string[], change: (holder: Record<string, unknown>, key: string) => void) => {
  const root = { value: structuredClone(valid) } as Record<string, unknown>;
  let holder = root;
  for (const key of ['value', ...path].slice(0, -1)) holder = holder[key] as Record<string, unknown>;
  change(holder, ['value', ...path].at(-1) ?? '');
  return root.value as SourceControlRepositoryBinding;
};
const outcome = (parse: (value: SourceControlRepositoryBinding) => unknown, value: SourceControlRepositoryBinding) => {
  try {
    return { value: parse(value) };
  } catch (error) {
    return { error: String(error), code: (error as { code?: string }).code };
  }
};

test('the page accepts and refuses the same bindings as the web server', () => {
  let accepted = 0;
  let refused = 0;
  const compare = (value: SourceControlRepositoryBinding, label: string) => {
    const expected = outcome(server.parseBindingResponse, value);
    if ('value' in expected) accepted += 1; else refused += 1;
    expect(outcome(page.parseBindingResponse, value), label).toEqual(expected);
  };
  for (const path of paths(valid)) {
    for (const value of values) compare(changed(path, (holder, key) => { holder[key] = value; }), `${path.join('.')} = ${JSON.stringify(value)}`);
    compare(changed(path, (holder, key) => { delete holder[key]; }), `${path.join('.')} removed`);
    compare(changed(path, (holder) => { holder.unknown = 1; }), `${path.join('.')} with an unknown field beside it`);
  }
  compare(changed(['remotes'], (holder) => { holder.remotes = [valid.remotes[0], valid.remotes[0]]; }), 'repeated remote');
  compare(changed(['auxiliary'], (holder) => { holder.auxiliary = Array.from({ length: 257 }, (_, index) => ({ ...valid.auxiliary[0], endpoint: endpoint(`f${index}`) })); }), 'too many auxiliary');
  expect(accepted).toBeGreaterThan(50);
  expect(refused).toBeGreaterThan(500);
});

test('the page projects readiness and reads identities as the web server does', () => {
  const binding = valid as SourceControlRepositoryBinding;
  for (const [fetch, push, name] of [['fetch', 'push', 'origin'], ['other', 'push', 'origin'], ['fetch', 'other', 'origin'], ['fetch', 'push', 'gone']] as const) {
    const repository: SourceControlRepositoryContext = { repositoryId: 'repo_one', configRevision: 'config', bare: false, remotes: [
      { name, fetch: endpoint(fetch), push: endpoint(push) }, { name: 'mirror', fetch: endpoint('m'), push: endpoint('m') },
    ] };
    for (const readiness of ['ready', 'confirmation-required'] as const) {
      const input = { ...binding, auxiliary: binding.auxiliary.map((entry) => ({ ...entry, readiness })) };
      expect(page.resolveBindingReadiness(input, repository)).toEqual(server.resolveBindingReadiness(input, repository));
    }
  }
  for (const value of values) {
    expect(page.isSafeRepositoryEndpoint(endpoint('f', value as string))).toBe(server.isSafeRepositoryEndpoint(endpoint('f', value as string)));
    expect(page.isExtensionProviderId(value)).toBe(serverIds.isExtensionProviderId(value));
    for (const provider of ['gerrit', 'ext-forge', 'ext-']) {
      expect(page.isProviderUserId(provider, 'https://review.example.com', value)).toBe(serverIds.isProviderUserId(provider, 'https://review.example.com', value));
    }
  }
});
