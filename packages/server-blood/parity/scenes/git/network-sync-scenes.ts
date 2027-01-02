import type { Scene } from '../types.ts';
import { del, post, sh } from './steps.ts';
import { cancel, coords, execute, fetchPlan, origin, readOp } from './network-plans.ts';

export const networkSyncScenes: Scene[] = [
  {
    id: 'net_sync_fast_forward',
    repo: 'net_http_ff',
    steps: [
      ...coords(),
      post('/api/git/network-operations', {
        operation: 'sync', directory: '{{repo}}', repositoryId: '{{rid}}', bindingRevision: 0, configRevision: '{{cfg}}',
        fetch: { remote: origin, sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main', transportMode: 'system' },
        pull: { destinationRef: 'refs/heads/main' },
        push: { remote: origin, sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/main', transportMode: 'system' },
      }, {}, { keep: { id: 'operationId' } }),
      execute(),
      readOp(),
      sh('git log --oneline -1 && git status --porcelain'),
    ],
  },
  {
    id: 'net_sync_conflict',
    repo: 'net_http_conflict',
    steps: [
      ...coords(),
      post('/api/git/network-operations', {
        operation: 'sync', directory: '{{repo}}', repositoryId: '{{rid}}', bindingRevision: 0, configRevision: '{{cfg}}',
        fetch: { remote: origin, sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main', transportMode: 'system' },
        pull: { destinationRef: 'refs/heads/main' },
        push: { remote: origin, sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/main', transportMode: 'system' },
      }, {}, { keep: { id: 'operationId' } }),
      execute(),
      readOp(),
    ],
  },
  {
    id: 'net_clone_local',
    repo: 'net_http_plain',
    steps: [
      ...coords(),
      post('/api/git/network-operations', {
        operation: 'clone', remoteUrl: '{{url}}', destinationPath: '{{root}}/cloned',
        transportMode: 'system', unverifiedConfirmed: true,
      }, {}, { keep: { id: 'operationId' } }),
      execute(),
      readOp(),
      sh('test -d "{{root}}/cloned/.git" && git -C "{{root}}/cloned" log --oneline -1'),
    ],
  },
  {
    id: 'net_checkout_hydration',
    repo: 'net_http_plain',
    steps: [
      ...coords(),
      post('/api/git/network-operations', {
        operation: 'checkout-hydration', directory: '{{repo}}', repositoryId: '{{rid}}', bindingRevision: 0,
        configRevision: '{{cfg}}', remote: origin,
      }, {}, { keep: { id: 'operationId' } }),
      execute(),
      readOp(),
    ],
  },
  {
    id: 'net_review_push',
    repo: 'net_review_ready',
    steps: [
      ...coords(),
      post('/api/git/network-operations', {
        operation: 'push', directory: '{{repo}}', repositoryId: '{{rid}}', bindingRevision: 1, configRevision: '{{cfg}}',
        remote: origin, transportMode: 'system', sourceRef: 'refs/heads/main', review: { target: 'main' },
      }, {}, { keep: { id: 'operationId' } }),
      execute(),
      readOp(),
      sh("git ls-remote origin 'refs/for/*'"),
    ],
  },
  {
    id: 'net_cancel_during_execute',
    repo: 'net_http_slow',
    steps: [
      ...coords(),
      fetchPlan(),
      { start: 'run', method: 'POST', path: '/api/git/network-operations/{{id}}/execute', body: {} },
      sh('sleep 0.5'),
      cancel(),
      { join: 'run' },
      readOp(),
    ],
  },
  {
    id: 'net_repository_credential_denied',
    repo: 'net_http_plain',
    steps: [
      post('/api/git/repository-credential', {}),
      post('/api/git/repository-credential', { cwd: '{{repo}}', query: 'protocol=https\nhost=example.invalid\npath=org/repo\n\n' }),
      post('/api/git/repository-credential', {}, {}, { headers: { authorization: 'Bearer wrong' } }),
      post('/api/git/repository-credential', 'not-an-object'),
    ],
  },
  {
    id: 'net_legacy_routes',
    repo: 'net_http_plain',
    steps: [
      post('/api/git/pull', {}, { directory: '{{repo}}' }),
      post('/api/git/push', {}, { directory: '{{repo}}' }),
      post('/api/git/fetch', {}, { directory: '{{repo}}' }),
      del('/api/git/remote-branches', { remote: 'origin', branch: 'feature' }, { directory: '{{repo}}' }),
      post('/api/git/pull', {}, {}),
      post('/api/git/push', {}, { directory: '' }),
      del('/api/git/remote-branches', {}, { directory: '{{repo}}' }),
    ],
  },
  {
    id: 'net_legacy_routes_nonrepo',
    repo: 'folder',
    open: false,
    steps: [
      post('/api/git/pull', {}, { directory: '{{repo}}' }),
      post('/api/git/push', {}, { directory: '{{repo}}' }),
      post('/api/git/fetch', {}, { directory: '{{repo}}' }),
      del('/api/git/remote-branches', { remote: 'origin', branch: 'main' }, { directory: '{{repo}}' }),
    ],
  },
  {
    id: 'net_refresh_remote_ref',
    repo: 'net_http_updated',
    steps: [
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/feature' }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/feature' }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/feature', force: true }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 'origin/feature' }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 'refs/heads/main' }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/HEAD' }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/nope/main' }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 'not-a-branch' }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', {}, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: '' }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 5 }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/feature' }),
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/feature' }, { directory: '' }),
      sh('git rev-parse refs/remotes/origin/feature'),
    ],
  },
  {
    id: 'net_refresh_remote_ref_plain',
    repo: 'net_http_plain',
    steps: [
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/feature' }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/feature', force: true }, { directory: '{{repo}}' }),
    ],
  },
  {
    id: 'net_refresh_remote_ref_failures',
    repo: 'net_closed',
    steps: [
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/main' }, { directory: '{{repo}}' }),
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/main', force: true }, { directory: '{{repo}}' }),
    ],
  },
  {
    id: 'net_refresh_remote_ref_nonrepo',
    repo: 'folder',
    open: false,
    steps: [
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/main' }, { directory: '{{repo}}' }),
    ],
  },
  {
    id: 'net_refresh_remote_ref_auth',
    repo: 'net_http_auth',
    steps: [
      post('/api/git/refresh-remote-ref', { ref: 'refs/remotes/origin/main' }, { directory: '{{repo}}' }),
    ],
  },
];
