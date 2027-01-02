import type { Scene } from '../types.ts';
import { repoSteps } from './steps.ts';
import { CONFLICT_FEATURE } from './write-shared.ts';

const { get, post, sh } = repoSteps('{{repo}}');

export const writeMergeScenes: Scene[] = [
  {
    id: 'write_conflict_ops',
    repo: 'write_conflict',
    steps: [
      post('/api/git/cherry-pick', { hash: CONFLICT_FEATURE }),
      get('/api/git/status'),
      get('/api/git/conflict-details'),
      sh('git cherry-pick --abort'),
      get('/api/git/status'),
      post('/api/git/revert-commit', { hash: CONFLICT_FEATURE }),
      get('/api/git/status'),
      get('/api/git/conflict-details'),
      sh('git revert --abort'),
      get('/api/git/status'),
    ],
  },
  {
    id: 'write_merge_abort',
    repo: 'write_conflict',
    steps: [
      post('/api/git/merge', { branch: 'feature' }),
      get('/api/git/status'),
      get('/api/git/conflict-details'),
      post('/api/git/merge/continue', {}),
      get('/api/git/conflict-details'),
      post('/api/git/merge/abort', {}),
      get('/api/git/status'),
      get('/api/git/conflict-details'),
      post('/api/git/merge/abort', {}),
    ],
  },
  {
    id: 'write_merge_continue',
    repo: 'write_conflict',
    steps: [
      post('/api/git/merge', { branch: 'feature' }),
      sh('printf "resolved\\n" > conflict.txt && git add conflict.txt'),
      get('/api/git/status'),
      post('/api/git/merge/continue', {}),
      get('/api/git/status'),
      get('/api/git/log', { maxCount: '2' }),
      post('/api/git/merge/continue', {}),
    ],
  },
  {
    id: 'write_merge_text',
    repo: 'write_base',
    steps: [
      post('/api/git/merge', { branch: 'topic' }),
      get('/api/git/status'),
      get('/api/git/log', { maxCount: '3' }),
      post('/api/git/merge', { branch: 'feature' }),
      post('/api/git/merge', {}),
      post('/api/git/merge', { branch: 'no-such' }),
      { method: 'POST', path: '/api/git/merge', body: { branch: 'topic' } },
      { method: 'POST', path: '/api/git/merge/continue', body: {} },
      { method: 'POST', path: '/api/git/merge/abort', body: {} },
    ],
  },
  {
    id: 'write_rebase_abort',
    repo: 'write_conflict',
    steps: [
      sh('git checkout -q feature'),
      post('/api/git/rebase', { onto: 'main' }),
      get('/api/git/status'),
      get('/api/git/conflict-details'),
      post('/api/git/rebase/continue', {}),
      post('/api/git/rebase/abort', {}),
      get('/api/git/status'),
      post('/api/git/rebase/abort', {}),
    ],
  },
  {
    id: 'write_rebase_continue',
    repo: 'write_conflict',
    steps: [
      sh('git checkout -q feature'),
      post('/api/git/rebase', { onto: 'main' }),
      sh('printf "resolved\\n" > conflict.txt && git add conflict.txt'),
      post('/api/git/rebase/continue', {}),
      get('/api/git/status'),
      get('/api/git/log', { maxCount: '3' }),
      post('/api/git/rebase/continue', {}),
    ],
  },
  {
    id: 'write_rebase_text',
    repo: 'write_base',
    steps: [
      post('/api/git/rebase', { onto: 'topic' }),
      get('/api/git/status'),
      get('/api/git/log', { maxCount: '4' }),
      post('/api/git/rebase', { onto: 'HEAD' }),
      post('/api/git/rebase', {}),
      post('/api/git/rebase', { onto: 'no-such' }),
      { method: 'POST', path: '/api/git/rebase', body: { onto: 'topic' } },
      { method: 'POST', path: '/api/git/rebase/abort', body: {} },
      { method: 'POST', path: '/api/git/rebase/continue', body: {} },
    ],
  },
];
