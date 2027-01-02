import type { Scene } from '../types.ts';
import { repoSteps } from './steps.ts';
import { BASE_THIRD, MISSING_HASH } from './write-shared.ts';

const { get, post, sh } = repoSteps('{{repo}}');

export const writeChangeIdScenes: Scene[] = [
  {
    id: 'write_change_id',
    repo: 'write_base',
    steps: [
      post('/api/git/change-id', { expectedHead: BASE_THIRD }, {}, { keep: { head: 'sha' } }),
      get('/api/git/log', { maxCount: '1' }),
      post('/api/git/change-id', { expectedHead: '{{head}}' }),
      post('/api/git/change-id', { expectedHead: MISSING_HASH }),
      post('/api/git/change-id', {}),
      post('/api/git/change-id', { expectedHead: 'abc' }),
      { method: 'POST', path: '/api/git/change-id', body: { expectedHead: BASE_THIRD } },
    ],
  },
  {
    id: 'write_change_id_dirty',
    repo: 'write_base',
    steps: [
      sh('printf "dirty\\n" >> README.md'),
      post('/api/git/change-id', { expectedHead: BASE_THIRD }),
      get('/api/git/status'),
    ],
  },
  {
    id: 'write_change_id_merge',
    repo: 'write_conflict',
    steps: [
      sh('git merge feature >/dev/null 2>&1 || true'),
      post('/api/git/change-id', { expectedHead: 'aeac6e4aa14eb41f5970dfb86bc7ac8d9d68dfaf' }),
      get('/api/git/status'),
    ],
  },
  {
    id: 'write_change_id_detached',
    repo: 'write_base',
    steps: [
      sh('git checkout -q --detach HEAD'),
      post('/api/git/change-id', { expectedHead: BASE_THIRD }),
    ],
  },
];
