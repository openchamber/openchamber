import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/${name}.js`)));
const { createStandardMutations, isThreadId } = await load('source-control/standard-mutations');
assert(isThreadId('abc:1_2='));
assert(!isThreadId('x/y'));
const out = [];
const headSha = 'a'.repeat(40);
const target = { number: 12, head: 'feature', base: 'main', headSha };
const context = { target, primaryRemote: 'origin' };
const credential = { accountId: 'offline', credentialRevision: 1 };
for (const provider of ['gitlab', 'gerrit', 'gitea', 'forgejo']) {
  const descriptor = (await load(`${provider}/descriptor`))[`${provider}Descriptor`];
  const actor = { provider, instance: 'fixture.invalid', accountId: 'offline' };
  const api = createStandardMutations(descriptor);
  assert(Object.isFrozen(api.routes));
  out.push(provider, api.routes);
  for (const route of [...api.routes, 'toString']) {
    const data = { body: ' text ', title: ' title ', draft: true, expectedHeadSha: headSha, base: ' main ',
      threadId: 'thread:1', resolved: false, commentId: 'comment', message: 'detail', reviewId: 99,
      method: descriptor.capabilities.merge?.methods?.[0], labels: ['b', 'a', 'a'], reviewers: ['1'], assignees: ['x'],
      state: 'closed', ...descriptor.capabilities.reviewModel === 'votes' ? { votes: { Verified: 1 }, publishDrafts: true } : { verdict: 'approve' } };
    for (const input of [data, {}, { ...data, body: '', expectedHeadSha: 'wrong', threadId: 'bad/path', votes: { Verified: 11 } }]) {
      try {
        const prepared = api.prepare({ route, input, context, credential, actor });
        out.push([prepared.kind, prepared.input, prepared.digest(target)]);
      } catch (error) {
        assert.equal(error.code, 'INVALID_SOURCE_CONTROL_MUTATION_CONTEXT', `${route}: ${error.message}`);
        out.push([error.message, error.status]);
      }
    }
  }
}
console.log(JSON.stringify(out));
