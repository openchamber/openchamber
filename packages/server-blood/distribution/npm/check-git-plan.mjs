import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], 'build/server/lib', `${name}.js`)));
const { createNetworkOperationPlanner: create } = await load('git/network-operation-plan');
const { fingerprintRemoteUrl } = await load('source-control/url-redaction');
const url = 'https://example.invalid/repo.git';
const endpoint = { displayUrl: url, fingerprint: fingerprintRemoteUrl(url) };
const remote = { name: 'origin', endpoint };
const ref = 'refs/heads/topic';
const sha = 'a'.repeat(40);
const trace = [];
let contributor = false;
let changed = false;
const context = { repositoryId: 'repository', directory: '/test', configRevision: 'cfg', bindingRevision: 1 };
const common = { remote, transportMode: 'managed' };
const provider = { capabilities: { createVia: 'push' }, instance: { defaultInstances: [] } };
const api = create({
  runtimeIdentity: { id: 'one', platform: 'web' }, idFactory: () => 'op',
  sourceControlProviders: { get: () => provider, list: () => [provider] },
  resolveRef: async () => sha, resolveSymbolicRef: async () => ref, checkBranchName: async (_, name) => name,
  contributorProvenance: { read: async () => ({ worktreeId: 'tree', revision: 3, provenance: contributor ? { kind: 'contributor-fork' } : null }) },
  resolveRemoteFetchMapping: async () => '+refs/heads/*:refs/remotes/origin/*\0',
  validateGitTransportContext: async params => {
    trace.push(params);
    return { endpoint: url, transportMode: 'managed', credentialId: 'fixture', endpointFingerprint: changed ? 'stale' : endpoint.fingerprint,
      transportRevision: 'rev', primaryOf: ['review'] };
  },
  inspectCheckoutHydration: async () => {
    const requirement = { kind: 'submodule', path: 'module', endpoint };
    return { headSha: sha, requirements: [requirement], transfers: [{ ...requirement, rawEndpoint: url }] };
  },
});
const plan = async input => {
  const pair = await api.planNetworkOperation(input);
  assert.ok(Object.isFrozen(pair) && Object.isFrozen(pair.publicPlan.target) && Object.isFrozen(pair.internalPlan));
  assert.notEqual(pair.publicPlan.target, pair.internalPlan.target);
  assert.ok(!JSON.stringify(pair.publicPlan).includes('fixture'));
  trace.push(pair);
  return pair.internalPlan;
};
const push = { ...common, sourceRef: ref, destinationRef: ref };
const fetch = { ...push, destinationRef: 'refs/remotes/origin/topic' };
await plan({ ...context, operation: 'sync', fetch, pull: { destinationRef: ref }, push });
await plan({ ...context, operation: 'pull', ...push });
await plan({ ...context, operation: 'delete-remote-branch', ...common, destinationRef: ref });
await plan({ ...context, operation: 'checkout-hydration', remote });
await plan({ ...context, operation: 'fetch', ...fetch, sourceRef: 'refs/changes/03/103/2' });
await plan({ ...context, operation: 'fetch', ...common, fetchScope: 'remote' });
const review = await plan({ ...context, operation: 'push', ...common, sourceRef: ref,
  review: { target: 'main', wip: true, hashtags: ['one', 'one', 'two'], topic: 'fix' } });
assert.equal(review.pushRefspec, `${sha}:refs/for/main%topic=fix,wip,t=one,t=two`);
await plan({ ...context, operation: 'push', ...push, forceWithLease: { expectedRemoteSha: sha } });
const input = { ...context, ...push, operation: 'push' };
for (const sourceRef of ['refs/heads/a.lock', 'refs/heads/.hidden', 'refs/heads/a:b', 'refs/heads/a..b']) {
  await assert.rejects(plan({ ...input, sourceRef }), { code: 'INVALID_GIT_NETWORK_OPERATION', message: 'sourceRef is invalid' });
}
changed = true;
await assert.rejects(plan(input), { code: 'GIT_NETWORK_OPERATION_AUTHORITY_CHANGED' });
changed = false;
contributor = true;
const issued = await api.issueContributorDestination({ ...context, ...push, provenanceRevision: 3 });
const selected = { ...input, destinationSelectionId: issued.selectionId };
await plan(selected);
await assert.rejects(plan(selected), { code: 'DESTINATION_SELECTION_REQUIRED' });
const home = await mkdtemp(join(tmpdir(), 'git-plan-'));
try {
  const clone = await api.planNetworkOperation({ operation: 'clone', destinationPath: join(home, 'target'), remoteUrl: url, transportMode: 'anonymous' });
  assert.equal(clone.publicPlan.target.destination.displayName, 'target');
  assert.equal(clone.internalPlan.temporaryDirectory, join(home, '.target.openchamber-op.tmp'));
  trace.push(clone.publicPlan.target.remote);
} finally { await rm(home, { recursive: true, force: true }); }
console.log(createHash('sha256').update(JSON.stringify(trace)).digest('hex'));
