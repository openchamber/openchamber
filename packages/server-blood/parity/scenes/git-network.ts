import type { Canon, Scene } from './types.ts';
import { coords, fetchPlan, origin, planBody } from './git/network-plans.ts';
import { networkOperationScenes } from './git/network-operation-scenes.ts';
import { networkCredentialScenes } from './git/network-credential-scenes.ts';
import { networkSyncScenes } from './git/network-sync-scenes.ts';
import { networkWorktreeScenes } from './git/network-worktree-scenes.ts';
import { networkCloneScenes } from './git/network-clone-scenes.ts';
import { networkLabScenes, networkForkScenes } from './git/network-lab-scenes.ts';

const scenes: Scene[] = [
  ...networkOperationScenes,
  ...networkCredentialScenes,
  ...networkSyncScenes,
  ...networkWorktreeScenes,
  ...networkCloneScenes,
  ...networkLabScenes,
  ...networkForkScenes,
];

export const canon: Canon = {
  'POST /api/git/network-operations': {
    repo: 'net_http_plain',
    before: coords(),
    body: planBody('fetch', { sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main' }),
  },
  'GET /api/git/network-operations/{}': {
    repo: 'net_http_plain',
    before: [...coords(), fetchPlan()],
  },
  'POST /api/git/network-operations/{}/execute': {
    repo: 'net_http_plain',
    before: [...coords(), fetchPlan()],
    body: {},
  },
  'POST /api/git/network-operations/{}/cancel': {
    repo: 'net_http_plain',
    before: [...coords(), fetchPlan()],
    body: {},
  },
  'POST /api/git/pull': { repo: 'net_http_plain', query: { directory: '{{repo}}' }, body: {} },
  'POST /api/git/push': { repo: 'net_http_plain', query: { directory: '{{repo}}' }, body: {} },
  'POST /api/git/fetch': { repo: 'net_http_plain', query: { directory: '{{repo}}' }, body: {} },
  'DELETE /api/git/remote-branches': { repo: 'net_http_plain', query: { directory: '{{repo}}' }, body: { remote: 'origin', branch: 'feature' } },
  'GET /api/git/contributor-destinations': { repo: 'net_http_plain', query: { directory: '{{repo}}' } },
  'POST /api/git/contributor-destinations': {
    repo: 'net_contributor_ready',
    before: coords(),
    body: {
      directory: '{{repo}}', repositoryId: '{{rid}}', bindingRevision: 1, configRevision: '{{cfg}}',
      provenanceRevision: 2, remote: origin, sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/topic',
      transportMode: 'managed',
    },
  },
  'POST /api/git/managed-ssh-credentials': { repo: 'net_http_plain', body: { operation: 'inventory' } },
  'POST /api/git/repository-credential': { repo: 'net_http_plain', body: {} },
  'POST /api/git/refresh-remote-ref': {
    repo: 'net_http_updated', query: { directory: '{{repo}}' }, body: { ref: 'refs/remotes/origin/feature' },
  },
};

export { scenes };
