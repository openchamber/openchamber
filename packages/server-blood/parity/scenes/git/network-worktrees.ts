import type { Json, Step } from '../types.ts';
import { get, post, sh } from './steps.ts';
import { origin } from './network-plans.ts';

const coordsIn = (folder: string): Step[] => [
  get('/api/source-control/repository-context', { directory: folder }, {
    keep: { rid: 'repositoryId', cfg: 'configRevision', url: 'remotes.0.fetch.displayUrl', fp: 'remotes.0.fetch.fingerprint' },
  }),
];
const syncPlan = (directory = '{{repo}}', branch = 'main', extra: Record<string, Json> = {}): Step => post('/api/git/network-operations', {
  operation: 'sync', directory, repositoryId: '{{rid}}', bindingRevision: 0, configRevision: '{{cfg}}',
  fetch: { remote: origin, sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main', transportMode: 'system' },
  pull: { destinationRef: `refs/heads/${branch}` },
  push: { remote: origin, sourceRef: `refs/heads/${branch}`, destinationRef: `refs/heads/${branch}`, transportMode: 'system', ...extra },
}, {}, { keep: { id: 'operationId' } });
const pushSide = { name: 'origin', endpoint: { displayUrl: '{{purl}}', fingerprint: '{{pfp}}' } };
const wt = '{{repo}}/wt';
const look = sh('git log --oneline --decorate -4; git status --porcelain; git for-each-ref');

export { coordsIn, look, pushSide, syncPlan, wt };
