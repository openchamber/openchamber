import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const api = await import(pathToFileURL(resolve(process.argv[2], 'lib/gitea/references-across.js')));
const providerId = 'gitea';
const context = { repositoryId: 'repository', provider: providerId, instance: 'https://forge.invalid',
  accountId: 'offline', bindingRevision: 7, primaryRemote: 'origin' };
const contexts = [' /b ', '/a', '/a', '/offline', '/bad'].map(directory => ({ ...context, directory }));
const parse = extra => api.readReferencesAcrossRequest({ contexts, kind: 'issue', ...extra }, providerId);
const input = parse({});
assert.equal(input.contexts.length, 4);
assert.equal(parse({ labels: ['unknown'] }), null);
assert.equal(parse({ contexts: [{ ...contexts[0], unexpected: true }] }), null);
const repo = { name: 'project', owner: 'org', url: 'https://forge.invalid/org/project', source: 'origin' };
const raw = number => ({ number, title: ` WIP: ${number} `, state: 'closed', html_url: `${repo.url}/issues/${number}`,
  labels: [{ name: ' a ', color: '#222' }, { name: '' }], user: { login: 'example' } });
const pull = { ...raw(2), merged: true, base: { ref: 'main' }, head: { ref: 'feature', sha: 'abc',
  repo: { name: 'project', owner: { login: 'fork' }, html_url: repo.url, ssh_url: 'git@forge.invalid:fork/project' } } };
const calls = [];
const service = {
  async listReferenceCandidates(dir, options) {
    calls.push([dir, options.page, options.kind]);
    if (dir === '/offline') throw Object.assign(new Error('offline'), { response: { status: 401 } });
    const entries = Array.from({ length: 10 }, (_, index) => ({ keep: index !== 3, raw: raw(31 - options.page * 10 - index) }));
    return { repo, entries, hasMore: options.page < 2, order: 'updated', needsDetail: true };
  },
  async readPullDetail(_, number) {
    if (number % 2) throw Object.assign(new Error('gone'), { status: 404 });
    return { ...pull, number };
  },
};
const run = input => api.readReferencesAcross({
  input, providerId, validateReadContext: async entry => entry.directory === '/bad' ? null : entry,
  resolveService: async () => { calls.push('service'); return service; },
  onFolderFailure: async (cause, identity) => { calls.push([api.readFailure(cause), identity.directory]); },
});
api.resetReferencePageCache();
const first = await run(input);
assert.equal(first.total, 30);
assert.equal(first.repositories.at(-2).status, 'disconnected');
assert.equal(first.repositories.at(-1).status, 'invalid-context');
const second = await run(parse({ cursor: first.cursor }));
assert.equal(second.total, 6);
assert.equal(second.cursor, null);
await assert.rejects(run(parse({ cursor: first.cursor, query: 'changed' })), { code: 'INVALID_REFERENCES_CURSOR' });
await assert.rejects(run(parse({ cursor: 'bad' })), { status: 400 });
const pulls = await run(parse({ kind: 'pull' }));
assert(pulls.items.every(item => item.draft && item.state === 'merged'));
const truncated = api.issueReference({ ...raw(5), body: 'a'.repeat(20001) }, repo, '/a');
assert.equal(truncated.body.length, 20000);
assert.equal(truncated.bodyTruncated, true);
console.log(JSON.stringify([input, first, second, pulls, await run(parse({ kind: 'discussion' })), calls]));
